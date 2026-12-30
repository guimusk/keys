import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, confirmedStart, finishing, type Harness, harness, lastCode, signUp, TestDevice } from "./helpers.js";

let h: Harness;
beforeEach(async () => { h = await harness(); });
afterEach(async () => { await h.close(); });

const post = (url: string, payload: unknown, on = h) => on.app.inject({ method: "POST", url: `/v1/signup/${url}`, payload: payload as object });
const start = (email = "pessoa@example.com", on = h) => post("start", { email }, on);
const confirm = (accountID: string, code: string) => post("confirm", { accountID, code });
/** An account id, and the code that was sent for it. */
const started = async (email?: string) => ({ accountID: (await start(email)).json().accountID as string, code: lastCode(h) });
const other = (code: string) => (code === "00000000" ? "00000001" : "00000000");

describe("the code sent to the address", () => {
  it("comes before anything else, to the address as it is kept", async () => {
    const response = await start("  Pessoa@Example.COM\n");
    expect(response.json()).toEqual({ format: 2, accountID: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(h.mail.sent.map((message) => message.to)).toEqual(["pessoa@example.com"]);
    const code = lastCode(h);
    expect(code).toMatch(/^\d{8}$/);
    expect(h.mail.sent[0]!.subject).not.toContain(code);
    const confirmed = await confirm(response.json().accountID, code);
    expect(confirmed.json()).toEqual({ serverSalt: expect.any(String), iterations: 650_000, totp: { uri: expect.stringContaining("otpauth://totp/Keys%3Apessoa%40example.com?secret=") } });
  });

  it("is asked for: without it there is no account", async () => {
    // Even for whoever has all the rest, which the API gives only with the code.
    const begun = await confirmedStart(h, "a@b.co");
    await h.db.query("UPDATE signups SET confirmed = false");
    const { payload } = finishing(h, "a@b.co", begun, new TestDevice());
    expect((await post("finish", payload)).json()).toEqual({ error: "signupExpired" });
    await h.db.query("UPDATE signups SET confirmed = true");
    expect((await post("finish", { ...payload, email: "outra@b.co" })).json()).toEqual({ error: "signupExpired" });
    expect((await post("finish", payload)).statusCode).toBe(200);
  });

  it("is good for its own sign-up only", async () => {
    const mine = await started(), theirs = await started();
    if (mine.code !== theirs.code) expect((await confirm(mine.accountID, theirs.code)).json()).toEqual({ error: "wrongCode" });
    expect((await confirm(crypto.randomUUID(), mine.code)).json()).toEqual({ error: "signupExpired" });
    expect((await confirm(mine.accountID, mine.code)).statusCode).toBe(200);
  });

  it("can be wrong five times, however fast they come", async () => {
    const { accountID, code } = await started();
    const tries = await Promise.all(Array.from({ length: 12 }, () => confirm(accountID, other(code))));
    const said = tries.map((response) => response.json().error).sort();
    expect(said).toEqual([...Array(7).fill("signupExpired"), ...Array(5).fill("wrongCode")]);
    expect((await confirm(accountID, code)).json()).toEqual({ error: "signupExpired" });
    // What can't be a code is not a try.
    const second = await started();
    for (const typo of ["", "1234567", "123456789", "1234 5678", "abcdefgh", " 12345678", "12345678\n", "１２３４５６７８"]) expect((await confirm(second.accountID, typo)).json(), typo).toEqual({ error: "badRequest" });
    for (let i = 0; i < 4; i++) await confirm(second.accountID, other(second.code));
    for (let i = 0; i < 6; i++) expect((await confirm(second.accountID, second.code)).statusCode).toBe(200);
  });

  it("can't be tried faster than an address may ask", async () => {
    const strict = await harness({ authPerMinute: 2 });
    for (const url of ["confirm", "finish"]) {
      const said: number[] = [];
      for (let i = 0; i < 3; i++) said.push((await post(url, {}, strict)).statusCode);
      expect(said, url).toEqual([400, 400, 429]);
    }
    await strict.close();
  });

  it("can be sent again if its answer was lost, and a wrong one after it takes nothing back", async () => {
    const { accountID, code } = await started();
    const first = await confirm(accountID, code), { serverSalt, iterations, totp } = first.json();
    expect((await confirm(accountID, code)).json()).toEqual(first.json());
    expect((await confirm(accountID, other(code))).json()).toEqual({ error: "wrongCode" });
    const device = new TestDevice();
    expect((await post("finish", finishing(h, "pessoa@example.com", { accountID, serverSalt, iterations, totp }, device).payload)).statusCode).toBe(200);
  });

  it("is good for a quarter of an hour, and what comes after it for half an hour from there", async () => {
    const late = await started();
    advance(h, 15 * 60);
    expect((await confirm(late.accountID, late.code)).json()).toEqual({ error: "signupExpired" });

    const { accountID, code } = await started();
    advance(h, 14 * 60);
    const confirmed = (await confirm(accountID, code)).json();
    advance(h, 20 * 60);
    // Sent again, it makes it no longer.
    expect((await confirm(accountID, code)).statusCode).toBe(200);
    const { payload } = finishing(h, "pessoa@example.com", { accountID, ...confirmed }, new TestDevice());
    advance(h, 10 * 60);
    expect((await post("finish", payload)).json()).toEqual({ error: "signupExpired" });
  });

  it("is kept as nothing it can be guessed from without the server's key", async () => {
    const { accountID, code } = await started();
    const columns = "account_id, email, language, server_salt, totp_secret, code_hash, expires_at";
    const [row] = await h.db.query<Record<string, unknown>>(`SELECT ${columns} FROM signups`);
    expect(JSON.stringify([await h.db.query("SELECT account_id, email, encode(server_salt, 'hex'), encode(totp_secret, 'hex'), encode(code_hash, 'hex') FROM signups"), h.log])).not.toContain(code);
    // The same row under the same key is the same code, and under another it isn't.
    for (const [key, status] of [[undefined, 200], ["another-secrets-key-another-secrets-key", 400]] as const) {
      const server = await harness(key ? { secretsKey: key } : {});
      await server.db.query(`INSERT INTO signups (${columns}) VALUES ($1, $2, $3, $4, $5, $6, $7)`, Object.values(row!));
      expect((await post("confirm", { accountID, code }, server)).statusCode).toBe(status);
      await server.close();
    }
  });
});

describe("an address that already has an account", () => {
  it("is told so by email, and whoever asked is not", async () => {
    await signUp(h, "dona@example.com");
    const [free, taken] = [await start("livre@example.com"), await start("DONA@example.com")];
    expect(taken.statusCode).toBe(free.statusCode);
    expect(Object.keys(taken.json())).toEqual(Object.keys(free.json()));
    expect(taken.json().format).toBe(free.json().format);
    const [, toFree, toOwner] = h.mail.sent;
    expect([toFree!.to, toOwner!.to]).toEqual(["livre@example.com", "dona@example.com"]);
    expect(toOwner!.subject).toBe("You already have a Keys account");
    expect(toOwner!.text).not.toMatch(/\d{4}/);

    // Nor by trying codes, nor by asking again and again.
    const guesses = async ({ accountID }: { accountID: string }) => {
      const said: string[] = [];
      for (let i = 0; i < 6; i++) said.push((await confirm(accountID, "12345678")).json().error);
      return said;
    };
    expect(await guesses(taken.json())).toEqual(await guesses(free.json()));
    // (Signing up sent the first message to hers.)
    const again = async (email: string, times: number) => { const said: number[] = []; for (let i = 0; i < times; i++) said.push((await start(email)).statusCode); return said; };
    expect(await again("dona@example.com", 4)).toEqual([200, 200, 200, 429]);
    expect(await again("livre@example.com", 5)).toEqual([200, 200, 200, 200, 429]);
  });
});

describe("whoever asked", () => {
  it("waits for the message, whether or not there is an account", async () => {
    await signUp(h, "dona@example.com");
    for (const email of ["livre@example.com", "dona@example.com"]) {
      let send = () => {}, answered = false;
      h.mail.held = new Promise((resolve) => { send = resolve; });
      const answer = start(email).then((response) => { answered = true; return response; });
      await vi.waitFor(() => expect(h.mail.sent.at(-1)!.to).toBe(email));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(answered, email).toBe(false);
      send();
      expect((await answer).statusCode).toBe(200);
    }
  });
});

describe("the message", () => {
  it("is in the person's language, English for any other, and carries nothing of whoever asked", async () => {
    const asked = async (email: string, language?: string) => {
      await h.db.query("DELETE FROM mail_counts");
      await post("start", { email, language, name: "http://evil.example" });
      return h.mail.sent.at(-1)!.subject;
    };
    const english = "Your code to create a Keys account";
    for (const [language, code] of [["pt", "Seu código para criar uma conta no Keys"], ["es", "Tu código para crear una cuenta de Keys"], ["en", english], ["fr", english], [undefined, english]]) expect(await asked("livre@example.com", language)).toBe(code);
    // Whoever has an account is written to in the language it was created in, whatever a stranger asks for.
    for (const [language, taken] of [["pt", "Você já tem uma conta no Keys"], ["es", "Ya tienes una cuenta de Keys"], ["en", "You already have a Keys account"]]) {
      await signUp(h, `${language}@example.com`, new TestDevice(), language);
      for (const other of ["pt", "es", "en"]) expect(await asked(`${language}@example.com`, other)).toBe(taken);
    }
    for (const { text } of h.mail.sent) expect(text).not.toMatch(/evil|http|www|@/);
  });

  it("goes only to an address there is one way to read", async () => {
    const refused = [
      "a b@c.com", "nome <vitima@example.com>", "a,b@example.com", "a;b@example.com", "\"a\"@example.com", "a(b)@example.com", "a%b.com@example.com", "b.com!a@example.com", "a\\b@example.com", "a:b@example.com",
      ".a@example.com", "a.@example.com", "a..b@example.com", "\u00a0a@example.com", "a\u200b@example.com", "a\u202e@example.com", `${"a".repeat(65)}@example.com`, "jo\u00e3o@example.com", "a\ufe0f@example.com", "\u0430na@example.com",
      "a@localhost", "a@127.0.0.1", "a@[127.0.0.1]", "a@1.2", "a@example.com.", "a@.com", "a@exa mple.com", "a@example.c", "a@-example.com", "a@example.com>", "a@example.com,b.com", "a@\ufb00.com", "a@xn--exmple-cua.com", `a@${"b".repeat(64)}.com`,
    ];
    for (const email of refused) expect((await start(email)).json(), email).toEqual({ error: "badEmail" });
    expect(h.mail.sent).toEqual([]);
    expect(await h.db.query("SELECT 1 FROM signups UNION ALL SELECT 1 FROM mail_counts")).toEqual([]);

    const taken: [string, string][] = [["ana+keys@example.com.br", "ana+keys@example.com.br"], ["o'neil_1-x@sub.example.com", "o'neil_1-x@sub.example.com"], ["C@EX\u00c4MPLE.com", "c@xn--exmple-cua.com"], ["a@fa\u00df.de", "a@xn--fa-hia.de"]];
    for (const [email, to] of taken) {
      expect((await start(email)).statusCode, email).toBe(200);
      expect(h.mail.sent.at(-1)!.to).toBe(to);
    }
  });

  it("that didn't go says so, and logs why without saying to whom", async () => {
    h.mail.failure = Object.assign(new Error("550 no such user <pessoa@example.com>"), { code: "EENVELOPE", responseCode: 550 });
    const response = await start();
    expect([response.statusCode, response.json()]).toEqual([503, { error: "mailNotSent" }]);
    const logged = h.log.join("");
    expect(logged).toContain('"mail":{"reason":"EENVELOPE","responseCode":550}');
    expect(logged).not.toContain("pessoa");
    h.mail.failure = null;
    expect((await start()).statusCode).toBe(200);
  });
});

describe("messages nobody asked for", () => {
  const codes = async (requests: string[], on = h) => { const seen: number[] = []; for (const email of requests) seen.push((await start(email, on)).statusCode); return seen; };

  it("are five an hour to a mailbox, in any of the usual ways to write its address", async () => {
    expect(await codes(["ana.b@example.com", "anab@example.com", "a.n.a.b+1@example.com", "anab+2@example.com", "ANA_-B+x+y@example.com"])).toEqual([200, 200, 200, 200, 200]);
    expect((await start("anab+3@example.com")).json()).toEqual({ error: "tooManyCodes" });
    expect(await codes(["anab@other.example.com", "ana@example.com"])).toEqual([200, 200]);
    expect(h.mail.sent).toHaveLength(7);
    advance(h, 3600);
    expect((await start("anab@example.com")).statusCode).toBe(200);
    for (const names of [["gmail.com", "googlemail.com"], ["icloud.com", "me.com", "mac.com"], ["proton.me", "protonmail.com", "pm.me"]]) {
      expect(await codes(Array.from({ length: 6 }, (_, i) => `a.na@${names[i % names.length]}`)), names[0]).toEqual([200, 200, 200, 200, 200, 429]);
    }
  });

  it("are fifty a day to a domain, whose addresses can all be one mailbox, unless it is a provider's", async () => {
    const people = (domain: string) => Array.from({ length: 51 }, (_, i) => `p${i}@${domain}`);
    expect(await codes(people("example.com"))).toEqual([...Array(50).fill(200), 429]);
    expect(await codes([...people("gmail.com"), "a@other.example.com"])).toEqual(Array(52).fill(200));
    advance(h, 86_400);
    expect((await start("p50@example.com")).statusCode).toBe(200);
  });

  it("are no more when many are asked for at once", async () => {
    const all = await Promise.all(Array.from({ length: 20 }, () => start()));
    expect(all.filter((response) => response.statusCode === 200)).toHaveLength(5);
    expect(h.mail.sent).toHaveLength(5);
  });

  it("are fifteen a day to a mailbox", async () => {
    for (let hour = 0; hour < 3; hour++) { expect(await codes(Array(5).fill("a@b.co"))).toEqual(Array(5).fill(200)); advance(h, 3600); }
    expect((await start("a@b.co")).json()).toEqual({ error: "tooManyCodes" });
    advance(h, 21 * 3600);
    expect((await start("a@b.co")).statusCode).toBe(200);
  });

  it("have a limit for everyone, which the ones refused don't use up", async () => {
    const small = await harness({ mailsPerDay: 7 });
    expect(await codes(Array(8).fill("a@b.co"), small)).toEqual([...Array(5).fill(200), ...Array(3).fill(429)]);
    expect(await codes(["b@b.co", "c@b.co", "d@b.co"], small)).toEqual([200, 200, 503]);
    expect((await start("e@b.co", small)).json()).toEqual({ error: "mailNotSent" });
    expect(small.log.join("")).toContain("MAILS_PER_DAY");
    expect(small.mail.sent).toHaveLength(7);
    advance(small, 86_400);
    expect((await start("d@b.co", small)).statusCode).toBe(200);
    await small.close();
  });

  it("are few from one address of whoever asks", async () => {
    const strict = await harness({ signupsPerHour: 3 });
    expect(await codes(["a@b.co", "b@b.co", "not one", "c@b.co"], strict)).toEqual([200, 200, 400, 429]);
    expect((await start("d@b.co", strict)).json()).toEqual({ error: "tooManyRequests" });
    await strict.close();
  });

  it("are counted without keeping whose they were, or what tells without the server's key", async () => {
    const keys = async (options: { secretsKey?: string }) => {
      const server = await harness(options);
      await start("ana.b+x@example.com", server);
      const kept = await server.db.query<{ key: string; text: string }>("SELECT encode(key, 'hex') AS key, encode(key, 'escape') AS text FROM mail_counts ORDER BY key");
      expect(JSON.stringify([kept, server.log])).not.toMatch(/ana|example/);
      await server.close();
      return kept.map((row) => row.key);
    };
    const [one, same, other] = [await keys({}), await keys({}), await keys({ secretsKey: "another-secrets-key-another-secrets-key" })];
    expect(one).toHaveLength(4);
    expect(same).toEqual(one);
    expect(other.filter((key) => one.includes(key))).toEqual([]);
  });
});
