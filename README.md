# Iterday

一个单用户进度工作台，以 **Epic → Story → Task** 管理项目、行动和回顾。采用 React、TypeScript、Vite、Firebase Authentication、Cloud Firestore 和经典 Firebase Hosting，无独立后端。

## 功能

- Google 登录、登录恢复与唯一 Owner UID 访问控制。
- Epic / Story / Task 创建、编辑、归档和恢复。
- 三列 Kanban，支持整卡拖拽、筛选、键盘操作和移动端状态页签；Edit Task 可选择状态。
- Overview 展示进行中任务、截止日期、当前任务完成率及活动趋势。
- Activity History 与 Daily / Weekly Review；统计使用 `Asia/Tokyo`，一周从周一开始。
- 英文界面，内容支持中文、英文和日文；浅色与深色外观跟随系统。

完成次数按进入 Done 的事件计数，当前 Done 数和任务完成率按当前可见任务计算。归档只改变对象自身；恢复子项前需要恢复祖先。保存失败、离线或并发冲突时保留输入。

## 本地开发

使用 Node.js 24（见 `.nvmrc`）、npm 和 Java 21。无需真实 Firebase 项目即可运行 Emulator 模式。

```sh
npm ci
npm run emulators
```

另开终端运行前端：

```sh
npm run dev:emulator
```

打开 [本地应用](http://127.0.0.1:5173)，选择 **Continue as local owner**。这会使用 Auth Emulator 的模拟 Google 身份 `demo-owner`，数据保存在 `demo-iterday` 的本地 Firestore；不代表真实 Google OAuth 登录。

| 服务             | 地址                                    |
| ---------------- | --------------------------------------- |
| 应用             | `http://127.0.0.1:5173`                 |
| Emulator UI      | `http://127.0.0.1:4000`                 |
| Auth / Firestore | `127.0.0.1:9099` / `127.0.0.1:8080`     |
| Hosting 检查     | `http://127.0.0.1:5005`（仅检查时启动） |

模拟器正常退出时将数据导出到被忽略的 `.firebase/data`，下次启动载入。Emulator 模式忽略生产配置，连接失败不会切换到生产环境。

## 连接 Firebase

1. 在 [Firebase Console](https://console.firebase.google.com/) 创建或选择项目，注册 Web App，并创建 **Standard / Native Firestore** 数据库。保留默认拒绝的生产规则。
2. 在 Authentication 中启用 Google，配置支持邮箱和授权域名。本地真实登录需要允许 `localhost`，部署后还需允许实际 Hosting 域名。[Google 登录说明](https://firebase.google.com/docs/auth/web/google-signin)
3. 复制 `.env.example` 为 `.env.local`，填入 Web SDK 配置，暂时保留 `VITE_OWNER_UID` 为空。
4. 运行 `npm run dev`，打开 `http://localhost:5173` 并使用预定的 Owner Google 账号登录。此时显示 **Access denied** 是预期行为。将页面或 Authentication → Users 中的 Firebase UID 填入 `VITE_OWNER_UID`，再重启开发服务。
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

Hosting 仅发布 `dist/`，其余路由 rewrite 到 `/index.html`。部署后验证 Google 登录/退出、Owner 拒绝策略、业务保存、路由刷新、手机兼容和跨设备同步。仓库未包含自动发布工作流，推送到 `main` 不会由本仓库配置触发部署。

## 项目边界

- 当前集合在客户端加载和聚合，适用于小规模个人工作区。
- 普通应用通过事务与稳定操作 ID 保证事件重试去重。Owner 自行使用 SDK 写入时，Rules 不保证每次变更恰好有一条日志；History 不是不可篡改审计系统。
- Firebase CLI 的开发依赖使用定向安全版本覆盖，升级工具链时需要复核并运行兼容测试，见 [测试说明](docs/TESTING.md#temporary-toolchain-override)。

## 文档

- [项目规范](AGENTS.md)
- [技术架构与数据约定](docs/ARCHITECTURE.md)
- [UI 设计基线](docs/UI_DESIGN.md)
- [查询与索引清单](docs/QUERIES.md)
- [测试边界](docs/TESTING.md)
