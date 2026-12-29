import Testing
@testable import KeysCore

@Suite("Keys Cloud: a format never goes back, and a later one is known for it")
struct CloudFormatTests {
    @Test func everythingIsInOneFormat() {
        #expect(formatsWritten() == ["keys-cloud-blob/2", "keys-cloud-devices/2", "keys-cloud-delivery/2", "keys-cloud-receipt/2", "keys-cloud-envelope/2", "keys-cloud-pairing/2"])
        #expect(readFormat("keys-cloud-blob/2") == "blob 2")
        #expect(readFormat("keys-cloud-envelope/2") == "envelope 2")
    }

    @Test func aLaterFormatAsksForAnUpdateWhateverIsInIt() {
        #expect(sentInFormat(3) == Array(repeating: "newerFormat", count: 6))
        #expect(sentInFormat(1) == Array(repeating: "unknownFormat", count: 6))
        for thing in AnotherFormat.allCases where thing != .anotherKind {
            #expect(openInFormat(3, thing) == "newerFormat")
            #expect(openInFormat(1, thing) == "unknownFormat")
        }
        #expect(formatOfTheAccount(2) == "read")
        #expect(formatOfTheAccount(3) == "newerFormat")
        #expect(formatOfTheAccount(1) == "unknownFormat")
    }

    @Test func aFormatIsWrittenOneWay() {
        for text in ["", "/", "2", "keys-cloud-blob", "keys-cloud-blob/", "keys-cloud-blob/02", "keys-cloud-blob/+2", "keys-cloud-blob/2/", "keys-cloud-blob/2/2", " keys-cloud-blob/2", "keys-cloud-BLOB/2", "Keys-cloud-blob/2", "keys-other-blob/2", "keys-cloud-other/3", "keys-cloud-blob/03", "keys-cloud-blob/4294967298", "keys-cloud-blob/-1"] {
            #expect(readFormat(text) == "unknownFormat")
        }
        // One kind of thing doesn't pass for another.
        #expect(openInFormat(2, .anotherKind) == "unknownFormat")
        #expect(openInFormat(3, .anotherKind) == "unknownFormat")
    }

    @Test func theListsNeverGoBackToAnEarlierFormat() {
        #expect(formatChange(.listStays) == "list 2 in format 2")
        #expect(formatChange(.listGoesDown) == "rolledBack")
        #expect(formatChange(.listGoesDownWithTheKeys) == "rolledBack")
        // Nor does anyone write what the others would refuse.
        #expect(formatChange(.writesAfterGoingUp) == "rolledBack")
        #expect(formatChange(.sealsAfterGoingUp) == "rolledBack")
    }

    @Test func theyGoUpOnlyWithTheKeys() {
        #expect(formatChange(.listGoesUp) == "rotationRequired")
        #expect(formatChange(.listGoesUpWithTheKeys) == "list 2 in format 2")
    }

    @Test func aVersionIsInTheFormatOfItsList() {
        #expect(formatChange(.versionStays) == "v1")
        #expect(formatChange(.versionUnderALaterFormat) == "rolledBack")
        #expect(formatChange(.versionUnderAnEarlierOne) == "unknownFormat")
        #expect(formatChange(.versionUnderTheListBefore) == "v1")
    }

    @Test func noneOfThatIsAReasonToGoAroundADevice() {
        // The server takes none of it from a device, so it is the server's doing.
        #expect(formatChange(.readsTheListGoingDown) == "rolledBack")
        #expect(formatChange(.readsTheListGoingUp) == "rotationRequired")
    }

    @Test func anAppPutBackToAnOlderVersionKnowsWhy() {
        #expect(keptInFormat(2, asToday: true) == "the same")
        #expect(keptInFormat(3, asToday: true) == "newerFormat")
        #expect(keptInFormat(3, asToday: false) == "newerFormat")
    }

    @Test func aNewDeviceTooOldForTheAccountStopsAtTheChallenge() {
        #expect(pairingInFormat(3, whole: false) == "newerFormat")
        #expect(pairingInFormat(3) == "newerFormat, then pairingEnded")
        #expect(pairingInFormat(1) == "unknownFormat, then pairingEnded")
        #expect(pairingInFormat(2) == "answered, then pairingEnded")
        #expect(pairingCodeCoversTheFormat())
    }
}
