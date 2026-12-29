# Firebase 自动部署

工作流为 `.github/workflows/firebase-deploy.yml`。推送到 `main` 自动运行；Pull Request 仅检查；手动运行仅允许从 `main` 发布。

## 执行顺序

1. 使用 `.nvmrc` 的 Node 版本、Java 21 和锁定依赖，运行 lint、类型检查、单元测试和构建。
2. 在 `demo-iterday` 的独立 Auth / Firestore Emulators 中验证 Rules、事务、桌面 / 手机流程和 Hosting 路由。此 job 没有生产配置和云端发布权限。
3. 在新的生产 job 中确认提交仍为远端 `main`，注入配置，生成匹配站点 Owner 和发布模式的 Rules，并重新执行正式构建。
4. 使用短期 Google 身份先部署 Firestore Rules / 索引，再部署 Hosting。任一步失败立即停止，不使用 `--force` 删除额外索引。
5. 核对线上首页、`/board`、`/reviews/daily` 与本次构建的 HTML 是否一致。

同一分支的发布不会互相中断。检查或配置失败不会进入发布；规则与 Hosting 属于不同发布步骤，若 Hosting 失败，已发布的规则不会自动回滚。复合索引创建是异步的，变更查询时仍须确认生产索引已就绪。真实 Google OAuth、云端业务写入和真实手机验证仍需单独完成。

## GitHub Actions 配置

在仓库的 **Settings → Secrets and variables → Actions** 中配置：

| 类型     | 名称                             | 内容                                            |
| -------- | -------------------------------- | ----------------------------------------------- |
| Secret   | `VITE_FIREBASE_API_KEY`          | 当前 Firebase Web App 的 API key                |
| Secret   | `VITE_FIREBASE_AUTH_DOMAIN`      | 已配置的生产 Auth domain                        |
| Secret   | `VITE_FIREBASE_APP_ID`           | 当前 Web App ID                                 |
| Secret   | `VITE_OWNER_UID`                 | 与生产 Rules 一致的唯一 Owner UID               |
| Secret   | `VITE_TEST_ACCOUNT_UID`          | 可选。预置的独立测试账号 UID。留空关闭测试入口，严禁配置密码。 |
| Variable | `FIREBASE_PROJECT_ID`            | 现有生产 Firebase 项目 ID                       |
| Variable | `VITE_AUTH_REDIRECT`             | `false`，或已完成同域验证后的 `true`            |
| Variable | `GCP_WORKLOAD_IDENTITY_PROVIDER` | 完整的 Google Workload Identity Provider 资源名 |
| Variable | `VITE_ACCESS_MODE` | 默认 `owner`。可选 `personal`、`teams`。 |
| Variable | `VITE_ASSIGNMENT_MODE` | 默认 `enabled`。使用 `read-only` 暂停改派。 |
| Variable | `VITE_PLANNING_MODE` | 默认 `full`。可选 `schedule`、`read-only`。 |
| Variable | `GCP_DEPLOY_SERVICE_ACCOUNT`     | 专用发布服务账号邮箱                            |

CI 的 `npm run firebase:prepare -- --ci` 只读取注入的值。缺少必需值、使用 demo 项目或无效 Owner 会失败，不回退到 `.env.local`。不要将真实值写入工作流文件。

## 现有项目的升级与回退

- 获得线上操作授权后，核实原 Firebase 项目、站点 Owner UID、Google 注册设置与授权域名。在受控位置保留可恢复的备份，先验证恢复方法。不要把数据或身份信息放入仓库。
- 选择无并发编辑的核对窗口，比较原账号各集合中的文档路径、ID、层级、标题、标签色、归档、排序、状态与完成时间、回顾正文及快照。单独记录已有的旧状态时间补齐。开通和切换团队不应生成任何个人业务写入。
- 使用同一组模式变量生成 Rules 和前端。先保留 `owner` 验证原账号。可分阶段切换到 `personal` 验证准入，再切到 `teams` 验证直接添加、指派、共享排期和私密回顾。每次先部署兼容的 Rules 和索引，等所有集合及集合组索引 READY 后再发布 Hosting。对真实账号验证查询与越权拒绝。
- 暂停基准新增与对比时使用 `VITE_PLANNING_MODE=schedule`。冻结排期时改用 `read-only`，同时停止依赖、重新挂接与永久删除。独立冻结指派可用 `VITE_ASSIGNMENT_MODE=read-only`。切到 `VITE_ACCESS_MODE=personal` 关闭团队访问，切到 `owner` 只保留原 Google 账号。停用测试账号前，先将其创建且仍需使用的团队移交给其他成员，再移除测试成员。测试 UID 为独立开关，需要同时清空 `VITE_TEST_ACCOUNT_UID` 才能停用密码访问。各模式均保留数据，恢复后复核。
- 如果个人数据核对不一致、发生访问越权、链式调整漏项、快照不完整或索引与事务验证失败，停止扩大开放。不要用旧版不识别新字段的应用或全库覆盖来回退。发布工作流会在推送到 main 后自动执行，变更模式和推送都应按实际授权安排。

## Google Cloud 发布身份

沿用现有 Firebase 项目，创建专用发布服务账号和 Workload Identity Pool / OIDC Provider。启用 IAM、IAM Service Account Credentials 和 Security Token Service APIs。Provider 的 issuer 为 `https://token.actions.githubusercontent.com`。

Provider 必须映射并限制 `repository_id`、`repository_owner_id`、`ref`、`workflow_ref` 和 `event_name`：仅接受当前仓库及 Owner 的数字 ID、`refs/heads/main`、本工作流在 `main` 的完整引用，以及 `push` / `workflow_dispatch` 事件。数字 ID 避免仓库或账号名称被重新注册后继承权限。

仅给该仓库对应的 principal set 授予发布服务账号上的 `roles/iam.workloadIdentityUser`。发布服务账号的项目级权限限制为：

- `roles/firebasehosting.admin`：发布静态网站。
- `roles/firebaserules.admin`：发布 Rules。
- `roles/datastore.indexAdmin`：管理索引，不授予业务文档读写权限。
- `roles/serviceusage.serviceUsageConsumer`：使用已经启用的 API。

不授予项目 Owner / Editor，不创建服务账号私钥。`google-github-actions/auth` 生成的临时文件由 job 清理，并由 `.gitignore` 排除。Actions 使用固定 commit SHA，升级时重新核对官方版本。

参考：[Firebase CLI 的 CI 认证](https://firebase.google.com/docs/cli#cli-ci-systems)、[Google GitHub Actions 身份认证](https://github.com/google-github-actions/auth)、[部署流水线的身份联合](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)。

## 发布与排错

在 GitHub Actions 查看 **Firebase deploy**。`Verify application` 失败时先修复检查；认证失败时检查 Provider 的条件、服务账号绑定与 Actions Variables；配置失败时核对 Secrets。权限变更可能需要几分钟传播。

成功发布会显示对应 commit 的 Hosting 发布记录，并通过线上 HTML / SPA 路由检查。页面使用 `Cache-Control: no-cache`，浏览器每次打开都会确认是否有新版；`/assets/` 下带哈希的文件仍长期缓存。修复配置后可重跑当前 `main` 的工作流。旧 commit 的重跑会跳过部署；需要回退时，将回退作为新的 `main` 提交通过同样检查后发布。

新建索引可能在部署命令返回后仍处于 CREATING。发布流程会在 Hosting 前运行 `scripts/wait-firestore-indexes.mjs`，使用已有 WIF / ADC 身份只读查询索引状态，最多等待 10 分钟。所有本次配置中的复合索引必须 READY；缺失、超时或 NEEDS_REPAIR 均阻止发布前端。首次大数据索引构建超过等待时间时，待索引就绪后重跑当前 main 的发布任务。该脚本不创建资源，也不输出凭据。
