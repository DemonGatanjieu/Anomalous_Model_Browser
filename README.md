<div align="center">

# Anomalous Model Browser

**Your local creative studio & asset manager inside ComfyUI.**  
*Zero custom nodes. Turn messy model folders, past outputs, character sheets, and workflows into a searchable, ready-to-draw workspace.*

**装在 ComfyUI 里的本地素材管家与创作工作台。**  
*零自定义节点，把散落的模型、过往好图、角色设定与工作流管得明明白白；不想连线也能写一句直接出图。*

[![ComfyUI Manager](https://img.shields.io/badge/ComfyUI-Manager-green?style=flat-square)](https://github.com/ltdrdata/ComfyUI-Manager)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![Changelog](https://img.shields.io/badge/What's_new-v1.71.1_·_更新日志-blue?style=flat-square)](CHANGELOG.md)
[![Bilibili](https://img.shields.io/badge/Bilibili-视频演示-00A1D6?style=flat-square&logo=bilibili&logoColor=white)](https://www.bilibili.com/video/BV1boHx61Enc/)
[![Reddit](https://img.shields.io/badge/Reddit-r%2Fcomfyui-FF4500?style=flat-square&logo=reddit&logoColor=white)](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/)

[**English**](#english) · [**中文**](#中文)

<sub>Installed but can't find it? <a href="#where-en">Start here</a> · 装好了找不到入口？<a href="#where-zh">看这里</a></sub>

</div>

---

<h2 id="english">English</h2>

<p align="center"><img src="docs/images/en-models.webp" width="880" alt="The Models page: covers, real names, folded versions, base model filters and subfolder tree"></p>

- **Zero custom nodes, zero lock-in.** Everything uses native ComfyUI nodes; exported PNGs and workflows open cleanly anywhere. Remove the plugin and nothing breaks.
- **100% local, 0 VRAM overhead.** Uses no GPU memory, needs no cloud account, and never phones home in the background. Browsing models and gallery works offline.
- **Every change logged & undoable.** Auto-restores and optional AI edits are written down in Activity with one-click **Undo**.

### 📦 Install

1. In **ComfyUI Manager**, search `Anomalous Model Browser`, install it, and restart ComfyUI.
2. <a id="where-en"></a>Click the small **cube** at the top left of the canvas, or press **Shift + B**. ([Can't find it?](docs/guides/handbook.en.md#install-and-find-it-afterwards))
3. On **Home**, follow the 5-step **Getting started** checklist to your first picture.

<details>
<summary>Installing without Manager</summary>

```bash
cd custom_nodes
git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
```

Then restart ComfyUI. No extra Python packages are needed.

</details>

### ✨ Why creators keep it open

#### 1. Turn `download (3)` into real names & end missing-model red boxes
Press **Scan** once: each file is matched by SHA-256 fingerprint for its real title, cover, trigger words, and base model. Multiple versions of one model fold into a single card, and dropping a new model file onto the page sorts it into the right folder automatically. Renamed or moved a model later? **Model Check** matches the fingerprint, puts it back as the workflow opens, and finds downloads for what is truly missing — never silently swapping a look-alike by name alone. [How it decides](docs/guides/model-check-rules.en.md)

<p align="center"><img src="docs/images/en-model-check.webp" width="820" alt="Model Check matching two renamed models by SHA-256 fingerprint and listing one missing model to download"></p>

#### 2. "How did I make this picture?" Search, inspect, drag back
Search your entire `output` folder by prompt words, checkpoint, LoRA, seed, or model hash. Open any image to inspect full settings and fingerprint-checked models, or drag it straight onto the canvas to restore the exact workflow. Sharing your screen or recording a demo? Flip the top-bar shield to **Green** to hide unconfirmed or sensitive items in one click.

<p align="center"><img src="docs/images/en-gallery.webp" width="820" alt="The Gallery with diverse outputs and the right-hand parameter and fingerprint inspector open"></p>

#### 3. No more walls of commas: tags, meanings & Tab wiring
Dock **Prompt Studio** beside the canvas to turn raw prompt text into draggable tag pills with bilingual meanings underneath, click to adjust weights, type in your own language for instant English tags, and drop in LoRA trigger words with one click. Three time-savers come built in:
- **Home one-sentence Draw it**: write a sentence in any language and generate straight away—no wiring required.
- **Job sheet**: run a series of frames (like a comic strip) on a copy of one canvas and come back to results grouped by frame.
- **Tab wiring**: click the last node and press **Tab** to preview and snap in the next likely node or your saved combos.

<p align="center"><img src="docs/images/en-prompt-studio.webp" width="820" alt="Prompt Studio docked beside the canvas with tag pills, bilingual meanings underneath, and grouped LoRA trigger words"></p>

#### 4. Keep what works: Characters (beta), Compare, Combos & Saves
Turn winning setups into reusable assets instead of losing them in old tabs:
- **Characters (beta)**: a Character Bible with bio, core prompt, dedicated LoRAs plus pitfall notes (e.g. max safe weight), and **Outfits / Poses / Styles / Scenes** tabs. Click **Put on canvas** or **Hand to AI** when you are ready.
- **Workflows & Compare**: save workflows with presets and test changes side by side from the exact same seed.
- **Combos**: save a cluster of nodes or a model + LoRA + prompt setup and drop it wired anywhere.
- **Canvas Saves**: snapshot iterations on one tab, jump back instantly (previews included), and run them all for comparison.

<p align="center"><img src="docs/images/en-characters.webp" width="820" alt="Characters (beta) showing a character bible with bio, core prompt chips, LoRA pitfall notes, and outfit/pose/style tabs"></p>

#### 5. Connect your own AI (optional — AMB keeps the rules)
Nothing above needs an AI. If you use Claude, Cursor, Antigravity, or any MCP client, connect it locally and direct your own ComfyUI in plain words while watching it work.

- **Copy tab by default**: your open workflow stays untouched unless you say otherwise, and every change can be undone.
- **Ask first permissions**: decide what the AI may do alone (canvas edits, GPU runs, downloads, file moves) and what requires approval.
- **Privacy codes**: when enabled, prompts, pictures, and model/workflow names are replaced with codes (`[P1]`, `[img1]`, `[M1]`) before leaving your PC.
- **Transparent advice cards**: see the exact tested workflows and advice cards the AI relied on—click any card to read it yourself.
- **Pick from drafts**: when words fall short, let the AI sketch 4 drafts side by side first so you pick the shot before the full render.

<p align="center"><img src="docs/images/en-ai-workbench.webp" width="820" alt="The AI co-pilot beside the canvas showing four distinct drafts to choose from"></p>

<sub>Beta: the AI can also build 3D shots first with the free, optional [Anomalous Stage](https://github.com/DemonGatanjieu/Anomalous_Stage).</sub>

### 🧭 Where things are

| Page | What it is for |
| :--- | :--- |
| **Home** | Write a sentence and draw; everything you have gathered |
| **Models** | Find, sort, scan, and import models |
| **Gallery** | Search past outputs, inspect fingerprints, restore workflows |
| **Workflows** | Saved workflows, Characters, Combos, and Canvas Saves |
| **Prompts** | Tag pills, bilingual meanings, translations, and saved prompts |
| **Poses** | Skeletons, depth maps, and composition drafts |
| **AI** | Connect and supervise your own AI (optional) |

Every page is covered in the [handbook](docs/guides/handbook.en.md).

### 📖 More to read

- [Handbook](docs/guides/handbook.en.md): every page and feature
- [Connecting an AI app](docs/guides/mcp.md) · [Advice cards for the AI](docs/guides/cards.md)
- [On a cloud server](docs/guides/cloud-server.md) · [How Model Check decides](docs/guides/model-check-rules.en.md)
- [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): optional add-on that gives your characters a voice
- Videos (Chinese): [features](https://www.bilibili.com/video/BV1boHx61Enc/) · [voices](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
- [Reddit discussion](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/) · [What's new](CHANGELOG.md)

---

<h2 id="中文">中文</h2>

<p align="center"><img src="docs/images/models.webp" width="880" alt="模型页：封面、真名、折叠版本、底模筛选和子文件夹树"></p>

- **零自定义节点，随时能卸载。** 全是 ComfyUI 原生节点；导出的图片和工作流发给谁都能直接打开，卸载插件什么都不会坏。
- **100% 本地运行，0 显存占用。** 不占显卡显存、不用登录云账号、不会后台偷偷联网；日常逛模型库和图库断网照常用。
- **改过哪步都记着，一键撤销。** 自动换回模型和可选 AI 的每一步画布改动都记在 **记录** 里，随时一键 **撤销**。

### 📦 安装

1. 在 **ComfyUI Manager** 里搜 `Anomalous Model Browser`，安装，重启 ComfyUI。
2. <a id="where-zh"></a>点画布左上角的 **小立方体**，或者按 **Shift + B**。（[找不到入口？](docs/guides/handbook.md#安装和打开)）
3. 打开 **主页**，跟着 5 步 **起步清单** 就能出第一张图。

<details>
<summary>不用 Manager，手动装</summary>

```bash
cd custom_nodes
git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
```

然后重启 ComfyUI。不用另外装 Python 包。

</details>

### ✨ 它真正省掉你哪些麻烦

#### 1. 乱码模型一扫归位，打开工作流不再一片红框
点一次 **扫描**，每个模型按文件 SHA-256 指纹认领真名、封面、触发词和底模。同一模型的多个版本自动折成一张卡，新下的文件直接拖进页面就自动归进对的文件夹。以后模型改了名、挪了目录？**模型检查** 打开工作流时按指纹认回原文件自动换好，真缺的帮你找下载；只是名字一样的绝不瞎换。[它怎么判断](docs/guides/model-check-rules.md)

<p align="center"><img src="docs/images/model-check.webp" width="820" alt="模型检查：按 SHA-256 指纹自动认回两个改名模型，并列出真正缺失的模型待下载"></p>

#### 2. “这张图当时怎么出的？” 搜词秒找回，拖进画布还原整套连线
按提示词、大模型、LoRA、种子或模型哈希秒搜整个 `output` 文件夹。点开就能看完整参数和指纹核对结果，拖进画布整套工作流原样回来。录屏或演示怕翻车？点顶部安全盾切换到 **绿色** 模式，一键防社死，只露出确认安全的内容。

<p align="center"><img src="docs/images/gallery.webp" width="820" alt="图库：多样的出图网格，右侧展开参数与指纹详情栏"></p>

#### 3. 告别逗号长咒语：词块调权重、中文直译、按 Tab 顺手接节点
把 **提示词工坊** 停到画布旁，长串咒语立刻拆成能拖拽的词块，底下直接带 **中文释义**；点一下调权重，打中文自动变英文词块，LoRA 触发词一键加上。还有三个省心小利器：
- **主页写一句直接画**：不用连线，中文写一句就能出图。
- **任务单**：一张画布批量换提示词（比如漫画分镜），在副本里连着跑，图按格归拢。
- **按 Tab 接节点**：点一下最后一个节点按 **Tab**，半透明预览并自动接好下一个常用节点或你的搭配。

<p align="center"><img src="docs/images/prompt-studio.webp" width="820" alt="停靠在画布旁的提示词工坊：词块、中文释义与成组 LoRA 触发词"></p>

#### 4. 调好的角色和配方留得住：设定集（Beta）、工作流比一比、搭配与存档
好不容易调出来的效果，不再淹没在旧标签页里：
- **设定集（Beta）**：给角色建一份设定卡——人设小传、核心提示词、专用 LoRA 与避坑注释（如“超多少会崩”），外加 **服装 / 动作 / 画风 / 场景** 分栏装配台，选好右上角点 **放到画布** 或 **交给 AI**。
- **工作流与比一比**：连图带预设保存，**比一比** 用同一个种子并排看哪处改动最有效。
- **搭配**：圈几个节点，或一套模型 + LoRA + 提示词，下次一下接好线放进画布。
- **画布存档**：同一张画布存多版快照，点数字秒切（连预览图一起切换），也能排队一起跑对比。

<p align="center"><img src="docs/images/characters.webp" width="820" alt="设定集（Beta）：角色人设、核心提示词、专用 LoRA 注释与服装动作画风分栏"></p>

#### 5. 接上你自己的 AI 副驾驶（完全可选，规矩由 AMB 守住）
上面所有功能都不需要 AI。如果你在用 Claude、Cursor、Antigravity 等支持 MCP 的客户端，把它接在本机，就能用人话指挥自己的 ComfyUI 干活。

- **默认只动副本**：你开着的画布它不碰，每一组改动都能一键撤销。
- **权限「先问我」**：改画布、跑显卡、下载、挪文件，哪些自己做、哪些先问，全由你定。
- **隐私代号替换**：开启后，提示词、图片和模型/工作流名都先换成代号（`[P1]`、`[img1]`、`[M1]`）再给 AI 看。
- **透明经验卡**：清清楚楚标出 AI 参考了哪几张实测流程与经验卡，点开就能看原文。
- **四张草稿先挑**：构图说不清时，先让 AI 画 4 张草稿并排给你挑，满意再接画布精绘。

<p align="center"><img src="docs/images/ai-workbench.webp" width="820" alt="画布旁的 AI 副驾驶：四张不同构图草稿并排供挑选"></p>

<sub>Beta：还能接上免费选装的 [异常片场（Anomalous Stage）](https://github.com/DemonGatanjieu/Anomalous_Stage)，让 AI 先搭好 3D 镜头再出图。</sub>

### 🧭 东西都在哪

| 页面 | 用来做什么 |
| :--- | :--- |
| **主页** | 写一句就画；你攒下的东西都在这 |
| **模型** | 找模型、整理、扫描和导入模型 |
| **图库** | 搜过往好图、核对指纹、拖回工作流 |
| **工作流** | 存下的工作流、设定集、搭配、画布存档 |
| **提示词** | 词块、中文释义、翻译和常用提示词 |
| **姿势** | 骨架、深度图和构图草稿 |
| **AI 工作台** | 接上并看管你自己的 AI（可选） |

每个页面怎么用，看 [使用手册](docs/guides/handbook.md)。

### 📖 想看更多

- [使用手册](docs/guides/handbook.md)：每个页面、每个功能
- [接上 AI 软件](docs/guides/mcp.md) · [给 AI 的经验卡](docs/guides/cards.md)
- [装在云服务器上](docs/guides/cloud-server.md) · [模型检查怎么判断](docs/guides/model-check-rules.md)
- [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS)：选装，让你的角色开口说话
- 视频：[功能演示](https://www.bilibili.com/video/BV1boHx61Enc/) · [角色配音](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
- [Reddit 上的讨论](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/) · [更新日志](CHANGELOG.md)

---

### For developers · 给开发者

Run the tests with `node tools/run_tests.mjs` before a pull request ([how](docs/guides/testing.md)). 提 PR 前先跑一遍测试（[说明](docs/guides/testing.md)）。

### Licence · 许可

Code: [MIT](LICENSE). The name **Anomalous Model Browser** and its logo stand for the official releases; forks please use their own ([policy](TRADEMARKS.md)).

代码用 [MIT](LICENSE) 许可。**Anomalous Model Browser** 这个名字和图标只代表官方版本，改版请另起名字（[说明](TRADEMARKS.md)）。
