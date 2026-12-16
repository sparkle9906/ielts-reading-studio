import Charts
import SwiftUI

struct AnalyticsView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    @State private var wrongKindFilter: QuestionKind? = nil
    @State private var wrongTagFilter: String = "all" // all | untagged | tag.rawValue

    private var summary: AnalyticsSummary {
        BandAnalytics.computeAnalytics(passages: store.allPassages, progress: store.doc.progress)
    }

    private var filteredWrongItems: [WrongQuestionItem] {
        summary.wrongItems.filter { item in
            if let k = wrongKindFilter, item.kind != k { return false }
            if wrongTagFilter == "untagged" {
                return item.errorTag == nil
            } else if wrongTagFilter != "all" {
                return item.errorTag?.rawValue == wrongTagFilter
            }
            return true
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    kpiSection
                    timelineChartSection
                    kindBreakdownSection
                    errorTagSection
                    wrongBookSection
                }
                .padding(16)
            }
            .background(Theme.canvas)
            .navigationTitle("成绩分析")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                TopUtilityToolbar()
            }
        }
    }

    private var kpiSection: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            kpiCard(title: "已完成篇数", value: "\(summary.completedPassages) / \(summary.totalPassages)", color: Theme.ink)
            kpiCard(title: "估算 Band", value: Instructions.formatBand(summary.estimatedBand), color: Theme.primary)
            kpiCard(title: "总体正确率", value: "\(summary.overallAccuracy)%", color: Theme.success)
            kpiCard(title: "最新错题数", value: "\(summary.totalWrongCount)", color: Theme.danger)
        }
    }

    private func kpiCard(title: String, value: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption)
                .foregroundStyle(Theme.inkMuted)
            Text(value)
                .font(.title3.bold().monospacedDigit())
                .foregroundStyle(color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardStyle(padding: 12)
    }

    private var timelineChartSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("成绩走势")
                .font(.headline)
                .foregroundStyle(Theme.ink)

            if summary.timeline.isEmpty {
                Text("完成一篇阅读后将生成走势曲线")
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkMuted)
                    .padding(.vertical, 20)
            } else {
                Chart(Array(summary.timeline.enumerated()), id: \.element.id) { idx, point in
                    LineMark(
                        x: .value("次序", idx + 1),
                        y: .value("正确率", point.accuracy)
                    )
                    .foregroundStyle(Theme.primary)
                    .interpolationMethod(.catmullRom)

                    PointMark(
                        x: .value("次序", idx + 1),
                        y: .value("正确率", point.accuracy)
                    )
                    .foregroundStyle(Theme.primary)
                }
                .chartYScale(domain: 0...100)
                .chartYAxis {
                    AxisMarks(values: [0, 25, 50, 75, 100]) { val in
                        AxisGridLine()
                        AxisValueLabel {
                            if let intVal = val.as(Int.self) {
                                Text("\(intVal)%").font(.caption2)
                            }
                        }
                    }
                }
                .frame(height: 180)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardStyle(padding: 14)
    }

    private var kindBreakdownSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("题型正确率")
                    .font(.headline)
                Spacer()
                if let weakest = summary.kindStats.first, weakest.accuracy < 80 {
                    Button {
                        router.openGenerator(weakKind: weakest.kind)
                    } label: {
                        Label("AI 专项补弱", systemImage: "sparkles")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.primary)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Theme.primarySoft)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

            ForEach(summary.kindStats) { stat in
                let barColor = stat.accuracy >= 80 ? Theme.success : (stat.accuracy >= 60 ? Theme.warning : Theme.danger)
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(Instructions.kindLabel(stat.kind).zh)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Theme.ink)
                        Spacer()
                        Text("\(stat.correct)/\(stat.total) · \(stat.accuracy)%")
                            .font(.caption.monospacedDigit().bold())
                            .foregroundStyle(barColor)
                    }
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 4)
                                .fill(Theme.surfaceMuted)
                            RoundedRectangle(cornerRadius: 4)
                                .fill(barColor)
                                .frame(width: geo.size.width * CGFloat(stat.accuracy) / 100.0)
                        }
                    }
                    .frame(height: 8)
                }
            }
        }
        .cardStyle(padding: 14)
    }

    private var errorTagSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("错因分布")
                    .font(.headline)
                Spacer()
                if summary.untaggedWrongCount > 0 {
                    Text("未归类 \(summary.untaggedWrongCount) 题")
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
            }

            if summary.errorTagStats.isEmpty {
                Text("在精讲页或下方错题本点击标签，即可自动统计高频错因")
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkMuted)
            } else {
                ForEach(summary.errorTagStats) { stat in
                    let meta = Instructions.errorTagMeta(stat.tag)
                    HStack {
                        PillBadge(text: meta.label, foreground: Theme.danger, background: Theme.dangerSoft)
                        Spacer()
                        Text("\(stat.count) 题")
                            .font(.subheadline.monospacedDigit().bold())
                            .foregroundStyle(Theme.ink)
                    }
                }
                if let top = summary.errorTagStats.first {
                    let meta = Instructions.errorTagMeta(top.tag)
                    Text("首要提分点（\(meta.label)）：\(meta.tip)")
                        .font(.caption)
                        .foregroundStyle(Theme.inkSecondary)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.warningSoft)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
            }
        }
        .cardStyle(padding: 14)
    }

    private var wrongBookSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("错题本 (\(filteredWrongItems.count))")
                .font(.headline)

            HStack(spacing: 8) {
                Menu {
                    Button("全部题型") { wrongKindFilter = nil }
                    ForEach(QuestionKind.allCases, id: \.self) { k in
                        Button(Instructions.kindLabel(k).zh) { wrongKindFilter = k }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(wrongKindFilter.map { Instructions.kindLabel($0).zh } ?? "全部题型")
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.caption2)
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.primary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Theme.primarySoft)
                    .clipShape(Capsule())
                }

                Menu {
                    Button("全部错因") { wrongTagFilter = "all" }
                    Button("未归类") { wrongTagFilter = "untagged" }
                    ForEach(ErrorTag.allCases, id: \.self) { tag in
                        Button(Instructions.errorTagMeta(tag).label) { wrongTagFilter = tag.rawValue }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(wrongTagFilter == "all" ? "全部错因" : (wrongTagFilter == "untagged" ? "未归类" : (ErrorTag(rawValue: wrongTagFilter).map { Instructions.errorTagMeta($0).label } ?? "")))
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.caption2)
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.inkSecondary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Theme.surfaceMuted)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(Theme.border, lineWidth: 1))
                }
                Spacer()
            }

            if filteredWrongItems.isEmpty {
                Text("当前筛选条件下无错题")
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkMuted)
                    .padding(.vertical, 12)
            } else {
                ForEach(filteredWrongItems) { item in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("\(item.passageTitleEn) · Q\(item.questionNumber)")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.inkMuted)
                                .lineLimit(1)
                            Spacer()
                            Button("去精讲") {
                                router.openReview(passageId: item.passageId, tab: .explanation, focusQuestion: item.questionNumber)
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.primary)
                        }

                        Text(item.stemEn)
                            .font(.system(size: 15, design: .serif))
                            .foregroundStyle(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)

                        HStack(spacing: 12) {
                            Text("你的：\(item.userAnswer.isEmpty ? "空" : item.userAnswer)")
                                .font(.caption)
                                .foregroundStyle(Theme.danger)
                            Text("正解：\(item.correctAnswer)")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.success)
                        }

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(ErrorTag.allCases, id: \.self) { tag in
                                    let selected = item.errorTag == tag
                                    Button {
                                        store.setErrorTag(
                                            passageId: item.passageId,
                                            attemptId: item.attemptId,
                                            questionNumber: item.questionNumber,
                                            tag: selected ? nil : tag
                                        )
                                    } label: {
                                        Text(Instructions.errorTagMeta(tag).label)
                                            .font(.caption2.weight(.medium))
                                            .foregroundStyle(selected ? .white : Theme.inkSecondary)
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 4)
                                            .background(selected ? Theme.danger : Theme.surfaceMuted)
                                            .clipShape(Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                    .padding(12)
                    .background(Theme.surfaceMuted)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                }
            }
        }
        .cardStyle(padding: 14)
    }
}
