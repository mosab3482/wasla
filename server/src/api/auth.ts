import type { Request, Response } from "express";
import type { WorkspaceDto } from "../../../shared/types.ts";
import { ApiKey, isDuplicateKey, Link, Session, Workspace, type LinkDoc } from "../db/models.ts";
import { hashPassword, hashToken, newToken, verifyPassword } from "../lib/crypto.ts";
import { toRecord } from "../redirect/resolver.ts";
import type { Services } from "../services.ts";
import { ApiError } from "./errors.ts";

export interface Auth {
  workspaceId: string;
  via: "session" | "key";
}

const DAY = 86_400_000;
const SESSION_DAYS = 180;
export const KEY_PREFIX = "wsl_";

/**
 * Who is calling. People are identified by a random token in an HttpOnly cookie
 * that starts out as a guest workspace; programs send an API key.
 */
export class AuthService {
  readonly #services: Services;
  readonly #cookie: string;
  readonly #secure: boolean;

  constructor(services: Services) {
    this.#services = services;
    this.#secure = services.config.publicUrl.protocol === "https:";
    // The __Host- prefix stops other subdomains from planting a session.
    this.#cookie = this.#secure ? "__Host-wasla" : "wasla";
  }

  async identify(req: Request): Promise<Auth | null> {
    const header = req.get("authorization");
    if (header !== undefined) {
      const token = /^Bearer (\S+)$/i.exec(header)?.[1];
      const key = token?.startsWith(KEY_PREFIX)
        ? await ApiKey.findOneAndUpdate({ tokenHash: hashToken(token) }, { lastUsedAt: new Date() }, { timestamps: false }).lean()
        : null;
      if (!key) throw new ApiError(401, "invalid_key", "This API key is not valid");
      return { workspaceId: String(key.workspaceId), via: "key" };
    }

    const token = this.#readCookie(req);
    if (!token) return null;
    const session = await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).lean();
    return session && { workspaceId: String(session.workspaceId), via: "session" };
  }

  /** A workspace is created when a visitor first saves something, so crawlers do not fill the database. */
  async createGuest(res: Response): Promise<Auth> {
    const workspace = await Workspace.create({});
    await this.#startSession(res, String(workspace._id));
    return { workspaceId: String(workspace._id), via: "session" };
  }

  async describe(auth: Auth | null): Promise<WorkspaceDto> {
    if (!auth) return { id: null, email: null, linkCount: 0, hasSampleData: false };
    const [workspace, linkCount, sample] = await Promise.all([
      Workspace.findById(auth.workspaceId, { email: 1 }).lean(),
      Link.countDocuments({ workspaceId: auth.workspaceId, deletedAt: null }),
      Link.exists({ workspaceId: auth.workspaceId, sample: true, deletedAt: null }),
    ]);
    return { id: auth.workspaceId, email: workspace?.email ?? null, linkCount, hasSampleData: sample !== null };
  }

  /** Adds an email and password to the current workspace, or creates one. Links stay where they are. */
  async register(req: Request, res: Response, auth: Auth | null, email: string, password: string): Promise<Auth> {
    const passwordHash = await hashPassword(password);
    const taken = new ApiError(409, "email_taken", "An account with this email already exists", "email");
    try {
      let workspaceId: string;
      if (auth) {
        const claimed = await Workspace.findOneAndUpdate(
          { _id: auth.workspaceId, email: { $exists: false } },
          { $set: { email, passwordHash } },
        ).lean();
        if (!claimed) throw new ApiError(409, "already_registered", "This workspace already has an account");
        workspaceId = auth.workspaceId;
      } else {
        workspaceId = String((await Workspace.create({ email, passwordHash }))._id);
      }
      await this.#endSession(req);
      await this.#startSession(res, workspaceId);
      return { workspaceId, via: "session" };
    } catch (error) {
      throw isDuplicateKey(error) ? taken : error;
    }
  }

  /** Links made as a guest before signing in move to the account. Returns how many. */
  async signIn(req: Request, res: Response, auth: Auth | null, email: string, password: string): Promise<{ auth: Auth; moved: number }> {
    const account = await Workspace.findOne({ email }).lean();
    const correct = await verifyPassword(password, account?.passwordHash);
    if (!account || !correct) throw new ApiError(401, "wrong_credentials", "Email or password is not right");

    const workspaceId = String(account._id);
    const moved = auth && auth.workspaceId !== workspaceId ? await this.#mergeGuest(auth.workspaceId, workspaceId) : 0;
    await this.#endSession(req);
    await this.#startSession(res, workspaceId);
    return { auth: { workspaceId, via: "session" }, moved };
  }

  async signOut(req: Request, res: Response): Promise<void> {
    await this.#endSession(req);
    res.clearCookie(this.#cookie, { path: "/", httpOnly: true, sameSite: "lax", secure: this.#secure });
  }

  async #mergeGuest(guestId: string, workspaceId: string): Promise<number> {
    // Only guests are merged. Signing in over another account just switches accounts.
    const guest = await Workspace.findOneAndDelete({ _id: guestId, email: { $exists: false } }).lean();
    if (!guest) return 0;
    const links = await Link.find({ workspaceId: guestId }).lean<LinkDoc[]>();
    await Link.updateMany({ workspaceId: guestId }, { $set: { workspaceId } }, { timestamps: false });
    // A guest's keys end here. Moving them would let whoever used this browser before into the whole account.
    await Promise.all([ApiKey.deleteMany({ workspaceId: guestId }), Session.deleteMany({ workspaceId: guestId })]);
    const moved = links.filter((link) => !link.deletedAt);
    // Cached entries carry the workspace that live clicks are sent to.
    await Promise.all(moved.map((link) => this.#services.cache.put(link.slug, { ...toRecord(link), workspaceId })));
    return moved.length;
  }

  async #startSession(res: Response, workspaceId: string): Promise<void> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
    await Session.create({ tokenHash: hashToken(token), workspaceId, expiresAt });
    res.cookie(this.#cookie, token, { path: "/", httpOnly: true, sameSite: "lax", secure: this.#secure, expires: expiresAt });
  }

  async #endSession(req: Request): Promise<void> {
    const token = this.#readCookie(req);
    if (token) await Session.deleteOne({ tokenHash: hashToken(token) });
  }

  #readCookie(req: Request): string | null {
    for (const pair of (req.get("cookie") ?? "").split(";")) {
      const [name, value] = pair.trim().split("=");
      if (name === this.#cookie && value) return value;
    }
    return null;
  }
}
