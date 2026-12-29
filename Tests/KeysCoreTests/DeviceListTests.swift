import Testing
@testable import KeysCore

@Suite("Keys Cloud: the trusted devices")
struct DeviceListTests {
    @Test func theFirstListIsSignedByADeviceItLists() {
        #expect(deviceList(.firstList) == "1 devices, v1")
        #expect(deviceList(.firstListSignerNotListed) == "untrustedSignature")
    }

    @Test func onlyATrustedDeviceAddsAnother() {
        #expect(deviceList(.addedByTrusted) == "2 devices, v2")
        // Holding the vault key isn't enough: the signer must be in the list before.
        #expect(deviceList(.signedByStranger) == "untrustedSignature")
    }

    @Test func theListCannotGoBackForkOrSkip() {
        #expect(deviceList(.rolledBack) == "rolledBack")
        #expect(deviceList(.forked) == "forked")
        #expect(deviceList(.skipped) == "missingVersions")
    }

    @Test func removingADeviceRotatesTheKey() {
        #expect(deviceList(.removedWithoutRotation) == "rotationRequired")
        #expect(deviceList(.removedWithRotation) == "1 devices, v3")
        // The removed device, left with the old key, can't read what comes after.
        #expect(deviceList(.removedDeviceReadsNext) == "cannotOpen")
        // New keys under the same id count as a removal.
        #expect(deviceList(.keysSwappedWithoutRotation) == "rotationRequired")
    }

    @Test func theEpochMovesOneStepUpAtATime() {
        #expect(deviceList(.epochJumps) == "unknownFormat")
        #expect(deviceList(.epochGoesDown) == "rolledBack")
        // A rotation keeps every earlier key, so the newest list holds them all.
        #expect(deviceList(.rotationDropsRetiredKeys) == "unknownFormat")
    }

    @Test func aChangedOrForeignListIsRefused() {
        #expect(deviceList(.tampered) == "untrustedSignature")
        #expect(deviceList(.otherAccount) == "cannotOpen")
    }

    @Test func everyDeviceIsDistinctAndWellFormed() {
        #expect(deviceList(.duplicateDevice) == "unknownFormat")
        #expect(deviceList(.sharedSigningKey) == "unknownFormat")
        #expect(deviceList(.invalidKey) == "unknownFormat")
        #expect(deviceList(.longName) == "unknownFormat")
        #expect(deviceList(.heavyName) == "unknownFormat")
    }

    @Test func aDeviceWithTheNewestKeyWalksTheWholeChain() {
        #expect(deviceList(.walkAcrossRotation) == "1 devices, v3")
    }

    @Test func aRemovedDeviceCannotStopAnotherAtAListOfItsOwn() {
        // Its own chain, under the key it kept: never under the key the reader holds.
        #expect(deviceList(.forgedChainByRemovedDevice) == "rolledBack")
        // Put in front of the real list, it doesn't chain to it.
        #expect(deviceList(.forgedChainBeforeTheRealOne) == "forked")
        // A device that already holds the new key isn't held back at an older list.
        #expect(deviceList(.staleDeviceHeldBack) == "rolledBack")
    }

    @Test func aPairedDeviceStartsFromTheListItsPairingNames() {
        #expect(deviceList(.anchored) == "2 devices, v2")
        #expect(deviceList(.anchoredElsewhere) == "forked")
    }

    @Test func aNewDeviceReadsTheVaultFromTheVersionItsListNames() {
        #expect(readFromTheListsVersion(fork: false) == "v1, v2")
        #expect(readFromTheListsVersion(fork: true) == "forked")
    }

    @Test func theVaultVersionAListNamesOnlyMovesOn() {
        #expect(deviceList(.vaultMovesOn) == "1 devices, v3")
        #expect(deviceList(.firstListAfterAVersion) == "unknownFormat")
        #expect(deviceList(.vaultGoesBack) == "rolledBack")
        #expect(deviceList(.vaultForked) == "forked")
        #expect(deviceList(.vaultUnderALaterKey) == "unknownFormat")
    }
}

@Suite("Keys Cloud: the recovery kit")
struct RecoveryKitTests {
    @Test func getsANewMacTrustedWhenTheOnlyOneIsLost() {
        #expect(recoveryKit(.addsAnApp) == "2 devices, v2, added by the kit, writes v2")
        // From there the new Mac removes the lost one, and the kit is replaced with the key.
        #expect(recoveryKit(.thenTheLostMacGoes) == "1 devices, v3")
    }

    @Test func addsOneAppAndDoesNothingElse() {
        #expect(recoveryKit(.addsABrowser) == "untrustedSignature")
        #expect(recoveryKit(.addsTwo) == "untrustedSignature")
        #expect(recoveryKit(.addsNone) == "untrustedSignature")
        #expect(recoveryKit(.putsItFirst) == "untrustedSignature")
        #expect(recoveryKit(.renames) == "untrustedSignature")
        #expect(recoveryKit(.respells) == "untrustedSignature")
        #expect(recoveryKit(.removes) == "untrustedSignature")
        #expect(recoveryKit(.rotates) == "untrustedSignature")
        #expect(recoveryKit(.writesTheVault) == "untrustedSignature")
        #expect(recoveryKit(.sendsKeys) == "untrustedSignature")
    }

    @Test func onlyTheKitInUseCounts() {
        #expect(recoveryKit(.otherKey) == "untrustedSignature")
        #expect(recoveryKit(.oldKit) == "untrustedSignature")
        #expect(recoveryKit(.oldKitSigns) == "untrustedSignature")
    }

    @Test func isReplacedWithTheVaultKeyAndOnlyThen() {
        #expect(recoveryKit(.keptByARotation) == "unknownFormat")
        #expect(recoveryKit(.replacedWithoutOne) == "rotationRequired")
    }

    @Test func isNoDevice() {
        #expect(recoveryKit(.sharesADevicesID) == "unknownFormat")
        #expect(recoveryKit(.sharesADevicesKey) == "unknownFormat")
        #expect(recoveryKit(.badKey) == "unknownFormat")
    }
}

@Suite("Keys Cloud: what each device may do")
struct DeviceRoleTests {
    @Test func aBrowserWritesTheVaultAndNothingElse() {
        #expect(role(.browserWrites) == "v1")
        #expect(role(.browserAdds) == "untrustedSignature")
        #expect(role(.browserStartsAnAccount) == "untrustedSignature")
        #expect(role(.browserSendsKeys) == "untrustedSignature")
        #expect(role(.browserPairs) == "unknownFormat")
        #expect(role(.browserInvites) == "untrustedSignature")
        #expect(role(.browserSignsTheInvite) == "untrustedSignature")
        // It becomes an app only as another device would: removed, and added with a new key.
        #expect(role(.browserBecomesAnApp) == "rotationRequired")
        #expect(role(.unknownRole) == "unreadable")
    }

    @Test func aListSaysTrulyWhoAddedEachDevice() {
        #expect(role(.addedByAnother) == "unknownFormat")
        #expect(role(.anotherAdder) == "unknownFormat")
        #expect(role(.anotherDate) == "unknownFormat")
        #expect(role(.renamed) == "2 devices, v2")
    }
}

@Suite("Keys Cloud: pairing a device")
struct PairingTests {
    @Test func bothSidesShowTheSameCodeForTheCommittedRequest() {
        let honest = pairingCodes(revealOther: false)
        #expect(honest.new != nil)
        #expect(honest.new == honest.trusted)
        // A request other than the one committed to gives no code at all.
        #expect(pairingCodes(revealOther: true).trusted == nil)
        #expect(pairingCodeIsSixDigits())
    }

    @Test func aRelayCannotGrindTheCodesIntoMatching() {
        // Each round, the relay tries thousands of challenges; without the phone's nonce, it
        // still only guesses (one in a million).
        #expect(relayGrindingWins(rounds: 20, tries: 5000) == 0)
    }

    @Test func thePhoneTakesKeysOnlyFromTheDeviceItConfirmed() {
        #expect(pairing(.right) == "keys match, 2 devices, v2")
        #expect(pairing(.otherSender) == "untrustedSignature")
        #expect(pairing(.otherEphemeral) == "untrustedSignature")
        #expect(pairing(.otherAccount) == "untrustedSignature")
        #expect(pairing(.tampered) == "untrustedSignature")
        // The Mac sends keys only for a list that holds the new device.
        #expect(pairing(.listWithoutTheNewDevice) == "unknownFormat")
    }

    @Test func eachSideTakesEachStepOnce() {
        // A relay that learned the nonce can't come back with a challenge ground to match.
        #expect(pairing(.challengedAgain) == "pairingEnded")
        #expect(pairing(.revealedTwice) == "pairingEnded")
        #expect(pairing(.wrongRevealEndsIt) == "pairingEnded")
        #expect(pairing(.finishedTwice) == "pairingEnded")
    }

    @Test func aRotatedKeyReachesOnlyTheDevicesThatStay() {
        #expect(rotation(.stays) == "epoch 2, 2 devices, v2")
        #expect(rotation(.removedReadsIt) == "cannotOpen")
        #expect(rotation(.replayed) == "rolledBack")
        #expect(rotation(.listSwapped) == "forked")
        // A rotation by a device added since this one last looked is taken too.
        #expect(rotation(.byANewerDevice) == "epoch 2, 3 devices, v3")
        // The rotation must keep the very key it replaced, and this device's own keys.
        #expect(rotation(.wrongRetiredKey) == "unknownFormat")
        #expect(rotation(.recipientKeysChanged) == "untrustedSignature")
    }
}
