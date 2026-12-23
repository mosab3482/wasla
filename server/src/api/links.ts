import { Types, type QueryFilter, type SortOrder } from "mongoose";
import { isOpen } from "../../../shared/routing.ts";
import { generateSlug, checkSlug } from "../../../shared/slug.ts";
import type { ImportResult, LinkDto, LinkPage, LinkState, Rule } from "../../../shared/types.ts";
import { normalizeDestination } from "../../../shared/url.ts";
import { isDuplicateKey, Link, type LinkDoc } from "../db/models.ts";
import { hashPassword } from "../lib/crypto.ts";
import { toRecord } from "../redirect/resolver.ts";
import type { Services } from "../services.ts";
import { ApiError, notFound } from "./errors.ts";
import type { CreateLink, ListLinks, UpdateLink } from "./schemas.ts";

export const MAX_LINKS = 1_000;
const SORT_FIELDS: Record<ListLinks["sort"], string> = { newest: "createdAt", clicks: "clicks", recent: "lastClickAt" };

export function toDto(link: LinkDoc, publicUrl: URL): LinkDto {
  return {
    id: String(link._id),
    slug: link.slug,
    shortUrl: new URL(`/${link.slug}`, publicUrl).href,
    destination: link.destination,
    title: link.title,
    tags: link.tags,
    rules: link.rules,
    state: stateOf(link, new Date()),
    paused: link.paused,
    hasPassword: Boolean(link.passwordHash),
    expiresAt: link.expiresAt?.toISOString() ?? null,
    maxClicks: link.maxClicks ?? null,
    openHours: link.openHours ?? null,
    clicks: link.clicks,
    lastClickAt: link.lastClickAt?.toISOString() ?? null,
    sample: link.sample,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

function stateOf(link: LinkDoc, now: Date): LinkState {
  if (link.paused) return "paused";
  if (link.expiresAt && link.expiresAt <= now) return "expired";
  if (link.maxClicks != null && link.clicks >= link.maxClicks) return "used_up";
  if (!isOpen(link.openHours, now)) return "closed";
  return "active";
}

/** The same rules as `stateOf`, as a query. `closed` lists the links that are outside their opening hours. */
function stateFilter(state: LinkState, now: Date, closed: Types.ObjectId[]): QueryFilter<LinkDoc> {
  const expired = { $and: [{ expiresAt: { $ne: null } }, { expiresAt: { $lte: now } }] };
  const usedUp = { $and: [{ maxClicks: { $ne: null } }, { $expr: { $gte: ["$clicks", "$maxClicks"] } }] };
  switch (state) {
    case "paused": return { paused: true };
    case "expired": return { paused: false, ...expired };
    case "used_up": return { paused: false, $nor: [expired], ...usedUp };
    case "closed": return { paused: false, $nor: [expired, usedUp], _id: { $in: closed } };
    case "active": return { paused: false, $nor: [expired, usedUp], _id: { $nin: closed } };
  }
}

export class LinkService {
  readonly #services: Services;

  constructor(services: Services) {
    this.#services = services;
  }

  async list(workspaceId: string, query: ListLinks): Promise<LinkPage> {
    const mine: QueryFilter<LinkDoc> = { workspaceId: new Types.ObjectId(workspaceId), deletedAt: null };
    const filters: QueryFilter<LinkDoc>[] = [mine];
    if (query.search) {
      const pattern = new RegExp(RegExp.escape(query.search), "i");
      filters.push({ $or: [{ slug: pattern }, { title: pattern }, { destination: pattern }, { tags: pattern }] });
    }
    if (query.tag) filters.push({ tags: query.tag });
    if (query.state) {
      const now = new Date();
      // Time zones are left to the one function that visits use too, not repeated as a query.
      const timed = await Link.find({ ...mine, openHours: { $ne: null } }, { openHours: 1 }).lean();
      filters.push(stateFilter(query.state, now, timed.filter((link) => !isOpen(link.openHours, now)).map((link) => link._id)));
    }

    const filter: QueryFilter<LinkDoc> = { $and: filters };
    const sort: Record<string, SortOrder> = { [SORT_FIELDS[query.sort]]: -1, _id: -1 };
    const [links, total, tags] = await Promise.all([
      Link.find(filter).sort(sort).skip((query.page - 1) * query.pageSize).limit(query.pageSize).lean<LinkDoc[]>(),
      Link.countDocuments(filter),
      Link.distinct("tags", mine),
    ]);
    return { items: links.map((link) => this.#dto(link)), total, page: query.page, pageSize: query.pageSize, tags: tags.sort() };
  }

  async get(workspaceId: string, id: string): Promise<LinkDto> {
    return this.#dto(await this.find(workspaceId, id));
  }

  /** Scoped to the workspace: someone else's link looks the same as one that does not exist. */
  async find(workspaceId: string, id: string): Promise<LinkDoc> {
    const link = await Link.findOne({ _id: id, workspaceId, deletedAt: null }).lean<LinkDoc>();
    if (!link) throw notFound();
    return link;
  }

  async create(workspaceId: string, input: CreateLink, extra: { sample?: boolean; clicks?: number; lastClickAt?: Date | null; createdAt?: Date } = {}): Promise<LinkDto> {
    if ((await Link.countDocuments({ workspaceId, deletedAt: null })) >= MAX_LINKS) {
      throw new ApiError(403, "workspace_full", `A workspace holds up to ${MAX_LINKS} links`);
    }
    const custom = input.slug?.trim() ? this.#slug(input.slug) : null;
    const { password, ...rest } = input;
    const document = {
      ...rest,
      ...extra,
      workspaceId,
      destination: this.#destination(input.destination, "destination"),
      rules: this.#rules(input.rules),
      tags: unique(input.tags),
      expiresAt: this.#expiry(input.expiresAt),
      passwordHash: password ? await hashPassword(password) : null,
    };

    for (let attempt = 0; ; attempt++) {
      try {
        const link = await Link.create({ ...document, slug: custom ?? generateSlug() });
        const saved = link.toObject() as unknown as LinkDoc;
        // Also replaces a cached "does not exist" from someone who tried this slug earlier.
        await this.#services.cache.put(saved.slug, toRecord(saved));
        return this.#dto(saved);
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
        if (custom) throw new ApiError(409, "slug_taken", "This alias is already used", "slug");
        if (attempt === 4) throw error;
      }
    }
  }

  async update(workspaceId: string, id: string, input: UpdateLink): Promise<LinkDto> {
    const { password, ...changes } = input;
    const set: Record<string, unknown> = { ...changes };
    if (changes.destination !== undefined) set.destination = this.#destination(changes.destination, "destination");
    if (changes.rules !== undefined) set.rules = this.#rules(changes.rules);
    if (changes.tags !== undefined) set.tags = unique(changes.tags);
    if (changes.expiresAt !== undefined) set.expiresAt = this.#expiry(changes.expiresAt);
    if (password !== undefined) set.passwordHash = password === null ? null : await hashPassword(password);
    return this.#write({ _id: id, workspaceId, deletedAt: null }, set);
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    const link = await Link.findOneAndUpdate({ _id: id, workspaceId, deletedAt: null }, { deletedAt: new Date() }).lean<LinkDoc>();
    if (!link) throw notFound();
    await this.#services.cache.put(link.slug, null);
  }

  async restore(workspaceId: string, id: string): Promise<LinkDto> {
    return this.#write({ _id: id, workspaceId, deletedAt: { $ne: null } }, { deletedAt: null });
  }

  async import(workspaceId: string, rows: { destination: string; slug?: string | undefined; title?: string | undefined; tags?: string[] | undefined }[]): Promise<ImportResult> {
    const result: ImportResult = { created: [], failed: [] };
    // One at a time, so a repeated alias inside the file fails on its second row and not at random.
    for (const [index, row] of rows.entries()) {
      try {
        const input: CreateLink = {
          destination: row.destination, slug: row.slug, title: row.title?.trim() ?? "",
          tags: (row.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
          rules: [], expiresAt: null, maxClicks: null, openHours: null, password: null,
        };
        result.created.push(await this.create(workspaceId, input));
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        result.failed.push({ row: index + 1, code: error.code });
      }
    }
    return result;
  }

  async #write(filter: QueryFilter<LinkDoc>, set: Record<string, unknown>): Promise<LinkDto> {
    const link = await Link.findOneAndUpdate(filter, { $set: set }, { returnDocument: "after" }).lean<LinkDoc>();
    if (!link) throw notFound();
    await this.#services.cache.put(link.slug, toRecord(link));
    return this.#dto(link);
  }

  #dto(link: LinkDoc): LinkDto {
    return toDto(link, this.#services.config.publicUrl);
  }

  #slug(input: string): string {
    const result = checkSlug(input);
    if (!result.ok) throw new ApiError(400, `slug_${result.reason}`, "This alias cannot be used", "slug");
    return result.slug;
  }

  #destination(input: string, field: string): string {
    const result = normalizeDestination(input, { ownHosts: [this.#services.config.publicUrl.host] });
    if (!result.ok) throw new ApiError(400, `url_${result.reason}`, "This destination cannot be used", field);
    return result.url;
  }

  #rules(rules: Rule[]): Rule[] {
    return rules.map((rule, index) => ({ ...rule, to: this.#destination(rule.to, `rules.${index}.to`) }));
  }

  #expiry(value: string | null): Date | null {
    if (value === null) return null;
    const date = new Date(value);
    if (date <= new Date()) throw new ApiError(400, "expiry_past", "Choose a time in the future", "expiresAt");
    return date;
  }
}

const unique = (values: string[]) => [...new Set(values)];
