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
| Signatures cover the content's hash, not the content | A device that is far behind can check the chain without downloading every old vault | In |
| Each vault version names the device list it was written under, and each list the newest vault version | Both chains have one order that everyone can check: a removed device can't add a version after it left, and the next version gives away a server that hides the removal | In |
| The server keeps a version's signed header when its contents go | A device new or far behind always finds the chain whole | To do |
| The device list names the recovery kit, and says what each device may do: the app, or later a browser | Whoever lost every Mac gets a new one trusted with the kit, and that is the only list it can sign | In |
| Removing a device, the new key and the vault under it go in one write | A crash halfway locks nobody out | In |
| A removal can go around what no device takes: a list nobody can open, or a version by a device nobody trusts | A device in the wrong hands can add one, and would block its own removal | In |
| The recovery kit can confirm a removal, and set a new authenticator | The phone that was lost often had the authenticator | In |
| What is sealed can be written only one way | Swift and JavaScript read a name given twice differently, so one list could say one thing to the app and another to the web vault | To do |
| A receipt signed by each device after a rotation | "Removed" is shown on the devices' word, not the server's | To do |
| A lowest format accepted, which only goes up | A hostile server can't serve an older, weaker format | To do |

A label inside a derivation or a signature (`keys-cloud/password-wrap/2`) has a number of its own,
which goes up only when what it names changes. So some still say `/1`.

## How the two chains fit together

A vault version names the list in force, and a list names the vault's newest version when it was
written. So a version has exactly one list it can name: the newest whose vault version comes before
it.

```
list 1 ◄── version 1 ◄── list 2 (removes the phone) ◄── version 2
```

- **A version naming a list already replaced is refused.** A removed device, with the key it kept
  and a server that takes what it writes, still can't add a version, nor swap one from before it
  left: the list that removed it names the last version there was, and through it all the others.
- **A version naming a list a device hasn't read** tells it to read the lists first. A server that
  says there is none is caught.
- **What a device wrote while trusted stays good** after it is removed: it is checked against the
  list of its time, not today's.
- **A new device starts from the version its list names**, instead of trusting the first one the
  server shows.
- The server takes a version or a list only when what it names is where the other chain stands, so
  writing is a compare-and-swap over both. Whoever comes second reads what it missed and writes
  again.

This doesn't catch a server that simply stops showing a device anything new. The receipts are for
that.

## Who may sign what

| | The vault's versions | Device lists, keys sent to a device |
|---|---|---|
| The app (a Mac, an iPhone) | Yes | Yes |
| A browser | Yes | No: its code comes from a server each time |
| The recovery kit | No | One list that adds one app, the rest as it was |

- **The kit is not a device.** It is a field of the list, its key derived from the printed recovery
  key. So the rules for devices never apply to it by accident, and using it leaves a mark on every
  device: the one it added says so.
- **A new vault key always comes with a new kit, and a new kit with a new key.** A device removed,
  or whoever found an old kit, may know the old one. It opens nothing that comes after and signs
  nothing that counts. In turn, the kit in hand opens the newest key or none, so a server can't
  hand someone recovering the account as it was before the last change of key.
- **The list names the kit in the clear** (an id and a public key), so the server can take what it
  signs. That tells the server only that a kit exists.
- **A list says who added each device, and when, once**: whoever signs it in. Nobody can say later
  that someone else did.
- A role a device doesn't know makes the list unreadable to it, not a device trusted with who knows
  what.

## When a device is removed

It keeps whatever it saw, so every key it knew is replaced: the vault key, the account secret key
(and with it what signs in) and the recovery kit. The master password and the authenticator stay:
without the new secret key they sign nobody in. "Change the account's keys" does the same with
nobody leaving. One value, `KeyRotation`, carries all of it, and the server takes it whole or not at
all:

| Part | Without it |
|---|---|
| The device list without the device, naming the new kit | Nobody would know it left |
| The vault's next version, under the new key | A new Mac, holding only the new key, couldn't open the vault, and one behind would be stuck |
| The envelopes, by the password and by the new kit | Nobody could sign in on a new Mac |
| The new keys, sent to each device that stays | They would be left out |
| What signs in from then on | The removed device could sign in again |

- **The device that writes it is sent the keys too.** If it stops before hearing back, it finds them
  waiting, or finds that nothing changed and sends it again. Only one can be taken.
- **A device collects its keys with its own key, and no session.** Its session may have ended before
  it heard of the removal, and it can't sign in without the new secret key. The device lists come
  with them, because it uses no key before checking who sent it.
- **The person has the new recovery sheet before it is sent,** and keeps the old one until it is
  known to be taken. Sent first, a crash would leave them with a sheet that no longer works. With the
  old one destroyed first, a refusal would.
- **It carries what signs in until now, made from the same typed password.** Were it mistyped, the
  server refuses all of it, instead of the vault ending under a password nobody knows.
- **The devices that stay are those the keys are sent to.** The server forgets every other, so none
  is left in by an oversight.
- A new vault key is taken in no other way.
- A browser is sent the vault key alone, never the account secret key.
- **A device that hasn't read the removal still trusts the device removed.** A server on that
  device's side could keep it there, going on with what the device writes. The honest devices then
  part from it for good, and the receipts are to give that away.

## When something no device takes gets in

The server can't tell a list that opens from one that doesn't, nor who is trusted. A stolen Mac,
unlocked, can add a list that every other device refuses. A device that signed in and was never
trusted can add a version of the vault. What comes next has to follow on from it, so nobody could
write again, and the device that did it couldn't be removed.

```
list 1 ◄── version 1 ◄── list 2 (nobody can open it) ◄── version 2
                    ◄── list 2 (the removal, from the last good point) ◄── version 2
```

- **A removal can follow on from the last point every device takes.** What came after it goes in the
  same write, and the chains go on with nothing missing. So no device learns to skip anything, and
  what they accept is as strict as it was.
- **Every device refuses the same things,** once it has read all there is. The checks look at what
  was written, never at a clock or at something one device alone knows. A new Mac starts at the
  version its newest list names, so the others take that list's word for it too. So no device that
  stays holds what goes. If one app is wrong about it, the server stops it when the writer stays,
  and any device that had taken it finds out at once.
- **Whoever sent it leaves,** even if it signed with the recovery kit. The server refuses anything
  else, so nobody who stays loses what they wrote.
- **It is for what a device wrote, and only that.** A gap or two histories can only come from the
  server, and no removal answers that. A format the app doesn't know means the app is out of date.
  That is why a new kind of device needs a new number for the format: an older app would otherwise
  take a good list for a bad one.
- **A device that writes again and again** to stay ahead of its removal is first forgotten by the
  server, with the password and a code. That ends its sessions, and it can't sign in again.
- **It doesn't undo a removal.** A change of keys is not gone around, by anyone.
- **The sheet and a new Mac are enough,** when the stolen one was the only one. The kit's list that
  gets the new Mac trusted and the removal go in one write. The kit's list may name one device more
  and weigh a quarter more than any other, so nobody without the sheet can fill the list to keep the
  new Mac out.
- **There is a point to go back to.** The server keeps the newest version that every device holds,
  and each one that a list since the last change of keys names, even once there are later ones. So
  adding a list nobody opens and then writing on doesn't drop the version before it, even when the
  stolen Mac is the only one. A new Mac may still find a gap on its way there, until the server
  keeps the signed headers of what it dropped (still to do, in the first table).
- **A stolen Mac can fill the account only until it is removed.** A removal may go a quarter past the
  quota. The lists since the last change of keys may take only an eighth of it, because lists are
  never dropped.

## When the authenticator is lost

The recovery kit stands in for its code in two things: confirming one removal, and setting a new
authenticator. Whoever lost only the authenticator needs the second alone. Whoever lost every device
sets a new authenticator and signs in on a new Mac. The kit gets that Mac trusted, and it removes the
rest, in the same write.

- **Never in place of the password.** The sheet has the account secret key and the recovery key, so
  with the password it is now all it takes to get into the account, with no authenticator. That is
  the price of not being locked out for good by a lost phone. The sheet without the password still
  signs nobody in, and neither does the password alone.
- **Passwords tried with the sheet are counted.** It leaves only the password to guess, so ten wrong
  ones make the kit wait a quarter of an hour. Someone without the sheet can't cause that wait.
- **The kit signs, and is never sent.** Each signature is for one thing, within five minutes: this
  removal (its list, and what signs in after it) or this authenticator, for this account. No device
  takes either for a list or a version.
- **Only the kit in force counts,** the one the newest list names. A removal is confirmed by the
  sheet the person already had, and from then on by the new one.
- **The new authenticator proves itself first,** with a code. One set up wrong would shut its owner
  out again.
- **With the kit it takes no session.** Someone who lost everything is signed in nowhere, and signing
  in takes the code they no longer have. Whoever still has the old authenticator can sign in, so its
  code changes it only from there. Otherwise one code given away would be the whole account.
- **The last one set stays.** A request that comes late, or again, doesn't put an older one back. The
  order goes by the clock of the device where the kit signed, which may be five minutes off.
- **It works on a full account.** Like a removal, the list that gets the new Mac trusted has room
  kept for it. A thief could otherwise fill the account and shut its owner out.
- **It signs nobody out.** A phone lost with the authenticator in it is still to be removed.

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
- **Checking versions against today's list**, as the first format did. A device catching up would
  refuse what a device since removed wrote in good faith, and nothing would tell a version slipped
  in after the removal from one written before.
- **Keeping the kit when a device is removed**, so nothing has to be printed again. The Mac removed
  may have kept the kit it once showed, and the kit's sheet also has the account secret key, which
  changes then anyway.
- **A removal in steps**, with the app going on from where it stopped. Each step needs a state in
  between that every device understands, and a Mac lost halfway leaves the account in one of them.
- **Keeping the login secret when a device is removed.** The password didn't change, but the device
  knows the secret key: whoever has both, and a code, would sign in again.
- **Printed one-time codes for a lost authenticator.** They would be one more thing to keep, and a
  secret that travels to the server. The sheet is already there, and already able to sign.
- **A wait of some days before the kit's new authenticator counts,** so the owner could stop someone
  with the sheet and the password. It would leave a stolen phone in the account meanwhile, and
  nothing tells the owner yet. To weigh again once the server can write to them.
- **Leaving what no device takes in the chain, and teaching devices to skip it.** The server would
  never drop anything, but every device, the web vault too, would need rules for what may be
  skipped, and one wrong rule there hides a removal. Going back needs none.
- **Letting a removal go back past whatever the removed device wrote,** without saying where the
  chains stood. It would win any race, but the others may already hold something good it wrote, and
  would be left with a history of their own. Stopping that device first does the same without that.
- **The kit as one more device in the list.** Each rule about devices would need its exception for
  the kit, and one forgotten would let a sheet of paper write the vault.

## Consequences

- The vault on the Mac doesn't change: `vault.keys` and exported backups stay ChaCha20-Poly1305.
- `cloud/vectors/vectors.json` holds what KeysCore sealed and signed, with the (throwaway) keys that
  open it. The Swift tests and the API's tests both open and check all of it, the API's with
  WebCrypto, so a change on one side alone fails.
- `/1` is refused everywhere. There is nothing to migrate.
