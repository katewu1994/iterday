# Iterday

一个面向个人和小团队的轻量项目工作台，以 **Epic → Story → Task** 管理分工、排期、执行和回顾。采用 React、TypeScript、Vite、Firebase Authentication、Cloud Firestore 和经典 Firebase Hosting，无独立后端。

## 功能

- Google 登录与切换账号。站点 Owner 统一开通账号，每个已开通账号都有私有的 Personal，可创建和加入多个团队。
- 在 **Settings** 修改显示语言和个人用户名。用户名默认取 Google 登录邮箱中 `@` 前的部分。修改后点击 **Save username**，也可以选择 **Use default** 后保存来恢复默认值。个人空间、所有团队、任务卡和负责人选择器都使用同一个用户名。改名保留登录账号、账号 ID 和所有指派。只有本人和当前有共同团队的成员能读取此显示名称。
- 团队 Owner / Admin 直接添加已开通成员。任务支持指派、改派和取消指派，Board、Projects 和 Gantt 可用 **Assigned to me**、**Unassigned** 筛选。
- **Gantt** 支持按日或周查看计划、拖动或表单改期、完成后开始依赖、工作日自动排期、风险提示和撤销。
- **Baselines** 支持按 Epic 保存多个只读版本，对比两版或对比当前计划与实际进度。Overview 与 Weekly Review 可查看基准进度。
- Epic / Story / Task 创建、编辑、归档、恢复和永久删除。
- 三列 Kanban，支持整卡拖拽、筛选、键盘操作和移动端状态页签；Edit Task 可选择状态。
- Overview 展示进行中任务、截止日期、当前任务完成率及最新状态时间分布。
- 每个 Task 的 To Do / Doing / Done 最新进入时间，以及 Daily / Weekly Review；统计使用 `Asia/Tokyo`，一周从周一开始。
- 界面支持 English 和日本語，内容支持中文、英文和日文。浅色与深色外观跟随系统。

每个 Task 仅保留各状态的最新进入时间，重复进入同一状态会覆盖该时间；重开后仍保留上次 Done 时间。Overview / Review 按周期内各状态的最新时间统计 Task 数（包含归档任务），同一 Task 每种状态最多计一次；再次进入状态或删除 Task 会改变过去周期的实时统计。当前 Done 数和任务完成率按当前可见任务计算。归档只改变对象自身；归档 Epic 前，其下未归档的 Story 须为 Completed、未归档的 Task 须为 Done。恢复子项前需要恢复祖先。保存失败、离线或并发冲突时保留输入。

**Projects** 中的永久删除仅向个人空间本人或团队 Owner 开放。删除无需先归档，归档列表中也可直接删除。点击后先显示确认弹窗和删除数量，输入 `DELETE` 并确认后才提交；删除 Epic / Story 会一并删除其下所有 Story / Task，包括单独归档的子项，无法恢复。相关依赖随任务一并移除。Task 的状态时间随对象删除，已保存的 Review 文本、统计快照和基准中的标题与计划日期保留。超过单次原子删除上限的分组会提示先删除部分子项，不会分批静默删除。

## 切换界面语言

登录后点击侧栏底部或手机顶栏的齿轮，打开 **Settings → Language**（日文为 **設定 → 表示言語**）。选择 **日本語** 或 **English** 后立即生效。登录前也可在登录卡片下方选择语言。首次访问时，如果浏览器的首选语言是日语，Iterday 会自动使用日语，其他情况使用英语。手动选择会在同一浏览器中记住，并同步到该站点的其他标签页。禁用本地存储时，选择仅在当前页面生效。

要直接打开日语页面，可访问 `/dashboard?lang=ja`。其他页面也可以加 `?lang=ja`，已有查询参数时在锚点前追加 `&lang=ja`。使用 `lang=en` 切回英语。语言设置不会写入 Firestore，项目和团队名称、任务、回顾原文、计划和日期均保留。切换语言无需重新登录或刷新页面。

## 使用工作区

**保留现有个人空间。** 沿用原 Firebase 项目、Google 账号和 UID。原有 `/board`、`/projects`、`/reviews/…` 等书签仍指向自己的 Personal。个人项目、归档、任务顺序、状态时间、回顾与旧日志留在原路径。创建和切换团队不会复制或改写这些数据。已有的旧任务状态时间补齐仍只在个人空间按需运行。

1. 使用已开通的 Google 账号登录，选择 **Copy account ID**，私下把 ID 发给站点 Owner。Owner 在 **Accounts** 核实后签发七天有效的账号邀请，受邀人用同一账号选择 **Accept invitation**。暂停账号会冻结业务访问，恢复时只恢复仍有效的成员关系。
2. 在 **Workspaces** 切换空间、切换账号或 **Create team**。创建时只需输入团队名。新团队为空。Owner / Admin 通过 **Members → Add member** 按 ID 添加已开通账号，立即生效。团队内的身份与全站审批权限分开。
3. 在 **Projects** 建 Epic、Story 和 Task。每项团队任务有一名负责人或处于未指派状态。离队后任务留在原团队，仍由原 UID 负责的任务显示 **Former member**，改派或清空后再归入相应筛选。
4. 在 **Gantt** 点击任务名，输入计划日期或工期，选择前置任务。Auto 以周一至周五为工作日，多项前置取最晚的完成日。Manual 和已经开工的任务保持位置。保存会更新可计算的后续任务，独立的截止日保持不变。点击依赖线可定位两端或解除关系。
5. 在 **Save baseline** 留存承诺，改期后可另存新版本。基准细条与当前计划叠加，**Compare** 展示范围变化与自然日偏差。首次开工时间未知时保持空白，完成日取当前 Done 的实际时间。
6. 团队 **Daily / Weekly review** 的任务统计共享，回顾正文和保存时的数字快照仅作者可见。离队后作者仍可在 Personal 的 **Team history** 查看已保存的记录，无法再读取原团队的实时数据。

## 本地开发

使用 Node.js 24（见 `.nvmrc`）、npm 和 Java 21。本地开发默认使用独立的 Auth / Firestore Emulators，无需真实 Firebase 项目。

```sh
npm ci
npm run emulators
```

另开终端运行前端：

```sh
npm run dev
```

打开 [本地应用](http://localhost:5173)，选择 **Continue as local owner**。这会使用 Auth Emulator 的模拟 Google 身份 `demo-owner`，数据保存在 `demo-iterday` 的本地 Firestore；不代表真实 Google OAuth 登录。`npm run dev:emulator` 仍可显式启动同一套本地模式。

本地默认启用全部工作区功能。可在另一个浏览器配置文件或无痕窗口选择 **Use another local account**，输入不同的 `demo-` 开头的模拟 ID，走完审批、直接加入和分工流程。同一浏览器配置文件中的标签页共享登录状态。

| 服务             | 地址                                    |
| ---------------- | --------------------------------------- |
| 应用             | `http://localhost:5173`                 |
| Emulator UI      | `http://127.0.0.1:4000`                 |
| Auth / Firestore | `127.0.0.1:9099` / `127.0.0.1:8080`     |
| Hosting 检查     | `http://127.0.0.1:5005`（仅检查时启动） |

模拟器正常退出时将数据导出到被忽略的 `.firebase/data`，下次启动载入。已有本地数据继续保留，不自动复制线上数据。

| 运行位置 / 方式                                          | 数据与登录                                   |
| -------------------------------------------------------- | -------------------------------------------- |
| `npm run dev`、`dev:emulator`                            | 本地 `demo-iterday` + 模拟 Google 身份       |
| localhost / `127.0.0.0/8` / IPv6 loopback 上预览生产构建 | 同一套本地 Emulators，忽略生产配置           |
| 正式 Hosting 域名上的生产构建                            | `.env.local` 中的线上项目 + Google 登录，可单独启用一个测试账号 |

localhost 使用单独的 Firebase App 登录会话，并显示 **Local emulator**。即使 `.env.local` 中保留了生产配置，本地也不会使用它。模拟器不可用时只报连接错误，不切换到线上。开发 / Emulator 构建不可作为正式 Hosting 版本使用；线上发布前执行 `npm run build`。本地与线上没有自动同步。

## 连接 Firebase

1. 在 [Firebase Console](https://console.firebase.google.com/) 创建或选择项目，注册 Web App，并创建 **Standard / Native Firestore** 数据库。保留默认拒绝的生产规则。
2. 在 Authentication 中启用 Google，配置支持邮箱，并将实际 Hosting 域名加入授权域名。[Google 登录说明](https://firebase.google.com/docs/auth/web/google-signin)
3. 首次配置时用 `.env.example` 创建 `.env.local` 并填写 Web SDK 配置。已有环境保留原值，按需补充模式变量。
4. 从 Authentication → Users 复制预定 Owner Google 账号的 Firebase UID，填入 `VITE_OWNER_UID`。首次配置若还没有该用户，需要在已获授权发布的 Hosting 站点完成一次 Google 登录；Owner 为空时显示 **Access denied** 是预期行为，可从该页面或 Console 取得 UID。localhost 始终使用模拟身份，不能用于取得真实 Google 账号 UID。Owner 未确定前保持生产 Rules 默认拒绝。
5. 执行 `npm run firebase:prepare`，审阅生成的 `.firebase/firestore.production.rules` 与 `firebase.production.local.json`，确认原 Owner UID、应用模式和个人路径隔离规则正确，再按授权部署。
6. 核对 Authentication 的注册设置。若禁止终端用户建号，新用户需先有明确授权的 Google 登录身份，才能拿到 UID 并接受应用内邀请。[用户自助服务设置](https://firebase.google.com/docs/auth/users#user_self-service)

| 生产模式变量 | 取值与默认行为 |
| --- | --- |
| `VITE_ACCESS_MODE` | 默认 `owner` 仅原账号。设为 `personal` 开放已批准账号的个人空间，设为 `teams` 开放完整多团队功能。 |
| `VITE_ASSIGNMENT_MODE` | 默认 `enabled`。设为 `read-only` 保留已有负责人，新增任务不指派。 |
| `VITE_PLANNING_MODE` | 默认 `full`。设为 `schedule` 暂停新增基准和比较。设为 `read-only` 还冻结排期、依赖、重新挂接与永久删除。 |

客户端构建和 Rules 生成必须使用相同配置。变更模式不清理数据，发布顺序和回退见[部署说明](docs/DEPLOYMENT.md)。

Owner 未配置时，前端与 canonical Rules 均默认拒绝业务访问。生成生产配置只写本地文件，不会部署云端资源。`.env.local`、实际 Owner 规则和生产部署配置均不进入 Git；不要使用 Service Account 私钥或管理员令牌配置前端。

Google OAuth 的 Testing / Test users 不能单独替代应用白名单；只请求基本资料时，未列入测试名单的账号也可能授权。认证层限制和 Firestore 工作区权限必须分别验证。[Google Audience 说明](https://support.google.com/cloud/answer/15549945)

### 可选的测试登录

正式环境默认只提供 Google 登录。测试期间，管理员可在 Firebase Authentication 关闭终端用户注册和删除，保留 Google 登录，启用 Email/Password，并预置一个单独的密码账号。账号的内部邮箱由 `src/features/auth/test-credentials.ts` 中的 `TEST_EMAIL` 定义。使用 Firebase 分配的独立 UID，将它配置为 `VITE_TEST_ACCOUNT_UID`。不要使用站点 Owner 或现有用户的 UID。密码只能由 Firebase Authentication 管理，不能放进 Vite 变量、代码或构建产物。

选择 **Sign in with a password**，用管理员提供的测试登录名和密码登录。测试账号可使用自己的 Personal。开启 `VITE_ACCESS_MODE=teams` 后，在工作区切换菜单中可创建团队，或复制账号 ID 交给已有团队的 Owner 或 Admin 添加。所有使用该账号的人共享同一身份、个人数据和团队权限，请只加入用于测试的团队。Settings 中的改名不影响登录名。应用没有注册入口。关闭测试登录前，请先移交仍需使用的团队并移除测试成员。再清空这个 UID，重新生成并发布 Rules 与应用，并在 Authentication 停用该账号。单独隐藏按钮无法撤销访问权。

本地预览仅连接模拟器，正式测试账号不会同步到本地。自动测试在独立模拟器中预置临时密码，每次运行重新生成。

默认使用 Google popup。只有在 Hosting 同域 `authDomain`、授权域名与 `https://你的域名/__/auth/handler` 回调配置并验证后才启用 `VITE_AUTH_REDIRECT=true`。[Redirect 配置说明](https://firebase.google.com/docs/auth/web/redirect-best-practices)

## 检查与测试

```sh
npm run check           # lint、strict typecheck、单元测试、生产构建
npm run test:emulator   # 实际 Rules、Auth 和事务集成测试
npm run test:e2e        # 开发版本浏览器流程
npm run test:e2e:build  # 编译 Emulator 版本后验证浏览器流程
npm run test:hosting    # 检查已有 dist 的 SPA rewrite
npm audit
```

测试前停止占用相同端口的常驻模拟器。测试会话不导入或导出日常工作数据。浏览器测试默认使用已安装的 Google Chrome，前端测试端口为 5174；可通过 `PLAYWRIGHT_CHANNEL` 指定其他已安装通道。

`test:e2e:build` 会把 `dist/` 替换为 Emulator 构建，**部署前必须重新执行 `npm run build`**。手机布局默认用 Chromium 模拟，也可设置 `PLAYWRIGHT_CHANNEL=webkit` 验证 WebKit。真实手机、Google OAuth 与 Firestore 复合索引需要单独验证。详见 [测试边界](docs/TESTING.md)。

## 部署

以下命令使用项目锁定的 Firebase CLI。将 `ACTUAL_PROJECT_ID` 替换为实际项目 ID；多账号环境可额外指定 `--account`。

```sh
npx --no-install firebase login
npm run firebase:prepare
npm run check
```

审阅生产规则与索引后，按需要单独部署：

```sh
npx --no-install firebase deploy --project ACTUAL_PROJECT_ID --config firebase.production.local.json --only firestore:rules,firestore:indexes
```

确认规则与索引就绪，再发布网站：

```sh
npm run build
npx --no-install firebase deploy --project ACTUAL_PROJECT_ID --config firebase.production.local.json --only hosting
```

Hosting 仅发布 `dist/`，其余路由 rewrite 到 `/index.html`。部署后验证 Google 登录/退出、账号准入、跨空间隔离、业务保存、路由刷新、手机兼容和跨设备同步。

### 自动部署

`.github/workflows/firebase-deploy.yml` 在推送到 `main` 时运行检查，通过后自动发布 Firestore Rules / 索引与 Hosting。面向 `main` 的 Pull Request 只运行检查，不发布。也可在 GitHub Actions 的 **Firebase deploy** 页面手动运行当前 `main`。

发布前运行 lint、类型检查、单元测试、Rules / 事务测试、桌面和手机浏览器流程及 Hosting 路由检查。生产发布在新的 job 中重新构建，避免将测试用 Emulator 构建上线。缺少生产配置、检查失败或规则部署失败时停止；较旧的提交不会覆盖当前 `main` 的发布。

GitHub Actions 通过 Google Workload Identity Federation 取得短期发布凭据，不使用长期服务账号私钥或 `FIREBASE_TOKEN`。构建配置与 Owner UID 从 GitHub Actions Secrets / Variables 注入，不进入 Git。首次配置、权限范围和排错见 [自动部署配置](docs/DEPLOYMENT.md)。

## 项目边界

- Task 按页面、父级和状态查询并通过游标分页；归档内容按需读取。Overview 使用数据库计数，Review 仅查询所选日/周。活跃父级目录仍在内存中，单个回顾周期内的明细仍会完整读取，见 [查询边界](docs/QUERIES.md)。
- 普通应用通过事务与实体上的单个操作标识处理最近请求的重试，不维护操作历史。旧 `activity_logs` 停止写入；旧任务按页迁移，缺少的状态时间通过有索引的最新日志查询补齐。完成后启动仅检查聚合计数，不再扫描 Task 或旧日志；已有日志不自动删除。不使用普通编辑时间推测状态时间。
- 排期采用同一 Epic 内的完成后开始关系，工作日历暂不扣除节假日。整条依赖链、基准和删除均有单次事务边界，超限时停止并提示。基准最多包含 400 项可见任务。具体约定见[技术架构](docs/ARCHITECTURE.md)。
- 发布时先部署配套 Rules 和索引，确认索引就绪后再发布前端。个人账号打开工作区时只补齐待处理的旧状态时间，失败可重试。旧页面可能需要刷新。本地 Emulator 同样要加载新规则。
- Firebase CLI 的开发依赖使用定向安全版本覆盖，升级工具链时需要复核并运行兼容测试，见 [测试说明](docs/TESTING.md#temporary-toolchain-override)。

## 性能基线

```sh
npm run test:performance
```

该命令把源码复制到临时目录，在独立的 demo 项目和端口中，使用真实客户端 SDK 和当前 Rules 生成两类合成数据。

- 1,000 和 10,000 条个人任务用于核对看板分页、精确统计、编辑及拖动。
- 8 个 Epic、64 个 Story、1,024 条团队任务和 60 条依赖用于测量切换工作区、指派筛选、增删改查和甘特图改期。测试会检查普通编辑是否重新建立监听、是否读取无关任务。

只测团队操作可用 `npm run test:performance -- --team` 连跑三次，查看耗时中位数、范围与各项读取上限。测试不导入个人环境文件或日常模拟器数据。报告保存在忽略的 `.cache/performance/`。查询返回、单文档、事务、计数和订阅分别记录，不能据此推算线上账单或延迟。详见[测试说明](docs/TESTING.md)和[查询清单](docs/QUERIES.md)。

## 文档

- [项目规范](AGENTS.md)
- [技术架构与数据约定](docs/ARCHITECTURE.md)
- [UI 设计基线](docs/UI_DESIGN.md)
- [查询与索引清单](docs/QUERIES.md)
- [测试边界](docs/TESTING.md)
