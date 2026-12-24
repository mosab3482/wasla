import mongoose, { Schema, type InferSchemaType, type Types } from "mongoose";
import type { Device, OperatingSystem, Rule, TimeWindow } from "../../../shared/types.ts";

const DAY = 24 * 60 * 60;

const linkSchema = new Schema(
  {
    slug: { type: String, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    destination: { type: String, required: true },
    title: { type: String, default: "" },
    tags: { type: [String], default: [] },
    rules: { type: Schema.Types.Mixed, default: [] },
    paused: { type: Boolean, default: false },
    passwordHash: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    maxClicks: { type: Number, default: null },
    openHours: { type: Schema.Types.Mixed, default: null },
    clicks: { type: Number, default: 0 },
    lastClickAt: { type: Date, default: null },
    sample: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);
linkSchema.index({ slug: 1 }, { unique: true });
linkSchema.index({ workspaceId: 1, createdAt: -1 });
// Deleted links can be restored for a week, then MongoDB removes them.
linkSchema.index({ deletedAt: 1 }, { expireAfterSeconds: 7 * DAY });

const workspaceSchema = new Schema(
  { email: { type: String }, passwordHash: { type: String } },
  { timestamps: true },
);
workspaceSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } });

const sessionSchema = new Schema({
  tokenHash: { type: String, required: true },
  workspaceId: { type: Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true },
});
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ workspaceId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const passwordResetSchema = new Schema({
  tokenHash: { type: String, required: true },
  workspaceId: { type: Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true },
});
passwordResetSchema.index({ tokenHash: 1 }, { unique: true });
passwordResetSchema.index({ workspaceId: 1 });
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const apiKeySchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    prefix: { type: String, required: true },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
apiKeySchema.index({ tokenHash: 1 }, { unique: true });
apiKeySchema.index({ workspaceId: 1 });

const clickSchema = new Schema(
  {
    linkId: { type: Schema.Types.ObjectId, required: true },
    at: { type: Date, required: true },
    visitor: { type: String, required: true },
    device: { type: String, required: true },
    os: { type: String, required: true },
    browser: { type: String, required: true },
    language: { type: String, required: true },
    referrer: { type: String, default: null },
    ruleId: { type: String, default: null },
    bot: { type: Boolean, default: false },
  },
  { versionKey: false },
);
clickSchema.index({ linkId: 1, at: -1 });
clickSchema.index({ at: 1 }, { expireAfterSeconds: 365 * DAY });

export type LinkDoc = Omit<InferSchemaType<typeof linkSchema>, "rules" | "openHours"> & {
  _id: Types.ObjectId;
  rules: Rule[];
  /** Missing on links made before opening hours existed. */
  openHours?: TimeWindow | null;
  createdAt: Date;
  updatedAt: Date;
};
export type ClickDoc = Omit<InferSchemaType<typeof clickSchema>, "device" | "os"> & {
  _id: Types.ObjectId;
  device: Device;
  os: OperatingSystem;
};

export const Link = mongoose.model("Link", linkSchema);
export const Workspace = mongoose.model("Workspace", workspaceSchema);
export const Session = mongoose.model("Session", sessionSchema);
export const PasswordReset = mongoose.model("PasswordReset", passwordResetSchema);
export const ApiKey = mongoose.model("ApiKey", apiKeySchema);
export const Click = mongoose.model("Click", clickSchema);

/** Unique indexes are part of the design (slug races, one account per email), so wait for them. */
export async function ensureIndexes(): Promise<void> {
  await Promise.all([Link, Workspace, Session, PasswordReset, ApiKey, Click].map((model) => model.createIndexes()));
}

export function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;
}
