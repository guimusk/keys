import CryptoKit
import Foundation

// The recovery kit in place of the authenticator, for whoever lost it (often with the very phone
// they want removed). It stands in for a code in two things only, confirming one rotation and
// setting a new authenticator, and never for the password, which the server asks for as well. Any
// other confirmation takes a code, from the new authenticator by then.
//
// These signatures are for the server alone. No device reads them, and none counts as a list or a
// version: each has a purpose of its own.

/// The kit's signature of one thing, at a time: the server takes it for a few minutes.
public struct KitProof: Codable, Equatable, Sendable {
    /// Seconds since 1970.
    public var timestamp: Int64
    public var signature: Data

    fileprivate init(by recovery: RecoveryKey, for purpose: DeviceSigner.Purpose, at date: Date, of statement: (Int64) -> Data) throws {
        timestamp = Int64(date.timeIntervalSince1970.rounded(.down))
        signature = try recovery.signer(as: recovery.kit()).sign(statement(timestamp), for: purpose)
    }

    fileprivate func isBy(_ recovery: RecoveryKey, for purpose: DeviceSigner.Purpose, of statement: (Int64) -> Data) -> Bool {
        DeviceSigner.verify(signature, of: statement(timestamp), for: purpose, by: recovery.signingKey.publicKey)
    }
}

extension RecoveryKey {
    /// Confirms `rotation` to the server in place of a code: the list it writes, and what signs in
    /// after it. This is the kit in force until then, the one on the sheet the person already had.
    public func confirm(_ rotation: KeyRotation, at date: Date = Date()) throws -> KitProof {
        try KitProof(by: self, for: .kitRotation, at: date) { Self.statement(rotation, $0) }
    }

    private static func statement(_ rotation: KeyRotation, _ timestamp: Int64) -> Data {
        let login = Data(SHA256.hash(data: rotation.newLoginSecret)).base64EncodedString()
        return Data("keys-cloud/kit-rotation/1|\(rotation.list.accountID.uuidString.lowercased())|\(rotation.list.head.text)|\(login)|\(timestamp)".utf8)
    }

    /// Whether `proof` is this kit's, of `rotation` (the server's check, here for the shared vectors).
    func confirmed(_ rotation: KeyRotation, with proof: KitProof) -> Bool {
        proof.isBy(self, for: .kitRotation) { Self.statement(rotation, $0) }
    }
}

/// An authenticator about to be set: a seed made on the device, shown as a QR code.
public struct NewAuthenticator: Equatable, Sendable {
    public let seed: Data

    public init() { seed = KeyEnvelope.randomBytes(20) }

    init(seed: Data) { self.seed = seed }

    /// What the QR code says: the same fields the server gives at sign-up.
    public func uri(email: String) -> String {
        let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")
        let label = "Keys:\(email)".addingPercentEncoding(withAllowedCharacters: plain) ?? "Keys"
        return "otpauth://totp/\(label)?secret=\(Self.base32(seed))&issuer=Keys&algorithm=SHA1&digits=6&period=30"
    }

    /// RFC 4648, no padding: how authenticator apps read a seed.
    static func base32(_ data: Data) -> String {
        let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")
        var text = "", value = 0, bits = 0
        for byte in data {
            value = (value << 8 | Int(byte)) & 0xfff
            bits += 8
            while bits >= 5 {
                bits -= 5
                text.append(alphabet[value >> bits & 31])
            }
        }
        if bits > 0 { text.append(alphabet[value << (5 - bits) & 31]) }
        return text
    }
}

/// Sets a new authenticator in place of the one there is, in one write. It takes the password, a
/// code from the new authenticator (it is set up right, and can't lock anyone out), and either a
/// code from the old one, on a device signed in, or the kit's word for this seed, for this account,
/// which takes no session, so it serves on a new Mac too. The server answers the same to anything
/// wrong but the new code, and says so if another was set after the kit gave its word.
public struct AuthenticatorChange: Codable, Equatable, Sendable {
    public var email: String
    /// `MasterPassword.Keys.loginSecret`.
    public var loginSecret: Data
    public var seed: Data
    /// What the new authenticator shows.
    public var newCode: String
    /// What the old one shows, or nothing for whoever lost it.
    public var totpCode: String?
    public var kit: KitProof?

    /// For whoever still has the old authenticator (a new phone, say), sent with a session.
    public init(_ new: NewAuthenticator, email: String, loginSecret: Data, newCode: String, oldCode: String) {
        self.email = email
        self.loginSecret = loginSecret
        seed = new.seed
        self.newCode = newCode
        totpCode = oldCode
    }

    /// For whoever lost it: `recovery` is the kit in force.
    public init(_ new: NewAuthenticator, email: String, loginSecret: Data, newCode: String, recovery: RecoveryKey, accountID: UUID, at date: Date = Date()) throws {
        self.email = email
        self.loginSecret = loginSecret
        seed = new.seed
        self.newCode = newCode
        kit = try KitProof(by: recovery, for: .authenticator, at: date) { Self.statement(accountID, new.seed, $0) }
    }

    private static func statement(_ accountID: UUID, _ seed: Data, _ timestamp: Int64) -> Data {
        Data("keys-cloud/authenticator/1|\(accountID.uuidString.lowercased())|\(Data(SHA256.hash(data: seed)).base64EncodedString())|\(timestamp)".utf8)
    }

    /// Whether the kit's proof is `recovery`'s, for `accountID` (the server's check, here for the shared vectors).
    func isConfirmed(by recovery: RecoveryKey, accountID: UUID) -> Bool {
        kit?.isBy(recovery, for: .authenticator) { Self.statement(accountID, seed, $0) } ?? false
    }
}
