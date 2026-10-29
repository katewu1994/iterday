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
  B --> V[任务状态时间统计 / Daily 与 Weekly Review]
```

## 数据模型

当前业务数据只写入 `users/{uid}` 下的四个并列集合，另保留只读的旧日志集合，不把子集合嵌成 Epic → Story → Task 树。完整字段和可选性见 `src/domain/types.ts`，Rules 对写入字段采用白名单。

| 集合            | 关联 / 固定标识                                  | 状态或用途                                                               |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| `epics`         | 文档 `id`                                        | `active` / `archived`；方向与归档容器                                    |
| `stories`       | `epicId`                                         | `backlog` / `active` / `paused` / `completed` / `archived`               |
| `tasks`         | `storyId`                                        | `todo` / `doing` / `done`；优先级 low / medium / high；独立 `archivedAt` |
| `activity_logs` | `entityId`、`storyId`、`epicId`、`titleSnapshot` | 旧数据兼容来源，只读；不再生成创建、状态、归档或删除事件                            |
| `reviews`       | `daily_YYYY-MM-DD` / `weekly_YYYY-Www`           | 手写回顾及可选统计快照                                                   |

状态进入时间使用 `serverTimestamp()`；`dueDate` 为真实 `YYYY-MM-DD` 日历日期。统计按东京时区计算，周期左闭右开，周一开始，周 ID 使用 ISO week-year。

Epic 可选字段 `tagColor` 仅接受 `neutral / blue / teal / sage / lavender / rose / sand`，由同一 Epic 下的任务卡共享。缺少该字段的旧数据按 `neutral` 展示，无需迁移；新建默认写入 `neutral`。颜色通过现有 Epic 编辑事务保存并检查基线，归档和恢复保留颜色，不增加集合或活动事件。

Task 新增 `statusChangedAt`，键限定为 `todo / doing / done`，值为 Timestamp 或 null。新建时 `todo = createdAt`，其余为 null；每次状态变化仅覆盖目标状态的时间。`completedAt` 继续表示当前 Done 的完成时间，离开 Done 清空，但 `statusChangedAt.done` 保留。

Task / Story 可选 `lastOperationId` 是单个有界重试标识，不是操作历史。普通编辑和状态写入不追加日志。旧 Task 缺少状态字段时，工作区从服务器一次性读取只读旧日志，按 Task / 状态取最新值，与创建时间、既有 `completedAt` 和新字段合并用于显示及统计；已保存的新字段优先。不用 `updatedAt` 推测状态时间，不自动改写或删除旧日志。新任务有完整的三个键，无需读取旧日志。旧任务每次切换状态逐步写入新字段；离开旧版 Done 时保留可验证的 `completedAt` 到 Done 时间。

永久删除同时删除所选对象和范围内子项，Task 的状态时间随文档删除；已保存 Review 与只读旧日志保留，但被删除 Task 不进入实时统计。

## 写入与一致性

- 依赖旧状态的变更使用 `runTransaction()`，读取并校验当前对象、祖先和必要排序邻居，对比完整 Timestamp 操作基线。陈旧操作报冲突，不覆盖新的数据。
- Task 状态、对应 `statusChangedAt`、`completedAt` 和必要排序同一事务提交。进入 Done 设置完成时间，离开 Done 清空；纯排序不改变任何状态时间。
- 操作 ID 在事务回调外固定；重试检查实体最近操作标识与预期值，后续操作已覆盖该标识时拒绝旧基线。事务回调没有 UI 副作用。离线和失败保留输入，不转为无校验批写或离线队列。
- 归档只改自身，活跃视图和父级选择器统一隐藏归档祖先下的对象。状态时间和周期统计不按当前归档状态过滤。
- 恢复祖先不会恢复单独归档的子项。Story 恢复显式选择目标状态；Task 恢复保留状态、完成时间、三个状态时间和排序。
- Task 排序范围为 Owner 的全局状态列，按 `sortOrder / id` 稳定排序。筛选仅为投影；插入使用相邻位置，精度不足时只在有界局部区间原子重排，并校验事务访问预算。
- Review 使用固定周期 ID 的 merge upsert，保留创建时间并检查陈旧编辑。手写内容和实时统计分开，`summarySnapshot` 不替代实时计算。新快照标记 `basis: latest-status` 并整体替换统计 map；旧事件快照保留原语义显示，更新 Review 时不会遗留旧指标键。

### 永久删除

- Archive 与 Delete 独立可用，活动和归档对象均可直接删除。客户端先从服务器读取所选对象与祖先的完整基线，再查询其全部 Story / Task；不使用可能过时的工作区订阅或缓存决定删除范围。
- 确认弹窗显示根对象名称、各类删除数量以及不可恢复和已保存 Review 保留说明，要求输入 `DELETE`。打开、加载、取消和仅输入文字均不会执行删除。
- 用户确认后，单个 `runTransaction()` 读取并校验删除范围内每个对象、祖先基线，然后原子删除全部实体。重复提交时只有确认范围全部已不存在才视为完成，部分不存在仍报冲突；不写删除事件或 tombstone。创建或迁移 Story / Task 时，同一事务更新相关 Epic / Story 祖先的现有 updatedAt，Rules 要求祖先时间等于本次提交时间，不增加删除标记或集合。这样在范围查询前后并发新增或移入子项也会使旧确认失效。归档、恢复、对象变化或子项被另一请求删除同样会使旧确认失败，不扩大范围或部分提交。
- 单次最多 200 个实体、12 个 Story，以约束事务大小及 Rules 的祖先访问预算。范围超限时保留全部对象并提示先删除部分子项；不使用未经检查的批写、离线队列或分批级联。
- Rules 验证唯一 Owner，并拒绝旧日志的新增、修改和删除。Rules 无法查询并枚举所有子项；普通应用保证级联完整性，Owner 直接使用 SDK 可绕过客户端的范围和基线检查。

## 统计口径

- 当前 To Do / Doing / Done 计数及任务完成率只使用当前可见任务。
- `Active Stories` 按 Story 自身 active 状态计数，要求 Epic 引用有效，但不按 Epic 归档状态过滤。
- 周期统计读取所有仍存在的 Task（含归档），计入创建时间及三个最新状态时间落在周期内的 Task 数。每个 Task 每种状态最多计一次；不再统计重复完成次数或重开次数。再次进入状态会替换以前的时间，删除 Task 会移除其实时统计，移动 Task 会改变按 Epic / Story 的当前归属分组。
- Dashboard 与 Review 共用领域聚合函数。无数据时不生成虚构进度；任务完成率不代表学习掌握度或项目成果。

## 权限与环境

订阅只在 Auth 恢复且前端 Owner 检查通过后建立；退出或切换身份时取消订阅并清空内存数据。Rules 独立强制验证认证 UID、路径 UID 和配置的唯一 Owner UID 三者一致。

canonical `firestore.rules` 中 Owner 为空，默认拒绝。`npm run firebase:prepare` 从忽略的 `.env.local` 生成 Owner 专用规则和生产部署配置；CI 使用 `--ci` 只读取注入的环境变量。两种准备模式均不修改云端资源。真实配置、Owner 专用规则和构建产物不进入版本控制。

Rules 限制字段、类型、长度、时间及真实日历日期，并检查事务提交后的祖先状态。已归档对象编辑前需先恢复，也可直接永久删除。Rules 要求新 Task 的初始时间正确；状态切换必须使用本次服务端时间且不能更改其他状态时间，同状态操作不能刷新状态时间。旧版 Done 时间只能从原 `completedAt` 保留。客户端处理最近操作的重试和过时基线；这些快照不构成审计历史。

本地与线上按运行模式和浏览器主机名隔离：`development` / `emulator` 使用明确的 `demo-iterday` 项目，并同时连接 Auth / Firestore Emulators；生产构建在 localhost、IPv4 / IPv6 loopback 和 `.localhost` 主机上预览时也强制使用同一本地环境，忽略全部生产配置。开发 / Emulator 构建在非本地主机上默认拒绝初始化，未知模式也默认拒绝；仅生产构建在非本地主机上读取线上配置。

本地 Firebase App 命名为 `iterday-local`，生产保留默认 App 名称，以隔离本地登录恢复并保留既有线上会话。侧栏标识取自实际运行配置，不能仅根据构建模式判断。初始化本地 Auth 后立即连接 Auth Emulator，再初始化和连接 Firestore；任一初始化或连接检查失败都不创建生产连接。已有 `.env.local`、线上数据和本地 Emulator 导出数据均不自动迁移或同步。模拟 Google 身份不能替代真实 OAuth 验收。

## 部署与验证

Hosting 仅发布 `dist/`，仓库文档、环境文件和本地数据不作为静态资源发布。应用不包含 SSR、Cloud Functions、AI、Milestone 或其他后端服务。

GitHub Actions 对 `main` 推送执行检查后自动发布；Pull Request 只验证。生产 job 从同一提交独立构建，先发布 Rules / 索引再发布 Hosting，并核对线上 HTML 与构建产物及 SPA 路由。发布串行执行，重跑旧提交时检查远端 `main`，防止覆盖新版。发布身份使用限定仓库、Owner ID、分支与工作流的 Workload Identity Federation；不向验证 job 提供生产配置或云端身份。

构建与检查命令见 [README](../README.md)，测试范围见 [TESTING.md](TESTING.md)，实际查询与索引见 [QUERIES.md](QUERIES.md)。Vite 打包和 TypeScript 检查分别执行。Emulator 不验证复合索引；真实 Google 登录、手机浏览器、授权域名、云端保存、跨设备同步及并发需要在实际项目单独验证。

状态时间版本必须同时发布 Rules 与前端，先更新规则；旧页面提交日志或缺少新状态时间的写入会失败，需刷新页面。本地 Emulator 也需加载新规则。此兼容层不会自动迁移或清理线上数据。
