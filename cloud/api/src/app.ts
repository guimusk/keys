import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { Config } from "./config.js";
import { bytes, type Db } from "./db.js";
import { SecretBox, sha256 } from "./crypto.js";
import { MiB } from "./formats.js";
import type { Mailer } from "./mail.js";
import { NoticeSender } from "./notices.js";
import { accountRoutes } from "./routes/account.js";
import { authenticatorRoutes } from "./routes/authenticator.js";
import { chainRoutes } from "./routes/chains.js";
import { deliveryRoutes } from "./routes/deliveries.js";
import { pairingRoutes } from "./routes/pairing.js";
import { receiptRoutes } from "./routes/receipts.js";
import { rotationRoutes } from "./routes/rotation.js";

export interface Context {
  db: Db;
  config: Config;
  now: () => Date;
  mailer: Mailer;
  totpBox: SecretBox;
}

export interface Session {
  id: string;
  accountID: string;
  deviceID: string;
  /** The device's public signing key (X9.63), as it proved at sign-in. */
  signingKey: Buffer;
}

declare module "fastify" {
  interface FastifyRequest {
    session: Session | null;
  }
  interface FastifyInstance {
    /** Sends what is due of what owners are told (`notices.ts`). No request waits for it. */
    sendNotices(): Promise<void>;
  }
}

/** A refusal: a short code the apps translate, and nothing more about why. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export function requireSession(request: FastifyRequest): Session {
  if (!request.session) throw new Refusal(401, "signedOut");
  return request.session;
}

/** `preParsing` for a route that takes a large body: who isn't signed in is refused before it is read. */
export const signedIn = async (request: FastifyRequest): Promise<void> => { requireSession(request); };

/**
 * Holds the account until the transaction ends, for a session still good by then: one that ended
 * while its request was on its way (its device removed, say) writes nothing.
 */
export async function holdAccount(db: Db, session: Session): Promise<void> {
  await db.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [session.accountID]);
  const live = await db.query("SELECT 1 FROM sessions WHERE id = $1", [session.id]);
  if (live.length === 0) throw new Refusal(401, "signedOut");
}

/**
 * The API. It stores what devices seal and checks only what it can without a key: shapes, sizes,
 * and that each version follows the one before. Every response says not to cache it; nothing is
 * logged beyond method, path and status.
 */
export async function buildApp(context: Omit<Context, "totpBox"> & { logger?: boolean | { write(line: string): void } }): Promise<FastifyInstance> {
  const ctx: Context = { ...context, totpBox: new SecretBox(context.config.secretsKey, "totp") };
  const app = Fastify({
    // Method, path and status only: no addresses, headers or bodies.
    logger: context.logger
      ? { ...(typeof context.logger === "object" && { stream: context.logger }), serializers: { req: (request: { method: string; url: string }) => ({ method: request.method, url: request.url.split("?")[0] }), res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }) } }
      : false,
    // The first N hops back (Traefik), never an address a client wrote further down the header.
    trustProxy: (_address: string, hop: number) => hop < ctx.config.trustProxyHops,
    bodyLimit: MiB,
  });

  // An IPv6 line has many addresses: homes get up to a /56, which counts as one.
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute", ipv6Subnet: 56 });

  app.decorateRequest("session", null);
  const notices = new NoticeSender(ctx, app.log);
  app.decorate("sendNotices", () => notices.send());
  app.addHook("onClose", () => notices.close());

  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && origin === ctx.config.webOrigin) {
      reply.header("Access-Control-Allow-Origin", origin);
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Pairing-Token");
      reply.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
      reply.header("Access-Control-Max-Age", "600");
    }
    if (request.method === "OPTIONS") return reply.code(204).send();
  });

  // After the rate limits (each route's last `onRequest`), so a request they refuse costs no query,
  // and before the body is read. A guard that needs the session (`signedIn`) goes here too.
  app.addHook("preParsing", async (request) => {
    if (request.is404) return;
    const authorization = request.headers.authorization;
    if (authorization?.startsWith("Bearer ")) {
      const token = authorization.slice(7).trim();
      const [row] = await ctx.db.query<{ id: string; account_id: string; device_id: string; signing_key: unknown }>(
        `UPDATE sessions s SET last_seen_at = $2 FROM devices d
         WHERE s.token_hash = $1 AND s.expires_at > $2 AND d.account_id = s.account_id AND d.device_id = s.device_id
         RETURNING s.id, s.account_id, s.device_id, d.signing_key`,
        [sha256(token), ctx.now()],
      );
      if (row) request.session = { id: row.id, accountID: row.account_id, deviceID: row.device_id, signingKey: bytes(row.signing_key) };
    }
  });

  app.addHook("onSend", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    reply.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  });

  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof Refusal) return reply.code(error.status).send({ error: error.code, ...error.extra });
    if (error.statusCode === 429) return reply.code(429).send({ error: "tooManyRequests" });
    if (error.statusCode === 413) return reply.code(413).send({ error: "tooLarge" });
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ error: "badRequest" });
    request.log.error({ err: { message: error.message } }, "unexpected");
    return reply.code(500).send({ error: "unexpected" });
  });

  app.get("/health", async () => ({ ok: true }));

  await app.register(async (v1) => {
    await accountRoutes(v1, ctx);
    await authenticatorRoutes(v1, ctx);
    await chainRoutes(v1, ctx);
    await deliveryRoutes(v1, ctx);
    await pairingRoutes(v1, ctx);
    await receiptRoutes(v1, ctx);
    await rotationRoutes(v1, ctx);
  }, { prefix: "/v1" });

  return app;
}

/** Parses `body` with `schema`, or refuses it as malformed. */
export function parse<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new Refusal(400, "badRequest");
  return result.data;
}
