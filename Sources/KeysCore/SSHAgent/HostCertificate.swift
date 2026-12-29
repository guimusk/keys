import Foundation

/// An OpenSSH host certificate (PROTOCOL.certkeys), as a server using `HostCertificate` presents
/// its host key: the host's own key, signed by a certificate authority. The agent checks a
/// session-bind with the host's key and lets a key's rules name the authority instead of each
/// host, for the hosts the certificate names. Validity dates are `ssh`'s to check: it already
/// did, against `known_hosts`, before it sent the bind.
public struct HostCertificate: Equatable, Sendable {
    public let key: SSHPublicKey
    public let authority: SSHPublicKey
    /// The names the certificate is good for, as the authority wrote them (a pattern, at times).
    public let principals: [String]

    static let suffix = "-cert-v01@openssh.com"
    static let hostType: UInt32 = 2

    /// A host key blob as `ssh` sends it: a plain key, or a host certificate whose authority's
    /// signature is checked.
    public static func hostKey(blob: Data) throws -> (key: SSHPublicKey, authority: SSHPublicKey?, principals: [String]) {
        var reader = WireReader(blob)
        guard try reader.text().hasSuffix(suffix) else { return (try SSHPublicKey(blob: blob), nil, []) }
        let certificate = try HostCertificate(blob: blob)
        return (certificate.key, certificate.authority, certificate.principals)
    }

    public init(blob: Data) throws {
        let blob = Data(blob)
        var reader = WireReader(blob)
        let name = try reader.text()
        guard name.hasSuffix(Self.suffix), let algorithm = SSHAlgorithm(sshName: String(name.dropLast(Self.suffix.count))) else {
            throw KeyFormatError.malformed
        }
        _ = try reader.string() // nonce
        var plain = WireWriter()
        plain.text(algorithm.sshName)
        switch algorithm {
        case .ed25519:
            plain.string(try reader.string())
        case .ecdsaP256, .ecdsaP384, .ecdsaP521:
            plain.string(try reader.string())
            plain.string(try reader.string())
        case .rsa:
            plain.string(try reader.string())
            plain.string(try reader.string())
        }
        key = try SSHPublicKey(blob: plain.data)
        _ = try reader.take(8) // serial
        guard try reader.uint32() == Self.hostType else { throw KeyFormatError.malformed }
        _ = try reader.string() // key id
        var list = WireReader(try reader.string())
        var names: [String] = []
        while !list.isAtEnd { names.append(String(decoding: try list.string(), as: UTF8.self)) }
        principals = names
        _ = try reader.take(16) // valid after, valid before
        _ = try reader.string() // critical options
        _ = try reader.string() // extensions
        _ = try reader.string() // reserved
        authority = try SSHPublicKey(blob: try reader.string())
        let signed = blob.prefix(reader.offset)
        let signature = try reader.string()
        guard reader.isAtEnd, authority.isValidSignature(signature, for: signed) else { throw KeyFormatError.malformed }
    }
}
