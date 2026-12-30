import CommonCrypto
import CryptoKit
import Foundation

/// A copy of the vault that opens with a password instead of this Mac's Secure Enclave: the way to
/// take the vault to another Mac, or to keep it somewhere safe in case this one is lost.
///
/// The contents are sealed with ChaCha20-Poly1305 under a key derived from the password with
/// PBKDF2-HMAC-SHA256 and a random salt. The header (format, version, how the key was derived,
/// when it was made) is authenticated with the contents, so none of it can be changed without the
/// file being refused. The password is never stored anywhere.
struct VaultBackup: Codable, Equatable {
    static let formatName = "keys-backup"
    /// From version 2 on, private keys go next to the contents (see `BackupPayload`). A higher
    /// version is written only for what an earlier app would lose: it refuses the file instead.
    static let currentVersion = 4
    static let fileExtension = "keys-backup"
    /// PBKDF2 rounds for a new backup: about half a second on a recent Mac, to make guessing slow.
    static let defaultIterations = 1_000_000
    /// Round counts a backup may ask for. The ceiling keeps a crafted file from hanging the app;
    /// the floor is low only so the tests run quickly.
    static let iterationRange = 1_000...20_000_000
    /// The shortest password a backup accepts.
    static let minimumPasswordLength = 10

    var format = VaultBackup.formatName
    var version = VaultBackup.currentVersion
    var kdf = "pbkdf2-sha256"
    var iterations: Int
    var salt: Data
    var createdAt: Date
    /// The vault contents, sealed (nonce, ciphertext and tag).
    var sealed: Data

    /// A backup of `plaintext` that opens with `password`.
    static func seal(_ plaintext: Data, password: String, iterations: Int = defaultIterations, createdAt: Date = Date(), version: Int = 1) throws -> VaultBackup {
        guard password.count >= minimumPasswordLength else { throw BackupError.weakPassword }
        var salt = Data(count: 16)
        let status = salt.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 16, $0.baseAddress!) }
        guard status == errSecSuccess else { throw BackupError.notABackup }
        var backup = VaultBackup(version: version, iterations: iterations, salt: salt, createdAt: createdAt, sealed: Data())
        let key = try deriveKey(password: password, salt: salt, iterations: iterations)
        backup.sealed = try ChaChaPoly.seal(plaintext, using: key, authenticating: backup.header).combined
        return backup
    }

    /// The contents, if `password` is the one the backup was made with.
    func open(password: String) throws -> Data {
        guard format == Self.formatName, kdf == "pbkdf2-sha256", Self.iterationRange.contains(iterations), salt.count >= 16 else {
            throw BackupError.notABackup
        }
        guard version <= Self.currentVersion else { throw BackupError.newerVersion }
        let key = try Self.deriveKey(password: password, salt: salt, iterations: iterations)
        do {
            return try ChaChaPoly.open(ChaChaPoly.SealedBox(combined: sealed), using: key, authenticating: header)
        } catch {
            // A wrong password and a changed file look the same: the seal doesn't open.
            throw BackupError.wrongPassword
        }
    }

    /// What the seal authenticates besides the contents.
    private var header: Data {
        var data = Data("\(format)/\(version)/\(kdf)/\(iterations)/\(createdAt.timeIntervalSinceReferenceDate)".utf8)
        data.append(salt)
        return data
    }

    /// The key for `password`. The password is normalized first, so an accented letter typed as
    /// one character or as a letter and an accent gives the same key on any keyboard.
    static func deriveKey(password: String, salt: Data, iterations: Int) throws -> SymmetricKey {
        let normalized = password.precomposedStringWithCanonicalMapping
        var derived = [UInt8](repeating: 0, count: 32)
        let status = salt.withUnsafeBytes { saltBytes in
            CCKeyDerivationPBKDF(
                CCPBKDFAlgorithm(kCCPBKDF2),
                normalized, normalized.utf8.count,
                saltBytes.bindMemory(to: UInt8.self).baseAddress, salt.count,
                CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(iterations),
                &derived, derived.count
            )
        }
        guard status == kCCSuccess else { throw BackupError.notABackup }
        return SymmetricKey(data: derived)
    }

    // MARK: Disk

    static func read(from url: URL) throws -> VaultBackup {
        // Not being able to read the file (an ejected disk, say) says nothing about what it is.
        let data = try Data(contentsOf: url)
        do {
            return try JSONDecoder().decode(VaultBackup.self, from: data)
        } catch {
            throw BackupError.notABackup
        }
    }

    /// Writes atomically, readable only by the user.
    func write(to url: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(self).write(to: url, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }

    /// "Keys-backup-2026-11-02.keys-backup": the name offered when saving one.
    static func suggestedFileName(on date: Date = Date()) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return "Keys-backup-\(formatter.string(from: date)).\(fileExtension)"
    }
}

enum BackupError: LocalizedError, Equatable {
    case notABackup
    case newerVersion
    case wrongPassword
    case weakPassword
    case passwordsDiffer
    case locked

    var errorDescription: String? {
        switch self {
        case .notABackup:
            localized("Este arquivo não é um backup do cofre.")
        case .newerVersion:
            localized("Este backup foi feito por uma versão mais nova do app. Atualize o app para abri-lo.")
        case .wrongPassword:
            localized("A senha não abre este backup. Confira a senha; se ela estiver certa, o arquivo foi alterado.")
        case .weakPassword:
            localized("Use uma senha com pelo menos \(VaultBackup.minimumPasswordLength) caracteres.")
        case .passwordsDiffer:
            localized("As duas senhas não são iguais.")
        case .locked:
            localized("O cofre está trancado, e nenhum arquivo foi gravado. Destranque-o e exporte de novo.")
        }
    }
}

extension VaultContents {
    /// These contents with a backup's added in: projects that aren't here come in, and one that is
    /// in both becomes a single project with what either has (see `Project.merging`), except that
    /// an access moved between projects ends up only where it last moved to (see
    /// `placingMovedCredentials`). Doing it again changes nothing.
    func merging(_ other: VaultContents) -> (contents: VaultContents, added: Int, updated: Int) {
        var merged = projects
        var added = 0
        for project in other.projects {
            if let index = merged.firstIndex(where: { $0.id == project.id }) {
                merged[index] = merged[index].merging(project)
            } else {
                merged.append(project)
                added += 1
            }
        }
        merged = placingMovedCredentials(from: other, in: merged)
        // Counted at the end: placing a moved access can change a project the backup didn't.
        let updated = zip(projects, merged).filter { $0 != $1 }.count
        return (VaultContents(projects: merged), added, updated)
    }

    /// Merging project by project would repeat an access that is in one here and in another in the
    /// backup. Such an access goes only where it last moved to, with the contents of
    /// the copy whose password changed last or, with the same password date, of the newer project.
    private func placingMovedCredentials(from other: VaultContents, in merged: [Project]) -> [Project] {
        typealias Copy = (project: Project, credential: Credential)
        var theirs: [Credential.ID: Copy] = [:]
        for project in other.projects {
            for credential in project.credentials { theirs[credential.id] = (project, credential) }
        }
        var result = merged
        for project in projects {
            for credential in project.credentials {
                guard let their = theirs[credential.id], their.project.id != project.id else { continue }
                let my: Copy = (project, credential)
                let place = (their.credential.movedAt ?? .distantPast) > (credential.movedAt ?? .distantPast) ? their : my
                let latest = (their.credential.updatedAt, their.project.updatedAt) > (credential.updatedAt, project.updatedAt) ? their : my
                var placed = latest.credential
                placed.movedAt = place.credential.movedAt
                placed.folderID = place.credential.folderID

                for index in result.indices {
                    if result[index].id != place.project.id {
                        result[index].credentials.removeAll { $0.id == placed.id }
                    } else if let position = result[index].credentials.firstIndex(where: { $0.id == placed.id }) {
                        result[index].credentials[position] = placed
                    } else {
                        result[index].credentials.append(placed)
                    }
                }
            }
        }
        return result
    }
}

extension Project {
    /// This project and another copy of it as one: the fields of the copy changed last, and by id
    /// everything either has, since only the person deletes. Accesses and keys in both keep the
    /// version changed last, whichever project it is in; the rest, which has no date of its own,
    /// goes with the newer project. What was deleted in only one of the copies is therefore back.
    fileprivate func merging(_ other: Project) -> Project {
        let (newer, older) = other.updatedAt > updatedAt ? (other, self) : (self, other)
        var result = newer
        result.links = newer.links.union(older.links)
        result.folders = newer.folders.union(older.folders)
        result.environments = newer.environments.union(older.environments) { $0.merging(olderCopy: $1) }
        result.keys = newer.keys.union(older.keys) { $1.updatedAt > $0.updatedAt ? $1 : $0 }
        result.credentials = newer.credentials.union(older.credentials) { mine, theirs in
            guard theirs.updatedAt > mine.updatedAt else { return mine }
            var latest = theirs
            // Moving it to a folder changes the project's date, not the access's.
            latest.folderID = mine.folderID
            return latest
        }
        return result
    }
}

extension EnvironmentSet {
    /// This set with the variables only `older` has. A name it has too comes first, as the last
    /// one in a .env wins, and not at all with the same value. Comments are this set's, as the values
    /// are; a variable only `older` has brings its own.
    fileprivate func merging(olderCopy older: EnvironmentSet) -> EnvironmentSet {
        let known = Set(variables.map(\.id))
        let missing = older.variables.filter { variable in
            !known.contains(variable.id) && !variables.contains { !$0.key.isEmpty && $0.key == variable.key && $0.value == variable.value }
        }
        let names = Set(variables.map(\.key)).subtracting([""])
        var result = self
        result.variables = missing.filter { names.contains($0.key) } + variables + missing.filter { !names.contains($0.key) }
        // What a comment that came with them hides stays hidden.
        result.secretNames += older.secretNames
        result.rememberSecrets()
        return result
    }
}

extension Array where Element: Identifiable {
    /// These items, then those only `other` has. Of one in both, `choosing` gives the version kept,
    /// this list's unless it says otherwise.
    fileprivate func union(_ other: [Element], choosing: (Element, Element) -> Element = { mine, _ in mine }) -> [Element] {
        var result = self
        for item in other {
            if let index = firstIndex(where: { $0.id == item.id }) {
                result[index] = choosing(self[index], item)
            } else {
                result.append(item)
            }
        }
        return result
    }
}

/// What a backup holds: the vault's contents and, from version 2, the private keys of its keyring,
/// opened, so they can be sealed again under the keyring of the vault they are brought into.
struct BackupPayload: Codable, Equatable {
    var contents: VaultContents
    var keys: [Key] = []

    struct Key: Codable, Equatable {
        /// The id of the key's item in the contents.
        var id: UUID
        /// The private key's sealed form (see `KeySecret`), or a Secure Enclave key's handle, which
        /// only works on the Mac it was made on.
        var secret: Data
    }

    var version: Int { max(keys.isEmpty ? 1 : 2, contents.requiredVersion) }

    /// The names of the keys that should have their private halves here and don't. Those of the
    /// Secure Enclave never leave their Mac, so they aren't missing.
    var keysLeftOut: [String] {
        let included = Set(keys.map(\.id))
        return contents.projects.flatMap(\.keys).filter { $0.storage == .keyring && !included.contains($0.id) }.map(\.displayName)
    }

    func encoded() throws -> Data {
        guard version >= 2 else { return try Vault.encode(contents) }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return try encoder.encode(self)
    }

    static func decode(_ data: Data, version: Int) throws -> BackupPayload {
        guard version >= 2 else { return BackupPayload(contents: try Vault.decode(data)) }
        do {
            return try JSONDecoder().decode(BackupPayload.self, from: data)
        } catch {
            throw BackupError.notABackup
        }
    }
}
