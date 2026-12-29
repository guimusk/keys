import SwiftUI
import UniformTypeIdentifiers

/// A backup file the person picked, as an item a sheet can be presented for.
struct BackupFile: Identifiable {
    let url: URL
    var id: URL { url }
}

/// Asks for a backup file to import.
@MainActor
func chooseBackupFile() -> BackupFile? {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    panel.allowedContentTypes = [UTType(filenameExtension: VaultBackup.fileExtension) ?? .data]
    panel.message = localized("Escolha o arquivo de backup")
    guard panel.runModal() == .OK, let url = panel.url else { return nil }
    return BackupFile(url: url)
}

/// Taking the vault to another Mac, in Settings: export a backup, import one.
struct BackupGroup: View {
    @EnvironmentObject private var vault: Vault
    @AppStorage(Preferences.lastBackupKey) private var lastBackup: Double = 0
    @State private var exporting = false
    @State private var importing: BackupFile?

    var body: some View {
        SettingsGroup(localized("Outro Mac"), note: status) {
            SettingsRow(
                localized("Exportar backup"),
                detail: localized("Leva o cofre a outro Mac ou guarda uma cópia fora deste. É protegido por uma senha que você escolhe e que não fica guardada.")
            ) {
                Button(localized("Exportar…")) { exporting = true }
            }
            SettingsRow(
                localized("Importar backup"),
                detail: localized("Os projetos do arquivo entram no cofre. Num que já existe, o que só um dos dois tem fica, e cada acesso e cada chave fica na versão mais nova. O resto, como o valor das variáveis, vem da cópia do projeto alterada por último. Nada é apagado.")
            ) {
                Button(localized("Importar…")) { importing = chooseBackupFile() }
            }
        }
        .disabled(vault.state != .unlocked)
        .sheet(isPresented: $exporting) { ExportBackupSheet() }
        .sheet(item: $importing) { file in ImportBackupSheet(file: file) }
    }

    private var status: String {
        if vault.state != .unlocked { return localized("Destranque o cofre para exportar ou importar.") }
        // `lastBackup` keeps the text current after an export; a date from an earlier build is
        // read by `Preferences.lastBackup`.
        guard let last = lastBackup > 0 ? Date(timeIntervalSinceReferenceDate: lastBackup) : Preferences.lastBackup() else {
            return localized("Nenhum backup exportado ainda.")
        }
        let date = last.formatted(date: .abbreviated, time: .omitted)
        return localized("Último backup: \(date)")
    }
}

/// Chooses a password and writes the backup where the person picks.
struct ExportBackupSheet: View {
    @EnvironmentObject private var vault: Vault
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var confirmation = ""
    @State private var working = false
    @State private var problem: String?
    @State private var saved: URL?
    /// The keys whose private halves didn't make it into the backup, by name.
    @State private var leftOut: String?
    @State private var hasEnclaveKeys = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(localized("Exportar backup"))
                .font(Theme.display(22))
            if let saved {
                Label(localized("Backup salvo em \(saved.lastPathComponent)."), systemImage: "checkmark.circle.fill")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.accent)
                if let leftOut {
                    Label(
                        localized("Este backup não tem as chaves privadas destes itens, que não puderam ser lidas no chaveiro deste Mac: \(leftOut)."),
                        systemImage: "exclamationmark.triangle"
                    )
                    .font(.system(size: 12.5))
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
                }
                if hasEnclaveKeys {
                    Text(localized("As chaves do Secure Enclave só funcionam neste Mac, então ficam fora de qualquer backup."))
                        .font(.system(size: 12.5))
                        .foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(localized("Guarde o arquivo e a senha em lugares diferentes. Para usar em outro Mac, abra o app lá e escolha “Tenho um backup de outro Mac”."))
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button(localized("Mostrar no Finder")) { NSWorkspace.shared.activateFileViewerSelecting([saved]) }
                        .buttonStyle(PillButtonStyle(prominent: false))
                    Spacer()
                    Button(localized("Pronto")) { dismiss() }
                        .buttonStyle(PillButtonStyle())
                        .keyboardShortcut(.defaultAction)
                }
            } else {
                Text(localized("Um arquivo com todo o cofre, protegido por uma senha que você escolhe agora. Serve para levar o cofre a outro Mac ou para guardar fora deste. A senha não fica guardada em lugar nenhum: sem ela, ninguém abre o backup, nem você."))
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                Card(hint: localized("Pelo menos \(VaultBackup.minimumPasswordLength) caracteres. Uma frase longa é mais forte e mais fácil de lembrar.")) {
                    VStack(spacing: 8) {
                        SecureField(localized("Senha do backup"), text: $password)
                            .textFieldStyle(.field)
                        SecureField(localized("Repita a senha"), text: $confirmation)
                            .textFieldStyle(.field)
                            .onSubmit(export)
                    }
                }
                if let problem {
                    Text(problem)
                        .font(.system(size: 12))
                        .foregroundStyle(.red)
                        .fixedSize(horizontal: false, vertical: true)
                }
                HStack {
                    if working {
                        ProgressView().controlSize(.small)
                        Text(localized("Protegendo o backup…"))
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    Button(localized("Cancelar")) { dismiss() }
                        .buttonStyle(PillButtonStyle(prominent: false))
                        .keyboardShortcut(.cancelAction)
                    Button(localized("Exportar…"), action: export)
                        .buttonStyle(PillButtonStyle())
                        .keyboardShortcut(.defaultAction)
                        .disabled(working || password.isEmpty)
                }
            }
        }
        .padding(22)
        .frame(width: 460)
        .keysSurface()
    }

    private func export() {
        problem = nil
        guard password.count >= VaultBackup.minimumPasswordLength else { return problem = BackupError.weakPassword.localizedDescription }
        guard password == confirmation else { return problem = BackupError.passwordsDiffer.localizedDescription }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = VaultBackup.suggestedFileName()
        panel.allowedContentTypes = [UTType(filenameExtension: VaultBackup.fileExtension) ?? .data]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        working = true
        hasEnclaveKeys = vault.projects.flatMap(\.keys).contains { $0.storage == .secureEnclave }
        Task {
            defer { working = false }
            do {
                let names = try await vault.exportBackup(password: password, to: url)
                leftOut = names.isEmpty ? nil : names.joined(separator: ", ")
                password = ""
                confirmation = ""
                saved = url
            } catch {
                problem = error.localizedDescription
            }
        }
    }
}

/// Asks for the password of `file` and brings it in: merged into an open vault, or as the vault
/// of a Mac that has none (or one it can't open).
struct ImportBackupSheet: View {
    let file: BackupFile
    @EnvironmentObject private var vault: Vault
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var working = false
    @State private var problem: String?
    @State private var result: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(localized("Importar backup"))
                .font(Theme.display(22))
            if let result {
                Label(result, systemImage: "checkmark.circle.fill")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.accent)
                HStack {
                    Spacer()
                    Button(localized("Pronto")) { dismiss() }
                        .buttonStyle(PillButtonStyle())
                        .keyboardShortcut(.defaultAction)
                }
            } else {
                Label(file.url.lastPathComponent, systemImage: "doc.badge.arrow.up")
                    .font(.system(size: 12.5, weight: .medium))
                Text(explanation)
                    .font(.system(size: 12.5))
                    .foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                SecureField(localized("Senha do backup"), text: $password)
                    .textFieldStyle(.field)
                    .onSubmit(bringIn)
                if let problem {
                    Text(problem)
                        .font(.system(size: 12))
                        .foregroundStyle(.red)
                        .fixedSize(horizontal: false, vertical: true)
                }
                HStack {
                    if working {
                        ProgressView().controlSize(.small)
                        Text(localized("Abrindo o backup…"))
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                    }
                    Spacer()
                    Button(localized("Cancelar")) { dismiss() }
                        .buttonStyle(PillButtonStyle(prominent: false))
                        .keyboardShortcut(.cancelAction)
                    Button(localized("Importar"), action: bringIn)
                        .buttonStyle(PillButtonStyle())
                        .keyboardShortcut(.defaultAction)
                        .disabled(working || password.isEmpty)
                }
            }
        }
        .padding(22)
        .frame(width: 460)
        .keysSurface()
    }

    private var explanation: String {
        switch vault.state {
        case .unlocked:
            localized("Os projetos do backup entram no cofre. Num projeto que já existe, o que só um dos dois tem fica, e cada acesso e cada chave fica na versão mais nova. O resto, como o valor das variáveis, vem da cópia do projeto alterada por último. Nada é apagado; o que você apagou só aqui volta, se estiver no backup.")
        case .locked:
            localized("Destranque o cofre para exportar ou importar.")
        case .unreadable:
            localized("O backup vira o cofre deste Mac. O cofre que não abre aqui não é apagado: ele é renomeado e fica na mesma pasta.")
        default:
            localized("O backup vira o cofre deste Mac, que passa a abrir com o Touch ID daqui.")
        }
    }

    private func bringIn() {
        guard !password.isEmpty, !working else { return }
        problem = nil
        let merging = vault.state == .unlocked
        working = true
        Task {
            defer { working = false }
            do {
                let counts = try await vault.importBackup(from: file.url, password: password)
                password = ""
                result = merging
                    ? localized("Projetos novos: \(counts.added) · atualizados: \(counts.updated)")
                    : localized("Projetos importados: \(counts.added)")
            } catch {
                problem = error.localizedDescription
            }
        }
    }
}
