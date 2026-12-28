import Testing
@testable import KeysCore

@Suite("Keys Cloud: the same bytes as the server", .serialized)
struct VectorTests {
    /// Only when a format changes: the API's tests must then read what this writes.
    @Test(.enabled(if: writingVectors)) func writeThemAnew() throws {
        try writeVectors()
    }

    @Test func theCoreOpensWhatItSharesWithTheAPI() {
        #expect(vectorMismatches() == [])
    }
}
