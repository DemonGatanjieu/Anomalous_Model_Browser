<div align="center">

# Anomalous Model Browser

**Make ComfyUI less annoying.**  
*A local helper for ComfyUI's everyday chores.*

**让 ComfyUI 玩起来顺手点。**  
*一个装在你自己电脑上的帮手，专门接走 ComfyUI 的日常琐事。*

[![ComfyUI Manager](https://img.shields.io/badge/ComfyUI-Manager-green?style=flat-square)](https://github.com/ltdrdata/ComfyUI-Manager)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)
[![Changelog](https://img.shields.io/badge/What's_new-更新日志-blue?style=flat-square)](CHANGELOG.md)
[![Bilibili](https://img.shields.io/badge/Bilibili-视频演示-00A1D6?style=flat-square&logo=bilibili&logoColor=white)](https://www.bilibili.com/video/BV1boHx61Enc/)
[![Reddit](https://img.shields.io/badge/Reddit-r%2Fcomfyui-FF4500?style=flat-square&logo=reddit&logoColor=white)](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/)

[**English**](#english) · [**中文**](#中文)

<sub>Installed but can't find it? <a href="#where-en">Here is where it is</a> · 装好了找不到入口？<a href="#where-zh">看这里</a></sub>

</div>

---

<h2 id="english">English</h2>

<p align="center"><img src="docs/images/en-models.webp" width="880" alt="The Models page: covers, names, versions and base models"></p>

- **Your ComfyUI stays as it is.** No custom nodes. Your pictures and workflows open on any ComfyUI, with this plugin or without. Remove it any time and nothing breaks.
- **It stays on your computer.** The plugin itself uses no VRAM and never phones home. It goes online only for what needs it: looking up models, downloading them, translating.
- **You can take it back.** Whatever it changes on your canvas is written down, with **Undo** beside it.

### 📦 Install

1. In **ComfyUI Manager**, search `Anomalous Model Browser`, install it, restart ComfyUI.
2. <a id="where-en"></a>Press the small **cube** at the top left of the canvas, or **Shift + B**.
3. On **Home**, **Getting started** takes you to your first picture in five steps.

<p align="center"><img src="docs/images/en-entry.webp" width="560" alt="The cube button at the canvas's top left, and the way in through ComfyUI's C menu"></p>

<details>
<summary>Installing without the Manager</summary>

```bash
cd custom_nodes
git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
```

Then restart ComfyUI. No extra Python packages are needed.

</details>

### ✨ What it does for you

#### Files called `download (3)` get their real names back
Press **Scan models** once. Each file is looked up on Civitai by its fingerprint, and its name, cover, trigger words and base model appear. Versions of one model share a card. Got a new model? Drop it on the page: the plugin sees what kind it is and puts it in the right folder.

#### Red boxes for missing models go away
You renamed a model, or moved it to another folder. When you open a workflow that remembers the file's fingerprint, the plugin finds the same file, puts it back, and tells you. For one you really don't have, it looks for a download. A file that only has the same name is never swapped in without asking. [How it decides](docs/guides/model-check-rules.en.md)

<p align="center"><img src="docs/images/en-model-check.webp" width="820" alt="Model Check put two renamed models back and says so over the canvas"></p>

#### "How did I make this picture?"
Search your pictures by words, model, LoRA or seed. Press one to see its settings. Drag it onto the canvas and its whole workflow is back.

<p align="center"><img src="docs/images/en-gallery.webp" width="820" alt="The gallery: pictures from the output folder, searched by words, model, LoRA or seed"></p>

#### One sentence, one picture
On **Home**, write what you want, in any language, and press **Draw it**. Nothing to wire. If you have a pose control model, pick a pose from the library and the person in the picture takes it.

<p align="center"><img src="docs/images/en-home.webp" width="820" alt="Home: a box to write what to draw, and what you have gathered"></p>

#### Long prompts stop being a wall of commas
Prompts become tags: press to weigh them, drag to reorder, type in your own language and get English. Each LoRA's trigger words go in with one press. For many prompts in a row, like the frames of a comic, there is the **Job sheet**: write them all, press **Start**, come back later.

<p align="center"><img src="docs/images/en-job-sheet.webp" width="820" alt="A job sheet with three frames; the third is open and the Prompts page edits it"></p>

#### What works is kept, and easy to find again
- **Workflows**: keep one with its pictures and settings. **Compare** draws from the same seed, so you see which change did what.
- **Characters (beta)**: a picture and a name, and someone you like is kept. Choose an outfit, a pose and a style, and put it all on the canvas or hand it to your AI.
- **Combos**: a few nodes, or a model with its LoRAs and prompt, put on the canvas already wired.
- **Saves**: keep the canvas as it is now, try something else, jump back with one press.

<p align="center"><img src="docs/images/en-workflows.webp" width="820" alt="Saved workflows as cards with their pictures"></p>

### 🧭 Where things are

| Page | What it is for |
| :--- | :--- |
| **Home** | Write a sentence and draw; everything you have gathered |
| **Models** | Find, sort and import models |
| **Gallery** | Find a picture, and the way it was made |
| **Workflows** | Saved workflows, characters, combos and canvas saves |
| **Prompts** | Write and keep prompts |
| **Poses** | Poses, depth maps and drafts to steer a picture |
| **AI** | Let your own AI do it (optional) |

Every page is explained in the [handbook](docs/guides/handbook.en.md).

### 🤖 Your own AI (optional)

Nothing above needs an AI. If you use Claude, Cursor, Antigravity or another app that speaks MCP, you can connect it and say what you want in plain words. It works in your ComfyUI, with your models, while you watch.

- **It works on a copy.** Unless you say otherwise, your open workflow is not touched, and each change can be undone.
- **You set the limits.** Under **Ask first** you choose what it may do alone and what it must ask.
- **Privacy, if you want it.** Turned on, your prompts, pictures and model names are replaced with codes before the AI sees them.
- **You see what it relies on.** The task names the advice cards the AI has read; press one to read it yourself.

<p align="center"><img src="docs/images/en-ai-workbench.webp" width="820" alt="The AI beside the canvas, four drafts to pick from"></p>

<sub>Beta: the AI can also sketch a draft first, or build the scene in 3D with the free [Anomalous Stage](https://github.com/DemonGatanjieu/Anomalous_Stage).</sub>

### 📖 More to read

- [Handbook](docs/guides/handbook.en.md): every page and feature
- [Connecting an AI app](docs/guides/mcp.md) · [Advice cards for the AI](docs/guides/cards.md)
- [On a cloud server](docs/guides/cloud-server.md) · [How Model Check decides](docs/guides/model-check-rules.en.md)
- [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): an optional add-on that gives your characters a voice
- Videos (Chinese): [features](https://www.bilibili.com/video/BV1boHx61Enc/) · [voices](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
- [Talk about it on Reddit](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/) · [What's new](CHANGELOG.md)

---

<h2 id="中文">中文</h2>

<p align="center"><img src="docs/images/models.webp" width="880" alt="模型页：封面、名字、版本和底模"></p>

- **ComfyUI 还是原来的 ComfyUI。** 不加任何自定义节点。你出的图、存的工作流，没装这个插件的人照样能打开。哪天不想用了，删掉就行，什么都不会坏。
- **东西都在你自己电脑上。** 插件本身不占显存，也不会偷偷联网。只有查模型、下模型、翻译这类事才需要网络。
- **改了能反悔。** 它在画布上动过什么都记着，旁边就是 **撤销**。

### 📦 安装

1. 在 **ComfyUI Manager** 里搜 `Anomalous Model Browser`，安装，重启 ComfyUI。
2. <a id="where-zh"></a>点画布左上角的 **小立方体**，或者按 **Shift + B**。
3. 第一次用，**主页** 上有一张 **起步清单**，五步带你出第一张图。

<p align="center"><img src="docs/images/entry.webp" width="560" alt="画布左上角的立方体按钮，以及从 ComfyUI 的 C 菜单进去的路"></p>

<details>
<summary>不用 Manager，手动装</summary>

```bash
cd custom_nodes
git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
```

然后重启 ComfyUI。不用另外装 Python 包。

</details>

### ✨ 它帮你做什么

#### 叫 `download (3)` 的模型，认得出是谁了
点一次 **扫描模型**，它按文件指纹去 C 站查，名字、封面、触发词、底模全都补上。同一个模型的几个版本收在一张卡里。新下的模型直接拖进页面，它自己认出是哪一类，放进对的文件夹。

#### 打开工作流，不再一片红框
模型改了名、换了文件夹？只要工作流里记着它的指纹，打开时就自动找回同一个文件，并告诉你换了哪几个。真没有的，帮你找下载。只是名字一样的文件，不问你绝不换上。[它怎么判断](docs/guides/model-check-rules.md)

<p align="center"><img src="docs/images/model-check.webp" width="820" alt="模型检查换回了两个改过名的模型，画布上方写着"></p>

#### “这张图我当时怎么出的？”
按提示词、模型、LoRA 或种子搜你出过的图。点一下看参数，拖到画布上，整套工作流就回来了。

<p align="center"><img src="docs/images/gallery.webp" width="820" alt="图库：output 文件夹里的图，按词、模型、LoRA、种子搜"></p>

#### 写一句话，就出一张图
在 **主页** 写想画什么，中文也行，点 **直接画**，不用接线。装了姿势控制模型的话，还能从姿势库里挑一个动作，画出来的人就摆这个动作。

<p align="center"><img src="docs/images/home.webp" width="820" alt="主页：写一句要画什么，下面是你攒下的东西"></p>

#### 提示词不再是一长串逗号
提示词拆成一个个词块：点一下调权重，拖一下换位置，打中文自动变英文。LoRA 的触发词点一下就加上。要连着跑很多条，比如一格格的漫画分镜，用 **任务单**：一次写好，点 **开始**，回头来看图。

<p align="center"><img src="docs/images/job-sheet.webp" width="820" alt="三格的任务单；第 3 格开着，左边的提示词页正在改它"></p>

#### 调好的东西留得住，找得到
- **工作流**：连图带参数一起存。**比一比** 用同一个种子画，看得出是哪处改动起了作用。
- **设定集（Beta）**：挑张图、起个名字，喜欢的角色就留下来了。选好服装、动作和画风，一下放到画布，或者交给你的 AI。
- **搭配**：圈几个节点，或者一套模型、LoRA 和提示词，下次一下接好线放到画布上。
- **存档**：先把现在的画布存一下，放心去试别的，点一下就回来。

<p align="center"><img src="docs/images/workflows.webp" width="820" alt="存下的工作流，一张张带图的卡片"></p>

### 🧭 东西都在哪

| 页面 | 用来做什么 |
| :--- | :--- |
| **主页** | 写一句就画；你攒下的东西都在这 |
| **模型** | 找模型、整理模型、导入模型 |
| **图库** | 找图，看它当时怎么出的 |
| **工作流** | 存下的工作流、设定集、搭配、画布存档 |
| **提示词** | 写提示词，存提示词 |
| **姿势** | 姿势、深度图、草稿，用来定画面 |
| **AI 工作台** | 让你自己的 AI 来做（可选） |

每个页面怎么用，看 [使用手册](docs/guides/handbook.md)。

### 🤖 接上你自己的 AI（可选）

上面这些都不需要 AI。如果你在用 Claude、Cursor、Antigravity 这类支持 MCP 的软件，可以把它接上，用平常说话的方式告诉它想要什么。它就在你的 ComfyUI 里、用你的模型干活，你在旁边看着。

- **默认只动副本。** 你开着的工作流它不碰，每一处改动都能撤销。
- **权限你来定。** 哪些事它能自己做、哪些要先问，在 **先问我** 里选。
- **可以开隐私。** 开了以后，提示词、图片、模型名都换成代号，再给 AI 看。
- **看得到它参考了什么。** 任务里写着 AI 看过哪几张经验卡，点开就能看原文。

<p align="center"><img src="docs/images/ai-workbench.webp" width="820" alt="AI 在画布旁边，四张草图等你挑"></p>

<sub>Beta：AI 还能先画一张草稿，或者用免费的 [异常片场（Anomalous Stage）](https://github.com/DemonGatanjieu/Anomalous_Stage) 先搭好 3D 场景。</sub>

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
