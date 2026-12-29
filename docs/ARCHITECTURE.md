# Iterday — 技术架构

Iterday 是支持个人与多个团队工作区的浏览器 SPA，业务层级为 Epic → Story → Task。源码、配置和测试位于同一仓库根目录，不使用独立后端。

## 技术栈

| 方面       | 实现                                                                      |
| ---------- | ------------------------------------------------------------------------- |
| 前端与构建 | React、TypeScript strict、Vite                                            |
| 路由与组件 | React Router、Tailwind CSS、shadcn/Radix 组件                             |
| 表单与拖拽 | React Hook Form、Zod、dnd-kit                                             |
| 日期       | Temporal.PlainDate（日历）、date-fns、date-fns-tz，统计时区 `Asia/Tokyo`                              |
| 身份与数据 | Firebase Authentication Google Provider、Firestore modular Web SDK        |
| 静态部署   | 经典 Firebase Hosting，发布 `dist/` 并配置 SPA rewrite                    |
| 验证       | Vitest、React Testing Library、Firebase Emulators/Rules tests、Playwright |

依赖由 `package.json` 和单一 `package-lock.json` 锁定。UI 约定见 [UI_DESIGN.md](UI_DESIGN.md)。

## 目录与依赖

```text
src/
├── app/          # 路由与 provider 组合
├── components/   # AppShell、共享展示与表单组件
├── features/     # auth、workspaces、dashboard、projects、board、planning、reviews
├── data/         # Repository、事务、分页查询、迁移与 Review upsert
├── domain/       # 类型、可见性、排序、日期和统计
├── i18n/         # 界面语言、类型化消息、浏览器偏好和语言选择器
└── lib/          # Firebase 初始化、配置与通用 hooks
tests/
├── unit/
├── integration/
├── rules/
└── e2e/
scripts/          # Emulator 包装器、生产配置生成与 Hosting 检查
docs/             # 可随源码维护的技术文档
```

主要调用方向为 `app / features → data → Firebase SDK`。日期和统计函数不请求数据库，Repository 不依赖 React 组件。Task Card 不单独建立 Firestore 订阅；当前空间订阅账号、成员权限和活跃父级目录，各页面按需查询 Task。查询、游标、计数与指标采集封装在 data 层。

```mermaid
flowchart TD
  H[Firebase Hosting 静态产物] --> B[浏览器 React SPA]
  B --> A[Firebase Auth / Google]
  B --> F[Firestore modular Web SDK]
  F --> R[Security Rules / Account + workspace role]
  R --> D[Cloud Firestore 用户数据]
  B --> V[任务状态时间统计 / Daily 与 Weekly Review]
```

## 界面语言

路由创建前解析有效的 `lang=ja` 或 `lang=en`，仅消费该参数，保留路径、其他查询参数和锚点。没有有效参数时依次使用本站 `localStorage` 的 `iterday.language` 和浏览器首选语言。仅日语环境默认显示日语。偏好不包含用户或工作区标识。

登录后的语言入口位于 `/settings`，旧地址 `/my-space` 重定向到该页。语言选择与用户名保存互相独立。语言提供者位于路由及身份提供者外层，更新文档语言和展示文本。切换语言不重建路由、Repository 或表单，不改变查询条件、权限、状态枚举、存储值和统计周期。英语原文用作消息键，日语模板使用具名占位符。仅在使用日语时加载日语资源，首次加载时可直接选择英语继续，若下载失败则保留英语界面并提示重试。只对应用消息和受控枚举做查找，用户内容以参数或文本节点呈现。日期按照东京时区展示，日历日期不经过本地时区换算。

## 数据模型

Personal 保留 `users/{uid}` 下的原有四个并列集合和只读旧日志。同一空间内以 ID 关联 Epic、Story 和 Task。既有数据不用迁移到团队路径，也不用补工作区字段。核心类型见 `src/domain/types.ts`，空间、排期和基准分别见同目录下的 `workspaces.ts`、`scheduling.ts`、`baselines.ts`。

| 集合            | 关联 / 固定标识                                  | 状态或用途                                                               |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| `epics`         | 文档 `id`                                        | `active` / `archived`；方向与归档容器                                    |
| `stories`       | `epicId`                                         | `backlog` / `active` / `paused` / `completed` / `archived`               |
| `tasks`         | `storyId`                                        | `todo` / `doing` / `done`；优先级 low / medium / high；独立 `archivedAt` |
| `activity_logs` | `entityId`、`storyId`、`epicId`、`titleSnapshot` | 旧数据兼容来源，只读；不再生成创建、状态、归档或删除事件                 |
| `reviews`       | `daily_YYYY-MM-DD` / `weekly_YYYY-Www`           | 手写回顾及可选统计快照                                                   |

### 账号和工作区

| 路径 | 数据和访问契约 |
| --- | --- |
| `accountAccess/{uid}` | 仅站点 Owner 可列出和管理，申请人只能读取自己的准入记录并接受尚有效的本人邀请。状态为 invited / active / suspended / revoked。新邀请更换 ID，撤销保留记录，防止重放。 |
| `users/{uid}/settings/profile` | Settings 的私有单文档，仅已准入的本人可按路径读取、创建和更新。字段为 `username`、`createdAt`、`updatedAt` 和 `lastOperationId`。时间由服务端写入，创建时间不变。修改用户名需在事务中核对版本和操作 ID。 |
| `teamNames/{uid}` | 只含最终显示的 `username`。只有本人和当前有共同团队的成员能按 UID 读取。只能由本人写入，规则核对同一事务中的私有设置或认证邮箱前缀。禁止列表与删除。 |
| `teamNameAccess/{uid}` | 仅供规则校验的团队 ID 数组 `teams` 和本次变更的 `teamId`。客户端不可读取。加入或离队时事务用数组变换同步修改一个团队，规则核对写入后的直接成员关系并保留其他团队。该索引只限制用户名的可见性。 |
| `teams/{teamId}` | 名称、唯一 ownerUid、归档状态、时钟和最近操作 ID。创建时原子建立 Owner 成员关系。每次成员变动触碰团队版本。 |
| `teams/{teamId}/teamMembers/{uid}` | 生效中的成员关系，基础角色 member / admin。Owner 由父文档决定，存储的基础角色为 member。转让要求受让人已开通且在队，原 Owner 变成 Member。 |
| `teams/{teamId}/{epics,stories,tasks}` | 各队独立的业务集合，沿用 Personal 的层级模型。Task 必有 `assigneeUid`，值为 null 或有效队员的 UID。原值可保留到重新分配，离队不会删除共享任务。 |
| `users/{uid}/teamJournals/{teamId}` | 作者自己的目录，仅存团队名、团队 ID 和最近保存时间。子集合 `reviews/{periodId}` 保存私密正文与汇总快照，离队后作者仍可只读查看。 |
| `{workspace}/taskDependencies/{predecessorId}~{successorId}` | 一条 FS 关系，存同一 Epic 的两个 Task ID、创建者和服务端时间。 |
| `{workspace}/baselines/{id}` 和 `items/{taskId}` | 基准头与同次创建的只读明细。workspace 为个人或团队根路径。 |

Settings 使用同一个登录 UID。没有文档或 `username` 为 null 时，客户端显示 Google 邮箱中 `@` 前的完整部分，缺少可用邮箱时回退到 UID。打开个人设置不会创建文档。自定义名称去除首尾空白，限 1 至 80 个 Unicode 码位，须为有可见内容的单行文本。恢复默认值时写入 null 并保留操作凭据。接受邀请、创建团队和保存用户名时，同一事务写入可供队友使用的显示名称。改名不会重写团队成员或任务。邮箱和私有设置中的时间、操作凭据不会共享。用户名不参与授权、成员匹配或任务指派。

旧成员记录中的 `nickname` 只作旧版本标记，不再显示、写入或修改。首次打开旧团队时，客户端可在复核双方成员资格后补齐共享名称的可见范围。未同步过的老账号在本人打开团队或保存用户名后发布当前名称，此前队友看到账号 ID。

一个浏览器配置文件同时使用一个 Firebase 身份。没有团队前缀的项目页指向 Personal。团队路由以 `/t/:teamId` 开头。账号准入、团队和当前成员使用已提交的服务器快照。每次挂载构建独立的 Repository，固定本人 UID 和团队 ID。换号、换队、退出和失权会卸载原作用域并取消订阅。事务重试检查作用域仍然有效，异步查询只向发起它的页面发布。主动离页前保护草稿，强制撤权时优先隐藏内容。

团队成员都可编辑普通工作、指派、修改排期，归档或恢复 Story 和 Task。Owner / Admin 可添加已开通账号、移除普通成员、改名、管理 Epic 归档及保存新基准。只有团队 Owner 可以设置 Admin、转让、归档或恢复团队、永久删除共享工作。普通成员和 Admin 可退出，Owner 需先转让。归档团队只读，保留退出和 Owner 恢复入口。团队没有邀请、待接受或自动加入流程。

### 原有任务与回顾

状态进入时间使用 `serverTimestamp()`；`dueDate` 为真实 `YYYY-MM-DD` 日历日期。统计按东京时区计算，周期左闭右开，周一开始，周 ID 使用 ISO week-year。

Epic 可选字段 `tagColor` 仅接受 `neutral / blue / teal / sage / lavender / rose / sand`，由同一 Epic 下的任务卡共享。缺少该字段的旧数据按 `neutral` 展示，无需迁移；新建默认写入 `neutral`。颜色通过现有 Epic 编辑事务保存并检查基线，归档和恢复保留颜色，不增加集合或活动事件。

Task 新增 `statusChangedAt`，键限定为 `todo / doing / done`，值为 Timestamp 或 null。新建时 `todo = createdAt`，其余为 null；每次状态变化仅覆盖目标状态的时间。`completedAt` 继续表示当前 Done 的完成时间，离开 Done 清空，但 `statusChangedAt.done` 保留。

Task / Story 可选 `lastOperationId` 是单个有界重试标识，不是操作历史。普通编辑和状态写入不追加日志。

Task 增加可选 `statusTimesVersion: 1` 和 `legacyStatusSources`（最多 todo / doing / done 三个日志 ID）。新建 Task 带版本标记、完整三个时间键及显式 `archivedAt: null`。旧任务迁移先比较总数与已标记数量，待处理时按文档 ID 每页 50 条扫描；每个缺失状态槽查询最新一条同任务、同状态的旧日志。已有槽（包括 null）优先；无对应日志时 To Do 用 createdAt，Done 用既有 completedAt，其余为 null，不用 updatedAt 推测。

迁移事务重读任务与候选日志，补齐时间、归档 null 和版本，同时保留标题、状态、排序、创建/编辑/完成时间及归档值。Rules 的独立迁移分支只允许一次补齐，校验同任务/状态/时间的来源，不要求归档祖先恢复；普通更新不能改迁移元数据。Rules 不能证明候选日志是集合中最新一条或证明不存在日志，最新值由有序查询保证。来源 ID 是有界校验依据，不是新增历史。

团队从首条 Task 起写入完整状态时间，不运行旧日志迁移。Personal 启动迁移完成前不展示依赖完整时间的页面，失败显示错误并可重试；已完成的 Task 会跳过，退出账号取消后续操作。完成后启动仅检查两个聚合计数，不再扫描 Task 或日志。不修改或删除旧日志，不新增集合。

永久删除同时删除所选对象和范围内子项，Task 的状态时间随文档删除；已保存 Review 与只读旧日志保留，但被删除 Task 不进入实时统计。

## 查询与加载

- 首次访问和切换工作区时，只提前下载目标页面的代码。项目查询等待账号与团队权限确认后才启动。日历在浏览器缺少原生 `Temporal.PlainDate` 时动态导入 `temporal-polyfill`。
- 按空间复用已从服务器确认的活跃 Epic 与未归档 Story。直接进入 Accounts、Members 或 Team history 可延后项目目录和旧状态检查。成员指派列表仅补查当前页引用的缺失父级。
- 看板按状态、负责人和排序键定位。大空间优先在状态列中直接查 25 条和 1 条预读数据。展示前核对活跃父级，遇到隐藏行改用可见 Story ID 分组查询，按需补到用户已请求的页数。逾期列表同样核对父级。筛选、汇总和全局重排彼此独立。
- Projects 复用父级目录，仅展开的分支监听 Task。普通编辑保留其他查询和已加载页，边界键或文档路径变化才丢弃该来源的后续页。甘特图要求完整范围，加载期间禁止将部分数据当作完整计划提交。
- 同一事务尝试对同一路径只读取一次。父级目录用于预先并发请求可能的路径，事务始终根据服务端 Story 核对真实 Epic。事务重试从空记录重新开始，换队或换号不复用旧路径提示。
- 维护查询时同步更新 [查询与索引清单](QUERIES.md)、`firestore.indexes.json` 和索引测试。描述、回顾正文、操作回执、计划日期和基准条目的内容字段不参与检索，关闭其自动单字段索引。绝不移除状态、父级、负责人、迁移检查和统计依赖的索引。

## 写入与一致性

- 依赖旧状态的变更使用 `runTransaction()`，读取并校验当前对象、祖先和必要排序邻居，对比完整 Timestamp 操作基线。陈旧操作报冲突，不覆盖新的数据。
- Task 状态、对应 `statusChangedAt`、`completedAt` 和必要排序同一事务提交。进入 Done 设置完成时间，离开 Done 清空；纯排序不改变任何状态时间。
- 操作 ID 在事务回调外固定；重试检查实体最近操作标识与预期值，后续操作已覆盖该标识时拒绝旧基线。事务回调没有 UI 副作用。离线和失败保留输入，不转为无校验批写或离线队列。
- 归档只改自身，活跃视图和父级选择器统一隐藏归档祖先下的对象。状态时间和周期统计不按当前归档状态过滤。
- 归档 Epic 前，其下所有未归档 Story 必须为 Completed，所有未归档 Task（包括归档 Story 中的 Task）必须为 Done。客户端先从服务器查询该 Epic 的全部 Story / Task（含归档项，单次最多 500 个），再在归档事务中逐一重读并校验；新增或移入子项会更新 Epic 的 updatedAt 使基线失效，并发恢复或重开的子项会在重读时被发现。Rules 无法枚举子项，此约束由客户端保证；规则上线前已归档的 Epic 可能仍含未完成任务，祖先归档检查继续适用。
- 恢复祖先不会恢复单独归档的子项。Story 恢复显式选择目标状态；Task 恢复保留状态、完成时间、三个状态时间和排序。
- Task 排序范围为当前空间的全局状态列，按 `sortOrder / id` 稳定排序。筛选和分页仅为投影；写入前从服务端查询全局相邻位置及末尾，不能用已加载页排序；插入使用相邻位置，精度不足时只在有界局部区间原子重排，并校验事务访问预算。
- Review 使用固定周期 ID 的 merge upsert，保留创建时间并检查陈旧编辑。手写内容和实时统计分开，`summarySnapshot` 不替代实时计算。新快照标记 `basis: latest-status` 并整体替换统计 map；旧事件快照保留原语义显示，更新 Review 时不会遗留旧指标键。

### 排期与基准

- `plannedStartDate`、`plannedFinishDate` 使用无时区日历日。`calendar.ts` 优先使用 `Temporal.PlainDate`，浏览器未提供时按需加载 `temporal-polyfill`。日期以 `YYYY-MM-DD` 保存。只有真实时间戳和统计周期边界按 `Asia/Tokyo` 转换。手动计划保持输入值。自动计划按周一至周五排期，暂不扣除假日。工期 `durationWorkdays` 含首尾工作日，最短一天。`startNoEarlierThan` 是可清除的下限。仅有 `dueDate` 的旧任务保持未排期。改期不会改截止日、负责人、顺序、状态时钟或回顾。
- 新建任务的 `firstStartedAt` 初始为 null，仅首次完成前第一次进入 Doing 时写入。直接 Done、旧任务缺字段或完成后返工均不推断首次开工。当前 Done 的 `completedAt` 才是实际完成时间，重开后实际完成偏差为空。
- 完整读取所选 Epic 下的 Story、Task 和依赖，再按活跃祖先和筛选条件投影。拓扑排序含暂停关系，拒绝重复、自环、缺少端点、循环或跨 Epic 关系。执行计算时暂停归档关系。手动、已开始、Done 或重开的任务不自动移动。其余后续任务从所有前置中最晚的实际或计划完成日之后的首个工作日起算，同时服从最早开始约束。缺少日期时显示受阻，保留原输入。
- 预览只发生在本地。提交前从服务器核对依赖集合，事务重读 Epic、相关祖先、任务、连线和版本。单次最多写入 400 个变化项，另写 Epic 回执，最多校验 800 个关联对象。服务端还会独立限制规则读取、文档大小和事务总量，达到客户端上限前也可能拒绝整次操作。撤销核对原回执、日期和连线后原子恢复。跨 Epic 移动预览受影响的关系，保留内部关系、同次解除跨界关系。任何失败均不拆成无校验批次。
- 完成、重开、归档或恢复提交后，发起端根据服务端时间另行检查相连计划。单项变更先检查关联，无连接时结束。短链只读相连的依赖和端点。超过首轮范围时枚举当前 Epic 的边，双向遍历并只取相关分支的任务和父级，写入前核对每个排期输入和输出的相邻关系。改动日期的范围较小且关系较多时核对关系总数和所有相关边，新增或删除依赖时核对全图。联动失败时状态已保存，提示到 Gantt 用 **Reschedule** 重试。打开 Gantt 会复核并提示差异，读取本身不写入计划。
- 保存基准时重新核对完整范围，在一个事务内写入版本头和每条入选任务的标题、Story、计划日期与工期。包含 Done 和未排期项，排除归档项及归档祖先下的任务。上限为 400 项，超过关联对象的校验预算也会拒绝。每次保存另建版本，不会修改或删除已存版本。删除项目仍保留基准标题与计划，历史版本比较不读取实际进度。
- 版本以 Task ID 匹配，范围区分新增、移出、归档和删除。只有两侧均有完整日期才比较目标完成日。开始和完成偏差均为相对所选基准的自然日差，正数代表推迟。Overview 和 Weekly Review 以有基准完成日的原始集合为分母，实际完成含仍在原 Epic 的归档任务，新增任务不冲抵原计划。实际时间转为东京日期，重开、移出和删除会改变实时统计。
- Rules 验证身份、角色、祖先、端点、可写字段和时间。完整枚举、无环、工期计算、全部下游更新与版本明细完整性由应用保证。客户端拒绝把残缺的基准当作完整版本。该机制不提供不可篡改的执行审计。

### 永久删除

- Archive 与 Delete 独立可用，活动和归档对象均可直接删除。所选对象与界面所指的祖先并行从服务器读取，界面里的父级只作读取提示：所选对象先核对版本，Epic 与服务端 Story 的 epicId 不符时重新读取。随后查询子项和前置关系。所有删除范围和祖先基线均来自服务端。检查超过 10 秒时，弹窗显示仍在读取的内容并允许重试，确认按钮在检查完成前保持禁用。
- 确认弹窗显示根对象名称、各类删除数量以及不可恢复和已保存 Review 保留说明，要求输入 `DELETE`。打开、加载、取消和仅输入文字均不会执行删除。
- 用户确认后，单个 `runTransaction()` 读取并校验删除范围内每个对象、祖先基线，然后原子删除全部实体。重复提交时只有确认范围全部已不存在才视为完成，部分不存在仍报冲突；不写删除事件或 tombstone。创建或迁移 Story / Task 时，同一事务更新相关 Epic / Story 祖先的现有 updatedAt，Rules 要求祖先时间等于本次提交时间，不增加删除标记或集合。这样在范围查询前后并发新增或移入子项也会使旧确认失效。归档、恢复、对象变化或子项被另一请求删除同样会使旧确认失败，不扩大范围或部分提交。
- 单次最多 200 个实体、12 个 Story。删除预览还会列出相关依赖并在事务中同步清理，实体与关系合计最多 400 项，以约束事务大小及 Rules 的祖先访问预算。范围超限时保留全部对象并提示先删除部分子项；不使用未经检查的批写、离线队列或分批级联。
- Rules 验证个人空间本人或团队 Owner，并拒绝旧日志的新增、修改和删除。Rules 无法查询并枚举所有子项；普通应用保证级联完整性，Owner 直接使用 SDK 可绕过客户端的范围和基线检查。

甘特图中打开的基准预览固定在当时完整的 Epic 范围。并发变化会导致提交冲突，显式刷新预览时保留名称和原因。在已确认的版本头下，界面按当前会话和空间最多复用三份不可变版本的明细。保存成功后可直接使用本次事务提交的明细，切换工作区或账号后重新核验权限并读取。实时 Task、授权判断及写入校验不使用此缓存。

## 统计口径

- 当前 To Do / Doing / Done 计数及任务完成率只使用当前可见任务。
- `Active Stories` 只统计自身 active 且所属 Epic 存在并为 active 的 Story；归档 Epic 视为已完成工作，不再计入。
- 周期统计按四个时间字段查询所选周期内仍存在的 Task（含归档），计入创建时间及三个最新状态时间落在周期内的 Task 数。每个 Task 每种状态最多计一次；不再统计重复完成次数或重开次数。再次进入状态会替换以前的时间，删除 Task 会移除其实时统计，移动 Task 会改变按 Epic / Story 的当前归属分组。
- Dashboard 先计算当前数和本周完成数，再加载趋势和项目明细。使用服务端 count 聚合，按进入页面、写入、窗口聚焦或手动请求刷新，显示刷新时间。Review 对当前周期去重后的明细使用领域聚合函数；每个请求的统计不依赖分页条数。无数据时不生成虚构进度；任务完成率不代表学习掌握度或项目成果。

## 权限与环境

常规账号只接受 Google 登录。默认 `owner` 模式只允许配置的原账号。启用 `personal` 或 `teams` 后，原账号直接准入，其他账号要求 active。所有私有路径强制认证 UID 与路径 UID 一致。只有 `teams` 允许团队访问，且需本队有效成员关系和对应角色。站点 Owner 无权浏览其他人的个人数据、私密回顾或未加入的团队。此边界针对受 Rules 约束的客户端，高权限云端身份须另行控制。

canonical `firestore.rules` 中 Owner 为空，默认拒绝。`npm run firebase:prepare` 从忽略的 `.env.local` 生成匹配站点 UID 和功能模式的规则及生产部署配置；CI 使用 `--ci` 只读取注入的环境变量。两种准备模式均不修改云端资源。真实配置、Owner 专用规则和构建产物不进入版本控制。

Rules 限制字段、类型、长度、时间及真实日历日期，并检查事务提交后的祖先状态。已归档对象编辑前需先恢复，也可直接永久删除。Rules 要求新 Task 的初始时间正确；状态切换必须使用本次服务端时间且不能更改其他状态时间，同状态操作不能刷新状态时间。旧版 Done 时间只能从原 `completedAt` 保留。客户端处理最近操作的重试和过时基线；这些快照不构成审计历史。

本地与线上按运行模式和浏览器主机名隔离：`development` / `emulator` 使用明确的 `demo-iterday` 项目，并同时连接 Auth / Firestore Emulators；生产构建在 localhost、IPv4 / IPv6 loopback 和 `.localhost` 主机上预览时也强制使用同一本地环境，忽略全部生产配置。开发 / Emulator 构建在非本地主机上默认拒绝初始化，未知模式也默认拒绝；仅生产构建在非本地主机上读取线上配置。

可选的测试入口使用 Firebase Email/Password。测试 UID 与 Owner 必须不同，默认留空。前端在登录、恢复会话和刷新令牌时检查本次登录的提供方。Rules 单独核对测试 UID、固定内部邮箱、密码提供方和完整的站点配置。匹配时允许使用自己的 Personal 和个人设置。只有在 `teams` 模式下，此 UID 才能创建团队，或由团队 Owner 或 Admin 按 ID 添加。团队读写、指派和管理仍校验成员身份与角色，团队回顾仅作者可读。测试身份无需 `accountAccess` 记录，不能查询或管理站点账号。清空测试 UID 后，即使原有成员记录还在，密码会话也会失去访问权。终端用户注册和删除由 Authentication 禁用，客户端不提供注册。

本地 Firebase App 命名为 `iterday-local`，生产保留默认 App 名称，以隔离本地登录恢复并保留既有线上会话。侧栏标识取自实际运行配置，不能仅根据构建模式判断。初始化本地 Auth 后立即连接 Auth Emulator，再初始化和连接 Firestore；任一初始化或连接检查失败都不创建生产连接。已有 `.env.local` 不会改写，本地与线上不会相互同步；各账号的 Personal 独立检查旧状态时间。模拟 Google 身份不能替代真实 OAuth 验收。

## 部署与验证

Hosting 仅发布 `dist/`，仓库文档、环境文件和本地数据不作为静态资源发布。应用不包含 SSR、Cloud Functions、AI、Milestone 或其他后端服务。

GitHub Actions 对 `main` 推送执行检查后自动发布；Pull Request 只验证。生产 job 从同一提交独立构建，先发布 Rules / 索引再发布 Hosting，并核对线上 HTML 与构建产物及 SPA 路由。发布串行执行，重跑旧提交时检查远端 `main`，防止覆盖新版。发布身份使用限定仓库、Owner ID、分支与工作流的 Workload Identity Federation；不向验证 job 提供生产配置或云端身份。

构建与检查命令见 [README](../README.md)，测试范围见 [TESTING.md](TESTING.md)，实际查询与索引见 [QUERIES.md](QUERIES.md)。Vite 打包和 TypeScript 检查分别执行。Emulator 不验证复合索引；真实 Google 登录、手机浏览器、授权域名、云端保存、跨设备同步及并发需要在实际项目单独验证。

分页与迁移版本必须配套发布 Rules、索引与前端，先更新规则并等索引就绪；旧页面提交日志或缺少新状态时间的写入会失败，需刷新页面。本地 Emulator 也需加载新规则。发布准备不执行线上迁移；进入 Personal 时只处理本人的待迁移状态时间，旧日志不清理。
