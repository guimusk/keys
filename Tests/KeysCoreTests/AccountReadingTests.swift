import Testing
@testable import KeysCore

@Suite("Keys Cloud: what a device takes of the account, and the way around what none does")
struct AccountReadingTests {
    @Test func readsBothChainsInTheirOneOrder() {
        #expect(accountReading(.catchesUp) == "list 2, v2")
        #expect(accountReading(.listBetweenVersions) == "list 3, v4")
        #expect(accountReading(.startsAnew) == "list 2, v2")
        #expect(accountReading(.nothingNew) == "list 2, v2")
    }

    @Test func stopsAtAListNoDeviceTakesAndSaysWhoWroteIt() {
        #expect(accountReading(.garbage) == "list 2, v2; refused list 3 by the phone: cannotOpen")
        #expect(accountReading(.dropsADevice) == "list 2, v2; refused list 3 by the phone: rotationRequired")
        #expect(accountReading(.addsTooMany) == "list 2, v2; refused list 3 by the phone: unknownFormat")
        #expect(accountReading(.byABrowser) == "list 2, v2; refused list 3 by the browser: untrustedSignature")
        #expect(accountReading(.byTheKit) == "list 2, v2; refused list 3 by the kit: untrustedSignature")
        #expect(accountReading(.byAStranger) == "list 2, v2; refused list 3 by the stranger, not trusted: untrustedSignature")
    }

    @Test func blamesNobodyForWhatTheyDidNotSign() {
        // Under the Mac's id, but not with its key: the Mac isn't the one to remove.
        #expect(accountReading(.posingAsTheMac) == "list 2, v2; refused list 3 by the Mac, not trusted: untrustedSignature")
        #expect(accountReading(.posingAsTheKit) == "list 2, v2; refused list 3 by someone, not trusted: untrustedSignature")
        #expect(accountReading(.versionPosing) == "list 2, v2; refused version 3 by the Mac, not trusted: untrustedSignature")
    }

    @Test func nothingAfterItCounts() {
        #expect(accountReading(.versionByAStranger) == "list 2, v2; refused version 3 by the stranger, not trusted: untrustedSignature")
        #expect(accountReading(.twoVersionsByAStranger) == "list 2, v2; refused version 3 by the stranger, not trusted: untrustedSignature")
        // A rotation around it says so, or it would be taken from half a reading.
        #expect(accountReading(.allThatWasSeen) == "list 3, v4")
        #expect(accountReading(.versionUnderARefusedList) == "list 2, v3; refused list 3 by the phone: cannotOpen")
        #expect(accountReading(.refusedListOverARefusedVersion) == "list 2, v2; refused version 3 by the stranger, not trusted: untrustedSignature")
        #expect(accountReading(.listAfterARefusedOne) == "list 2, v2; refused list 3 by the phone: cannotOpen")
        #expect(accountReading(.startsAnewUpToIt) == "list 2, v2; refused list 3 by the phone: cannotOpen")
    }

    @Test func everyDeviceTakesTheWordOfAListItAccepts() {
        // A new device starts at what the newest list names, whoever wrote that. So does any other,
        // or some would be left with an account the rest don't have.
        #expect(accountReading(.startsAnewOverARefusedVersion) == "list 3, v3")
        #expect(accountReading(.listOverARefusedVersion) == "list 3, v3")
        #expect(accountReading(.listOverTwoRefusedVersions) == "list 3, v4")
        // One that read the lists first (they come with new keys), whether it was shown it all or not.
        #expect(accountReading(.listsFirst) == "list 3, v3")
        #expect(accountReading(.listsFirstNotAllShown) == "missingVersions")
        // What comes after the list is on its own again.
        #expect(accountReading(.listsFirstThenARefusedVersion) == "list 3, v3; refused version 4 by the stranger, not trusted: untrustedSignature")
    }

    @Test func whatIsNoDevicesDoingIsNoReasonToGoAround() {
        // The server's, or something not read yet.
        #expect(accountReading(.gapInTheVersions) == "missingVersions")
        #expect(accountReading(.versionsNotRead) == "missingVersions")
        #expect(accountReading(.startsAnewShortOfIt) == "missingVersions")
        #expect(accountReading(.gapInTheLists) == "missingVersions")
        #expect(accountReading(.listNumberSkipped) == "missingVersions")
        #expect(accountReading(.versionNumberSkipped) == "missingVersions")
        #expect(accountReading(.anotherHistory) == "forked")
        #expect(accountReading(.versionOfAnotherHistory) == "forked")
        #expect(accountReading(.anotherVersionTwo) == "forked")
        #expect(accountReading(.strangersInPlaceOfTheListed) == "forked")
        #expect(accountReading(.listsFirstAndALosingVersion) == "forked")
        #expect(accountReading(.anotherAccount) == "cannotOpen")
        #expect(accountReading(.versionOfAnotherAccount) == "cannotOpen")
        #expect(accountReading(.keysChangedNotTheKit) == "unknownFormat")
        #expect(accountReading(.kitChangedNotTheKeys) == "rotationRequired")
        #expect(accountReading(.versionUnderAListNotRead) == "missingDeviceList")
        #expect(accountReading(.versionUnderAReplacedList) == "rolledBack")
        #expect(accountReading(.onlyAnOlderKey) == "rolledBack")
        #expect(accountReading(.olderKeyAndNothingNew) == "rolledBack")
        // The keys changed (they are waiting for this device), or the app is out of date.
        #expect(accountReading(.keysChanged) == "cannotOpen")
        #expect(accountReading(.laterFormat) == "unknownFormat")
        #expect(accountReading(.laterVersionFormat) == "unknownFormat")
    }

    @Test func whoeverWroteItIsRemovedAroundIt() {
        #expect(goingAround(.removesTheWriter) == "the phone leaves; list 3 after the last good one, 3 stay")
        // The others refused it too, and go on from where they were.
        #expect(goingAround(.whoStaysFollows) == "list 3, v3, 3 devices, v3")
        #expect(goingAround(.theBrowserFollows) == "list 3, v3, 3 devices, v3")
        #expect(goingAround(.newMacFollows) == "list 3, v3")
    }

    @Test func theSheetAndANewMacAreEnough() {
        #expect(goingAround(.onlyTheKitLeft) == "list 4, v3, 1 devices, v4")
        #expect(goingAround(.onlyTheKitLeftOthersFollow) == "3 devices, v4")
        #expect(goingAround(.anotherAdding) == "unknownFormat")
    }

    @Test func aStolenMacCannotFillTheListAgainstTheSheet() {
        #expect(goingAround(.theListWasFull) == "list 5, v3, 1 devices, v5")
        #expect(goingAround(.theListWasHeavy) == "list 5, v3, 1 devices, v5")
        #expect(goingAround(.fullForAnotherDevice) == "unknownFormat")
    }
}
