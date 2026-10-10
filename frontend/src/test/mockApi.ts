import { vi } from "vitest";

export interface Call {
  method: string;
  url: string;
  body?: unknown;
}

type Handler = (call: Call) => unknown;

/** Stub global fetch. Routes are keyed "METHOD /path" (query string ignored).
 *  A handler returns JSON, undefined (-> 204), or a Response for errors. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    // JSON bodies are parsed; anything else (e.g. an audio Blob) is passed through.
    let body: unknown = init?.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        /* leave as text */
      }
    }
    const call: Call = { method, url, body };
    calls.push(call);
    const handler = routes[`${method} ${url.split("?")[0]}`];
    if (!handler) return errorResponse(500, `no mock for ${method} ${url}`);
    const out = handler(call);
    if (out instanceof Response) return out;
    if (out === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(out), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fn);
  return { calls, fn };
}

export const errorResponse = (status: number, detail: unknown) =>
  new Response(JSON.stringify({ detail }), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export const project = (over: Partial<import("../types").Project> = {}) => ({
  id: 1,
  name: "Alpha",
  description: "first project",
  status: "active" as const,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  ...over,
});
