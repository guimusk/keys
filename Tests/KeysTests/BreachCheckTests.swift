import Testing
@testable import Keys

/// Answers like the service, and keeps what it was asked.
final class FakeRangeFetcher: BreachCheck.Fetcher, @unchecked Sendable {
    var asked: [String] = []
    let bodies: [String: String]
    /// How many requests get an answer before the network goes.
    let answers: Int
    init(_ bodies: [String: String], answers: Int = .max) {
        self.bodies = bodies
        self.answers = answers
    }
    func range(_ prefix: String) async throws -> String {
        asked.append(prefix)
        guard asked.count <= answers else { throw Offline() }
        return bodies[prefix] ?? Self.padding
    }

    struct Offline: Error {}
    /// What the service answers when nothing under the prefix was seen.
    static let padding = "0018A45C4D1DEF81644B54AB7F969B88D65:0"
}

/// Cancels the check that asks, and answers all the same.
final class CancellingFetcher: BreachCheck.Fetcher, @unchecked Sendable {
    var asked = 0
    func range(_ prefix: String) async throws -> String {
        asked += 1
        withUnsafeCurrentTask { $0?.cancel() }
        return FakeRangeFetcher.padding
    }
}

@Suite("Breached passwords")
struct BreachCheckTests {
    @Test func onlyAFivePrefixOfTheHashIsSent() {
        // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
        let parts = BreachCheck.hashParts("password")
        #expect(parts.prefix == "5BAA6")
        #expect(parts.suffix == "1E4C9B93F3F0682250B6CF8331B7EE68FD8")
    }

    @Test func readsTheCountAndIgnoresPadding() {
        let body = "0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\nFFFFF:3"
        #expect(BreachCheck.count(of: "1E4C9B93F3F0682250B6CF8331B7EE68FD8", in: body) == 9_659_365)
        #expect(BreachCheck.count(of: "0018A45C4D1DEF81644B54AB7F969B88D65", in: body) == 0)
        #expect(BreachCheck.count(of: "ABCDEF", in: body) == 0)
    }

    @Test func asksOncePerPrefixAndNeverSendsThePassword() async throws {
        let fetcher = FakeRangeFetcher(["5BAA6": "1E4C9B93F3F0682250B6CF8331B7EE68FD8:42"])
        let counts = try await BreachCheck.counts(for: ["password", "Zx9#kLq2!mWv7p", ""], using: fetcher)
        #expect(counts["password"] == 42)
        #expect(counts["Zx9#kLq2!mWv7p"] == 0)
        #expect(fetcher.asked.count == 2)
        #expect(fetcher.asked.allSatisfy { $0.count == 5 && $0 != "passw" })
    }

    @Test func theServiceLearnsOnlyThePrefix() {
        let request = whatABreachRequestTells("5BAA6")
        #expect(request.address == "https://api.pwnedpasswords.com/range/5BAA6")
        #expect(request.headers == ["Add-Padding": "true", "User-Agent": "Keys-macOS", "Accept-Language": "*"])
        #expect(whatABreachRequestTells("password").address == "none")
    }

    @Test(arguments: ["<!doctype html><title>Blocked</title><p>Reason: 12</p>", "", "Blocked:1"])
    func anAnswerThatIsNoRangeCountsNothing(body: String) async throws {
        let fetcher = FakeRangeFetcher(["5BAA6": body])
        #expect(try await BreachCheck.counts(for: ["password"], using: fetcher).isEmpty)
    }

    @Test func whatArrivedBeforeTheNetworkWentIsKept() async throws {
        let passwords = ["password", "Zx9#kLq2!mWv7p"]
        let bodies = passwords.map(BreachCheck.hashParts).map { ($0.prefix, "\($0.suffix):7") }
        let fetcher = FakeRangeFetcher(Dictionary(uniqueKeysWithValues: bodies), answers: 1)
        let counts = try await BreachCheck.counts(for: Set(passwords), using: fetcher)
        // Either may be asked first.
        #expect(Array(counts.values) == [7])
        var project = Project(name: "Shop")
        project.credentials = passwords.map { Credential(title: $0, password: $0) }
        let now = dateAt(hour: 12)
        let checked = BreachCheck.applying(counts, at: now, to: [project])[0].credentials
        #expect(checked.filter { BreachCheck.isDue($0, now: now) }.count == 1)
    }

    @Test func withoutTheNetworkItAsksOnce() async throws {
        let fetcher = FakeRangeFetcher([:], answers: 0)
        #expect(try await BreachCheck.counts(for: ["password", "Zx9#kLq2!mWv7p"], using: fetcher).isEmpty)
        #expect(fetcher.asked.count == 1)
    }

    @Test func aCancelledCheckStopsAsking() async {
        let fetcher = CancellingFetcher()
        let check = Task { try await BreachCheck.counts(for: ["password", "Zx9#kLq2!mWv7p"], using: fetcher) }
        await #expect(throws: CancellationError.self) { try await check.value }
        #expect(fetcher.asked == 1)
    }

    @Test func resultsGoToAccessesWithThatPasswordStill() {
        var project = Project(name: "Shop")
        project.credentials = [Credential(title: "A", password: "password"), Credential(title: "B", password: "other")]
        let date = dateAt(hour: 9)
        let result = BreachCheck.applying(["password": 7], at: date, to: [project])
        #expect(result[0].credentials[0].breachCount == 7)
        #expect(result[0].credentials[0].breachCheckedAt == date)
        #expect(result[0].credentials[1].breachCount == nil)
    }

    @Test func aCheckIsDueWhenNeverDoneOrAWeekOld() {
        let now = dateAt(hour: 12)
        var credential = Credential(title: "A", password: "x")
        #expect(BreachCheck.isDue(credential, now: now))
        credential.breachCheckedAt = now.addingTimeInterval(-3600)
        #expect(!BreachCheck.isDue(credential, now: now))
        credential.breachCheckedAt = now.addingTimeInterval(-8 * 24 * 3600)
        #expect(BreachCheck.isDue(credential, now: now))
        #expect(!BreachCheck.isDue(Credential(title: "Empty"), now: now))
    }

    @Test func breachedComesFirstAndOnlyWhenChecksAreOn() {
        var project = Project(name: "Shop")
        var leaked = Credential(title: "Leaked", password: "Zx9#kLq2!mWv7p")
        leaked.breachCount = 3
        leaked.passwordChangedAt = dateAt(hour: 12)
        var weak = Credential(title: "Weak", password: "123456")
        weak.passwordChangedAt = dateAt(hour: 12)
        project.credentials = [weak, leaked]
        let on = PasswordReview.review([project], now: dateAt(hour: 12), breaches: true)
        #expect(on.map(\.credential.title) == ["Leaked", "Weak"])
        #expect(on.first?.concerns == [.breached(3)])
        #expect(PasswordReview.counts(on).breached == 1)
        let off = PasswordReview.review([project], now: dateAt(hour: 12), breaches: false)
        #expect(off.map(\.credential.title) == ["Weak"])
    }

    @Test func checksAreOnUntilTurnedOff() {
        #expect(breachChecksOn(stored: "none"))
        #expect(breachChecksOn(stored: "on"))
        #expect(!breachChecksOn(stored: "off"))
    }
}
