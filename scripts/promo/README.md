# 宣传视频

49 秒、60 fps，横屏 1920×1080 与竖屏 1080×1920，中英文各一套。成片输出到 `artifacts/promo/`，不纳入 Git；这里的脚本不进入 VSIX。

## 复现

需要 Windows、VS Code、Microsoft Edge、FFmpeg，以及系统字体 Noto Sans SC 与 Cascadia Code（均为 SIL OFL 许可）。字体目录可用 `PROMO_FONTS` 指定，FFmpeg 可用 `FFMPEG_PATH` 指定，VS Code 可用 `VSCODE_EXECUTABLE` 指定。录制前先运行 `node scripts/build.mjs`。

```powershell
# --lang zh|en，--format landscape|portrait；三步依次执行
node scripts/promo/capture.mjs --lang zh --format landscape
node scripts/promo/audio.mjs   --lang zh --format landscape
node scripts/promo/render.mjs  --lang zh --format landscape
```

- 只重录一场：`capture.mjs ... --only math,file`；双栏画面为 `--only panes`
- 看静帧：`render.mjs ... --still 11.1,33.6`
- 出封面：`render.mjs ... --cover 12.65`
- 渲染每 4 秒存一段，中断后重跑会接着做；内存不足时会等待或拒绝启动。

## 文件

| 文件 | 作用 |
| --- | --- |
| `storyboard.mjs` | 时间轴、双语文案、录制脚本，画面与声音共用 |
| `sample.*.md` | 公开示例文档 |
| `vscode.mjs` | 打开独立的 VS Code 并安装当前构建；配置和扩展都放在 `artifacts/promo/work/`，不影响日常使用的 VS Code |
| `capture.mjs` | 在 VS Code 里操作编辑器，逐个状态截图并核对保存后的 `.md` 文件 |
| `stage.html`、`stage.mjs` | 逐帧合成，`renderAt(秒)` 决定整帧画面 |
| `audio.mjs` | 纯代码合成的原创配乐与音效，不含采样 |
| `render.mjs` | 渲染、编码与混音 |

## 哪些是真实画面

- 所有界面都截自真实的 VS Code 窗口。双栏是 VS Code 自带的“源码 + 侧边预览”，单栏是本扩展；编辑由真实点击和键盘输入产生。
- 视线光点、两栏合并、镜头、鼠标、按键提示和节奏是后期制作，不代表性能。
- 录制用的 VS Code 隐藏了侧边栏、缩略图和 AI 入口，源码字体设为 Cascadia Code。
- VS Code 界面为英文，本扩展界面为中文；英文版只更换文案和示例文档。
