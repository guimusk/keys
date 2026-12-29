// What the devices that stay say of a removal, and what the Mac that wrote it makes of it (`ReadReceipt`).
import CryptoKit
import Foundation
@testable import KeysCore

enum ReceiptScenario {
    case tookTheRemoval, tookTheKeysOnly, tookItBeforeALaterList, nothingSent, stoppedBeforeIt, theLaterListAlone
    case wentOnWithThePhone, wentFurtherWithThePhone, tookThePhonesOwnChange, tookThePhonesKeysOnly, tookTheRemovalAfterThePhones, wentOnUnderAReplacedList, anotherVersionOfTheSameNumber, anotherVersionAListNames, partedAndConfirmed, confirmedAndParted
    case readALaterVersion, readALaterList, readALaterChangeOfKeys
    case aStaleOneToo, aStaleOneFirst
    case byThePhone, byTheBrowser, browserMakesOne, strangerMakesOne, underAnotherKey, forAnotherPurpose, anotherAccount, anotherFormat
    case anotherList, anotherVault, anotherTime, anotherReads, anotherDevice, asTheMac
    case toTheIPad, noLists
}

/// A Mac, an iPad, a phone and a browser, and the Mac removes the phone: "list 2" and v2, under new
/// keys. What it then makes of the iPad's receipt, unless the scenario says otherwise.
func receipts(_ scenario: ReceiptScenario) -> String {
    describe {
        let mac = PairedDevice(), pad = PairedDevice(), phone = PairedDevice(), browser = PairedDevice(), stranger = PairedDevice()
        let key = VaultKey(), rounds = MasterPassword.iterationRange.lowerBound, date = Date(timeIntervalSince1970: 1_798_329_600)
        let four = DeviceListContents(devices: [mac.record(), pad.record(addedBy: mac.id), phone.record(addedBy: mac.id), browser.record(addedBy: mac.id, role: .browser)])
        let s1 = try writeList(four, with: key, accountID: account, after: nil, vault: .start, signer: mac.signer).open(with: key, accountID: account, after: nil)
        let v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: mac.signer).head
        let before = AccountState(accountID: account, vaultKey: key, secretKey: AccountSecretKey(), list: s1, vault: v1)
        func change(removing gone: Set<UUID>, from held: AccountState, by writer: PairedDevice) throws -> AccountState {
            try KeyRotation.make(removing: gone, from: held, lists: held.list == s1 ? [s1] : [s1, held.list], vault: vaultSaying("v2"), password: "açaí com granola", serverSalt: accountSalt, iterations: rounds, sheet: RecoverySheet(), device: writer.signer).held
        }
        let removed = try change(removing: [phone.id], from: before, by: mac)
        /// `held` once its device read one more version of the vault, or one more list (with a new Mac in it).
        func oneMoreVersion(_ held: AccountState, by writer: PairedDevice) throws -> AccountState {
            var held = held
            held.vault = try CloudBlob.seal(vaultSaying("more"), with: held.vaultKey, accountID: account, under: held.list, after: held.vault, device: writer.signer).head
            return held
        }
        func oneMoreList(_ held: AccountState, by writer: PairedDevice) throws -> AccountState {
            var held = held, contents = held.list.contents
            contents.devices.append(PairedDevice().record(addedBy: writer.id))
            held.list = try DeviceList.write(contents, with: held.vaultKey, accountID: account, after: held.list, vault: held.vault, signer: writer.signer).open(with: held.vaultKey, accountID: account, after: held.list)
            return held
        }
        func said(_ held: AccountState, by device: PairedDevice? = nil) throws -> ReadReceipt { try ReadReceipt(of: held, by: (device ?? pad).signer, at: date) }
        /// The iPad's good receipt, changed after it was signed.
        func changed(_ change: (inout ReadReceipt) -> Void) throws -> ReadReceipt {
            var receipt = try said(removed)
            change(&receipt)
            return receipt
        }
        /// The same, signed again over what it says now, by `signer`.
        func forged(by signer: DeviceSigner, for purpose: DeviceSigner.Purpose = .receipt, _ change: (inout ReadReceipt) -> Void = { _ in }) throws -> ReadReceipt {
            var receipt = try changed(change)
            receipt.signature = try signer.sign(receipt.signedBytes, for: purpose)
            return receipt
        }

        var held = removed, lists = [s1, removed.list], me = mac.id
        let shown: [ReadReceipt]
        switch scenario {
        case .tookTheRemoval: shown = [try said(removed)]
        case .tookTheKeysOnly:
            // Its session had ended: it has the new keys and lists, and can't read the vault yet.
            var half = removed
            half.vault = v1
            shown = [try said(half)]
        case .tookItBeforeALaterList, .theLaterListAlone:
            held = try oneMoreList(removed, by: mac)
            lists = scenario == .theLaterListAlone ? [held.list] : lists + [held.list]
            shown = [try said(removed)]
        case .nothingSent: shown = []
        case .stoppedBeforeIt: shown = [try said(before)]

        case .wentOnWithThePhone: shown = [try said(oneMoreVersion(before, by: phone))]
        case .wentFurtherWithThePhone: shown = [try said(oneMoreVersion(oneMoreVersion(before, by: phone), by: phone))]
        case .tookThePhonesOwnChange: shown = [try said(change(removing: [mac.id], from: before, by: phone))]
        case .tookThePhonesKeysOnly:
            // It couldn't read the vault yet: only the list tells.
            var half = try change(removing: [mac.id], from: before, by: phone)
            half.vault = v1
            shown = [try said(half)]
        case .tookTheRemovalAfterThePhones:
            // It knows of the removal now, but the vault it holds is what the phone wrote.
            var late = try oneMoreVersion(oneMoreVersion(before, by: phone), by: phone)
            late.vaultKey = removed.vaultKey
            late.list = removed.list
            shown = [try said(late)]
        case .wentOnUnderAReplacedList:
            // Under the same keys: the Mac wrote a list, and the server let the iPad write a version as if there were none.
            held = try oneMoreList(removed, by: mac)
            lists.append(held.list)
            shown = [try said(oneMoreVersion(removed, by: pad))]
        case .anotherVersionOfTheSameNumber:
            held = try oneMoreVersion(removed, by: mac)
            shown = [try said(oneMoreVersion(removed, by: pad))]
        case .anotherVersionAListNames:
            // Two versions later, so it isn't where the Mac is now, but where a list says it was.
            held = try oneMoreVersion(oneMoreList(oneMoreVersion(removed, by: mac), by: mac), by: mac)
            lists.append(held.list)
            shown = [try said(oneMoreVersion(removed, by: pad))]
        case .partedAndConfirmed, .confirmedAndParted:
            let both = [try said(oneMoreVersion(before, by: phone)), try said(removed)]
            shown = scenario == .partedAndConfirmed ? both : both.reversed()

        case .readALaterVersion: shown = [try said(oneMoreVersion(removed, by: pad))]
        case .readALaterList: shown = [try said(oneMoreList(removed, by: pad))]
        case .readALaterChangeOfKeys: shown = [try said(change(removing: [], from: removed, by: pad))]
        case .aStaleOneToo, .aStaleOneFirst:
            let both = [try said(removed), try said(before)]
            shown = scenario == .aStaleOneToo ? both : both.reversed()

        case .byThePhone: shown = [try said(before, by: phone), try forged(by: phone.signer) { $0.deviceID = phone.id }]
        case .byTheBrowser: shown = [try forged(by: browser.signer) { $0.deviceID = browser.id }]
        case .browserMakesOne: shown = [try said(removed, by: browser)]
        case .strangerMakesOne: shown = [try said(removed, by: PairedDevice(id: pad.id))]
        case .underAnotherKey: shown = [try forged(by: stranger.signer)]
        case .forAnotherPurpose: shown = [try forged(by: pad.signer, for: .login)]
        case .anotherAccount: shown = [try forged(by: pad.signer) { $0.accountID = otherAccount }]
        case .anotherFormat: shown = [try forged(by: pad.signer) { $0.format = CloudFormat(.receipt, number: 3) }]
        case .anotherList:
            var receipt = try said(before)
            receipt.list = removed.list.head
            shown = [receipt]
        case .anotherVault: shown = [try changed { $0.vault = v1 }]
        case .anotherReads: shown = [try changed { $0.reads += 1 }]
        case .anotherTime: shown = [try changed { $0.createdAtMillis += 1 }]
        case .anotherDevice:
            // The Mac's own, passed off as the iPad's.
            var receipt = try said(removed, by: mac)
            receipt.deviceID = pad.id
            shown = [receipt]
        case .asTheMac: shown = [try forged(by: pad.signer) { $0.deviceID = mac.id }]
        case .toTheIPad:
            me = pad.id
            shown = [try said(removed, by: mac), try said(before)]
        case .noLists:
            lists = []
            shown = [try said(removed)]
        }

        let names = [mac.id: "the Mac", pad.id: "the iPad", phone.id: "the phone", browser.id: "the browser"]
        let standings = ReadReceipt.standings(shown, but: me, lists: lists, vault: held.vault, accountID: account)
        return standings.filter { names[$0.deviceID] != nil }.map { standing in
            let at = standing.receipt.map { "at list \($0.list.version), v\($0.vault.version)" } ?? "nothing from it"
            return "\(names[standing.deviceID]!) \(standing.answer), \(at)\(standing.isAhead ? ", ahead" : "")"
        }.joined(separator: "; ")
    }
}

/// Whether a receipt says the format this version reads.
func receiptSaysWhatItsAppReads() -> Bool {
    let mac = PairedDevice()
    let held = AccountState(accountID: account, vaultKey: VaultKey(), secretKey: AccountSecretKey(), list: list([mac]), vault: .start)
    return (try? ReadReceipt(of: held, by: mac.signer))?.reads == CloudFormat.current
}
