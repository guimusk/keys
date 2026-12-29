import Testing
@testable import Keys

@Suite("Text input")
@MainActor
struct TextInputTests {
    /// Otherwise A="a b" typed in the .env editor is saved with curly quotes.
    @Test func editorsKeepQuotesAndDashesAsTyped() {
        #expect(editorSubstitutions(afterLaunch: false) == ["quotes", "dashes", "full stops"])
        #expect(editorSubstitutions(afterLaunch: true).isEmpty)
    }
}
