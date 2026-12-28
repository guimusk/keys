import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Account, advance, collect, type Harness, harness, logIn, rotate, rotation, signUp, TestDevice } from "./helpers.js";

let h: Harness;
let account: Account;
let pad: TestDevice;
let padAuth: { authorization: string };
beforeEach(async () => {
  h = await harness();
  account = await signUp(h);
  pad = new TestDevice();
  advance(h, 30);
  padAuth = { authorization: `Bearer ${(await logIn(h, account, pad)).json().token}` };
});
afterEach(async () => { await h.close(); });

describe("the keys a rotation sent", () => {
  it("reach only the device they're for, with the lists that say who sent them", async () => {
    const made = rotation(account, { staying: [pad] });
    expect((await rotate(h, account, made.rotation)).statusCode).toBe(200);
    for (const [i, device] of [account.device, pad].entries()) {
      expect((await collect(h, account, device, { after: 1 })).json()).toEqual({ delivery: made.rotation.deliveries[i], head: made.list, lists: [made.rotation.list] });
    }
    // Read, they stay: a device that stops before keeping them asks again.
    expect((await collect(h, account, pad)).json()).toMatchObject({ delivery: made.rotation.deliveries[1], lists: [{ version: 1 }, { version: 2 }] });
  });

  it("wait for a device whose session ended before it heard", async () => {
    const made = rotation(account, { staying: [pad] });
    await rotate(h, account, made.rotation);
    advance(h, 40 * 86_400);
    // Neither of them is signed in any more, and what signed them in is gone with the rotation.
    for (const auth of [account.auth, padAuth]) expect((await h.app.inject({ method: "GET", url: "/v1/account", headers: auth })).json()).toEqual({ error: "signedOut" });
    for (const [i, device] of [account.device, pad].entries()) {
      expect((await collect(h, account, device)).json().delivery).toEqual(made.rotation.deliveries[i]);
    }
    expect((await logIn(h, account, pad)).statusCode).toBe(200);
  });

  it("are the newest alone, which open the earlier ones", async () => {
    const first = rotation(account, { staying: [pad] });
    await rotate(h, account, first.rotation);
    const second = rotation(account, { staying: [pad], list: first.list, vault: first.vault });
    expect((await rotate(h, account, second.rotation)).statusCode).toBe(200);
    expect((await collect(h, account, pad)).json().delivery).toEqual(second.rotation.deliveries[1]);
  });

  it("are none until there is a rotation", async () => {
    expect((await collect(h, account, pad)).json()).toMatchObject({ delivery: null, head: account.list });
  });

  it("are given to nobody without the device's own key, about now", async () => {
    await rotate(h, account, rotation(account, { staying: [pad] }).rotation);
    const refused = async (device: TestDevice, change: Record<string, unknown> = {}, of: Pick<Account, "accountID"> = account) => {
      const response = await collect(h, of, device, change);
      expect([response.statusCode, response.json()]).toEqual([401, { error: "loginFailed" }]);
    };
    const now = pad.proof(account.accountID, h.clock.now);
    await refused(new TestDevice());
    // Another key under the iPad's id, with a good signature and without one.
    const posing: TestDevice = Object.create(new TestDevice(), { id: { value: pad.id } });
    await refused(posing);
    await refused(pad, { device: { ...now, signature: posing.proof(account.accountID, h.clock.now).signature } });
    // Made for another account, or a while ago.
    await refused(pad, { device: pad.proof(crypto.randomUUID(), h.clock.now) });
    await refused(pad, {}, { accountID: crypto.randomUUID() });
    advance(h, 301);
    await refused(pad, { device: now });
    // Removed.
    const last = (await collect(h, account, pad)).json().head;
    const vault = (await h.app.inject({ method: "GET", url: "/v1/vault", headers: account.auth })).json().head;
    expect((await rotate(h, account, rotation(account, { list: last, vault }).rotation)).statusCode).toBe(200);
    await refused(pad);
  });
});
