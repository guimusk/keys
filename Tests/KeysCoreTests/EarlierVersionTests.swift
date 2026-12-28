import Testing
@testable import KeysCore

@Suite("Keys Cloud: the vault as it was, brought back")
struct EarlierVersionTests {
    @Test func opensOneFromBefore() {
        #expect(earlierVersion(.oneBefore) == "v2")
        #expect(earlierVersion(.twoBefore) == "v1")
        #expect(earlierVersion(.theOneHeld) == "nothing")
        // Its key was retired since: the newest list has it.
        #expect(earlierVersion(.fromBeforeAChangeOfKeys) == "v1, v4")
    }

    @Test func aNewMacWithTheSheetUndoesWhatAStolenOneDid() {
        #expect(earlierVersion(.broughtBackByANewMac) == "empty; v4: v2")
        #expect(earlierVersion(.broughtBackWhenTheNewestDoesNotOpen) == "cannotOpen; v4: v2")
    }

    @Test func takesNoneButTheOneThatWasThere() {
        #expect(earlierVersion(.anothersContents) == "untrustedSignature")
        #expect(earlierVersion(.anotherVersion) == "forked")
        #expect(earlierVersion(.linksOutOfOrder) == "forked")
        #expect(earlierVersion(.aLinkChanged) == "forked")
        #expect(earlierVersion(.notInTheChain) == "forked")
        #expect(earlierVersion(.anotherAccount) == "cannotOpen")
        #expect(earlierVersion(.anotherFormat) == "unknownFormat")
        #expect(earlierVersion(.underAKeyNobodyKept) == "cannotOpen")
    }

    @Test func saysWhenLinksAreMissing() {
        #expect(earlierVersion(.aLinkMissing) == "missingVersions")
        #expect(earlierVersion(.aLinkTooMany) == "missingVersions")
        #expect(earlierVersion(.laterThanHeld) == "missingVersions")
        #expect(earlierVersion(.numberedPastTheEnd) == "missingVersions")
    }
}
