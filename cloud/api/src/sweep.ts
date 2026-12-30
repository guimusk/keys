import type { FastifyInstance } from "fastify";
import type { Db } from "./db.js";

/** What expired goes, and the notices the mail server didn't take, or that a stop left behind, are tried again. */
export async function sweep(app: FastifyInstance, db: Db, now: Date): Promise<void> {
  void app.sendNotices();
  const yesterday = new Date(now.getTime() - 86_400_000);
  await db.query("DELETE FROM signups WHERE expires_at < $1", [now]);
  await db.query("DELETE FROM mail_counts WHERE began < $1", [yesterday]);
  await db.query("DELETE FROM notices WHERE next_try IS NULL AND happened_at < $1", [yesterday]);
  await db.query("DELETE FROM sessions WHERE expires_at < $1", [now]);
  await db.query("DELETE FROM pairing_channels WHERE expires_at < $1", [now]);
}
