# Frontend Architecture

Models search includes local Civitai labels. A leading `#` selects an exact tag, including spaces. Suggestions come from the loaded models in the current scope. Clicking a label on a model detail page returns to the filtered grid.
模型搜索框输入 `#` 可查看当前范围的 C 站标签候选。详情中的标签可以直接筛选同类模型，不会写入提示词。

Read this document for changes under `web/`, browser entry modes, panel state,
localization, media, or explicit canvas mutations.

Gallery combines personal tags with local positive terms counted once per PNG. Models filters the loaded category by Civitai tags (`model_tag_rank.js`, `ui_model_tag_filter.js`: structural stop list + discriminating-power ranking), search query, base model, and optional metadata status, file format and cover rating (`model_filter.js`, `ui_model_filter.js`) before grouping versions, then sorts grouped entries by display name, file `mtime`, or size. Cover ratings are fetched lazily in chunks of 128 via `/anomalous/media_marks/read` only when a rating filter is active and clear on `amb-marks-reload`. Models page bars and card overlays follow browser-local display preferences (`model_display_prefs.js`, `ui_model_display.js`, synced between the toolbar popover and Settings). Each group matches any selected value. The rules editor captures the scope and rating level when a word is picked. Each side has its own draft and suggestions. One save queue publishes both sets with a common revision. Successful writes refresh masks and clear temporary reveals. The shield and manual veils remain shared.

图库按正向词和人工标签筛选，模型库在版本分组前按当前分类的 C 站标签（内置结构词过滤、高占比降噪与区分度排序）、搜索词、底模及可选资料状态、文件格式与封面分级过滤，再按名称、修改时间或文件大小对分组结果排序。封面分级仅在勾选分级筛选时按 128 条分批向 `/anomalous/media_marks/read` 读取，规则或标记变更时自动失效。模型页底模栏、卡片文件名行与角标显隐由 `model_display_prefs.js` / `ui_model_display.js` 按浏览器记忆并在工具栏「显示」浮层与设置页间即时同步。组内任选，组间同时满足。盾牌、设置、图库筛选打开同一管理面板。模型与图库各自保留草稿和候选，点词时确定所属页面与档位，按顺序提交。保存成功后同步两侧规则并重算遮罩、收起临时查看。盾牌和手动隐藏、模糊仍共用。

Gallery opens the shared AMB card picker above the filter dialog with a nested native dialog. The local quick index loads on demand. Done updates the draft, Escape discards the current picker edits, and Apply sends only relative paths for the selected files. Dates, sizes, prompts, sampler and manual file names live under More filters. Both Gallery and Models use keyboard-accessible themed suggestions.

图库点选底模或 LoRA 时才读取本地模型索引。复用 AMB 模型卡片，在当前筛选窗口上方多选。按 Esc 取消本次改选，点「好了」写回草稿，应用筛选时仅传所选文件的相对路径。日期、尺寸、提示词、采样器和手填文件名放在「更多条件」。图库与模型库共用跟随主题、支持键盘的候选列表。

## Bootstrap and module ownership

`web/modules/ai_task_status.js` derives confirmed task execution state.
`web/modules/ui_ai_run_live.js` draws a running run for the timeline and live status view: bar and percent, time left and per step, VRAM, the console's note and last lines in a
`<details>`, the stop button (`POST /anomalous/ai_tasks/{id}/runs/{step}/stop`), and the step's size `estimate`
with its warnings (also kept after the run). `web/modules/ui_ai_run_map.js` draws a run's `map` under its step
(one line, the changes as chips, the boxes in a `<details>`, scaled to the column) and for a `run_map` stage block
(the panel ctx's `stepOf`). `web/modules/mcp_task_tab.js` wraps each page action in `mcp_bridge.js`: with the task's
mode "new", it clicks the task tab's button in `.workflow-tabs` (falling back to `Workspace.NextOpenedWorkflow`)
and waits for `activeWorkflow` to be it. A missing or unactivatable recorded tab fails the action;
it never substitutes the current workflow. Only a task without a recorded tab copies
`app.graph.serialize()` into a new tab before its first change. Missing-model downloads follow
the same task tab as reads and runs. Explicit `new_workflow` / `open_workflow` can replace the tab; the outcome
reports `tab`. `ui_ai_task_canvas.js` is the header's mode switch and tab chip.
The header shares progress with the timeline. Websocket updates also update the in-memory
step; a five-second visible-page refresh recovers missed events. The loop stops when the
workbench/page is hidden or removed, and resumes on open or browser visibility return.
Unended tasks with no active step await an update; silence never means completion.

`mcp_run.js` follows one native `app.queuePrompt` request through a temporary `api.queuePrompt` wrapper that
keeps the original receiver/arguments and collects only that batch's responses. Ours is the request announced by
`promptQueueing` inside the call (both the app-held queue and newer `QueueSubmission`), or, when another extension
awaits before the native method, the first later one of our batch size; `app.nextQueueRequestId` only bounds the ID from
below. Its `promptQueued` ends the batch. Until it is announced, and on a frontend announcing nothing, the first
`batch` submissions are ours (the native queue sends a batch before the next request it holds), ending after the last
one; another request announced first stops that until ours comes. A busy queue is refused up front when visible
(`app.processingQueue`, `app.queueSubmission.processingQueue`) and seen at our announcement when an extension
delayed it; a hidden one answers `false` at once, and our calls wait one tick for that answer, so another batch's prompts
are never taken or cut. The receipt can return before the native queue finishes later manual work; the native promise
stays error-handled; cleanup restores the API and removes both listeners on all exits. A run that sends nothing, or a
late `false`, ends with an error receipt. Seed changes, widgets and serialization remain host-owned.

Share and import is the Workflows page's ⇅ (`ui_share.js`). Its share code
(`share_code.js`, no DOM) is AMB2: the workflow's lean form — node id, type, widget values,
position to 10 px, and only what differs from a fresh node of the type (`LiteGraph.createNode`
serialized as the template; a node pack's node always keeps its ports, so its links survive on
a computer still lacking the pack), links by slot, groups, the `anomalous_*` extras — deflated
and spelled as Chinese characters (14 bits each, U+4E00..U+8DFF, a first byte marking the
padding) or base64url. Encoding rebuilds the workflow from the lean form and compares
(`sameWorkflow`); subgraphs, native reroutes or any difference make the code hold the whole
workflow. AMB0/AMB1 codes still decode. The same dialog imports a pasted code or workflow JSON,
a dropped or chosen workflow file or image (`app.handleFile`), or a backup .zip
(`ui_backup.js`). It is independent of the paused Recipe package import/export.

`web/modules/app_graph_hook.js` owns the single shared `app.loadGraphData` subscriber wrapper (`onGraphLoad`, returning an unsubscribe function) so `usage_notes.js` and `review_sandbox.js` react after graph loads without clobbering each other on enter or exit.
`web/modules/ui_copilot_sync.js` owns the AI co-pilot's task polling, beat timer, `anomalous.ai_task` live event sync, start/handoff screens, message box and rail rendering for `ui_copilot.js`.
`web/modules/ui_tts_import_flow.js` owns the draft/row state, placement, grouping, batching, inspection and commit flow for the GPT-SoVITS import window (`ui_tts_import.js`).

ComfyUI loads JavaScript in the extension `WEB_DIRECTORY` as ES modules.
`web/main.js` registers `Anomalous.ModelBrowser` and coordinates host hooks.
`browser.js` defines the browser class and binds extracted feature methods;
`browser_entry.js` owns the single browser instance and all entry presentation,
including `window.anomalous_open_voice(character)`, which the Anomalous_TTS node's
character menu calls to open one character's voice card (`browser.openVoice`; the
node pack documents it in its `docs/INTERFACE.md` §6);
`interface_settings.js` owns locale and theme preferences. A syntax error or duplicate
top-level declaration in any imported module can prevent registration and make
the entire entry disappear. For affected modules, validate syntax and module linking
via Node's experimental VM modules (`vm.SourceTextModule`) and verify
the real ComfyUI runtime creates the configured entry. Floating trigger styling in
the ordered stylesheet bundle rooted at `web/styles.css` uses dynamic `1em` SVG
scaling and flex centering to guarantee
consistent visual presentation across all configured trigger sizes. The unsaved
default position is defined in CSS outside the sidebar dock; `browser_entry.js`
drags with pointer capture and only persists real drags, and `entry_controls.js`
validates and clamps saved coordinates (`clampFloatingTriggerPosition`). Resetting
the position clears the saved coordinates so the CSS default applies again.

Web modules are imported by plain relative paths. Do not add `?v=` query strings to
module imports: a different URL is a second module instance with its own state.
Freshness comes from the `Cache-Control: no-cache` header on this plugin's files.

Major UI panels live in `web/modules/ui_*.js`. Shared browser state remains on
the `AnomalousBrowser` instance. Pure parsing, normalization, comparison, and
transaction helpers remain in focused modules rather than acquiring DOM state.

`ui_sidebar.js` assembles the browser window and places the model folder column
(`ui_folder_list.js`, the current type's folders only); the left
icon rail (`ui_shell_rail.js`), page navigation and the list column's open state
(`ui_shell_nav.js`), the home page (`ui_home.js`) and the window frame
(`ui_shell_frame.js`) are their own modules. Every page change goes through
`owner.goTo(page)`. `ui_settings_hub.js` owns the display preferences behind
`owner.displayPrefs`, which the settings page (`ui_settings_page.js`) changes.
The Prompt Studio shortcut (its command and setting ids still say "materials") is a
native ComfyUI command/keybinding; a deferred window-key fallback invokes the same
command path only when the host did not open the studio, so handled shortcuts are not executed twice.
`ui_browser_navigation.js` owns shared panel hiding, recoverable detail cleanup,
and workspace return. `ui_scan_page.js` owns the scan page and `scan_runner.js` scan launch and polling (an online scan first goes through `scan_connection.js`: Civitai reachable, or the user picks scanning from the files),
`ui_folder_manager.js` is the settings page's Model folders view (grouping mode,
visibility and order, saved on each change; `setFolderShown` is one switch of it, for the Models page), opened from Settings or straight from the Models page (Back then returns there). Public entry functions remain
browser-instance methods so existing actions share current browser state.

Update-guide content and UI lifecycle are separate modules. The header and Help
open it only on explicit user action; browser close disposes it. Read
[update-guide.md](update-guide.md) before changing guide IDs, steps, persistence,
or sidebar icon/label transitions. Do not embed guide logic in the main/sidebar
bootstrap or reuse its content version as a feature flag.

The main surfaces are:

- Sidebar shell: navigation and persistent scan controls; focused child modules
  own the scan page, folder manager, and help dialog.
- Grid and model detail: model browsing plus coordinated detail display in
  `ui_detail.js` (its head with the actions in `model_detail_head.js`; above the description
  `ui_model_guide.js`: Civitai's trigger words, else the words the LoRA's file suggests, dashed
  as a guess, its author's example settings and, for a model loaded in parts, the text encoder
  and VAE it needs with the file of that name found here, from `GET /anomalous/model_guide`
  once per page, a newer page cancelling it), metadata editing in
  `ui_model_editor.js` and `ui_model_editor_sources.js`; `model_widget_path.js` puts a
  model path into a loader's widget. The scan page's model picker is `ui_scan_picker.js`, its settings card `ui_scan_settings.js`; opened afresh, the page shows the last counts at once (`?quick=1`) with "showing the last counts while they are updated", then the fresh ones; before any, a count slower than 400 ms shows "counting your models" instead of a blank page. "Found on Civitai" opens a list of those models with a box to find one by name (`/anomalous/scan_matched`, read when it opens).
- Gallery: generated outputs (pictures and videos; All / Pictures / Videos beside the search
  and the hidden formats in Settings, `gallery_filter.js` + `ui_gallery_filter.js`) and the
  full-screen Image Detail Studio Workbench, for pictures only.
  Gallery filters live in the view. One abortable request owns its current cursor.
  A card's reveal may follow that same output into the workbench. Closing it re-locks both.
  单击眼睛后打开同一张大图可继续看，关闭详情会重新遮住。显示限制开启时不预载相邻大图。
  On navigation
  temporary reveals expire. Protected media are hidden before paint, then rated in visible batches.
  图库筛选仅保留在当前视图，过期查询不回填。遮罩按图临时揭示，切页、关闭详情或切换模式时重置。
  `ui_gallery_card.js` builds each output's card; its star and the workbench's Keep open
  `ui_keep_menu.js`, which keeps the image as a Workflow Recipe, a combo or its prompts
  (`image_keep.js`; `GET /anomalous/kept_images` says what each image was kept as). The
  gallery's Kept switch (`ui_gallery_filter.js`, `gallery_filter.js`) lists only the kept
  images (`gallery_images?kept=1`, `kept_images.kept_keys`).
  `ui_gallery_detail.js` owns its singleton lifecycle and cache, `ui_image_stage.js`
  owns header/zoom/filmstrip interaction, and `ui_image_inspector.js` owns metadata tabs.
  The filmstrip shares the output grid’s thumbnail URL and available file timestamp. Adjacent
  stage previews use the same URL as the selected picture. Only PNGs enter workflow inspection;
  file timestamps also distinguish revisions in the workbench metadata cache.
  `ui_output_models.js` loads library candidates on the Models tab, reads SHA-256 from the embedded workflow and opens the selected model with focus on Back to image. Returning restores the model action; closing the gallery workbench restores the originating card’s details button. The gallery can recover this button by output path after a redraw, using the card’s layout position to restore its scroll offset.
  `web/modules/ui_prompt_candidates.js` renders the image Prompts panel and fetches candidate fields on activation with the current image lifetime.
  `web/modules/prompt_candidate_visibility.js` keeps up to 512 versioned field identities per browser and synchronizes active tabs. Unstable fields and unavailable storage use session memory.
- Workspace: Combos (搭配, formerly Prompt Notes) and Workflow Recipes. The combo list, workspace/persistence, editing, and canvas use are separated
  across `ui_combos.js`, `ui_notebooks.js`, `ui_notebook_editor.js`, and
  `notebook_canvas.js`; a default combo's `data.loraNode` ('core', 'rgthree', 'easy'; none is 'core')
  says which LoRA node it is laid out with (`lora_nodes.js`; one this ComfyUI lacks falls back to
  'core' and says so after placing), chosen under New or in its editor (`ui_lora_node_choice.js`,
  shown only when there is a choice). A Power Lora Loader in a node structure keeps its rows as
  the node's `rows` and each row's LoRA as a slot with `field: 'lora'`; its rows are made again
  (`addNewLoraWidget`) before the slots are filled. Put on canvas lays a combo out as a new wired group of nodes (Esc while it
  follows the pointer removes it; the activity log holds back while `owner.placingCombo` is set) and
  never changes nodes already on the canvas (values of an existing node are changed in
  Current node). A combo never changes a value either: what was saved is what goes down
  (AGENTS.md, 功能原则). A combo with a node structure (`combo_structure.js`, `ui_combo_structure.js`)
  keeps every picked node but subgraphs, and the links between them. Its slots are the model
  drop-downs (a drop-down of model files) and text boxes (a multiline text box by the node's
  definition); a node without slots goes back exactly as saved. A link from a node that was not
  picked cannot be kept: its input is stored in `structure.open`, and the save dialog, the
  editor and the card say it needs wiring. Slots are per box, so a node with
  several model drop-downs has several; a box fed by a link is none. Each slot's models folder
  is the one whose files hold all the drop-down's options. Putting it down needs every node
  type installed (missing ones and their packs are named first), restores the other boxes by
  name in their order, fills the slots by name, then links by port name and type; a slot or
  link that cannot be restored is reported after placing, never guessed. Values other than
  the slots cannot be edited: a combo puts down exactly what was saved. The canvas's node menu
  (`getNodeMenuItems`, browser_entry.js → `canvas_menu.js`) offers "Save as combo" for the picked nodes, or the
  right-clicked node when it is not among them, when any of them is not a subgraph.
  Nodes are kept in flow order (`chainOrder`, combo_slots.js) so slot numbers read along the
  chain; the editor shows the model slots as cards in that order, renumbers names
  it made itself, and lists each model node's other saved values read-only (on a node with
  several models, by the number in the box name). Slot substitutions apply to the current placement
  until explicitly saved. A disclosure lists the values of nodes that hold no slot, and is there only when some node has any; empty optional
  slots start unticked in the save dialog.
  Both kinds of combo share one editor layout: the name in the page's bar, model cards on the left, the prompt in
  Prompt Studio's own boxes on the right (one above the other where it is narrow), one place that scrolls. A default
  combo's `data.baseModel` is the picked main model's. Every change saves itself; words typed and not entered yet are taken
  before leaving the editor and before Put on canvas (`owner.comboPrompts.settle()`).
- Prompts: the rail entry opens Prompt Studio (below); there is no Material Library page.
  Saved node values are listed, applied and deleted in Current node.
- `workflow_stages.js` orders sampling passes on the incoming image or latent path for both the workflow diagram and Current node, and holds what both read the same way: the model chain a node is fed (model and guider wires, reroutes, a ComfyUI Switch set to a known side; where the wire splits otherwise, the one loader above), a widget's value wired in from a Primitive node, and whether a split's step window is empty (not when it is wired in). `api/node_context.py` mirrors the chain and the stages. `node_context.js` reads the selected node's graph, resolves upstream models and prompt roles, and compares known facts with the saved context. Unknown facts stay unranked. Context and original type participate in parameter-set deduplication.
- Current node (Node Assistant)/Model Check: selected-node actions, saved parameters, and
  missing-model recovery. `model_check.js` decides each workflow model's state and
  applies fixes. `model_check_open.js` runs in ComfyUI's `afterConfigureGraph` for every
  opened workflow, before ComfyUI's own missing-model scan: it puts back the same files
  (hash) and the person's remembered choices, watches missing models' drop-downs for a new
  choice, and reads and writes `model_memory.js`'s file (ComfyUI user data,
  `anomalous_model_browser/model_check_memory.json`; `model_memory.js` is the pure data:
  per workflow id, else by the models it opened with). `ui_doctor.js` (the page) and
  `ui_doctor_banner.js` (the bar: what was put back with Undo, what is still missing unless
  "Don't show again" or Settings → Workflows & Tools turned that off) render it and call it on a press. A missing model with a
  certain source gets Download (`ui_model_download.js`; `model_download.js` holds the
  logic): the dialog names, per file, the type's folder (a choice when there are several,
  remembered per type in `localStorage`) and the subfolder from Settings → Models & Network → Model downloads
  — where the workflow says (so the node needs no change) or a set folder, `{base}` there
  being the model's base model, matched to an existing folder in any spelling — and the
  file keeps the workflow's name. When a download ends, the model lists reload, nodes
  still naming that model get the file (one Ctrl+Z step each), and once nothing is
  downloading the new files are scanned in one targeted scan.
  `ui_node_assistant.js` owns the current-node panel, `ui_node_model_card.js` its model cards. `ui_model_history.js` owns its recent output thumbnails and the model's outputs page (over the page it was opened from, beside the rail and under the header, which stay usable; Back at its top left: `tests/model_outputs_page.mjs`), with paged results and direct workbench navigation. While the panel is open, a decrease
  in ComfyUI's queue refreshes the top of the first page. Reading further down,
  focusing a card or filter, and opening the workbench keep the current view in place.
  Both the Works grid and the workbench use the displayed page’s boundary bookmarks when crossing pages.
  The returned start and total drive the counter, filmstrip and arrows. `ui_node_model_picker.js`
  owns the native-widget model replacer, and `ui_node_parameters.js` with
  `node_parameter_sets.js` own the panel's one list of saved values for the node type;
  `ui_apply_receipt.js` is the receipt with Undo after a panel writes to a node.

`ui_dom.js` owns the one `el`, `button`, `namedButton` (read out by its title), `text`, `jsonResponse` and
`settle` every module uses, `http_json.js` the one way to ask AMB's server (`json`, `post`, `jsonOrNull`, `ask`);
`const t = translate` wrappers are not needed: import `translate as t`.
`material_inspector.js` holds the image workbench's metadata helpers and
node-parameter rendering. `web/modules/prompt_link_resolve.js` reads linked
encoder text from serialized workflows and live LiteGraph graphs, and consumes
the image inspection's per-node resolved text. `png_metadata.js` reads a PNG's
workflow in the browser. See `material-library.md` for the material files' API and
persistence contract.

## Entry modes and host integration

One shared `openBrowser()` command backs the floating trigger, ComfyUI action-bar
icon button with a hover tooltip, and `Extensions -> Anomalous Model Browser`
command. Entry presentations are mutually exclusive and reuse the same browser instance. The Extensions
command remains available as a recovery path in every mode.

A native command owns the default `Shift + B` browser binding (Ctrl + Shift + M before v1.58.2: Chrome and Edge
take it for switching profiles). Prompt Studio has
no shortcut of its own (removed 2026-10-07): it opens from the rail, the 5 key, or by opening
the browser with a text node selected. Shortcut customization delegates
to ComfyUI's command/keybinding panel and recorder; the plugin does not install
a parallel global keyboard listener or maintain a second shortcut preference.

Opening the browser from the trigger, the action-bar button, the menu or its shortcut
(`show({ followSelection: true })`) follows the node selected on the canvas unless Settings
→ Opening and window turns it off (`shell_open_rules.js`, a localStorage preference): a node
with prompt boxes and no model drop-down opens Prompt Studio, which targets that node; any
other node opens Current node; nothing selected reopens the page used last. Other callers
(Prompt Studio closing, the doctor banner, MCP actions) open the browser as it was.

While the browser is visible, the plain keys 1–9 go to the rail's pages from the top
(`ui_shell_nav.js`; ComfyUI binds no plain digits). They are ignored in text fields, while
an input method is composing, and while a dialog is open; the rail's tooltips show each
number. This is in-page navigation, not a second shortcut for opening anything.

Language changes replace the registered Interface setting descriptors with
freshly translated copies. ComfyUI's reactive settings tree therefore updates
the open category heading, labels, tooltips, custom controls, and combo options
immediately without requiring a page refresh.

Hidden reusable dialogs must not advertise an active modal state. In particular,
`aria-modal` is `true` only while the dialog is visible, so ComfyUI's global
modal guard does not suppress unrelated host shortcuts.

## Panel and lifecycle state

Main content surfaces are exclusive. Opening one must hide or clean the surface
it replaces, while preserving only the state required for an explicit return
path. Search from the sidebar exits model detail and shows the grid. Workspace
records the previously visible main-browser panel and restores it on close,
falling back to the grid when the prior state is unavailable.

Recipe-to-model navigation is a special recoverable transition described in
`recipes.md`. It keeps the outer browser open and must not call the browser-wide
`close()` lifecycle.

Grid folder navigation removes old content rather than accumulating hidden
grids. Before removing DOM that contains video or audio, pause the media and
release sources where applicable. Closing the browser aborts active listing,
disconnects observers, pauses media, and releases grid video/audio sources.
Lightweight cards may remain warm for 90 seconds, after which card DOM and model
payloads are released. A new listing cancels the previous request and render
generation.

The full ordered model result remains available, but cards are created in
bounded animation-frame chunks. Images use lazy loading and async decoding.
Grid video sources are attached only near the viewport and then follow the
configured `always` or `hover` behavior with muted, loop, and plays-inline
attributes.

- `ui_model_cover.js` renders model covers in Current node, the AI workbench, search and hover-mode model grids. A connected video checks its poster when visible. Hover attaches the raw file. If the poster cannot be decoded, metadata supplies a first frame even on small static icons. Leaving view or removing the element releases the source. With `player` it also gets a play / pause button (Current node, the model editor): once pressed, the button decides and the pointer no longer does.
- `ui_video_rest.js` keeps videos on the pages from playing unseen. A window that fills the screen over the pages (the editor, a model's outputs, the large picture and viewer, the model picker, a workspace) calls `coverPages(window)` when it opens and `uncoverPages(window)` when it closes or steps aside; the details' player is watched with `playWhileSeen()`, so it also rests on a hidden page. Only what was rested there goes on again (`tests/video_rest.mjs`).
- `node_parameter_media.js` selects a saved set's target model from the quick index, followed by its recorded output. Cards and comparison headers use the same ordered candidates and viewer URLs.

## Model source component links

The Sources view (`ui_model_sources.js`, data in `model_source_links.js`) uses
`inferModelFolderTypes` for workflow component labels and
category-scoped, exact-path local metadata reads. Context requests are batched
to respect the endpoint's 16-item limit. Missing source links and unavailable
native model choices are independent states; dynamic choices are not treated
as evidence of absence. Native extensionless component choices and PTH/GGUF
references remain visible even when the backend cannot locate an individual file.

`model_source_data.js` owns library-result shaping and the Sources view's pure
main/component grouping and filtering. CLIP, text encoder, CLIP Vision, VAE, and
preview-VAE entries live in a session-local, default-collapsed disclosure; the
source-status pills and search affect both main models and components. Collapsed
component rows are not constructed. Main-model completion statistics exclude
optional component links, while the disclosure's missing-local count describes
only the currently filtered component matches.
Legacy Civitai placeholder links with non-positive model IDs are normalized to
an unfilled source before grouping, so offline inference records remain visible
under the source-needed filter.

Workflow save and Note generation always receive the complete workflow model
set; summary copy receives only the visible rows. Such links may be saved to the
workflow, but component sidecar writes require a resolved local target. Opening,
filtering, and expanding the hub do not initiate cloud scans, hash calculation,
or sidecar writes, and do not change graph/model identity recovery rules.

## Localization and DOM safety

`web/modules/locales.js` is the canonical catalog for user-visible runtime
strings. Resolve strings at render time through the shared translator. Chinese
and English dictionaries keep identical key sets, have no duplicate keys, and
cover all statically referenced translation keys.

Dynamic filenames, paths, model names, node types, counts, and user-authored
content remain parameters rather than dictionary entries. Insert untrusted text
with `textContent` or escaping. Only fields intentionally supporting trusted
formatting may pass through `setSafeRichHtml()` in `safe_dom.js`; never assign
metadata directly to `innerHTML`.

Persistent localized nodes that survive a language change carry an i18n key and
are refreshed in place or rebuilt from current state. Missing translation data
must not prevent a panel or action from rendering.

Scope plugin DOM IDs and CSS classes with `anomalous-`. Before introducing a
dynamic ID, search `styles.css` for collisions. Follow the established z-index
tiers and ensure a child modal sits above the parent that would otherwise consume
its clicks.

## Graph and widget mutation rules

Explicit graph mutations are transactional. Validate the entire intended change
before mutation, wrap it in `graph.beforeChange()` / `graph.afterChange()`, and
restore prior nodes, links, and widget values if any operation or callback fails.
A successful change marks graph and canvas dirty and emits the host change event
expected by dependent surfaces.

Partial Recipe Append clones serialized nodes, remaps IDs and links, supports
groups, and rolls back everything it created on failure. It never calls
`loadGraphData` on the live graph. One with subgraphs has no such remapping and
opens like a complete recipe (`ui_recipe_info.js` `isAppended`). Complete recipes use
`loadGraphData` intentionally so ComfyUI owns new-workflow canvas creation. A canvas is
partial when nothing in it puts something out or a needed input is open, inside its
subgraphs too (`recipe_parser.js` `analyseRecipeScope`).

`graph_splice.js` decides where a LoRA loader goes (`planLoraInsertion`) and wires it
(`spliceLora`), for Current node's insert buttons and the MCP `add_lora` alike. The insert
buttons take several LoRAs at a time (`lora_insert.js`): they go in as a chain or through one
third-party node, all or none, and stand in one column. It reads
declared port types, never slot indexes or display names. After a node, every link of its
MODEL output moves behind the LoRA; before one, only that node's MODEL input. The CLIP
line goes through only when the LoRA file trains the text encoder (`api/lora_info.py`
reads its header): from the same node, a UNet workflow's one CLIP source, or, before a
sampler, the source the prompts wired into it share. Otherwise a model-only LoRA loader
is used. A failed connection removes the node and restores every link. After Insert LoRA, or a LoRA
swapped in the picker, `ui_lora_auto_sync.js` brings the LoRA's words and recommended strength in the same step (lora_sync.js). Picker candidates come
from the target widget's native combo values; metadata may filter or decorate
that set but may not introduce foreign category values.

Parameter application resolves a serialized match back to a live ComfyUI node
before accessing widgets or callbacks. It validates all target slots first,
skips volatile values, and calls the host's widget hooks with the current
four-argument contract. Serialized workflow records are never treated as live
widget objects.

Tab on the canvas (`tab_complete.js`) reads and plans first, and writes only on the second Tab. A plan (`tab_plan.js`, or
`mcp_canvas_edit.js` `planGroup` for a ready piece) holds nodes that are not on the graph; `putPlan` puts it on all or nothing. It is
dropped when the graph changed since (nodes or links counted) or anything else is pressed. A missing input is fed from the same input
nearby, else the one line end of that type, else a new node; where several fit it stays open and is named. New loaders take the values of
the user's newest workflow with the canvas's model, only when each file is still in the list. No value of a node there changes.

Tab while a wire is being drawn (`tab_drag.js`) reads ComfyUI's link connector only once Tab is pressed, and lets go of the wire with a
`pointercancel` on the canvas: ComfyUI's own way to call a press off, on the classic canvas and on Nodes 2.0, so nothing is dropped, no
search box opens and the release of the button afterwards ends nothing. The wire is only claimed while the answer is on its way
(`claimWire`): with the first choice drawn it goes (`dropWire`), let go before that it goes too, and with nothing to offer it is the
user's again (`returnWire`). Do not end that drag by calling into the connector or by a made-up `pointerup`, not even to open ComfyUI's
search: over a node both join the wire to it. A plan for one socket (`tab_port.js`) is a branch from an output, or replaces what fed the input;
the socket of the new node comes where the pointer was, moved only as far as covers nothing. The session ends when the window loses focus.

Wires count as drawn by hand (`tab_habits.js`) only when ComfyUI's link connector says so (`link-created`, `input-moved`, `output-moved`)
or Tab put on what the user chose. Loading a graph, a combo, a template or an AI's edit goes through `connect` without those events; do
not hook `connect` or `onConnectionsChange` for this. A wire is sent after it has stood 8 seconds, looked up again by its numbers.

MCP canvas construction uses `canvas_wiring.js` to plan all connections against live sockets
before mutation. Automatic pairs require a unique concrete type on both sides, or same-type
sockets of the same name; wildcard, union and other ambiguous sockets require explicit selection.
An occupied input the new node feeds is spliced when the node takes that type (its old source
feeds the node). Insertion splices each type the node passes through, one output per type, and
needs an explicit downstream selection when an output branches. Final topology is checked for
cycles after planned replacements. `mcp_canvas_edit.js` brackets application in one native
beforeChange/afterChange transaction. On failure it removes the added node and restores prior
connections; callback failures during restoration are reported as incomplete rollback.
Asynchronous node preparation verifies the active graph, workflow key and serialized content
before writing. Successful receipts report links and output reachability, not execution success.
The activity log's limited undo is separate from ComfyUI's native Ctrl+Z for topology changes.
`mcp_canvas_brief.js` collapses unbranched paths within each flow, grouping IMAGE/LATENT into
the picture spine so auxiliary VAE/MASK inputs do not split it, keeps positive/negative roles,
walks each edge once (including malformed cycles), and bounds the resulting text.

## Optional capabilities

`web/hash_resolver.js` keeps the local hash cache and may hook a compatible graph
serializer to carry model provenance. If the host API is unavailable, it disables
only that integration with a useful warning. It must not prevent `main.js` from registering or remove
the visible browser entry.

Network-backed enrichment is explicit and recoverable. An unavailable Civitai
or translation service may produce a local error state; it must not block local
browsing, editing, or already stored data.

## Prompt Studio ownership

The studio edits prompts where they are: the prompt boxes of the prompt node last
selected on the canvas, or, with no such node, a positive and a negative draft
(`owner.promptStudioDraft`, kept while the page stays open). It is the browser's Prompts
page (`owner.promptPanel`, `ui_prompt_composer.js`): the rail's Prompts entry, the 5 key,
opening the browser with a text node selected, Current node's "Edit in Prompt Studio" and
a kept prompt all go there. "Beside the canvas" moves it into a drawer docked by the canvas
(side and width remembered) with the browser folded away; "Back to the window" returns it to
the page and Close or Esc closes the drawer. Only one studio is shown at a time; the page's
studio stops when another page is shown or the browser closes (its 400 ms poll with it) and
is made again when the page is shown. There is no assembly board, block draft or plan loading.

The prompt boxes come first and get the room: the words to add stand to their right where the studio is at least
760 px wide and under them otherwise (`21-prompt-studio.css`, container queries; the same rules for the page and the
drawer on either side). One line over the boxes holds the rest: what is edited, tags or text, the meanings'
language, the translation source, Undo, and where the studio stands; the middle part goes on a line of its own under
720 px. The boxes are as tall as their words, the first takes the room left over, and only `.anomalous-ps-boxes`
scrolls. Typing goes on right after the last tag: the textarea is the last thing among the tags and stays there when
they are redrawn, a press on empty room of the box puts the cursor in it, and words typed but not entered are added
when the box is left (not when the window is switched), so nothing typed is missing from the run.

The target (`ui_prompt_target.js`) is polled every 400 ms. With a node whose boxes are of one role comes the one
box of the opposite role on the same sampler (`partnerBox`), positive first, each named by its node's id; picking
either of the two on the canvas keeps both, the Undo spans both, and the pair is worked out again when the wires or
nodes change (not while a box has the focus). A box fed by a link is edited where its text is written (`promptPlaces`),
with a line above saying which node that is; where that is not one place, a line in the box's stead says so, with a
button for each node it is written in. Selecting another node with
prompt boxes switches to it; empty canvas or a node without boxes keeps the current
one; the ✕ beside the node's name switches to the draft; a node that leaves the open graph drops back to the
draft. While the job sheet's editor shows, its frame worked on is linked (`job_sheet_link.js`) and is the target:
a tab for each canvas box the sheet changes ("正向 #6"), only the box worked on shown (`linkedBox()`), read and
written through the link (the sheet's own fields only show the words: they are typed here), so the frame shows every change at once, drawn again when the
sheet takes a box in or lets one go; ‹ › beside its name step to the frame before and after (the link's `step`).
The box worked on is one for all three sides: a field pressed in the sheet, a tab here, or the canvas node of a box
in the sheet selected all `linkFrame(link, key)`, and the sheet marks that field. A prompt node outside the sheet
selected on the canvas turns the studio away to it (`studioAway(true)`, the frame still linked): the node is edited
as usual under a pinned "Back to the job sheet"; that, a field pressed or a node of the sheet selected brings the
frame back. The draft is never shown while a frame is linked (no ✕; a node gone goes back to the frame). The editor
closed or started lets the link go and the node edited before the frame (or the draft) comes back. While a studio
shows the frame the sheet outlines it. A card added from the library goes into the box shown when it takes it, else
into the box of its role, which is then shown. While a frame
is edited the studio is in the job sheet's focus look (`ui_prompt_workbench.js` `is-sheet-focus`: the accent colour
only as a stripe beside the head naming the frame, the column of words to add folded behind a button), and Save to the library keeps every box of the frame with words under the workflow's name (the link's
`keep()`, `prompt_material_source.js` `savePromptFrame`: the first positive and negative as one prompt, each other
box as one more, the workflow's name as their tag; the card list groups saved prompts by their first tag, each group
folding). Each change is one `applyNodeMaterialValues` write (a Ctrl+Z step). The studio's
Undo takes its own writes back newest first and stops with `materialUndoChanged` when a
box changed elsewhere; switching target clears it. Box editors re-read their widget on
each poll and redraw unless a tag is being edited, a translation is pending or the text
view has focus.

`prompt_tags.js` splits a box on top-level commas and line breaks and keeps each
separator, so editing one tag leaves the rest of the text, line breaks included, as it
was; a weight is `(tag:w)`. Inserting skips tags the box has already (same words, any
weight). Typed or edited text with letters that are not plain English (`needsEnglish`:
Chinese, kana, hangul, Cyrillic, accented Latin) is translated to English before it is
written; a box that holds such tags offers to translate them, a translation the box
has already removes the tag instead, and the result is written only if the box still
holds the text the request was made from. Meanings (`prompt_gloss.js`) are shown in the
language picked over the boxes (one of `GLOSS_LANGUAGES`, none by default, remembered in
local storage with the view; an older "Chinese on" setting reads as Simplified Chinese).
They are asked for in batches, kept for the session per language, and a failed lookup
leaves that box's meanings in that language blank instead of retrying. The backend
(`api/translation_routes.py`) asks DeepL first when Settings → Translation has a key
(`DEEPL_API_KEY` in config.json, sent in the Authorization header, never in a backup),
then Google's free endpoint, then MyMemory; when DeepL failed, the answer carries
`deepl_error` (bad_key, quota, busy or the error) beside the other provider's translation,
which Settings shows after a key is saved. It skips DeepL for a target it does not take and
lets MyMemory detect a source that is neither English nor Chinese.

The words to add are three lists behind tabs (`ui_prompt_materials.js`), one shown at a time: "This model", the
saved prompts, and three common cards. "This model" lists the word packs of the models whose sampler the positive
box edited reaches (`modelsFor`; every model when none does), read from the metadata as Current node reads them; a
press writes through the box's own editor, so it is one node write, a Ctrl+Z step and the studio's Undo, and a job
sheet frame or the draft takes them the same way. Words are compared as whole tags, whatever the weight or case;
taking a pack out leaves the words of the other packs still in. A model's own trigger words are one set when Civitai
lists them singly (any one of them will do) and one set for each whole prompt it lists (`officialSets`).

Which packs a prompt has is never stored: the prompt is plain text in ComfyUI's own node, changed elsewhere too, so a
record beside it would go stale. `packsIn` reads them from the text at every draw of a box and `packRuns` says which
tags are whose; `ui_prompt_model_words.js` hands the boxes only the packs there are (`prefs.wordPacks`) and asks the
positive box what is in it, so the list, the covers and the frames cannot disagree. Tags of a pack that stand together
get one frame with its name, the model's name and cover (`ui_prompt_pack_groups.js`); dragged apart they get a frame
each, and a word several packs have goes with the words beside it. A pack that lacks words is still framed, saying how
many, when it was whole earlier in that box (remembered while the box is there) or lacks one word of five and more:
"masterpiece, best quality" typed by hand is not half of every pack that has them. A negative box has no frames.

Where the studio is narrower than 760px (a container query, no script measures it) the column is one row under the
boxes: every model's cover (`ui_prompt_model_covers.js`), then the two lists. A cover says unopened whether the prompt
has a pack of that model and names it (`in`, `short` with words missing, `out`, `none`, or `left`: the words of a LoRA
that does nothing now), so the packs may stay folded without hiding it. A press opens that one model's packs, or that list, over the row; the same press folds
it, and what is opened is neither remembered nor changes the column's tab. The lists are the column's own elements in
both layouts. Cover elements are kept while tags and states are redrawn: a new one would be masked again until its
rating is read, and blink.

The saved prompts are prompt-kind material files (`prompt_material_source.js`). The saved list is asked for on open, every 30 seconds
while the page is visible (scheduled after the previous request), on focus/visibility
and after a save; a newer request cancels the older one and a failed one keeps the
current cards. List summaries are not prompt bodies: a prompt's text is read through
`material_prompt_data.js` once per filename and timestamp, since a saved prompt's text
never changes. A clicked card opens as a reference (`ui_prompt_reference.js`, read only,
one at a time) in the place of the words to add, "‹ Cards" going back: a click on one of its tags adds that tag,
"Add all" the whole card (as the preview's Add does); the ticks follow the box's text on the
same 400 ms poll. A card's role decides its box: a positive card never goes into a
negative box or the reverse; boxes of unknown or both roles take either. A saved
card's preview renames it (`update_material`, tags kept) or deletes it
(`delete_material`, to the Recycle Bin). A card, or a box's handle with the box's text
at drag start, drags onto the canvas (`prompt_card_drag.js`, one undo step); over the
drawer the drag passes through to the boxes.

| Module | Owned state and responsibilities |
| --- | --- |
| `ui_prompt_composer.js` | Active drawer, docking width/side, Esc, trigger visibility and reopening the browser |
| `ui_prompt_workbench.js` | The line over the boxes: the view switches, where the studio stands; saving a box as a card |
| `ui_prompt_view.js` | How prompts are shown, remembered for every page with prompt boxes: tags or text, the meanings' language |
| `ui_translation_source.js` | The translation source pill and its menu (Auto, DeepL, Google Translate (free), MyMemory (free)), the way to the DeepL key, the words for a failed translation |
| `translation_provider.js` | The provider chosen (remembered in this browser), the last answer (which provider, a fall back, why it failed) and who listens; no DOM |
| `ui_prompt_target.js` | Which node, job sheet frame or draft is edited, the poll, the writes and the studio's Undo |
| `ui_prompt_materials.js` | The tabs of the words to add, which one shows (remembered); in the narrow row, the one thing open |
| `ui_prompt_model_words.js` | "This model": the packs of the models, listed with what the box says of each, the LoRAs seen on this workflow (its tab and canvas id: ComfyUI opens all on one graph object) while the studio was open (for one taken off), its own look at the canvas twice a second |
| `prompt_model_packs.js` | Models read for the boxes: name, cover and word packs of each (also for a combo's cards); no DOM |
| `ui_prompt_model_covers.js` | A model's small cover (on its packs and on their frames in a box) and the row of covers with which of each model's packs are in |
| `ui_prompt_pack_groups.js` | One box's packs: which its text has (those seen whole in it remembered while it is there), the frames around their tags, taking one out or filling it up |
| `job_sheet_link.js` | The one job sheet frame Prompt Studio edits and its box worked on, whether a studio is open to edit it and whether it shows it (not turned away to a canvas node) |
| `ui_prompt_box_editor.js` | One box: tags or text, selection, weight, edit, remove, reorder, drops, typing, translation |
| `ui_prompt_source_deck.js` | Built-in and saved cards, search, new-card form, rename/delete and the sync request |
| `ui_prompt_card_popover.js` | Card preview: hover corridor, pin, copy/add/rename/delete actions |
| `prompt_card_drag.js` | A card or box dragged onto the canvas: box fill or new prompt node, passing through the drawer |
| `prompt_tags.js` | Pure tag split/join, weights, insert/remove/replace/move keeping separators |
| `prompt_gloss.js` | Meaning languages, session cache and batched lookup of tags' meanings |
| `prompt_material_source.js` | Saved prompts as cards (paginated list, text read once) and saving a card; Current node lists and saves the same ones (`node_prompt_cards.js`) |
| `prompt_composition.js` | Starter cards (`PROMPT_PRESETS`, also the combo group's negative), composing a saved plan's text, prompt titles and categories; no DOM |
| `ui_lifecycle.js` | View-scoped listeners, AbortSignal, cleanup callbacks and resizing |
| `page_watchers.js` | Drawings that follow a shared state (the getting-started list, Home's drawing, the file-name switch) while their node is on the page; a page that was left is let go at the next visit, not at the next change |

Every close route (Close, Esc outside a text field, replacement) disposes the same view
scope: the poll and sync timers, requests, translation and text timers, listeners and
resize handlers. Esc in a studio text field only leaves the field, and Esc with a pinned
card preview leaves the studio open. Closing during resize releases move/up listeners
and restores body cursor and selection styles. A save already sent to the server may
still complete, but must not reopen or repaint a disposed view.

Explicit English translation applies to all input languages, including kana and
Korean. Transport errors and rejected bridge responses remain local errors;
provider-specific validation belongs to the backend translation route.

## Visual styling and theme architecture

`styles.css` is the single external entry and ordered import manifest for current
visual values. Its `web/styles/00-*.css` through `10-*.css` children preserve the
original cascade order; every child import carries the same cache version so an
entry-cache hit cannot leave stale child rules. Shared `--amb-*`
tokens express surfaces, text, borders and control shapes; theme overrides must
be scoped to `.theme-abyssal-scarlet` or `html.amb-theme-light` rather than changing
unrelated surfaces.

Themes (`interface_settings.js`, Settings → Look & Interaction → Appearance → Theme and the ComfyUI setting
`Anomalous.ModelBrowser.Theme`): follow ComfyUI (default), dark, light, or Abyssal Scarlet.
Following ComfyUI reads `comfy_palette.js`: the class `dark-theme` on `<html>` (frontends before
1.59) or `color-scheme: dark` in `<html>`'s style (1.59 on), and repaints when either changes;
`amb-comfy-dark` on `<html>` says the same to the CSS. The light theme is the class
`amb-theme-light` on `<html>`; Abyssal Scarlet keeps `theme-abyssal-scarlet`. An older
Abyssal Scarlet switch (`anomalous_theme_abyssal_scarlet`) reads as the Abyssal choice.

Colours come from the tokens in `00-foundation-models.css`, which every theme defines:
surfaces (`--amb-bg-page`, `-panel`, `-card`, `-card-hover`, `-input`), text
(`--amb-text-main`, `-soft`, `-muted`, `-dim`), borders (`--amb-border`, `-strong`,
`-hover`), the primary button (`--amb-btn-primary-*`) and one accent, `--amb-link`, for
links, selection and focus; its tints are `color-mix(in srgb, var(--amb-link) N%,
transparent)`. The current choice (the rail's page, a switch's or filter's pick) is one look everywhere:
`--amb-current-bg` behind it and `--amb-current-text` for its icon and words, both worked out from
`--amb-link`. Buttons come in three kinds: the area's one main button (`--amb-btn-primary-*`), soft
pills without frames (`rgba(var(--amb-ink-rgb), a)`), and round icon buttons named by their tooltips. CSS injected from JS and inline styles use the same tokens. Literal
colours stay only where the colour is the meaning: status (red, green, amber), prompt
roles, voice emotions, canvas node colours and translucent shadows or overlays.

Tokens added for the light theme keep the dark themes exactly as they were:
`rgba(var(--amb-ink-rgb), a)` for tints over the page (white on dark, black on light),
`--amb-danger/-warn/-ok` and their `-text`/`-soft` shades for status text, `--amb-bg-tooltip`,
`--amb-bg-float`, `--amb-bg-dialog`, `--amb-bg-sunken`, `--amb-scrim` and `--amb-note-*`.
Older rules and inline styles that wrote a dark colour now write
`var(--amb-lt-<role>, <that colour>)`: the `--amb-lt-*` tokens exist only in the light theme,
so every other theme falls back to the original colour. Use them when a dark literal cannot
become a shared token. Inside the plugin's windows ComfyUI's own palette variables
(`--bg-color`, `--fg-color`, `--input-text` …) are mapped to the plugin's tokens whenever the
two themes differ. Surfaces over images (card labels, cover pills) stay dark, and the image
viewer (`.anomalous-workbench-overlay`, `.anomalous-gallery-viewer`) gets the dark tokens back
in the light theme.

Studio rules are the same for the page and the drawer, whichever side it is docked on: only
the room there is changes them. The removed embedded composer's `#anomalous-container.anomalous-docked` overrides must not return.
Before adding an override or `!important`, locate and edit the owning rule.
Older theme overrides in `08-theme-gallery-overrides.css` predate the tokens; many are
now redundant and can go as the rules they override are touched.

## Verification

`tests/prompt_tags.mjs` covers splitting, joining, weights and tag edits keeping
separators; `tests/prompt_studio_boxes.mjs` the two boxes together, typing and Undo in the studio as it runs, and
`tests/prompt_model_words.mjs` its words to add. The UI fixture simulates DOM and ComfyUI APIs and does not replace
checking the real host, layout, focus, drag gestures and theme rendering.

## Reusable AI Model Picker (`ui_ai_model_pick.js` + `ai_model_pick.js`)

New interactive features that ask the user to pick one or more library models
(main checkpoints, diffusion models, LoRAs, etc.) reuse `openModelPicker` in
`web/modules/ui_ai_model_pick.js` and pure normalization/grouping helpers in
`web/modules/ai_model_pick.js` rather than inventing ad-hoc dropdowns or minimal
cards:

- Normalizes heterogeneous inputs (route lists, catalog items, library models) into
  the `modelCardFace` shape (`preview_url`, `filename`, `type`, `metadata.custom_name`,
  `metadata.baseModel`, `metadata.base_guess`, `metadata.version_name`, `metadata.info_source`).
- Renders the same card anatomy as the Models page (`ui_grid.js` `modelCardFace`),
  type filter bar (`ui_model_types.js`), fine-grained Base Model filter bar (`model_bases.js`),
  and favourites filter.
- Keeps all versions of the same Civitai model page (`model_versions.js` `groupByPage`)
  expanded side by side in contiguous groups so versions stay easy to inspect and
  compare in one view without layout jumping when toggling selections.
- With `max: 1` a click on another card replaces the choice (no "at most 1" refusal);
  past one, a full selection still says so.

## Reusable Workflow Picker (`ui_workflow_pick.js`)

Places asking the user to choose a saved workflow share `web/modules/ui_workflow_pick.js`
rather than plain `<select>` dropdowns, as model choices share `ui_ai_model_pick.js`:

- `workflowCardGrid`: the card grid with its search and chips (complete or a module,
  the user's tags, "With presets" where presets count), embedded where the choice is
  the whole step (`ui_ai_preset_sheet.js`).
- `openWorkflowPicker`: the same grid as a window; "Done" or a double click hands back
  the one picked (`onDone(workflow)`).
- `workflowChoice`: the chosen workflow as a line (cover, name, settings) with a button
  to that window, where the choice is one part of a form (`ui_ai_start_from.js`).

- Reuses `createRecipeCardFace` (`ui_recipe_cards.js`) and `recipeMatchesFilter`
  (`ui_recipe_catalog.js`) along with `28-workflows.css` so saved workflows keep
  their cover thumbnails/videos, readiness indicators, parameter summaries and
  model labels, hydrated from `/anomalous/recipes`.
- Preserves scroll position and selection ring across search filtering and hydration.

`ui_model_combos.js` owns the on-demand Related combos disclosure in the model detail header, including pagination, each card's combo picture (`comboCover` from `ui_combos.js`, read for the cards on the page only), saved LoRA previews and focus restoration when returning from the combo editor, or from the Characters page, where a card with `about` opens (`backToModel`, ui_notebooks.js). The notebook workspace flushes pending edits for the originating note before returning. Viewing a combo preserves the existing model page without a new lookup.

`ui_ai_prompt_fetch.js` 对带 `material_file` 的本地预览调用已有 `loadMaterialPrompts()`，选另一个方案或关窗即取消请求。`ai_toolbox_catalog.prompt_by_id()` 从缓存返回给外部任务时也会移除这个本地文件名。
