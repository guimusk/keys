import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Harness, harness, signUp } from "./helpers.js";

let h: Harness;
beforeEach(async () => { h = await harness({ authPerMinute: 10 }); });
afterEach(async () => { await h.close(); });

/** Every route there is, as "GET /v1/vault/:version". */
function routes(): string[] {
  const found: string[] = [], path: string[] = [];
  for (const line of h.app.printRoutes({ commonPrefix: false }).split("\n").filter(Boolean)) {
    const [, indent, part, methods] = /^((?:│ {3}| {4})*)[├└]── (\S+)(?: \((.+)\))?$/.exec(line) ?? [];
    if (indent === undefined || part === undefined) throw new Error(`Not a route: ${line}`);
    path.splice(indent.length / 4, Infinity, part);
    for (const method of methods?.split(", ") ?? []) if (method !== "HEAD") found.push(`${method} ${path.join("")}`);
  }
  return found;
}

/** Counts the queries made outside a transaction from here on: looking a session up is one. */
function countQueries(): () => number {
  const real = h.db.query;
  let count = 0;
  h.db.query = (text, params) => { count++; return real(text, params); };
  return () => count;
}

/** How many times each status came back from `times` requests. */
async function statuses(times: number, request: { method: "GET" | "POST"; url: string; headers: Record<string, string>; payload?: object }): Promise<Record<number, number>> {
  const seen: Record<number, number> = {};
  for (let i = 0; i < times; i++) {
    const { statusCode } = await h.app.inject(request);
    seen[statusCode] = (seen[statusCode] ?? 0) + 1;
  }
  return seen;
}

const madeUp = { authorization: "Bearer made-up" };

describe("without a session", () => {
  it("only signing in, and what a device or a pairing proves by itself, are open", async () => {
    const all = routes(), open: string[] = [];
    for (const route of all) {
      const [method, path] = route.split(" ") as ["GET" | "POST" | "PUT" | "DELETE", string];
      const url = path.replace(":id", crypto.randomUUID()).replace(":slot", "commitment").replace(":version", "1");
      const response = await h.app.inject({ method, url, ...(method === "POST" || method === "PUT" ? { payload: {} } : {}) });
      if (!(response.statusCode === 401 && response.json().error === "signedOut")) open.push(route);
    }
    expect(open.sort()).toEqual([
      "DELETE /v1/pairing/:id", "GET /health", "GET /v1/pairing/:id/:slot", "POST /v1/authenticator", "POST /v1/deliveries/collect", "POST /v1/login/finish",
      "POST /v1/login/start", "POST /v1/receipts", "POST /v1/signup/confirm", "POST /v1/signup/finish", "POST /v1/signup/start", "PUT /v1/pairing/:id/:slot",
    ]);
    // The rest were really there.
    expect(all).toEqual(expect.arrayContaining(["GET /v1/vault", "GET /v1/vault/:version", "POST /v1/vault", "POST /v1/devices", "POST /v1/devices/:id/remove", "POST /v1/rotation", "PUT /v1/envelopes"]));
  });

  it("a large body is refused before it is read", async () => {
    const { auth } = await signUp(h);
    for (const url of ["/v1/vault", "/v1/devices", "/v1/rotation"]) {
      const send = async (headers: object) => {
        const response = await h.app.inject({ method: "POST", url, headers: { "content-type": "application/json", "content-length": String(200 * 1024 * 1024), ...headers }, payload: "{" });
        return [response.statusCode, response.json()];
      };
      expect(await send({}), url).toEqual([401, { error: "signedOut" }]);
      expect(await send(madeUp), url).toEqual([401, { error: "signedOut" }]);
      expect(await send(auth), url).toEqual([413, { error: "tooLarge" }]);
    }
  });
});

describe("the limit for each address", () => {
  it("counts who isn't signed in, and spares the database what it refuses", async () => {
    const queries = countQueries();
    expect(await statuses(14, { method: "POST", url: "/v1/rotation", headers: madeUp, payload: {} })).toEqual({ 401: 10, 429: 4 });
    expect(queries()).toBe(10);
    expect(await statuses(320, { method: "GET", url: "/v1/vault", headers: madeUp })).toEqual({ 401: 300, 429: 20 });
    expect(queries()).toBe(310);
  });

  it("isn't needed where there is nothing: no session is looked up", async () => {
    const queries = countQueries();
    expect(await statuses(5, { method: "GET", url: "/v1/nothing", headers: madeUp })).toEqual({ 404: 5 });
    expect(queries()).toBe(0);
  });
});
