# 1. The formats of Keys Cloud, before anyone's data is in them

Date: 2026-12-27. Status: accepted, being built (the table says what is in).

## Context

Keys Cloud keeps, on a server that can read none of it, the vault's versions, the list of devices
trusted with it, the envelopes that open its key, and the keys one device sends another. The first
formats (`/1`) were written for the Mac app alone. No account exists and nothing was ever stored in
them. A web vault is planned at `app.keys.serkover.com`, and it has to read the same bytes with what
every browser already has. After the first real account, each change here becomes a migration of
data nobody but its owner can open.

## Decision

The formats change once, now, and are called `/2`. They stay a draft while the table below is
being built and until someone outside the project reviews them. Then they are frozen: any later
change is a `/3`, with a way to read `/2`.

| Change | Why | State |
|---|---|---|
| AES-256-GCM instead of ChaCha20-Poly1305 | Every browser has it in WebCrypto: no cryptography library in the page, and keys the page can use but not export | In |
| The password's salt is the account's (its id and the salt the server keeps), without the email | The app made up a salt of its own, which the server refuses: no sign-up could have worked. And changing the email no longer means deriving everything again | In |
| Signatures cover the content's hash, not the content | A device that is far behind checks the chain without downloading every old vault | To do |
| Each vault version names the device list it was written under | The server can't hide that a device was removed | To do |
| Roles in the device list: Mac, recovery kit, later a browser | The kit can add a device and do nothing else | To do |
| Removing a device, the new key and the vault under it go in one write | A crash halfway locks nobody out | To do |
| A receipt signed by each device after a rotation | "Removed" is shown on the devices' word, not the server's | To do |
| A lowest format accepted, which only goes up | A hostile server can't serve an older, weaker format | To do |

A label inside a derivation or a signature (`keys-cloud/password-wrap/2`) has a number of its own,
which goes up only when what it names changes. So some still say `/1`.

## What was weighed

- **Keeping ChaCha20-Poly1305** with a JavaScript library in the browser. It works, but adds a
  dependency at the most sensitive point and leaves the vault key as bytes in the page's memory.
- **Random nonces with AES-GCM.** One key must not seal more than about 2³² messages with random
  96-bit nonces. The vault key seals one message per vault version and per device list, and every
  other key seals one or a few, so the limit is out of reach.
- **Compiling KeysCore to WebAssembly** instead of a second implementation in TypeScript. It is
  built on CryptoKit, would need a looser content security policy, and would keep keys in memory.
- **A salt from the email**, as in the first format. It guards against one salt being handed to
  many accounts, which the account's id already does, and the account secret key (128 random bits
  the server never sees) makes precomputing guesses useless either way.

## Consequences

- The vault on the Mac doesn't change: `vault.keys` and exported backups stay ChaCha20-Poly1305.
- `cloud/vectors/vectors.json` holds what KeysCore sealed and signed, with the (throwaway) keys that
  open it. The Swift tests and the API's tests both open and check all of it, the API's with
  WebCrypto, so a change on one side alone fails.
- `/1` is refused everywhere. There is nothing to migrate.
