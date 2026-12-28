import CryptoKit
import Foundation

/// How everything in Keys Cloud is sealed: AES-256-GCM, which CryptoKit and every browser's
/// WebCrypto have, laid out as nonce (12 bytes, random), ciphertext and tag (16 bytes).
///
/// Random nonces are safe up to some 2³² messages under one key. The vault key seals one per vault
/// version and one per device list; the other keys (from a password, a kit, a passkey or a key
/// agreement) seal one each time they are derived. (See docs/adr/0001-cloud-formats.md.)
enum CloudSeal {
    static func seal(_ contents: Data, using key: SymmetricKey, authenticating header: Data) throws -> Data {
        // `combined` is nil only for a nonce of another size, never for the default one.
        guard key.bitCount == 256, let sealed = try AES.GCM.seal(contents, using: key, authenticating: header).combined else {
            throw KeysCore.Failure.unknownFormat
        }
        return sealed
    }

    static func open(_ sealed: Data, using key: SymmetricKey, authenticating header: Data) throws -> Data {
        guard key.bitCount == 256 else { throw KeysCore.Failure.unknownFormat }
        return try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: key, authenticating: header)
    }
}
