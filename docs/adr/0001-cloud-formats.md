# 1. The formats of Keys Cloud, before anyone's data is in them

Date: 2026-12-27. Status: accepted, all of the table is in; a review from outside is to come.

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
change is a `/3`, whose apps also read and write `/2`.

| Change | Why | State |
|---|---|---|
| AES-256-GCM instead of ChaCha20-Poly1305 | Every browser has it in WebCrypto: no cryptography library in the page, and keys the page can use but not export | In |
| The password's salt is the account's (its id and the salt the server keeps), without the email | The app made up a salt of its own, which the server refuses: no sign-up could have worked. And changing the email no longer means deriving everything again | In |
| Signatures cover the content's hash, not the content | A device that is far behind can check the chain without downloading every old vault | In |
| Each vault version names the device list it was written under, and each list the newest vault version | Both chains have one order that everyone can check: a removed device can't add a version after it left, and the next version gives away a server that hides the removal | In |
| The server keeps a version's signed header when its contents go, and the contents of older versions for a while | A device new or far behind always finds the chain whole, and a vault that someone emptied can be brought back | In |
| The device list names the recovery kit, and says what each device may do: the app, or later a browser | Whoever lost every Mac gets a new one trusted with the kit, and that is the only list it can sign | In |
| Removing a device, the new key and the vault under it go in one write | A crash halfway locks nobody out | In |
| A removal can go around what no device takes: a list nobody can open, or a version by a device nobody trusts | A device in the wrong hands can add one, and would block its own removal | In |
| The recovery kit can confirm a removal, and set a new authenticator | The phone that was lost often had the authenticator | In |
| What is sealed can be written only one way | Swift and JavaScript read a name given twice differently, so one list could say one thing to the app and another to the web vault | In |
| A receipt signed by each device after a rotation | "Removed" is shown on the devices' word, not the server's | In |
| An account's format only goes up, and an app too old for it says so | Nobody can make a device take an older, weaker format again | In |

A label inside a derivation or a signature (`keys-cloud/password-wrap/2`) has a number of its own,
which goes up only when what it names changes. So some still say `/1`. The formats themselves share
one number: they change together (see "When the formats change again").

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

This doesn't catch a server that simply stops showing a device anything new. The others see it from
the receipts, or from there being none.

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
- **A sheet is in force once.** The app that changes the keys refuses one that any earlier list
  named, and so does the server. Put in force again, it would give back a removed device the
  recovery key and the secret key it knew.
- **The list names the kit in the clear** (an id and a public key), so the server can take what it
  signs. That tells the server only that a kit exists.
- **A list says who added each device, and when, once**: whoever signs it in. Nobody can say later
  that someone else did.
- A role a device doesn't know makes the list unreadable to it, not a device trusted with who knows
  what.

## How what is sealed is written

Three things are sealed as JSON: the device list, the keys sent to a device, and the vault. Each can be
written in one way only, and whoever opens one refuses it unless every byte is as it has to be. So
no device can be shown something else than another by how it was written, and it doesn't matter
which of two repeated names a language keeps.

- **The form is RFC 8785** (the JSON Canonicalization Scheme): names in order, no spaces, UTF-8, and
  a character escaped only where it has to be. Nothing here was made up for Keys.
- **Numbers are whole, and within ±(2⁵³ − 1).** Each language writes fractions its own way, and
  JavaScript rounds larger ones. A date is a count of milliseconds.
- **Names are visible ASCII, without quotes or backslashes.** Swift takes two spellings of an accent
  for one name, and JavaScript for two. What a person names goes in a value, never in a name.
- **Lists and objects go 64 deep at most,** where the languages would each stop at a point of their own.
- **A field nobody knows is refused, not dropped,** in the device list and in the keys sent. So a new
  field in either is a new format. The vault is held only to the form here: what fields it has is for
  the app to say, and an app that finds one it doesn't know must keep it.
- **Keys retired are listed oldest first,** the only list whose order says nothing.
- **The vault's padding is zeros, up to the first whole block,** so nothing hides after it.
- **It is refused like anything that doesn't open,** by every device alike. So a list written another
  way can be gone around, unless it came with a change of keys, and a vault brought back.

The app and the web vault have this rule in code of their own. `cloud/vectors/canonical.json` lists
what both take and what both refuse, and the tests of each go through all of it.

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
- **A passkey is no way in for a new device.** The password and the kit open the newest key or none,
  because the secret key and the recovery key change with it. What a passkey gives never changes, so
  its envelope from before the removal still opens, and a new device holds nothing to tell it by: a
  server on the removed device's side could start it on that device's branch. So a passkey opens the
  vault only on a device that already holds the account's lists.
- **A device that hasn't read the removal still trusts the device removed.** A server on that
  device's side could keep it there, going on with what the device writes. The honest devices then
  part from it for good, and the receipts give that away.

## Who knows a device was removed

"Removed" on the Mac that did it says only that the server took it. Each of the others trusts the
device removed until it reads that, and the server decides when. So each app signs how far it has
read, the list and the version of the vault, and the others read what it signed.

| What an app's receipt says | What it means |
|---|---|
| A list since the last change of keys, one this device has too | When it signed, it trusted none of the devices removed |
| An older one, or there is none | It may be off, or the server may be keeping it in the dark |
| A list or version this device has another of, by the same number, or a version that can't follow on from this device's lists | The server showed the two different things |

- **The server can't make one up, only keep one back.** So the person sees which of their devices
  never confirmed, and can go and look at it. That is all a receipt can do: a device that is off
  and one kept in the dark look the same from afar.
- **It names the list by its hash, and counts only if this device has that very list.** The device
  removed can change the keys too, for whoever still trusts it. That list can have the same number
  and the same epoch.
- **It names the vault's version as well,** which shows two devices kept apart with nobody removed.
  It also shows that there is more to read: if a receipt names what the server says isn't there,
  the server is hiding it from whoever is looking, not from the device that signed.
- **It says what was, not what is.** A device put back from a backup made before the removal trusts
  the removed one again until it catches up, and a server could go on showing its receipt.
- **It takes no session.** A device whose session ended collects its new keys without one, and says
  so the same way. Its signature is all there is to check.
- **A browser gives none.** Its code comes from the server each time, so its word would be the
  server's.
- **Its date is the device's word,** and shown, never trusted. What counts is what it names.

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
- **There is always a point to go back to.** The signed header of every version stays, so a new Mac
  finds its way there whatever was written since, even when the stolen Mac is the only one.
- **A stolen Mac can fill the account only until it is removed.** A removal may go a quarter past the
  quota. The lists since the last change of keys may take only an eighth of it, and the versions'
  headers another, because neither is ever dropped. Those from before that change no longer count.
  Otherwise a Mac nobody suspects could fill its part again after each change of keys, until nothing
  fits any more. The keys change ten times a day at most, which bounds what an account leaves behind.

## What is kept of older versions

A device needs the headers of the versions it missed and the contents of the newest. The contents of
the others are for something else. A device in the wrong hands can write an empty vault, or one that
doesn't open, and it counts like any other version. When that device was the only one, the server has
the only good copy.

- **They stay for 30 days after a later one took their place,** however old they were by then. What
  the vault said for the last two months is still there the day after someone empties it.
- **They take half of the quota at most, and give way to whatever else needs the room.** Nobody is
  ever stopped from writing for their sake.
- **For room, the device whose versions take the most loses some.** A device can't write as another
  (they are told apart by the key that signs), so one in the wrong hands takes its share of the room
  and no more. The last version each device wrote goes after all its others, so what the owner saved
  on another device a minute before the thief began is there.
- **Of its own, the first to go is the one missed least,** because a stolen Mac may have written the
  good ones too. That is the one that leaves the shortest time without a version, for its size and
  for how long ago it was. What is left is close together in the last days and further apart before,
  as in most backups. A thousand written in an hour are an hour between them, and don't push out one
  from the day before.
- **The first one a device has goes only after all those between it and the last.** So there is always
  one from before the theft for the 30 days, however long the thief goes on writing.
- **How close to the theft it is depends on the size of the vault,** since half of the quota holds
  some 95 versions of 1 MiB, and 9 of 10 MiB. The API's README has the numbers.
- **The chain vouches for them.** Each header names the hash of the one before, so the version a
  device holds answers for every earlier one, and the server can't pass off another as the one from
  last week. The keys from before a change of keys are in the newest list.
- **What someone deletes is still there, sealed, for 30 days or a little longer,** under a key that a
  device removed since may know. That device could read it before it was deleted. It would need the
  server's help to read it now.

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

## When the formats change again

A `/3` comes when something in `/2` turns out weak, or can't say what is needed. By then there are
accounts in `/2`, and apps that read nothing else. A server on an attacker's side would rather have
everyone stay where the weakness is, so what `/2` has to get right now is how it is left.

- **One number for everything, and the device list in force says which.** Whatever is written under a
  list is in that list's format and no other. It needs no field of its own: the number is already in
  what is signed, and every device has to read every list anyway, so an app that can't read the
  newest one can't go on with the rest either.
- **The next list keeps the number or goes up, and never goes down.** A device remembers the one it
  reached. An app put back to an older version can't read what the device kept, and says why, instead
  of going on from it or starting over.
- **It goes up only with a change of keys.** Everything left in the old format (an envelope, a
  delivery, an old recovery sheet) was made for keys that no longer open or sign anything new. So
  the rule that an old key opens nothing new covers the old formats too, with nothing to keep track
  of. And like any change of keys, it is not gone around.
- **An app that meets a later format says it needs updating,** and writes nothing until then. It
  reads the format before anything else. It never takes a later one for something damaged, or for a
  device's doing, which would end in removing whoever updated first.
- **Each app says the newest format it reads,** in its receipt. So the account goes up once every app
  in it is ready, and the person is told which one isn't. The server can hold a receipt back, and so
  put that off. Then the person sees a device that is up to date and doesn't show as such, and can go
  ahead without waiting for it.
- **A new device hears the account's format first of all when it is paired,** and if its app is too
  old it stops there, before it is in any list.
- **The server says the account's format before the password is used** (`/login/start`), so that an
  old app asks for an update instead of saying that the password is wrong. It is only the server's
  word, and a device that remembers a later one goes by that. A new device told an earlier one would
  derive what signs in the old way. What the server gets from that is no use for guessing the
  password, as long as the account secret key goes into it and what turned out weak isn't that very
  step. The first list then tells the app the truth.
- **A new account starts in the newest format its app has.** An app offered an earlier one by the
  server doesn't sign up: there would be no earlier list to give that away.

Going up protects what comes after. What the server already has in the old format it can keep, and
the same vault is in it.

**What no later format may change,** because it is how a `/2` app knows one: the field `format`,
written `keys-cloud-<kind>/<number>`, on the kinds of things there are now and where it is now (a
version's is in its `link`, the lists are in `lists`).

**What is left for whoever writes `/3`:**

- Its app also writes `/2`, in every account that hasn't gone up. Whatever it writes there, receipts
  and envelopes included, is in the account's format and not in the app's newest. One receipt in
  `/3` would have every `/2` app of the account asking for an update.
- The server holds everything it takes to the format of the account's newest list, by the same rules
  as the devices. It goes on taking receipts that say `reads` is 2: those are the ones that say who
  isn't ready.
- An app reads a delivery and an envelope only in the format of the list they come with.
- The account goes up only when the person's apps are ready.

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
  with the sheet and the password. It would keep whoever lost every device out for those days. The
  server now tells the owner by email at once, without which a wait would be no use, but by then
  whoever did it may have read the vault. Left for the outside review.
- **Leaving what no device takes in the chain, and teaching devices to skip it.** The server would
  never drop anything, but every device, the web vault too, would need rules for what may be
  skipped, and one wrong rule there hides a removal. Going back needs none.
- **Letting a removal go back past whatever the removed device wrote,** without saying where the
  chains stood. It would win any race, but the others may already hold something good it wrote, and
  would be left with a history of their own. Stopping that device first does the same without that.
- **Keeping the versions of the last day, the last twenty, and one a day for a month,** as the plan
  first said. Twenty-one versions written in a minute push out the last twenty. A day's worth can be
  any number, so it either fills the account and stops everyone from writing, or needs an order to be
  dropped in, which is the whole question.
- **One order for every device's versions,** by time and size alone. A thief that wrote the same vault
  again two seconds after each save would make every one of them look like the thief's.
- **Dropping the one that stood for the shortest time.** A thief can't make time up, but neither can
  the owner. Once the room was full, each day's version had stood for less than those before it, so
  the new ones went and the old ones stayed. A vault of 10 MiB would have gone back three weeks.
- **Keeping what some device hasn't read yet,** as the server first did. It took a Mac's word for how
  far it had read, a Mac left in a drawer filled the account, and one that kept up let the good
  versions go.
- **Taking a new version of the vault for a receipt,** since each names the list it was written
  under. It proves as much, but a device that only reads writes none, and may never.
- **Holding back "removed" until every device confirms.** One in a drawer would hold it for months,
  and the keys have changed for good either way. The app says who hasn't, instead.
- **A field in the list with the lowest format accepted,** as the plan first said. It would allow a
  time with both formats in use. But an app that can't read the new one can't read the list that says
  so, so there is no such time, and the field could only disagree with the list's own number.
- **A number for each format.** A list in `/3` with versions in `/2` would be one more combination to
  check for each pair, and the weakest one allowed is what counts.
- **A binary form (CBOR, Protocol Buffers)** for what is sealed. Each has a canonical form too, but it
  would take a library on both sides, at the point where a mistake costs most. JSON is already there.
- **Refusing only names given twice.** Neither Swift nor JavaScript says when it finds one, so it would
  take a reader of our own all the same, and leave every other difference open.
- **The kit as one more device in the list.** Each rule about devices would need its exception for
  the kit, and one forgotten would let a sheet of paper write the vault.

## Consequences

- The vault on the Mac doesn't change: `vault.keys` and exported backups stay ChaCha20-Poly1305.
- `cloud/vectors/vectors.json` holds what KeysCore sealed and signed, with the (throwaway) keys that
  open it. The Swift tests and the API's tests both open and check all of it, the API's with
  WebCrypto, so a change on one side alone fails.
- What the server and the web vault share is in `cloud/core`: the shapes, what each signature and
  seal covers, and how what is sealed is written. It uses nothing of Node's, so it runs in a browser.
  (What the recovery kit signs is still the API's alone, until the web vault needs it.)
- The vault as the Mac keeps it isn't in this form (its dates are fractions, and so is where each item sits). What the app sends to
  the cloud has to be written anew, and KeysCore refuses to seal anything else.
- `/1` is refused everywhere. There is nothing to migrate.
