<div align="center">

# 🚀 Anomalous Model Browser

**Make ComfyUI less annoying.**  
*A 100% local companion for ComfyUI's everyday chores — zero custom nodes, zero VRAM.*

**让 ComfyUI 玩起来顺手点。**  
*零自定义节点、零显存占用的纯本地伴侣，帮你省掉玩 ComfyUI 的日常琐事。*

<br/>

[![ComfyUI Manager](https://img.shields.io/badge/ComfyUI-Manager-green?style=for-the-badge&logo=comfyui)](https://github.com/ltdrdata/ComfyUI-Manager)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)](LICENSE)
[![Changelog](https://img.shields.io/badge/📖_Changelog-v1.69.2-blue?style=for-the-badge)](CHANGELOG.md)
[![Bilibili Video](https://img.shields.io/badge/Bilibili-视频演示-00A1D6?style=for-the-badge&logo=bilibili)](https://www.bilibili.com/video/BV1boHx61Enc/)
[![Bilibili Voices](https://img.shields.io/badge/Bilibili-配音演示-00A1D6?style=for-the-badge&logo=bilibili)](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
[![Reddit](https://img.shields.io/badge/Reddit-r%2Fcomfyui-FF4500?style=for-the-badge&logo=reddit)](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/)

<br/>

[**English**](#english) | [**中文说明**](#中文)

<sub>Installed but can't find it? <a href="#where-en">Here is where it is</a> · 装好了找不到入口？<a href="#where-zh">看这里</a></sub>

<br/>

<img src="docs/images/en-models.webp" width="900" alt="Model library with Civitai covers, base model badges and multi-version cards">

</div>

---

**New in v1.69:** **Pose Library** (drag to canvas or auto-wire ControlNet / Union / Anima LLLite, full-page BODY-18 joint editor with 800% zoom, JSON/PNG import & export, save as combo, and AI action-word edits), **5-step Safety Shield & Content Ratings (#38)** (Off / Light / Standard / Green / Custom, frosted blur with why-covered hints, separate Models & Gallery rules, and independent **Manual rules** drag-and-drop Blur / Hide / Never show pools), **Multi-filter Gallery & Model Civitai Tags** (quick panel + full filter sheet, batch rating & tags, and one-click Fetch tags for older scans), plus **pinned rail `1`–`9` shortcuts** and Windows directory-junction storage fixes. [What's new](#whats-new-en)

**1.69 新版：** 全新 **姿势骨架库**（拖入画布或一键自动接线 ControlNet / Union / Anima LLLite、专注 BODY-18 关节点编辑与 800% 局部缩放、导入导出 JSON/PNG、存为搭配与 AI 动作词调姿）、**五档安全等级盾牌与内容分级（#38）**（关闭 / 轻度 / 标准 / 绿色 / 自定义、磨砂模糊与遮挡原因提示、模型与图库独立规则及 **手动遮挡** 三池子拖拽）、**图库多维组合筛选与模型 C 站标签**（轻量浮层 + 完整筛选窗、批量分级打标签与老模型一键「补标签」），以及 **侧栏按置顶顺序绑定 `1`–`9` 快捷键** 与 Windows 目录联接修复。[看更新内容](#whats-new-zh)

<h2 id="english">🇬🇧 English</h2>

<!-- guide:idea -->
**Not another WebUI, not a replacement for ComfyUI — just ComfyUI made easier to use.**

- **Zero custom nodes.** The canvas and nodes stay 100% standard ComfyUI (or node packs you already installed), so any PNG or workflow you export opens cleanly even on a computer without this plugin.
- **Zero lock-in, zero clutter.** Keep using ComfyUI exactly as you do today; expand optional tools only if and when you want them, or remove the plugin anytime and nothing breaks.
- **100% local & undoable.** Daily browsing works without internet, and everything Anomalous or an optional AI task changes is logged in **Activity** with one-click **Undo**.

### ✨ Four everyday ComfyUI headaches, solved

<!-- guide:import_models -->
**1. Not sure which folder a downloaded model goes in? Drop it into AMB.**  
Drag `.safetensors`, `.gguf`, `.ckpt`, and other model files straight onto the **Models** page (or click **+ Import**). AMB safely reads `.safetensors` and `.gguf` headers (never executing code in pickle formats), identifies the model type (`Checkpoint`, `LoRA`, `Diffusion model`, `Text encoder`, `VAE`, `ControlNet`, `Model patch`…) and base model, lets you review or adjust the destination, and moves files found in Downloads or Desktop straight into the right folder (or copies them from elsewhere) before scanning them automatically. Already dropped models into the wrong place? **Tidy** catches and sorts misplaced files too.

**Models on another drive?** Restart ComfyUI after editing `extra_model_paths.yaml`. In **Models**, choose a type to search all its locations or select one drive on the left. Check **Settings → Model folders** for hidden groups. If two files of the same type have the same relative path, ComfyUI loads the first one in its registered order. Give them different subfolder names to select both on the canvas.

<!-- guide:names -->
**2. Hard drive full of cryptic filenames? See covers, trigger words, and author settings at a glance.**  
Press **Scan** once: every `.safetensors` model is matched on Civitai by its SHA-256 file hash for its real title, cover, trigger words, and base model badge. Multiple versions of the same model fold into one card with a numbered side tab so you can compare, switch, or pin your favorite version. Open any model to see **author example settings**, **companion files needed** (such as text encoders and VAEs), **paragraph-by-paragraph description translation**, and **common words from the file header** for LoRAs without Civitai trigger words; its details also open on the newest pictures you made with it (**Outputs**) and list the **Related combos** that use it, as cards with each combo's picture and its LoRA weights exactly as saved. Offline header detection also recognizes **25+ newer architectures** (`Flux.2 Dev / Klein 9B / 4B`, `Flux.3 Klein`, `Qwen 2.1`, `Z-Image`, `Lumina 2`, `MOSS Image`, `HiDream-O1`…).

<p align="center"><img src="docs/images/en-scan.webp" width="560" alt="Scan results matching cryptic local filenames to their real Civitai titles"></p>

<!-- guide:model_check -->
**3. Moved folders, renamed models, or red missing-model nodes? Fixed by model fingerprint.**  
Moving or renaming your own models no longer breaks your saved workflows—and when you share workflows or pictures saved with this plugin, **others can match or reinstall the exact models by fingerprint**. **Model Check** checks every workflow you open and changes only two kinds of model by itself, both said on a bar with **Undo**:
- **With fingerprints** (default when this plugin saves workflows or outputs): the exact same file on disk—even renamed or moved to another folder—is recognized by its SHA-256 hash and **put back as the workflow opens**, before ComfyUI marks anything red; truly missing models are looked up on Civitai by fingerprint and hash-verified after download.
- **Your own fixes are remembered**: a model you choose by hand for a missing one (on Model Check's page or in the node's drop-down) is kept for that workflow, so dropping the same workflow in again comes back the way you fixed it. It stays your choice, never proof of the same file.
- **Without fingerprints** (shared by someone without this plugin): same-named files in other folders are offered for you to confirm, row by row or all at once; shared components like VAEs and text encoders are never guessed by name.
- **Downloads** also check links embedded in workflows (such as ComfyUI templates) and ComfyUI-Manager's model list; name-only matches are labeled **Download by name** and only run when you click them.

<p align="center"><a href="docs/guides/model-check-rules.en.md"><img src="https://img.shields.io/badge/📖_How_Model_Check_decides-Full_rules-blueviolet?style=for-the-badge" alt="How Model Check decides: the full rules"></a></p>

<p align="center"><img src="docs/images/en-model-check.webp" width="820" alt="Model Check replacing three renamed/moved missing models in one click"></p>

<!-- guide:picture_workflow -->
**4. "How did I make this picture?" Search your gallery and drag it onto the canvas.**  
Search your `output` folder by prompt words, checkpoint, LoRA, seed, filename, or model hash (even hundred-megapixel upscales stay smooth via background thumbnails), press a picture to see it large beside its full generation parameters (**Picture only**, or `F`, folds the side panels away for just the picture), compare two images, and drag any picture straight onto the canvas to bring back its full workflow.

<p align="center"><img src="docs/images/en-gallery.webp" width="820" alt="Gallery search by tag chip, then dragging an output image onto the canvas to restore its workflow"></p>

In **Gallery → Filters**, choose base models and LoRAs by cover. Pick several to match any in each group. Choosing both groups requires a match in each. **More filters** has dates, size, prompts, sampler and file names for models you no longer have. Separate text alternatives with commas. Right-click an image or use **Select** to mark several. The shield in Models and Gallery picks a safety level: **Off** (the default), **Light**, **Standard**, **Green** or **Custom**. Choose **Green** before presenting: only media confirmed safe shows, nothing can be peeked at. The eye temporarily reveals a blurred picture. Check your ratings before sharing the screen.

**Gallery → Filters → Tags** counts images with each positive term and lists your personal tags. Click terms to filter. Turn on **Rate words** and click a term to rate it Sensitive or R18+. Only local PNG metadata is indexed. The first count may take a while. **Models → # Tags** filters by the Civitai tags already stored for the current category. You can also type **#** or click a tag in model details.

Open **Rating settings** from the shield, Settings → Look & Interaction → Gallery, or Gallery filters. **Models** uses whole Civitai tags to rate covers that have no known rating. Cover prompts are ignored. **Gallery** uses positive prompts and keeps your previous words. Each side has its own switches and lists, enabled by default. Pick common terms or paste several, separated by commas or newlines. Turning off a switch keeps your words. Both sides share the shield, while **Manual rules** keeps Models and Gallery separate. Manual ratings take priority. R18+ wins when both lists match. Rules can miss content and never assign SFW. Click a Gallery auto badge to correct a rating or right-click the image to restore automatic rating.

### 🤖 Optional: let your own AI help (with built-in ways & privacy mode)

Want a cloud LLM (Claude, Cursor, Antigravity, or other MCP apps) to help wire, organize, and explore ComfyUI routes faster? AMB ships with **built-in, tested building blocks** your AI can call alongside your own models and workflows—instead of guessing fragile node graphs from scratch. Since v1.65 the **AI co-pilot sits beside the canvas** instead of covering it: one plain-words conversation says what the AI did, the nodes it adds light up on the canvas, and every change is one click from **Undo** (it works on a **copy tab** by default). Don't want a cloud model seeing your prompts, images, or model names? Turn on **Privacy** to keep them strictly local; the eye button shows the conversation exactly as the AI received it. *(The co-pilot, privacy controls & MCP setup are folded below.)*

<!-- guide:light -->
**Zero VRAM, light on your computer**: the plugin itself loads no AI models and takes **zero VRAM** away from image generation; grids use cached thumbnails rather than full originals, and browser image memory is released 90 seconds after closing the window. Optional voice models in `Anomalous_TTS` yield VRAM automatically whenever ComfyUI generates images, or completely on **Unload models**. An optional **fast engine** (a small Rust program) speeds up a model's Outputs, its related combos and the gallery's keep marks; without it, plain Python does all of it. **Settings → Models & Network → Fast engine** says which one runs, and **Download and install** fetches the official build only when you press it (through your proxy, its SHA-256 checked).

### 📦 Install

<!-- guide:install -->
1. In **ComfyUI Manager**, search `Anomalous Model Browser`, install it and restart ComfyUI. Or clone it into `custom_nodes`:
   ```bash
   cd custom_nodes
   git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
   ```
2. <a id="where-en"></a>**Where to find it**: after the restart a small cube button sits at the top left of the canvas (ringed below). Click it, or press **Shift + B**. On **Home**, **Scan model folders** fetches covers and trigger words, and **Tour the interface** walks through each area of the window.

   <p align="center"><img src="docs/images/en-entry.webp" width="640" alt="The cube button at the canvas's top left, and ComfyUI's menu C, Extensions, Anomalous Model Browser, Open"></p>

   Can't see the cube? It may have been dragged away, or another entry chosen: ComfyUI's **C** menu → **Extensions → Anomalous Model Browser** has **Open Anomalous Model Browser** and **Reset floating entry position**. To make it easier to spot, go to **ComfyUI Settings → Anomalous Model Browser → Interface**: **Floating entry style** → **Labeled pill** adds the words "Model Browser", **Floating entry size** → **Large**, or **Browser entry mode** → **Top action bar** puts it beside the Run button.
3. Optional: for character voices, install [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS) (`Anomalous TTS` in ComfyUI Manager). Nothing else depends on it.

Scanning reaches Civitai by file hash (no extra Python dependencies). Without internet access, choose **Offline** scan: base models are read directly from file headers, and a later online scan fills in covers and trigger words (see **Cloud servers, network and backups** below).

### 🎬 Videos and discussion

* 📺 **Bilibili** (Chinese): [Feature demo](https://www.bilibili.com/video/BV1boHx61Enc/) · [Character voices demo](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
* 💬 **Reddit**: [Discussion on r/comfyui](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/)

### 🧰 More tools & optional features (click to expand)

Everything below is built in for when you need it — skip any section you don't use.

<details>
<summary><b>⚡ More everyday tools: Workflows & Presets, Canvas Saves, Batch Job Sheet, Combos, Prompt Studio & Undo</b></summary>

<!-- guide:workflows -->
#### Keep tuned workflows, see stages at a glance, and switch presets
**Examples & templates** opens ready-to-run AMB picks (text-to-image, two-pass upscale, img2img, inpaint) on a model you already own, and a **ComfyUI templates** tab that searches ComfyUI's own templates and marks which ones run here, what models or nodes they lack, and fetches the missing models through Model Check. On any saved workflow card, a compact **structure flow diagram** maps out models, LoRAs and control bars across each sampling stage (`① Base picture` → `② Enlarge and redraw`). Click a **preset tab** and every stage or LoRA it changes turns **orange**; click any box in the flow to see `default → preset` parameter diffs right underneath, apply it to the canvas, or export a `.zip` recipe package or a short share code (**Share and import**). Workflow and combo cards work alike: press one for its details; **Open in New Canvas** (or **Put on canvas**) sits at its foot, everything else under `⋯`.

<p align="center"><img src="docs/images/en-workflows.webp" width="840" alt="Workflows page: Official examples, structure flow diagram, orange preset highlights and node diff"></p>

<!-- guide:saves -->
#### Try another idea without losing this one — Canvas Saves
Right-click the canvas → **Save this state** snapshots the whole workflow onto a compact bar under the canvas (or open **Saves** from the left rail or Home's **Compare multiple versions** card, which walks through a live 3-step guide: save version 1 → edit settings, models, or nodes on the canvas & save another → run all & compare side by side); tweak anything and press `+` to save again. Run every save in batch with **Random** or **Locked** seeds for a fair side-by-side test. **Saves** lists what each save changed beside the pictures it made; click `1`, `2` or `3` on the bottom bar to jump back on the same tab—bringing that save's output node previews back too (`Ctrl+Z` returns; **Keep as a workflow** turns a favorite into a workflow card).

<p align="center"><img src="docs/images/en-saves.webp" width="840" alt="Canvas Saves: side-by-side diffs with locked-seed renders, and switching saves 1, 2, 3 on the bottom bar"></p>

<!-- guide:job_sheet -->
#### A storyboard on one canvas — Job sheet
Many prompts on one canvas instead, like the frames of a comic? Right-click the canvas → **AMB** → **Job sheet (many prompts)**: a sidebar opens with frame 1 holding the canvas's prompt as it is; **+** copies the last frame to change its action and scene; any box on the canvas that takes a prompt (positive, negative, other text boxes) can be changed, positive and negative to begin with, another taken in from "Every frame also changes" under the frame, and each frame's words go into them whole. Press a frame and AMB's Prompt Studio opens beside it to edit that frame (tags, weights, translation, saved prompts), its boxes as tabs, the words typed there (a long text pasted at once) while the sheet only shows them; pick a prompt node on the canvas and both sides go to that box. Closing a changed sheet asks whether to save it or not. **Start** runs copies of the canvas as it was, one after another (your canvas stays as it is), with **Pause**, **Go on** and **Stop**; the pictures come back by frame, to choose one each and read the whole story. The frames are kept with the canvas. An AI can hand over a sheet too ("these prompts, 4 each"; "cfg 4, 5 and 6, 3 each").

<p align="center"><img src="docs/images/en-job-sheet.webp" width="840" alt="The Job sheet and Prompt Studio together: the sheet on the right, frame 2 pressed, Prompt Studio on the left editing that frame tag by tag, the box being edited ringed in amber"></p>

<!-- guide:combos -->
#### Stop rewiring the same Checkpoint, LoRAs, and prompt — Combos
Select those nodes on the canvas, right-click → **AMB** → **Save as combo**, and keep them as a card beside the canvas. Press **Put on canvas** (or drag the card) to lay out the wired node group wherever you click without altering existing nodes. Need several LoRAs on an existing loader? **Current node → Insert LoRA** lets you click multiple LoRA cards in `1 · 2 · 3` order and wires the whole chain (or an rgthree / Easy-Use LoRA stack) in one `Ctrl+Z` step.

<p align="center"><img src="docs/images/en-combo.webp" width="820" alt="Placing a saved Checkpoint + LoRA + Prompt combo onto the canvas as a wired group"></p>

<!-- guide:prompts -->
#### Edit long prompts as clickable tags — Prompt Studio
Dock **Prompt Studio** beside the canvas, select a prompt node, and edit its positive and negative text live as tag pills: click `+` / `−` to adjust weights, double-click to edit, drag to reorder, type in Chinese, Japanese or other languages to insert English tags automatically, and drag saved prompt cards straight onto canvas prompt boxes. **Translate** under the boxes says which service translates (**Auto**, **DeepL**, **Google Translate (free)** or **MyMemory (free)**, in plain words) and can keep it to one; a DeepL key goes in Settings → Workflows & Tools → Translation.

<p align="center"><img src="docs/images/en-prompt-studio.webp" width="820" alt="Prompt Studio docked beside the canvas: the selected prompt node as tags, Chinese typed in and added in English, Translate at the foot saying Auto · Google Translate (free)"></p>

<!-- guide:undo -->
#### Every change logged and one-click undoable — Activity
Changed your mind? Every change made by Anomalous or an AI task is logged in **Activity** with before → after values, **Find on canvas** and one-click **Undo**.

Want to try something first? **Settings → Backup & Help → Enter the sandbox**: the prompts, workflows, combos, job sheets and AI tasks you save go to a copy, a dashed blue frame shows you are in it, and **Leave the sandbox** throws the copy away with what you had untouched. Anything that would reach outside it (model files and notes, downloads, settings) is refused with the reason.

<p align="center"><img src="docs/images/en-activity.webp" width="760" alt="Activity log showing expanded node changes with Undo and Find on canvas buttons"></p>

</details>

<details>
<summary><b>🤖 Optional: AI Workbench & Privacy Controls (MCP — works on a copy, every step undoable)</b></summary>

<!-- guide:ai_workbench -->
#### You direct in plain words, ComfyUI draws with your models
Most "AI + image" tools either hide ComfyUI behind a cloud generator or ask an LLM to guess raw node connections from scratch—often breaking your open workflow. AMB takes a practical middle route built around your own ComfyUI library, and since v1.65 the **AI co-pilot** sits on the canvas's right in large, easy-to-read type, privacy in sight from the first word (**Canvas** folds it into a small card on the canvas, **Full screen** covers the whole window with your tasks listed at its left (remembered, it never drops back on its own), **Desktop window** keeps it in sight above other apps; these window buttons keep one order everywhere), so you watch the canvas while the AI works:

- **Your open workflow stays safe.** By default the AI works on a copy tab and your own tab is never touched. Nodes it adds light up on the canvas for a few seconds, and every group of changes carries **Show on canvas** and **Undo these changes**.
- **One conversation in plain words.** The AI's machine steps fold into one line (nodes added, settings changed, links made); runs show progress and Stop; finished pictures appear with what made them (model, LoRAs, size, steps, sampler), and **Results** keeps every picture of the task. A line at the top always says what the AI is doing now. When the AI needs you (approve a step, pick a picture, choose an option, write a line), a **Your turn** strip appears right above the message box.
- **Tested building blocks & Blueprints instead of guesswork.** Rather than inventing fragile graphs, the AI opens **your saved workflows**, **any gallery picture's embedded workflow**, or **Examples & templates**, and extends them with **Ways** tested here (two-pass Tile upscale, mid-way model switch, refine only the character or only the background, enlarge a blurred background with only the character redrawn, crop-and-stitch or LanPaint area repaint, hand repair, background swap, pose/depth control…) plus on-demand **Advice for the AI**. Multi-step plans arrive as a **Blueprint** card you can trim before AMB wires them; `+` beside the message box hands over models, ways, combos, workflows, prompts or pictures with a note.
- **Clear boundaries and privacy.** Open the task menu at the top of the co-pilot and choose **Ask first** to set what the AI may do on its own: a **Careful / Balanced / Hands-off** level or switch by switch (changing the canvas, using the GPU, downloads, online scans, moving model files, custom node packs, untried routes), plus an optional **Local small model** (Ollama / LM Studio) that rewrites sealed prompts or checks pictures on your PC. **Privacy** keeps prompts (`[P1]`), pictures (`[img1]`) and model, workflow & combo names (`[M1]`) local; the eye at the top shows the whole conversation **as the AI got it**, and **Privacy overview** lets items through one by one.
- **Every task in one place.** AMB's **AI** page is **What you and the AI did**: a card per task with its last picture, the ones waiting for you first; press one and it opens beside the canvas.

<p align="center"><img src="docs/images/en-ai-workbench.webp" width="840" alt="The AI co-pilot beside the canvas: four drafts of a floating castle to pick from, the second one picked, Your turn above the message box"></p>

<!-- guide:connect_ai -->
#### Connecting AI apps (MCP)
Antigravity, Claude, Cursor, Cherry Studio, VS Code and other MCP clients connect locally via `http://127.0.0.1:8188/anomalous/mcp` (localhost only). In **Connect an AI** you can copy the one-line setup or choose which tool list the AI receives (**All tools**, **Drawing only** `?tools=core`, or **My pick**). Full setup and tool reference in [docs/guides/mcp.md](docs/guides/mcp.md).

</details>

<details>
<summary><b>🎙️ Optional add-on: Character Voices (Anomalous_TTS)</b></summary>

<!-- guide:voices -->
#### Characters that talk
With the optional companion node pack [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): manage GPT-SoVITS characters with a reference clip per emotion, set square character covers, fix pronunciations, and generate dialogue lines from a script page. Nothing else in Anomalous Model Browser depends on it.

<p align="center"><img src="docs/images/en-voices.webp" width="760" alt="Character voices page with emotion reference clips"></p>

</details>

<details>
<summary><b>📖 Every page and tool, in detail</b></summary>
<!-- guide:pages -->

Every page has an icon on the left rail; when docked beside the canvas, drag the window's right edge (`480px` minimum, double-click to reset to `660px`) to resize.

| Page | What you do there |
| :--- | :--- |
| **🏠 Home** | Opens on the four everyday jobs as large cards, a line each: **Find a model, put it on a node** (with **+ Import models**; model files dropped anywhere on Home are imported too), **Fix missing models**, **Look through your outputs** and **Keep & drop workflows**. Under them **Let the AI do it** (six starter cards), then **More tools**, always open and only listing what the rail does not show already (with **Run my preset** always there, and **Control Library** (poses and depth maps, read from your pictures too; also pinnable from More). Browse a grid of skeletons and click one: a bar along the bottom says what it will do and holds one button. **Swap to this** replaces a pose picture already in use, wires kept; **Use this pose** wires the control into a standard text-to-image workflow (one KSampler, a verified SDXL, SD 1.5 or Anima loader and a known control file); **Place control nodes** adds an internally wired control group right of a workflow AMB cannot wire, for you to connect; **Put on canvas** adds the picture only. The bar also sets the output size (follows the canvas, or the pose's own framing, a ratio or an exact size) and **Control** (Pose image only or one of your control models, remembered per base family). Cards still drag onto blank canvas or onto a LoadImage to add or replace a picture. **Edit pose** (or a double-click) opens a focused editor, taking the whole page until you go back: drag joints or move the figure, hide or restore joints, mirror and scale. Save editable poses or copies under Mine. Drop or paste a PNG for framing, or single-frame AMB or OpenPose JSON to edit body joints. Export editable JSON from the bar's ⋯ menu. Use **Dock to Left** to keep poses beside the canvas. AI can use `get_toolbox(skill="poses")` or search by name with `get_toolbox(skill="poses:wave")`, then `add_nodes(pose_id="wave", pose_options={"adjust":{"left_hand":"higher"},"to":"image"})`. AI saves need your confirmation), one footer line (**Tour the interface**, **Help and feedback**, **Star on GitHub**), recent AI tasks and latest activity. |
| **🕘 Activity** | Everything Anomalous changed, grouped by day: canvas edits (before → after node values, added/removed nodes, opened workflows, links to AI tasks) and file operations (models, covers, workflows, combos, prompts, images, audio). **Find on canvas** jumps straight to the node; canvas changes offer **Undo** while still current. Your manual canvas edits are not listed. |
| **📦 Models** | Browse models with Civitai covers, trigger words and base model chips; drag model files onto this page (or press **+ Import**) to identify them by header and put them in the right folders. Switch types at the top (Checkpoint, LoRA, VAE…) or narrow to a subfolder on the left; **+** drops a loader node onto the canvas. Files sharing a Civitai model ID fold into one card with a numbered side arrow (slide out under an orange bar, pin a default version, or use **Open all versions**); model details open as a clean profile showing **common words in its file** (for LoRAs without Civitai triggers), **settings of its author's examples**, **files it needs beside it** (text encoder & VAE for split-loaded models like Anima/Flux), **Translate** for author descriptions, and **All versions on Civitai** for SHA-256-checked downloads. A model's details open on the newest pictures made with it (**Outputs**), each opening large with its parameters, and list the **Related combos** that use it with their LoRA weights. Includes **Tidy** (with step 3: **Not in a base model folder**) and **Sources**. |
| **🖼️ Gallery** | Your ComfyUI `output` folder (including background-rendered previews for ultra-large upscales). Search by prompt, model, LoRA, seed, filename or model hash; press a picture to see it large beside its full generation parameters (its **Models** tab checks each model file against the fingerprint saved in the picture), compare two images, drag onto the canvas to restore the workflow, or click **☆** to keep as a workflow, combo or saved prompt. |
| **✨ AI** | **What you and the AI did**: every AI task as a card with its last picture (the ones waiting for you first). Press one to open it in the **co-pilot beside the canvas**: one plain-words conversation with **Show on canvas** / **Undo these changes**, a **Your turn** strip, **Results**, the eye for what the AI got, and **Ask first** limits. Also here: **Ways the AI may use**, **Connect an AI** and **New task beside the canvas**. |
| **🪡 Workflows** | **Examples & templates** (AMB picks, including `Anima · blurred background, only the character redrawn`, and a ComfyUI templates tab) and **Saves** at the top, followed by saved workflow cards (press one for its details; **Open in New Canvas** or **Append to Canvas** at its foot, `⋯` for **Hand to AI**, Edit, Export, Delete). Details open under **← All workflows** with a compact **structure flow diagram**, sticky **preset tabs** (highlighting changed stages in orange, with inline node diffs and **+ New preset**), version comparison/restore, `.zip` **recipe packages**, and **Share and import** (share codes, files, pictures; drag-and-drop works too). |
| **🧩 Combos** | Keep a main model, several LoRAs (with exact strengths) and prompts together as one card. **Put on canvas** (or dragging the card) places them as a newly wired node group without touching existing canvas nodes. Cards and details work like the workflows'; a combo's name is changed in place. |
| **✍️ Prompts** | Prompt Studio—full page or docked **Beside the canvas**. Edits selected prompt nodes live as tags: click to weight, double-click to edit, drag to reorder, type in Chinese/Japanese/etc. to translate into English tags, display per-tag translations underneath, or drag prompt cards onto positive (green) / negative (red) boxes. Works as a scratchpad when no prompt node is selected. A prompt just kept from a picture opens right on its card. |
| **🎙️ Voices / 🎧 Audio** | With [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): import GPT-SoVITS characters, click any character card's avatar to set a square cover from the gallery or your computer, assign reference clips per emotion, tune pronunciations, write multi-line scripts under Voice-over, and browse generated clips in the audio gallery. |

The rail keeps Home, Models, Gallery, Workflows and **Model Check**; the other pages and tools wait under **More**, a line each, where the pin beside one keeps it on the rail and **Reset to minimal rail** takes them all off again. Upgrading keeps what you used on the rail, and **Voices** shows by itself once Anomalous_TTS is installed. The tools:

* **Current node** (formerly Node Assistant): inspects the selected canvas node's model, swaps models from visual cards, inserts one or **multiple numbered LoRAs** at once (as standard chained nodes or into an rgthree Power Lora Loader / Easy-Use stack), and compares/applies saved values from workflows, combos, gallery pictures or node presets (`⇄ Compare` checks that node alone). The stage and upstream model appear below the node title. Expand other contexts or search to find sets from another stage, base model, acceleration setup or prompt role.
* **Model Check** (formerly Model Doctor): says what it found in one sentence first, then lists what needs you; puts renamed or moved local files back as a workflow opens when they match its SHA-256 fingerprints, and the models you chose by hand for that workflow before (a bar says so, with Undo; **Settings → Workflows & Tools → Put found models back when a workflow opens**) (written by this plugin: **Settings → Workflows & Tools → Record model fingerprints in workflows**, on by default); without fingerprints, offers a file of the same name for you to confirm. Downloads come from Civitai by fingerprint, the workflow's own links or ComfyUI-Manager's model list. [The full rules](docs/guides/model-check-rules.en.md).
* **Saves**: jumps straight to the Canvas Saves comparison page with the live 3-step guide card for the open canvas.
* **Scan**: hashes model files locally, reads headers (including offline base-model & architecture detection across 25+ newer diffusion families and 300+ model layouts, plus LoRA file-header common words), and fetches Civitai covers, names and trigger words.
* **Settings**: language (switches live across every page, the co-pilot and the Saves bar), interface scale, theme, thumbnails, video covers, model download mirrors, backups, and **Report a problem** (pre-filled with version & GPU info).

</details>

<details>
<summary><b>⚙️ Opening, shortcuts and updating</b></summary>
<!-- guide:open -->

Open the browser with **Shift + B** (press again to close), the cube button at the canvas's top left, or **Extensions → Anomalous Model Browser** in ComfyUI's menu. Customize the shortcut, language and launcher style under **ComfyUI Settings → Anomalous Model Browser → Interface**.

**Updating**: click the **Guide** (book icon) button at the top right of the browser, then **Check for updates / switch version** to update to the newest release or roll back to an earlier tag, and restart ComfyUI. The plugin never phones home or checks for updates in the background. [Optional engine installation / 可选引擎安装](docs/guides/native-engine.md)

</details>

<details>
<summary><b>🌐 Cloud servers, network and backups</b></summary>
<!-- guide:network -->

**On a cloud server (AutoDL, RunPod…):** overseas servers work out of the box; servers in mainland China only in part (Civitai is mostly out of reach there; see the `civitai.red` fallback and `hf-mirror.com` below). Tested on one AutoDL server so far. Opened from another machine, the plugin defaults to read-only for safety; connect via an SSH tunnel so ComfyUI sees `127.0.0.1`, or read [docs/guides/cloud-server.md](docs/guides/cloud-server.md).

**Network:** Civitai scanning and Google prompt translation require network access (when `civitai.com` is unreachable, the plugin tries `civitai.red` automatically; **Offline** scan works without internet and reads base models from file headers). For Hugging Face downloads in mainland China, enable **Settings → Models & Network → Model downloads → Hugging Face mirror (`hf-mirror.com`)**. Daily browsing of models, gallery, workflows, saves and combos requires **no network**.

**Backups:** **Settings → Backup & Help → Export** packs your saved workflows, presets, canvas saves, combos, prompts, node values, and custom model names/notes/covers into a single `.zip` for cloud drives or a move to another PC. **Import** never deletes anything: a file that differs from the backup's stays unless you choose to take the backup's (yours then goes to the Recycle Bin). A backup also lists your models with their fingerprints, so on a new computer the missing ones can be looked up and downloaded again. Data lives under `workflows/anomalous_*` inside your ComfyUI `user` folder.

**Sandbox:** **Settings → Backup & Help → Enter the sandbox** to try things without keeping them: what you save goes to a copy, thrown away when you leave; changes to model files, downloads and settings are refused while you are inside.

</details>

<a id="whats-new-en"></a>
<details>
<summary><b>🆕 What's new in v1.69</b></summary>

- **AI Start Page, Speed & Safety Shield Polish (v1.69.2).** Reordered the co-pilot and AI start page around the input box first with `/` starter commands, canvas-aware suggestions, a 4-step first-picture guide, and a dry-run **Newcomer mode** in the review console; sped up cold starts and big libraries via on-the-fly CSS bundling (`GET /anomalous/styles.css`), lazy module loading, and multi-core Rust `gallery_facts` / `folder_trees` on an isolated bulk channel; simplified Gallery manual veils to **Blur / Never show**, added Safety Shield Row 4 **Manual rules** (local UI only — AI stays strictly blind), isolated Models & Gallery **Never shown** views, made single-item blur and shield switches smooth in place without scroll jumps, moved toasts to a non-blocking bottom-center strip, and hardened privacy, sandbox, and filter edge cases.
- **Models Filter & Sort, Smart Tags & Display Options (v1.69.1).** Added a lightweight **Filter** popover (sort by Name / Newest / Largest / Smallest; filter by metadata status, file format, and cover rating), smart Civitai tag ranking that keeps redundant meta-tags like `base model` and `sdxl` out of the front row (while preserving every tag in **All**), and a **Display** popover synced with Settings to toggle the tag bar (**Auto / Always / Hide**), base bar, card filename subtitle, and card badges (**Show / On hover / Hide**).
- **Pose Library & Combos auto-categories.** Pin **Pose Library** from **More** (docked two-column view or wide grid): drag cards straight onto the canvas to create or swap a `LoadImage`, or click the smart main button to swap in place, auto-wire verified ControlNet / Union / Anima LLLite controls, or place a detached control group — all in one undo step. Double-click to enter the focused BODY-18 joint editor (2D IK drag, hide/restore joints, mirror, undo/redo, 800% cursor zoom + minimap, canvas-following output size, PNG & OpenPose/AMB JSON import/export, and **Save as combo**). Combos now group automatically into Skeleton, Control, Main model, LoRA, and Other. AI can also adjust poses with short action words without extra MCP tools.
- **5-step Safety Shield, Content Ratings & independent Manual rules (#38).** Models and Gallery share a stepped safety shield (**Off / Light / Standard / Green / Custom**) where every level shows its three rows (Sensitive, R18+, Unrated) and clicking any cell switches to Custom. Covered images blur into frosted color fog with a hover explanation and inline **Change rating** (disabled in Green demo mode). Original Civitai covers follow their own picture rating (red-site models stay at least sensitive); replaced covers start unrated. Right-clicking cards or tags offers **Blur**, **Hide**, and **Never show** (with a shield-corner **Never shown** recovery view), managed separately for Models and Gallery via three draggable pools under **Content ratings → Manual rules**.
- **Multi-filter Gallery & Civitai tags in Models (#38).** Gallery **Filter** opens a quick live panel first and expands to filter by base models, LoRAs (by cover), orientation, date, dimensions, format, sampler, positive/negative prompts, ratings, and personal tags, plus multi-select batch rating/tagging and a redesigned **Rating & tags** dialog with safe target preview and live action hints. Models adds a multi-select Civitai tag row under the type chips and one-click **Fetch tags** for older scans.
- **Everyday UI polish & reliability.** Left-rail number keys `1`–`9` now bind dynamically in visual pinned order across pages and pinned tools; Gallery right-click menus are cleanly grouped with a one-row visibility toggle; Models bar switches clearly label **All versions** and **File names**; fixed Windows directory-junction temp-file handling and Windows short-path / junction rating lookups.

</details>

---

<h2 id="中文">🇨🇳 中文说明</h2>

<p align="center"><img src="docs/images/models.webp" width="880" alt="中文模型库界面：Civitai 封面、底模标签与多版本同卡展开"></p>

<!-- guide:idea -->
**不是套壳 WebUI，也不取代 ComfyUI —— 只是把 ComfyUI 身边最磨人的杂活接过去。**

- **零自定义节点。** 画布和节点全是你本来就在用的 ComfyUI 原生节点（或已装节点包）；你导出的图片和工作流，发给没装本插件的朋友照样直接打开。
- **不绑定、不添乱。** 平时该怎么用 ComfyUI 还是怎么用；进阶工具全在折叠里按需取用，随时删掉插件也不会坏任何东西。
- **纯本地、可撤销。** 日常浏览模型和图库不需要联网；插件和可选 AI 在画布上改过的每一处，都记在 **记录** 里，随时一键 **撤销**。

### ✨ 四个最常见的小麻烦，直接解决

<!-- guide:import_models -->
**1. 下完模型不知道放哪个文件夹？直接拖进 AMB 就行。**  
把下载好的 `.safetensors`、`.gguf`、`.ckpt` 等模型文件直接拖到 **模型** 页面（或点右上角 **＋ 导入**）。AMB 会安全读取 `.safetensors` / `.gguf` 文件头（绝不执行 `.ckpt`/`.pt` 等旧格式里的代码），自动认出它是什么模型（`大模型`、`LoRA`、`扩散模型（UNet）`、`文本编码器`、`VAE`、`ControlNet`、`模型补丁`……）以及底模家族；在“下载”或桌面找到的原文件直接移进对应文件夹（找不到原路径就复制一份过去），还能顺手查重并自动扫描封面。以前已经塞错地方的，点 **整理** 也能一并挑出来归位。

**模型放在别的盘？** 改完 `extra_model_paths.yaml` 后重启 ComfyUI。在「模型」页按类型查看，点类型即可搜索该类型下的所有目录，也可以在左边单选一个盘。隐藏的分组可在「设置 → 模型文件夹」里开启。如果同类型的两份模型连子目录和文件名都一样，画布会按 ComfyUI 注册顺序加载第一份。放进名称不同的子目录，就能在画布上分别选择。

<!-- guide:names -->
**2. 满硬盘乱码文件名？封面、触发词、作者例图参数一眼看见。**  
点一次 **扫描**，每个 `.safetensors` 模型按文件 SHA-256 哈希去 C 站认领真名、高清封面、触发词和底模角标。同一模型的多个版本自动折成一张卡，点右侧数字滑出全部版本、图钉固定常用版。点开模型详情直接看 **作者例图常用设置**、分块加载模型 **还需要的文件**（文本编码器 / VAE）、**作者介绍分段翻译**，以及无触发词 LoRA 的 **文件头里的常用词（推测）**，一打开还能看到你用它画过的最新几张图（**作品**），往下是用到它的 **关联搭配**：一张张带封面的卡片，LoRA 权重按存的时候原样写着；不联网用离线扫描也能认出 **Flux.2（Dev / Klein 9B / 4B）、Flux.3 Klein、Qwen 2.1、Z-Image、Lumina 2、MOSS Image、HiDream-O1** 等 25+ 新模型架构。

<p align="center"><img src="docs/images/scan.webp" width="560" alt="扫描明细：把乱七八糟的本地文件名精准匹配回 C 站模型名"></p>

<!-- guide:model_check -->
**3. 模型挪了文件夹、改了名，或者开别人工作流满屏红框？按指纹一键找回。**  
自己把模型换了个目录或改了名不急；用 AMB 保存或出的图、工作流默认会记录每个模型的 **SHA-256 指纹**，发给别人也能按模型指纹把对应的模型找回或装上。**模型检查** 在打开工作流时自动体检，自己只换两种模型，都在画布上方说清楚、一下能 **撤销**：
- **带指纹的**（作者也装了本插件，出图/存工作流默认记录 SHA-256）：电脑里哪怕改过名或挪过文件夹的同一个文件，也能确定认出来，**打开时就换好**，ComfyUI 不再标红；真缺的按指纹去 C 站找，下载完核对一致才换上。
- **你补过的会记住**：缺的模型你亲手选过一次（在模型检查里，或直接在节点下拉框里），就按这个工作流记下来，下次再拖进同一个工作流，自动恢复成你补好的样子。它只是你的选择，不当作“同一个文件”的证据。
- **没带指纹的**（作者没装本插件）：没法证明是哪一个文件，别的文件夹有同名文件时列出来让你确认（可以逐个，也可以一次全用上）；VAE、文本编码器这类经常同名的组件绝不按名字瞎猜。
- **下载** 还会查工作流自带的下载链接（官方模板就带着）和 ComfyUI-Manager 清单（Hugging Face 支持走国内镜像）；只有名字对上的会标为 **按文件名下载**，由你决定要不要下。

<p align="center"><a href="docs/guides/model-check-rules.md"><img src="https://img.shields.io/badge/📖_模型检查怎么判断-完整规则-blueviolet?style=for-the-badge" alt="模型检查怎么判断：完整规则"></a></p>

<p align="center"><img src="docs/images/model-check.webp" width="820" alt="模型检查：一键把 3 个改名或挪过文件夹的红框缺失节点换回正确模型"></p>

<!-- guide:picture_workflow -->
**4. 翻到一张老图：“当时到底怎么出的？”图库一搜，往画布一拖就回来。**  
在 **图库** 里按提示词、大模型、LoRA、种子、文件名或模型哈希秒搜（哪怕几亿像素的超大图也在后台独立进程做缩略图，页面绝不卡顿），点一下图就是大图和完整参数（点 **纯净看图** 或按 `F`，两边的面板收起来，只看图），也能并排对比两张图，直接把图拖进画布，整套工作流原原本本回到眼前。

<p align="center"><img src="docs/images/gallery.webp" width="820" alt="图库按标签词块搜索图片，拖入右侧画布立即还原完整工作流"></p>

在 **图库 → 筛选** 点 **选择底模** 或 **选择 LoRA**，看封面多选。同一组命中任意一个即可，两组都选时每组都要命中。**更多条件** 里有日期、尺寸、提示词和采样器。已经卸载的模型也能手填文件名查找，多个词用逗号分隔。右键单张，或点 **多选** 一次标记好几张。模型库与图库顶部的盾牌选安全等级：**关闭**（默认）、**轻度**、**标准**、**绿色**、**自定义**。录屏前选 **绿色**，只露出确认安全的内容，也不能临时查看。模糊模式点眼睛临时查看，再点遮住。公开展示前请先核对分级。

**图库 → 筛选 → 标签** 按图片数量列出常用正向提示词和我的标签。点词多选，打开「设分级」后点词可设为敏感或 R18+。首次统计会在后台读取本地 PNG 元数据。**模型库 → # 标签** 按当前分类已有的 C 站标签多选，仍可输入 **#** 搜索或点击模型详情里的标签。

点盾牌底部的 **分级设置…**，也可以从「设置 → 外观与交互 → 图库」或图库筛选进入。在 **模型** 页，只有缺少分级的封面才按完整的 C 站标签匹配。封面里的提示词不参与判断。**图库** 只用正向提示词，升级前的词表留在图库。两边的自动分级和内置词库分别开关，默认开启。可以点选常用词，或粘贴多行、逗号分隔的词。关闭开关会保留词表。两边仅共用顶部盾牌，「手动遮挡」按模型和图库各自独立。人工标记优先，同时命中两档取 R18+。规则可能漏判，不会自动标为 SFW。点图库卡片的自动分级角标可以纠正，右键可恢复自动判断。

### 🤖 可选：让你的 AI 帮你搭线和探索（内置实测做法，支持隐私模式）

想让 Claude、Cursor、Antigravity 等云端大模型帮你更快搭建、整理和探索 ComfyUI 路线？AMB 已经**内置了一批实测可用的节点做法**，配合你自己的模型和工作流直接给 AI 调用，不用它从零瞎猜连线；1.65 起 **AI 副驾驶贴在画布旁边**、不再盖住画布：一条对话用人话讲清 AI 做了什么，它加的节点在画布上当场亮起来，每一处改动都能一键 **撤销**（默认只在**副本标签页**动手）。如果不想让云端大模型看到你的提示词、图片或模型名，打开 **隐私** 就能把敏感信息全留在本机；点上面的眼睛，直接看 AI 收到的是什么样子。*（副驾驶、隐私设置与 MCP 接入方式见下方折叠。）*

<!-- guide:light -->
**零显存占用，不抢资源**：插件本身不加载任何生图模型，**零显存占用**，绝不和 ComfyUI 出图抢资源；浏览网格全程走缓存缩略图，关闭窗口一分半后自动释放浏览器图片内存。如果选装了 `Anomalous_TTS`，它的语音模型在 ComfyUI 出图时也会自动让出显存，或随时点 **卸载模型** 彻底清空。可选的 **极速引擎**（一个 Rust 小程序）让模型的「作品」、关联搭配和图库的收藏标记更快；不装也没关系，纯 Python 兼容模式照样全部能用。**设置 → 模型与网络 → 极速引擎** 写着现在用的是哪个，点 **下载并安装** 才去下官方版（走你的代理，核对 SHA-256）。

### 📦 安装

<!-- guide:install -->
1. 在 **ComfyUI Manager** 里搜索 `Anomalous Model Browser`，安装后重启 ComfyUI；或在 `custom_nodes` 目录下手动克隆：
   ```bash
   cd custom_nodes
   git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
   ```
2. <a id="where-zh"></a>**装好后去哪找**：重启后，画布左上角会多一个小立方体按钮（下图圈出来的那个），点它或按 **Shift + B** 打开窗口。第一次用可以在 **主页** 点 **扫描模型文件夹** 补齐封面和触发词，点 **界面导览** 跟着认识一圈各个区域。

   <p align="center"><img src="docs/images/entry.webp" width="640" alt="画布左上角的立方体按钮，以及 ComfyUI 菜单 C → Extensions → Anomalous Model Browser → 打开"></p>

   看不到这个立方体？可能被拖走了，或者换成了别的入口：点左上角 ComfyUI 的 **C** 菜单 → **Extensions → Anomalous Model Browser**，里面有 **打开 Anomalous 模型浏览器** 和 **重置悬浮入口位置**。想让它更显眼，去 **ComfyUI 设置 → Anomalous Model Browser → 界面**：**悬浮入口样式** 选 **胶囊文字**（会带上“模型浏览器”几个字），**悬浮入口大小** 选 **大**；或者 **浏览器入口模式** 选 **顶部动作栏**，放到运行按钮旁边。
3. 需要角色配音的话，再安装 [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS)（ComfyUI Manager 搜索 `Anomalous TTS`）；不装完全不影响其他功能。

扫描模型默认联网查 C 站（纯内置实现，无需额外装 Python 包）。没开代理或断网时选 **离线扫描** 也能直接从模型文件头识别底模与架构，等以后连上网再扫一次会自动补齐封面和触发词（详见下方“云服务器、网络和备份”）。

### 🎬 视频与讨论

* 📺 **哔哩哔哩 (Bilibili)**：[功能演示](https://www.bilibili.com/video/BV1boHx61Enc/) · [角色配音演示](https://www.bilibili.com/video/BV1bkpZ6uEZQ/)
* 💬 **Reddit**：[r/comfyui 上的讨论帖](https://www.reddit.com/r/comfyui/comments/1y21nko/i_built_a_free_100_local_workspace_for_comfyui/)

### 🧰 更多效率工具与可选功能（按需展开）

下面的功能全部内置好了，不想用可以完全忽略，需要时点开看就行。

<details>
<summary><b>⚡ 更多顺手工具：工作流预设 · 画布存档对比 · 批量任务单 · 常用搭配 · 提示词工坊 · 一键撤销</b></summary>

<!-- guide:workflows -->
#### 存下调好的工作流，结构流程图与橙色预设差异一眼看清
顶部自带 **示例与模板**：AMB 精选示例（文生图、两段放大、图生图、局部重绘，自动配好你本机已有的模型），新手装上就能出图；还有 **ComfyUI 官方模板** 标签，能搜 ComfyUI 自带的模板，标出哪些本机能直接跑、缺哪些模型或节点，缺的模型交给模型检查下载。存下的每张工作流卡点开就是清爽的 **结构流程图**：底模、LoRA、控制模型横跨在它们管辖的采样阶段（`① 出底图` → `② 放大重画`）上方。切换下方的 **预设标签**，和默认参数不同的阶段直接亮起 **橙色**，点任意方格就能在下方展开 `默认 → 当前预设` 的逐项对比；还能打成 `.zip` **配方包** 或生成短短一截汉字/字母分享码发给别人（**分享与导入**）。工作流卡和搭配卡一个用法：点卡片看详情，底部 **新画布打开**（搭配是 **放到画布**），其余收在 `⋯` 里。

<p align="center"><img src="docs/images/workflows.webp" width="840" alt="工作流页：官方示例、结构流程图、切换预设后橙色高亮改动阶段及节点参数对比"></p>

<!-- guide:saves -->
#### 想试几种新参数或加个 LoRA，又怕改坏现在这版 —— 画布存档
在画布上右键 → **存档当前工作流**，当前状态就存进画布底部的存档条（也可从左侧栏 **存档** 入口或主页 **多个版本对比跑图** 卡片直接进入，页首带有“存第 1 版底稿 → 回画布改好，再存新版 → 一起运行，并排看图” 3 步流程条）；接着随便改参数、加节点，点 `+` 再存几版。存档条支持选 **锁种**（同一组种子公平对比）或 **随机**，一键把几个存档按顺序排进队列。**存档** 页把每个存档改了什么和它跑出的图并排摆在一起；点底部存档条的数字 `1`、`2`、`3` 就能在当前标签页秒回那一版——**连输出节点上的预览图也会跟着切回那个存档跑出来的图**（`Ctrl+Z` 可撤回，满意的随时点 **收藏为工作流**）。

<p align="center"><img src="docs/images/saves.webp" width="840" alt="画布存档：并排查看三个存档的参数节点改动与锁种出图，并在底部存档条一键切换回退"></p>

<!-- guide:job_sheet -->
#### 同一张画布连着出一组分镜 —— 任务单
想用同一张画布跑一大串提示词，比如一格一格的漫画分镜？画布右键 → **AMB** → **任务单（批量换提示词）**：右边出来一个侧栏，第 1 格就是画布现在的提示词，点 **+** 复制一格、改掉动作和场景就是下一格；画布上能填提示词的框（正向、反向、其他文本框）都能改，默认正向和反向，在格子底下「每格也改」点一下加别的框，每格写什么，跑的时候就整个换进那个框。点一格，旁边就打开 AMB 的提示词页专门改这一格（词签、权重、翻译、存好的词），几个框排成小标签点着换，词都在这里打（能一次贴一大段），任务单里只显示、点一下就过来；在画布上点哪个提示词节点，两边就换到那个框。关掉时改过的会问保存还是不要。**开始** 跑的是开始时那张画布的副本，一张接一张，你的画布不动；随时 **暂停**、**继续**、**停止**；出的图按格归拢，每格选一张定稿连着看。分镜跟着这张画布存。也可以让 AI 排任务单（“这几条各跑 4 张”“cfg 4、5 和 6 各跑 3 张”）。

<p align="center"><img src="docs/images/job-sheet.webp" width="840" alt="分镜任务单和提示词栏联动：任务单停在右边，点第 2 格，左边的提示词栏就按词块改这一格，正在改的框亮着琥珀色边"></p>

<!-- guide:combos -->
#### 每次开新图都要重连一遍大模型、LoRA 和起手提示词 —— 搭配
框选画布上的这几个节点，右键 → **AMB** → **存为搭配**，就存成一张搭配卡。下次点 **放到画布**（或直接拖卡片），点哪里就在哪里放出一组连好线的节点，画布原有的东西分毫不动。想在已有节点后面加几个 LoRA？到 **当前节点 → 插入 LoRA** 里连点几张卡片，卡片上的数字 `1 · 2 · 3` 就是串联顺序（装了 rgthree 或 Easy-Use 还能一键塞进同一个 LoRA 堆叠节点），一次 `Ctrl+Z` 整串退回。

<p align="center"><img src="docs/images/combo.webp" width="820" alt="把存好的模型 + LoRA + 提示词搭配一键放到画布上自动连好线"></p>

<!-- guide:prompts -->
#### 提示词一长串逗号，改权重、调顺序眼都花了 —— 提示词工坊
点 **停到画布旁** 把工坊挂在画布左侧，选中任意提示词节点，正负面文本立刻拆成可视化词块：点 `+` / `−` 调权重，双击改字，拖拽换顺序，直接敲中文回车自动译成英文词块加进去，常用词卡还能直接拖进画布的正向（绿框）/ 反向（红框）输入框里。框下面的 **翻译** 用纯文字写着现在用哪家（**自动**、**DeepL**、**谷歌翻译（免费）**、**MyMemory（免费）**），点开可以只用其中一家；DeepL 密钥填在 设置 → 工作流与工具 → 翻译。

<p align="center"><img src="docs/images/prompt-studio.webp" width="820" alt="提示词工坊停在画布旁：选中的提示词节点拆成词块，打中文自动加成英文，右下角「翻译」写着自动 · 谷歌翻译（免费）"></p>

<!-- guide:undo -->
#### 改错了也不怕 —— 操作记录与一键撤销
插件和 AI 在画布上改过的每一个参数、连过的每一根线，都按天记在 **记录** 里，展开就能看修改前后的数值，点 **在画布上找到** 直接跳过去，点 **撤销** 一键退回。

想先试试再说？**设置 → 备份与帮助 → 进入沙盒**：之后存的提示词、工作流、搭配、任务单、AI 任务都进一份副本，整个窗口四周一圈蓝色虚线提醒你在沙盒里；点 **退出沙盒** 整份扔掉，原来的东西一点不变。改模型资料、下载、改设置这类会动到外面的事，在沙盒里会被拦下并说明原因。

<p align="center"><img src="docs/images/activity.webp" width="760" alt="操作记录页面：展开查看节点修改前后数值，一键在画布上找到或撤销"></p>

</details>

<details>
<summary><b>🤖 可选：AI 工作台与隐私控制（MCP — 默认只改副本、每步可见可撤）</b></summary>

<!-- guide:ai_workbench -->
#### 你用人话当导演，AMB 搭线，ComfyUI 用你的模型出图
很多人一听“在 ComfyUI 里接 AI”，第一反应往往是两个顾虑：要么怕它像云端生图软件一样绕开自己的本地模型库，要么怕大模型瞎猜节点连线，把自己辛辛苦苦调好的画布搅得一团糟。AMB 走的是另一条路——**让 AI 当你的操作助手，规矩由 AMB 守住**；1.65 起 **AI 副驾驶** 贴在画布右边，字大好读，隐私从第一句话起就摆在眼前（点 **看画布** 收成画布上的小挂牌，**全屏** 铺满整个窗口、左边列着全部任务（记住你的选择，不会自己缩回去），**桌面小窗** 盖在别的软件上一直看得见；这几个窗口按钮在哪儿都是同一个顺序），一边说一边看画布：

- **默认只改“副本”，绝不弄乱你开着的画布。** AI 默认在副本标签页里动手，你原来的标签页一笔不动。它加的节点在画布上亮几秒，每一组改动下面都有 **在画布上看** 和 **撤销这些改动**。
- **一条对话，全是人话。** AI 连着查东西、改画布，合成一行（加了哪些节点、改了几处设置、接了几根线）；跑图时有进度条和停，跑完直接摆出图和用了什么（模型、LoRA、尺寸、步数、采样器），**成果** 里收着这个任务的全部图；最上面一行永远说 AI 现在在干嘛。AI 要你拿主意时（批准、挑图、选一个、写一句），只在留言框上方一条 **轮到你** 里问。
- **不靠瞎猜连线，优先用你的工作流、蓝图与实测“出图方法”。** AI 会直接调用**你存好的工作流及预设**、**图库某张图自带的工作流**，或是开箱即用的 **示例与模板**；需要加功能时，由 AMB 按你已装的节点包搭上实测过的 **出图方法**（Tile 锁图二段放大、半途换模型接着画、换模型只改人物或只改场景、背景虚化的图放大时只重画人物、裁切缝合 / LanPaint 局部重绘、修手先放大再修、换背景、姿势/深度控制……），并配合按需 **给 AI 的建议**。多步流程先给一张 **蓝图** 卡让你删步或换模型，再由 AMB 一次连好线；留言框旁边的 `+` 可以把模型、出图方法、搭配、工作流、提示词或图带着备注交给 AI。
- **权限由「先问我」把关，隐私一眼看清。** 点副驾驶顶部的任务名，选择 **先问我**，可切换 **谨慎 / 平衡 / 放手** 三档，也可逐项开关改画布、用显卡、下载、联网扫描、挪动文件、第三方节点包与未试过的新路线，还能接 **本机小模型**（Ollama / LM Studio）在本地代改密文或看图检查。打开隐私后，提示词（`[P1]`）、图片（`[img1]`）以及模型、工作流与搭配名（`[M1]`）全部留在本机只给代号；点上面的眼睛就是 **AI 视角**，整段对话变成 AI 收到的样子，**隐私一览** 里可以一项项放行。
- **做过的事都在一处。** AMB 里的 **AI** 页就是 **你和 AI 做过的事**：一个任务一张卡，卡上是它最后出的图，等你回答的排在前面；点一张，任务就在画布旁打开。

<p align="center"><img src="docs/images/ai-workbench.webp" width="840" alt="AI 副驾驶贴在画布旁：四张浮空城堡草图里挑一张，选了第 2 张，留言框上方是「轮到你」"></p>

<!-- guide:connect_ai -->
#### 接入 AI 软件（MCP）
Antigravity、Claude、Cursor、Cherry Studio、VS Code 等支持 MCP 的客户端可通过本机地址 `http://127.0.0.1:8188/anomalous/mcp` 连接（仅接受本机请求）。在 **连接 AI** 中除了复制一句配置，还可选 **全部工具**、**跑图精简**（`?tools=core`）或 **我选的** 工具清单。完整配置与工具清单见 [docs/guides/mcp.md](docs/guides/mcp.md)。

</details>

<details>
<summary><b>🎙️ 可选扩展：给画出来的角色配音（Anomalous_TTS）</b></summary>

<!-- guide:voices -->
#### 让画出来的角色开口说话
配合可选节点包 [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS)：导入 GPT-SoVITS 角色、设角色方形封面、按情绪绑定参考音频、修正多音字读音，并在配音页写好台词直接生成角色对话语音，生成结果可在音频库统一回放管理。不装完全不影响主插件的其他功能。

<p align="center"><img src="docs/images/voices.webp" width="760" alt="角色语音页面：按情绪管理参考音频与台词配音"></p>

</details>

<details>
<summary><b>📖 每个页面和工具的详细说明</b></summary>
<!-- guide:pages -->

窗口左侧是页面图标栏；切换为“侧边停靠”时，按住窗口右边缘即可左右拖宽窄（最窄 `480px`，双击边缘恢复默认 `660px`）。

| 页面 | 在这里做什么 |
| :--- | :--- |
| **🏠 主页** | 首屏是日常最常用的 4 张大卡，每张一句说明：**找模型，放进节点**（带 **＋ 导入模型**，模型文件直接拖到主页也行）、**修复缺失的模型**、**翻看生成的图**、**保存和拖入工作流**。下面是 **让 AI 帮你做**（6 张起手卡），再下面是不折叠的 **更多工具**，只列左侧栏上还没有的（**跑我存的预设** 总在；还有 **控制素材库**（姿势和深度图，也能从图片里提取；侧栏「更多」可钉选），点一张骨架卡片，底部操作栏会说明它会怎么用，只有一个按钮：画布上已经在用骨架图时是「换成这个」，原地换图、连线不动；单个标准 KSampler 的文生图（核验过的 SDXL、SD 1.5 或 Anima 底模和控制文件）是「用这个姿势」，自动接好控制；接不了的画布是「放一组控制节点」，在工作流右边放一组只连内部线的控制节点，由你接上；没有控制模型时「放进画布」只放骨架图。操作栏上还能调输出尺寸（默认跟随画布，也可保留原始构图或选比例、填宽高）和「控制」（「只放骨架图」或一个控制模型，按底模记住）。卡片照样能拖到空白处新建加载图像，拖到 LoadImage 上只换图。点「改姿势」或双击卡片进入专注的编辑区（AMB 窗口临时铺满整个页面，返回后恢复），能拖动、隐藏和恢复关节，整图移动、缩放、镜像。个人骨架可直接保存或另存。拖入或粘贴 PNG 可调整整图，单帧 AMB 或 OpenPose JSON 可编辑身体关节，操作栏的 ⋯ 可导出可编辑 JSON。点「侧边停靠」可在画布旁选姿势。AI 用 `get_toolbox(skill="poses")` 查看动作，用 `get_toolbox(skill="poses:挥手")` 按名称找骨架，再用 `add_nodes(pose_id="wave", pose_options={"adjust":{"left_hand":"higher"},"to":"image"})` 放入，AI 保存需要本人确认），一行页脚（**界面导览**、**帮助与反馈**、**⭐ 点个 Star**），以及 AI 最近做的任务和最新操作记录。 |
| **🕘 记录** | 按天列出插件和 AI 做过的全部改动：画布改动（具体哪个节点的什么参数从多少改成多少、增删了哪些节点、关联哪个 AI 任务）与文件操作（模型、封面、工作流、搭配、提示词、图片、音频）。支持 **在画布上找到** 定位节点，没被后续覆盖的画布改动可随时 **撤销**。 |
| **📦 模型** | 带封面、触发词和底模分类条浏览模型，可直接把下载好的模型文件拖进页面（或点 **＋ 导入**）自动认清类型和底模并放进对应目录；左侧可按子文件夹筛选，点 **+** 一键往画布放加载器。来自同一 C 站模型页的多个版本自动收成一张卡（点右侧数字展开橙边版本排、图钉固定默认显示版本、右上可 **展开全部版本**）。档案式详情页展示无触发词 LoRA 的 **文件头里的常用词（推测）**、**作者例图常用设置**、分块加载模型 **还需要的文件**（文本编码器 / VAE）、**作者的介绍分段翻译**，以及 **Civitai 上的全部版本** 按 SHA-256 核对下载。详情一打开就是用它画过的最新几张图（**作品**），点图看大图和参数；还列出用到它的 **关联搭配** 和各自的 LoRA 权重。另含 **整理**（含第 3 步“没放进底模文件夹”）与 **模型来源**。 |
| **🖼️ 图库** | 读取 ComfyUI 的 `output` 文件夹（几亿像素超大图由后台子进程做缩略图，浏览不卡）。支持按提示词、模型、LoRA、种子、文件名或模型哈希组合搜索；点一下图就是大图和完整参数（大图的 **模型** 一栏按图里记下的指纹核对每个模型文件）、勾选两张对比工作流差异、拖进画布还原工作流，或点 **☆** 存为工作流、搭配、提示词。 |
| **✨ AI** | **你和 AI 做过的事**：每个 AI 任务一张卡，卡上是它最后出的图，等你回答的排在前面。点一张就在 **画布旁的副驾驶** 里打开：一条人话对话（**在画布上看** / **撤销这些改动**）、**轮到你**、**成果**、看 AI 收到什么的眼睛，以及 **先问我** 的权限。右上还有 **AI 能用的出图方法**、**连接 AI** 和 **在画布旁开个新任务**。 |
| **🪡 工作流** | 顶部是 **示例与模板**（AMB 精选示例，含 `Anima · 背景虚化，只重画人物`，外加 ComfyUI 官方模板标签）与 **存档**，下方是保存的工作流卡（点卡片看详情；底部 **新画布打开** 或 **追加到画布**，`⋯` 里是交给 AI、编辑、导出、删除）。详情页顶上是 **← 全部工作流** 和 **阅读 | 参数** 切换（**阅读** 是一张写着想法、步骤、模型、关键参数和效果图的配方卡，没写过就按工作流自动起稿，**编辑** 是左纸右盘的拼装台：点或拖右边的零件放到纸上，字在原处改，改完保存），参数页往下依次为 **结构流程图**、吸顶 **预设标签栏**（橙色标出与默认不同的阶段，点方格看逐项差异，支持 **+ 新预设**）、历史版本对比恢复，支持导出 `.zip` **配方包**，或在 **分享与导入** 里收发短分享码、导入文件和图片（直接拖进来也行）。 |
| **🧩 搭配** | 把顺手的主模型、几个 LoRA（连同各自权重）和正反提示词存成一张搭配卡。点 **放到画布** 或拖入画布即生成连好线的独立节点组，绝不改动画布上原有的节点。卡片和详情的用法和工作流一样，搭配名字点一下就地改。 |
| **✍️ 提示词** | 提示词工坊，可全窗口用，也可点 **停到画布旁** 边看节点边改。选中提示词节点后自动拆成词块：单击调权重、双击改字、拖拽排顺序、输入中文/日文回车自动译成英文词块，还能在词块下显示多语种释义；左侧词卡支持一键加入或拖进画布正/反向输入框，未选节点时可当草稿本写。从图上存下的提示词点“打开”，直接到那一条。 |
| **🎙️ 角色语音 / 🎧 音频库** | 安装 [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS) 后启用：导入 GPT-SoVITS 角色、点角色头像从图库或电脑选图设方形封面、按情绪选参考音频、修读音，在“配音”页写台词直接生成，并在音频库回放管理。 |

左侧栏常驻 **主页**、**模型**、**图库**、**工作流** 和 **模型检查**；其余页面和工具收在 **更多** 里，每项一句说明，点右边的图钉就钉到左侧栏，**恢复精简侧栏** 一下全收回。从旧版本升级时，用过的仍留在左侧；装了 Anomalous_TTS 后 **角色语音** 自己出现。下面是这些工具：

* **当前节点**（原“节点助手”）：跟随画布当前选中的节点，看封面换模型，或点 **插入 LoRA** 一次勾选多个 LoRA 按 `1 · 2 · 3` 顺序自动串接（装了 rgthree / Easy-Use 可选塞入单个堆叠节点）；下方按来源小标签（工作流、搭配、图片、本节点存的）列出同类节点参数，点 `⇄ 对比` 只看当前节点差异并一键套用。标题下显示当前阶段和上游模型；展开其他使用条件或搜索，即可查看跨阶段、底模、加速 LoRA 或提示词方向的方案。
* **模型检查**（原“模型医生”）：先用一句话说结论（用到几个模型、几个在本机、几个要你处理），下面直接是要处理的；打开工作流时，本机改过名或换过目录的同一文件凭 SHA-256 指纹自动换好，你以前给这个工作流亲手选过的模型也照样换上（画布顶部一句话说明，可撤销；**设置 → 工作流与工具 → 打开工作流时自动换上找到的模型**）（指纹由本插件写进工作流：**设置 → 工作流与工具 → 在工作流里记下模型指纹**，默认开启）；没有指纹时列出同名文件让你确认。缺的模型从 C 站（按指纹）、工作流自带的链接或 Manager 清单下载。[完整规则](docs/guides/model-check-rules.md)。
* **存档**：直达画布存档对比页，页首带当前画布的 3 步流程引导卡，一眼看清每一版改动与出图对比。
* **模型扫描**：按文件哈希向 C 站匹配模型信息与封面；离线时可从文件头识别 25+ 新模型架构与 Manager 清单 300+ 真实模型布局，并读取 LoRA 文件头里的常用词（推测）。
* **设置**（最下方）：中英文实时切换（各页面、副驾驶与底部存档条立即生效，无需刷新页面）、界面缩放、深浅主题、缩略图与视频封面、Hugging Face 国内镜像、数据备份导出/导入，以及自动附带版本与显卡信息的 **报告问题**。

</details>

<details>
<summary><b>⚙️ 打开方式、快捷键和更新</b></summary>
<!-- guide:open -->

打开方式有三种：按 **Shift + B**（再按一次关闭）、点画布左上角的立方体按钮，或从 ComfyUI 菜单 **Extensions → Anomalous Model Browser** 进入（中文界面下这一项也叫 Extensions）。在 **ComfyUI 设置 → Anomalous Model Browser → 界面** 中可自定义快捷键、语言及入口按钮样式。

**更新与版本切换**：点击窗口右上角书本图标 **说明** → **检查更新 / 切换版本**，可一键升级到最新正式版或回退到历史版本，完成后重启 ComfyUI 生效。插件绝不会在后台悄悄联网检查更新。

</details>

<details>
<summary><b>🌐 云服务器、网络和备份</b></summary>
<!-- guide:network -->

**云服务器（AutoDL、RunPod 等）：** 海外云服务器完整支持；国内云服务器只能部分支持：多半连不上 Civitai，有的能连上 `civitai.red` 认出模型名与触发词（封面较难下载）。目前只实测过一台 AutoDL 服务器。从非本机浏览器直接访问时插件默认只读保护，建议通过 SSH 隧道映射到本地打开，详见 [docs/guides/cloud-server.md](docs/guides/cloud-server.md)（内附可直接丢给 AI 助手照着配的步骤）。

**关于网络：** 扫描封面与谷歌提示词翻译需要联网（连不上 `civitai.com` 时会自动尝试 `civitai.red`；无代理时选 **离线** 扫描同样能识别底模）。下载 Hugging Face 模型可在 **设置 → 模型与网络 → 模型下载** 开启 `hf-mirror.com` 国内镜像。日常浏览模型、图库、工作流、存档和搭配**完全不需要联网**。

**备份自己的数据：** **设置 → 备份与帮助 → 导出** 会把工作流、预设、画布存档、搭配、提示词库、节点参数以及你自定义的模型名/备注/封面打包成一个 `.zip`，换电脑或重装后点 **导入** 即可恢复。导入从不删东西：和备份里不一样的文件默认留着你电脑上的，选了“换成备份里的”才替换，原来的进回收站。备份里还记着你有哪些模型和它们的指纹，换了新电脑，缺的模型可以照着清单查来源补下载。（数据保存在 ComfyUI 用户目录下的 `workflows/anomalous_*` 文件夹中。）

**沙盒：** **设置 → 备份与帮助 → 进入沙盒**，随便试、不留下：之后存的东西都进一份副本，退出就扔掉；在里面改模型文件、下载、改设置会被拦下。

</details>

<a id="whats-new-zh"></a>
<details>
<summary><b>🆕 v1.69 更新内容</b></summary>

- **AI 起手页、提速与安全盾打磨（v1.69.2）**：副驾驶与 AI 起手页改为先给输入框，新增 `/` 起手方式菜单、看画布自动给建议、四步首图引导与可演练的「新手模式」；通过后端内存合并 CSS（`GET /anomalous/styles.css`）、非首屏模块按需加载与 Rust 原生引擎隔离多核通道（`gallery_facts` / `folder_trees`）提速冷启动和大库扫描；图库手动遮挡精简为「模糊 / 不显示」两档，安全盾新增第 4 行「手动遮挡」（仅影响自己界面，AI 仍严格看不到）并彻底隔离模型与图库的「不显示」视图，单图模糊与盾牌切换改为原地平滑更新不跳顶，提示条移至底部居中不挡按钮，并补齐多项隐私、沙盒与筛选细节修复。
- **模型页轻量筛选、标签智能去噪与自定义「显示」（v1.69.1）**：模型页底模行尾新增「筛选」浮层（支持按名称、最近新增、大小排序，以及资料状态、文件格式与封面分级多选筛选）；顶部 C 站标签行自动过滤 `base model`、`sdxl` 等冗余结构词与高占比泛词并按区分度排序（「全部 N」仍完整保留全部标签）；新增「显示」浮层（与设置页双向同步）可自定义顶部标签栏（自动 / 始终显示 / 隐藏）、底模筛选栏、卡片文件名副标题与卡片角标（显示 / 悬停 / 隐藏）。
- **全新「姿势骨架库」与搭配自动分类**：侧栏「更多」可打开或钉选姿势骨架库（宽屏卡片网格 / 停靠双栏列表），卡片可直接拖到画布新建或原地替换 `LoadImage`，底部智能主按钮根据画布自动执行原地换图、校验指纹后自动接入 ControlNet / Union / Anima LLLite 或放置独立控制节点组，全部支持一步撤销。双击进入专注 BODY-18 关节点编辑器（拖拽关节自动联动、局部隐藏恢复、镜像、撤销重做、800% 局部缩放与小地图、输出尺寸自动跟随画布、拖入/粘贴 PNG 与 OpenPose/AMB JSON 并支持「存为搭配」）；搭配页自动归类为骨架、控制、主模型、LoRA、其他；AI 也支持用简短动作词微调姿势（MCP 工具维持 52 个不变）。
- **五档安全等级盾牌、内容分级与独立「手动遮挡」（#38）**：模型库与图库共用五档盾牌（关闭 / 轻度 / 标准 / 绿色 / 自定义），每档清晰展开敏感 / R18+ / 未分级三行选择，点任意格即切自定义。被遮挡的图呈现磨砂色雾，悬停小眼睛显示遮挡原因并可当场「改分级」（绿色演示模式不可偷看也不透原因）。未改动过的 C 站原封面仅按其自身分级判断（红站模型至少算敏感），自换封面默认未分级。卡片与标签右键支持「模糊」「隐藏」「不显示」（盾牌右下角可临时找回「不显示的」），并在「内容分级 → 手动遮挡」按模型与图库各自独立提供三池子拖拽管理。
- **图库多维组合筛选与模型库 C 站标签（#38）**：图库「筛选」先浮轻量面板，再展开完整窗口按底模、LoRA（看封面多选）、画幅、日期、尺寸、格式、采样器、正负提示词、分级与个人标签即时组合筛选；支持多选批量改分级与打标签，重做的「分级和标签」弹窗自带护眼预览与清晰动作说明（中文统一用「安全」）。模型库类型条下方新增多选 C 站标签行，并为旧扫描模型提供一键「补标签」。
- **日常交互与可靠性打磨**：左侧栏数字键 `1`–`9` 改为按当前实际置顶顺序绑定全部页面与置顶工具；图库右键菜单统一单色图标并收成一行遮挡三格切换；模型库底模行尾开关加上直观短字「全部版本」「文件名」；修复 Windows 目录联接写临时文件及短路径下手动分级键不匹配的问题。

</details>

---

### 🧪 Tests (测试)

The plugin's tests live in `tests/`; run the full suite with `node tools/run_tests.mjs` from the plugin folder. See [docs/guides/testing.md](docs/guides/testing.md).  
插件测试位于 `tests/` 目录，在插件根目录运行 `node tools/run_tests.mjs` 即可一次跑完。提 PR 或改代码前请先跑通，详见 [docs/guides/testing.md](docs/guides/testing.md)。

### 📝 License & Branding (开源与品牌声明)

* **Code License (代码授权)**: The source code is released under the [MIT License](LICENSE). 本项目源代码基于 MIT 许可证开源，可自由使用、修改与分发。
* **Branding & Trademarks (商标与品牌保护)**: The name **Anomalous Model Browser** and the official logo identify official releases. Forks should use distinct names/branding. 详见 [Trademark and Brand Policy](TRADEMARKS.md)。
