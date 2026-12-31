# 测试怎么跑

姿势测试见 `tests/test_pose_presets.py`、`tests/test_pose_actions.py`、`tests/pose_geometry.mjs`、`tests/pose_body.mjs`（拖关节时骨头长短不变、理顺比例）、`tests/pose_group.mjs`（几个关节一起动）、`tests/pose_keep.mjs`（保存到哪、叫什么）、`tests/pose_build.mjs`（换体型：姿势和身高不变，手还在原来碰着的地方）、`tests/pose_silhouette.mjs`（骨架底下的小人）。隔离浏览器门禁还会运行 `tests/ui_smoke/poses.mjs`，检查关节拖动、可编辑保存、侧栏停靠、鼠标跟随与取消、放入与换图撤销、无采样器及多采样器拒绝接线、MCP 保存确认和节点更新；`tests/ui_smoke/pose_parts.mjs` 走按部位调、新建、改名保存、关掉人形和从画布拿回来改。`tests/ui_smoke/pose_wiring.mjs` 在临时副本中用合成文件和 Anima 接口替身验证三种接线、LoRA 保留、撤销和防重复，不加载实际权重。测试使用临时模型、用户、输入和输出目录，并验证画布接收的子目录图片路径可由 ComfyUI 解析。

`tests/` 里是插件自己的测试：Python 测试检查后端（扫描、文件读写、回收站、模型下载、MCP 等），`.mjs` 测试检查前端里不依赖浏览器的规则（提示词词块、搭配的空位、往画布插 LoRA、撤销等）。改代码或提 PR 之前跑一遍，就知道有没有弄坏别的地方。

English summary at the end.

---

## 1. 准备

- 插件要装在一个 ComfyUI 的 `custom_nodes` 里。Python 测试会用到 ComfyUI 自己的模块（`folder_paths`、`server` 等）和它带的包（aiohttp、Pillow、av）。
- 装好 [Node.js](https://nodejs.org/)（18 或更新）。
- 不需要联网，不需要显卡，也不会碰你真实的模型库：测试只在临时文件夹里建假文件，跑完就删。

## 2. 一条命令全跑

在插件文件夹（`custom_nodes/Anomalous_Model_Browser`）里打开终端：

```bash
node tools/run_tests.mjs
```

它依次跑结构检查、每个 `tests/*.mjs`、全部 Python 测试，最后写 `All passed.` 或者列出失败的项目。其中 `tests/load_order.mjs` 把 `web/` 里的每个文件都当成第一个加载的试一遍（ComfyUI 会同时加载全部 js 文件，谁先跑不一定），用 `tests/load_order/` 里的假页面顶替浏览器和 ComfyUI，有文件碰到“还没准备好的变量”就失败。要在测试里点开真的弹窗、卡片并数请求的，用 `tests/fake_page/dom.mjs` 的假页面加载真模块（浏览器原生的 alert / confirm / prompt 一调用就报错，也记进 `nativeCalls`，测试末尾断言它为空，免得被页面里的 try/catch 吞掉；按 capture 登记的监听先从 window 往下跑，和浏览器一样），例子见 `tests/risky_confirms.mjs`。

`tests/css_scope.mjs` 查每条样式都落在 AMB 自己的元素上：AMB 的样式装在 ComfyUI 的整个页面里，一条没写 AMB 名字的规则就会改到别的插件；也查每一层的层级都低于 ComfyUI 的对话框（1700），不挡住 ComfyUI 的提示。

`tests/key_guard.mjs` 查在 AMB 的输入框里按 Ctrl+Enter 不会传给 ComfyUI（ComfyUI 会拿去出图），其余按键照常传过去。

`tests/tooltip_place.mjs` 查提示气泡摆在元素旁边、没地方时换到另一边、总在窗口里面。

Python 用哪个：

- 设置了环境变量 `PYTHON` 就用它；
- 否则用便携版 ComfyUI 的 `python_embeded`（就在 ComfyUI 文件夹旁边）；
- 都没有就用系统的 `python`。用 venv 或 conda 装的 ComfyUI，先激活那个环境再跑。

发版或大改前端后，在插件根目录另跑 `node tools/ui_smoke.mjs --json`。它复用现有 Playwright 和 Google Chrome，在临时 ComfyUI 里点击核心入口（插件文件取自工作区，还没 git add 的新文件也带上），输出一行 JSON；`ok:false` 时按 `issues[].route/kind/detail` 定位，进程退出码为 1；点不了的按钮，`detail` 会写明它是一直没出现、被哪一层藏起来，还是被什么盖住。在独立的 git worktree 里跑也会自己去主目录找 ComfyUI 和便携版 Python（全量测试同样）。非标准安装可指定 `AMB_COMFYUI`（ComfyUI 目录）、`PYTHON`、`AMB_PLAYWRIGHT` 和 `AMB_CHROME`。独立负例 `node tests/ui_smoke/failures.mjs` 可验证报告能抓到故意触发的故障。

## 3. 只跑一部分

```bash
# 结构检查：每个源码文件都登记在架构文档里、前端模块都能被引用到、文件长度不超线、CSS 没有按 style 属性匹配的 :has()
node tools/check_structure.mjs

# 一个前端测试
node tests/combo_slots.mjs
node tests/tab_port.mjs
node tests/lora_nodes.mjs
node tests/third_party_loras.mjs

# 全部 Python 测试（便携版 ComfyUI 的写法；其他安装方式换成自己的 python）
../../../python_embeded/python.exe -B -m unittest discover -s tests -p "test_*.py"

# 一个 Python 测试文件
../../../python_embeded/python.exe -B -m unittest discover -s tests -p "test_model_download.py"
```

## 4. 写新测试

结果集成的浏览器回归测试是 `tests/ai_results.html`：验证图片上的工具（视频和临时文件没有）、真实参数对比的读取/应用/撤销、撤销按钮的遮罩层级、保存菜单，以及安全的画布前后值展示。只替换网络与宿主图边界，加载真实插件模块。通过时页面末尾显示 `ALL PASSED`；它需要单独用浏览器运行，不包含在下面的命令行测试里。

打开方式：在插件目录启动仅本机可访问的静态服务器
（`python -m http.server 8202 --bind 127.0.0.1`），用浏览器打开 `/tests/ai_results.html`。

同一静态服务器上的 `tests/ai_drafts.html` 验证面板重画时保留回答草稿的文字、焦点和选区。它加载实际组件，仅替换网络和宿主边界；页面应显示 `ALL PASSED`，不包含在一键命令中。

同一静态服务器上的 `tests/snapshot_bar.html` 验证存档条和存档页重画时控件都留在页面上（元素离开页面，按着的那一下就没有 click）、正在输入的次数不被清掉、一格不会串到别的存档、没变的图不重画、运行等得到刚改的次数、次数没存上时框里退回实际的次数、按着存档页的按钮时列表不动。它加载实际的存档条和存档页，只替换 ComfyUI 和存档接口；页面应显示 `ALL PASSED`，不包含在上面的一键命令中。

- 前端规则测试放 `tests/<名字>.mjs`，用 `node:assert`，直接导入 `web/modules/` 里的真实模块，只替换浏览器和 ComfyUI 这些外部部分。
- 后端测试放 `tests/test_<名字>.py`，用 `unittest`。文件一律建在 `tempfile` 的临时文件夹里，网络请求用 `unittest.mock` 换掉。
- 测试里不要写自己电脑上的真实路径、真实模型名或个人信息。
- 修 bug 时，先写一个能重现这个 bug 的测试。

---

## English summary

`tests/` holds the plugin's own tests: Python tests for the backend and `.mjs` tests for the browser-free frontend rules. They need the plugin inside a ComfyUI `custom_nodes` folder (the Python tests import ComfyUI's modules) and Node.js 18 or newer; no network, no GPU, and they only touch temporary folders.

Run everything from the plugin folder with `node tools/run_tests.mjs`: the structure check, every `tests/*.mjs`, then all Python tests with `$PYTHON`, the portable build's `python_embeded`, or `python`. Single parts: `node tools/check_structure.mjs`, `node tests/<name>.mjs`, `python -B -m unittest discover -s tests -p "test_*.py"`. New tests import the real modules and replace only outside systems; keep real paths and personal data out of them.

Pose regressions live in `tests/test_pose_presets.py`, `tests/test_pose_actions.py`, `tests/pose_geometry.mjs`, `tests/pose_body.mjs` (bone lengths while dragging, Even out), `tests/pose_build.mjs` (another build: pose and height kept, hands where they lay) and `tests/pose_silhouette.mjs` (the figure under a skeleton). The isolated browser also runs `tests/ui_smoke/poses.mjs` for editing, saving, docking, pointer placement and cancellation, drag/drop, undo, auto-wire refusal with zero or multiple samplers, MCP approval and image updates. `tests/ui_smoke/pose_wiring.mjs` uses synthetic weights and an Anima socket fixture in the disposable copy to test three wiring paths, LoRA preservation, undo and duplicate refusal without inference.

Before releases or after frontend UI changes, also run `node tools/ui_smoke.mjs --json` to run the isolated Chrome smoke check (on the working copy's plugin files, new ones not yet added to git included; one-line JSON output; a button it cannot press is reported as never shown, hidden by which element, or covered by what; from a git worktree it finds ComfyUI and the portable Python through the main checkout; `node tests/ui_smoke/failures.mjs` verifies fault capture).

模型资料回归覆盖 AIGC 页面、视频文件头、封面失败后保存文字，以及清除站点资料后保留用户层。当前节点回归覆盖多正向框、画布数值同步和连续应用的撤销回执。
