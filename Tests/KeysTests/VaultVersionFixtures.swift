import Foundation
@testable import Keys
import KeysCore

/// What earlier apps don't know, and would drop without a word.
enum LaterContent: String, CaseIterable {
    case projectPicture, accessPicture, folder, recoveryCode

    func add(to project: inout Project) {
        project.credentials = [Credential(title: "Painel")]
        switch self {
        case .projectPicture: project.image = IconImage(png: Data([1]))
        case .accessPicture: project.credentials[0].image = IconImage(png: Data([1]))
        case .folder: project.addFolder(named: "Prod")
        case .recoveryCode: project.credentials[0].recoveryCodes = [RecoveryCode(code: "aaaa1-bbbb2")]
        }
    }
}

/// The names of what `value` keeps, those empty now included.
func fields(of value: Any) -> [String] { Mirror(reflecting: value).children.compactMap(\.label) }

func fieldsOfAKey() throws -> [String] {
    fields(of: KeyItem(try ImportedKey.generateSSH(.ed25519, comment: ""), name: "Deploy"))
}

func fieldsOfAPicture() -> [String] { fields(of: IconImage(png: Data())) }
