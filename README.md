<div align="center">
  <img src="Resources/icon-1024.png" alt="Keys" width="96" height="96">

  <h1>Keys</h1>

  <p>Everything you need to pick a project up again — context, environment variables, accesses and
  passwords — encrypted on your Mac and opened with Touch ID.</p>

  <p>
    <a href="https://github.com/guimusk/keys/actions/workflows/ci.yml"><img src="https://github.com/guimusk/keys/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-b8a4f8" alt="MIT license"></a>
    <img src="https://img.shields.io/badge/macOS-26%2B-0d0d0d" alt="macOS 26+">
    <img src="https://img.shields.io/badge/Swift-6.2-F05138" alt="Swift 6.2">
  </p>
</div>

Months after you last touched a project, a bug report arrives. Where is the code? How do you run
it? Which `.env` did production use? What was the database password, and why was it built this
way? Keys keeps those answers together, one project at a time, in a vault that never leaves your
Mac.

**Keys** is the app's name in every language, in the app and in Finder, the Dock and the menu bar.
Its icon is a solid key pointing down.

> **Language note:** the app's interface follows your Mac's language: Portuguese (Brazil), English or
> Spanish, and English on a Mac set to any other language. Code, comments and docs are in English.

## Contents

- [What is ready](#what-is-ready)
- [Features](#features)
- [How the vault is protected](#how-the-vault-is-protected)
- [Requirements](#requirements)
- [Getting started](#getting-started)
- [Development](#development)
- [Project layout](#project-layout)
- [Contributing](#contributing)
- [License](#license)

## What is ready

| Part | State |
| --- | --- |
| **Keys for Mac** | In daily use. Everything below describes it. It has no account and talks to no server of ours. |
| **Keys Cloud** (`cloud/`, the cloud files in `Sources/KeysCore`) | Not deployed, not used by the app, and with no accounts. The [formats](docs/adr/0001-cloud-formats.md) and the server's API are written and tested, and a review from outside comes before anyone's data does. |
| **A web vault and an iPhone app** | Planned on top of Keys Cloud. Neither can be used yet. |
| **[keys.serkover.com](https://keys.serkover.com)** (`site/`) | The project's page, in Portuguese. |

## Features

**Start page**
- A card for each project, and how much the vault holds.
- What is worth a look: accesses without a password, projects without context, and a reminder when
  the last exported backup is more than a month old.
- **Password review**: passwords seen in known breaches, used in more than one place, weak, or older
  than two years, the most pressing first. Breaches are checked again every week, and the password
  itself is never sent (see [SECURITY.md](SECURITY.md)).

**Projects**
- **Projects inside projects**: a company and its products, a product and its services, as deep
  as you need. The sidebar shows the tree, with every group folded when the app opens (the open
  project's groups unfold to show it), in the order you drag them into. Deleting a project keeps
  its subprojects, one level up.
- A project per thing you maintain, with a one-line summary, tags, a color and a symbol (line, bold
  or filled), a picture of yours, or a site's icon.
- **One list per project**: its accesses, variables (in sets with a title), keys and links together. Chips
  show one kind at a time (**Tudo**, **Acessos**, **Variáveis**, **Chaves**, **Links**), next to a
  search over names, usernames and addresses (never values) and a button to add any of them.
- **Context**, in a tab of its own: free Markdown text for how to run it, how it's deployed, where
  things are, the decisions taken, gotchas and who to ask. An outline gets you started.
- The project's folder on your Mac, opened in Finder or Terminal with one click, and its links:
  repository, production, dashboards, docs.
- **Archive** what you no longer work on: it leaves the sidebar, searches and the menu bar, with
  nothing deleted, and shows only in **Ajustes › Arquivados** (Settings › Archived). There you
  bring it back, or delete it for good after a confirmation. Its subprojects go along each time,
  except that one still in use is never deleted with it: it moves up a level.

**Accesses**
- Dashboards, databases, servers, API keys and email accounts, with username, password, address and
  notes. One opens in a panel on the right, to read: a click copies a line. **Editar** (⌘E) opens
  the fields, **Cancelar** puts everything back.
- **Recovery codes** kept with the access: paste the list a site gives you, and mark each as used.
- A password generator without look-alike characters or quotes that break shells and `.env` files.
- **Site icons**: an access's address brings its site's own icon, asked straight from the site, or
  you pick or drop an image. They live in the encrypted vault, so they show offline and go along in
  backups. Ask the site again whenever you want, one at a time or all at once in **Ajustes › Geral**
  (Settings › General), where you can also turn this off.
- **Folders** group a project's accesses: create one from the add button, drag accesses onto it or
  use **Move to folder**, and fold it to a line. Deleting a folder keeps its accesses.
- Duplicate an access, or move it to another project, from its right-click menu or **More** in its
  panel. Deleting one can be undone for a few seconds.

**Environment variables**
- As many sets per project as you want, each under a title of your own: an environment (production),
  a service (Payments), whatever tells them apart. Click a title to change it; fold, reorder,
  duplicate or delete a set from its menu, and undo a deletion for a few seconds.
- Each set is edited in place as a list or as the text of its `.env`. Text you haven't saved stays as
  a draft, sealed with the vault: it is there after you switch projects or the vault locks, and
  changes nothing until you save it.
- Import a `.env` file or paste one; values already there are updated, new keys added. A line that
  can't be read, such as one with an unmatched quote, is pointed out by its number: the text editor
  won't save until you fix it, and an import brings in the rest, so look at those lines before
  deleting the file.
- **Every value is hidden** (••••) until you ask to see it, whatever the variable's name. The padlock
  of a variable keeps that one always in sight, for a port or a public address.
- **Comments stay where you wrote them**: what comes after a `#`, on a line of its own or at the end of
  one, and the blank lines. They follow their variable when it changes, is copied with its set or is
  deleted and put back, and go along when the set is copied or saved as `.env`. Importing a file over
  a set brings the file's comments, and keeps yours where it has none. A variable commented
  out stays hidden, and so does a comment that gives a value to a name like `*_TOKEN`, `*_SECRET` or
  `DATABASE_URL`.
- **Write them anywhere**: in the list, the `#` button of a variable adds or edits its comment, shown
  above it; in the text, ⌘/ turns the selected lines into comments and back. For tools that trip on a
  `#`, the set's menu has a copy without comments.
- **Copy only what you need**: select any part of a set's `.env`, across lines if you want, and press
  ⌘C; double-click a name or a value to take it whole; or point at a line for buttons that copy its
  value or all of it. A hidden value (••••) is copied as the real one, and any copy with a secret in
  it is marked and cleared like the others.
- Copy a whole set as `.env`, or save it as a file next to the code, named after its title
  (`.env.payments`; a set called development is plain `.env`).

**Keys**
- SSH, age and PGP keys and certificates, in the project they belong to and all together on a page of
  their own. The private half never enters the vault: it is sealed in a keyring next to it, or born
  in the Secure Enclave and never leaves it.
- **Make** Ed25519, RSA 4096, ECDSA P-256 and post-quantum age keys, or a P-256 one in the Secure
  Enclave. **Import** OpenSSH, PEM, JWK, age and PGP, one key at a time. Export a private key after
  Touch ID.
- **An SSH agent**, turned on in **Ajustes › Agente SSH** (Settings › SSH agent): `ssh`, `git` and
  `scp` ask Keys for each signature, with no private key file in `~/.ssh`. The system's Touch ID
  window says which key, which host and which program asked. It works with the vault locked: the
  agent opens only the keyring, never the vault.
- It signs only what it understands, a login or a file signature (`git` commits): any other data is
  refused. When a program doesn't say which host it is logging in to, the window says the host isn't
  confirmed, and a key limited to listed hosts refuses it. Keys can't be added to it, removed or locked.
- Rules per key: log in, sign commits, or both; ask every time or remember a login for 1, 5 or 15
  minutes; any host or only listed ones (by their host keys); forwarding with `ssh -A` refused
  unless allowed for listed hosts, asking each time. Settings lists the latest requests in words,
  and `~/Library/Logs/Keys/agent.log` records every one, without keys or the data signed.
- One button writes `~/.ssh/keys.conf` and an `Include` line at the top of `~/.ssh/config`; an
  option sets `SSH_AUTH_SOCK` for apps and Git signing. A `keys.conf` that Keys didn't write is never
  changed or removed.

**Everyday details**
- **Search** everything with the magnifying glass beside the sidebar button, or ⌘F: names, summaries,
  context, tags, folders, links, addresses, usernames, variable names and their comments, the best
  match first, each saying where it was found. ↓ and ↑ move through the results; Esc closes it. Secret values are
  never searched.
- **The menu bar**: click the icon, click a project (and a subproject, if it has them), and search
  its accesses and variables, and those of what's inside it; each one copies with a click, without
  opening the main window. Typing before choosing a project searches all of them (try "aurora prod
  database"). Esc goes back to the projects.
- **A finger is enough**: while the locked window (or the menu bar panel) is in front, the Touch ID
  sensor is already waiting, with nothing to click. **Usar Senha…** (Use Password…) is there for the Mac's password.
- Touch ID unlocks the vault for **2 hours**, then it locks and asks again (15 minutes to 8 hours,
  in **Ajustes › Segurança**, Settings › Security). It also locks when the Mac sleeps or the screen
  locks, unless you turn that off, and can lock sooner when the Mac sits idle.
- Copied secrets are marked as concealed, so clipboard managers skip them, stay on this Mac (a
  password copied here can't be pasted on your iPhone), and are cleared after 30 seconds, or when
  you quit Keys. In Settings, 15, 60 or 120 seconds, or never; private keys never stay longer than 30.
- Light, dark, or as the Mac is.

| Shortcut | |
| --- | --- |
| ⌘N | New project |
| ⌘F | Search |
| ⌘E | Edit the open access |
| ⌘/ | In a set's text, turn the selected lines into comments and back |
| ⌃⌘S | Show or hide the sidebar |
| ⇧⌘L | Lock |
| ⌘, | Settings |

## How the vault is protected

| Piece | Where it lives |
| --- | --- |
| Projects, variables, accesses | One file, `~/Library/Application Support/Keys/vault.keys`, encrypted with ChaCha20-Poly1305 under a random 256-bit vault key. |
| Private keys | A keyring of their own, `keyring.keys` in the same folder, sealed under another key of the Secure Enclave. The vault holds only their public halves. |
| The vault key | Inside the same file, sealed for the device key (P256 key agreement + HKDF-SHA256). |
| The device key | Created inside the Mac's **Secure Enclave**, which never lets it out. Using it requires Touch ID or the Mac's password. |
| The device key's handle | Your login Keychain, in an item of its own for each key. It is encrypted by the Secure Enclave and useless on any other Mac. Keys never replaces or deletes one. (The one item it does update is the number of the keyring's latest version, so an older copy put back is noticed.) |
| Automatic copies | `Backups/` next to the vault: the vault as it was before each session's first change, the 20 most recent of each vault, encrypted the same way (so they also open only on this Mac). The keyring's copies are kept there too. |
| Exported backups | A `.keys-backup` file wherever you save it, sealed with ChaCha20-Poly1305 under a key derived from a password you choose (PBKDF2-HMAC-SHA256, 1,000,000 rounds, random salt). The password is never stored. It takes the private keys along, after Touch ID, except those of the Secure Enclave, which can't leave it. If any couldn't be read, Keys names it when it saves. |

There is no master password, no account and no server, and nothing in the vault is sent anywhere.
Two things reach the network, and Settings turns each off: the check for breached passwords (the
first five characters of each one's hash) and the sites' icons (a request for the site's front page,
with nothing else of the address; see [SECURITY.md](SECURITY.md)). The flip side is that **the vault
itself only opens on the Mac that created it**: Migration Assistant or Time Machine copy the file,
but not the key in the Secure Enclave.

**Updating is one way.** A vault with folders, pictures, recovery codes or a draft of a `.env` is written
in version 3 of the file. An earlier Keys refuses it and asks for an update, instead of opening it and
silently dropping what it doesn't know. One with comments in its variables is written in version 4.

### If the vault doesn't open

- **Keys couldn't read the key in the Keychain** (it is locked, access was denied, or the app's
  signature changed): nothing is lost. Unlock the Keychain or allow access, and choose
  **Tentar de novo** (Try again).
- **The vault doesn't open here** (its key isn't in the Keychain, or doesn't work on this Mac):
  import a backup, or start a new vault. Either way the old vault is renamed to
  `vault-unreadable-<date>.keys` and no key is deleted. If its key comes back, quit Keys, move the
  new `vault.keys` and, if there is one, the new `keyring.keys` elsewhere, keeping the two together, and
  give the old file the name `vault.keys`: it opens again. Its private keys were set aside too: put
  `Backups/keyring-unclaimed-<date>-<code>.keys` next to it as `keyring.keys`.

### If the vault can't be saved

Keys still locks. The edits that didn't reach the disk stay in memory, encrypted like the file, and
it keeps trying to save them, so leave it open while you free space or restore access to the
folder; quitting warns first. They don't survive a crash or a power cut.

### If two copies of Keys have the vault open

Opening and locking write nothing by themselves. What writes to the vault is an edit, text still being
typed in a `.env` when it locks, and the weekly breach check, which notes its result shortly after you
unlock. None of them ever replaces a vault that changed since that copy opened it. The copy that saves second leaves `vault.keys` alone, puts its
version in `vault-unsaved-<date>-<code>.keys` next to it, locks and shows that name. The same
happens to edits that waited for a save while the file changed. Unlocking again opens the current
vault.

To bring the two together: quit every copy of Keys, move `vault.keys` elsewhere and give the
`vault-unsaved-…` file that name. Open it and export a backup. Then quit, put the first file back,
open it and import the backup. A project edited in both keeps everything either has. Each access and key
stays in its newest version; the rest (name, context, links, the values of variables) comes from the
copy of the project changed last, so a variable changed only in the other one goes back to its old value.
Anything deleted in only one comes back. Keep both files until you have checked.

Versions from before this check still replace the file without looking: while one of them is
installed, don't open the same vault with it and another copy at once.

Creating a vault, or importing one, never writes over a `vault.keys` that is already there.

### About the Keychain items

Don't delete the Keychain items named "Keys": without its item, a vault and its automatic copies
can't be opened. Vaults from versions that kept a single item (account `device-key`) keep using
it, with nothing to migrate.

### The SSH agent

The agent is Keys' own executable started with `--agent` by a login item (`SMAppService`), so the
Keychain lets it read the keyring's key just as it lets the app. It listens on
`~/.keys/agent.sock`, in a folder only you can open, and refuses connections from other login
sessions. The program asking is identified by the kernel's audit token, which tells a reused pid or
a program that ran another one after connecting from the one that connected.

Before anything is asked, the rules decide: a host outside a key's list, a forwarded connection,
or data that is neither a login nor a file signature is refused without a prompt. When
`ssh` bound the connection to a session, a login must be for that one (OpenSSH's `session-bind@openssh.com`, whose host
signature is checked); hosts that present OpenSSH host certificates are bound by their own key. A
listed host may be recognized by its certificate authority, but only when the certificate names that
host. After Touch ID the keyring's MAC is checked
before signing, so a name or a rule changed in the file is caught; the Keychain keeps the newest
generation of the keyring the app wrote, so an older copy put back in its place is refused.

Identical requests from the same parent (a `git` fetching submodules, a rebase signing commits)
share one approval while they keep coming, within two minutes and up to 32 signatures, logged as
such. Forwarded and unconfirmed logins never share one. A remembered login is tied to the key,
the account, the host, the program and the app macOS holds responsible for it (checked by its
signature, not its name); it is forgotten when the vault or the screen locks, when the Mac
sleeps and when a key's rules change, and each signature given without asking shows a notification. Names in the Touch ID
window are cleaned of line breaks and direction marks, and a program not signed by Apple is shown
by its path.

When Keys opens after an update and the agent still running is the earlier build, it restarts the agent.

### Moving to another Mac

1. On the old Mac, **Ajustes › Cofre e backup › Exportar…** (Settings › Vault and backup ›
   Export…). Choose a long password; the app writes a `.keys-backup` file.
2. Take the file to the new Mac (AirDrop, a USB drive, iCloud Drive: it's useless without the
   password).
3. On the new Mac, open the app and choose **Tenho um backup de outro Mac** (I have a backup from
   another Mac), or **Importar backup…** if it says the vault doesn't open there. Type the
   password: the backup becomes that Mac's vault, sealed for its own Secure Enclave key, and opens
   with its Touch ID from then on.

Importing into a vault that's already open merges: projects that aren't there come in, and one that is
in both is combined. What only one of the two has stays, and each access and key keeps its newest
version. The rest, such as the values of variables, comes from the copy of the project changed last. The
vault as it was before the import goes to `Backups/`. Nothing is deleted, so something you deleted on
only one Mac comes back. Export a backup now and
then and keep it off the Mac too: it's also what saves the vault if the Mac is lost.

See [SECURITY.md](SECURITY.md) for what this protects against, and what it doesn't.

## Requirements

- macOS 26 (Tahoe) or later on a Mac with a Secure Enclave (Apple silicon, or Intel with a T2 chip).
- To build from source: Swift 6.2 or later — Xcode 26 or later, or the matching Command Line Tools.
  From the macOS 27 SDK on, SwiftUI needs Xcode to compile; with only the Command Line Tools,
  `build.sh` and `scripts/test.sh` build against the macOS 26 SDK the tools still include (see
  `scripts/sdk.sh`).

## Getting started

```bash
git clone https://github.com/guimusk/keys.git
cd keys
scripts/create-signing-cert.sh   # recommended, see "Signing" below
./build.sh
open build/Keys.app
```

On first launch, click **Criar cofre** (Create vault). From then on Keys opens with Touch ID (or the
Mac's password, on a Mac without Touch ID or with the lid closed). It lives in the Dock and in the
menu bar; closing the window keeps it open. **Mostrar o Keys na barra de menus** (Show Keys in the menu
bar), in **Ajustes › Geral**, takes the icon out of the menu bar and leaves Keys in the Dock.

On a MacBook with a notch, menu bar icons that don't fit are hidden behind it. Keys asks for a
place near the clock the first time; if it's still hidden, hold <kbd>⌘</kbd> and drag a few other
icons out of the menu bar.

### Signing

The Keychain remembers which app may read the device key's handle by its signature. An ad hoc
signature changes on every build, so macOS would ask again each time.
`scripts/create-signing-cert.sh` creates a self-signed certificate in your login keychain, which
`build.sh` uses automatically; choose **Always Allow** the first time macOS asks. To use another
identity, set `KEYS_SIGNING_IDENTITY`.

## Development

```bash
swift build                     # debug build (only the Command Line Tools: SDKROOT="$(scripts/sdk.sh)" swift build)
scripts/test.sh                 # tests (works with Xcode or with only the Command Line Tools)
./build.sh                      # release build and app bundle
open build/Keys.app --args --sample   # a made-up vault in memory: no Touch ID, nothing saved
build/Keys.app/Contents/MacOS/Keys --snapshot /tmp/keys-screens   # draw every screen to PNG and quit
KEYS_VAULT_DIR=/tmp/keys-dev build/Keys.app/Contents/MacOS/Keys   # a separate vault and keys, to try things safely
```

`KEYS_VAULT_DIR` keeps that folder's keys under a Keychain service of their own
(`com.guilhermekollet.keys.custom-folder`), so it can't reach your vault's. Run the executable as
above: `open` brings an app that is already running to the front, without the variable, and that
would be your own vault. Neither that nor `--sample` can touch the SSH agent or the date of your last
backup, but the app's other settings are shared with the Keys you have installed. Builds from before this separation share and replace your vault's key,
so never use the variable with one. A vault one of them made in such a folder doesn't open in
this version: export a backup with that build and import it here.

`--sample` is the way to work on the interface without touching your vault, and `--snapshot` draws
each screen with it (main window per filter, lock screens, settings, menu bar panel, access editor)
without Touch ID or permission to record the screen. The translucent sidebar and toolbar come out
blank in those drawings; everything else is as on screen.

Keys shares Mara AI's design: near-black and off-white, with the text color itself as the contrast
color (white on the dark look, black on the light one), the system font, pill-shaped buttons and
a solid key as its mark. It follows the Mac's light or dark mode, or the one picked in
**Ajustes › Geral**. The tokens and shared controls are in
`Sources/Keys/Theme.swift`.

The cloud's part is TypeScript, tested with Node 24 and pnpm, and needs no database of yours:

```bash
cd cloud && pnpm install
pnpm typecheck && pnpm test     # the shared formats and the API (see cloud/api/README.md)
```

`cloud/vectors` holds examples written by the Swift side and opened by both, so neither can drift.

## Project layout

```
Sources/Keys/              The Mac app
  KeysApp.swift            App entry point, main window, menu bar item, commands
  main.swift               Starts the app, or the SSH agent with --agent
  Vault.swift              The vault while the app runs: unlock, lock, saving, backups, auto-lock
  VaultFile.swift          The file format and its encryption
  VaultBackup.swift        Password-protected backups, for moving to another Mac, and merging them
  VaultKeys.swift          Adding, removing, using and exporting keys, and the keyring beside the vault
  VaultIcons.swift         Which accesses get their site's icon, and when
  Keyring.swift            Where private halves are sealed, apart from the vault
  DeviceKey.swift          The Secure Enclave keys and their handles in the Keychain
  Models.swift             Projects, sets of variables, accesses
  Folders.swift            Folders of accesses inside a project
  VariableSets.swift       The titled sets a project's variables come in
  ProjectSearch.swift      What the sidebar's search finds, and in which order
  PasswordReview.swift     Which passwords are worth changing
  BreachCheck.swift        Asking whether a password was seen in a breach, without sending it
  DotEnv.swift             Reading and writing .env files
  DotEnvText.swift         What a copy of any part of a set's .env takes
  DotEnvReader.swift       A set's .env on screen: its colors, selecting, copying a line
  VariableComments.swift   Comments in a set's list, to read and to write
  DotEnvEditor.swift       A set's .env to edit, in the same colors
  GuardedText.swift        Text with secrets, selected and copied only through Clipboard.swift
  PasswordGenerator.swift  Random passwords
  SiteIcon.swift           Finds a site's own icon, asking only the site
  IconImage.swift          Turns any picture into a small, clean icon, and shows it
  Clipboard.swift          Concealed copies that clear themselves
  Preferences.swift        The settings and their usual values
  RootView.swift           Lock screen, sidebar and the split view
  TouchIDUnlock.swift      The Touch ID sensor waiting on the lock screen and in the panel
  HomeView.swift           The start page
  HomeSummary.swift        What the start page counts
  ProjectView.swift        A project's header, its context and its links
  ProjectItems.swift       The project's single list: filter chips, search and adding
  VariablesTab.swift       A set's block in the list, its title, its .env text, import and export
  CredentialsTab.swift     Accesses, their editor, recovery codes and the password generator
  FolderViews.swift        A folder in the project's list, its menus and naming it
  KeysTab.swift            Keys: the list, a key's panel, making and importing one
  KeyItems.swift           What the vault keeps about a key, and how it is said on screen
  IconPicker.swift         Getting an icon from the site, a file or a drop
  Labels.swift             Symbols, colors and names of each kind of thing
  BackupViews.swift        Exporting and importing backups
  MenuBarPanel.swift       Quick search from the menu bar
  SettingsView.swift       Settings
  SettingsRows.swift       The rows and groups the settings are made of
  Feedback.swift           Notices, undo and how the last save went
  TitlebarAccessory.swift  Places the sidebar button beside the window's controls
  Theme.swift              Colors, the key mark and the shared controls (pills, cards, tabs)
  Localization.swift       Picks the interface language; translations in Resources/*.lproj
  SampleVault.swift        The made-up vault behind --sample
  Snapshot.swift           --snapshot: draws every screen to PNG
  Agent/                   The SSH agent: its socket, the program asking, approvals, log and settings
Sources/KeysCore/          Shared by the Mac app and, later, others
  KeyFormats/              Reading and writing OpenSSH, PEM, JWK, age and PGP keys
  SSHAgent/                The agent's protocol, rules, host certificates and signatures
  *.swift                  Keys Cloud's formats: envelopes, device lists, versions, rotation, receipts
Tests/                     Swift Testing suites for both
cloud/core/                Keys Cloud's formats in TypeScript, for the server and the web vault
cloud/api/                 Keys Cloud's server: it stores what it can't read
cloud/vectors/             Examples both sides are tested with
docs/adr/                  Decisions and why
site/                      The page at keys.serkover.com
Resources/                 The app's icon and the agent's login item
scripts/                   Icon, signing, test runner and the commit helper
build.sh                   Builds and signs Keys.app
```

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get set up, and the
[Code of Conduct](CODE_OF_CONDUCT.md). Found a security issue? See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Guilherme Kollet
