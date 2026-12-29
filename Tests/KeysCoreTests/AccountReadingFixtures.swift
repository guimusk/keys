// An account with something in it that no device takes, and the way around it (`AccountReading`).
import CryptoKit
import Foundation
@testable import KeysCore

/// A Mac, an iPad, a phone and a browser, all trusted, and a stranger that only signed in. The
/// vault is at v2, under the second list.
private struct Household {
    let mac = PairedDevice(), pad = PairedDevice(), phone = PairedDevice(), browser = PairedDevice(), stranger = PairedDevice()
    let key = VaultKey(), secretKey = AccountSecretKey(), printed = RecoveryKey()
    let l1: DeviceList, s1: DeviceList.State, v1: CloudBlob
    let l2: DeviceList, s2: DeviceList.State, v2: CloudBlob

    init() throws {
        let three = [mac.record(), pad.record(addedBy: mac.id), phone.record(addedBy: mac.id)]
        l1 = try DeviceList.write(DeviceListContents(devices: three), with: key, accountID: account, after: nil, vault: .start, newKit: printed.kit(), signer: mac.signer)
        s1 = try l1.open(with: key, accountID: account, after: nil)
        v1 = try CloudBlob.seal(vaultSaying("v1"), with: key, accountID: account, under: s1, after: .start, device: mac.signer)
        l2 = try DeviceList.write(DeviceListContents(devices: three + [browser.record(addedBy: mac.id, role: .browser)]), with: key, accountID: account, after: s1, vault: v1.head, signer: mac.signer)
        s2 = try l2.open(with: key, accountID: account, after: s1)
        v2 = try CloudBlob.seal(vaultSaying("v2"), with: key, accountID: account, under: s2, after: v1.head, device: phone.signer)
    }

    /// The list after the second (or `previous`), saying whatever `signer` likes.
    func list(_ contents: DeviceListContents?, by signer: DeviceSigner, after previous: DeviceList.State? = nil, vault: ChainHead? = nil, change: (inout DeviceList) -> Void = { _ in }) throws -> DeviceList {
        try forgedList(contents, with: key, accountID: account, after: previous ?? s2, vault: vault ?? v2.head, signer: signer, change: change)
    }

    /// The version after v2 (or `parent`), under any list, whoever signs it.
    func version(by signer: DeviceSigner, after parent: ChainHead? = nil, under list: ChainHead? = nil, change: (inout VaultLink) -> Void = { _ in }) throws -> VaultLink {
        let head = parent ?? v2.head
        var link = VaultLink(accountID: account, version: head.version + 1, previousHash: head.hash, list: list ?? s2.head, deviceID: signer.deviceID, createdAtMillis: 0, sealedHash: KeyEnvelope.randomBytes(32), signature: Data())
        change(&link)
        link.signature = try signer.sign(link.signedBytes, for: .blob)
        return link
    }

    /// The second list with `count` devices more, all put in by the phone.
    func crowded(_ count: Int) -> DeviceListContents {
        DeviceListContents(devices: s2.contents.devices + (0..<count).map { _ in PairedDevice().record(addedBy: phone.id) })
    }

    /// The same, weighing all a device's list may, to the last bytes: names that take six for one.
    func heavy() throws -> DeviceListContents {
        var contents = crowded(990)
        for i in contents.devices.indices.dropFirst(4) { contents.devices[i].name = "" }
        var left = try DeviceList.Limits.device.sealed - 28 - CanonicalJSON.write(contents).count
        for i in contents.devices.indices.dropFirst(4) {
            let count = min(DeviceRecord.maximumNameBytes, left / 6)
            contents.devices[i].name = String(repeating: "\u{1}", count: count)
            left -= count * 6
        }
        return contents
    }

    func name(_ id: UUID) -> String {
        [mac.id: "the Mac", pad.id: "the iPad", phone.id: "the phone", browser.id: "the browser", stranger.id: "the stranger"][id] ?? "someone"
    }

    /// "list 2, v2", and what was refused, by whom and why.
    func summary(_ reading: AccountReading) -> String {
        let reached = "list \(reading.lists.last?.head.version ?? 0), v\(reading.vault.version)"
        guard let refused = reading.refused else { return reached }
        let writer = switch refused.writer {
        case .device(let id): name(id)
        case .recoveryKit: "the kit"
        case .stranger(let id): "\(name(id)), not trusted"
        }
        return "\(reached); refused \(refused.item) \(refused.version) by \(writer): \(refused.failure)"
    }

    /// What the iPad makes of what follows the second list and v2.
    func read(_ lists: [DeviceList], _ versions: [VaultLink] = []) throws -> AccountReading {
        try AccountReading.read(lists: lists, versions: versions, from: [s1, s2], vault: v2.head, with: key, accountID: account)
    }
}

enum ReadingScenario {
    case catchesUp, listBetweenVersions, startsAnew, nothingNew
    case garbage, dropsADevice, addsTooMany, byABrowser, byTheKit, byAStranger, posingAsTheMac, posingAsTheKit
    case versionByAStranger, twoVersionsByAStranger, allThatWasSeen, versionPosing, versionUnderARefusedList, listAfterARefusedOne, refusedListOverARefusedVersion,
         listOverARefusedVersion, listOverTwoRefusedVersions, startsAnewOverARefusedVersion, listsFirst, listsFirstNotAllShown, listsFirstThenARefusedVersion,
         listsFirstAndALosingVersion, startsAnewUpToIt, startsAnewShortOfIt
    case gapInTheVersions, versionsNotRead, gapInTheLists, listNumberSkipped, versionNumberSkipped, anotherHistory, versionOfAnotherHistory, anotherVersionTwo, strangersInPlaceOfTheListed, anotherAccount, versionOfAnotherAccount
    case keysChanged, keysChangedNotTheKit, kitChangedNotTheKeys
    case versionUnderAListNotRead, versionUnderAReplacedList, laterFormat, laterVersionFormat, onlyAnOlderKey, olderKeyAndNothingNew
}

/// What a device takes of an account, and what it refuses, or why it can't tell.
func accountReading(_ scenario: ReadingScenario) -> String {
    describe {
        let home = try Household(), phone = home.phone.signer, devices = home.s2.contents.devices
        func refused(_ list: DeviceList) throws -> String { home.summary(try home.read([list])) }
        let garbage = try home.list(nil, by: phone)
        let theirs = try home.version(by: home.stranger.signer)
        let theirHead = try home.version(by: home.stranger.signer).head

        switch scenario {
        case .catchesUp:
            return home.summary(try AccountReading.read(lists: [home.l2], versions: [home.v1.link, home.v2.link], from: [home.s1], vault: .start, with: home.key, accountID: account))
        case .listBetweenVersions:
            // v3 under the second list, then a third list, then v4 under that one.
            let v3 = try home.version(by: phone)
            let l3 = try home.list(home.crowded(1), by: phone, vault: v3.head)
            let v4 = try home.version(by: phone, after: v3.head, under: l3.head)
            return home.summary(try home.read([l3], [v3, v4]))
        case .startsAnew:
            // From the version the newest list names: the server may hold none before.
            return home.summary(try AccountReading.read(lists: [home.l1, home.l2], versions: [home.v2.link], with: home.key, accountID: account))
        case .nothingNew: return home.summary(try home.read([]))

        case .garbage: return try refused(garbage)
        case .dropsADevice: return try refused(home.list(DeviceListContents(devices: Array(devices.dropLast())), by: phone))
        case .addsTooMany: return try refused(home.list(home.crowded(997), by: phone))
        case .byABrowser: return try refused(home.list(home.s2.contents, by: home.browser.signer))
        case .byTheKit: return try refused(home.list(home.crowded(2), by: home.printed.signer(as: home.s2.kit)))
        case .byAStranger: return try refused(home.list(home.s2.contents, by: home.stranger.signer))
        case .posingAsTheMac: return try refused(home.list(home.s2.contents, by: DeviceSigner(deviceID: home.mac.id, softwareKey: home.stranger.signing)))
        case .posingAsTheKit: return try refused(home.list(home.s2.contents, by: DeviceSigner(deviceID: home.s2.kit.kitID, softwareKey: home.stranger.signing)))

        case .versionByAStranger: return home.summary(try home.read([], [theirs]))
        case .twoVersionsByAStranger: return home.summary(try home.read([], [theirs, try home.version(by: home.stranger.signer, after: theirs.head)]))
        case .allThatWasSeen:
            let seen = try home.read([garbage], [theirs, try home.version(by: home.stranger.signer, after: theirs.head)]).seen
            return "list \(seen.list.version), v\(seen.vault.version)"
        case .versionPosing: return home.summary(try home.read([], [try home.version(by: DeviceSigner(deviceID: home.mac.id, softwareKey: home.stranger.signing))]))
        case .versionUnderARefusedList:
            // A good version, the list nobody opens, and another version under that.
            let v3 = try home.version(by: phone), bad = try home.list(nil, by: phone, vault: v3.head)
            return home.summary(try home.read([bad], [v3, try home.version(by: phone, after: v3.head, under: bad.head)]))
        case .refusedListOverARefusedVersion:
            return home.summary(try home.read([try home.list(nil, by: phone, vault: theirs.head)], [theirs]))
        case .listOverARefusedVersion, .startsAnewOverARefusedVersion, .listsFirst, .listsFirstThenARefusedVersion:
            // A list every device takes, by one in the wrong hands, over a version nobody would.
            // A new device starts there, and so does one that read the lists first.
            let l3 = try home.list(home.crowded(1), by: phone, vault: theirs.head)
            if scenario == .listOverARefusedVersion { return home.summary(try home.read([l3], [theirs])) }
            if scenario == .startsAnewOverARefusedVersion { return home.summary(try AccountReading.read(lists: [home.l1, home.l2, l3], versions: [home.v2.link, theirs], with: home.key, accountID: account)) }
            let states = try DeviceList.walk([l3], from: home.s2, with: home.key, accountID: account)
            let versions = [theirs] + (scenario == .listsFirst ? [] : [try home.version(by: home.stranger.signer, after: theirs.head, under: l3.head)])
            return home.summary(try AccountReading.read(lists: [], versions: versions, from: [home.s1] + states, vault: home.v2.head, with: home.key, accountID: account))
        case .listOverTwoRefusedVersions, .listsFirstNotAllShown:
            let v4 = try home.version(by: home.stranger.signer, after: theirs.head), l3 = try home.list(home.crowded(1), by: phone, vault: v4.head)
            if scenario == .listOverTwoRefusedVersions { return home.summary(try home.read([l3], [theirs, v4])) }
            let states = try DeviceList.walk([l3], from: home.s2, with: home.key, accountID: account)
            return home.summary(try AccountReading.read(lists: [], versions: [theirs], from: [home.s1] + states, vault: home.v2.head, with: home.key, accountID: account))
        case .listsFirstAndALosingVersion:
            // The iPad's version 3 lost to the phone's, which the next list names: showing it is
            // the server's doing.
            let won = try home.version(by: phone), lost = try home.version(by: home.pad.signer)
            let states = try DeviceList.walk([try home.list(home.crowded(1), by: phone, vault: won.head)], from: home.s2, with: home.key, accountID: account)
            return home.summary(try AccountReading.read(lists: [], versions: [lost], from: [home.s1] + states, vault: home.v2.head, with: home.key, accountID: account))
        case .listAfterARefusedOne:
            let after = try home.list(home.s2.contents, by: phone, after: .init(format: DeviceList.format, head: garbage.head, vault: garbage.vault, kit: garbage.kit, contents: home.s2.contents))
            return home.summary(try home.read([garbage, after]))
        case .startsAnewUpToIt, .startsAnewShortOfIt:
            // Going around from short of it would drop v2, a good one.
            return home.summary(try AccountReading.read(lists: [home.l1, home.l2, garbage], versions: scenario == .startsAnewUpToIt ? [home.v1.link, home.v2.link] : [], with: home.key, accountID: account))

        case .gapInTheVersions:
            let v3 = try home.version(by: phone)
            return home.summary(try home.read([], [try home.version(by: phone, after: v3.head)]))
        case .versionsNotRead: return try refused(home.list(home.crowded(1), by: phone, vault: home.version(by: phone).head))
        case .gapInTheLists:
            let l3 = try home.list(home.crowded(1), by: phone)
            return try refused(home.list(home.crowded(1), by: phone, after: .init(format: DeviceList.format, head: l3.head, vault: l3.vault, kit: l3.kit, contents: home.s2.contents)))
        case .listNumberSkipped: return try refused(home.list(nil, by: phone) { $0.version += 1 })
        case .versionNumberSkipped: return home.summary(try home.read([], [try home.version(by: phone) { $0.version += 1 }]))
        case .anotherHistory: return try refused(home.list(nil, by: phone) { $0.previousHash = Data(repeating: 1, count: 32) })
        case .versionOfAnotherHistory: return home.summary(try home.read([], [try home.version(by: phone) { $0.previousHash = Data(repeating: 1, count: 32) }]))
        case .anotherVersionTwo:
            // The list names a v3 other than the one shown.
            return home.summary(try home.read([try home.list(home.crowded(1), by: phone, vault: theirHead)], [try home.version(by: phone)]))
        case .strangersInPlaceOfTheListed:
            // The same, and a stranger wrote the one shown.
            return home.summary(try home.read([try home.list(home.crowded(1), by: phone, vault: home.version(by: phone).head)], [theirs]))
        case .anotherAccount: return try refused(home.list(nil, by: phone) { $0.accountID = otherAccount })
        case .versionOfAnotherAccount: return home.summary(try home.read([], [try home.version(by: phone) { $0.accountID = otherAccount }]))
        case .keysChanged: return try refused(home.list(nil, by: phone) { $0.keyEpoch = 2; $0.kit = RecoveryKey().kit() })
        case .keysChangedNotTheKit: return try refused(home.list(nil, by: phone) { $0.keyEpoch = 2 })
        case .kitChangedNotTheKeys: return try refused(home.list(nil, by: phone) { $0.kit = RecoveryKey().kit() })
        case .versionUnderAListNotRead: return home.summary(try home.read([], [try home.version(by: phone, under: garbage.head)]))
        case .versionUnderAReplacedList: return home.summary(try home.read([], [try home.version(by: phone, under: home.s1.head)]))
        case .laterFormat: return try refused(home.list(nil, by: phone) { $0.format = CloudFormat(.devices, number: 3) })
        case .laterVersionFormat: return home.summary(try home.read([], [try home.version(by: phone) { $0.format = CloudFormat(.blob, number: 3) }]))
        case .onlyAnOlderKey:
            return home.summary(try AccountReading.read(lists: [home.l1, home.l2], versions: [], with: VaultKey(epoch: 2), accountID: account))
        case .olderKeyAndNothingNew:
            return home.summary(try AccountReading.read(lists: [], versions: [], from: [home.s2], vault: home.v2.head, with: VaultKey(epoch: 2), accountID: account))
        }
    }
}

enum AroundScenario {
    case removesTheWriter, whoStaysFollows, theBrowserFollows, newMacFollows
    case onlyTheKitLeft, onlyTheKitLeftOthersFollow, theListWasFull, theListWasHeavy, fullForAnotherDevice, anotherAdding
}

/// The way around a list that no device opens, written by the phone: what whoever the scenario
/// names ends up with.
func goingAround(_ scenario: AroundScenario) -> String {
    describe {
        let home = try Household(), new = PairedDevice(), password = "açaí com granola", rounds = MasterPassword.iterationRange.lowerBound
        let sheet = RecoverySheet()

        // The iPad reads as far as it can, and removes whoever wrote what stopped it.
        if [.removesTheWriter, .whoStaysFollows, .theBrowserFollows, .newMacFollows].contains(scenario) {
            let bad = try home.list(nil, by: home.phone.signer)
            let reading = try home.read([bad])
            guard case .device(let writer) = reading.refused?.writer, let list = reading.lists.last else { return "nobody to remove" }
            let held = AccountState(accountID: account, vaultKey: home.key, secretKey: home.secretKey, list: list, vault: reading.vault)
            let made = try KeyRotation.make(removing: [writer], from: held, lists: reading.lists, vault: vaultSaying("v3"), password: password, serverSalt: accountSalt, iterations: rounds, sheet: sheet, device: home.pad.signer)
            let rotation = made.rotation
            switch scenario {
            case .newMacFollows:
                let opened = try rotation.envelopes[0].open(password: password, secretKey: sheet.secretKey, accountID: account, currentEpoch: 0)
                return home.summary(try AccountReading.read(lists: [home.l1, home.l2, rotation.list], versions: [rotation.blob.link], with: opened, accountID: account))
            case .whoStaysFollows, .theBrowserFollows:
                // It refused the same list, and is where it was.
                let device = scenario == .whoStaysFollows ? home.mac : home.browser
                guard let delivery = rotation.deliveries.first(where: { $0.recipientID == device.id }) else { return "nothing sent" }
                let received = try DeviceList.receiveRotation(delivery, lists: [rotation.list], from: home.s2, holding: home.key, as: device.signer, agreementKey: device.agreement, accountID: account)
                let caughtUp = try AccountReading.read(lists: [], versions: [rotation.blob.link], from: received.lists, vault: home.v2.head, with: received.vaultKey, accountID: account)
                return "\(home.summary(caughtUp)), \(listSummary(received.lists))"
            default:
                return "\(home.name(writer)) leaves; list \(rotation.list.version) after \(rotation.list.previousHash == home.l2.head.hash ? "the last good one" : "another"), \(rotation.deliveries.count) stay"
            }
        }

        // Everything but the sheet and a new Mac is gone: the kit's list and the removal, at once.
        var last = home.s2, lists: [DeviceList] = []
        switch scenario {
        case .theListWasFull, .fullForAnotherDevice:
            lists = [try home.list(home.crowded(996), by: home.phone.signer)]
        case .theListWasHeavy:
            lists = [try home.list(home.heavy(), by: home.phone.signer)]
        default: break
        }
        if let full = lists.first { last = try full.open(with: home.key, accountID: account, after: last) }
        if scenario == .fullForAnotherDevice {
            let one = DeviceListContents(devices: last.contents.devices + [new.record(addedBy: home.mac.id)])
            return listSummary(try home.list(one, by: home.mac.signer, after: last).open(with: home.key, accountID: account, after: last))
        }
        lists = [home.l1, home.l2] + lists
        let bad = try home.list(nil, by: home.phone.signer, after: last)
        let reading = try AccountReading.read(lists: lists + [bad], versions: [home.v2.link], with: home.key, accountID: account)
        guard let base = reading.lists.last, reading.refused != nil else { return "nothing refused" }
        let adding = try DeviceList.adding(new.record(), with: home.printed, vaultKey: home.key, accountID: account, after: base, vault: reading.vault)
        let held = AccountState(accountID: account, vaultKey: home.key, secretKey: home.secretKey, list: try adding.open(with: home.key, accountID: account, after: base), vault: reading.vault)
        // The Mac and the iPad turn up later: they stay.
        let staying: Set = scenario == .onlyTheKitLeftOthersFollow ? [new.id, home.mac.id, home.pad.id] : [new.id]
        let gone = Set(held.list.contents.devices.map(\.deviceID)).subtracting(staying)
        let claimed = scenario == .anotherAdding ? try DeviceList.adding(new.record(), with: home.printed, vaultKey: home.key, accountID: account, after: base, vault: reading.vault) : adding
        let rotation = try KeyRotation.make(removing: gone, adding: claimed, from: held, lists: reading.lists + [held.list], vault: vaultSaying("v3"), password: password, serverSalt: accountSalt, iterations: rounds, sheet: sheet, device: new.signer).rotation
        guard let sent = rotation.adding else { return "the kit's list is missing" }
        if scenario == .onlyTheKitLeftOthersFollow {
            guard let delivery = rotation.deliveries.first(where: { $0.recipientID == home.mac.id }) else { return "nothing sent" }
            return listSummary(try DeviceList.receiveRotation(delivery, lists: [sent, rotation.list], from: home.s2, holding: home.key, as: home.mac.signer, agreementKey: home.mac.agreement, accountID: account).lists)
        }
        let opened = try rotation.envelopes[1].open(recoveryKey: sheet.recovery, accountID: account, currentEpoch: 0)
        let anew = try AccountReading.read(lists: lists + [sent, rotation.list], versions: [rotation.blob.link], with: opened, accountID: account)
        return "\(home.summary(anew)), \(listSummary(anew.lists))"
    }
}
