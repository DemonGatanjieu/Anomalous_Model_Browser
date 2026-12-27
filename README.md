<div align="center">

# 🚀 Anomalous Model Browser

**Make ComfyUI less annoying.**  
*A 100% local companion for ComfyUI's everyday chores — zero custom nodes, zero VRAM.*

**让 ComfyUI 玩起来顺手点。**  
*零自定义节点、零显存占用的纯本地伴侣，帮你省掉玩 ComfyUI 的日常琐事。*

<br/>

[![ComfyUI Manager](https://img.shields.io/badge/ComfyUI-Manager-green?style=for-the-badge&logo=comfyui)](https://github.com/ltdrdata/ComfyUI-Manager)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)](LICENSE)
[![Changelog](https://img.shields.io/badge/📖_Changelog-v1.70.0-blue?style=for-the-badge)](CHANGELOG.md)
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

**New in v1.70:** **Control Library** (the Pose Library now keeps depth maps too, wired to a verified depth ControlNet, Union or Anima LLLite), **From a picture** (read an editable pose or a depth map out of a photo in the background, off your canvas), a **pose editor for several people** with your picture see-through underneath, **AI ways & notes** (what the AI may use on one calm page, plus your own cards and add-on packs), and **MOSS-Image know-how** for your AI. [What's new](#whats-new-en)

**1.70 新版：** **控制素材库**（原来的姿势骨架库，现在也收深度图，自动接好核验过的 Depth ControlNet、Union 或 Anima LLLite）、**从图片提取**（后台读出可编辑的姿势或深度图，不动你的画布）、**能改多个人的姿势编辑器**（下面可以垫着半透明原图）、**AI 能力与经验**（AI 会用什么一页看清，还能放自己写的卡片和资料包），以及 **AI 认识 MOSS-Image**。[看更新内容](#whats-new-zh)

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

**Gallery → Filters → Tags** counts images with each positive term and lists your personal tags. Click terms to filter. Turn on **Rate words** and click a term to rate it Sensitive or R18+. Only local PNG metadata is indexed. The first count may take a while. **Models → Filter → Civitai tags** filters by the Civitai tags already stored for the current category. You can also type **#** or click a tag in model details.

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
2. <a id="where-en"></a>**Where to find it**: after the restart a small cube button sits at the top left of the canvas (ringed below). Click it, or press **Shift + B**. On **Home**, **Getting started** takes you to your first picture in five steps: press them one by one, or let an AI do them all.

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
**Examples & templates** opens ready-to-run AMB picks (text-to-image, two-pass upscale, img2img, inpaint) on a model you already own, and a **ComfyUI templates** tab that searches ComfyUI's own templates and marks which ones run here, what models or nodes they lack, and fetches the missing models through Model Check. Press any saved workflow card: its pictures are at the left, and at the right come the **preset cards**, each with a picture it made and what it changes in words (`1344×768`, `Steps 12`). Press one and the pictures, models, values and prompts all follow it, changes in **orange**, and **Open in New Canvas** opens the workflow with those values. **Values** adds a compact **structure flow diagram** with models, LoRAs and control bars across each sampling stage (`① Base picture` → `② Enlarge and redraw`): click a box to see its `default → preset` values right underneath. Press a value to change it, or **Change** beside a model; a bar then offers **Save back**, **Save as one more preset**, **Try one picture** and **Discard**, as it does for changes on the canvas. To learn which change did it, press **Compare**: as it was, each change alone and all changes side by side from the same seed, or **Two at a time**, where you pick before you are told; saved presets can be compared too. Apply a preset to the canvas, or export a `.zip` recipe package or a short share code (**Share and import**). Workflow and combo cards work alike: press one for its details; **Open in New Canvas** (or **Put on canvas**) sits at its foot, everything else under `⋯`.

<p align="center"><img src="docs/images/en-workflows.webp" width="840" alt="Workflows page: Official examples, structure flow diagram, orange preset highlights and node diff"></p>

<!-- guide:saves -->
#### Try another idea without losing this one — Canvas Saves
Right-click the canvas → **Save this state** snapshots the whole workflow onto a compact bar under the canvas (or open the **Saves** tab of **Workflows**, which walks through a live 3-step guide: save version 1 → edit settings, models, or nodes on the canvas & save another → run all & compare side by side); tweak anything and press `+` to save again. Run every save in batch with **Random** or **Locked** seeds for a fair side-by-side test. **Saves** lists what each save changed beside the pictures it made; click `1`, `2` or `3` on the bottom bar to jump back on the same tab—bringing that save's output node previews back too (`Ctrl+Z` returns; **Keep as a workflow** turns a favorite into a workflow card).

<p align="center"><img src="docs/images/en-saves.webp" width="840" alt="Canvas Saves: side-by-side diffs with locked-seed renders, and switching saves 1, 2, 3 on the bottom bar"></p>

<!-- guide:job_sheet -->
#### A storyboard on one canvas — Job sheet
Many prompts on one canvas instead, like the frames of a comic? Right-click the canvas → **AMB** → **Job sheet (many prompts)**: a sidebar opens with frame 1 holding the canvas's prompt as it is; **+** copies the last frame to change its action and scene; any box on the canvas that takes a prompt (positive, negative, other text boxes) can be changed, positive and negative to begin with, another ticked in the settings at the foot, and each frame's words go into them whole. Each frame is one line that says only what it changes. Press a frame and AMB's Prompt Studio opens beside it to edit that frame (tags, weights, translation, saved prompts), its boxes as tabs, the words typed there (a long text pasted at once) while the sheet marks what is this frame's own; pick a prompt node on the canvas and both sides go to that box. Closing a changed sheet asks whether to save it or not. **Start** runs copies of the canvas as it was, one after another (your canvas stays as it is), with **Pause**, **Go on** and **Stop**; the pictures come back by frame, each saying what it changed; star the ones you like and look at those alone. The frames are kept with the canvas. An AI can hand over a sheet too ("these prompts, 4 each"; "cfg 4, 5 and 6, 3 each").

<p align="center"><img src="docs/images/en-job-sheet.webp" width="840" alt="The Job sheet and Prompt Studio together: the sheet on the right, frame 2 pressed, Prompt Studio on the left editing that frame tag by tag, the box being edited ringed in amber"></p>

<!-- guide:combos -->
#### Stop rewiring the same Checkpoint, LoRAs, and prompt — Combos
Select those nodes on the canvas, right-click → **AMB** → **Save as combo**, and keep them as a card beside the canvas. Press **Put on canvas** (or drag the card) to lay out the wired node group wherever you click without altering existing nodes. Need several LoRAs on an existing loader? **Current node → Add a LoRA** lets you click multiple LoRA cards in `1 · 2 · 3` order and wires the whole chain (or an rgthree / Easy-Use LoRA stack) in one `Ctrl+Z` step.

<p align="center"><img src="docs/images/en-combo.webp" width="820" alt="Placing a saved Checkpoint + LoRA + Prompt combo onto the canvas as a wired group"></p>

<!-- guide:prompts -->
#### Edit long prompts as clickable tags — Prompt Studio
Dock **Prompt Studio** beside the canvas, select a prompt node, and edit its positive and negative text live as tag pills: click `+` / `−` to adjust weights, double-click to edit, drag to reorder, type in Chinese, Japanese or other languages to insert English tags automatically, and drag saved prompt cards straight onto canvas prompt boxes. **Translate** over the boxes says which service translates (**Auto**, **DeepL**, **Google Translate (free)** or **MyMemory (free)**, in plain words) and can keep it to one; a DeepL key goes in Settings → Workflows & Tools → Translation.

<p align="center"><img src="docs/images/en-prompt-studio.webp" width="820" alt="Prompt Studio docked beside the canvas: the positive and the negative prompt together as tags, Chinese typed in and added in English, the words of one pack in one frame with the pack's and the model's name; below, a row with the cover of every model on the canvas, ticked in green when its words are in, one opened to show its word packs"></p>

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
Most "AI + image" tools either hide ComfyUI behind a cloud generator or ask an LLM to guess raw node connections from scratch—often breaking your open workflow. AMB takes a practical middle route built around your own ComfyUI library, and since v1.65 the **AI co-pilot** sits on the canvas's right in large, easy-to-read type, privacy in sight from the first word (**Canvas** folds it into a small card on the canvas, the bigger button goes on in the **AI workbench** in AMB's window with your tasks at its left, **Desktop window** keeps it in sight above other apps), so you watch the canvas while the AI works:

- **Your open workflow stays safe.** By default the AI works on a copy tab and your own tab is never touched. Nodes it adds light up on the canvas for a few seconds, and every group of changes carries **Show on canvas** and **Undo these changes**.
- **One conversation in plain words.** The AI's machine steps fold into one line (nodes added, settings changed, links made); runs show progress and Stop; finished pictures appear with what made them (model, LoRAs, size, steps, sampler), and **Results** keeps every picture of the task. A line at the top always says what the AI is doing now. When the AI needs you (approve a step, pick a picture, choose an option, write a line), a **Your turn** strip appears right above the message box.
- **Tested building blocks & Blueprints instead of guesswork.** Rather than inventing fragile graphs, the AI opens **your saved workflows**, **any gallery picture's embedded workflow**, or **Examples & templates**, and extends them with **Ways** tested here (two-pass Tile upscale, mid-way model switch, refine only the character or only the background, enlarge a blurred background with only the character redrawn, crop-and-stitch or LanPaint area repaint, hand repair, background swap, pose/depth control…) plus on-demand **Advice for the AI**. Multi-step plans arrive as a **Blueprint** card you can trim before AMB wires them; `+` beside the message box hands over models, ways, combos, workflows, prompts or pictures with a note.
- **Clear boundaries and privacy.** Open the task menu at the top of the co-pilot and choose **Ask first** to set what the AI may do on its own: a **Careful / Balanced / Hands-off** level or switch by switch (changing the canvas, using the GPU, downloads, online scans, moving model files, custom node packs, untried routes), plus an optional **Local small model** (Ollama / LM Studio) that rewrites sealed prompts or checks pictures on your PC. **Privacy** keeps prompts (`[P1]`), pictures (`[img1]`) and model, workflow & combo names (`[M1]`) local; the eye at the top shows the whole conversation **as the AI got it**, and **Privacy overview** lets items through one by one.
- **A draft first, then the picture (beta).** When words cannot pin down a composition, let the AI draw a draft: you look at it in the co-pilot, say what to change, and it goes on the canvas once you like it. Drafts live in the **Control Library** under **Drafts**, where you can also drop an SVG or a picture exported from Photoshop. No canvas needed either: put the draft in the box on **Home**, write a sentence, press **Draw it**. Most models paint over it; MOSS looks at it as a reference, with the place of each thing written into the prompt. On MOSS, full words with colours plus a box for each thing are the first choice; a draft is a helper for a pose words cannot say. With the free, optional [Anomalous Stage](https://github.com/DemonGatanjieu/Anomalous_Stage), the AI builds the shot in 3D first: a whole scene arrives at once and props are drawn right on it. The **Anomalous Stage** button on that tab has the sentence with which your AI sets it up.
- **Every task in one place.** The **AI workbench** in AMB's window works like a chat app: every task at the left, the ones waiting for you first; press one and its conversation is at the right, ready to go on. To watch the canvas, press **Beside the canvas**.

<p align="center"><img src="docs/images/en-ai-workbench.webp" width="840" alt="The AI co-pilot beside the canvas: four drafts of a floating castle to pick from, the second one picked, Your turn above the message box"></p>

<!-- guide:connect_ai -->
#### Connecting AI apps (MCP)
Antigravity, Claude, Cursor, Cherry Studio, VS Code and other MCP clients connect locally via `http://127.0.0.1:8188/anomalous/mcp` (localhost only). In **Connect an AI**, press **Open Claude**, **Open Codex**, **Open Antigravity** or **Open OpenCode** (those you have are listed) and send the line already written in the new conversation; for other apps, copy that line. You can also choose which tool list the AI receives (**All tools**, **Drawing only** `?tools=core`, or **My pick**). Full setup and tool reference in [docs/guides/mcp.md](docs/guides/mcp.md).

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
| **🏠 Home** | **What shall we draw?** on top: write a sentence, in any language, and press **Draw it**: the picture appears below, with no AI and nothing to wire. A draft can go in the box too, and the picture follows its layout. **Hand to AI** gives the same sentence to your AI. For someone new, **Getting started** comes next: five steps to the first picture, each ticked by what really happened, one press each or **Let an AI finish it**; done, it is gone (the last line of Home and Settings → Backup & Help bring it back). Then **What I have gathered**: your drafts and poses, prompts, models, combos, workflows and pictures, with how many and the latest few; press one to use it again. **+ Import models** is beside it, and model files dropped anywhere on Home are imported too. Last, recent AI tasks and the latest activity. |
| **🧍 Control Library** | Poses, depth maps and composition drafts, read from your pictures too (**Poses** on the rail). Every skeleton is drawn on a grey figure, so you see at a glance how someone stands (the figure is only for you; it never gets into a picture). Click one: a column on the right shows it large, with two ways to use it. **Write a line and draw** takes it to the box on **Home**: say what to draw, and the picture takes that pose, with no canvas needed. **Or on the canvas**, the button says what it will do there: **Swap to this** replaces a pose picture already in use, wires kept; **Wire it in** wires the control into a standard text-to-image workflow (one KSampler, a verified SDXL, SD 1.5 or Anima loader and a known control file); **Place control nodes** adds an internally wired control group right of a workflow AMB cannot wire, for you to connect; **Put on canvas** adds the picture only. Above it are the **Size** (follows the canvas, or the pose's own framing, a ratio or an exact size) and the **Control model** (one of yours, or only the skeleton; remembered per base family). Cards still drag onto blank canvas or onto a LoadImage to add or replace a picture. **Edit pose** (or a double-click) opens a focused editor, taking the whole page until you go back: drag joints as a body moves (bones keep their length; **Pull freely** moves one point alone, **Even out** sets stretched bones right), or choose a whole arm, leg or the whole body and move, turn or size it as one (Shift-click or a Shift-dragged box chooses joints of your own), give it another **Build** (long legs, anime girl) with the pose kept, move the figure, hide or restore joints, mirror and scale. The name is typed over at the top, with whether it is saved beside it; Ctrl+S saves. **New skeleton** starts from a standing figure. To change one already on the canvas, right-click its picture and choose **Edit this pose**; it goes back into the same node. **Body** turns the grey figure off. Drop or paste a PNG for framing, or single-frame AMB or OpenPose JSON to edit body joints. Export editable JSON from the ⋯ menu by its name. Use **Dock to Left** to keep poses beside the canvas. AI can use `get_toolbox(skill="poses")` or search by name with `get_toolbox(skill="poses:wave")`, then `add_nodes(pose_id="wave", pose_options={"adjust":{"left_hand":"higher"},"to":"image"})`. AI saves need your confirmation |
| **🕘 Activity** | Everything Anomalous changed, grouped by day: canvas edits (before → after node values, added/removed nodes, opened workflows, links to AI tasks) and file operations (models, covers, workflows, combos, prompts, images, audio). **Find on canvas** jumps straight to the node; canvas changes offer **Undo** while still current. Your manual canvas edits are not listed. |
| **📦 Models** | Browse models with Civitai covers, trigger words and base model chips; drag model files onto this page (or press **+ Import**) to identify them by header and put them in the right folders. Switch types at the top (Checkpoint, LoRA…; VAE, CLIP and the like under **Other**) or narrow to a subfolder on the left; **+** drops a loader node onto the canvas. Files sharing a Civitai model ID fold into one card with a numbered side arrow (slide out under an orange bar, pin a default version, or turn on **Open all versions** under **Display**); model details open as a clean profile showing **common words in its file** (for LoRAs without Civitai triggers), **settings of its author's examples**, **files it needs beside it** (text encoder & VAE for split-loaded models like Anima/Flux), **Translate** for author descriptions, and **All versions on Civitai** for SHA-256-checked downloads. A model's details open on the newest pictures made with it (**Outputs**), each opening large with its parameters, and list the **Related combos** that use it with their LoRA weights. At the top of the page: **Tidy** (with step 3: **Not in a base model folder**) and **Sources**. |
| **🖼️ Gallery** | Your ComfyUI `output` folder (including background-rendered previews for ultra-large upscales). Search by prompt, model, LoRA, seed, filename or model hash; press a picture to see it large beside its full generation parameters (its **Models** tab checks each model file against the fingerprint saved in the picture), compare two images, drag onto the canvas to restore the workflow, or click **☆** to keep as a workflow, combo or saved prompt. |
| **✨ AI workbench** | Every task at the left (the ones waiting for you first), at the right the conversation with the AI, or the box to start a new task (cards under it say what an AI can do, and one press brings a recent picture along): one plain-words conversation with **Show on canvas** / **Undo these changes**, a **Your turn** strip, **Results**, the eye for what the AI got, and **Ask first** limits. Under the tasks: **AI ways & notes** and **Connect an AI**; **Beside the canvas** goes on with the same task at the canvas's right. |
| **🪡 Workflows** | **Examples & templates** (AMB picks, including `Anima · blurred background, only the character redrawn`, and a ComfyUI templates tab) and **Saves** at the top, followed by saved workflow cards (press one for its details; **Open in New Canvas** or **Append to Canvas** at its foot, `⋯` for **Hand to AI**, Edit, Export, Delete). Details open under **← All workflows** on five pages, **Read, Values, All pictures, Versions and Compare**: the first two keep the pictures at the left and have the same **preset cards** (what each changes, in words; press one and the page follows it), Values also has the **structure flow diagram**, every node's values, changed with a press, Versions compares and restores, Compare puts sets of values side by side from the same seed. `.zip` **recipe packages**, and **Share and import** (share codes, files, pictures; drag-and-drop works too). |
| **🧩 Combos** | Keep a main model, several LoRAs (with exact strengths) and prompts together as one card. **Put on canvas** (or dragging the card) places them as a newly wired node group without touching existing canvas nodes. Cards and details work like the workflows'; a combo's name is changed in place. |
| **✍️ Prompts** | Prompt Studio—full page or docked **Beside the canvas**. Edits selected prompt nodes live as tags: click to weight, double-click to edit, drag to reorder, type in Chinese/Japanese/etc. to translate into English tags, display per-tag translations underneath, add or take out the word packs of the canvas's model and LoRAs with one press (its words stand in one frame that names the pack and the model), or drag prompt cards onto positive (green) / negative (red) boxes. Works as a scratchpad when no prompt node is selected. A prompt just kept from a picture opens right on its card. |
| **🎙️ Voices / 🎧 Audio** | With [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): import GPT-SoVITS characters, click any character card's avatar to set a square cover from the gallery or your computer, assign reference clips per emotion, tune pronunciations, write multi-line scripts under Voice-over, and browse generated clips in the audio gallery. |

The rail is the places to go, always the same seven: Home, Models, Gallery, Workflows, Prompts, Poses and the AI workbench; **Voices** joins them once Anomalous_TTS is installed. **Combos** and **Saves** are tabs of Workflows, and the activity is at the foot of Home (**View all**). The tools are where you need them:

* **Current node** (formerly Node Assistant): select a node and open Anomalous, or press the node's name in its header. It inspects the selected canvas node's model, swaps models from visual cards, inserts one or **multiple numbered LoRAs** at once (as standard chained nodes or into an rgthree Power Lora Loader / Easy-Use stack), and lists the values saved for it in workflows, combos, gallery pictures or by you: each card says which values differ, one press puts them in. On a prompt node it lists **saved prompts** instead, those of the Prompts page too, with their words: **Use this one** puts one in, with Undo. The stage and upstream model appear below the node title. Expand other contexts or search to find sets from another stage, base model, acceleration setup or prompt role.
* **Model Check** (formerly Model Doctor): a bar over the canvas when a workflow lacks a model, and a button at the top of Workflows. It says what it found in one sentence first, then lists what needs you; puts renamed or moved local files back as a workflow opens when they match its SHA-256 fingerprints, and the models you chose by hand for that workflow before (a bar says so, with Undo; **Settings → Workflows & Tools → Put found models back when a workflow opens**) (written by this plugin: **Settings → Workflows & Tools → Record model fingerprints in workflows**, on by default); without fingerprints, offers a file of the same name for you to confirm. Downloads come from Civitai by fingerprint, the workflow's own links or ComfyUI-Manager's model list. [The full rules](docs/guides/model-check-rules.en.md).
* **Saves**: a tab of Workflows, the Canvas Saves comparison page with the live 3-step guide card for the open canvas.
* **Scan**: the **Scan models** button at the top of Models. It hashes model files locally, reads headers (including offline base-model & architecture detection across 25+ newer diffusion families and 300+ model layouts, plus LoRA file-header common words), and fetches Civitai covers, names and trigger words.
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
<summary><b>🆕 What's new in v1.70</b></summary>

- **Control Library: poses and depth maps together.** The Pose Library has a new name and a second tab. **Pose** and **Depth** work the same way: search, drag onto the canvas, swap in place, wire the control in one press, save as a combo. Depth maps wire themselves to a verified depth ControlNet, Union or Anima LLLite, and only when the base model matches. The AI can find and use them too; private tasks do not see personal ones.
- **From a picture.** Choose, drop or paste a photo, or right-click a Gallery picture or a `LoadImage` node, to get an editable pose or a depth map. It runs in the background, never touches your canvas and can be cancelled. A first-time model download asks first and gives the size. Pose or depth nodes that already ran can hand their result to the library, and **How it reads** lets you use a workflow of your own.
- **A pose editor for several people.** The picture a pose was read from lies see-through under the figure (only while editing, never saved in the pose). Add, delete, move or scale one of up to 8 people, start from four new two-person poses, and import files whose joints sit slightly outside the picture.
- **AI ways & notes, with your own cards.** What the AI may use is now one page with two tabs, **Ways** and **Prompt notes**; nothing there needs doing. Write what the AI should remember in a text file and it becomes a card with its own switch, or add AMB's tested cards for Anima and MOSS and the prompt-craft library (by Luxvanyu, MIT), downloaded only after you confirm. See the [cards guide](docs/guides/cards.md).
- **MOSS-Image know-how.** Your AI knows the two files that go with it, how to spare a 6 GB card, and how to place things with words and boxes.
- **Clearer Safety Shield.** Row 4, **Manual rules**, now reads **Show all**, **Blur all** and **Apply rules**, each with a hint. Pictures you covered stay covered in the Control Library.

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

**图库 → 筛选 → 标签** 按图片数量列出常用正向提示词和我的标签。点词多选，打开「设分级」后点词可设为敏感或 R18+。首次统计会在后台读取本地 PNG 元数据。**模型库 → 筛选 → C 站标签** 按当前分类已有的 C 站标签多选，仍可输入 **#** 搜索或点击模型详情里的标签。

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
2. <a id="where-zh"></a>**装好后去哪找**：重启后，画布左上角会多一个小立方体按钮（下图圈出来的那个），点它或按 **Shift + B** 打开窗口。第一次用，**主页** 最上面有一张 **起步清单**，五步带你出第一张图：自己一项项点，或者全交给 AI。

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
顶部自带 **示例与模板**：AMB 精选示例（文生图、两段放大、图生图、局部重绘，自动配好你本机已有的模型），新手装上就能出图；还有 **ComfyUI 官方模板** 标签，能搜 ComfyUI 自带的模板，标出哪些本机能直接跑、缺哪些模型或节点，缺的模型交给模型检查下载。存下的每张工作流卡点开，左边是它出的图，右边先看 **预设卡片**：每张带一张出图，直接写着它改了什么（`1344×768`、`步数 12`）。点一张，图、模型、参数、提示词全跟着变，改了的标 **橙色**，按 **新画布打开** 就是带着这组参数打开。**参数** 页还有清爽的 **结构流程图**：底模、LoRA、控制模型横跨在它们管辖的采样阶段（`① 出底图` → `② 放大重画`）上方，点任意方格就能在下方看它的 `默认 → 当前预设`。数值点一下就能改，模型旁边按 **换一个**，改完底下出来一条：**存回去**、**多存一套预设**、**跑一张看看** 或 **不要了**；在画布上改了也有这一条。想知道哪处改动起了作用，按 **比一比**：同一个种子，原来的、各改一处的、都改的并排看，也能 **两张两张比**，先挑再揭晓；存过的预设也能这样比。还能打成 `.zip` **配方包** 或生成短短一截汉字/字母分享码发给别人（**分享与导入**）。工作流卡和搭配卡一个用法：点卡片看详情，底部 **新画布打开**（搭配是 **放到画布**），其余收在 `⋯` 里。

<p align="center"><img src="docs/images/workflows.webp" width="840" alt="工作流页：官方示例、结构流程图、切换预设后橙色高亮改动阶段及节点参数对比"></p>

<!-- guide:saves -->
#### 想试几种新参数或加个 LoRA，又怕改坏现在这版 —— 画布存档
在画布上右键 → **存档当前工作流**，当前状态就存进画布底部的存档条（也可从 **工作流** 页的 **存档** 标签进入，页首带有“存第 1 版底稿 → 回画布改好，再存新版 → 一起运行，并排看图” 3 步流程条）；接着随便改参数、加节点，点 `+` 再存几版。存档条支持选 **锁种**（同一组种子公平对比）或 **随机**，一键把几个存档按顺序排进队列。**存档** 页把每个存档改了什么和它跑出的图并排摆在一起；点底部存档条的数字 `1`、`2`、`3` 就能在当前标签页秒回那一版——**连输出节点上的预览图也会跟着切回那个存档跑出来的图**（`Ctrl+Z` 可撤回，满意的随时点 **收藏为工作流**）。

<p align="center"><img src="docs/images/saves.webp" width="840" alt="画布存档：并排查看三个存档的参数节点改动与锁种出图，并在底部存档条一键切换回退"></p>

<!-- guide:job_sheet -->
#### 同一张画布连着出一组分镜 —— 任务单
想用同一张画布跑一大串提示词，比如一格一格的漫画分镜？画布右键 → **AMB** → **任务单（批量换提示词）**：右边出来一个侧栏，第 1 格就是画布现在的提示词，点 **+** 复制一格、改掉动作和场景就是下一格；画布上能填提示词的框（正向、反向、其他文本框）都能改，默认正向和反向，别的框在最底下的设置里打勾，每格写什么，跑的时候就整个换进那个框。每格只占一行，写的就是它跟别的格不一样的词。点一格，旁边就打开 AMB 的提示词页专门改这一格（词签、权重、翻译、存好的词），几个框排成小标签点着换，词都在这里打（能一次贴一大段），任务单里标出这一格改了哪几个词；在画布上点哪个提示词节点，两边就换到那个框。关掉时改过的会问保存还是不要。**开始** 跑的是开始时那张画布的副本，一张接一张，你的画布不动；随时 **暂停**、**继续**、**停止**；出的图按格归拢，每组写着这一格改了什么；点星星选中喜欢的，可以只看选中的。分镜跟着这张画布存。也可以让 AI 排任务单（“这几条各跑 4 张”“cfg 4、5 和 6 各跑 3 张”）。

<p align="center"><img src="docs/images/job-sheet.webp" width="840" alt="分镜任务单和提示词栏联动：任务单停在右边，点第 2 格，左边的提示词栏就按词块改这一格，正在改的框亮着琥珀色边"></p>

<!-- guide:combos -->
#### 每次开新图都要重连一遍大模型、LoRA 和起手提示词 —— 搭配
框选画布上的这几个节点，右键 → **AMB** → **存为搭配**，就存成一张搭配卡。下次点 **放到画布**（或直接拖卡片），点哪里就在哪里放出一组连好线的节点，画布原有的东西分毫不动。想在已有节点后面加几个 LoRA？到 **当前节点 → 插入 LoRA** 里连点几张卡片，卡片上的数字 `1 · 2 · 3` 就是串联顺序（装了 rgthree 或 Easy-Use 还能一键塞进同一个 LoRA 堆叠节点），一次 `Ctrl+Z` 整串退回。

<p align="center"><img src="docs/images/combo.webp" width="820" alt="把存好的模型 + LoRA + 提示词搭配一键放到画布上自动连好线"></p>

<!-- guide:prompts -->
#### 提示词一长串逗号，改权重、调顺序眼都花了 —— 提示词工坊
点 **停到画布旁** 把工坊挂在画布左侧，选中任意提示词节点，正负面文本立刻拆成可视化词块：点 `+` / `−` 调权重，双击改字，拖拽换顺序，直接敲中文回车自动译成英文词块加进去，常用词卡还能直接拖进画布的正向（绿框）/ 反向（红框）输入框里。框上面的 **翻译** 用纯文字写着现在用哪家（**自动**、**DeepL**、**谷歌翻译（免费）**、**MyMemory（免费）**），点开可以只用其中一家；DeepL 密钥填在 设置 → 工作流与工具 → 翻译。

<p align="center"><img src="docs/images/prompt-studio.webp" width="820" alt="提示词工坊停在画布旁：正面、负面两个框一起拆成词块，打中文自动加成英文；同一个词包的词圈在一起，写着词包和模型的名字；下面一排是画布上每个模型的封面，词加上了的打绿勾，点开的那个露出它的词包"></p>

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
很多人一听“在 ComfyUI 里接 AI”，第一反应往往是两个顾虑：要么怕它像云端生图软件一样绕开自己的本地模型库，要么怕大模型瞎猜节点连线，把自己辛辛苦苦调好的画布搅得一团糟。AMB 走的是另一条路——**让 AI 当你的操作助手，规矩由 AMB 守住**；1.65 起 **AI 副驾驶** 贴在画布右边，字大好读，隐私从第一句话起就摆在眼前（点 **看画布** 收成画布上的小挂牌，**变大** 就在 AMB 窗口的 **AI 工作台** 里接着看，左边任务、右边对话；**桌面小窗** 盖在别的软件上一直看得见），一边说一边看画布：

- **默认只改“副本”，绝不弄乱你开着的画布。** AI 默认在副本标签页里动手，你原来的标签页一笔不动。它加的节点在画布上亮几秒，每一组改动下面都有 **在画布上看** 和 **撤销这些改动**。
- **一条对话，全是人话。** AI 连着查东西、改画布，合成一行（加了哪些节点、改了几处设置、接了几根线）；跑图时有进度条和停，跑完直接摆出图和用了什么（模型、LoRA、尺寸、步数、采样器），**成果** 里收着这个任务的全部图；最上面一行永远说 AI 现在在干嘛。AI 要你拿主意时（批准、挑图、选一个、写一句），只在留言框上方一条 **轮到你** 里问。
- **不靠瞎猜连线，优先用你的工作流、蓝图与实测“出图方法”。** AI 会直接调用**你存好的工作流及预设**、**图库某张图自带的工作流**，或是开箱即用的 **示例与模板**；需要加功能时，由 AMB 按你已装的节点包搭上实测过的 **出图方法**（Tile 锁图二段放大、半途换模型接着画、换模型只改人物或只改场景、背景虚化的图放大时只重画人物、裁切缝合 / LanPaint 局部重绘、修手先放大再修、换背景、姿势/深度控制……），并配合按需 **给 AI 的建议**。多步流程先给一张 **蓝图** 卡让你删步或换模型，再由 AMB 一次连好线；留言框旁边的 `+` 可以把模型、出图方法、搭配、工作流、提示词或图带着备注交给 AI。
- **权限由「先问我」把关，隐私一眼看清。** 点副驾驶顶部的任务名，选择 **先问我**，可切换 **谨慎 / 平衡 / 放手** 三档，也可逐项开关改画布、用显卡、下载、联网扫描、挪动文件、第三方节点包与未试过的新路线，还能接 **本机小模型**（Ollama / LM Studio）在本地代改密文或看图检查。打开隐私后，提示词（`[P1]`）、图片（`[img1]`）以及模型、工作流与搭配名（`[M1]`）全部留在本机只给代号；点上面的眼睛就是 **AI 视角**，整段对话变成 AI 收到的样子，**隐私一览** 里可以一项项放行。
- **先画草稿，再出图（Beta）。** 构图用话说不清时，让 AI 画一张草稿，在副驾驶里看着说哪里要改，满意了它再接上画布出图。不想管画布也行：把草稿放进 **主页** 的框里，写一句，点 **直接画**。草稿收在 **控制素材库** 的 **草稿** 里：也能把 PS 导出的图或 SVG 拖进去；普通底模拿它当底稿，MOSS 把它当参考，每样东西的位置自动写进提示词。用 MOSS 时，先把词写全、带上颜色，再加坐标框；草稿是姿势用词说不清时的辅助。还可以接上免费、选装的 [异常片场（Anomalous Stage）](https://github.com/DemonGatanjieu/Anomalous_Stage)，让 AI 先用 3D 搭好镜头：场景一次送进来，道具直接画在上面。草稿页右上角的 **异常片场** 里有一段话，发给 AI，它会自己装好、接上。
- **做过的事都在一处。** AMB 窗口里的 **AI 工作台** 像聊天软件一样：左边是全部任务，等你回答的排在前面；点一个，右边就是和它的对话，可以直接接着聊。想看着画布，点 **到画布旁**。

<p align="center"><img src="docs/images/ai-workbench.webp" width="840" alt="AI 副驾驶贴在画布旁：四张浮空城堡草图里挑一张，选了第 2 张，留言框上方是「轮到你」"></p>

<!-- guide:connect_ai -->
#### 接入 AI 软件（MCP）
Antigravity、Claude、Cursor、Cherry Studio、VS Code 等支持 MCP 的客户端可通过本机地址 `http://127.0.0.1:8188/anomalous/mcp` 连接（仅接受本机请求）。在 **连接 AI** 中点 **打开 Claude**、**打开 Codex**、**打开 Antigravity** 或 **打开 OpenCode**（电脑上装了哪个就有哪个），新对话里话已经填好，按发送就行；别的软件复制那一句。还可选 **全部工具**、**跑图精简**（`?tools=core`）或 **我选的** 工具清单。完整配置与工具清单见 [docs/guides/mcp.md](docs/guides/mcp.md)。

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
| **🏠 主页** | 最上面是 **想画什么？**：写一句，中文也行，点 **直接画**，图就出在下面，不用连 AI，也不用接线；框里还能放一张草稿，照着它的构图画。同一句话点 **交给 AI**，就让你的 AI 来做。新装的人接着看到 **起步清单**：五步出第一张图，每一步看实际发生了什么自动打勾，可以一项项点，也可以 **让 AI 帮我做完**；办完就没有了，想再看，主页最下面一行或 设置 → 备份与帮助 里能打开。再下面是 **我攒下的**：草稿和姿势、提示词、模型、搭配、工作流、出过的图，各有多少、最近几张，点开就能再用；旁边有 **＋ 导入模型**，模型文件直接拖到主页也行。最后是 AI 最近做的任务和最新操作记录。 |
| **🧍 控制素材库** | 姿势、深度图和构图草稿，也能从图片里提取，点左侧栏的 **姿势** 打开，每个骨架底下画着一个灰色小人，一眼看得出是什么动作（小人只给你看，不会进图里）。点一张卡片，右边一栏就是它的大图和两种用法：「写一句，照它画」把它带到 **主页** 的框里，写要画什么，出来的人就摆这个动作，不用管画布；「或者放到画布上」，按钮会说明画布现在这样会怎么做：画布上已经在用骨架图时是「换成这个」，原地换图、连线不动；单个标准 KSampler 的文生图（核验过的 SDXL、SD 1.5 或 Anima 底模和控制文件）是「接到画布上」，自动接好控制；接不了的画布是「放一组控制节点」，在工作流右边放一组只连内部线的控制节点，由你接上；没有控制模型时「放进画布」只放骨架图。按钮上面能调「图的大小」（默认跟随画布，也可保留原始构图或选比例、填宽高）和「控制模型」（用你的哪一个，或只放骨架图，按底模记住）。卡片照样能拖到空白处新建加载图像，拖到 LoadImage 上只换图。点「改姿势」或双击卡片进入专注的编辑区（AMB 窗口临时铺满整个页面，返回后恢复），能像动真人一样拖关节（骨头长短不变；「自由拉长」只动一个点，「理顺比例」把拉歪的骨头恢复正常），也能按部位选中整条手臂、整条腿或全身一起移动、转、变大变小（按住 Shift 点或拉框可以自己挑关节），「体型」换成长腿、二次元女孩、小个子或大块头，姿势不变，隐藏和恢复关节，整图移动、缩放、镜像。名字在最上面直接改，旁边写着存没存，Ctrl+S 保存。「新建骨架」从一个站着的骨架开始自己摆；已经放到画布上的，右键那张骨架图选「改这个姿势」，改好放回原来的节点。不想看灰色小人就关掉「人形」。拖入或粘贴 PNG 可调整整图，单帧 AMB 或 OpenPose JSON 可编辑身体关节，名字旁边的 ⋯ 可导出可编辑 JSON。点「侧边停靠」可在画布旁选姿势。AI 用 `get_toolbox(skill="poses")` 查看动作，用 `get_toolbox(skill="poses:挥手")` 按名称找骨架，再用 `add_nodes(pose_id="wave", pose_options={"adjust":{"left_hand":"higher"},"to":"image"})` 放入，AI 保存需要本人确认 |
| **🕘 记录** | 按天列出插件和 AI 做过的全部改动：画布改动（具体哪个节点的什么参数从多少改成多少、增删了哪些节点、关联哪个 AI 任务）与文件操作（模型、封面、工作流、搭配、提示词、图片、音频）。支持 **在画布上找到** 定位节点，没被后续覆盖的画布改动可随时 **撤销**。 |
| **📦 模型** | 带封面、触发词和底模分类条浏览模型，可直接把下载好的模型文件拖进页面（或点 **＋ 导入**）自动认清类型和底模并放进对应目录；类型在最上面切换，VAE、CLIP 这些不常逛的收在 **其他** 里；左侧可按子文件夹筛选，点 **+** 一键往画布放加载器。来自同一 C 站模型页的多个版本自动收成一张卡（点右侧数字展开橙边版本排、图钉固定默认显示版本，**显示** 里可 **展开全部版本**）。档案式详情页展示无触发词 LoRA 的 **文件头里的常用词（推测）**、**作者例图常用设置**、分块加载模型 **还需要的文件**（文本编码器 / VAE）、**作者的介绍分段翻译**，以及 **Civitai 上的全部版本** 按 SHA-256 核对下载。详情一打开就是用它画过的最新几张图（**作品**），点图看大图和参数；还列出用到它的 **关联搭配** 和各自的 LoRA 权重。页面顶上另有 **整理**（含第 3 步“没放进底模文件夹”）与 **来源** 两个标签。 |
| **🖼️ 图库** | 读取 ComfyUI 的 `output` 文件夹（几亿像素超大图由后台子进程做缩略图，浏览不卡）。支持按提示词、模型、LoRA、种子、文件名或模型哈希组合搜索；点一下图就是大图和完整参数（大图的 **模型** 一栏按图里记下的指纹核对每个模型文件）、勾选两张对比工作流差异、拖进画布还原工作流，或点 **☆** 存为工作流、搭配、提示词。 |
| **✨ AI 工作台** | 左边是全部任务，等你回答的排在前面；右边是和 AI 的对话，或者开新任务的输入框（下面的卡片写着 AI 能做什么，最近的图点一张就带上）：一条人话对话（**在画布上看** / **撤销这些改动**）、**轮到你**、**成果**、看 AI 收到什么的眼睛，以及 **先问我** 的权限。任务列表下面还有 **AI 能力与经验** 和 **连接 AI**；点 **到画布旁**，同一个任务在画布右边接着看。 |
| **🪡 工作流** | 顶部是 **示例与模板**（AMB 精选示例，含 `Anima · 背景虚化，只重画人物`，外加 ComfyUI 官方模板标签）与 **存档**，下方是保存的工作流卡（点卡片看详情；底部 **新画布打开** 或 **追加到画布**，`⋯` 里是交给 AI、编辑、导出、删除）。详情页顶上是 **← 全部工作流**，下面五页 **阅读、参数、全部出图、版本、比一比**；前两页左边都是出的图，右边都有 **预设卡片**（写着各自改了什么，点一张整页跟着变）。（**阅读** 是一张写着想法、步骤、模型、关键参数和提示词的配方卡，没写过就按工作流自动起稿，**编辑** 是左纸右盘的拼装台：点或拖右边的零件放到纸上，字在原处改，改完保存；**参数** 有 **结构流程图** 和每个节点的值，点方格只看那一段，点一下数值就能改；**比一比** 用同一个种子把几套数值并排看。）**版本** 里能对比、恢复以前的样子，支持导出 `.zip` **配方包**，或在 **分享与导入** 里收发短分享码、导入文件和图片（直接拖进来也行）。 |
| **🧩 搭配** | 把顺手的主模型、几个 LoRA（连同各自权重）和正反提示词存成一张搭配卡。点 **放到画布** 或拖入画布即生成连好线的独立节点组，绝不改动画布上原有的节点。卡片和详情的用法和工作流一样，搭配名字点一下就地改。 |
| **✍️ 提示词** | 提示词工坊，可全窗口用，也可点 **停到画布旁** 边看节点边改。选中提示词节点后自动拆成词块：单击调权重、双击改字、拖拽排顺序、输入中文/日文回车自动译成英文词块，还能在词块下显示多语种释义；画布上的模型和 LoRA 存了几套词包，旁边就列几套，点一下加上、再点一下拿掉，加进去的词圈在一起，写着是哪个词包、哪个模型的；词卡支持一键加入或拖进画布正/反向输入框，未选节点时可当草稿本写。从图上存下的提示词点“打开”，直接到那一条。 |
| **🎙️ 角色语音 / 🎧 音频库** | 安装 [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS) 后启用：导入 GPT-SoVITS 角色、点角色头像从图库或电脑选图设方形封面、按情绪选参考音频、修读音，在“配音”页写台词直接生成，并在音频库回放管理。 |

左侧栏只放要去的地方，固定七个：**主页**、**模型**、**图库**、**工作流**、**提示词**、**姿势**、**AI 工作台**；装了 Anomalous_TTS 后多一个 **角色语音**。**搭配** 和 **存档** 是工作流页的标签，**记录** 在主页最下面（点 **查看全部**）。工具放在用得着它的地方：

* **当前节点**（原“节点助手”）：选中一个节点再打开 AMB，或点标题栏里写着节点名字的小按钮。跟随画布当前选中的节点，看封面换模型，或点 **加一个 LoRA** 一次勾选多个 LoRA 按 `1 · 2 · 3` 顺序自动串接（装了 rgthree / Easy-Use 可选塞入单个堆叠节点）；下方列出同类节点存过的参数（写明来自工作流、搭配、图片还是自己存的），卡片直接写哪几个值不一样，一键套用。选中提示词节点时列的是**存过的提示词**，提示词页「我存的」也在里面，看得到词，点 **换成这段** 就换上，能撤销。标题下显示当前阶段和上游模型；展开其他使用条件或搜索，即可查看跨阶段、底模、加速 LoRA 或提示词方向的方案。
* **模型检查**（原“模型医生”）：工作流缺模型时画布上方自己提醒，也能在工作流页上面点按钮。先用一句话说结论（用到几个模型、几个在本机、几个要你处理），下面直接是要处理的；打开工作流时，本机改过名或换过目录的同一文件凭 SHA-256 指纹自动换好，你以前给这个工作流亲手选过的模型也照样换上（画布顶部一句话说明，可撤销；**设置 → 工作流与工具 → 打开工作流时自动换上找到的模型**）（指纹由本插件写进工作流：**设置 → 工作流与工具 → 在工作流里记下模型指纹**，默认开启）；没有指纹时列出同名文件让你确认。缺的模型从 C 站（按指纹）、工作流自带的链接或 Manager 清单下载。[完整规则](docs/guides/model-check-rules.md)。
* **存档**：工作流页的一个标签，就是画布存档对比页，页首带当前画布的 3 步流程引导卡，一眼看清每一版改动与出图对比。
* **模型扫描**：在模型页最上面点 **扫描模型**。按文件哈希向 C 站匹配模型信息与封面；离线时可从文件头识别 25+ 新模型架构与 Manager 清单 300+ 真实模型布局，并读取 LoRA 文件头里的常用词（推测）。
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
<summary><b>🆕 v1.70 更新内容</b></summary>

- **控制素材库：姿势和深度图放在一起**：「姿势骨架库」改了名，多了一个标签。「姿势」「深度」用法一样：搜索、拖进画布、原地换图、一键接好控制、存为搭配。深度图会自动接上核验过的 Depth ControlNet、Union 或 Anima LLLite，底模对不上就不接。AI 也能找到并使用；隐私任务看不到个人素材。
- **从图片提取**：选一张照片、拖进来或粘贴，也可以在图库图片或画布 `LoadImage` 上右键，就能得到可编辑的姿势或深度图。在后台跑，不动你的画布，能取消；第一次要下载模型会先问你，写明大小。跑过的姿势或深度节点可以直接把结果收进库；「提取方式」能换成你自己的工作流。
- **能改多个人的姿势编辑器**：提取来的姿势下面垫着半透明原图（只在编辑时看得到，不会存进姿势）。最多 8 人，可以加人、删人，也能单独移动、缩放其中一个；新增四个双人姿势；关节稍微出画的文件也能导入。
- **AI 能力与经验，能放自己的卡片**：AI 会用什么收成一页，分「出图方法」「写词与经验」两个标签，平时不用管。把想让 AI 记住的经验写成一个文本文件就是一张卡，有自己的开关；还能一键添加 AMB 实测的 Anima、MOSS 卡和 prompt-craft 资料库（作者 Luxvanyu，MIT），你点了确认才下载。用法见 [卡片说明](docs/guides/cards.md)。
- **AI 认识 MOSS-Image**：知道它要哪两个配套文件、6 GB 显卡怎么省显存、怎么用词和坐标框摆位置。
- **安全盾更好懂**：第 4 行「手动遮挡」改成「全显示」「全模糊」「按设定」，鼠标停上去各有一句说明。你遮过的图，从里面提取的素材也一样遮着。

</details>

---

### 🧪 Tests (测试)

The plugin's tests live in `tests/`; run the full suite with `node tools/run_tests.mjs` from the plugin folder. See [docs/guides/testing.md](docs/guides/testing.md).  
插件测试位于 `tests/` 目录，在插件根目录运行 `node tools/run_tests.mjs` 即可一次跑完。提 PR 或改代码前请先跑通，详见 [docs/guides/testing.md](docs/guides/testing.md)。

### 📝 License & Branding (开源与品牌声明)

* **Code License (代码授权)**: The source code is released under the [MIT License](LICENSE). 本项目源代码基于 MIT 许可证开源，可自由使用、修改与分发。
* **Branding & Trademarks (商标与品牌保护)**: The name **Anomalous Model Browser** and the official logo identify official releases. Forks should use distinct names/branding. 详见 [Trademark and Brand Policy](TRADEMARKS.md)。
