import Testing
@testable import KeysCore

@Suite("Keys Cloud: what is sealed can be written only one way")
struct CanonicalTests {
    @Test func theAppTakesAndRefusesWhatTheWebDoes() {
        let result = canonicalMismatches()
        #expect(result.wrong == [])
        #expect(result.count > 80)
    }

    @Test func everyCharacterIsWrittenThatWay() {
        #expect(charactersReadBack())
    }

    @Test func nothingIsWrittenThatCouldNotBeRead() {
        #expect(unreadableWritten() == 0)
    }

    @Test func aListWrittenAnotherWayIsRefused() {
        #expect(sealedAnotherWay(.list) == "cannotOpen")
        // Every device refuses it, so the one that wrote it can be removed.
        #expect(sealedAnotherWay(.listGoneAround) == "refused: cannotOpen")
    }

    @Test func soIsAVault() {
        #expect(sealedAnotherWay(.vaultOnWriting) == "unknownFormat")
        #expect(sealedAnotherWay(.vaultOnReading) == "cannotOpen")
        #expect(sealedAnotherWay(.vaultFromBefore) == "cannotOpen")
        #expect(sealedAnotherWay(.notJSON) == "cannotOpen")
    }

    @Test func nothingHidesInThePadding() {
        #expect(sealedAnotherWay(.padding) == "cannotOpen")
        #expect(sealedAnotherWay(.spareBlock) == "cannotOpen")
    }
}
