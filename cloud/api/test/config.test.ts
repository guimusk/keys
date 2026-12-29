import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.js";

const read = (env: Record<string, string> = {}) => readConfig({ SECRETS_KEY: "x".repeat(32), DATABASE_URL: "postgres://localhost/keys", ...env });
const names = ["PORT", "SESSION_DAYS", "AUTH_PER_MINUTE", "TRUST_PROXY_HOPS", "QUOTA_MIB"];

describe("a number in the environment", () => {
  it("left out or blank is the usual one", () => {
    const usual = { port: 3480, sessionDays: 30, authPerMinute: 10, trustProxyHops: 1, quotaBytes: 256 * 1024 * 1024 };
    expect(read()).toMatchObject(usual);
    for (const blank of ["", "  "]) expect(read(Object.fromEntries(names.map((name) => [name, blank])))).toMatchObject(usual);
  });

  it("is taken within its bounds", () => {
    expect(read({ QUOTA_MIB: "512", PORT: " 8080 ", TRUST_PROXY_HOPS: "0" })).toMatchObject({ quotaBytes: 512 * 1024 * 1024, port: 8080, trustProxyHops: 0 });
    expect(read({ QUOTA_MIB: "0", SESSION_DAYS: "365", AUTH_PER_MINUTE: "0" })).toMatchObject({ quotaBytes: 1024 * 1024, sessionDays: 90, authPerMinute: 1 });
  });

  it("mistyped stops the API, and says which it was", () => {
    for (const name of names) for (const wrong of ["256MB", "ten", "1.5", "-1", "1e3", "9".repeat(400)]) expect(() => read({ [name]: wrong }), `${name}=${wrong}`).toThrow(name);
  });
});
