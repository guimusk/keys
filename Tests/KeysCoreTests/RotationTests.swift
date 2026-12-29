import Testing
@testable import KeysCore

@Suite("Keys Cloud: a device removed, and every key changed with it")
struct RotationTests {
    @Test func whoStaysReadsTheVaultUnderTheNewKey() {
        #expect(removal(.newestStays) == "v4, 3 devices, v3, the new secret key")
        // However far behind it was: the vault under the new key came with the removal.
        #expect(removal(.farBehindStays) == "v4, 3 devices, v3, the new secret key")
        // The same with nobody leaving.
        #expect(removal(.nobodyLeaves) == "v4, 4 devices, v3, the new secret key")
    }

    @Test func aBrowserThatStaysGetsTheVaultKeyAlone() {
        #expect(removal(.browserStays) == "v4, 3 devices, v3, no secret key")
        // An app without it could never sign in again.
        #expect(removal(.appWithoutTheSecretKey) == "unknownFormat")
    }

    @Test func theMacThatStoppedBeforeHearingBackGetsItsKeysToo() {
        #expect(removal(.writerNeverHeardBack) == "v4, 3 devices, v3, the new secret key")
    }

    @Test func aNewMacOpensTheVaultFromTheSameWrite() {
        #expect(removal(.newMacWithThePassword) == "v4, 3 devices, v3")
        #expect(removal(.newMacWithTheKit) == "v4, 3 devices, v3")
    }

    @Test func whatTheRemovedDeviceKnewOpensAndSignsNothing() {
        #expect(removal(.oldSecretKey) == "cannotOpen")
        #expect(removal(.oldKit) == "cannotOpen")
        #expect(removal(.oldLoginSecret) == "signs in until now, not after")
        #expect(removal(.removedOpensTheVault) == "cannotOpen")
        #expect(removal(.whoGetsTheKeys) == "the Mac, the iPad, the browser")
        #expect(removal(.removedTakesAnothersKeys) == "cannotOpen")
        #expect(removal(.removedWritesOn) == "rolledBack")
    }

    @Test func theWaysInFromBeforeItLeadNowhere() {
        // Put back by the server, for a device to go on under the keys the phone knows.
        #expect(removal(.oldPasskeyEnvelope) == "epoch 1 before it, rolledBack after")
        #expect(removal(.oldPasswordEnvelope) == "cannotOpen")
        #expect(removal(.oldKitEnvelope) == "cannotOpen")
    }

    @Test func aSheetIsPutInForceOnce() {
        // The phone may have kept the first one, however many changes of keys ago it was.
        #expect(removal(.sheetBeforeLast) == "oldSheet")
        #expect(removal(.sheetInForce) == "oldSheet")
        // Which sheets there were takes all the lists to tell.
        #expect(removal(.listsNotReadFromTheFirst) == "missingVersions")
    }

    @Test func aRefusedOneIsMadeAgainWithTheSheetAlreadyPrinted() {
        #expect(removal(.madeAgainWithTheSameSheet) == "v5, the same kit, epoch 2")
    }

    @Test func aMistypedPasswordIsNeverTheNewOne() {
        // What signs in until now is made from the same typed password, so the server refuses it all.
        #expect(removal(.wrongPassword) == "refused by the server, not after")
    }

    @Test func isNotMadeFromAnythingButTheAccountAsItIs() {
        #expect(removal(.removesAStranger) == "unknownFormat")
        #expect(removal(.removesItself) == "untrustedSignature")
        #expect(removal(.byABrowser) == "untrustedSignature")
        #expect(removal(.sameSecretKey) == "unknownFormat")
        #expect(removal(.behindOnTheVault) == "rolledBack")
        #expect(removal(.behindOnTheLists) == "unknownFormat")
        #expect(removal(.lastEpoch) == "unknownFormat")
    }
}
