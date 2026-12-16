# IELTS Reading Studio

多端雅思学术阅读训练、精讲复盘、同义替换沉淀、SRS 生词记忆与云端同步工坊。

## 目录结构

- `web/` — React 19 + TypeScript + Vite 前端应用
  - `src/core/` — 纯 TypeScript 领域核心（解析、评分、Band 估算、SRS、引文匹配、合并、AI 共享协议）— 同时被 `server/` 直接复用
  - `src/features/` — 题库 (`library`)、模拟考试 (`exam`)、逐题精讲 (`review`)、同义替换 (`paraphrases`)、SRS 词汇 (`vocab`)、数据分析 (`analytics`)、AI 出题 (`generator`)、设置 (`settings`)
  - `src/store/` — 基于 `reducer.ts` + `StoreContext.tsx` 的离线优先状态管理与自动云端合并同步
- `server/` — 零运行时框架依赖的 Node.js HTTP 同步与 AI 后台出题服务
  - `src/app.ts` — `createAppServer` 路由工厂（`/api/health`, `/api/sync`, `/api/ai/*`）
  - `src/store.ts` — `CloudStore` 原子 JSON 持久化、14 天每日快照备份、乐观锁冲突保护
  - `src/jobs.ts` — `GenerateJobManager` 异步 AI 出题任务队列与去重/取消控制
  - `src/scheduler.ts` — `PushScheduler` 每日定时自动出题调度
- `ios/` — SwiftUI 原生 iOS 客户端（与 Web 共享同一份云同步数据模型与算法语义）
- `achives/` & `data/` — 雅思阅读题库 Markdown 归档与导出数据

## 常用开发命令（根目录一键执行）

```bash
# 运行全部单元测试（Web + Server）
npm test

# 一键全量检查（oxlint + tests + tsc + vite build）
npm run check

# 启动前端开发服务器
npm run dev:web

# 启动云端同步与 AI 代理服务端（需先配置 SYNC_TOKEN）
SYNC_TOKEN=your-secret npm run dev:server
```
