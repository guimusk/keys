import Testing
@testable import Keys

@Suite("Password review")
struct PasswordReviewTests {
    @Test func easyPasswordsAreWeak() {
        for password in ["123456", "senha", "Senha@2024", "admin123!", "aaaaaaaaaaaa", "qwertyuiop12", "abcdefghijkl", "Flamengo1981", "shortPw1!", "onlylower"] {
            #expect(PasswordReview.isWeak(password), "\(password)")
        }
    }

    @Test func strongPasswordsAreNot() {
        for password in ["k7#Qm2!vRx9pLw", "correct-horse-battery-staple-91", "Tq8&zN3@wB5^mC", "twentylowercaseletter"] {
            #expect(!PasswordReview.isWeak(password), "\(password)")
        }
        // Whatever the generator makes.
        for _ in 0..<50 {
            #expect(!PasswordReview.isWeak(PasswordGenerator().generate()))
        }
        #expect(!PasswordReview.isWeak(""))
    }

    @Test func findsReusedWeakAndOldPasswords() {
        let now = dateAt(hour: 12)
        var shop = Project(name: "Shop")
        var old = Credential(title: "Old", password: "Zx9#kLq2!mWv7p")
        old.passwordChangedAt = now.addingTimeInterval(-3 * 365 * 24 * 3600)
        var fresh = Credential(title: "Fresh", password: "Rt5$hJ8@nQ2&cX")
        fresh.passwordChangedAt = now
        var reused = Credential(title: "Reused", password: "Rt5$hJ8@nQ2&cX")
        reused.passwordChangedAt = now
        var weak = Credential(title: "Weak", password: "123456")
        weak.passwordChangedAt = now
        shop.credentials = [old, fresh, reused, weak, Credential(title: "No password")]
        let findings = PasswordReview.review([shop], now: now)
        #expect(findings.map(\.credential.title) == ["Fresh", "Reused", "Weak", "Old"])
        #expect(findings.first { $0.credential.title == "Old" }?.concerns == [.old])
        #expect(PasswordReview.counts(findings) == PasswordReview.Counts(weak: 1, reused: 2, old: 1))
    }

    @Test func archivedProjectsAndEmptyPasswordsAreLeftOut() {
        var archived = Project(name: "Gone")
        archived.archivedAt = dateAt(hour: 12)
        archived.credentials = [Credential(title: "A", password: "123456")]
        #expect(PasswordReview.review([archived]).isEmpty)
    }

    @Test func thePasswordSeenTheMostComesFirst() {
        let now = dateAt(hour: 12)
        let seen: [(title: String, password: String, count: Int?)] = [
            ("Once", "Zx9#kLq2!mWv7p", 1), ("Weak", "123456", nil), ("Millions", "Rt5$hJ8@nQ2&cX", 9_000_000), ("Forty", "k7#Qm2!vRx9pLw", 40),
        ]
        var shop = Project(name: "Shop")
        shop.credentials = seen.map { access in
            var credential = Credential(title: access.title, password: access.password)
            credential.passwordChangedAt = now
            credential.breachCount = access.count
            return credential
        }
        let findings = PasswordReview.review([shop], now: now, breaches: true)
        #expect(findings.map(\.credential.title) == ["Millions", "Forty", "Once", "Weak"])
    }

    @Test func aBreachSaysHowManyTimesItWasSeen() {
        let once = PasswordReview.Concern.breached(1).label
        #expect(once == localized("Apareceu 1 vez em vazamentos"))
        let many = PasswordReview.Concern.breached(5).label
        #expect(many == localized("Apareceu \("5") vezes em vazamentos"))
        #expect(once != many)
    }

    @Test func aPasswordNeverCheckedIsNotAllInOrder() {
        var shop = Project(name: "Shop")
        shop.credentials = [Credential(title: "A", password: "Zx9#kLq2!mWv7p"), Credential(title: "No password")]
        #expect(PasswordReview.awaitsBreachCheck([shop], breaches: true))
        #expect(!PasswordReview.awaitsBreachCheck([shop], breaches: false))
        var archived = shop
        archived.archivedAt = dateAt(hour: 12)
        #expect(!PasswordReview.awaitsBreachCheck([archived], breaches: true))
        shop.credentials[0].breachCheckedAt = dateAt(hour: 12)
        #expect(!PasswordReview.awaitsBreachCheck([shop], breaches: true))
    }

    @Test func aVaultFromBeforeUsesTheEditDate() {
        var credential = Credential(title: "A", password: "x")
        credential.updatedAt = dateAt(hour: 1)
        #expect(credential.passwordChangedAt == nil)
        #expect(credential.passwordDate == credential.updatedAt)
    }
}
