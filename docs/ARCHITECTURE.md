# Iterday — 技术架构

Iterday 是单用户浏览器 SPA，业务层级为 Epic → Story → Task。源码、配置和测试位于同一仓库根目录，不使用独立后端。

## 技术栈

| 方面       | 实现                                                                      |
| ---------- | ------------------------------------------------------------------------- |
| 前端与构建 | React、TypeScript strict、Vite                                            |
| 路由与组件 | React Router、Tailwind CSS、shadcn/Radix 组件                             |
| 表单与拖拽 | React Hook Form、Zod、dnd-kit                                             |
| 日期       | date-fns、date-fns-tz，统计时区 `Asia/Tokyo`                              |
| 身份与数据 | Firebase Authentication Google Provider、Firestore modular Web SDK        |
| 静态部署   | 经典 Firebase Hosting，发布 `dist/` 并配置 SPA rewrite                    |
| 验证       | Vitest、React Testing Library、Firebase Emulators/Rules tests、Playwright |

依赖由 `package.json` 和单一 `package-lock.json` 锁定。UI 约定见 [UI_DESIGN.md](UI_DESIGN.md)。

## 目录与依赖

```text
src/
├── app/          # 路由与 provider 组合
├── components/   # AppShell、共享展示与表单组件
├── features/     # auth、dashboard、projects、board、reviews
├── data/         # Repository、事务、集中订阅与 Review upsert
├── domain/       # 类型、可见性、排序、日期和统计
└── lib/          # Firebase 初始化、配置与通用 hooks
tests/
├── unit/
├── integration/
├── rules/
└── e2e/
scripts/          # Emulator 包装器、生产配置生成与 Hosting 检查
docs/             # 可随源码维护的技术文档
```

主要调用方向为 `app / features → data → Firebase SDK`。日期和统计函数不请求数据库，Repository 不依赖 React 组件。Task Card 不单独建立 Firestore 订阅；共享数据由集中订阅提供。

```mermaid
flowchart TD
  H[Firebase Hosting 静态产物] --> B[浏览器 React SPA]
  B --> A[Firebase Auth / Google]
  B --> F[Firestore modular Web SDK]
  F --> R[Security Rules / Owner UID]
  R --> D[Cloud Firestore 用户数据]
  B --> V[任务与日志统计 / Daily 与 Weekly Review]
```

## 数据模型

业务数据只存于 `users/{uid}` 下的五个并列集合，不把子集合嵌成 Epic → Story → Task 树。完整字段和可选性见 `src/domain/types.ts`，Rules 对写入字段采用白名单。

| 集合            | 关联 / 固定标识                                  | 状态或用途                                                               |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| `epics`         | 文档 `id`                                        | `active` / `archived`；方向与归档容器                                    |
| `stories`       | `epicId`                                         | `backlog` / `active` / `paused` / `completed` / `archived`               |
| `tasks`         | `storyId`                                        | `todo` / `doing` / `done`；优先级 low / medium / high；独立 `archivedAt` |
| `activity_logs` | `entityId`、`storyId`、`epicId`、`titleSnapshot` | 创建、任务归档、Task/Story 状态变化的事件历史                            |
| `reviews`       | `daily_YYYY-MM-DD` / `weekly_YYYY-Www`           | 手写回顾及可选统计快照                                                   |

事件时间使用 `serverTimestamp()`；`dueDate` 为真实 `YYYY-MM-DD` 日历日期。统计按东京时区计算，周期左闭右开，周一开始，周 ID 使用 ISO week-year。

## 写入与一致性

- 依赖旧状态的变更使用 `runTransaction()`，读取并校验当前对象、祖先和必要排序邻居，对比完整 Timestamp 操作基线。陈旧操作报冲突，不覆盖新的数据。
- Task 状态、`completedAt`、必要排序和日志同一事务提交。进入 Done 设置完成时间，离开 Done 清空；纯排序不写状态日志。
- 日志引用在事务回调外固定；重试先检查相同操作是否已提交。事务回调没有 UI 副作用。离线和失败保留输入，不转为无校验批写或离线队列。
- 归档只改自身，活跃视图和父级选择器统一隐藏归档祖先下的对象。History 不按当前归档状态过滤。
- 恢复祖先不会恢复单独归档的子项。Story 恢复显式选择目标状态并记录状态日志；Task 恢复保留状态、完成时间和排序，不制造新完成事件。
- Task 排序范围为 Owner 的全局状态列，按 `sortOrder / id` 稳定排序。筛选仅为投影；插入使用相邻位置，精度不足时只在有界局部区间原子重排，并校验事务访问预算。
- Review 使用固定周期 ID 的 merge upsert，保留创建时间并检查陈旧编辑。手写内容和实时统计分开，`summarySnapshot` 不替代实时计算。

## 统计口径

- 当前 To Do / Doing / Done 计数及任务完成率只使用当前可见任务。
- `Active Stories` 按 Story 自身 active 状态计数，要求 Epic 引用有效，但不按 Epic 归档状态过滤。
- 完成次数按进入 Done 的日志事件计数；同一任务多次完成分别计入。重开和推进同样依据历史日志。
- Dashboard 与 Review 共用领域聚合函数。无数据时不生成虚构进度；任务完成率不代表学习掌握度或项目成果。

## 权限与环境

订阅只在 Auth 恢复且前端 Owner 检查通过后建立；退出或切换身份时取消订阅并清空内存数据。Rules 独立强制验证认证 UID、路径 UID 和配置的唯一 Owner UID 三者一致。

canonical `firestore.rules` 中 Owner 为空，默认拒绝。`npm run firebase:prepare` 从忽略的 `.env.local` 生成 Owner 专用规则和生产部署配置，不修改云端资源。真实配置、Owner 专用规则和构建产物不进入版本控制。

Rules 限制字段、类型、长度、时间及真实日历日期，并检查事务提交后的祖先状态。已归档对象只能先恢复。普通应用事务有事件重试去重；Owner 自行调用 SDK 时，Rules 不保证每次变更恰好有一条事件，History 不作为不可篡改审计。

Emulator 模式使用明确的 demo 项目并同时连接 Auth/Firestore；连接失败不会切换生产。模拟 Google 身份不能替代真实 OAuth 验收。

## 部署与验证

Hosting 仅发布 `dist/`，仓库文档、环境文件和本地数据不作为静态资源发布。应用不包含 SSR、Cloud Functions、AI、Milestone 或其他后端服务。

构建与检查命令见 [README](../README.md)，测试范围见 [TESTING.md](TESTING.md)，实际查询与索引见 [QUERIES.md](QUERIES.md)。Vite 打包和 TypeScript 检查分别执行。Emulator 不验证复合索引；真实 Google 登录、手机浏览器、授权域名、云端保存、跨设备同步及并发需要在实际项目单独验证。
