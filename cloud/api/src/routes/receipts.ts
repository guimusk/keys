import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Context, parse, Refusal, requireSession } from "../app.js";
import { canonicalBase64 } from "../crypto.js";
import { bytes, type Db } from "../db.js";
import { type ChainHead, type Receipt, receiptSchema, receiptSignedBytes } from "../formats.js";
import { Purpose, verifySigned } from "../signatures.js";
import type { Table } from "./chains.js";

/**
 * How far each device has read the account, in its own signed word (`ReadReceipt`): what tells the
 * others that a device removed is removed for that one too. The server keeps the last of each and
 * hands them on; devices check them against what they hold, and nothing here is the server's word.
 */
export async function receiptRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  /**
   * With no session: what it takes is the device's own signature, over the whole receipt. A device
   * that collected its new keys (`deliveries.ts`) after its session ended can say so at once.
   */
  app.post("/receipts", { bodyLimit: 4096 }, async (request) => {
    const { receipt } = parse(z.object({ receipt: receiptSchema }), request.body);
    const accountID = receipt.accountID.toLowerCase(), deviceID = receipt.deviceID.toLowerCase();
    const [device] = await ctx.db.query<{ signing_key: unknown }>("SELECT signing_key FROM devices WHERE account_id = $1 AND device_id = $2", [accountID, deviceID]);
    const signingKey = device && bytes(device.signing_key);
    if (!signingKey || !verifySigned(Purpose.receipt, receiptSignedBytes(receipt), canonicalBase64(receipt.signature)!, signingKey)) throw new Refusal(401, "loginFailed");

    return ctx.db.transaction(async (db) => {
      await db.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [accountID]);
      if (!(await isInChain(db, "device_lists", accountID, receipt.list) && await isInChain(db, "vault_versions", accountID, receipt.vault))) {
        // (Not where the chains are: whoever asks may have no session.)
        throw new Refusal(409, "otherHistory");
      }
      // One that comes late, or that someone kept and sends again, doesn't put back an older one, nor
      // hide that the app was updated since. (Its date has no say: a clock set wrong once would hold it.)
      await db.query(
        `UPDATE devices SET receipt = $3, receipt_list = $4, receipt_vault = $5, receipt_reads = $7
         WHERE account_id = $1 AND device_id = $2 AND signing_key = $6 AND (receipt IS NULL OR (receipt_list, receipt_vault, receipt_reads) <= ($4, $5, $7))`,
        [accountID, deviceID, JSON.stringify(receipt), receipt.list.version, receipt.vault.version, signingKey, receipt.reads],
      );
      return { ok: true };
    });
  });

  app.get("/receipts", async (request) => {
    const rows = await ctx.db.query<{ receipt: string }>("SELECT receipt FROM devices WHERE account_id = $1 AND receipt IS NOT NULL ORDER BY device_id", [requireSession(request).accountID]);
    return { receipts: rows.map((row) => JSON.parse(row.receipt) as Receipt) };
  });
}

/** Whether the account's chain has been where `head` says (for the vault, before its first version too). */
async function isInChain(db: Db, table: Table, accountID: string, head: ChainHead): Promise<boolean> {
  if (head.version === 0) return head.epoch === 0 && head.hash === Buffer.alloc(32).toString("base64");
  const [row] = await db.query<{ hash: unknown; key_epoch: string }>(`SELECT hash, key_epoch::text FROM ${table} WHERE account_id = $1 AND version = $2`, [accountID, head.version]);
  return row !== undefined && bytes(row.hash).toString("base64") === head.hash && Number(row.key_epoch) === head.epoch;
}

/** Forgets what was said of versions after those given, which are about to go: the numbers are to be taken by others. */
export async function forgetReceiptsAfter(db: Db, accountID: string, point: { list: number; vault: number }): Promise<void> {
  await db.query(
    "UPDATE devices SET receipt = NULL, receipt_list = NULL, receipt_vault = NULL, receipt_reads = NULL WHERE account_id = $1 AND (receipt_list > $2 OR receipt_vault > $3)",
    [accountID, point.list, point.vault],
  );
}
