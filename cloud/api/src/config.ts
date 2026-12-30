import { type MailConfig, readMail } from "./mail.js";

/** What the API reads from its environment. Secrets are pasted in Coolify, never committed. */
export interface Config {
  port: number;
  databaseURL: string;
  /**
   * At least 32 random characters. Keys the encryption of second-factor secrets at rest and the
   * made-up answers for emails without an account. Changing it signs everyone's authenticator out.
   */
  secretsKey: string;
  /** The web app's origin (https://app.…), the only one allowed to call from a browser; none yet. */
  webOrigin: string | null;
  sessionDays: number;
  /** Sign-up and sign-in attempts allowed per address per minute. */
  authPerMinute: number;
  /** Sign-ups started per address (of whoever asks) per hour: each sends a message to an address nobody has checked. */
  signupsPerHour: number;
  /** Messages sent in a day, to everyone: someone with many addresses can't use the API to flood others' mailboxes. */
  mailsPerDay: number;
  mail: MailConfig;
  /**
   * Proxies in front of the API whose X-Forwarded-For is trusted (Traefik in Coolify: 1). The rate
   * limits key on the address this leaves, so it must not count a hop a client controls.
   */
  trustProxyHops: number;
  /**
   * What one account may store, in bytes: the vault, with its history in what is left, and the
   * lists, links and deliveries since the last change of keys. Below some 200 MiB, the largest
   * vault leaves the history less than its half.
   */
  quotaBytes: number;
  /** scrypt's cost for login secrets, as log2(N): 16 (64 MiB) in production; tests use less. */
  loginHashCost: number;
}

/** A whole number, or what stands when there is none. A mistyped one would turn a limit off without a word, so the API doesn't start. */
function wholeNumber(env: NodeJS.ProcessEnv, name: string, standard: number): number {
  const text = env[name]?.trim();
  if (!text) return standard;
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error(`${name} must be a whole number`);
  return Number(text);
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const secretsKey = env.SECRETS_KEY ?? "";
  if (secretsKey.length < 32) throw new Error("SECRETS_KEY must be at least 32 characters");
  const databaseURL = env.DATABASE_URL ?? "";
  if (!databaseURL) throw new Error("DATABASE_URL is required");
  const webOrigin = env.WEB_ORIGIN?.trim() || null;
  if (webOrigin && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(webOrigin)) throw new Error("WEB_ORIGIN must be an https origin");
  return {
    port: wholeNumber(env, "PORT", 3480),
    databaseURL,
    secretsKey,
    webOrigin,
    sessionDays: Math.min(Math.max(wholeNumber(env, "SESSION_DAYS", 30), 1), 90),
    authPerMinute: Math.max(wholeNumber(env, "AUTH_PER_MINUTE", 10), 1),
    signupsPerHour: Math.max(wholeNumber(env, "SIGNUPS_PER_HOUR", 10), 1),
    mailsPerDay: Math.max(wholeNumber(env, "MAILS_PER_DAY", 500), 1),
    mail: readMail(env),
    trustProxyHops: Math.max(wholeNumber(env, "TRUST_PROXY_HOPS", 1), 0),
    quotaBytes: Math.max(wholeNumber(env, "QUOTA_MIB", 256), 1) * 1024 * 1024,
    loginHashCost: 16,
  };
}
