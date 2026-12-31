# 发布与更新

扩展 ID 固定为 `zJay.markdown-live-zjay`。更新名称、介绍或图标时沿用现有扩展，保留 `publisher` 和 `name`。商店正文来自上传的 VSIX 内的 README，单独推送源码不会更新商店内容。

## 给 Agent 的指令

> 请完成相关测试，更新版本号和 CHANGELOG，提交更改、推送远端并发布 GitHub Release。将同一份经过验证的 VSIX 发布到现有 VS Code Marketplace 扩展，核对商店可安装版本与源码提交。需要登录或验证码时再叫我。

## 发布前检查

| 检查项 | 文件 |
| --- | --- |
| 商店名称、介绍、图标、版本号 | `package.json`、`package-lock.json` |
| Marketplace 详细介绍和英文说明 | `README.md`、`README.en.md` |
| 功能动图与录制说明 | `docs/demo/` |
| 版本更新记录 | `CHANGELOG.md` |
| 验证范围与结果 | `VALIDATION.md` |

1. 核对工作区改动和待发布范围，确认 README 图片可通过公开 HTTPS 地址访问。重要图片可以固定到已推送的提交。
2. 选取尚未发布的版本号。例如运行 `npm version 0.3.0 --no-git-tag-version`，同步更新清单和锁文件。下文以 `0.3.0` 为例，执行前替换为实际版本。
3. 在 `CHANGELOG.md` 中单独写一行 `## 0.3.0`，把该版本的说明写在此标题与下一个二级标题之间。
4. 使用 Node.js 22，运行 `npm ci`、`npm audit --omit=dev --audit-level=high`、`npm run typecheck`、`npm test`、`npm run build`、`npm run test:e2e` 和 `npm run test:host`，记录实际验证结果。Linux 无桌面时可用 `xvfb-run -a npm run test:host`。本地打包用 `npm run package`。

## 从 main 发布

确认要发布后再使用以下提交标题。CI 仅在推送到 `main` 且**这次推送的最后一条提交的首行**与 `release: Markdown Live v` 加上 `package.json` 中的版本号完全一致时自动发布。首行多余空格、后缀或版本不符都会跳过发布。提交正文可以另起一段。

```bash
git commit -m "release: Markdown Live v0.3.0"
git push origin main
```

普通推送、拉取请求以及未填 `release_tag` 的手动运行只做验证。发布时 CI 锁定同一提交，等待以下检查全部成功。

- 生产依赖审计、类型检查、核心测试和构建。
- Chromium 浏览器回归。性能报告保存在 `performance` 构件中。
- VS Code 1.96.3 与当前稳定版的真实扩展宿主测试。两份报告分别保存在 `host-1.96.3` 和 `host-stable` 中。
- 在隔离的 VS Code 1.96.3 配置中安装并验证 VSIX，保留 `tested-vsix` 构件。

仅 GitHub Release 任务有 `contents: write` 权限。它提取对应版本的更新记录，创建指向测试提交的注释标签 `v0.3.0`，并在 [GitHub Releases](https://github.com/zJay26/vscode-markdown-live/releases) 发布原样通过安装测试的 VSIX 和 `SHA256SUMS.txt`。缺少记录或同名标签已存在时会停止，不会覆盖已有标签。

## 手动使用注释标签

已有注释标签时可直接使用最后一条命令。需要自行创建标签时，选择已推送的发布提交，确认其清单版本与标签一致。此路径沿用标签注释作为发布说明，也会运行全部检查和后续商店上传步骤。每次发布只选一条路径。

```bash
git tag -a v0.3.0 -m "本次更新说明"
git push origin refs/tags/v0.3.0
gh workflow run ci.yml --ref main -f release_tag=v0.3.0
```

## 更新 VS Code Marketplace

GitHub Release 成功后，只读的 Marketplace 任务检查仓库的 Actions Secret `VSCE_PAT`。令牌应具备对应发布者的 Marketplace 发布权限。请在 GitHub 的 Actions Secrets 设置中管理令牌，避免写入源码、日志或聊天。

- 已配置时，任务下载同一份 `tested-vsix`，对照 GitHub Release 任务输出的 SHA-256，再调用 `npx --no-install vsce publish --packagePath` 上传。校验或上传失败会令该任务失败。
- 未配置时，工作流会在运行摘要中提示跳过上传，GitHub Release 仍然保留。可下载对应版本的文件，在空目录核验后到 [Publisher 管理页](https://marketplace.visualstudio.com/manage/publishers/zjay) 选择现有扩展的 **Update** 并上传该 VSIX。若本地已安全配置凭据，也可在仓库目录运行 `npx --no-install vsce publish --packagePath <已核验的文件路径>`。

```bash
gh release download v0.3.0 --repo zJay26/vscode-markdown-live -p '*.vsix' -p SHA256SUMS.txt
sha256sum --check SHA256SUMS.txt
```

等待 Marketplace 完成校验，在[公开页面](https://marketplace.visualstudio.com/items?itemName=zJay.markdown-live-zjay)核对版本、名称、图标和说明图片，再用隔离配置从商店安装并确认版本。CI 显示成功时仍需检查是否跳过了商店上传，商店的 `Verifying` 状态表示仍在校验。

## 更新 Open VSX（Cursor、VSCodium 等）

Cursor、Windsurf、VSCodium 等编辑器通常从 [Open VSX](https://open-vsx.org) 安装扩展。GitHub Release 成功后，Open VSX 任务用 Actions Secret `OVSX_PAT` 上传同一份 `tested-vsix`，与 Marketplace 任务互不影响。首次上传会自动创建与 `publisher` 同名的命名空间。

首次使用前由发布者本人完成以下步骤。

1. 用 GitHub 登录 [open-vsx.org](https://open-vsx.org)，在个人设置中关联 Eclipse 账号，打开并签署 Publisher Agreement。
2. 在 [Access Tokens](https://open-vsx.org/user-settings/tokens) 生成令牌。
3. 在仓库的 Actions Secrets 中新建 `OVSX_PAT`，填入令牌。不要写入源码、日志或聊天。

未配置时任务跳过上传并在运行摘要中提示，之后可单独重新运行该任务。上传后在 [扩展页面](https://open-vsx.org/extension/zJay/markdown-live-zjay)核对版本。各编辑器同步 Open VSX 的时间不同。

`engines.vscode` 决定哪些编辑器能安装。这些编辑器的 VS Code 基础版本往往较旧，提高最低版本前需先确认。

## 本地更新

首次从旧本地扩展迁移时，安装 `zJay.markdown-live-zjay`，再卸载 `markdown-live-local.markdown-live`，避免相同命令出现两份。Windows 与 Remote WSL 各自有扩展安装位置，需要分别迁移。命令 ID 和 `markdownLive.*` 设置键保留，原有文档仍是普通 Markdown。

完成迁移后，保持 VS Code 的扩展自动更新开启即可接收商店版本，也可在扩展页面手动选择更新。更新下载、应用和当前窗口重新载入可能发生在不同时间，以扩展详情中的已安装版本为准。如果有未保存的文件，先保存再按 VS Code 提示重新载入。

参阅[扩展发布](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)和[扩展安装与自动更新](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace)。
