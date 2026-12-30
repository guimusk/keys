import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.js";

const read = (env: Record<string, string> = {}) => readConfig({ SECRETS_KEY: "x".repeat(32), DATABASE_URL: "postgres://localhost/keys", SMTP_URL: "smtps://keys:p%40ss@mail.example.com", MAIL_FROM: "conta@example.com", ...env });
const names = ["PORT", "SESSION_DAYS", "AUTH_PER_MINUTE", "SIGNUPS_PER_HOUR", "MAILS_PER_DAY", "TRUST_PROXY_HOPS", "QUOTA_MIB"];

describe("a number in the environment", () => {
  it("left out or blank is the usual one", () => {
    const usual = { port: 3480, sessionDays: 30, authPerMinute: 10, signupsPerHour: 10, mailsPerDay: 500, trustProxyHops: 1, quotaBytes: 256 * 1024 * 1024 };
    expect(read()).toMatchObject(usual);
    for (const blank of ["", "  "]) expect(read(Object.fromEntries(names.map((name) => [name, blank])))).toMatchObject(usual);
  });

  it("is taken within its bounds", () => {
    expect(read({ QUOTA_MIB: "512", PORT: " 8080 ", TRUST_PROXY_HOPS: "0" })).toMatchObject({ quotaBytes: 512 * 1024 * 1024, port: 8080, trustProxyHops: 0 });
    expect(read({ QUOTA_MIB: "0", SESSION_DAYS: "365", AUTH_PER_MINUTE: "0", SIGNUPS_PER_HOUR: "0", MAILS_PER_DAY: "0" })).toMatchObject({ signupsPerHour: 1, mailsPerDay: 1, quotaBytes: 1024 * 1024, sessionDays: 90, authPerMinute: 1 });
  });

  it("mistyped stops the API, and says which it was", () => {
    for (const name of names) for (const wrong of ["256MB", "ten", "1.5", "-1", "1e3", "9".repeat(400)]) expect(() => read({ [name]: wrong }), `${name}=${wrong}`).toThrow(name);
  });
});

describe("the mail server", () => {
  it("is asked for TLS, from the start or before anything else, unless it is on this machine", () => {
    expect(read().mail).toEqual({ host: "mail.example.com", port: 465, tls: "implicit", user: "keys", password: "p@ss", from: "conta@example.com" });
    expect(read({ SMTP_URL: "smtp://mail.example.com" }).mail).toMatchObject({ port: 587, tls: "startTLS", user: null });
    expect(read({ SMTP_URL: "smtp://keys:x@mail.example.com:2525/" }).mail).toMatchObject({ port: 2525, tls: "startTLS" });
    for (const [local, host] of [["localhost", "localhost"], ["127.0.0.1", "127.0.0.1"], ["[::1]", "::1"]]) expect(read({ SMTP_URL: `smtp://${local}:1025` }).mail).toMatchObject({ host, port: 1025, tls: "none" });
    for (const other of ["localhost.example.com", "127.0.0.2"]) expect(read({ SMTP_URL: `smtp://${other}` }).mail.tls).toBe("startTLS");
  });

  it("missing or mistyped stops the API, without saying the password", () => {
    for (const wrong of ["", "mail.example.com", "https://keys:hunter2@mail.example.com", "smtps://keys:hunter2@", "smtps://keys:hunter2@mail.example.com?tls=no", "smtps://keys:hunter2%@mail.example.com", "smtps://keys:hunter2@mail.example.com:99999"]) {
      try {
        read({ SMTP_URL: wrong });
        expect.unreachable(wrong);
      } catch (error) {
        expect(String((error as Error).message), wrong).toContain("SMTP_URL must be");
        expect(JSON.stringify([(error as Error).message, (error as Error).stack, error, (error as Error).cause])).not.toContain("hunter2");
      }
    }
    for (const wrong of ["", "Keys <conta@example.com>", "conta", "conta@localhost"]) expect(() => read({ MAIL_FROM: wrong }), wrong).toThrow("MAIL_FROM");
    expect(read({ MAIL_FROM: " Conta@Example.com " }).mail.from).toBe("conta@example.com");
  });
});
