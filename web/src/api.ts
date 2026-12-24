import { QueryClient, useQuery } from "@tanstack/react-query";
import type {
  ApiKeyDto, ImportResult, LinkDto, LinkPage, LinkStats, Range, Rule, Scenario, StatusDto, TimeWindow, TraceResult, WorkspaceDto,
} from "../../shared/types.ts";
import type { Dictionary } from "./i18n/en.ts";

export class RequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly field: string | undefined;

  constructor(status: number, code: string, field?: string) {
    super(code);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError(0, "network");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error?.code ?? "fallback", data?.error?.field);
  return data as T;
}

/** The message for an error, in the visitor's language. */
export function errorText(error: unknown, t: Dictionary): string {
  const code = error instanceof RequestError ? error.code : "fallback";
  return t.errors[code] ?? t.errors.fallback;
}
export const errorField = (error: unknown) => (error instanceof RequestError ? error.field : undefined);

export interface LinkInput {
  destination: string;
  slug?: string;
  title?: string;
  tags?: string[];
  rules?: Rule[];
  expiresAt?: string | null;
  maxClicks?: number | null;
  openHours?: TimeWindow | null;
  password?: string | null;
}
export interface LinkFilters {
  search: string;
  tag: string;
  state: string;
  sort: string;
  page: number;
}
export type NewKey = Omit<ApiKeyDto, "createdAt" | "lastUsedAt"> & { token: string };

const search = (values: object) =>
  new URLSearchParams(Object.entries(values).filter(([, value]) => value !== "").map(([key, value]) => [key, String(value)])).toString();

export const api = {
  me: () => request<WorkspaceDto>("GET", "/me"),
  links: (filters: LinkFilters) => request<LinkPage>("GET", `/links?${search(filters)}`),
  link: (id: string) => request<LinkDto>("GET", `/links/${id}`),
  createLink: (input: LinkInput) => request<LinkDto>("POST", "/links", input),
  updateLink: (id: string, input: Partial<LinkInput> & { paused?: boolean }) => request<LinkDto>("PATCH", `/links/${id}`, input),
  deleteLink: (id: string) => request<void>("DELETE", `/links/${id}`),
  restoreLink: (id: string) => request<LinkDto>("POST", `/links/${id}/restore`),
  importLinks: (rows: object[]) => request<ImportResult>("POST", "/links/import", { rows }),
  stats: (id: string, range: Range, timeZone: string) => request<LinkStats>("GET", `/links/${id}/stats?${search({ range, timeZone })}`),
  trace: (id: string, scenario: Scenario) => request<TraceResult>("POST", `/links/${id}/trace`, { scenario }),
  showcaseTrace: (scenario: Scenario) => request<TraceResult>("POST", "/showcase/trace", { scenario }),
  status: () => request<StatusDto>("GET", "/status"),
  register: (email: string, password: string) => request<WorkspaceDto>("POST", "/auth/register", { email, password }),
  signIn: (email: string, password: string) => request<{ workspace: WorkspaceDto; moved: number }>("POST", "/auth/sign-in", { email, password }),
  forgotPassword: (email: string, language: "ar" | "en") => request<void>("POST", "/auth/forgot-password", { email, language }),
  resetPassword: (token: string, password: string) => request<void>("POST", "/auth/reset-password", { token, password }),
  signOut: () => request<void>("POST", "/auth/sign-out"),
  keys: () => request<ApiKeyDto[]>("GET", "/keys"),
  createKey: (name: string) => request<NewKey>("POST", "/keys", { name }),
  deleteKey: (id: string) => request<void>("DELETE", `/keys/${id}`),
  addSample: () => request<void>("POST", "/sample-data"),
  removeSample: () => request<void>("DELETE", "/sample-data"),
  openApi: () => request<OpenApi>("GET", "/openapi.json"),
};

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  enum?: string[];
  const?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  default?: unknown;
}
export interface OpenApi {
  servers: { url: string }[];
  paths: Record<string, Record<string, {
    tags: string[];
    summary: string;
    description?: string;
    security: object[];
    parameters: { name: string; in: string; required: boolean; schema: JsonSchema }[];
    requestBody?: { content: Record<string, { schema: JsonSchema }> };
  }>>;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Retrying a refusal does not change the answer.
      retry: (failures, error) => failures < 2 && !(error instanceof RequestError && error.status >= 400 && error.status < 500),
    },
  },
});

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: api.me });
/** After anything that changes links or the workspace. */
export const refreshWorkspace = () =>
  Promise.all([["me"], ["links"], ["link"], ["stats"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
