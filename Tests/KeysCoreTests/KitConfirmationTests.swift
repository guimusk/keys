import Testing
@testable import KeysCore

@Suite("Keys Cloud: the recovery kit in place of the authenticator")
struct KitConfirmationTests {
    @Test func confirmsOneRemovalAtOneTimeAndNothingElse() {
        #expect(kitWordForARemoval() == "this one")
    }

    @Test func confirmsOneAuthenticatorForOneAccountAtOneTime() {
        #expect(kitWordForAnAuthenticator() == "this one")
    }

    @Test func aNewAuthenticatorIsSentWithTheOldOnesCodeOrTheKit() {
        #expect(sentToSetAnAuthenticator(withTheKit: false) == "email, loginSecret, newCode, seed, totpCode")
        #expect(sentToSetAnAuthenticator(withTheKit: true) == "email, kit, loginSecret, newCode, seed")
    }

    @Test func aSeedReadsAsAuthenticatorAppsExpect() {
        // RFC 4648, section 10, without the padding.
        #expect(base32(["", "f", "fo", "foo", "foob", "fooba", "foobar"]) == ["", "MY", "MZXQ", "MZXW6", "MZXW6YQ", "MZXW6YTB", "MZXW6YTBOI"])
        #expect(authenticatorURI(email: "ana+keys@example.com") == "otpauth://totp/Keys%3Aana%2Bkeys%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Keys&algorithm=SHA1&digits=6&period=30")
        #expect(newSeedLength() == 20)
    }
}
