import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChainHead } from "../src/formats.js";
import { historyMillis, type Kept, leastWeight, whatGoes } from "../src/history.js";
import { type Account, advance, blob, confirmation, deviceList, type Harness, harness, logIn, rotate, rotation, signUp, start, TestDevice, TestKit } from "./helpers.js";

const minute = 60_000, hour = 60 * minute, day = 24 * hour, MiB = 1024 * 1024;

interface Gone extends Kept {
  /** It had been out of date for thirty days: not for room. */
  expired: boolean;
  /** What its device had when it went, itself included: how many, and the room they took. */
  own: { count: number; used: number };
  /** It was the first of those, or the last. */
  first: boolean;
  last: boolean;
  /** The most any other device's took. */
  others: number;
}

/** A server that thins out after each write, as `makeRoom` does, and never thinks of what it dropped again. */
class Vault {
  kept: Kept[] = [];
  gone: Gone[] = [];
  now = 0;
  private version = 0;
  constructor(private readonly room = 128 * MiB) {}

  /** `sender` writes a version of `size` bytes, `after` so long. */
  write(size: number, after: number, sender = "mac"): number {
    this.now += after;
    this.kept.push({ version: ++this.version, sender, present: true, at: this.now, size });
    for (const version of whatGoes(this.kept, this.room, this.now)) {
      const i = this.kept.findIndex((item) => item.version === version), item = this.kept[i]!;
      const own = this.kept.filter((other) => other.sender === item.sender);
      this.gone.push({
        ...item, expired: this.kept[i + 1]!.at <= this.now - historyMillis, own: { count: own.length, used: this.taken(item.sender) },
        first: item === own[0], last: item === own.at(-1),
        others: Math.max(0, ...this.kept.filter((other) => other.sender !== item.sender).map((other) => this.taken(other.sender))),
      });
      this.kept.splice(i, 1);
    }
    return this.version;
  }
  has(version: number): boolean { return this.kept.some((item) => item.version === version); }
  weight(item: Kept): number { return item === this.kept.at(-1) ? 0 : Math.max(item.size, leastWeight); }
  taken(sender?: string): number { return this.kept.filter((item) => !sender || item.sender === sender).reduce((total, item) => total + this.weight(item), 0); }
}

/** One written by a Mac that is still in the account. */
const at = (version: number, time: number, size = MiB, sender = "mac"): Kept => ({ version, sender, present: true, at: time, size });

/** Numbers that look random and are the same every time. */
function sequence(seed: number): () => number {
  return () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
}

describe("the contents of older versions", () => {
  it("stay for thirty days after a later one took their place, however long they had stood", () => {
    const vault = new Vault(128 * MiB);
    const old = vault.write(MiB, 0), next = vault.write(MiB, 400 * day);
    vault.write(MiB, historyMillis - 1);
    expect([vault.has(old), vault.has(next)]).toEqual([true, true]);
    vault.write(MiB, 1);
    expect([vault.has(old), vault.has(next)]).toEqual([false, true]);
    // The newest stays for as long as it is that.
    const last = vault.write(MiB, day);
    expect(whatGoes(vault.kept, 0, vault.now + 1000 * day)).not.toContain(last);
  });

  it("give way for room, those that are missed least first", () => {
    const kept = [at(1, 0), at(2, 10 * hour), at(3, 11 * hour), at(4, 11 * hour + minute), at(5, 20 * hour), at(6, 22 * hour)];
    const left = (room: number) => { const gone = whatGoes(kept, room, day); return kept.map(({ version }) => version).filter((version) => !gone.includes(version)); };
    expect(left(5 * MiB)).toEqual([1, 2, 3, 4, 5, 6]);
    // Without the third an hour is missing; then without the fourth ten, and without the fifth twelve.
    expect(left(4 * MiB)).toEqual([1, 2, 4, 5, 6]);
    expect(left(3 * MiB)).toEqual([1, 2, 5, 6]);
    expect(left(2 * MiB)).toEqual([1, 2, 6]);
    // The first goes after all of them, and the newest never.
    expect(left(MiB)).toEqual([1, 6]);
    expect(left(MiB - 1)).toEqual([6]);
    expect(left(-1)).toEqual([6]);
  });

  it("are missed less the longer ago they were, and the more room they take", () => {
    const daily = [at(1, 0), at(2, day), at(3, 2 * day), at(4, 20 * day), at(5, 21 * day), at(6, 22 * day)];
    expect(whatGoes(daily, 4 * MiB, 22 * day)).toEqual([2]);
    // Ten times as large, it has to be missed ten times as much.
    expect(whatGoes([at(1, 0), at(2, 9 * hour, 10 * MiB), at(3, 10 * hour), at(4, 10.5 * hour)], 11 * MiB, day)).toEqual([2]);
    expect(whatGoes([at(1, 0), at(2, 10 * hour, 10 * MiB), at(3, 10.25 * hour), at(4, 10.5 * hour)], 11 * MiB, day)).toEqual([3]);
    // However small, one takes some, so there is an end to how many there are.
    expect(whatGoes([at(1, 0, 1), at(2, hour, 1), at(3, 3 * hour, 1), at(4, 9 * hour, 1)], 3 * leastWeight - 1, day)).toEqual([2]);
    // Written by a clock set back, a little or for days.
    expect(whatGoes([at(1, 5), at(2, 5), at(3, 4), at(4, 9)], 2 * MiB, day)).toEqual([2]);
    expect(whatGoes([at(1, 0), at(2, hour), at(3, 2 * hour), at(4, 20 * day), at(5, 21 * day)], 3 * MiB, 10 * day)).toEqual([2]);
  });

  it("are the device's that takes the most room, and the last one it wrote after all its others", () => {
    const kept = [at(1, 0), at(2, hour), at(3, 2 * hour, MiB, "pad"), at(4, 9 * hour), at(5, 9 * hour + 1, MiB, "pad"), at(6, 9 * hour + 2, MiB, "pad")];
    // The Mac's last was replaced at once, but not by the Mac.
    expect(whatGoes(kept, 4 * MiB, day)).toEqual([2]);
    expect(whatGoes(kept, 3 * MiB, day)).toEqual([2, 1]);
    expect(whatGoes(kept, 2 * MiB, day)).toEqual([2, 1, 5]);
    expect(whatGoes(kept, 0, day).sort()).toEqual([1, 2, 3, 4, 5]);
    // By what they take, not how many there are.
    expect(whatGoes([at(1, 0), at(2, hour), at(3, 2 * hour, 3 * MiB, "pad"), at(4, 3 * hour)], 4 * MiB, day)).toEqual([3]);
  });

  it("are the oldest of those alike, once each device has only its last", () => {
    const lasts = (...sizes: number[]) => [...sizes.map((size, i) => at(i + 1, i * hour, size * MiB, `device ${i}`)), at(9, 9 * hour)];
    expect(whatGoes(lasts(1, 1.1, 1.2), 3 * MiB, day)).toEqual([1]);
    expect(whatGoes(lasts(1, 1.1, 1.2), 2 * MiB, day)).toEqual([1, 2]);
    // Small ones don't make room for what someone wrote only to take it.
    expect(whatGoes(lasts(1, 43, 43), 80 * MiB, day)).toEqual([2]);
    expect(whatGoes(lasts(1, 43, 43), 40 * MiB, day)).toEqual([2, 3]);
  });

  it("don't include the last one of a device that left as the best it had", () => {
    const left = [at(1, 0), at(2, hour), at(3, 5 * hour)].map((item) => ({ ...item, present: false })), then = at(4, 5 * hour + minute, MiB, "pad");
    expect(whatGoes([...left, then], 2 * MiB, day)).toEqual([3]);
    expect(whatGoes([...left, then], MiB, day)).toEqual([3, 2]);
    // Unless it is still the newest there is.
    expect(whatGoes(left, 0, day)).toEqual([2, 1]);
  });

  /** Days of use before the one it is stolen on: ten saves a day, three, or one. */
  const days: Record<string, number[]> = { ten: [15, 1, 1, 1, 1, 1, 1, 1, 1, 1], three: [14, 4, 6], one: [24] };
  const use = (vault: Vault, size: number, hours: number[], count: number, after?: () => void) => {
    let last = 0;
    for (let i = 0; i < count; i++) for (const wait of hours) { last = vault.write(size, wait * hour); after?.(); }
    return last;
  };
  const attacks: Record<string, [size: number, every: number]> = {
    "tiny, one after the other": [6000, hour], "tiny, now and then": [6000, 6 * hour], "as large as they come": [43 * MiB, 2 * hour],
    "large, one a day": [43 * MiB, day], "one that empties it": [6000, 9 * day],
  };

  it("stay close to the newest, in a vault used on one device", () => {
    // By size of the vault, sealed: how long before the newest the one before it was written, at most.
    for (const [size, most] of [[1, 1], [5, 1], [10, 2], [20, 7], [32, 13]] as const) {
      for (const [name, hours] of Object.entries(days)) {
        const vault = new Vault();
        let furthest = 0;
        use(vault, (size * MiB * 4) / 3, hours, 70, () => { if (vault.now > 32 * day) furthest = Math.max(furthest, vault.now - vault.kept.at(-2)!.at); });
        expect(furthest / day, `${size} MiB, ${name}`).toBeLessThanOrEqual(most);
      }
    }
  });

  it("are still there from before it was stolen, whatever it writes then", () => {
    // By size of the vault: how long before the theft the newest was written, at most, a day after it, a week, and thirty days (README).
    for (const [size, ...most] of [[1, 0.5, 1, 2], [5, 1, 3, 9], [10, 3, 7, 18], [20, 6, 20, 45], [32, 18, 35, 60]] as const) {
      for (const [use_, hours] of Object.entries(days)) for (const [name, [taken, every]] of Object.entries(attacks)) {
        const vault = new Vault(), stolen = use(vault, (size * MiB * 4) / 3, hours, 40), then = vault.now;
        const marks = [1, 7, 30].map((after) => then + after * day);
        for (let wait = minute; marks.length > 0; wait = every) {
          vault.write(taken, Math.min(wait, marks[0]! - vault.now - 1));
          if (vault.now < marks[0]! - 1) continue;
          marks.shift();
          const good = vault.kept.filter(({ version }) => version <= stolen).at(-1);
          expect((then - (good?.at ?? -Infinity)) / day, `${size} MiB, ${use_}, ${name}, ${2 - marks.length}`).toBeLessThanOrEqual(most[2 - marks.length]!);
        }
      }
    }
  });

  it("can't be pushed out by another device at all, but for its share of the room", () => {
    for (const [name, [size, every]] of Object.entries(attacks)) {
      // The very last save too, though the other wrote a second later; and a large vault's.
      for (const own of [1.3 * MiB, 13 * MiB, 43 * MiB]) {
        const vault = new Vault(), last = use(vault, own, days.ten!, 20);
        vault.write(size, 1000, "stolen");
        for (let written = 0; written < 9 * day; written += every) vault.write(size, every, "stolen");
        expect(vault.has(last), name).toBe(true);
        expect(vault.kept.filter(({ sender }) => sender === "mac").length, name).toBeGreaterThanOrEqual(Math.floor((64 * MiB) / own) - 1);
      }
    }
    // For the whole thirty days.
    const vault = new Vault(), last = use(vault, 13 * MiB, days.ten!, 20);
    for (let week = 0; week < 4; week++) vault.write(43 * MiB, 7 * day, "stolen");
    expect(vault.has(last)).toBe(true);
  });

  it("include the last save, however many devices a large vault is on", () => {
    for (const [size, devices] of [[25, 3], [20, 4], [16, 5], [12, 8]] as const) {
      const vault = new Vault();
      let last = 0;
      // Each save a little larger than the one before.
      for (let i = 0; i < 60; i++) last = vault.write((size * MiB * 4) / 3 + i * 1000, 5 * hour, `device ${i % devices}`);
      for (let i = 0; i < 100; i++) vault.write(i % 2 ? 6000 : 43 * MiB, minute, "device 0");
      expect(vault.has(last), `${devices} devices`).toBe(true);
    }
  });

  it("don't look short-lived because another device writes right after each", () => {
    const alone = new Vault(64 * MiB), vault = new Vault();
    use(alone, 1.3 * MiB, days.ten!, 20);
    use(vault, 1.3 * MiB, days.ten!, 20, () => { vault.write(1.3 * MiB, 0, "stolen"); });
    const mine = vault.kept.filter(({ sender }) => sender === "mac");
    expect(mine.length).toBeGreaterThanOrEqual(alone.kept.length - 2);
    for (const { at } of alone.kept) expect(Math.min(...mine.map((item) => Math.abs(item.at - at)))).toBeLessThan(day);
  });

  it("go in that order whatever is written", () => {
    let forRoom = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const random = sequence(seed), room = (8 + 120 * random()) * MiB, vault = new Vault(room), devices = 1 + (seed % 3);
      const largest = 1 + random() * 20, longest = 1 + random() * 48;
      for (let i = 0; i < 400; i++) vault.write(1 + largest * MiB * random() ** 3, longest * hour * random() ** 4, `device ${Math.floor(random() ** 2 * devices)}`);
      expect(vault.taken()).toBeLessThanOrEqual(room);
      for (const { own, first, last, others } of vault.gone.filter(({ expired }) => !expired)) {
        forRoom++;
        // Only a device that takes the most, so more than its share, unless each has one left.
        if (own.count > 1) expect(own.used).toBeGreaterThanOrEqual(others);
        else expect(own.used).toBeGreaterThanOrEqual(others / 2);
        // Its first after those between, and its last after that.
        if (first) expect(own.count).toBeLessThanOrEqual(2);
        if (last) expect(own.count).toBe(1);
      }
    }
    expect(forRoom).toBeGreaterThan(1000);
  });

  it("are weighed in no time, however many there are", () => {
    const most = Math.floor((128 * MiB) / leastWeight);
    const kept = Array.from({ length: most + 1 }, (_, i) => at(i + 1, i * minute, 6000, `${i % 7}`));
    kept.push(at(most + 2, most * minute + 1, 43 * MiB, "0"));
    const began = performance.now();
    expect(whatGoes(kept, 0, day)).toHaveLength(most + 1);
    expect(performance.now() - began).toBeLessThan(2000);
  });
});

describe("the vault's history on the server", () => {
  const quotaBytes = 4 * MiB;
  let h: Harness;
  let account: Account;
  let head: ChainHead;
  beforeEach(async () => { h = await harness({ quotaBytes }); account = await signUp(h); head = start; });
  afterEach(async () => { await h.close(); });

  const read = async (url: string, auth = account.auth) => (await h.app.inject({ method: "GET", url, headers: auth })).json();
  const send = async (url: string, payload: object, auth = account.auth) => (await h.app.inject({ method: "POST", url, headers: auth, payload })).json();
  /** The next version, `after` so many seconds: what refused it, if anything did. */
  const write = async (size: number, after = 60, sender = account, auth = account.auth): Promise<string | undefined> => {
    advance(h, after);
    const answer = await send("/v1/vault", { blob: blob(sender, head.version + 1, head.hash, { size }).blob }, auth);
    head = answer.head ?? head;
    return answer.error;
  };
  const used = async () => Number((await h.db.query<{ used: string }>("SELECT sum(size + COALESCE(octet_length(sealed), 0))::text AS used FROM vault_versions"))[0]!.used);

  it("keeps every link for good, and drops contents to stay in its half of the quota", async () => {
    const hashes: string[] = [];
    // The third stands for an hour, the others for a minute.
    for (let i = 1; i <= 12; i++) { expect(await write(400 * 1024, i === 4 ? 3600 : 60)).toBeUndefined(); hashes.push(head.hash); }
    const { links, kept } = await read("/v1/vault");
    expect(links.map((link: { version: number }) => link.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const [i, link] of links.entries()) if (i > 0) expect(link.previousHash).toBe(hashes[i - 1]);
    // Three of the older ones fit in half of it, at about 550 KB each, and the newest.
    expect(kept).toHaveLength(4);
    expect(kept).toContain(3);
    expect(kept).toContain(12);
    // What is said to be kept is there, and what isn't is gone.
    for (let version = 1; version <= 12; version++) {
      const answer = await read(`/v1/vault/${version}`);
      if (kept.includes(version)) expect(answer.blob.link).toEqual(links[version - 1]);
      else expect(answer).toEqual({ error: "notKept" });
    }
  });

  it("goes on for thirty days", async () => {
    for (let i = 0; i < 3; i++) await write(4096);
    await h.db.query("UPDATE vault_versions SET created_at = created_at - interval '31 days' WHERE version <= 2");
    await write(4096);
    // The second was replaced by one written since.
    expect((await read("/v1/vault")).kept).toEqual([2, 3, 4]);
  });

  it("never stands in the way of what is written, however large", async () => {
    for (let i = 0; i < 4; i++) await write(400 * 1024, 86_400);
    // Most of the quota: all that was kept goes for it.
    expect(await write(2.8 * MiB)).toBeUndefined();
    expect((await read("/v1/vault")).kept).toEqual([5]);
    expect(await used()).toBeLessThan(quotaBytes);
    // More than there is: refused, and nothing is dropped for it.
    await write(4096);
    const before = await read("/v1/vault");
    expect(await write(3 * MiB)).toBe("quotaReached");
    expect(await read("/v1/vault")).toEqual(before);
    // A device list has it give way as well, once that much is taken.
    await h.db.query("INSERT INTO deliveries (account_id, recipient_id, size, body) VALUES ($1, $2, $3, '')", [account.accountID, account.device.id, quotaBytes - 100 * 1024]);
    const list = deviceList(account.accountID, account.device, 2, account.list.hash, 1, { vault: head, kit: account.kit.record });
    expect(await send("/v1/devices", { list: list.list })).toMatchObject({ head: { version: 2 } });
    expect((await read("/v1/vault")).kept).toEqual([6]);
  });

  it("is each account's own", async () => {
    const other = await signUp(h, "outra@example.com");
    let theirs = start;
    for (let i = 0; i < 2; i++) theirs = (await send("/v1/vault", { blob: blob(other, theirs.version + 1, theirs.hash, { size: 400 * 1024 }).blob }, other.auth)).head;
    for (let i = 0; i < 8; i++) await write(400 * 1024);
    expect((await read("/v1/vault", other.auth)).kept).toEqual([1, 2]);
    // Nor does theirs take any of the room.
    expect((await read("/v1/vault")).kept).toHaveLength(4);
  });

  it("keeps the last version of a device when another, even one nobody trusts, writes over and over", async () => {
    for (let i = 0; i < 6; i++) await write(400 * 1024, 3600);
    const { version } = head, pad = new TestDevice();
    advance(h, 30);
    const auth = { authorization: `Bearer ${(await logIn(h, account, pad)).json().token}` };
    // The first at once, so the last good one stood for half a minute.
    for (let i = 0; i < 9; i++) expect(await write(400 * 1024, i === 0 ? 1 : 3600, { ...account, device: pad }, auth)).toBeUndefined();
    const { kept } = await read("/v1/vault");
    expect(kept).toHaveLength(4);
    expect(kept).toContain(version);
    // (The rotation that removes the pad goes back to it, and its contents are there.)
    expect((await read(`/v1/vault/${version}`)).blob.link.version).toBe(version);
  });

  it("goes by the key that signed, not by an id that anyone can take once its device is gone", async () => {
    const phone = new TestDevice(), again = Object.assign(new TestDevice(), { id: phone.id });
    const enter = async (device: TestDevice) => {
      advance(h, 30);
      return { authorization: `Bearer ${(await logIn(h, account, device)).json().token}` };
    };
    for (let i = 0; i < 2; i++) await write(400 * 1024, 3600);
    const phoneAuth = await enter(phone);
    for (let i = 0; i < 3; i++) expect(await write(400 * 1024, 3600, { ...account, device: phone }, phoneAuth)).toBeUndefined();
    advance(h, 30);
    expect((await h.app.inject({ method: "POST", url: `/v1/devices/${phone.id}/remove`, headers: account.auth, payload: confirmation(h, account) })).statusCode).toBe(200);
    const auth = await enter(again);
    for (let i = 0; i < 5; i++) expect(await write(400 * 1024, 3600, { ...account, device: again }, auth)).toBeUndefined();
    // The Mac's last, one the phone wrote (its first, since it left), and only then what came under its id.
    expect((await read("/v1/vault")).kept).toEqual([2, 3, 6, 10]);
  });

  it("leaves the account room, however many versions a device adds before it is removed", async () => {
    const room = 64 * 1024;
    await h.close();
    h = await harness({ quotaBytes: 8 * room });
    account = await signUp(h);
    head = start;
    let error: string | undefined;
    while (!error) error = await write(1, 1);
    expect(error).toBe("quotaReached");
    const links = async () => Number((await h.db.query<{ used: string }>("SELECT sum(octet_length(body))::text AS used FROM vault_versions"))[0]!.used);
    expect(await links()).toBeLessThanOrEqual(room);
    expect(await links()).toBeGreaterThan(room - 1000);
    // Device lists have room of their own, and the change of keys begins the count again.
    const next = deviceList(account.accountID, account.device, 2, account.list.hash, 1, { vault: head, kit: account.kit.record });
    expect(await send("/v1/devices", { list: next.list })).toMatchObject({ head: { version: 2 } });
    advance(h, 30);
    const mac = new TestDevice(), auth = { authorization: `Bearer ${(await logIn(h, account, mac)).json().token}` };
    const made = rotation({ ...account, device: mac }, { list: { version: 2, hash: next.hash, epoch: 1 }, vault: head, adding: account.kit });
    expect((await rotate(h, account, made.rotation, auth)).json()).toMatchObject({ vault: made.vault });
    head = made.vault;
    for (let i = 0; i < 5; i++) expect(await write(4096, 60, { ...account, device: mac, list: made.list }, auth)).toBeUndefined();
  });

  it("isn't squeezed, nor the account ever full, by what came before each change of keys", async () => {
    await write(400 * 1024);
    let owner = account, { list } = account;
    for (let round = 0; round < 6; round++) {
      // All that lists and links may take, as a device could write.
      await write(4096, 60, { ...owner, list });
      await h.db.query("UPDATE vault_versions SET size = $1 WHERE version = $2", [quotaBytes / 8, head.version]);
      expect(await write(4096, 60, { ...owner, list })).toBe("quotaReached");
      await h.db.query("UPDATE device_lists SET size = $1 WHERE version = $2", [quotaBytes / 8, list.version]);
      const more = deviceList(account.accountID, account.device, list.version + 1, list.hash, list.epoch, { vault: head, kit: owner.kit.record });
      expect(await send("/v1/devices", { list: more.list })).toEqual({ error: "quotaReached" });
      // The keys change, and nobody leaves.
      const kit = new TestKit(), made = rotation({ ...owner, list }, { vault: head, kit: kit.record });
      expect((await rotate(h, owner, made.rotation)).json()).toMatchObject({ vault: made.vault });
      [owner, list, head] = [{ ...owner, kit, loginSecret: made.rotation.newLoginSecret }, made.list, made.vault];
    }
    expect(await write(400 * 1024, 60, { ...owner, list })).toBeUndefined();
    expect((await read("/v1/vault")).kept).toContain(1);
  });
});
