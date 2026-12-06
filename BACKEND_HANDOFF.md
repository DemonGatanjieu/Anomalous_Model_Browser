# AMB v1.66 · 后端接口交接

终审分支为 `feat/model-check-memory`，起点为 `7e45082`。第三棒的姿势接口与模板检索记录见「v1.66 第三棒」。

## v1.66 第四轮 · 发版前性能与交叉审查

### 打开工作流的耗时

在同一 Windows 工作树和隔离的 ComfyUI 根目录下，调用真实的 `api_resolve_hash_batch`。夹具包含 24 个子目录、1,200 个六字节假模型，以及每个模型的一份含 SHA-256 和 10 KB 描述的 `.info`。每个场景先清理插件缓存，调用一次预热，再连续调用五次取中位数。计时覆盖批量路由处理与工作线程，不含 HTTP 传输。操作系统文件缓存保留。

| 单项批量请求 | `7e45082` 中位数 | 终审中位数 | 结果 |
| --- | ---: | ---: | --- |
| 仅 SHA-256，文件在子目录 | 245.06 ms | 36.02 ms | 同一相对路径，1 份拷贝 |
| SHA-256 存在，保存的大小不同 | 258.74 ms | 35.30 ms | `identity_conflict` |
| SHA-256 与大小都不存在 | 239.93 ms | 36.17 ms | `found: false` |

首次清理插件缓存后的单次耗时也有记录。纯哈希命中从 575.90 ms 降到 155.81 ms，大小冲突从 613.11 ms 降到 144.21 ms，真缺失从 554.65 ms 降到 141.75 ms。

- 连续打开时复用目录成员和标量指纹，每次仍核对文件及侧车的版本。每个目录只保留一份清单，最多 512 个目录和 8,192 条哈希缓存记录。精确大小命中且缺少侧车证据时才计算全文件 SHA-256。缓存清理、沙盒进出、模型及侧车增删改都有回归覆盖。
- 含一个可自动放回模型和一个带哈希的真缺失模型时，从真实前端入口观测到的 `resolve_hash_batch` 请求从 **2 次降至 1 次**。两个节点共用缺失模型时，逐框记录实际写入，撤销会保留之后手工改选的值。模型检查页复用撤销结果。
- 新建 AI 任务的响应会说明最近 20 项任务中是否出现过 AI 客户端。交接时在主窗口复制，再申请 Document PiP，省去一次任务列表请求。切换任务、开始新任务、隐藏或关闭卡片时释放看图器。
- 官方模板归属只读带版本的双语目录。测试连续打开和记录运行时只读取了中英文索引各一次，模型清单和模板依赖检查调用均为零。损坏目录会略过可选归属记录。

### 终审验证

- 使用临时模型、用户、输入和输出目录，离线编译本分支的 release 引擎。隔离 pytest 共 1,027 项通过、1 项跳过，另有 1,156 项子测试通过。跳过项为 Windows 文件符号链接。
- `node tools/check_structure.mjs` 通过，登记 572 个源文件、405 个可达前端模块。36 个改动文件最长 599 行。
- `node tools/run_tests.mjs` 完整通过，包括 104 个 JS 测试文件与隔离环境的 Python unittest。
- 独立 Chrome 配置验证了看图器退出、真实点击打开 Document PiP，以及撤销后的横幅计数、两条记忆选择和三条缺失行。剪贴板使用替身记录调用时的窗口焦点。未运行真实模型出图。
- MCP 为 52 个工具，序列化工具表为 40,842 字符，预算上限 40,895。`ui_ai_float.js` 为 560 行，引擎发布版本为 `v1.65.3`。


## 第一棒与前端接入

第一棒的起始基线为 `release/v1.65.3@064824c`。联调时让隔离 ComfyUI 加载这个工作树并重启后端。页面可用下列两个 GET 确认加载了本版。以下路径均相对于 ComfyUI 服务根地址。

## 姿势库

| 方法与路径 | 输入 | 成功结果 |
| --- | --- | --- |
| `GET /anomalous/poses` | 无 | `{items, skipped, control}`。内置条目按创作顺序，随后是按名字排序的用户条目。损坏的用户文件计入 `skipped`。 |
| `GET /anomalous/poses/preview?id=wave&w=256&h=384&flip=0` | `id` 必填，宽高默认 256×384，各为 16–512 整数，`flip` 取 0 或 1 | `image/png`。最多缓存 64 个预览，用户文件变化时更新。横幅可请求 384×256。 |
| `POST /anomalous/poses/render` | JSON，见下例 | `{id,image,width,height}`。同一来源版本与参数复用同一文件。 |
| `POST /anomalous/poses/save` | PNG 传 `{name,type,image,title?,desc?,aspect?}`，坐标传 `{name,people,title?,desc?,aspect?}` | 单个姿势列表条目，含 `user:<name>` 标识。 |
| `DELETE /anomalous/poses/{id}` | 将自定义 ID 作为单个 URL 路径段编码，如 `user%3Amy-wave` | `{"id":"user:my-wave","deleted":true}`。普通模式移入回收站。 |

列表条目的实际字段如下。分类包括 `standing`、`sitting`、`action`、`portrait`、`couple` 和 `custom`。画幅包括 `portrait`、`square`、`landscape`。

```json
{"id":"wave","category":"standing","title":{"zh":"挥手问候","en":"A friendly wave"},"desc":{"zh":"左手举至脸侧，另一只手自然垂落。","en":"Left hand raised beside the face."},"aspect":"portrait","preview":"/anomalous/poses/preview?id=wave"}
```

`control` 按底模家族给摘要。键为 `SDXL`、`SD 1.5`、`Anima`，各值为 `{"available":true,"model":"SDXL/union-promax.safetensors"}` 或 `{"available":false,"reason":"…"}`。模型名取自当前环境。插入时会重新按目标采样器的底模检查，底模无法确认、模型不匹配或缺 Union 类型节点都会返回原因。

```http
POST /anomalous/poses/render
Content-Type: application/json

{"id":"wave","width":832,"height":1216,"flip":true,"scale":1.0,"offset_y":0}
```

示例返回 `{"id":"wave","width":832,"height":1216,"image":"amb_pose_a7e1213be131307acdb706ef5810ae91.png"}`。文件存在 input 最上层（加载图像下拉框只列这一层，放子文件夹刷新后会被 ComfyUI 当成缺图），文件名由后端生成，使用响应中的实际值。省略可选参数时采用上例尺寸、`flip=false`、`scale=1`、`offset_y=0`。宽高各 16–4096，缩放 0.5–1.5，纵向偏移 −0.3–0.3，以目标高度为单位，正数向下。缩放围绕画布中心，超出边缘的部分裁切。

保存 PNG 的例子为 `{"name":"my-wave","type":"output","image":"session/pose.png","title":{"zh":"我的挥手","en":"My wave"}}`。`type` 可取 `input`（默认）、`output` 或 `temp`（ComfyUI 的预览）。只接受根内的 PNG，最大 32 MiB 和 4096² 像素。宽高比来自原图。标准 PNG 的水平镜像会交换标准关节色和暗色骨段色，其他颜色原样保留。

下面是一套可直接 POST 的坐标。每人恰好 18 个关节，按鼻、颈、右肩肘腕、左肩肘腕、右髋膝踝、左髋膝踝、右眼、左眼、右耳、左耳排列。`null` 表示关节不可见。每点为归一化 `[x,y]`，人物数 1–8。坐标参考画幅依次为 2:3、1:1、3:2，渲染时等比适配。文件名使用 1–64 个小写英文字母、数字、连字符或下划线，以字母或数字起头，Windows 设备名保留。

```json
{"name":"my-standing","aspect":"portrait","people":[[[0.51,0.11],[0.50,0.18],[0.39,0.19],[0.36,0.32],[0.39,0.43],[0.61,0.19],[0.66,0.32],[0.63,0.43],[0.44,0.49],[0.42,0.69],[0.40,0.90],[0.56,0.49],[0.58,0.69],[0.60,0.90],[0.48,0.10],[0.54,0.10],[0.45,0.11],[0.57,0.11]]]}
```

写操作沿用 `local_guard`。沙盒中的保存和删除使用用户副本，渲染到宿主 input 需退出沙盒。`LoadImage` 接受响应中的相对路径。渲染图在 input 顶层，积木直接写文件名：页面的下拉列表里还没有这张新图时，画布会先重读一次列表再放入，刷新后也不会被标成“缺少媒体”。只有子目录图片（下拉列表不列）才在值末尾追加 ComfyUI 原生标记 ` [input]`（`pose_render.load_image_value`）。

## 官方模板

| 方法与路径 | 输入 | 成功结果 |
| --- | --- | --- |
| `GET /anomalous/official_templates` | `category` 取返回的栏目 ID，`q` 搜索中英文标题、说明、标签、模型与模板名。默认 `lang=en&hide_paid=1&only_runnable=0&offset=0&limit=30`。语言取 zh/en，开关取 0/1，offset 非负，limit 1–100。 | `{available,total,categories,items,skipped}`，total 是过滤后的条数，skipped 是本次候选中解析失败的条数。无安装包时返回 false、0 和空数组。 |
| `GET /anomalous/official_templates/detail?name=utility_sdpose_multi_person` | 列表中的原始 `name` | 列表条目字段，加 `workflow` 完整画布 JSON、`missing_nodes` 字符串数组及 `missing_models` 条目数组。 |
| `GET /anomalous/official_templates/thumb?name=utility_sdpose_multi_person` | 同上 | 官方包里的 WebP、PNG 或 JPEG，保留原始 MIME。未装对应媒体包时可以显示卡片占位图。 |

例如 `GET /anomalous/official_templates?q=SDPose&lang=zh&limit=5`。栏目条目形如 `{"id":"image-tools","title":{"en":"Image Tools","zh":"图像工具"}}`。列表条目的字段如下。

当前包返回的栏目 ID 为 `image`、`image-tools`、`video`、`video-tools`、`audio`、`3d-model`、`vector`、`llm`、`node-basics`、`product-ads`、`characters-avatars`、`brand-design`。前端按响应绘制，包升级后栏目可变。包缺失时的完整响应为 `{"available":false,"total":0,"categories":[],"items":[],"skipped":0}`。

| 字段 | 值 |
| --- | --- |
| `name`、`category` | 官方模板唯一名、栏目 ID |
| `title`、`description` | 各含 `en`、`zh` 字符串，缺中文时回退英文 |
| `tags`、`models` | 双语标签数组映射，例如 `{"en":["Image"],"zh":["图像"]}`，以及可搜索的模型系列名数组 |
| `display_title`、`display_description` | 列表按请求语言投影。详情含双语原文，默认投影为英文。 |
| `openSource`、`status`、`thumb` | 包声明的布尔值或 null、依赖检查状态、缩略图代理 URL |

状态优先级为 `paid_api` → `missing_nodes` → `missing_models` → `ready`。模板声明为闭源或包含识别出的付费 API 节点时，默认从列表隐藏。详情保留同时缺少的节点和模型。检查覆盖已实例化的子图，跳过旁路、禁用节点及画布注释。每个模型按其 ComfyUI 类型与加载器相对路径比对，目录缓存由 ComfyUI 的 mtime 校验。模型下载或节点安装后重新获取详情，新增节点须先让宿主注册。

SDPose 多人模板的实包依赖示例（详情的 `missing_models` 元素）如下。

```json
{"filename":"sdpose_wholebody_fp16.safetensors","directory":"checkpoints","url":"https://huggingface.co/Comfy-Org/SDPose/resolve/main/checkpoints/sdpose_wholebody_fp16.safetensors"}
```

`url` 缺失时为 null。交给 Model Doctor 的 `POST /anomalous/download/lookup` 时，用 `{"items":[{"key":"m0","value":"<filename>","types":["<directory>"],"url":"<url>"}]}`。继续使用现有的来源核对、选根目录和确认下载流程。节点交给 Manager 时使用 `missing_nodes` 原始类型名。`ready` 表示静态检查中所需节点和模型路径齐备。模板自己的输入图片、视频、提示词及运行时显存仍由运行者提供或确认。

## MCP 与错误处理

- `get_toolbox(skill="poses")` 返回 `{poses:[id,…], next}`，最多 100 项；隐私模式仅提供内置 ID。`next`（`mcp_task_tools.POSES_NEXT`）说明 `add_nodes(pose_id=…)` 会自己挑姿势 ControlNet（第六轮盲测里 AI 花了 4 轮去搜这个模型）。`add_nodes(pose_id="wave")` 完成渲染和接线。有骨架图时可用 `add_nodes(use="follow",want="preset",image="amb_pose_…png")`。固定姿势与需要提取参考图的 `want="pose"` 各有独立积木。begin_task 和 get_situation 的积木目录里，「follow」一行在固定姿势可用时带一句 `reference_blocks.POSE_NOTE`：没有参考图就用 `pose_id`（盲测里 AI 把“follow pose 缺节点包”当成了完全没有姿势）。
- `list_workflows(query="SDPose")` 在原结果的 `official` 附带最多 5 条（装了模板包就总有这个键，没有匹配是 `[]`；单独搜“official / 官方 / 官方模板 / 模板 / templates”等同 `official:`），`list_workflows(query="official:")` 或 `"official:SDPose"` 则在 `workflows` 返回官方结果，条数按 `limit`（默认 20，最多 50）。不带关键词时原列表外附 `official_templates: {ready, not_ready, how}`，告诉 AI 有多少、怎么列。每条只有 `name`、`title`、`status`。无关键词时沿用原列表。列出的只有状态 ready 的官方模板；另有匹配但跑不了的免费模板时附 `not_ready: {total, templates, note}`，有关键词时 `templates` 最多 3 条（没列全时 `more` 是没列出的条数），每条带 `lacks`（缺的节点名、`文件名 (文件夹)`），`note` 说明可以照样 `open_workflow` 再 `download_missing_models`（v1.66 盲测后补：只给 ready 时 AI 分不清“没有 SDPose 模板”和“有但缺模型”）。
- `open_workflow(workflow="official:utility_sdpose_multi_person")` 走现有画布桥和 `GET /anomalous/recipe_full?filename=official%3Autility_sdpose_multi_person`。返回 `data.workflow`，由现有页面打开，打开操作只读。
- **400** 表示参数类型、尺寸、分页、坐标、路径或图像格式无效。**403** 表示本地写保护、沙盒限制或删除内置姿势。**404** 表示资源或缩略图不存在。**409** 表示自定义名字已占用，或回收站操作未成功。姿势文件发生其他 I/O 故障返回 **500**。业务错误读取 JSON 的 `error`，公共中间件还提供 `code` 与双语 `message`。

## 本地提交

| 提交 | 内容 |
| --- | --- |
| `f3a702f` | 姿势数据、渲染、存储、HTTP 与免预处理器积木 |
| `0e4488f` | 画布兼容的子目录图片路径、先校验模型再渲染 |
| `ada87bc` | 官方包、依赖检测、只读 HTTP、MCP 检索与打开 |
| `3146383` | 按子图实例与 Primitive 输入解析实际选择的权重 |

## 验收记录

- **全量 pytest** 在独立临时 ComfyUI 根目录执行。使用基线现有 release worker 的临时副本，1,005 项通过、1 项因 Windows 缺少文件符号链接权限跳过，1,143 个子测试通过，用时 115.12 秒。覆盖新增姿势和官方模板、已有模型与画布接口以及原生引擎。解释器为宿主附带的 Python 3.13。
- **JS 与结构** 共 102 个现有 JS 测试文件通过。`node tools/check_structure.mjs` 通过，556 个源文件已登记，390 个前端模块均可达。完整工具表 52 项、40,821 个字符，基线为 52 项、40,895 个字符（相同 `json.dumps(..., ensure_ascii=False)` 口径）。
- **姿势** 三种目标画幅验证了相同比例，镜像腕点换色、用户 PNG/JSON 保存冲突、本地写保护、原始路径与沙盒边界均有代码或测试覆盖。实际 ComfyUI `LoadImage` 在 CPU 上分别读取了普通相对路径和带 ` [input]` 的子目录路径，均输出 `[1,384,256,3]`。现有前端 `checkedValue` 接受该标记，18 套姿势另做了缩略图拼图走查。
- **模板** 只读探测本机已安装包，共 732 个模板、12 栏目。在临时空模型库、CPU 和 ComfyUI 基础节点注册表下，完整列表 `hide_paid=0` 首次 1.190 秒，缓存后 0.146 秒，两次均跳过 0 条。关键词 SDPose 匹配 4 条。已实读官方 WebP 和 SDPose 工作流，子图正确给出 checkpoint 与检测器权重各一份。重复实例的不同模型覆盖、Primitive 节点传入替代权重、过滤、缓存失效、模型文件加入子目录、打开桥接、付费节点和未安装包另用隔离夹具验证。
- **交给前端的现场验收** 实际浏览器中新建任务页、挑姿势并观察采样器接线，打开 SDPose 后进入 Model Doctor 选来源，确认 Manager 对缺失节点的跳转。本棒执行到 HTTP、MCP 桥接和 CPU 图像读取。GPU 采样、真实模型下载和节点安装留给相应阶段。

可从插件工作树复跑新增测试。PowerShell 的 `$env:PYTHON` 指向 ComfyUI 使用的解释器，测试目录放在一个新建的临时根内。

```powershell
@'
import sys, tempfile
from pathlib import Path
from comfy.cli_args import args
with tempfile.TemporaryDirectory() as tmp:
    tempfile.tempdir = str(Path(tmp).resolve())
    args.base_directory = tempfile.tempdir
    sys.path.insert(0, str(Path.cwd()))
    import pytest
    raise SystemExit(pytest.main(["-q", "--confcutdir=tests", "--import-mode=importlib", "-p", "no:cacheprovider",
        "tests/test_pose_presets.py", "tests/test_official_templates.py", "tests/test_tool_budget.py"]))
'@ | & $env:PYTHON -B -
```

## v1.66 第三棒 · 后端接口与复验

本轮从 `79a2633` 继续，合并本地 `main@c65965c`。引擎下载与 README 徽章指向已发布的 v1.65.3。开发记录在更新日志顶部，旧版记录与架构职责清单按主题分册，分别从原入口进入。

### AI 插入姿势

`add_nodes(pose_id="holding_hands", near_node_id=19, pose_options={"flip":true,"scale":0.85,"offset_y":0.1})` 会向第 19 号采样器接入双人牵手姿势。画布桥随底模一并读取其 `latent_image` 来源的宽高。多个采样器沿用原有选择规则。显式给出的宽或高只覆盖该轴。画布缺少完整合法的宽高时，按所选姿势的 `aspect` 选取下列基础尺寸。

| 画幅 | 基础尺寸 |
| --- | --- |
| portrait | 832 × 1216 |
| square | 1024 × 1024 |
| landscape | 1216 × 832 |

`pose_options` 只随 `pose_id` 传入。它接受 `width`、`height`（16–4096 的整数）、`flip`（布尔值）、`scale`（0.5–1.5）和 `offset_y`（−0.3–0.3）。未知键、类型或范围错误均返回工具错误。后端检查 ControlNet 和节点权限后才写图。加载节点继续使用顶层 `amb_pose_<hash>.png` 裸文件名。HTTP 的显式渲染与积木接口维持原有默认尺寸。

内置库现有 24 套。新增 `hands_on_hips`、`back_view`、`crouch`、`reclining`、`cheer`、`holding_hands`。背影的鼻、眼、耳均不可见；画面右侧是人物右肩和右髋。双人牵手两腕相接。24 格原图与镜像已逐格走查，预览图只留在本机验收目录。

### 官方模板与错误处理

一次 MCP 查询只创建一个依赖环境。每个匹配的免费候选最多读取一份依赖报告，可运行卡片、缺项总数和前 3 条详情均来自这次遍历。`limit` 只限制展示条数。空查询、显式 `official:`、普通关键词、仅查已保存精确名称，以及未安装官方包时的字段保留原有语义。

在隔离空模型库和基础节点注册表下，对本机安装的 732 个模板（12 栏目）与 `79a2633` 交替运行六轮。三个查询的新旧完整返回值一致。下表为热缓存耗时中位数，未计入打开前端或首次解析官方包的时间。

| 查询 | 原实现 | 单遍实现 |
| --- | ---: | ---: |
| 空查询的官方统计 | 23.11 ms | 11.42 ms |
| `official:` | 23.99 ms | 14.02 ms |
| `official:SDPose` | 1.35 ms | 0.64 ms |

姿势渲染、保存与删除和沙盒切换互斥。积木路由拒绝绝对模型路径与父目录段。系统文件错误和损坏 PNG 的响应隐藏磁盘路径。生成失败仍报告出错节点、异常类型与文件名，覆盖含空格的盘符路径、UNC 和 POSIX 路径。损坏或暂时不可读的模板在列表中计入 `skipped`，同一次检索继续处理其余候选。

### 本轮本地提交与验收

| 提交 | 内容 |
| --- | --- |
| `41dba0e`、`ecff28f` | 合并 v1.65.3 和收录历史更新日志 |
| `a9dfbde` | 复用所选采样器尺寸、增加姿势参数与回归测试 |
| `c6a2a95` | 单遍检索，覆盖前 101 条均可运行、后 6 条缺项的情形 |
| `3924457` | 新增 6 套 BODY-18 姿势 |
| `3b6432e` | 沙盒切换、路径和错误处理回归 |

- 隔离 ComfyUI 根目录全量 pytest 用时 119.80 秒，1,014 项通过，1,154 个子测试通过。仅既有 Windows 文件符号链接用例跳过。原生引擎使用本地 release worker 的临时副本。
- `node tools/run_tests.mjs` 从隔离环境执行，102 个 JS 测试文件和它附带的 Python unittest 阶段全部通过。首次运行的临时解释器缺少原生 DLL，补齐后先验证 safetensors 和视频模块导入，再重跑整个入口得到 `All passed.`。
- 结构检查登记 563 个源文件，397 个前端模块可达。工具表实测 52 项、40,842 字符，现有上限为 40,895。
- 使用真实 ComfyUI `LoadImage` 在 CPU 读取横幅挥手（1152×640）、按双人姿势回退的牵手（1216×832）和单独指定宽度的蹲姿（480×1024）。本轮未执行浏览器端到端操作、GPU 采样或新的外部模型盲测。

---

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
