import Testing
@testable import Keys

@Suite("Importing a key: the suggested name")
struct KeyImportTests {
    @Test func aNameIsSuggestedFromTheCommentOrTheFile() {
        let commented = ImportKeySheet.naming("", suggested: "", comment: "ana@macbook", fileName: "id_ed25519")
        #expect(commented.name == "ana@macbook")
        #expect(commented.suggested == "ana@macbook")
        #expect(ImportKeySheet.naming("", suggested: "", comment: "", fileName: "server.pem").name == "server.pem")
    }

    @Test func anotherFileReplacesTheSuggestedName() {
        let second = ImportKeySheet.naming("ana@macbook", suggested: "ana@macbook", comment: "deploy", fileName: "id_deploy")
        #expect(second.name == "deploy")
        #expect(second.suggested == "deploy")
    }

    @Test func aTypedNameIsKept() {
        let second = ImportKeySheet.naming("GitHub", suggested: "ana@macbook", comment: "deploy", fileName: "id_deploy")
        #expect(second.name == "GitHub")
        #expect(second.suggested == "ana@macbook")
    }

    @Test func pastedTextDoesNotTakeTheOldFilesName() {
        #expect(ImportKeySheet.naming("server.pem", suggested: "server.pem", comment: "", fileName: nil).name == "")
    }
}
