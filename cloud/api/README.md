# Keys Cloud API

Stores what Keys devices seal and never holds a key that opens it. The formats and the checks devices make are in `Sources/KeysCore`, and why they are as they are in [docs/adr/0001-cloud-formats.md](../../docs/adr/0001-cloud-formats.md).

## What it checks
- **Shapes and sizes** of everything devices send (KeysCore's JSON, byte lengths, canonical base64).
- **Who signed it**: each device registers its signing key when it signs in, proving it holds it (a signed, timestamped statement). Vault versions, device lists and deliveries are taken only when signed by the device whose session sends them; a device list may also be signed by the account's recovery kit, whose public key the newest list names (someone who lost every device, getting a new one trusted). The server can't judge whether a device *should* be trusted (devices check the list themselves), but a stolen session token alone can't add to either chain, nor collect the keys sent to a device.
- **The chains**: a vault version or device list is taken only if it is the next one (number one up, naming the hash of the head) and names where the other chain stands: a version the newest list, a list the newest version. So two devices can't both write version N, and nothing is written under a list already replaced. A refusal (`notNext`) says where both chains are. A list keeps the epoch (`wrongEpoch`) and the recovery kit (`wrongKit`) of the one before. Only a rotation changes them, both at once and one epoch up, and the kit can't sign one. The hash is computed exactly as KeysCore does (`cloud/vectors`, written by KeysCore and opened by the tests of both, keeps the two in step).
- **A rotation is all or nothing**: removing a device, or changing the keys with nobody leaving, is one call (`POST /rotation`) and one transaction. It carries the device list without who left, the vault under the new key, the envelopes that open it, the new keys sent to each device that stays, and the login secret from then on, which can't be the one until then. Every part must name the others, or none of it is taken. The devices that stay are those the keys are sent to; the server forgets every other, one signed in and never trusted included.
- **Sign-in**: the login secret (a key derived from the master password and the account secret key) hashed with scrypt, plus an authenticator code (TOTP), each code good once. Codes are counted only after a correct login secret, ten per 15 minutes, reserved atomically, so a stranger can't lock anyone out and parallel requests can't try more. Attempts are also limited per address (behind `TRUST_PROXY_HOPS` proxies). An email without an account gets made-up values that stay the same and the same answer to a wrong secret, so the API doesn't say whether one exists.
- **Confirmation for what can't be undone**: a rotation, replacing envelopes, ending another session and forgetting a device ask again for the login secret and a fresh code.
- **The session, again, as it writes**: a device removed while its request was on its way writes nothing, and doesn't sign back in with the login secret just replaced.
- Envelopes are replaced all at once, exactly at the newest device list's epoch.
- **The keys a rotation sent** (`POST /deliveries/collect`) are given to the device they're for, on its proof and with no session: it can't sign in without them. They stay until the next rotation, one per device (the newest keys open the earlier ones), so there's nothing to take or delete.
- **Room**: 256 MiB per account (`QUOTA_MIB`), and a quarter more for a rotation, so a device that filled the account can still be removed. Reads are capped at 8 MiB per request. Old vault versions go once every registered device has gone past them (asking for what follows N says a device holds N); the head always stays. A device that never comes back holds them until it is removed.

### What the apps must do
- **Removing a device**: make the new recovery sheet first and have the person keep it, because the one they had stops working the moment the rotation is taken. They keep the old one too, and destroy it only once the rotation is known to be taken: until then it's the good one. Then send KeysCore's `KeyRotation`, made from the newest list and version. `notNext` means another device wrote first: read what's missing and make it again with the same sheet (the code serves again, unless the other write landed in the same instant). `noSuchDevice` names listed devices the server doesn't know: they leave the list too.
- **No answer to a rotation, `loginFailed` or `signedOut` out of nowhere, or a list of a later epoch**: `POST /deliveries/collect`, with the version of the last list read. If there are keys of a later epoch, they go through KeysCore's `receiveRotation` with the lists up to the one they name, before any is used. If not, nothing changed: a rotation without an answer is sent again (only one can be taken, and `notNext` tells if the first was after all).
- **Forgetting a device** (`POST /devices/:id/remove`) is only for one that signed in and was never trusted. One that holds the keys goes by a rotation.
- **The other devices' sessions** go on after a rotation. A token reaches only what's sealed; where one may have been stolen, end that session (`POST /sessions/:id/end`).
- **Passkeys** don't survive a rotation: only the passkey gives what seals its envelope, so each is added again (`PUT /envelopes`).
- **Pairing**: any session of the account can open a channel, which closes the one open before (a nuisance at worst: only the opener's session and the token holder write to it).

### What it doesn't stop yet
- **A list no device can open.** The server can't tell, so a trusted device in the wrong hands, unlocked, can add one that every other refuses, and nothing can follow it: no later list, and no rotation to remove that device. A rotation is to be able to go around it.
- **Whoever lost the authenticator** can't confirm a rotation, and a lost phone often had it. The recovery kit is to confirm one instead.

Both are in the table of [ADR 1](../../docs/adr/0001-cloud-formats.md), to do before any real account.

It doesn't read what's sealed: devices open it, check every signature against the device list, and don't trust the server with any of it.

## Endpoints (`/v1`)
| | |
|---|---|
| `POST /signup/start`, `/signup/finish` | Account id, salt and authenticator seed; then the login secret, a code, the device's proof, the envelopes and the first device list |
| `POST /login/start`, `/login/finish` | Salt and rounds for an email; then login secret, code and the device's proof, for a session |
| `POST /logout`, `GET /account`, `GET /sessions` | Sessions (Bearer token) |
| `POST /sessions/:id/end`, `POST /devices/:id/remove` | End another session, or forget a device never trusted (with confirmation) |
| `POST /rotation` | Remove devices and change every key, in one write (with confirmation) |
| `GET`/`PUT /envelopes` | The vault key, sealed per way in (`PUT` with confirmation) |
| `GET /vault?after=N`, `POST /vault` | Vault versions |
| `GET /devices?after=N`, `POST /devices` | Device lists |
| `POST /deliveries/collect` | The new keys a rotation sent this device, and the device lists after N (with its proof, no session) |
| `POST /pairing`, `PUT`/`GET /pairing/:id/:slot`, `DELETE /pairing/:id` | The pairing relay: commitment, challenge, request, delivery |

## Running
```bash
pnpm install
pnpm test        # PGlite: no database to set up
TEST_DATABASE_URL=postgres://… pnpm test   # or against a real Postgres (a database per test)
DATABASE_URL=postgres://… SECRETS_KEY=$(openssl rand -base64 48) pnpm build && pnpm start
```

Environment: `DATABASE_URL`, `SECRETS_KEY` (32+ characters; encrypts authenticator seeds at rest), `PORT` (3480), `WEB_ORIGIN` (the web app's https origin, once it exists), `SESSION_DAYS` (30), `AUTH_PER_MINUTE` (10), `TRUST_PROXY_HOPS` (1: how many proxies in front set `X-Forwarded-For`; 2 behind Cloudflare and Traefik. The API's port must not be published, or a client could be the first hop and choose its own address), `QUOTA_MIB` (256).
