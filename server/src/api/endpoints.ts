import type { Request, Response } from "express";
import { z, type ZodType } from "zod";
import type { LimitName } from "../lib/rateLimiter.ts";
import type { Services } from "../services.ts";
import type { Auth, AuthService } from "./auth.ts";
import type { LinkService } from "./links.ts";

/**
 * public:    anyone
 * creates:   anyone; a guest workspace is created when there is none
 * workspace: a session or an API key
 * session:   a session only, for things an API key must not be able to do
 */
export type Access = "public" | "creates" | "workspace" | "session";

export interface Context<P, Q, B> {
  req: Request;
  res: Response;
  params: P;
  query: Q;
  body: B;
  auth: Auth | null;
  /** Empty for public endpoints without a session. */
  workspaceId: string;
  services: Services;
  authService: AuthService;
  links: LinkService;
}

export interface Endpoint {
  method: "get" | "post" | "patch" | "delete";
  path: string;
  tag: string;
  summary: string;
  access: Access;
  /** Counted per network address, on top of the general API limit. */
  limit?: LimitName;
  status?: number;
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
  bodyLimit?: string;
  response?: ZodType;
  responseType?: string;
  handler(context: Context<any, any, any>): unknown;
}

type Output<S> = S extends ZodType ? z.output<S> : undefined;

/** The handler has written the response itself. */
export const HANDLED = Symbol("handled");

/** Declares an endpoint. The same declaration is mounted, validated and documented. */
export function endpoint<P extends ZodType | undefined = undefined, Q extends ZodType | undefined = undefined, B extends ZodType | undefined = undefined>(
  definition: Omit<Endpoint, "params" | "query" | "body" | "handler"> & {
    params?: P;
    query?: Q;
    body?: B;
    handler(context: Context<Output<P>, Output<Q>, Output<B>>): unknown;
  },
): Endpoint {
  return definition as unknown as Endpoint;
}
