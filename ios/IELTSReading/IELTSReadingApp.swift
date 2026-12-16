import SwiftUI

@main
struct IELTSReadingApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var store = DocStore()
    @State private var audio = AudioPlayerService()
    @State private var router = AppRouter()

    var body: some Scene {
        WindowGroup {
            RootTabView()
                .environment(store)
                .environment(audio)
                .environment(router)
                .preferredColorScheme(.light)
                .onOpenURL { url in
                    handleIncomingFileURL(url)
                }
                .task {
                    await store.resumeCloudGenerateIfRunning()
                }
                .onChange(of: scenePhase) { _, newPhase in
                    if newPhase == .background {
                        store.flushSave()
                    }
                    if newPhase == .active || newPhase == .background {
                        Task {
                            await store.syncIfEnabled()
                            if newPhase == .active {
                                await store.resumeCloudGenerateIfRunning()
                            }
                        }
                    }
                }
        }
    }

    private func handleIncomingFileURL(_ url: URL) {
        let accessing = url.startAccessingSecurityScopedResource()
        defer {
            if accessing { url.stopAccessingSecurityScopedResource() }
        }
        guard let data = try? Data(contentsOf: url) else { return }
        router.pendingImportData = data
        router.pendingImportFilename = url.lastPathComponent
        router.showSettingsSheet = true
    }
}
