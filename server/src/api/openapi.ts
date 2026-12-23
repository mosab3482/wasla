import { z, type ZodType } from "zod";
import { LIMITS } from "../lib/rateLimiter.ts";
import type { Access, Endpoint } from "./endpoints.ts";
import { errorResponse } from "./schemas.ts";

const SECURITY: Record<Access, object[] | undefined> = {
  public: [],
  creates: [{ key: [] }, {}],
  workspace: [{ key: [] }, { session: [] }],
  session: [{ session: [] }],
};

function jsonSchema(schema: ZodType, io: "input" | "output"): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Record<string, unknown>;
  return rest;
}

function parameters(schema: ZodType | undefined, location: "path" | "query"): object[] {
  if (!schema) return [];
  const { properties = {}, required = [] } = jsonSchema(schema, "input") as { properties?: Record<string, object>; required?: string[] };
  return Object.entries(properties).map(([name, property]) => ({
    name, in: location, required: location === "path" || required.includes(name), schema: property,
  }));
}

/** Built from the endpoint declarations that are mounted, so the document cannot describe anything else. */
export function openApiDocument(endpoints: Endpoint[], publicUrl: URL): object {
  const paths: Record<string, Record<string, object>> = {};
  for (const endpoint of endpoints) {
    const path = endpoint.path.replace(/:(\w+)/g, "{$1}");
    const status = endpoint.status ?? 200;
    const type = endpoint.responseType ?? "application/json";
    const limit = endpoint.limit && LIMITS[endpoint.limit];
    (paths[path] ??= {})[endpoint.method] = {
      tags: [endpoint.tag],
      summary: endpoint.summary,
      ...(limit && { description: `Limited to ${limit.max} requests every ${limit.windowSeconds} seconds.` }),
      security: SECURITY[endpoint.access],
      parameters: [...parameters(endpoint.params, "path"), ...parameters(endpoint.query, "query")],
      ...(endpoint.body && {
        requestBody: { required: true, content: { "application/json": { schema: jsonSchema(endpoint.body, "input") } } },
      }),
      responses: {
        [status]: {
          description: status === 204 ? "Done" : "OK",
          ...(status !== 204 && { content: { [type]: { schema: endpoint.response ? jsonSchema(endpoint.response, "output") : {} } } }),
        },
        default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Wasla API", version: "1.0.0", description: "Create and manage short links, and see how they are used." },
    servers: [{ url: new URL("/api/v1", publicUrl).href }],
    components: {
      schemas: { Error: jsonSchema(errorResponse, "output") },
      securitySchemes: {
        key: { type: "http", scheme: "bearer", description: "An API key from your account page" },
        session: { type: "apiKey", in: "cookie", name: publicUrl.protocol === "https:" ? "__Host-wasla" : "wasla" },
      },
    },
    paths,
  };
}
