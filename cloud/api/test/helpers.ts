import { generateKeyPairSync, sign } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { random, sha256 } from "../src/crypto.js";
import type { Db } from "../src/db.js";
import { migrate, postgresDb } from "../src/db.js";
import { type ChainHead, type RecoveryKit, type Rotation, deliverySignedBytes, deviceListHash, deviceListSignedBytes, receiptSignedBytes, vaultLinkHash, vaultLinkSignedBytes } from "../src/formats.js";
import type { Message } from "../src/mail.js";
import { authenticatorStatement, kitRotationStatement, loginStatement, Purpose } from "../src/signatures.js";
import { totpCode, totpURI } from "../src/totp.js";

/** PGlite (Postgres in WebAssembly) behind the API's `Db`, fresh for each test. */
export function pgliteDb(pg: PGlite): Db {
  const wrap = (runner: { query: PGlite["query"] }): Db => ({
    async query<T>(text: string, params: unknown[] = []) {
      const result = await runner.query<T>(text, params as never[]);
      return result.rows.map((row) => fromPGlite(row)) as T[];
    },
    transaction: (body) => pg.transaction((tx) => body(wrap(tx))),
    close: () => pg.close(),
  });
  return wrap(pg);
}

function fromPGlite<T>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) out[key] = value instanceof Uint8Array ? Buffer.from(value) : value;
  return out as T;
}

/** A new database on a real Postgres (TEST_DATABASE_URL), dropped when the test closes it. */
async function freshPostgres(url: string): Promise<Db> {
  const admin = postgresDb(url);
  const name = `keys_test_${crypto.randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const target = new URL(url);
  target.pathname = `/${name}`;
  const db = postgresDb(target.toString());
  return {
    ...db,
    close: async () => { await db.close(); await admin.query(`DROP DATABASE ${name}`); await admin.close(); },
  };
}

export const secretsKey = "test-secrets-key-test-secrets-key-0123";

export interface Harness {
  app: FastifyInstance;
  db: Db;
  clock: { now: Date };
  /** What was sent, the last one last; and what stops it, or holds it back, while there is something. */
  mail: { sent: (Message & { to: string })[]; failure: Error | null; held: Promise<void> | null };
  /** What was logged, a line each. */
  log: string[];
  close(): Promise<void>;
}

export async function harness(options: { webOrigin?: string; authPerMinute?: number; quotaBytes?: number; signupsPerHour?: number; mailsPerDay?: number; secretsKey?: string } = {}): Promise<Harness> {
  const db = process.env.TEST_DATABASE_URL ? await freshPostgres(process.env.TEST_DATABASE_URL) : pgliteDb(new PGlite());
  await migrate(db);
  const clock = { now: new Date("2026-12-02T12:00:00Z") };
  const mail: Harness["mail"] = { sent: [], failure: null, held: null }, log: string[] = [];
  const app = await buildApp({
    db, logger: { write: (line) => { log.push(line); } },
    mailer: { async send(to, message) { if (mail.failure) throw mail.failure; mail.sent.push({ to, ...message }); await mail.held; } },
    config: { port: 0, databaseURL: "pglite", secretsKey: options.secretsKey ?? secretsKey, webOrigin: options.webOrigin ?? null, sessionDays: 30, authPerMinute: options.authPerMinute ?? 1000, trustProxyHops: 1, loginHashCost: 10, quotaBytes: options.quotaBytes ?? 256 * 1024 * 1024,
      signupsPerHour: options.signupsPerHour ?? 1000, mailsPerDay: options.mailsPerDay ?? 1000, mail: { host: "localhost", port: 0, tls: "none", user: null, password: "", from: "conta@example.com" } },
    now: () => clock.now,
  });
  return { app, db, clock, mail, log, close: async () => { await app.close(); await db.close(); } };
}

export const b64 = (length: number, fill = 7): string => Buffer.alloc(length, fill).toString("base64");
export const zeros = b64(32, 0);
export const upper = (id: string): string => id.toUpperCase();

/** A device as KeysCore makes one: an id and a P256 signing key (in memory here). */
export class TestDevice {
  readonly id = crypto.randomUUID();
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

  get publicKey(): string {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    return Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64");
  }

  /** `DeviceSigner.sign`: the purpose label, a zero byte, the data; r‖s. */
  sign(purpose: string, data: Uint8Array): string {
    return sign("sha256", Buffer.concat([Buffer.from(purpose), Buffer.from([0]), data]), { key: this.keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64");
  }

  /** `LoginProof`, at `now`. */
  proof(accountID: string, now: Date) {
    const timestamp = Math.floor(now.getTime() / 1000);
    return { deviceID: upper(this.id), signingKey: this.publicKey, timestamp, signature: this.sign(Purpose.login, loginStatement(accountID, this.id, timestamp)) };
  }
}

/** An account's recovery kit: an id and a signing key like a device's, named in its device lists. */
export class TestKit extends TestDevice {
  get record(): RecoveryKit { return { kitID: upper(this.id), signingKey: this.publicKey }; }

  /** `RecoveryKey.confirm`: its word for `rotation`, at `now`. */
  confirm(rotation: object, now: Date) {
    const timestamp = Math.floor(now.getTime() / 1000);
    return { timestamp, signature: this.sign(Purpose.kitRotation, kitRotationStatement(rotation as Rotation, timestamp)) };
  }
}

/** The seed in an otpauth URI, and the code for the clock's current step. */
export function codeFor(uri: string, now: Date, stepOffset = 0): string {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return totpCode(Buffer.from(out), Math.floor(now.getTime() / 30_000) + stepOffset);
}

export function envelope(accountID: string, method: Record<string, unknown>, keyEpoch = 1) {
  return { format: "keys-cloud-envelope/2", accountID: upper(accountID), keyEpoch, method, sealed: b64(60) };
}

export function envelopes(accountID: string, serverSalt: string, keyEpoch = 1) {
  return [
    envelope(accountID, { password: { serverSalt, iterations: 650_000 } }, keyEpoch),
    envelope(accountID, { recoveryKey: { salt: b64(32, 3) } }, keyEpoch),
  ];
}

export const start: ChainHead = { version: 0, hash: zeros, epoch: 0 };

export function deviceList(accountID: string, signer: TestDevice, version = 1, previousHash = zeros, keyEpoch = 1, { vault = start, signerID = signer.id, kit = new TestKit().record, size = 200 } = {}) {
  const list = { format: "keys-cloud-devices/2", accountID: upper(accountID), version, previousHash, keyEpoch, vault, kit, signerID: upper(signerID), sealed: b64(size, version), signature: "" };
  list.signature = signer.sign(Purpose.deviceList, deviceListSignedBytes(list as never));
  return { list, hash: deviceListHash(list as never).toString("base64") };
}

/** The next version of `account`'s vault, by its device and under its first device list unless told otherwise. */
export function blob(account: Pick<Account, "accountID" | "device" | "list">, version: number, previousHash: string, { signer = account.device, list = account.list, size = 4096 + 28 } = {}) {
  const sealed = Buffer.alloc(size, version);
  const link = {
    format: "keys-cloud-blob/2", accountID: upper(account.accountID), version, previousHash, list, deviceID: upper(signer.id), createdAtMillis: 1_764_676_800_000 + version,
    sealedHash: sha256(sealed).toString("base64"), signature: "",
  };
  link.signature = signer.sign(Purpose.blob, vaultLinkSignedBytes(link as never));
  return { blob: { link, sealed: sealed.toString("base64") }, hash: vaultLinkHash(link as never).toString("base64") };
}

export function delivery(accountID: string, sender: TestDevice, recipientID: string, listHead: ChainHead) {
  const item = { format: "keys-cloud-delivery/2", accountID: upper(accountID), recipientID: upper(recipientID), senderID: upper(sender.id), list: listHead, ephemeralKey: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64"), sealed: b64(120), signature: "" };
  item.signature = sender.sign(Purpose.keyDelivery, deliverySignedBytes(item as never));
  return item;
}

/** `ReadReceipt`: `device`'s word that it read as far as `list` and `vault`. */
export function receipt(account: Pick<Account, "accountID">, device: TestDevice, list: ChainHead, vault: ChainHead, createdAtMillis = 1, purpose: string = Purpose.receipt, reads = 2) {
  const item = { format: "keys-cloud-receipt/2", accountID: upper(account.accountID), deviceID: upper(device.id), list, vault, reads, createdAtMillis, signature: "" };
  item.signature = device.sign(purpose, receiptSignedBytes(item as never));
  return item;
}

/**
 * What `account`'s device writes to remove whoever isn't in `staying`, from where the chains
 * stand (`list`, `vault`): the rotation, and where it leaves them. With `adding`, the kit's list
 * that gets `account`'s device trusted comes before.
 */
export function rotation(account: Account, options: { staying?: TestDevice[]; list?: ChainHead; vault?: ChainHead; epoch?: number; kit?: RecoveryKit; signer?: TestDevice; newLoginSecret?: string; size?: number; adding?: TestKit } = {}) {
  const { staying = [], list = account.list, vault = start, epoch = list.epoch + 1, kit = new TestKit().record, signer = account.device, newLoginSecret = random(32).toString("base64"), size = 4096 + 28, adding } = options;
  const added = adding && deviceList(account.accountID, adding, list.version + 1, list.hash, list.epoch, { vault, kit: adding.record });
  const last = added ? { version: list.version + 1, hash: added.hash } : list;
  const next = deviceList(account.accountID, signer, last.version + 1, last.hash, epoch, { vault, kit });
  const listHead = { version: last.version + 1, hash: next.hash, epoch };
  const version = blob(account, vault.version + 1, vault.hash, { list: listHead, size });
  return {
    rotation: {
      ...(added && { adding: added.list }), list: next.list, blob: version.blob, envelopes: envelopes(account.accountID, account.serverSalt, epoch), loginSecret: account.loginSecret, newLoginSecret,
      deliveries: [account.device, ...staying].map((device) => delivery(account.accountID, account.device, device.id, listHead)),
    },
    list: listHead, vault: { version: vault.version + 1, hash: version.hash, epoch },
  };
}

/** Sends a rotation with a fresh code, and signs in with its login secret from then on if it's taken. */
export async function rotate(h: Harness, account: Account, body: Record<string, unknown> & { newLoginSecret: string }, auth = account.auth, around?: { list: ChainHead; vault: ChainHead }) {
  advance(h, 30);
  const response = await h.app.inject({ method: "POST", url: "/v1/rotation", headers: auth, payload: { rotation: body, around, totpCode: codeFor(account.totpURI, h.clock.now) } });
  if (response.statusCode === 200) account.loginSecret = body.newLoginSecret;
  return response;
}

/** Fills the account to its last bytes with one version, after `vault`: where the vault stands then. */
export async function fillUp(h: Harness, account: Account, vault: ChainHead, quotaBytes: number): Promise<ChainHead> {
  const [row] = await h.db.query<{ used: string }>("SELECT (SELECT sum(size) FROM device_lists)::text AS used");
  const next = (size: number) => blob(account, vault.version + 1, vault.hash, { size }).blob;
  // Three bytes take four in base64. (A link's length depends on its version, not on what it seals.)
  const left = quotaBytes - Number(row!.used) - JSON.stringify(next(1).link).length, size = Math.floor(left / 4) * 3;
  const write = async (item: object) => (await h.app.inject({ method: "POST", url: "/v1/vault", headers: account.auth, payload: { blob: item } })).json();
  if ((await write(next(size + 3))).error !== "quotaReached") throw new Error("There was more room");
  return (await write(next(size))).head;
}

/** `device` collects the keys a rotation sent it, with its proof and no session: the response. */
export async function collect(h: Harness, account: Pick<Account, "accountID">, device: TestDevice, change: Record<string, unknown> = {}) {
  return h.app.inject({ method: "POST", url: "/v1/deliveries/collect", payload: { accountID: upper(account.accountID), device: device.proof(account.accountID, h.clock.now), ...change } });
}

export interface Account {
  accountID: string;
  email: string;
  serverSalt: string;
  totpURI: string;
  loginSecret: string;
  device: TestDevice;
  deviceID: string;
  kit: TestKit;
  /** Where its device list stands after signing up. */
  list: ChainHead;
  token: string;
  sessionID: string;
  auth: { authorization: string };
}

/** The last code sent. */
export const lastCode = (h: Harness): string => h.mail.sent.map(({ text }) => /^\d{8}$/m.exec(text)?.[0]).findLast(Boolean) ?? "";

/** Starts a sign-up and gives back the code sent to `email`: what a device goes on with. */
export async function confirmedStart(h: Harness, email: string, language?: string): Promise<{ accountID: string; serverSalt: string; iterations: number; totp: { uri: string } }> {
  const start = await h.app.inject({ method: "POST", url: "/v1/signup/start", payload: { email, language } });
  const { accountID } = start.json();
  const confirmed = await h.app.inject({ method: "POST", url: "/v1/signup/confirm", payload: { accountID: upper(accountID), code: lastCode(h) } });
  if (confirmed.statusCode !== 200) throw new Error(`not confirmed: ${start.body} ${confirmed.body}`);
  return { accountID, ...confirmed.json() };
}

/** What finishes the sign-up `started`, on `device`. */
export function finishing(h: Harness, email: string, { accountID, serverSalt, totp }: Awaited<ReturnType<typeof confirmedStart>>, device: TestDevice, kit = new TestKit()) {
  const first = deviceList(accountID, device, 1, zeros, 1, { kit: kit.record });
  const payload = { accountID: upper(accountID), email, loginSecret: b64(32, 5), totpCode: codeFor(totp.uri, h.clock.now), device: device.proof(accountID, h.clock.now), envelopes: envelopes(accountID, serverSalt), deviceList: first.list };
  return { payload, hash: first.hash };
}

/** Signs up an account through the API, as a Mac would. */
export async function signUp(h: Harness, email = "pessoa@example.com", device = new TestDevice(), language?: string): Promise<Account> {
  const started = await confirmedStart(h, email, language), { accountID, serverSalt, totp } = started;
  const kit = new TestKit();
  const { payload, hash } = finishing(h, email, started, device, kit);
  const finish = await h.app.inject({ method: "POST", url: "/v1/signup/finish", payload });
  if (finish.statusCode !== 200) throw new Error(`sign-up failed: ${finish.body}`);
  const { token, id } = finish.json();
  return { accountID, email, serverSalt, totpURI: totp.uri, loginSecret: payload.loginSecret, device, deviceID: device.id, kit, list: { version: 1, hash, epoch: 1 }, token, sessionID: id, auth: { authorization: `Bearer ${token}` } };
}

/** Signs `device` in to `account` (a fresh authenticator step first): the response. */
export async function logIn(h: Harness, account: Account, device: TestDevice, change: Record<string, unknown> = {}) {
  return h.app.inject({
    method: "POST", url: "/v1/login/finish",
    payload: { email: account.email, loginSecret: account.loginSecret, totpCode: codeFor(account.totpURI, h.clock.now), device: device.proof(account.accountID, h.clock.now), ...change },
  });
}

/** The password and the authenticator again, for what can't be undone (at the next step). */
export function confirmation(h: Harness, account: Account) {
  advance(h, 30);
  return { loginSecret: account.loginSecret, totpCode: codeFor(account.totpURI, h.clock.now) };
}

/** `AuthenticatorChange`, but for what confirms it: a new seed for `account`, with the code it gives now, and its URI. */
export function newAuthenticator(h: Harness, account: Pick<Account, "email" | "loginSecret">) {
  const seed = random(20), uri = totpURI(seed, account.email);
  return { change: { email: account.email, loginSecret: account.loginSecret, seed: seed.toString("base64"), newCode: codeFor(uri, h.clock.now) }, uri };
}

/** `KitProof` in an `AuthenticatorChange`: `kit`'s word for `seed`, at the clock's time or `late` seconds after. */
export function kitProof(h: Harness, accountID: string, kit: TestDevice, seed: string, { late = 0, purpose = Purpose.authenticator as string } = {}) {
  const timestamp = Math.floor(h.clock.now.getTime() / 1000) + late;
  return { timestamp, signature: kit.sign(purpose, authenticatorStatement(accountID, Buffer.from(seed, "base64"), timestamp)) };
}

/** Moves the clock on by `seconds` (so a new authenticator code is due). */
export function advance(h: Harness, seconds: number): void {
  h.clock.now = new Date(h.clock.now.getTime() + seconds * 1000);
}
