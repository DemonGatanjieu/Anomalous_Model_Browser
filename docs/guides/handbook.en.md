# Handbook

[中文](handbook.md) · [README](../../README.md)

Every page and feature of Anomalous Model Browser, with the words you see on screen. For the short version, read the [README](../../README.md). A connected AI reads this same text when you ask it how something works.

**On this page:** [What it is](#what-it-is) · [Installing and opening](#installing-and-opening) · [Models](#models) · [Gallery](#gallery) · [Prompts](#prompts) · [Keeping what works](#keeping-what-works) · [Undoing](#undoing) · [Your own AI (optional)](#your-own-ai-optional) · [Voices (optional)](#voices-optional) · [Every page, one by one](#every-page-one-by-one) · [Your computer, network and backups](#your-computer-network-and-backups)

## What it is

<!-- guide:idea -->
**Not another WebUI, not a replacement for ComfyUI — just ComfyUI made easier to use.**

- **Zero custom nodes.** The canvas and nodes stay 100% standard ComfyUI (or node packs you already installed), so any PNG or workflow you export opens cleanly even on a computer without this plugin.
- **Zero lock-in, zero clutter.** Keep using ComfyUI exactly as you do today; leave the tools you do not need alone, or remove the plugin any time and nothing breaks.
- **100% local & undoable.** Daily browsing works without internet, and everything Anomalous or an optional AI task changes is logged in **Activity** with one-click **Undo**.

## Installing and opening

<!-- guide:install -->
### Install, and find it afterwards

1. In **ComfyUI Manager**, search `Anomalous Model Browser`, install it and restart ComfyUI. Or clone it into `custom_nodes`:
   ```bash
   cd custom_nodes
   git clone https://github.com/DemonGatanjieu/Anomalous_Model_Browser.git
   ```
2. **Where to find it**: after the restart a small cube button sits at the top left of the canvas (ringed below). Click it, or press **Shift + B**. On **Home**, **Getting started** takes you to your first picture in five steps: press them one by one, or let an AI do them all.

   <p align="center"><img src="../images/en-entry.webp" width="640" alt="The cube button at the canvas's top left, and the way in through ComfyUI's C menu"></p>

   Can't see the cube? It may have been dragged away, or another entry chosen: ComfyUI's **C** menu → **Extensions → Anomalous Model Browser** has **Open Anomalous Model Browser** and **Reset floating entry position**. To make it easier to spot, go to **ComfyUI Settings → Anomalous Model Browser → Interface**: **Floating entry style** → **Labeled pill** adds the words "Model Browser", **Floating entry size** → **Large**, or **Browser entry mode** → **Top action bar** puts it beside the Run button.
3. Optional: for character voices, install [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS) (`Anomalous TTS` in ComfyUI Manager). Nothing else depends on it.

Scanning reaches Civitai by file hash (no extra Python dependencies). Without internet access, choose **Offline** scan: base models are read directly from file headers, and a later online scan fills in covers and trigger words (see **Cloud servers, network, backups and the sandbox** below).

<!-- guide:open -->
### Opening, shortcuts and updating

Open the browser with **Shift + B** (press again to close), the cube button at the canvas's top left, or **Extensions → Anomalous Model Browser** in ComfyUI's menu. Customize the shortcut, language and launcher style under **ComfyUI Settings → Anomalous Model Browser → Interface**.

**Updating**: click the **Guide** (book icon) button at the top right of the browser, then **Check for updates / switch version** to update to the newest release or roll back to an earlier tag, and restart ComfyUI. The plugin never phones home or checks for updates in the background. [Optional engine installation / 可选引擎安装](native-engine.md)

## Models

<!-- guide:import_models -->
### A new model: drop it in

Drag `.safetensors`, `.gguf`, `.ckpt`, and other model files straight onto the **Models** page (or click **+ Import**). AMB safely reads `.safetensors` and `.gguf` headers (never executing code in pickle formats), identifies the model type (`Checkpoint`, `LoRA`, `Diffusion model`, `Text encoder`, `VAE`, `ControlNet`, `Model patch`…) and base model, lets you review or adjust the destination, and moves files found in Downloads or Desktop straight into the right folder (or copies them from elsewhere) before scanning them automatically. Already dropped models into the wrong place? **Tidy** catches and sorts misplaced files too.

**Models on another drive?** Restart ComfyUI after editing `extra_model_paths.yaml`. In **Models**, choose a type to search all its locations or select one drive on the left. Check **Settings → Model folders** for hidden groups. If two files of the same type have the same relative path, ComfyUI loads the first one in its registered order. Give them different subfolder names to select both on the canvas.

<!-- guide:names -->
### Real names, covers and trigger words

Press **Scan** once: every `.safetensors` model is matched on Civitai by its SHA-256 file hash for its real title, cover, trigger words, and base model badge. Multiple versions of the same model fold into one card with a numbered side tab so you can compare, switch, or pin your favorite version. Open any model to see **author example settings**, **companion files needed** (such as text encoders and VAEs), **paragraph-by-paragraph description translation**, and **common words from the file header** for LoRAs without Civitai trigger words; its details also open on the newest pictures you made with it (**Outputs**) and list the **Related combos** that use it, as cards with each combo's picture and its LoRA weights exactly as saved. Offline header detection also recognizes **25+ newer architectures** (`Flux.2 Dev / Klein 9B / 4B`, `Flux.3 Klein`, `Qwen 2.1`, `Z-Image`, `Lumina 2`, `MOSS Image`, `HiDream-O1`…).

<!-- guide:model_check -->
### Missing models put back (Model Check)

<p align="center"><img src="../images/en-model-check.webp" width="820" alt="Model Check put two renamed models back and says so over the canvas"></p>

Moving or renaming your own models no longer breaks your saved workflows—and when you share workflows or pictures saved with this plugin, **others can match or reinstall the exact models by fingerprint**. **Model Check** checks every workflow you open and changes only two kinds of model by itself, both said on a bar with **Undo**:
- **With fingerprints** (default when this plugin saves workflows or outputs): the exact same file on disk—even renamed or moved to another folder—is recognized by its SHA-256 hash and **put back as the workflow opens**, before ComfyUI marks anything red; truly missing models are looked up on Civitai by fingerprint and hash-verified after download.
- **Your own fixes are remembered**: a model you choose by hand for a missing one (on Model Check's page or in the node's drop-down) is kept for that workflow, so dropping the same workflow in again comes back the way you fixed it. It stays your choice, never proof of the same file.
- **Without fingerprints** (shared by someone without this plugin): same-named files in other folders are offered for you to confirm, row by row or all at once; shared components like VAEs and text encoders are never guessed by name.
- **Downloads** also check links embedded in workflows (such as ComfyUI templates) and ComfyUI-Manager's model list; name-only matches are labeled **Download by name** and only run when you click them.

[How Model Check decides: the full rules](model-check-rules.en.md)

## Gallery

<!-- guide:picture_workflow -->
### How a picture was made

<p align="center"><img src="../images/en-gallery.webp" width="820" alt="The gallery: pictures from the output folder, searched by words, model, LoRA or seed"></p>

Search your `output` folder by prompt words, checkpoint, LoRA, seed, filename, or model hash (even hundred-megapixel upscales stay smooth via background thumbnails), press a picture to see it large beside its full generation parameters (**Picture only**, or `F`, folds the side panels away for just the picture), compare two images, and drag any picture straight onto the canvas to bring back its full workflow.

In **Gallery → Filters**, choose base models and LoRAs by cover. Pick several to match any in each group. Choosing both groups requires a match in each. **More filters** has dates, size, prompts, sampler and file names for models you no longer have. Separate text alternatives with commas. Right-click an image or use **Select** to mark several. The shield in Models and Gallery picks a safety level: **Off** (the default), **Light**, **Standard**, **Green** or **Custom**. Choose **Green** before presenting: only media confirmed safe shows, nothing can be peeked at. The eye temporarily reveals a blurred picture. Check your ratings before sharing the screen.

**Gallery → Filters → Tags** counts images with each positive term and lists your personal tags. Click terms to filter. Turn on **Rate words** and click a term to rate it Sensitive or R18+. Only local PNG metadata is indexed. The first count may take a while. **Models → Filter → Civitai tags** filters by the Civitai tags already stored for the current category. You can also type **#** or click a tag in model details.

Open **Rating settings** from the shield, Settings → Look & Interaction → Gallery, or Gallery filters. **Models** uses whole Civitai tags to rate covers that have no known rating. Cover prompts are ignored. A cover saved by ComfyUI-Lora-Manager has the rating that plugin noted for it. **Gallery** uses positive prompts and keeps your previous words. Each side has its own switches and lists, enabled by default. Pick common terms or paste several, separated by commas or newlines. Turning off a switch keeps your words. Both sides share the shield, while **Manual rules** keeps Models and Gallery separate. Manual ratings take priority. R18+ wins when both lists match. Rules can miss content and never assign SFW. Click a Gallery auto badge to correct a rating or right-click the image to restore automatic rating.

## Prompts

<!-- guide:prompts -->
### Prompt Studio

<p align="center"><img src="../images/en-prompt-studio.webp" width="820" alt="Prompts beside the canvas: the positive and the negative prompt as tags, a LoRA's trigger words together in one frame"></p>

Dock **Prompt Studio** beside the canvas, select a prompt node, and edit its positive and negative text live as tag pills: click `+` / `−` to adjust weights, double-click to edit, drag to reorder, type in Chinese, Japanese or other languages to insert English tags automatically, and drag saved prompt cards straight onto canvas prompt boxes. **Translate** over the boxes says which service translates (**Auto**, **DeepL**, **Google Translate (free)** or **MyMemory (free)**, in plain words) and can keep it to one; a DeepL key goes in Settings → Workflows & Tools → Translation.

<!-- guide:job_sheet -->
### Job sheet: many prompts on one canvas

<p align="center"><img src="../images/en-job-sheet.webp" width="820" alt="A job sheet with three frames; the third is open and the Prompts page edits it"></p>

Many prompts on one canvas instead, like the frames of a comic? Right-click the canvas → **AMB** → **Job sheet (many prompts)**: a sidebar opens with frame 1 holding the canvas's prompt as it is; **+** copies the last frame to change its action and scene; any box on the canvas that takes a prompt (positive, negative, other text boxes) can be changed, positive and negative to begin with, another ticked in the settings at the foot, and each frame's words go into them whole. Each frame is one line that says only what it changes. Press a frame and AMB's Prompt Studio opens beside it to edit that frame (tags, weights, translation, saved prompts), its boxes as tabs, the words typed there (a long text pasted at once) while the sheet marks what is this frame's own; pick a prompt node on the canvas and both sides go to that box. Closing a changed sheet asks whether to save it or not. **Start** runs copies of the canvas as it was, one after another (your canvas stays as it is), with **Pause**, **Go on** and **Stop**; the pictures come back by frame, each saying what it changed; star the ones you like and look at those alone. The frames are kept with the canvas. An AI can hand over a sheet too ("these prompts, 4 each"; "cfg 4, 5 and 6, 3 each").

## Keeping what works

<!-- guide:workflows -->
### Workflows, presets and Compare

<p align="center"><img src="../images/en-workflows.webp" width="820" alt="Saved workflows as cards with their pictures"></p>

**Examples & templates** opens ready-to-run AMB picks (text-to-image, two-pass upscale, img2img, inpaint) on a model you already own, and a **ComfyUI templates** tab that searches ComfyUI's own templates and marks which ones run here, what models or nodes they lack, and fetches the missing models through Model Check. Press any saved workflow card: its pictures are at the left, and at the right come the **preset cards**, each with a picture it made and what it changes in words (`1344×768`, `Steps 12`). Press one and the pictures, models, values and prompts all follow it, changes in **orange**, and **Open in New Canvas** opens the workflow with those values. **Values** adds a compact **structure flow diagram** with models, LoRAs and control bars across each sampling stage (`① Base picture` → `② Enlarge and redraw`): click a box to see its `default → preset` values right underneath. Press a value to change it, or **Change** beside a model; a bar then offers **Save back**, **Save as one more preset**, **Try one picture** and **Discard**, as it does for changes on the canvas. To learn which change did it, press **Compare**: as it was, each change alone and all changes side by side from the same seed, or **Two at a time**, where you pick before you are told; saved presets can be compared too. Apply a preset to the canvas, or export a `.zip` recipe package or a short share code (**Share and import**). Workflow and combo cards work alike: press one for its details; **Open in New Canvas** (or **Put on canvas**) sits at its foot, everything else under `⋯`.

**ComfyUI's own workflows are on this page too.** Those in ComfyUI's own list stand among AMB's cards, marked `ComfyUI`; **All / AMB / ComfyUI** above tells them apart. Press one to see its models, values, pictures and what is missing, with nothing to save first; **Open in New Canvas** opens that very file, and Ctrl+S saves it as always. When you add a tag, a preset or a cover, or hand it to an AI, AMB keeps a copy of its own and says so; the one in ComfyUI stays as it is. The other way, a card's `⋯` → **Copy to ComfyUI** puts it in ComfyUI's list. The two are separate: nothing is kept in step, and a file of the same name is never written over. One workflow has one card: when you changed it in AMB, that is the one shown, and the original is under **ComfyUI**; when you changed it in ComfyUI since, the card says **Changed in ComfyUI**, and its **Versions** show what is different, with **Use that one** to take it over.

**Changing the cover**: point at a card's cover, press **Change the cover** in its corner, then click a picture. The ones made with it come first; the whole gallery and your computer are there too. To change its name, tags or notes along with it, use `⋯` → **Name and cover**.

**A prompt in a language you do not read**: open the workflow and press **In English** beside the prompt. The meaning stands under it, the prompt stays as it is, and what was translated is kept on this computer for the next time.

<!-- guide:saves -->
### Canvas Saves

Right-click the canvas → **Save this state** snapshots the whole workflow onto a compact bar under the canvas (or open the **Saves** tab of **Workflows**, which walks through a live 3-step guide: save version 1 → edit settings, models, or nodes on the canvas & save another → run all & compare side by side); tweak anything and press `+` to save again. Run every save in batch with **Random** or **Locked** seeds for a fair side-by-side test. **Saves** lists what each save changed beside the pictures it made; click `1`, `2` or `3` on the bottom bar to jump back on the same tab—bringing that save's output node previews back too (`Ctrl+Z` returns; **Keep as a workflow** turns a favorite into a workflow card).

<!-- guide:tab -->
### Tab adds the next node

A workflow short of a node or two needs no searching and wiring: click its last node and press **Tab**. What usually comes next shows half clear on the canvas, in a dashed frame; press **Tab** again to put it on, already wired. Keep pressing and you reach the saved picture.

- **↑ ↓** changes the choice, **Esc** leaves, **Ctrl+Z** undoes. While the frame is dashed the canvas has not changed.
- What comes next is counted from the workflows you saved and ComfyUI's own templates, so it grows closer to your habits. Nothing goes online, no AI is used.
- **Your own combos come first.** Say you kept a set of LoRAs: click the main model, press Tab, and the whole set goes in with its strengths.
- **It works in the middle of a wire.** Draw a wire from a socket, keep the button down, and press Tab where you want the node: the wire is let go and what goes at that socket shows at the pointer. Let the button go whenever you like; only the next Tab puts it on. A socket that is wired already gets a second branch. With nothing to suggest you still hold the wire: let go for ComfyUI's own search.
- **It remembers what you wire by hand.** Do the same twice and it leads the list next time, with no workflow saved. Kept on this computer are only the two kinds of node and the socket; never a prompt, a file name or a title.
- **An empty canvas works too.** Click an empty spot and press Tab to pick a whole set of yours, or begin with a model loader.
- Beside the next node there are ready pieces: a LoRA, an upscale, a picture whose pose or depth to follow. When a pack or a model is missing, it says which.
- With a lone sampler, Tab adds the model, the prompts and the empty picture together. Where several wires are possible it does not guess and leaves the input to you.

In text boxes Tab stays as it is. The list speaks the language ComfyUI is set to.

Both switches are in **Settings → Look & Interaction → Canvas: Tab and right-click menu**: the first line turns Tab off; where ComfyUI is not in English, "Tab list in English" shows the nodes' English names, as English tutorials call them.

<!-- guide:characters -->
### Characters (beta): keep someone you like

The second tab of **Workflows**. Pick a picture, give a name, and they are there; words such as hair and eyes are found in the picture, and you can change them.

Open a card, and all of it is there from top to bottom:

- **Who they are**: write a few lines. When you want a story, your AI goes by them.
- **Core prompt**: the words that go into every picture. Show them **Word by word** or **As text** to change them; **Meanings** shows them in your language.
- **Models and LoRAs**: add with **Models / LoRA**. **Add a note** on each says what to watch for, such as "eyes break above 0.85". Where a LoRA has a **Trigger** word, a press puts it into the core prompt and ticks it; another takes it out.
- **The stage**: **Outfits**, **Poses**, **Styles** and **Scenes**; press one of each to choose it. Add outfits and poses as you think of them, a name alone will do. A LoRA made for one outfit goes with that outfit and is used only while it is chosen.

What is chosen stands at the left. Take it along from the top right:

- **Put on canvas**: a wired group of nodes, laid out where you click. When the card has LoRAs and no main model, you are asked which one to use this time.
- **Hand to AI**: gives the card and what you chose to your AI. You can add what you want from it, you see what it gets first, and **Copy it** takes it anywhere else.

This page keeps and combines; it does not draw. To write a sentence and get a picture, use **What shall we draw?** on Home.

- **Follow a pose**: when you add a pose, press **A skeleton, depth map or draft from the library**, and your AI is told which one to follow. The nodes put on the canvas are without it; add it from the library as well.
- **Let AI look at the picture**: your AI writes down traits, outfit and pose from the cover; they go in only when you press **Fill it in**, and come out again with Undo.
- **References and pictures**: references and everything drawn with the card. Point at a picture to make it the cover, a reference, an outfit or a pose. References are for you and your AI; most models that draw do not read them. For a face that stays the same you still need that character's own LoRA.

The base model beside the name says what the card is for. You are told when something you chose is for another one; nothing is changed for you. **Styles** and **scenes** are kept the same way; open a scene and choose **Who is here?** to put someone in it. Covers and references are copies of their own, so clearing the gallery does not lose them.

To use another model, point at its card and press **Change** at the lower right: the strength stays, and Undo brings the old one back. While there is no outfit yet, the stage shows the pictures the card has; press one to make it the first. A negative prompt stands under the core prompt when the card has one. **⋯** at the top right has **Export the card as JSON**. A combo that is really a character comes over from its card's **⋯**, nothing in it changed.

<!-- guide:combos -->
### Combos

Select those nodes on the canvas, right-click → **AMB** → **Save as combo**, and keep them as a card beside the canvas. Press **Put on canvas** (or drag the card) to lay out the wired node group wherever you click without altering existing nodes.

Need several LoRAs on an existing loader? **Current node → Add a LoRA** lets you click multiple LoRA cards in `1 · 2 · 3` order and wires the whole chain (or an rgthree / Easy-Use LoRA stack) in one `Ctrl+Z` step.

## Undoing

<!-- guide:undo -->
### Activity, Undo and the sandbox

Changed your mind? Every change made by Anomalous or an AI task is logged in **Activity** with before → after values, **Find on canvas** and one-click **Undo**.

Want to try something first? **Settings → Backup & Help → Enter the sandbox**: the prompts, workflows, combos, job sheets and AI tasks you save go to a copy, a dashed blue frame shows you are in it, and **Leave the sandbox** throws the copy away with what you had untouched. Anything that would reach outside it (model files and notes, downloads, settings) is refused with the reason.

## Your own AI (optional)

<!-- guide:ai_workbench -->
### The AI workbench

<p align="center"><img src="../images/en-ai-workbench.webp" width="820" alt="The AI beside the canvas, four drafts to pick from"></p>

Most "AI + image" tools either hide ComfyUI behind a cloud generator or ask an LLM to guess raw node connections from scratch—often breaking your open workflow. AMB takes a practical middle route built around your own ComfyUI library, and since v1.65 the **AI co-pilot** sits on the canvas's right in large, easy-to-read type, privacy in sight from the first word (**Canvas** folds it into a small card on the canvas, the bigger button goes on in the **AI workbench** in AMB's window with your tasks at its left, **Desktop window** keeps it in sight above other apps), so you watch the canvas while the AI works:

- **Your open workflow stays safe.** By default the AI works on a copy tab and your own tab is never touched. Nodes it adds light up on the canvas for a few seconds, and every group of changes carries **Show on canvas** and **Undo these changes**.
- **One conversation in plain words.** The AI's machine steps fold into one line (nodes added, settings changed, links made); runs show progress and Stop; finished pictures appear with what made them (model, LoRAs, size, steps, sampler), and **Results** keeps every picture of the task. A line at the top always says what the AI is doing now. When the AI needs you (approve a step, pick a picture, choose an option, write a line), a **Your turn** strip appears right above the message box.
- **Tested building blocks & Blueprints instead of guesswork.** Rather than inventing fragile graphs, the AI opens **your saved workflows**, **any gallery picture's embedded workflow**, or **Examples & templates**, and extends them with **Ways** tested here (two-pass Tile upscale, mid-way model switch, refine only the character or only the background, enlarge a blurred background with only the character redrawn, crop-and-stitch or LanPaint area repaint, hand repair, background swap, pose/depth control…) plus on-demand **Advice for the AI**. Multi-step plans arrive as a **Blueprint** card you can trim before AMB wires them; `+` beside the message box hands over models, ways, combos, workflows, prompts or pictures with a note.
- **Clear boundaries and privacy.** Open the task menu at the top of the co-pilot and choose **Ask first** to set what the AI may do on its own: a **Careful / Balanced / Hands-off** level or switch by switch (changing the canvas, using the GPU, downloads, online scans, moving model files, custom node packs, untried routes), plus an optional **Local small model** (Ollama / LM Studio) that rewrites sealed prompts or checks pictures on your PC. **Privacy** keeps prompts (`[P1]`), pictures (`[img1]`) and model, workflow & combo names (`[M1]`) local; the eye at the top shows the whole conversation **as the AI got it**, and **Privacy overview** lets items through one by one.
- **A draft first, then the picture (beta).** When words cannot pin down a composition, let the AI draw a draft: you look at it in the co-pilot, say what to change, and it goes on the canvas once you like it. Drafts live in the **Control Library** under **Drafts**, where you can also drop an SVG or a picture exported from Photoshop. No canvas needed either: put the draft in the box on **Home**, write a sentence, press **Draw it**. Most models paint over it; MOSS looks at it as a reference, with the place of each thing written into the prompt. On MOSS, full words with colours plus a box for each thing are the first choice; a draft is a helper for a pose words cannot say. With the free, optional [Anomalous Stage](https://github.com/DemonGatanjieu/Anomalous_Stage), the AI builds the shot in 3D first: a whole scene arrives at once and props are drawn right on it. The **Anomalous Stage** button on that tab has the sentence with which your AI sets it up.
- **Every task in one place.** The **AI workbench** in AMB's window works like a chat app: every task at the left, the ones waiting for you first; press one and its conversation is at the right, ready to go on. To watch the canvas, press **Beside the canvas**.

<!-- guide:connect_ai -->
### Connecting an AI app (MCP)

Antigravity, Claude, Cursor, Cherry Studio, VS Code and other MCP clients connect locally via `http://127.0.0.1:8188/anomalous/mcp` (localhost only). In **Connect an AI**, press **Open Claude**, **Open Codex**, **Open Antigravity** or **Open OpenCode** (those you have are listed) and send the line already written in the new conversation; for other apps, copy that line. You can also choose which tool list the AI receives (**All tools**, **Drawing only** `?tools=core`, or **My pick**). Full setup and tool reference in [docs/guides/mcp.md](mcp.md).

## Voices (optional)

<!-- guide:voices -->
### Character voices (Anomalous_TTS)

With the optional companion node pack [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): manage GPT-SoVITS characters with a reference clip per emotion, set square character covers, fix pronunciations, and generate dialogue lines from a script page. Nothing else in Anomalous Model Browser depends on it.

## Every page, one by one

<!-- guide:pages -->
Every page has an icon on the left rail; when docked beside the canvas, drag the window's right edge (`480px` minimum, double-click to reset to `660px`) to resize.

#### Home

<p align="center"><img src="../images/en-home.webp" width="820" alt="Home: a box to write what to draw, and what you have gathered"></p>

**What shall we draw?** on top: write a sentence, in any language, and press **Draw it**: the picture appears below, with no AI and nothing to wire. A draft can go in the box too, and the picture follows its layout. **Hand to AI** gives the same sentence to your AI. For someone new, **Getting started** comes next: five steps to the first picture, each ticked by what really happened, one press each or **Let an AI finish it**; done, it is gone (the last line of Home and Settings → Backup & Help bring it back). Then **What I have gathered**: your drafts and poses, prompts, models, characters, workflows and pictures, with how many and the latest few; press one to use it again. **+ Import models** is beside it, and model files dropped anywhere on Home are imported too. Last, recent AI tasks and the latest activity.

#### Control Library

<p align="center"><img src="../images/en-poses.webp" width="820" alt="The pose library, one pose open at the right"></p>

Poses, depth maps and composition drafts, read from your pictures too (**Poses** on the rail). Every skeleton is drawn on a grey figure, so you see at a glance how someone stands (the figure is only for you; it never gets into a picture). Click one: a column on the right shows it large, with two ways to use it. **Write a line and draw** takes it to the box on **Home**: say what to draw, and the picture takes that pose, with no canvas needed. **Or on the canvas**, the button says what it will do there: **Swap to this** replaces a pose picture already in use, wires kept; **Wire it in** wires the control into a standard text-to-image workflow (one KSampler, a verified SDXL, SD 1.5 or Anima loader and a known control file); **Place control nodes** adds an internally wired control group right of a workflow AMB cannot wire, for you to connect; **Put on canvas** adds the picture only. Above it are the **Size** (follows the canvas, or the pose's own framing, a ratio or an exact size) and the **Control model** (one of yours, or only the skeleton; remembered per base family). Cards still drag onto blank canvas or onto a LoadImage to add or replace a picture. **Edit pose** (or a double-click) opens a focused editor, taking the whole page until you go back: drag joints as a body moves (bones keep their length; **Pull freely** moves one point alone, **Even out** sets stretched bones right), or choose a whole arm, leg or the whole body and move, turn or size it as one (Shift-click or a Shift-dragged box chooses joints of your own), give it another **Build** (long legs, anime girl) with the pose kept, move the figure, hide or restore joints, mirror and scale. The name is typed over at the top, with whether it is saved beside it; Ctrl+S saves. **New skeleton** starts from a standing figure. To change one already on the canvas, right-click its picture and choose **Edit this pose**; it goes back into the same node. **Body** turns the grey figure off. Drop or paste a PNG for framing, or single-frame AMB or OpenPose JSON to edit body joints. Export editable JSON from the ⋯ menu by its name. Use **Dock to Left** to keep poses beside the canvas. AI can use `get_toolbox(skill="poses")` or search by name with `get_toolbox(skill="poses:wave")`, then `add_nodes(pose_id="wave", pose_options={"adjust":{"left_hand":"higher"},"to":"image"})`. AI saves need your confirmation

#### Activity

Everything Anomalous changed, grouped by day: canvas edits (before → after node values, added/removed nodes, opened workflows, links to AI tasks) and file operations (models, covers, workflows, combos, characters, prompts, images, audio). **Find on canvas** jumps straight to the node; canvas changes offer **Undo** while still current. Your manual canvas edits are not listed.

#### Models

<p align="center"><img src="../images/en-models.webp" width="820" alt="The Models page: covers, names, versions and base models"></p>

Browse models with Civitai covers, trigger words and base model chips; drag model files onto this page (or press **+ Import**) to identify them by header and put them in the right folders. Switch types at the top (Checkpoint, LoRA…; VAE, CLIP and the like under **Other**) or narrow to a subfolder on the left; **+** drops a loader node onto the canvas. Files sharing a Civitai model ID fold into one card with a numbered side arrow (slide out under an orange bar, pin a default version, or turn on **Open all versions** under **Display**); model details open as a clean profile showing **common words in its file** (for LoRAs without Civitai triggers), **settings of its author's examples**, **files it needs beside it** (text encoder & VAE for split-loaded models like Anima/Flux), **Translate** for author descriptions, and **All versions on Civitai** for SHA-256-checked downloads. A model's details open on the newest pictures made with it (**Outputs**), each opening large with its parameters, and list the **Related combos** that use it with their LoRA weights. At the top of the page: **Tidy** (with step 3: **Not in a base model folder**) and **Sources**.

#### Gallery

Your ComfyUI `output` folder (including background-rendered previews for ultra-large upscales). Search by prompt, model, LoRA, seed, filename or model hash; press a picture to see it large beside its full generation parameters (its **Models** tab checks each model file against the fingerprint saved in the picture), compare two images, drag onto the canvas to restore the workflow, or click **☆** to keep as a workflow, combo or saved prompt.

#### AI workbench

Every task at the left (the ones waiting for you first), at the right the conversation with the AI, or the box to start a new task (cards under it say what an AI can do, and one press brings a recent picture along): one plain-words conversation with **Show on canvas** / **Undo these changes**, a **Your turn** strip, **Results**, the eye for what the AI got, and **Ask first** limits. Under the tasks: **AI ways & notes** and **Connect an AI**; **Beside the canvas** goes on with the same task at the canvas's right.

#### Workflows

**Examples & templates** (AMB picks, including `Anima · blurred background, only the character redrawn`, and a ComfyUI templates tab) and **Saves** at the top, followed by saved workflow cards (press one for its details; **Open in New Canvas** or **Append to Canvas** at its foot, `⋯` for **Hand to AI**, Name and cover, Copy to ComfyUI, Pack it for others, Delete), then the workflows **Saved in ComfyUI**. Details open under **← All workflows** on five pages, **Read, Values, All pictures, Versions and Compare**: the first two keep the pictures at the left and have the same **preset cards** (what each changes, in words; press one and the page follows it), Values also has the **structure flow diagram**, every node's values, changed with a press, Versions compares and restores, Compare puts sets of values side by side from the same seed. `.zip` **recipe packages**, and **Share and import** (share codes, files, pictures; drag-and-drop works too).

#### Characters

<p align="center"><img src="../images/en-characters.webp" width="820" alt="Characters (beta): bio, core prompt, dedicated LoRA notes, and outfit stage"></p>

**Characters**, **styles** and **scenes** as large pictures with a name. Open a card to see its full sheet: the current assembly summary, cover, and references on the left; bio, core prompt, models and LoRAs (with pitfall notes and trigger-word toggles), and the **Outfits**, **Poses**, **Styles** and **Scenes** stage on the right. This page keeps and combines—it does not draw; take what you chose from the top right with **Put on canvas** or **Hand to AI** (or **Copy it**). It warns beforehand when a model is missing or a LoRA targets another base model. **⋯** at the top right has **Export the card as JSON**, card type switching, and Delete (to the Recycle Bin).

#### Combos

To save effort: a few nodes you picked, or a prompt with its main model, LoRAs and their strengths, kept as a card; **Put on canvas** lays them out as a newly wired node group, and existing nodes are never touched. An opened card has its cover and the pictures made with it on the left, your note, the prompt and the models on the right; changes save themselves, and the name is changed in place. One that is really a character, a style or a scene goes to **Characters** from its **⋯**.

#### Prompts

Prompt Studio—full page or docked **Beside the canvas**. Edits selected prompt nodes live as tags: click to weight, double-click to edit, drag to reorder, type in Chinese/Japanese/etc. to translate into English tags, display per-tag translations underneath, add or take out the word packs of the canvas's model and LoRAs with one press (its words stand in one frame that names the pack and the model), or drag prompt cards onto positive (green) / negative (red) boxes. Works as a scratchpad when no prompt node is selected. A prompt just kept from a picture opens right on its card.

#### Voices / Audio

With [Anomalous_TTS](https://github.com/DemonGatanjieu/Anomalous_TTS): import GPT-SoVITS characters, click any character card's avatar to set a square cover from the gallery or your computer, assign reference clips per emotion, tune pronunciations, write multi-line scripts under Voice-over, and browse generated clips in the audio gallery.

The rail is the places to go, always the same seven: Home, Models, Gallery, Workflows, Prompts, Poses and the AI workbench; **Voices** joins them once Anomalous_TTS is installed. **Characters**, **Combos** and **Saves** are tabs of Workflows, and the activity is at the foot of Home (**View all**). The tools are where you need them:

* **Current node** (formerly Node Assistant): select a node and open Anomalous, or press the node's name in its header. It inspects the selected canvas node's model, swaps models from visual cards, inserts one or **multiple numbered LoRAs** at once (as standard chained nodes or into an rgthree Power Lora Loader / Easy-Use stack), and lists the values saved for it in workflows, combos, gallery pictures or by you: each card says which values differ, one press puts them in. On a prompt node it lists **saved prompts** instead, those of the Prompts page too, with their words: **Use this one** puts one in, with Undo. The stage and upstream model appear below the node title. Expand other contexts or search to find sets from another stage, base model, acceleration setup or prompt role.
* **Model Check** (formerly Model Doctor): a bar over the canvas when a workflow lacks a model, and a button at the top of Workflows. It says what it found in one sentence first, then lists what needs you; puts renamed or moved local files back as a workflow opens when they match its SHA-256 fingerprints, and the models you chose by hand for that workflow before (a bar says so, with Undo; **Settings → Workflows & Tools → Put found models back when a workflow opens**) (written by this plugin: **Settings → Workflows & Tools → Record model fingerprints in workflows**, on by default); without fingerprints, offers a file of the same name for you to confirm. Downloads come from Civitai by fingerprint, the workflow's own links or ComfyUI-Manager's model list. [The full rules](model-check-rules.en.md).
* **Saves**: a tab of Workflows, the Canvas Saves comparison page with the live 3-step guide card for the open canvas.
* **Scan**: the **Scan models** button at the top of Models. It hashes model files locally, reads headers (including offline base-model & architecture detection across 25+ newer diffusion families and 300+ model layouts, plus LoRA file-header common words), and fetches Civitai covers, names and trigger words.
* **Settings**: language (switches live across every page, the co-pilot and the Saves bar), interface scale, theme, thumbnails, video covers, model download mirrors, backups, and **Report a problem** (pre-filled with version & GPU info).

## Your computer, network and backups

<!-- guide:light -->
### What it takes from the computer

**Zero VRAM, light on your computer**: the plugin itself loads no AI models and takes **zero VRAM** away from image generation; grids use cached thumbnails rather than full originals, and browser image memory is released 90 seconds after closing the window. Optional voice models in `Anomalous_TTS` yield VRAM automatically whenever ComfyUI generates images, or completely on **Unload models**. An optional **fast engine** (a small Rust program) speeds up a model's Outputs, its related combos and the gallery's keep marks; without it, plain Python does all of it. **Settings → Models & Network → Fast engine** says which one runs, and **Download and install** fetches the official build only when you press it (through your proxy, its SHA-256 checked).

<!-- guide:network -->
### Cloud servers, network, backups and the sandbox

**On a cloud server (AutoDL, RunPod…):** overseas servers work out of the box; servers in mainland China only in part (Civitai is mostly out of reach there; see the `civitai.red` fallback and `hf-mirror.com` below). Tested on one AutoDL server so far. Opened from another machine, the plugin defaults to read-only for safety; connect via an SSH tunnel so ComfyUI sees `127.0.0.1`, or read [docs/guides/cloud-server.md](cloud-server.md).

**Network:** Civitai scanning and Google prompt translation require network access (when `civitai.com` is unreachable, the plugin tries `civitai.red` automatically; **Offline** scan works without internet and reads base models from file headers). For Hugging Face downloads in mainland China, enable **Settings → Models & Network → Model downloads → Hugging Face mirror (`hf-mirror.com`)**. Daily browsing of models, gallery, workflows, saves and combos requires **no network**.

**Backups:** **Settings → Backup & Help → Export** packs your saved workflows, presets, canvas saves, combos, characters (with their pictures), prompts, node values, and custom model names/notes/covers into a single `.zip` for cloud drives or a move to another PC. **Import** never deletes anything: a file that differs from the backup's stays unless you choose to take the backup's (yours then goes to the Recycle Bin). A backup also lists your models with their fingerprints, so on a new computer the missing ones can be looked up and downloaded again. Data lives under `workflows/anomalous_*` inside your ComfyUI `user` folder.

**Sandbox:** **Settings → Backup & Help → Enter the sandbox** to try things without keeping them: what you save goes to a copy, thrown away when you leave; changes to model files, downloads and settings are refused while you are inside.
