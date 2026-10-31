# Iterday

一个单用户进度工作台，以 **Epic → Story → Task** 管理项目、行动和回顾。采用 React、TypeScript、Vite、Firebase Authentication、Cloud Firestore 和经典 Firebase Hosting，无独立后端。

## 功能

- Google 登录、登录恢复与唯一 Owner UID 访问控制。
- Epic / Story / Task 创建、编辑、归档、恢复和永久删除。
- 三列 Kanban，支持整卡拖拽、筛选、键盘操作和移动端状态页签；Edit Task 可选择状态。
- Overview 展示进行中任务、截止日期、当前任务完成率及最新状态时间分布。
- 每个 Task 的 To Do / Doing / Done 最新进入时间，以及 Daily / Weekly Review；统计使用 `Asia/Tokyo`，一周从周一开始。
- 英文界面，内容支持中文、英文和日文；浅色与深色外观跟随系统。

每个 Task 仅保留各状态的最新进入时间，重复进入同一状态会覆盖该时间；重开后仍保留上次 Done 时间。Overview / Review 按周期内各状态的最新时间统计 Task 数（包含归档任务），同一 Task 每种状态最多计一次；再次进入状态或删除 Task 会改变过去周期的实时统计。当前 Done 数和任务完成率按当前可见任务计算。归档只改变对象自身；归档 Epic 前，其下未归档的 Story 须为 Completed、未归档的 Task 须为 Done。恢复子项前需要恢复祖先。保存失败、离线或并发冲突时保留输入。

**Projects** 中的每个 Epic / Story / Task 同时提供 Archive 与 Delete；删除无需先归档，归档列表中也可直接删除。点击后先显示确认弹窗和删除数量，输入 `DELETE` 并确认后才提交；删除 Epic / Story 会一并删除其下所有 Story / Task，包括单独归档的子项，无法恢复。Task 的状态时间随对象删除，已保存的 Review 文本与统计快照保留。超过单次原子删除上限的分组会提示先删除部分子项，不会分批静默删除。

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
| 正式 Hosting 域名上的生产构建                            | `.env.local` 中的线上项目 + 真实 Google 登录 |

localhost 使用单独的 Firebase App 登录会话，并显示 **Local emulator**。即使 `.env.local` 中保留了生产配置，本地也不会使用它。模拟器不可用时只报连接错误，不切换到线上。开发 / Emulator 构建不可作为正式 Hosting 版本使用；线上发布前执行 `npm run build`。本地与线上没有自动同步。

## 连接 Firebase

1. 在 [Firebase Console](https://console.firebase.google.com/) 创建或选择项目，注册 Web App，并创建 **Standard / Native Firestore** 数据库。保留默认拒绝的生产规则。
2. 在 Authentication 中启用 Google，配置支持邮箱，并将实际 Hosting 域名加入授权域名。[Google 登录说明](https://firebase.google.com/docs/auth/web/google-signin)
3. 复制 `.env.example` 为 `.env.local`，填入用于正式构建的 Web SDK 配置。
4. 从 Authentication → Users 复制预定 Owner Google 账号的 Firebase UID，填入 `VITE_OWNER_UID`。首次配置若还没有该用户，需要在已获授权发布的 Hosting 站点完成一次 Google 登录；Owner 为空时显示 **Access denied** 是预期行为，可从该页面或 Console 取得 UID。localhost 始终使用模拟身份，不能用于取得真实 Google 账号 UID。Owner 未确定前保持生产 Rules 默认拒绝。
5. 执行 `npm run firebase:prepare`，审阅生成的 `.firebase/firestore.production.rules` 与 `firebase.production.local.json`，确认路径 UID、登录 UID 和唯一 Owner 一致，再部署规则。
6. 如果需要阻止其他 Google 账号注册，在 Authentication 用户列表中仅保留允许账号处于启用状态，并在 Settings → User actions 关闭 **Enable create (sign-up)**。实际验证允许账号可重新登录、未登记账号被拒绝。[用户自助服务设置](https://firebase.google.com/docs/auth/users#user_self-service)

Owner 未配置时，前端与 canonical Rules 均默认拒绝业务访问。生成生产配置只写本地文件，不会部署云端资源。`.env.local`、实际 Owner 规则和生产部署配置均不进入 Git；不要使用 Service Account 私钥或管理员令牌配置前端。

Google OAuth 的 Testing / Test users 不能单独替代应用白名单；只请求基本资料时，未列入测试名单的账号也可能授权。认证层限制和 Firestore Owner Rules 必须分别验证。[Google Audience 说明](https://support.google.com/cloud/answer/15549945)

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

`test:e2e:build` 会把 `dist/` 替换为 Emulator 构建，**部署前必须重新执行 `npm run build`**。手机测试为 Chromium 设备模拟，真实手机 OAuth 与 Firestore 复合索引需要单独验证。详见 [测试边界](docs/TESTING.md)。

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

Hosting 仅发布 `dist/`，其余路由 rewrite 到 `/index.html`。部署后验证 Google 登录/退出、Owner 拒绝策略、业务保存、路由刷新、手机兼容和跨设备同步。

### 自动部署

`.github/workflows/firebase-deploy.yml` 在推送到 `main` 时运行检查，通过后自动发布 Firestore Rules / 索引与 Hosting。面向 `main` 的 Pull Request 只运行检查，不发布。也可在 GitHub Actions 的 **Firebase deploy** 页面手动运行当前 `main`。

发布前运行 lint、类型检查、单元测试、Rules / 事务测试、桌面和手机浏览器流程及 Hosting 路由检查。生产发布在新的 job 中重新构建，避免将测试用 Emulator 构建上线。缺少生产配置、检查失败或规则部署失败时停止；较旧的提交不会覆盖当前 `main` 的发布。

GitHub Actions 通过 Google Workload Identity Federation 取得短期发布凭据，不使用长期服务账号私钥或 `FIREBASE_TOKEN`。构建配置与 Owner UID 从 GitHub Actions Secrets / Variables 注入，不进入 Git。首次配置、权限范围和排错见 [自动部署配置](docs/DEPLOYMENT.md)。

## 项目边界

- Task 按页面、父级和状态查询并通过游标分页；归档内容按需读取。Overview 使用数据库计数，Review 仅查询所选日/周。活跃父级目录仍在内存中，单个回顾周期内的明细仍会完整读取，见 [查询边界](docs/QUERIES.md)。
- 普通应用通过事务与实体上的单个操作标识处理最近请求的重试，不维护操作历史。旧 `activity_logs` 停止写入；旧任务按页迁移，缺少的状态时间通过有索引的最新日志查询补齐。完成后启动仅检查聚合计数，不再扫描 Task 或旧日志；已有日志不自动删除。不使用普通编辑时间推测状态时间。
- 此版本增加有界迁移标记与来源字段；发布时先部署配套 Rules 和索引，确认索引就绪后再发布前端。Owner 打开新版本时会迁移待处理任务，失败可重试。旧页面的写入会被拒绝，需要刷新；本地开发同样需让 Emulator 加载新规则。
- Firebase CLI 的开发依赖使用定向安全版本覆盖，升级工具链时需要复核并运行兼容测试，见 [测试说明](docs/TESTING.md#temporary-toolchain-override)。

## 性能基线

```sh
npm run test:performance
```

该命令把源码复制到临时目录，在独立的 demo 项目及 Auth / Firestore 端口生成 1,000、10,000 条合成 Task，使用真实客户端 SDK 和当前 Rules 验证分页首屏、精确计数、编辑及拖动。它不导入个人环境文件或已有 Emulator 数据。结果保存到忽略的 `.cache/performance/`；本地结果不代表生产延迟或计费。详见 [测试说明](docs/TESTING.md)。

## 文档

- [项目规范](AGENTS.md)
- [技术架构与数据约定](docs/ARCHITECTURE.md)
- [UI 设计基线](docs/UI_DESIGN.md)
- [查询与索引清单](docs/QUERIES.md)
- [测试边界](docs/TESTING.md)
