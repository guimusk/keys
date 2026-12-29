// The vault as it was some versions ago (`AccountState.open`), and brought back.
import CryptoKit
import Foundation
@testable import KeysCore

enum EarlierScenario {
    case oneBefore, twoBefore, theOneHeld, fromBeforeAChangeOfKeys
    case broughtBackByANewMac, broughtBackWhenTheNewestDoesNotOpen
    case anothersContents, anotherVersion, aLinkMissing, aLinkTooMany, linksOutOfOrder, aLinkChanged, notInTheChain, laterThanHeld, numberedPastTheEnd
    case anotherAccount, anotherFormat, underAKeyNobodyKept
}

/// A Mac and a phone. The Mac wrote the first two versions, and the phone the third, which says
/// nothing or doesn't open. What the scenario opens, or the failure.
func earlierVersion(_ scenario: EarlierScenario) -> String {
    describe {
        let mac = PairedDevice(), phone = PairedDevice(), new = PairedDevice()
        let key = VaultKey(), printed = RecoveryKey(), password = "açaí com granola", rounds = MasterPassword.iterationRange.lowerBound
        let l1 = try DeviceList.write(DeviceListContents(devices: [mac.record(), phone.record(addedBy: mac.id)]), with: key, accountID: account, after: nil, vault: .start, newKit: printed.kit(), signer: mac.signer)
        let s1 = try l1.open(with: key, accountID: account, after: nil)
        func write(_ text: String, after parent: ChainHead, by device: PairedDevice) throws -> CloudBlob {
            try CloudBlob.seal(vaultSaying(text), with: key, accountID: account, under: s1, after: parent, device: device.signer)
        }
        let v1 = try write("v1", after: .start, by: mac), v2 = try write("v2", after: v1.head, by: mac)
        var v3 = try write("", after: v2.head, by: phone)
        if scenario == .broughtBackWhenTheNewestDoesNotOpen {
            v3.sealed = KeyEnvelope.randomBytes(v3.sealed.count)
            v3.link.sealedHash = Data(SHA256.hash(data: v3.sealed))
            v3.link.signature = try phone.signer.sign(v3.link.signedBytes, for: .blob)
        }
        var held = AccountState(accountID: account, vaultKey: key, secretKey: AccountSecretKey(), list: s1, vault: v3.head)
        func opened(_ blob: CloudBlob, before later: [VaultLink]) throws -> String { try whatVaultSays(held.open(blob, before: later)) }
        /// The phone removed by `device`, with `contents` in the vault from there on.
        func removePhone(by device: PairedDevice, adding: DeviceList? = nil, vault contents: Data) throws -> (rotation: KeyRotation, held: AccountState) {
            try KeyRotation.make(removing: device.id == mac.id ? [phone.id] : [phone.id, mac.id], adding: adding, from: held, lists: adding == nil ? [s1] : [s1, held.list], vault: contents, password: password, serverSalt: accountSalt, iterations: rounds, sheet: RecoverySheet(), device: device.signer)
        }

        switch scenario {
        case .oneBefore: return try opened(v2, before: [v3.link])
        case .twoBefore: return try opened(v1, before: [v2.link, v3.link])
        case .theOneHeld: return try "nothing" + opened(v3, before: [])
        case .fromBeforeAChangeOfKeys:
            let made = try removePhone(by: mac, vault: vaultSaying("v4"))
            held = made.held
            return try "\(opened(v1, before: [v2.link, v3.link, made.rotation.blob.link])), \(opened(made.rotation.blob, before: []))"
        case .broughtBackByANewMac, .broughtBackWhenTheNewestDoesNotOpen:
            // With the sheet alone: it reads the account, finds the vault spoiled, and removes who did it.
            let reading = try AccountReading.read(lists: [l1], versions: [v1.link, v2.link, v3.link], with: key, accountID: account)
            let newest = describe { try v3.open(with: key, accountID: account, lists: reading.lists, after: reading.vault) == vaultSaying("") ? "empty" : "something" }
            let adding = try DeviceList.adding(new.record(), with: printed, vaultKey: key, accountID: account, after: s1, vault: reading.vault)
            held = AccountState(accountID: account, vaultKey: key, secretKey: held.secretKey, list: try adding.open(with: key, accountID: account, after: s1), vault: reading.vault)
            let made = try removePhone(by: new, adding: adding, vault: held.open(v2, before: [v3.link]))
            held = made.held
            return try "\(newest); v\(held.vault.version): \(opened(made.rotation.blob, before: []))"

        case .anothersContents: return try opened(CloudBlob(link: v2.link, sealed: v1.sealed), before: [v3.link])
        case .anotherVersion:
            // The phone's own, with the same number and the same one before it.
            return try opened(write("v2", after: v1.head, by: phone), before: [v3.link])
        case .aLinkMissing: return try opened(v1, before: [v3.link])
        case .aLinkTooMany: return try opened(v2, before: [v2.link, v3.link])
        case .linksOutOfOrder: return try opened(v1, before: [v3.link, v2.link])
        case .aLinkChanged:
            var changed = v2.link
            changed.createdAtMillis += 1
            return try opened(v1, before: [changed, v3.link])
        case .notInTheChain: return try opened(write("v3", after: v2.head, by: mac), before: [])
        case .laterThanHeld:
            held.vault = v2.head
            return try opened(v3, before: [])
        case .numberedPastTheEnd:
            var last = v2
            last.link.version = .max
            return try opened(last, before: [v3.link])
        case .anotherAccount:
            held.accountID = UUID()
            return try opened(v2, before: [v3.link])
        case .anotherFormat:
            var other = v2
            other.link.format = CloudFormat(.blob, number: 1)
            return try opened(other, before: [v3.link])
        case .underAKeyNobodyKept:
            held.vaultKey = VaultKey(epoch: 2)
            return try opened(v2, before: [v3.link])
        }
    }
}
