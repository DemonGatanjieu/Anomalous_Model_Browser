# 踩过的坑（Lessons）

反复出现的坑和严重故障。每条写清：现象、根因、怎么发现的、以后怎么做。

---

## 2026-12-26 · 读不了就当是空的，再整份写回去：设置、封面、备注会没

**现象**（自查发现，没有用户报过）：设置文件坏了以后随便存一项，密钥全没了；给模型改名碰上别的封面，改到一半停下，或者把别人的封面盖掉；C 站的名字只差大小写时，扫描把模型的唯一一份扔进回收站。

**根因**：三处是同一种写法。读的时候 `except (OSError, ValueError): data = {}`，写的时候整份替换，坏文件里的东西就没了。改名时一个一个改，只看了模型本身的新名字，没看封面和备注的；`os.replace` 又会不声不响地盖掉已有的文件。Windows 上 `os.path.exists("Cat")` 对 `cat` 也是真，内容当然也一样，于是被当成重复的。

**做法**：`atomic_write_json` 换掉一份不是自己写的文件前先读一遍，读不了就改名留着；设置只走 `config.change_settings`；改名只走 `model_sidecars.rename_model`：先看所有新名字，再动手，出错就全部放回。

**以后怎么做**
- “文件不存在”和“文件读不了”是两回事：前者可以当空的，后者不能写回去。
- 动用户文件用 `os.rename` 之前先看目标在不在，不用 `os.replace`；一次要动几个文件，先把几个目标都看完。
- 判断“同名文件已存在”时，先排除它就是自己（只差大小写、链接）。

## 2026-12-16 · Windows 目录联接下创建文件时系统内存持续上涨

给联接目录下的模型换封面时，测试曾卡住并耗尽系统内存。在受影响的 Windows 预览版上，沿联接路径独占创建新文件或目录会误报重名。换成真实目录就能成功。临时文件库把误报当作撞名，反复换名重试，系统非分页池随之上涨。

写入前先校验目标目录，再用 `file_creation.py` 在真实父目录下独占创建。只给真实撞名有限的重试机会。回归测试用桩模拟持续误报，再用隔离的真实联接验证换封面、保存资料和扫描。排查这类故障时用完整的临时目录路径，监控非分页池，异常增长就停止测试进程树，避免直接运行旧版的重试循环。

---

## 2026-11-28 · v1.64.3：示例工作流写死 Anima Tile 文件名，改名或镜像下载后误报缺失

**现象**：用户已经在 `models/controlnet` 放好了 `Anima Tile & Repair ControlNet-LLLite v2.0`，AMB 模型页甚至已经靠哈希识别出它的封面和信息，但工作流页「Anima-Tile 精修」「背景虚化，只重画人物」仍提示「缺 Anima Tile 模型（controlnet 文件夹）」。

**根因**：`api/block_models.json` 里早就登记了 `anima_tile_repair` 的精确字节大小和 SHA-256，但 `api/reference_blocks.py` 的 `_lllite(info, "tile")` 写死了只认 `animaTileRepair_v20.safetensors` 这一个文件名，`_installed()` 也只看了文件名或字节数没核 SHA-256。模型匹配没有接入 `model_identity.py` 的指纹体系。

**怎么发现的**：B 站用户私信反馈并附截图，对照 `reference_blocks._lllite` 源码查出硬编码文件名分支。

**以后怎么做**
- 做法积木和示例工作流查已知模型统一走 `api/model_match.py`：**先物理字节初筛 + 完整 SHA-256 核验**（复用 `get_metadata` / `known_hashes` / 内存缓存，且路由用 `asyncio.to_thread` 离开事件循环），未命中再走开放版本号 + `model_heads` 文件头校验兜底。
- 绝不再用单一文件名作为推荐模型或必备模型的唯一识别依据。

---

## 2026-11-17 · 1.64：隐私一览“挑哪些不藏”后，还要藏的词明文发给了 AI

**现象**：一段藏起来的提示词（"a, b, c"），只放开中间的 b，AI 之后在“用户改了提示词”这类文字里收到整段原文，a 和 c 也在里面。

**根因**：遮挡是按整段原文去文字里找、换成代号。页面把剩下的词拼成一段新的“a, c”去藏，可原文里根本没有“a, c”这几个字；旧代号又不再遮，于是原文哪里出现都原样发出。

**以后怎么做**
- 改“藏哪些”时，新藏的每一段都必须是原文里原样存在的一段（`split_prompt` 的 `parts` 要拼回原文，服务端核对）；原文再出现时换成“代号, 放开的词, 代号”的样子（`sealed_views`）。
- 隐私相关的改动，测试里要放一句“原文出现在普通文字里”的情况，核对发给 AI 的结果里没有该藏的词。

---

## 2026-11-16 · v1.63.3：C 站按指纹给了别人的模型页

**现象**：用户的 Flux.2 VAE（`flux2-vae.safetensors`）在 AMB 里显示成别人的模型（“MageTrail … Based on MageFlow”），按底模整理时被挪进 `vae/MageFlow`。

**根因**：C 站的按指纹查询返回了一个版本，但这个版本的文件列表里没有这个指纹（作者大概挂过这个 VAE，后来删了，C 站的指纹索引还指着它）。导入时的查询（`download_sources._pick_civitai_file`）一直会核对文件列表，扫描（`scraper.ask_civitai`）没有核对，照单全收。

**以后怎么做**
- 按指纹从 C 站拿到的记录，先看它的文件列表里有没有这个指纹（`model_identity.lists_file`），没有就当没找到。同一件事的两条路（导入、扫描）要用同一条规则。
- 拿外部资料去挪用户的文件之前，先确认资料确实是这个文件的；VAE、文本编码器这类各家共用的部件尤其容易被挂在别人的页面上。

---

## 2026-11-16 · v1.63.3：ComfyUI 更新后，主题跟随认错了深浅色

**现象**：主题选"跟随 ComfyUI"，ComfyUI 是深色，AMB 却是浅色。用户更新 ComfyUI 后出现。

**根因**：ComfyUI 前端 1.59 起不再在 `<html>` 上加 `dark-theme`，改成在 `<html>` 的 style 里写 `color-scheme`。AMB 只认旧类名。同一版里 ComfyUI 的对话框也不再是 `.p-dialog-mask`（v1.63.2 修的 Esc 问题）。

**以后怎么做**
- 读 ComfyUI 的状态时，不要只靠它某一版的类名：新旧标记都认（`comfy_palette.js`），能用 `role`、`color-scheme` 这类标准写法的就用标准写法。
- 用户说"更新了 ComfyUI 之后"，先在测试 ComfyUI 上看它现在往页面上放了什么，再看代码。

---

## 2026-11-16 · v1.63.2：AMB 挡住了 ComfyUI 的提示，Ctrl+Enter 在 AMB 里也出图

**现象**：AMB 开着时，ComfyUI 的报错提示（层级 9999）和对话框（1700）被 AMB 的窗口（10000）挡住；一次 Esc 悄悄取消了看不见的对话框，又关掉了 AMB。在 AMB 的输入框里按 Ctrl+Enter，ComfyUI 同时出图。用新装的网页开发指南查前端时发现，在测试 ComfyUI 上实测确认。

**根因**：层级是各文件自己写的数字（1000 到 999 万）；ComfyUI 新版的对话框不再是 `.p-dialog-mask`，Esc 的检查没认出来；ComfyUI 在 window 上监听快捷键，Ctrl+Enter 在输入框里也算。

**以后怎么做**
- 层级只用 `styles/56-layers.css` 的表（`--amb-z-window` / `popup` / `top`，加减几位）；AMB 的任何一层都低于 ComfyUI 的对话框层 1700。`tests/css_scope.mjs` 会查出 1700 以上的数字（样式和 JS 都查，包括 `XX_Z_INDEX` 这类常量）。
- 认 ComfyUI 的对话框按 `role="dialog"`，不按某一版的类名。判断"是不是 AMB 的元素"不能用 `closest('[class*="anomalous-"]')`：`<html>` 和 `<body>` 上也有 anomalous- 类名，ComfyUI 的元素也会被算进来（`ui_key_guard.js` 的 `inOurWindow`）。
- 按键要看事件发生那一刻的路径（`composedPath()`）：AMB 的框按 Ctrl+Enter 时已经关掉，等事件传到 document，元素已经不在页面里了。
- 悬停提示不要画在元素里面（`::after`）：外层只要有一个裁边的框（卡片、面板的 overflow: hidden），提示就会被切掉；而且它会占用元素自己的 `::after`（AI 图标上的小绿点被设成透明，一直看不见）。提示用页面上单独的一个气泡（`ui_tooltip.js`），按元素位置摆放。

---

## 2026-11-16 · v1.63.1：样式管到了整个页面，弄坏别的插件

**现象**：GitHub 议题 #28：装了 AMB 后，别的插件（报告里是 comfyui-model-resolver）的图标排布乱了、角标不见了；在 ComfyUI 里按住按钮，按钮上的图标会消失。

**根因**：`web/styles.css` 装进的是 ComfyUI 的整个页面，几条规则没写 AMB 的名字：`[data-tooltip]`（悬停提示，把任何带这个常见属性的元素改成相对定位，还占用它的 `::before`、`::after`）、`button:active::before/::after`、“减少动画”里的 `*`，以及深渊绯红主题直接在 `<html>` 上改 `--bg-color`、`--p-primary-color` 这些 ComfyUI 自己的变量。

**以后怎么做**
- 每条样式都要落在 AMB 自己的元素上：选择器里写 AMB 的类名、id 或 `data-amb-*` 属性；`:not(.anomalous-…)` 不算。通用的属性名（`data-tooltip`）和元素名（`button`、`*`）不要单独写。
- `<html>` 和 `:root` 上只放 `--amb-`、`--anomalous-` 开头的变量；要改 ComfyUI 的变量，放到 AMB 自己的窗口上（`#anomalous-modal`、`body > [id^="anomalous-"]` 等）。
- `tests/css_scope.mjs` 会查出以上几种写法。

---

## 2026-09-26 · v1.57.2：一条 `:has()` 样式让拖动画布掉帧（严重）

**现象**：B 站用户反馈装了插件后拖动工作流 10% low 只有二十几帧；和 ComfyUI Prompt Assistant 一起装时，大工作流只剩个位数帧甚至卡死。插件界面关着也一样。

**根因**：`web/styles/01-shell-tools.css`（b6acd09，2026-09-19，进了 v1.57 / v1.57.1）

```css
body:has(#anomalous-toolbox-modal[style*="display: flex"]) #anomalous-sidebar-tooltip-bubble, …
```

`:has()` 里放属性选择器（这里是 `[style*=…]`），浏览器在页面上任何元素的该属性变化时，都要重新判断 `body:has(...)`。ComfyUI 平移、缩放画布时每一帧都在改每个 DOM 控件（文本框）的 `style`，于是每帧都要付出和页面元素数量成正比的样式计算。Prompt Assistant 给每个文本框加一组按钮，页面元素多十几倍，开销跟着放大。两个插件本身没有冲突。

**实测**（真 ComfyUI 前端 1.53.6 + Chromium，300 节点工作流平移 120 帧，样式重算合计）：

| 情况 | 修复前 | 修复后 |
| --- | --- | --- |
| 不装插件 | 60 ms | — |
| 只装 AMB | 690 ms | 63 ms |
| AMB + Prompt Assistant | 2300 ms（约 19 ms/帧，超过 60 帧的一整帧） | 86 ms |
| 只装 Prompt Assistant | 80 ms | — |

逐条删规则二分：只删掉这 7 条 `:has()` 就回到基线，其中罪魁是带 `[style*=…]` 的那条；`button:has(.x)` 等其他 `:has` 测不出开销。

**修复**：删掉这条规则。它是多余的：工具箱和设置窗口打开前都会调用 `hideTooltipImmediately()`，`showSharedTooltip` 在窗口开着时也会拒绝显示。

**以后怎么做**
- 不要用 `:has()` 或 `[style*="display: …"]` 去判断界面开关状态。要表示“开着”，由 JS 加减一个 class（作用在自己的容器上），或者直接在 JS 里处理。
- 全局生效的昂贵选择器（`body:has`、`html:has`、`*`、未限定作用域的 `button`、`textarea`）会作用在 ComfyUI 的每一帧上。新增前先问：它会不会在画布拖动时被反复判断？
- 性能问题要实测，别只看代码猜：
  - 装一个真的 ComfyUI（`--cpu` 即可），用 Playwright 在空白处拖动画布；
  - 用 CDP 的 `Performance.getMetrics` 比较 `RecalcStyleDuration`；
  - 再在页面里删掉可疑规则做二分（遍历 `document.styleSheets`，对插件自己的样式表 `deleteRule`）。
  - 没有显卡时总帧时间不准，但样式计算的倍数可信。

---

## 2026-09-26 · 修复只在本机 main，发布版没带上

**现象**：素材库“选中节点时卡片错位”（应用按钮重复、图标重复成 ⚡ ⚡、标签日期挤在一起）的修复 01fc925、9e761d0 早在 9 月 24 日就做了，但只进了 `feature/audio-engines`（通过“Merge main … into feature”）。GitHub 上的 `main` 并没有，发布版 v1.57.1 的用户一直带着这个问题。

**根因**：修复提交在本机 main 上，只把 main 合进了 feature，本机 main 从未推送。

**以后怎么做**
- 发布或回答“修了没有”之前，用 `git branch -r --contains <提交>` 确认修复在远端的哪个分支，别只看本机。
- 本机 main 有未推送提交时，先推送或说明，再做合并。
- 这次已把两个提交 cherry-pick 进远端 main（e1ac84f、4e8603b），随 v1.57.2 发布。

---

## 2026-09-26 · 发布热修复的检查项

- 改了 CSS 或 JS，要同步改缓存参数：`web/styles.css` 里对应的 `@import …?v=`、`browser_entry.js` 的 `styles.css?v=`、`main.js` 引用 `browser_entry.js` 的 `?v=`。不然用户刷新后浏览器可能还用旧文件。feature 分支已去掉部分 `?v=`，合并时以各分支现状为准。
- `CHANGELOG.md` 是 CRLF、LF 混合换行。用脚本编辑时按原字节读写（`newline=''`），否则整份文件都会显示成改动。
- 云端会话能推分支，推不了标签，GitHub 工具也不能创建 Release。发布要在网页上完成：Draft a new release → 填新标签 → Target 选 `main` 并核对提交号 → 粘贴说明 → Publish。插件的版本面板只列正式 Release，用 ComfyUI Manager 更新的用户则直接拉 main 最新提交。

---

## 2026-09-27 · 拆文件漏了 import，保存工作流在发布版里整个坏掉

**现象**：v1.57 到 v1.57.2，工作流页“保存当前工作流”只要工作流里有模型加载器就提示“保存工作流配方失败”。B 站用户反馈“就没成功过”。素材库走的是另一条路，所以能存。

**根因**：`refactor(recipes): separate schema images and storage`（6ad975c）把函数搬进 `recipe_images.py`，但它调用的 `_resolve_exact_model_reference` 和 `hashlib` 留在了旧文件里。同一轮拆分还让 `media_routes.py` 少了 `time`、`tempfile`：卡片缩略图出错后被 `except Exception` 吞掉，静默退回原图。另外 `model_metadata.py` 少了 `_resolve_paths_to_model_info_sync`。Python 只在那一行真正执行时才报 NameError，导入和其他测试都通过。唯一的保存测试关掉了模型预览快照，正好绕开了出错的那一行。

**以后怎么做**
- 拆模块后跑 `tests/test_backend_names.py`：后端文件读到却从没绑定的名字，它都会列出来。
- 行为测试要走默认路径。`recipe_payload` 默认关着快照，新测试 `test_saving_with_preview_snapshots_captures_the_model_cover` 专门走默认的“开着快照”。
- 真实按钮至少点一次：在隔离的 ComfyUI 里点“保存当前工作流”，一眼就能看出问题。

---

## 2026-10-12 · 页面往下滚后，点“返回”点到了下面的模型（第二次）

**现象**：从画布节点存的搭配（节点搭配），页面往下滚一点后，点“‹ 全部搭配”打开的是被滚到标题下面的模型封面。普通搭配和搭配列表没事。

**根因**：和 2026-10-09 修过的是同一个 Chrome 行为：滚动框里有 `overflow: hidden` 的元素（这里是模型封面的圆角框）或 `content-visibility: auto` 时，滚出可见区域的部分在点击判断里仍算“在那里”，盖住了上面的标题按钮。上次只给当时有问题的两个滚动框加了 `clip-path: inset(0)`，之后新做的节点搭配页面又放进了带圆角封面的行。

**怎么发现的**：在隔离的 ComfyUI 里把节点存成搭配，把编辑区分 12 步滚到底，每一步用 `document.elementFromPoint` 取标题里每个按钮中心点的元素，看是不是按钮自己；滚到 140px 起就变成了封面 `IMG`。

**以后怎么做**
- 标题、标签栏下面的滚动框一律加 `clip-path: inset(0)`（它对点击判断也生效）。`overflow` 本身裁不住这种情况。
- 新页面或新内容放进滚动框后，用上面的办法扫一遍：每个滚动框分步滚到底，检查每个可见按钮都能拿到自己的点击。
- 2026-11-03 第三次：当前节点 →「查看全部」打开的历史生成图库，滚下去后点“关闭图库”点到了图片。它的样式写在代码里（`ui_gallery.js`），搜 CSS 找不到，所以上次没扫到。现在它和模型选择器的卡片区都加了 `clip-path: inset(0)`；扫的时候连写在代码里的滚动框一起扫（在页面上找 `overflow-y` 是 auto 或 scroll 的元素，不只搜 CSS 文件）。
- 2026-12-07 第四次：工作流页（贴边时）往下翻，点标题栏的贴边按钮打开了被翻上去的工作流。逐个补靠人记，记不住：当时 111 个滚动框只有 4 个有。这次一次补齐，并交给结构检查（`tools/check_structure.mjs` 第 6 条）：CSS 里每条让元素滚动的规则、代码里每处设 `overflow` 为 auto/scroll 的地方，同一处必须有 `clip-path: inset(0)`；盒子自己有阴影或描边的用 `contain: paint`（`clip-path` 会把它自己的阴影一起裁掉）；里面没有子元素可漏的（textarea）写注释 `scroll-clip: none` 说明。弹出层要挂在 `document.body` 上，挂在滚动框里会被裁住。

---

## 2026-10-08 · ComfyUI-Manager 审核 Anomalous_TTS：三类安全口子

**现象**：Anomalous_TTS 申请收录进 ComfyUI-Manager（Comfy-Org/ComfyUI-Manager#3342），维护者两轮审核退回，先后指出：

1. **下载来的东西被当代码执行**：中文多音字模型从个人 ModelScope 账号的 `master` 下载，不核对指纹，解压后执行包里的 `config.py`；英文词典读 pickle。而网页请求还能改“去哪个文件夹找这些文件”，等于网页能决定运行什么代码。
2. **网页请求决定删改哪里**：`POST /anomalous_tts/storage` 从请求里取新的存放位置，跨盘移动后对旧位置 `rmtree`。只检查“是不是本机请求”不够：本机网页也不该决定在哪里建、删文件夹。
3. **按请求里的路径读任意文件**：导入预览、导入检查会返回请求点名的任何文件内容。

**根因**：这些接口最初是为了方便（在界面里选文件夹、试听本机音频、一键挪角色），没有把“网页请求是不可信的输入”当成前提；“只接受本机请求”被当成了足够的保护。

**怎么改的**（接口版本 13）：配置文件当数据解析，词典从文本建，不读写 pickle，测试拦住 `pickle.load` / `exec_module` / `eval(`；下载锁定版本并先核对 SHA-256 再解压；存放位置、角色文件夹、底模来源只从用户手写的设置文件读；导入只收上传的文件，没有接口再接受本机路径。

**以后怎么做**
- 两个仓库的规范都写了安全底线（本仓库 AGENTS.md 第 5 节“安全底线”，Anomalous_TTS 的 ARCHITECTURE.md“不能破的规矩”）。新接口按它写，审查时逐条对照。
- 本仓库的现状（2026-10-09 统计）：55 个会写文件的接口，只有 MCP、模型导入、整理三处检查了本机请求；删除模型、改模型信息、开始下载、导入备份等在 `--listen` 时局域网里的其他设备也能调用。没有执行下载内容、pickle、eval 的代码。2026-10-12 的 v1.58.1 一次补齐：`api/local_guard.py` 一个中间件把关 `/anomalous/` 下所有会改东西的请求，只接受本机（见 backend.md“Requests from other devices”）。

---

## 2026-10-13 · v1.58.0–v1.58.2：同一种 `:has()` 又掉帧（第二次）

**现象**：#22（Lindemellis）：216 个节点的工作流，开着 Prompt Assistant 时一次画布重绘 465–770 ms，拖动只有 2–3 帧。只删掉一条规则就回到 53 ms。

**根因**：图标栏（46facb9，2026-09-29，随 v1.58.0 发布）在 `web/styles/15-shell-rail.css` 里又写了

```css
#anomalous-container.anomalous-has-rail:has(> .anomalous-nb-modal[style*="display: flex"]) #anomalous-sidebar-wrapper
```

和上面 v1.57.2 那条是同一种写法：`:has()` 里按 `style` 属性匹配。v1.57.2 修好三天后就写回来了，因为经验只写在这份文档里，没有东西拦着；当时的性能实测也只跑了 main 和音频分支，没跑图标栏所在的分支。

**修复**：工作区开没开由 JS 在容器上加减 `anomalous-workspace-open`，CSS 只看这个 class（#22 的修复）。

**以后怎么做**
- `node tools/check_structure.mjs` 现在会拒绝 `:has()` 里出现 `[style…]`，报出文件和行号。
- 同一个坑第二次出现，就把它做成检查，不再只补一段经验。

## 2026-10-29 · 一张 2.7 亿像素的图让图库卡死

**现象**：AI 把 5120×3328 的图再放大 4 倍，存成 20480×13312、324 MB 的 PNG。之后 AMB 图库一翻到它就很卡，AI 工作台里也一样。

**根因**：Pillow 默认拒绝打开超过约 1.79 亿像素的图（防“解压炸弹”）。缩略图生成用 `except Exception: return source_path` 兜底，失败时把原图当缩略图发给浏览器；浏览器每次都要下载 324 MB、解开 2.7 亿像素。看大图、AI 时间线放大、图片详情读参数也都直接拿原图。

**怎么发现的**：用户说图库“真的卡”，按文件大小找到这张图，在 ComfyUI 的 Python 里打开它，报 DecompressionBombError。

**以后怎么做**
- 缩略图失败的兜底只能是“小文件原样”或占位图，永远不是大原图（`media_routes.ORIGINAL_CARD_BYTES`）。
- 超过 Pillow 上限的图在子进程里缩（`huge_picture.py`），内存用完就还，ComfyUI 进程不碰它。
- 要比缩略图大的地方用 `/anomalous/output_preview`，不用 `/view` 原图；只有用户点“打开原图”才给原图。

## 2026-10-29 · 为一个小函数引出循环导入，AMB 整个页面加载失败

**现象**：隔离的 ComfyUI 上 AMB 没有加载，`window.anomalousBrowserInstance` 不存在，AI 的每个画布操作都报“页面没有及时回应”。控制台：`Cannot access 'marker' before initialization`。

**根因**：看大图的模块 `ui_gallery_viewer.js` 为了 `formatSize` 去导入 `ui_model_download.js`，后者经设置页、`browser.js`、导航一路导回 `ui_ai_workbench.js`；而 `ui_ai_images.js → ui_gallery_detail.js → ui_gallery_viewer.js` 又在这条链的开头。于是 `ui_ai_workbench.js` 在模块顶层调用 `setMarker` 时，`ui_ai_images.js` 还没执行完。结构检查和测试都只看语法和单个模块，抓不到。8197 上看过的页面恰好没触发这个加载顺序。

**以后怎么做**
- 底层模块（看图、卡片、纯函数）只从同样底层的模块取工具函数，不从“页面”模块（下载、设置、浏览器主对象）取，哪怕只是一个小函数；需要就挪到没有导入的小文件里（`file_size.js`）。
- 改了导入关系，在真的 ComfyUI 页面上确认 `window.anomalousBrowserInstance` 存在、控制台没有 `before initialization`，再提交。

## 2026-11-05 · 偶尔打开 ComfyUI，AMB 整个不见了

**现象**：没有悬浮按钮，没有窗口，控制台里是几十条 `Cannot access 'shared' before initialization`；刷新一下又好了。大约十几次加载碰到一次。

**原因**：ComfyUI 把 `web/` 下每个 .js 都当成扩展，同时各自导入一遍，谁先跑完全看网络。AMB 的模块有一个很大的循环导入，`ui_ai_workbench.js` 加载时就要写 `ui_ai_results.js` 里的 `const shared`。从 `main.js` 进来顺序是对的；碰巧先从 `ui_ai_results.js` 或 `ui_ai_step_body.js` 进来，`shared` 还没初始化，这个模块就报错，而且错误会被缓存，整个 AMB 跟着起不来。

**做法**：`shared` 搬进不导入任何东西的 `ui_ai_shared.js`。`tests/module_cycles.mjs` 查“加载时就读同一个循环里的 const”，这种写法以后过不了测试。

**以后**：会在加载时用到的值，放在循环外面的模块里。别只从 `main.js` 想加载顺序。要逐个模块验证，在浏览器里给每个模块开一个 iframe 单独 import。

## 2026-11-05 · 存档条和存档页的按钮第一下没反应

**现象**：在提示词框打完字直接点条上的 +，什么都没存，再点一下才存上；先点一下画布空白处就没事。改完次数直接点运行也一样。运行途中，正在输入的次数会被清掉。

**根因**：`draw` 每次都把整行换成新元素，而按下和松开之间元素离开了页面，浏览器就不发 click。这段时间里能触发重画的有三样：ComfyUI 到 `window` 的 mouseup 才发现文本框的改动并发 `graphChanged`（不是失焦时的 `change`，打字时它也不看）；保存次数的请求十几毫秒就回来；运行结束的 `status`。

**做法**：`ui_dom.js` 的 `settle` 在已有元素上更新，一格只留给同一个存档，正在输入的框不动。图片行自己填内容，图没变就原样留着。元素留着还不够：新图排第一，整行右移，松手时鼠标下已经是另一张图，也不会有 click。所以按在存档页的按钮上时列表不动，这期间来的内容等松手、click 发完再画（`holdStill`）。

**以后怎么做**
- 用户可能正按着或正输入的控件，不要在异步事件里整块重建。
- 处理函数搬到留下的元素上后，要用事件上的元素，不能用闭包里新建的那个；存着元素的字段（`part.line`）也要重新取。第一版漏了这点，存下的次数全是 1，只查“点击到了”的测试还是全过：要查结果存对了。
- 这类问题要用真鼠标、按住约 90 毫秒来测，`element.click()` 测不出来。

## 2026-11-04 · 存档跑出来全是画布上的内容

**现象**：两个存档跑 3 + 1 次，只出了一轮图。四次提交一模一样，第二个存档的改动和新种子都没进去，后三次全走缓存；运行前的检查查的也是画布。

**根因**：ComfyUI-Manager 把 `app.graphToPrompt` 包了一层，调用原函数时不带参数，传进去的离屏图被丢掉，ComfyUI 就用默认的画布。测试环境没装 Manager，所以当时没测出来。

**以后怎么做**
- 往 ComfyUI 的公共方法传参数前，先想到别的插件可能包过它；能从结果核对的就核对（`snapshot_plan.compiled` 看返回的 `workflow.id`）。
- 依赖 `app`、`api` 上这类方法的功能，验证时要带上 Manager 这样的常见包装；测试环境没有，就在页面上照它的写法包一层。

## 2026-11-20 · 打开 AI 工作台时 ComfyUI 卡一下

**现象**：用户说 AI 工作台刚打开时有时未响应、卡顿。测试环境（只装 AMB）里量不出来。

**根因**：工作台要“做法”能不能用、AI 要搭节点时，`mcp_canvas_edit.object_info` 在工作线程里向 ComfyUI 自己发 `GET /object_info`。ComfyUI 这个接口在事件循环里把每个节点的定义挨个算一遍（`node_info`），节点包一多要一两秒，这段时间整个 ComfyUI 都不响应（排队、进度、别的页面请求都等着），每两分钟缓存过期还会再来一次。另外，打开一个任务（读它的模型文件、核对图片还在不在）和素材清单（几千个模型）的 JSON 也是在事件循环里读写的。

**做法**：节点清单改成在工作线程里直接调用 ComfyUI 自己的 `node_info`（从它 `/object_info` 路由的闭包里取，取不到才退回请求接口），结果用 JSON 过一遍，和页面读到的一样（列表不是元组）。打开任务和素材清单改成在线程里读完、写成 JSON 文本再回给页面。

**以后怎么做**
- 不要从插件里用 HTTP 去请求 ComfyUI 自己的重接口（`/object_info` 这类）：它们跑在事件循环上，请求一次就卡住整个 ComfyUI。要它的数据，在工作线程里调用它背后的函数。
- 插件自己的接口里，读文件、读很多模型、写几 MB 的 JSON，都放进 `asyncio.to_thread`，`web.json_response` 也会在事件循环里序列化。
- 测试环境只装了 AMB，节点和模型都少，卡顿量不出来；这类问题按代码找“谁在事件循环上干重活”。

## 2026-12-01 · 副驾驶宽窗里点 × 关不掉，开桌面小窗时大窗还在

**现象**：副驾驶展开宽窗后，点右上角 × 没反应；点「桌面小窗」时小窗出来了，大窗却还在，两个窗口叠在一起。贴边时都正常。

**根因**：关掉副驾驶就是给它加上 `hidden`，靠 `.anomalous-copilot[hidden] { display: none; }` 藏起来。宽窗改成左右两块时加了 `.anomalous-copilot.is-wide:not(.is-full) { display: grid; }`，这条选择器更具体，`display: grid` 压过了 `display: none`，于是标成了隐藏却照样显示。

**做法**：宽窗那条规则加上 `:not([hidden])`。

**以后怎么做**
- 给一个会被 `hidden` 藏起来的东西写 `display`（flex、grid、block）时，只要选择器比它的 `[hidden]` 那条更具体，就加 `:not([hidden])`，或者把 `display` 写在它的子元素上。
- 改了布局，顺手点一遍关闭、收起这些“让它消失”的按钮：只看展开后的样子发现不了。

## 2026-12-02 · 在提示词的翻译菜单里按 Esc，整个 AMB 窗口一起关了

**现象**：提示词页的「翻译」菜单开着时按 Esc，菜单关了，AMB 窗口也跟着关了；停在画布旁的提示词栏也一样，菜单和整栏一起没了。

**根因**：菜单用的是浏览器的弹出层（popover），它自己会在 Esc 时关上，但这个按键照样传给页面。AMB 窗口的 Esc（`ui_browser_navigation.js` `bindBrowserEscape`）挂在 window 的捕获阶段、开机就注册，比菜单打开时才加的监听先听到；提示词栏的 Esc 也会听到。

**做法**：菜单带上 `data-anomalous-escape`（窗口的 Esc 看到有这样的东西开着就不动），菜单开着时再在 window 捕获阶段挂一个 Esc：关菜单并 `stopImmediatePropagation()`，提示词栏就听不到了。

**以后怎么做**
- AMB 窗口和提示词栏里新做的菜单、小弹层，开着时给它加 `data-anomalous-escape`，自己处理 Esc 并拦住，别让外层一起关。
- 改了弹层，按一次 Esc 看外面的窗口还在不在：只用鼠标点开、点关是看不出来的。

## 2026-12-05 · 接好的姿势图，刷新后 ComfyUI 说“缺少媒体文件”

**现象**：标准姿势接到画布后能正常出图，但刷新页面后，ComfyUI 右上角提示「缺少媒体输入」，加载图像节点被标成缺图；AI 读到画布报错，也告诉用户“缺一张输入图”。

**根因**：ComfyUI 的加载图像下拉框只列 input 文件夹最上层的图片（`nodes.py` 的 `LoadImage` 用 `os.listdir`），页面把下拉框里没有的值当成缺失。姿势图原先存在 `input/amb_poses/` 子文件夹里，永远不在列表里。运行时 ComfyUI 查的是文件本身，所以出图不受影响，只是误报。

**做法**：姿势图改存 input 最上层，名字是 `amb_pose_<指纹>.png`（`pose_render.PREFIX`）。值里也不再带 ` [input]` 标记：带标记的值不在下拉列表里也能放上画布，画布就不会去重读列表，页面开着时新出的图照样被标成缺图（第二轮考试才发现）。v1.69 起，自动接线、单独放入或替换 LoadImage 时，`canvas_build.js` 的 `renderedPoseWidget` 会把渲染返回的文件名直接加入该节点的图片选项，避免刷新全画布的下拉列表。

**以后怎么做**
- 要放进加载图像节点的图，存在 input 最上层；子文件夹只放不会接到画布上的东西（比如导入骨架时的原图）。
- 往画布放了图之后，不刷新、刷新各看一次缺图状态：页面开着时新出的图和刷新后的图，各有各的坑。

## 2026-12-26 · 离开了模型详情，视频封面还在响

**现象**：模型详情里的视频封面带着声音。点「查看全部」、「编辑资料」，或者从左边去图库、主页，详情已经看不见了，声音还在；编辑时后面和编辑窗口里两个视频一起播。当前节点的封面自己播，没有暂停。

**根因**：离开一页只是 `display: none`，盖一个窗口更是什么都没动。这两件事都不会让 `<video>` 停下。原来只有“关掉整个窗口”和“从详情按返回”两条路写了暂停，别的路每加一条就漏一条。

**做法**：不再由每条离开的路自己记得暂停。`ui_video_rest.js` 看着：页面藏起来时（IntersectionObserver）和上面盖了窗口时（`coverPages`）停，回来接着播；用户自己暂停的不动。

**以后怎么做**
- 新做的会盖住整屏的窗口，打开时叫 `coverPages(它)`，关掉时叫 `uncoverPages(它)`；暂时让开的（大图里点进模型）也要叫。
- 会自己播的视频，都要有看得见的暂停；封面用 `mountCover` 的 `player`，不要自己写 `autoplay`。
- 查这种问题看不出来，要列：`[...document.querySelectorAll('video')].filter(v => !v.paused)`，每换一页列一次。
- `media.load()` 会把还没发出的 `pause` 事件一起清掉：按钮的样子跟着事件变的，要再听一个 `emptied`。
