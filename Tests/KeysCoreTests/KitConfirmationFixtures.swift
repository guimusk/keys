// The recovery kit in place of the authenticator (`KitConfirmation.swift`).
import CryptoKit
import Foundation
@testable import KeysCore

/// Which of these the printed kit's word for one removal is good for, as the server checks it.
func kitWordForARemoval() -> String {
    describe {
        let mac = PairedDevice(), phone = PairedDevice(), key = VaultKey(), printed = RecoveryKey()
        let contents = DeviceListContents(devices: [mac.record(), phone.record(addedBy: mac.id)])
        let list = try DeviceList.write(contents, with: key, accountID: account, after: nil, vault: .start, newKit: printed.kit(), signer: mac.signer)
        let held = AccountState(accountID: account, vaultKey: key, secretKey: AccountSecretKey(), list: try list.open(with: key, accountID: account, after: nil), vault: .start)
        func remove() throws -> (rotation: KeyRotation, sheet: RecoverySheet) {
            let sheet = RecoverySheet()
            let made = try KeyRotation.make(removing: [phone.id], from: held, lists: [held.list], vault: vaultSaying("v1"), password: "açaí com granola", serverSalt: accountSalt, iterations: MasterPassword.iterationRange.lowerBound, sheet: sheet, device: mac.signer)
            return (made.rotation, sheet)
        }
        let this = try remove(), another = try remove()
        let word = try printed.confirm(this.rotation)
        var later = word, elsewhere = this.rotation
        later.timestamp += 1
        elsewhere.newLoginSecret = Data(count: 32)
        let cases = [
            ("this one", printed.confirmed(this.rotation, with: word)),
            ("another", printed.confirmed(another.rotation, with: word)),
            ("another time", printed.confirmed(this.rotation, with: later)),
            ("another way to sign in", printed.confirmed(elsewhere, with: word)),
            ("from the new sheet", printed.confirmed(this.rotation, with: try this.sheet.recovery.confirm(this.rotation))),
            ("as a list", DeviceSigner.verify(word.signature, of: this.rotation.list.signedBytes, for: .deviceList, by: printed.signingKey.publicKey)),
        ]
        return cases.filter(\.1).map(\.0).joined(separator: ", ")
    }
}

/// Which of these the kit's word for a new authenticator is good for, as the server checks it.
func kitWordForAnAuthenticator() -> String {
    describe {
        let printed = RecoveryKey(), new = NewAuthenticator()
        let change = try AuthenticatorChange(new, email: "pessoa@example.com", loginSecret: Data(count: 32), newCode: "123456", recovery: printed, accountID: account)
        func altered(_ alter: (inout AuthenticatorChange) -> Void) -> AuthenticatorChange {
            var copy = change
            alter(&copy)
            return copy
        }
        let cases = [
            ("this one", change.isConfirmed(by: printed, accountID: account)),
            ("another seed", altered { $0.seed = NewAuthenticator().seed }.isConfirmed(by: printed, accountID: account)),
            ("another time", altered { $0.kit?.timestamp += 1 }.isConfirmed(by: printed, accountID: account)),
            ("another account", change.isConfirmed(by: printed, accountID: UUID())),
            ("another kit", change.isConfirmed(by: RecoveryKey(), accountID: account)),
            ("no kit", AuthenticatorChange(new, email: "pessoa@example.com", loginSecret: Data(count: 32), newCode: "123456", oldCode: "654321").isConfirmed(by: printed, accountID: account)),
        ]
        return cases.filter(\.1).map(\.0).joined(separator: ", ")
    }
}

/// The names of what a change sends: with the old authenticator's code, or with the kit.
func sentToSetAnAuthenticator(withTheKit: Bool) -> String {
    describe {
        let new = NewAuthenticator(), secret = Data(count: 32)
        let change = withTheKit
            ? try AuthenticatorChange(new, email: "a@b.co", loginSecret: secret, newCode: "123456", recovery: RecoveryKey(), accountID: account)
            : AuthenticatorChange(new, email: "a@b.co", loginSecret: secret, newCode: "123456", oldCode: "654321")
        let sent = try JSONSerialization.jsonObject(with: JSONEncoder().encode(change)) as? [String: Any] ?? [:]
        return sent.keys.sorted().joined(separator: ", ")
    }
}

/// Base32 of each text, as authenticator apps read a seed.
func base32(_ texts: [String]) -> [String] { texts.map { NewAuthenticator.base32(Data($0.utf8)) } }

/// The QR code's text for a known seed (RFC 6238's) and this email, and how long a new seed is.
func authenticatorURI(email: String) -> String { NewAuthenticator(seed: Data("12345678901234567890".utf8)).uri(email: email) }
func newSeedLength() -> Int { NewAuthenticator().seed.count }
