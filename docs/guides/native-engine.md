# 可选 Rust 引擎 / Optional Rust worker

普通安装可直接使用 Python 后端。需要原生加速时，打开 AMB 的设置 →「模型与网络」→「极速引擎（可选）」，点「下载并安装」；那里也写着现在用的是哪个、为什么没用。也可以从运行 ComfyUI 的电脑向 POST /anomalous/evolution/download 发送 JSON {"confirm":true}。用实际监听地址替换示例地址。使用 PowerShell 可执行下列命令。

    Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8188/anomalous/evolution/download -ContentType 'application/json' -Body '{"confirm":true}'

支持 Windows x86_64、Linux x86_64 和 macOS arm64。引擎从官方 v1.65.1 Release 下载，遵循 AMB 网络代理设置。校验通过后保存在 ComfyUI 用户目录的 amb-next/bin 下。兼容的本地自编译引擎优先。GET /anomalous/evolution/health 的 `modes` 表示所选二进制的能力。支持常驻时为 `["serve"]`，旧版或不可用时为 `[]`。进程空闲退出后仍会报告该能力。沙盒内无法安装。

A standard installation can use the Python backend immediately. For the native worker, open AMB's Settings → Models & Network → Fast engine (optional) and press Download and install; it also says which worker is in use, or why none is. Or, on the ComfyUI host, send JSON {"confirm":true} to POST /anomalous/evolution/download to install the optional worker. Substitute your server address in the PowerShell example above. The route supports Windows x86_64, Linux x86_64 and macOS arm64, uses AMB's proxy settings, and verifies the official v1.65.1 release asset before installing it. A compatible local build takes precedence. GET /anomalous/evolution/health also reports the selected binary’s capabilities in `modes`. A persistent worker reports `["serve"]` even after idle exit. Older or unavailable workers report `[]`. Installation is disabled within the sandbox.

发布时，推送版本标签会触发三平台构建，并将二进制和 SHA256SUMS.txt 附到对应 Release。没有 Release 时工作流先建草稿，发布由维护者操作。手动运行不填版本标签时仅生成 Actions 构建产物。更新预编译版本时同步检查 api/engine_download.py 的 Release 版本与 Rust/Python 协议常量。

A version tag triggers the three-platform build and attaches the binaries and SHA256SUMS.txt to its Release. The workflow creates a draft if the Release is absent. A manual run with a blank tag produces Actions artifacts. Check the fixed release in api/engine_download.py and the Rust/Python protocol versions when updating the prebuilt worker.

新版协议 2 引擎的健康响应在 `ops` 中列出 `model_relations` 时，MCP 可以一次取回模型的最近出图和关联搭配。旧二进制和纯 Python 安装照常支持两个查询选项。

Protocol 2 workers advertising `model_relations` in the binary health response can return recent outputs and related combos together. Both options also work with older binaries and Python-only installs.

新版引擎首次查询时按需启动，连续查询共用一个进程。空闲 60 秒、切换沙盒或关闭 ComfyUI 都会释放数据库。旧版协议 2 引擎仍可使用，未安装引擎时由 Python 处理。开发者可在 `engine/` 执行 `cargo build --release --locked`，单次传入 `{"op":"health"}`，返回的 `modes` 含 `serve` 即支持复用。

Recent workers stay available between queries and release their databases after 60 idle seconds, on sandbox changes or when ComfyUI exits. Older protocol 2 builds run once per request. To build locally, run `cargo build --release --locked` in `engine/`. Send `{"op":"health"}` on stdin and look for `serve` in `modes`.
