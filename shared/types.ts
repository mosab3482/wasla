export const DEVICES = ["mobile", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

export const SYSTEMS = ["ios", "android", "windows", "macos", "linux", "other"] as const;
export type OperatingSystem = (typeof SYSTEMS)[number];

/** `from` is inclusive, `to` is exclusive, and equal times mean the whole day. A window may cross midnight. Days: 0 = Sunday. */
export interface TimeWindow {
  from: string;
  to: string;
  days: number[];
  timeZone: string;
}

/** Every condition of a rule has to pass for the rule to match. */
export type Condition =
  | { kind: "device"; in: Device[] }
  | { kind: "os"; in: OperatingSystem[] }
  /** Primary language subtags, lower case: "ar", "en". */
  | { kind: "language"; in: string[] }
  | ({ kind: "time" } & TimeWindow)
  /** Sends a share of visitors here. A visitor stays on the same side for the day. */
  | { kind: "share"; percent: number };

export type ConditionKind = Condition["kind"];

export interface Rule {
  id: string;
  label: string;
  when: Condition[];
  to: string;
}

export interface Visitor {
  /** Opaque daily identifier. Never an IP address. */
  id: string;
  device: Device;
  os: OperatingSystem;
  language: string;
}

export interface CheckResult {
  condition: Condition;
  passed: boolean;
  /** What the visitor had, for explaining the decision. */
  actual: string;
}

export interface RuleStep {
  ruleId: string;
  matched: boolean;
  checks: CheckResult[];
}

export interface RouteDecision {
  to: string;
  ruleId: string | null;
  /** Rules after the first match are not evaluated and do not appear here. */
  steps: RuleStep[];
}

export const LINK_STATES = ["active", "closed", "paused", "expired", "used_up"] as const;
export type LinkState = (typeof LINK_STATES)[number];

export interface LinkDto {
  id: string;
  slug: string;
  shortUrl: string;
  destination: string;
  title: string;
  tags: string[];
  rules: Rule[];
  state: LinkState;
  paused: boolean;
  hasPassword: boolean;
  expiresAt: string | null;
  maxClicks: number | null;
  /** Null when the link works at any time. */
  openHours: TimeWindow | null;
  clicks: number;
  lastClickAt: string | null;
  sample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LinkPage {
  items: LinkDto[];
  total: number;
  page: number;
  pageSize: number;
  tags: string[];
}

export interface WorkspaceDto {
  /** Null until the visitor creates something. */
  id: string | null;
  email: string | null;
  linkCount: number;
  hasSampleData: boolean;
  /** Whether this server can email a link to set a new password. */
  passwordReset: boolean;
}

export interface ApiKeyDto {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export const RANGES = ["24h", "7d", "30d"] as const;
export type Range = (typeof RANGES)[number];

export interface Breakdown {
  key: string;
  clicks: number;
}

export interface LinkStats {
  range: Range;
  timeZone: string;
  clicks: number;
  /** Clicks in the equally long period just before this one. */
  previousClicks: number;
  visitors: number;
  bots: number;
  series: { at: string; clicks: number }[];
  /** Clicks by [weekday 0-6][hour 0-23] in the requested time zone. */
  week: number[][];
  devices: Breakdown[];
  systems: Breakdown[];
  browsers: Breakdown[];
  languages: Breakdown[];
  referrers: Breakdown[];
  rules: Breakdown[];
}

export interface LiveClick {
  linkId: string;
  slug: string;
  at: string;
  device: Device;
  os: OperatingSystem;
  browser: string;
  language: string;
  referrer: string | null;
  ruleId: string | null;
  to: string;
}

export const SCENARIOS = ["warm", "cold", "redis_down"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export type SpanName = "breaker" | "redis_get" | "mongo_find" | "redis_set" | "rules" | "respond";
export type SpanStatus = "ok" | "hit" | "miss" | "timeout" | "error" | "open" | "closed" | "skipped";

export interface Span {
  name: SpanName;
  status: SpanStatus;
  /** Milliseconds from the start of the run. */
  start: number;
  duration: number;
  /** True when the visitor did not have to wait for this step. */
  background: boolean;
}

export interface TraceRun {
  spans: Span[];
  /** Time until the redirect was ready, in milliseconds. */
  total: number;
  servedFrom: "redis" | "mongo";
  to: string;
}

export interface TraceResult {
  scenario: Scenario;
  slug: string;
  runs: TraceRun[];
}

export interface StatusDto {
  redis: "up" | "down";
  mongo: "up" | "down";
  uptimeSeconds: number;
  redirects: {
    /** Redirects measured since the process started, up to the last 1,000. */
    sample: number;
    cacheHitRate: number | null;
    p50: number | null;
    p95: number | null;
    p99: number | null;
  };
}

export interface ImportResult {
  created: LinkDto[];
  failed: { row: number; code: string }[];
}
