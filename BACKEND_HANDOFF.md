# v1.65 后端交接与验收

## 收官结果

- **对齐已完成。** `exp/rust-evolution` 从 `e7c28b6` 纯快进至前端已验收的 `02f9f2a`。前端只改提示词列表取数。
- **协议与兜底已完成。** Rust 和 Python 使用协议 2。健康接口返回可用状态、原因及协议版本。探测按路径、mtime 和大小缓存。缺失、旧协议或原生调用失败时，作品、模型候选、关联搭配、收藏与来源查询、MCP 对照图均使用 Python。隐私过滤仍由 MCP 出口统一处理。
- **分发与按需下载已实现。** Windows x86_64、Linux x86_64（musl）、macOS arm64 构建矩阵生成二进制与 SHA256SUMS.txt。显式安装接口走 AMB 代理，核对官方资产的 SHA-256 与协议后才原子写入用户缓存。兼容的本地自编译版本优先。安装命令见 [可选引擎指南](docs/guides/native-engine.md)。
- **提示词批量取数已完成。** `GET /anomalous/materials?category=prompts&prompt_texts=1` 按条数和体积续页，保留每条完整正负向正文。121 条测试素材用一次请求取齐。详情接口和底层格式保持兼容。
- **本机验收已完成。** 隔离 CPU 环境运行了 970 项 Python 测试（969 通过，1 项既有测试因本机无法创建文件符号链接跳过）、100 个 JS 测试文件、7 项 Rust 测试。 `cargo clippy --all-targets -- -D warnings` 与 `node tools/check_structure.mjs` 均通过。专项覆盖缺失、错协议、`unknown field`、SHA-256 错误清理、提示词批量、隐私密封和原始 LoRA 权重。Rust/Pillow 对照图的 48 组面板几何结果一致。变更源码最长 480 行。MCP 共 52 个工具，工具表 41,291 字符，最长描述 693 字符。
- **发版验证待 GitHub Actions 执行。** Windows 静态 CRT 版已在本机编译并实测协议 2。Linux、macOS 的实际构建与 GitHub Release 上传、实包下载尚待远端流水线验证。所有提交保留于本地分支，等待维护者确认合并。

## 收官前记录

前端走查时发现、但不该在前端硬改的后端痛点。每条写清：点什么会慢、现在怎么取数据、希望一次拿到什么。只写量过的。

## 0. 发 1.65 之前必须解决：普通用户没有 Rust 引擎（发版阻碍）

- 现状：`api/evolution_engine.py` 只认 `engine/target/release/amb-engine(.exe)`，这个目录被 git 忽略，仓库里没有编好的程序。从 ComfyUI-Manager 安装（git clone）的用户没有 Rust 工具链，也就没有这个文件。
- 引擎文件不存在时：收藏标记（`kept_images.py`）、从图找搭配 / 工作流的来源（`notebooks.py` `combo_for_image`、`recipe_store.py`）会退回 Python 做法，能用；但模型详情的「作品」（`model_history.py`）、大图「模型」核对（`output_models.py`）、模型详情的「关联搭配」（`notebooks.py` `api_model_combos`）直接回 503 `engine_missing`，MCP 的 `zoom_image` 对照图（`mcp_look.py`）也用不了。这几样正是 1.65 的亮点。
- 引擎文件存在但比代码旧时：上面所有走引擎的地方都会报错（包括收藏标记，`kept_images.py` 只在文件不存在时才退回），因为旧程序不认新字段。
- 量到的：2026-12-01 把我们自己的主目录切到最新分支时，旧的 exe 不认新协议（`unknown field jobs`），「作品」报 503；重编后正常。说明连“编过但旧了”也会坏。
- 需要决定（用户拍板，后端实现）：A. 发版时为 Windows / Linux / macOS 编好程序随包附带（或作为 release 附件，首次使用时下载并按 SHA-256 核对，见 AGENTS.md 安全底线第 2 条）；B. 引擎缺失或协议不符时，这些接口退回 Python 做法（慢但能用），界面说明“装好引擎更快”；C. 两者都做。无论哪种，`health` 应带协议版本，Python 发现版本不符时当作缺失处理，不报 `unknown field`。
- 在这之前不要推送 / 打 v1.65.0 标签。

## 1. 提示词页“我存的”：一条提示词一个请求

- 点什么：打开提示词页（或停在画布旁的提示词抽屉），以及之后每 30 秒、窗口切回来时的同步。
- 现在：`web/modules/prompt_material_source.js` 的 `loadPromptSourceCards` 先拿 `GET /anomalous/materials?category=prompts&limit=100&page=N`（列表里没有正文），再对每一条**依次**发 `GET /anomalous/material_full?include_workflow=0&filename=…` 取正向 / 反向文字。前端按 `filename|timestamp` 缓存，所以同一次打开里只取一回，但刷新页面后全部重来。
- 量到的（2026-12-01，CPU 实验环境，10 条存下的提示词）：打开到卡片画好约 160 毫秒，其中 10 个 `material_full` 各 2–4 毫秒、一个接一个。条数多时按条数线性变长（几百条就是几百个串行请求）。实验环境规模下不卡，所以没动。
- 希望：`materials?category=prompts` 直接在每条里带上 `positive` / `negative` 正文（或一个 `prompt_texts=1` 开关），一个请求拿全；正文较长时可只带前若干字，卡片上只显示开头几个词，点开或加入时再取全文。文件格式不用变。
