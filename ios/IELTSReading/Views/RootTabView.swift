import SwiftUI

struct RootTabView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    var body: some View {
        @Bindable var bindRouter = router
        ZStack(alignment: .top) {
            TabView(selection: $bindRouter.selectedTab) {
                LibraryView()
                    .tabItem {
                        Label("题库", systemImage: "books.vertical")
                    }
                    .tag(AppTab.library)

                WordsView()
                    .tabItem {
                        Label("单词", systemImage: "character.book.closed")
                    }
                    .tag(AppTab.words)

                ParaphrasesView()
                    .tabItem {
                        Label("替换", systemImage: "arrow.left.arrow.right")
                    }
                    .tag(AppTab.paraphrases)

                AnalyticsView()
                    .tabItem {
                        Label("分析", systemImage: "chart.xyaxis.line")
                    }
                    .tag(AppTab.analytics)
            }
            .tint(Theme.primary)

            if let toast = store.toastMessage {
                Text(toast)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(Theme.ink.opacity(0.92))
                    .clipShape(Capsule())
                    .shadow(color: .black.opacity(0.15), radius: 8, y: 4)
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .allowsHitTesting(false)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(10)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: store.toastMessage)
        .sheet(isPresented: $bindRouter.showGeneratorSheet) {
            GenerateSheet(initialFocusKind: router.presetFocusKind)
        }
        .sheet(isPresented: $bindRouter.showSettingsSheet) {
            SettingsSheet()
        }
    }
}

struct TopUtilityToolbar: ToolbarContent {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    var body: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            Button {
                router.openGenerator()
            } label: {
                if store.isGenerating {
                    HStack(spacing: 4) {
                        ProgressView()
                            .controlSize(.mini)
                        Text("出题 \(store.generateElapsedSec)s")
                            .font(.caption.monospacedDigit().weight(.semibold))
                    }
                    .foregroundStyle(Theme.primary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Theme.primarySoft)
                    .clipShape(Capsule())
                } else {
                    Image(systemName: "sparkles")
                        .foregroundStyle(Theme.primary)
                }
            }
            .accessibilityLabel("AI 出题")

            Button {
                router.showSettingsSheet = true
            } label: {
                Image(systemName: "gearshape")
                    .foregroundStyle(Theme.inkSecondary)
            }
            .accessibilityLabel("设置与导入")
        }
    }
}
