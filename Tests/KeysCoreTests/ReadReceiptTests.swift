import Testing
@testable import KeysCore

@Suite("Keys Cloud: who knows a device was removed, by their own word")
struct ReadReceiptTests {
    @Test func whoReadTheRemovalConfirmsIt() {
        #expect(receipts(.tookTheRemoval) == "the iPad confirmed, at list 2, v2")
        // It trusts the phone no more, even before it can read the vault again.
        #expect(receipts(.tookTheKeysOnly) == "the iPad confirmed, at list 2, v1")
        // A list since then changes nothing about the removal.
        #expect(receipts(.tookItBeforeALaterList) == "the iPad confirmed, at list 2, v2")
        #expect(receiptSaysWhatItsAppReads())
        #expect(receipts(.toTheIPad) == "the Mac confirmed, at list 2, v2")
    }

    @Test func whoWasKeptInTheDarkDoesNot() {
        #expect(receipts(.nothingSent) == "the iPad waiting, nothing from it")
        #expect(receipts(.stoppedBeforeIt) == "the iPad waiting, at list 1, v1")
        // Without the list it names at hand, there is no telling whose it is.
        #expect(receipts(.theLaterListAlone) == "the iPad waiting, at list 2, v2")
        #expect(receipts(.noLists) == "")
    }

    @Test func whoWentOnWithTheRemovedDeviceIsToldApart() {
        #expect(receipts(.wentOnWithThePhone) == "the iPad parted, at list 1, v2")
        #expect(receipts(.wentFurtherWithThePhone) == "the iPad parted, at list 1, v3, ahead")
        // The phone changed the keys too, for whoever still trusted it: the same numbers, another list.
        #expect(receipts(.tookThePhonesOwnChange) == "the iPad parted, at list 2, v2")
        #expect(receipts(.tookThePhonesKeysOnly) == "the iPad parted, at list 2, v1")
        #expect(receipts(.tookTheRemovalAfterThePhones) == "the iPad parted, at list 2, v3, ahead")
        #expect(receipts(.wentOnUnderAReplacedList) == "the iPad parted, at list 2, v3, ahead")
        #expect(receipts(.anotherVersionOfTheSameNumber) == "the iPad parted, at list 2, v3")
        #expect(receipts(.anotherVersionAListNames) == "the iPad parted, at list 2, v3")
        // Whatever else the server shows with it.
        #expect(receipts(.partedAndConfirmed) == "the iPad parted, at list 1, v2")
        #expect(receipts(.confirmedAndParted) == "the iPad parted, at list 1, v2")
    }

    @Test func whoReadFurtherSaysThereIsMore() {
        #expect(receipts(.readALaterVersion) == "the iPad confirmed, at list 2, v3, ahead")
        #expect(receipts(.readALaterList) == "the iPad waiting, at list 3, v2, ahead")
        #expect(receipts(.readALaterChangeOfKeys) == "the iPad waiting, at list 3, v3, ahead")
    }

    @Test func anOlderOneShownWithItTakesNothingBack() {
        #expect(receipts(.aStaleOneToo) == "the iPad confirmed, at list 2, v2")
        #expect(receipts(.aStaleOneFirst) == "the iPad confirmed, at list 2, v2")
    }

    @Test func onlyAnAppInTheListGivesOne() {
        #expect(receipts(.byThePhone) == "the iPad waiting, nothing from it")
        // Its code is the server's.
        #expect(receipts(.byTheBrowser) == "the iPad waiting, nothing from it")
        #expect(receipts(.browserMakesOne) == "untrustedSignature")
        #expect(receipts(.strangerMakesOne) == "untrustedSignature")
    }

    @Test(arguments: [ReceiptScenario.underAnotherKey, .forAnotherPurpose, .anotherAccount, .anotherFormat, .anotherList, .anotherVault, .anotherReads, .anotherTime, .anotherDevice, .asTheMac])
    func oneItsDeviceDidNotSignAsItIsSaysNothing(_ scenario: ReceiptScenario) {
        #expect(receipts(scenario) == "the iPad waiting, nothing from it")
    }
}
