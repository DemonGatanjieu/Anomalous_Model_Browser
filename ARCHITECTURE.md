# Anomalous Model Browser Architecture

This is the short entry point for maintainers and AI agents. It describes the
system map, ownership boundaries, and rules that apply across subsystems. Read
only the linked topic document relevant to the task; do not load every document
by default.

## Reading map

Before implementation, follow [AGENTS.md](AGENTS.md), the canonical development
and maintenance rules; its section 0 is required for every commit.

Saved prompts and saved node values are material files (`anomalous_materials`); there is no
Material Library page any more. Prompt Studio lists the saved prompts (reading each body
through `web/modules/material_prompt_data.js`; list summaries do not contain prompt bodies)
and Current node lists the saved values. See the material contract below.

| When changing... | Read... |
| --- | --- |
| A button, a page or words on screen: where it is drawn, what it calls, which backend function answers | `node tools/ui_map.mjs find <the words on screen>` (read from the code), then [`docs/architecture/ui-flows.md`](docs/architecture/ui-flows.md) (what each part is for, why, one name per thing) |
| Python routes, storage, paths, metadata, covers, or scan state | [`docs/architecture/backend.md`](docs/architecture/backend.md) |
| Browser lifecycle, UI state, localization, media, or graph edits | [`docs/architecture/frontend.md`](docs/architecture/frontend.md) |
| Update-guide content/versioning or sidebar hover labels | [`docs/architecture/update-guide.md`](docs/architecture/update-guide.md) |
| Workflow Recipes, packages, galleries, Parameter Notebooks, or prompt roles | [`docs/architecture/recipes.md`](docs/architecture/recipes.md) |
| Saved prompts and node values (material files), image parameter details, keeping an output image | [`docs/architecture/material-library.md`](docs/architecture/material-library.md) |
| Model Check, provenance hashes, missing-model recovery, or model scanning | [`docs/architecture/model-resolution.md`](docs/architecture/model-resolution.md) |
| Why a current product boundary exists | [`docs/decisions/README.md`](docs/decisions/README.md) |
| The MCP tools AI apps get: adding one, its description or arguments | [`docs/architecture/tool-exam.md`](docs/architecture/tool-exam.md) (the tool budget, `tests/test_tool_budget.py`; the exam tasks and their scorecard, `node tools/tool_exam.mjs`) |
| Recurring implementation mistakes and post-mortems | [`docs/architecture/lessons.md`](docs/architecture/lessons.md) |

`README.md` is user-facing documentation and `CHANGELOG.md` is user-facing
release history. Neither is the source of truth for internal architecture.

## Official template catalog

- `api/official_templates.py` reads bilingual package indexes, caches graph requirements and bounds MCP discovery to five ready cards beside a search (up to the limit when asked by name, `official:`; a count and how to list them with no search word), plus `not_ready` (a count, and with a search word up to three others with what they lack).
- `api/template_dependencies.py` traverses active nodes and instantiated subgraphs, checks API nodes and compares typed model references against ComfyUI's current inventory.
- `api/official_template_routes.py` serves the catalog, diagnostics, thumbnails and the existing canvas reader's workflow envelope.

## Pose conditioning

- `api/pose_presets.py` owns the original BODY-18 coordinates in `api/data/pose_presets.json` and the custom PNG/JSON library.
- `api/pose_render.py` renders color skeletons, bounded previews and content-addressed ComfyUI input images.
- `api/pose_routes.py` exposes the library, mutations, local model availability and the page's checked block (`POST /anomalous/poses/block`). The `control_pose_preset` block reuses the family-aware ControlNet and Anima wiring in `api/reference_blocks.py`.

## System shape

Anomalous Model Browser is a UI-only ComfyUI extension. It registers no custom
nodes (`NODE_CLASS_MAPPINGS` is empty). ComfyUI loads the Vanilla JavaScript/CSS
frontend from `web/`; the Python package registers `/anomalous/` `aiohttp`
routes and performs local filesystem, metadata, recipe, and scan operations.

```text
ComfyUI frontend
  web/main.js
    -> web/modules/*                 UI, graph integration, localization
    -> /anomalous/*                 JSON and bounded media requests

ComfyUI Python server
  __init__.py
    -> api/__init__.py               route registration
    -> api/*.py                      storage and domain operations
    -> scraper.py                    explicit metadata/hash enrichment

User-owned data
  ComfyUI model folders              models and sidecars
  user/.../anomalous_recipes         workflow recipes and recipe assets
  user/.../anomalous_parameters      immutable parameter snapshots
  user/.../anomalous_saves           saves of a workflow, a folder for each canvas
  user/.../anomalous_materials       curated image/workflow material bundles
  user/.../anomalous_notebooks       prompt notes, with legacy originals preserved
```

The frontend and backend communicate through narrow JSON contracts. The
frontend must not infer filesystem authority, and the backend must not depend on
DOM or live LiteGraph state.

## Ownership map

This map, with the topic documents, is also the file directory: every source
module under `api/`, `web/` and `web/modules/` and each root Python file is
named with its owner. `node tools/check_structure.mjs` checks this. Styles are
covered by the `styles.css` manifest.

### Backend

- `api/ai_run_tracking.py` attaches exact external prompt IDs to one task, prevents duplicate
  ownership, and returns bounded-wait execution receipts to the AI.
- `api/ai_run_watch.py` reads what a run shows beyond its node and steps: ComfyUI's console
  since it began (`app.logger`'s buffer: the bar with its note, the models loading), the time
  per step and left, the card's memory, and once per run the size each sampler works at from
  the queued prompt, with warnings (an upscaled picture sampled again, a size past the card,
  a huge decode). `api/ai_run_control.py` stops a run (`stop_run`, the workbench's stop
  button): only its own prompts leave the queue or are interrupted; the step ends `cancelled`
  and a user's stop reaches the AI as a `stop` message. `halt` is the user's halt on a whole task
  (Pause in the head, `take_back` false: nothing is taken back and the AI is told so; Stop and take back in the
  ⋯; `web/modules/ui_ai_halt.js`): its runs stop, a step waiting for an OK is answered
  no, and the AI gets the halt before it can act again (`ai_gates.check`). It also keeps the user's word on a
  finished run (`set_verdict`, `ISSUES`; the page's buttons for it left with the old workbench on 2026-11-30, the route stays),
  told to the AI as a `user_verdict` step. `tests/test_ai_run_watch.py`.
- `api/ai_run_map.py` reads a run's shape from the prompt ComfyUI queued (plumbing wired
  through; boxes with a role and facts, links with ComfyUI's types) and what changed since the
  task's run before; `ai_task_runs.py` keeps both on the run step, `show_run_map` puts it on the
  stage (a `run_map` block), `web/modules/ui_ai_run_map.js` words and draws it (Simple: told by
  `web/modules/ui_ai_run_story.js`, one part per sampler with the model and LoRAs feeding it, its
  prompts, where it starts and where it ends up; Full: top down, shrunk
  to its column). `api/ai_task_canvas.py` keeps each task's own canvas tab (default "new", set in
  the Gates window or per task): `mcp_bridge.ask_page` gives canvas actions the task's tab,
  `web/modules/mcp_task_tab.js` brings it to the front by clicking ComfyUI's tab (the store
  alone would not load its graph) or copies the open workflow into a new one before the first
  change; a task started from the co-pilot works on the canvas open now (`canvas: current`).
  `api/ai_privacy.py` is privacy mode: a task kept private (its own switch, else the Gates
  window's default for new tasks) sends the AI none of its pictures and no prompt text. mcp_server.py
  hands every result to `guard` last, so no tool or later addition (run pictures, the user's
  messages) can put one through; a call tied to no task is private while the default is on or a
  private task is unfinished; the card shows none. `api/ai_sealed.py` seals prompt text and
  picture names as tokens ("[P1]", "[img1]", kept in task["sealed"]): `mask` on the way out (a
  node's STRING inputs by ComfyUI's node list, prompt fields, picture names, the name of the canvas the task works on (`workflow`, `canvas_tab`: a tab named after the user's workflow), any sealed text),
  `expand` on a call's arguments, `seal_answer` for the user's prompt box (a "prompts" panel block,
  `web/modules/ui_ai_prompt_box.js`, with the prompt_pose skill's words for the canvas's model, and
  `web/modules/ui_ai_prompt_fetch.js`'s "Take a saved prompt": a window picked on the left (a tab for each place
  prompts are kept, one search, small alike cards, the only part that scrolls) and seen on the right (big cover,
  the prompt and negative as chips, the button); from the picker's catalogue, filling a field on the page only, as at the private
  card's sealed prompt (styles `styles/60-ai-prompt-take.css`);
  its first field is the gist, the picture in words the AI may read, handed on as written but for the
  words the user marked to hide, which go as tokens inside it; `web/modules/ai_hide_mark.js` is that
  mark, its Hide button marking words in the focused chip note field or message input, and `sealedParts` / `renderHiddenText` rendering `[P*]` sealed segments in messages (with a line under the bubble saying what the AI got: the same words with its tokens, `[M*]` too for a route), ref notes, and prompt-box gists (`ai_sealed.seal_marked` seals marked words in both text and ref notes);
  in the conversation `web/modules/ui_ai_sealed_veil.js` veils what was hidden (blurred until pointed at, a press keeps it
  shown; styles `styles/62-ai-sealed-veil.css`) and shows the tokens in the AI's notes as what they stand for (`tokensAsWords`;
  `api/mcp_server.py` records a report's text as the AI wrote it, `KEEPS_TOKENS`, while other arguments reach their tool expanded);
  the privacy skill tells the AI how to work). `api/ai_sealed.py` also seals `get_model`'s `user_notes` and leaves out a model's `description` on any `model_id` dict anywhere in tool answers (including `"models"` message refs; a text copy of the answer is masked as data too). `api/ai_sealed_models.py` keeps a private task's model names too
  (the Gates window's "Model names in a private task", on unless turned off): each model of the library is one
  token ("[M1]", sealed as its model_id) however an answer writes it (model_id, loader name, file name in a text,
  card name, a card name or file stem of two words or more in any case and with any spaces, underscores or hyphens; leaving `"ways"` ref `details` intact while still masking `user_note`), its own entry loses what tells it apart and keeps type, base model, the author's settings and the
  user's note for the AI (`ai_note`, set in the model editor, `note_for_ai` in the tools); `expand` writes a
  model token back as the model_id, as the loader's name among a node's values, as the card's name inside the AI's words.
  `api/ai_model_choice.py` is what the user chose for one model, chosen once in its `<model>.anomalous.json` (moves with
  it): `ai_name` hidden (a token in any task, private or not: `ai_privacy.guard` runs `ai_sealed.mask(prompts=False)` outside
  private tasks; no cover, description, notes or plain trigger words) or shown (by name in private tasks too), and `ai_about`,
  the paragraphs of its description an AI may read (`api/description_parts.py`; `get_model`'s `about_for_ai`). `GET` / `POST
  /anomalous/ai_model_choice`; `user/anomalous/ai_model_choice.json` only says something was ever chosen, so tasks read
  no library for it before. `web/modules/ui_ai_model_lock.js` is its button on the materials window's model cards and
  detail, and the detail's description to tick paragraphs of under a line saying what the AI gets (`tests/test_ai_model_choice.py`).
  `api/ai_sealed_notes.py` stores per-token brief notes (`task["sealed_notes"]`, `POST /anomalous/ai_tasks/{task_id}/sealed_notes`)
  so the user can describe each `[P*]`, `[img*]`, or `[M*]` token in plain words and deliver mid-task updates once via
  `ai_panels` (`kind="sealed_notes"`) as well as in `begin_task` and `get_situation`, still masked by `ai_privacy.guard`.
  `api/ai_sealed_adjust.py` applies retroactive privacy overrides (`POST /anomalous/ai_tasks/{task_id}/privacy_rules`):
  per-task `privacy_models` toggles, one model shown or hidden by name (written to the model through ai_model_choice.py;
  the page gets the task's models so chosen as `public_models` / `private_models`; `sealed_legacy` preserves prior-token `expand`), letting some words of a `[P*]` through (`parts` spelling the text: each kept run its own token,
  the old text read as its `sealed_views` view wherever it shows up, ai_sealed.py), and retroactive message phrase sealing,
  delivering pending updates once via `begin_task` / `get_situation` / `ai_panels._collect` (`kind="privacy_adjust"`).
  `web/modules/ai_privacy_view.js` builds the pure classification & AI-perspective preview of hidden tokens, per-model
  catalog switches, a hidden prompt as Prompt Studio's tags and the parts a split sends, and unsealed messages/gists;
  `web/modules/ui_ai_privacy_adjust.js` draws a hidden prompt as Prompt Studio's chips (meanings on request through
  `prompt_gloss.js`) to pick words to let through, and the message phrase sealer; `web/modules/ui_ai_privacy_overview.js` draws the "Privacy
  overview" modal (`隐私一览`, sorted by kind: a head with the privacy and model-name switches, a row of doors saying how each kind
  stands, then one table each for prompts, models, pictures, messages and the rest; side by side, each table splits into what stays
  here and what the AI reads); `web/modules/ui_ai_privacy_rows.js` draws its rows, each badged at the left (a lock with the token the AI
  gets, or an eye): a hidden prompt, a hidden picture, a model (its name switch, what the AI gets of it unfolded, the materials window on
  it, back here on close) and the note for the AI behind a small button; side by side, `web/modules/ui_ai_privacy_mirror.js` mirrors each
  prompt slot for slot (`ai_privacy_view.js` `promptMirror`), letting words through or hiding them again; `web/modules/ui_ai_privacy_messages.js`
  draws a message there as the AI got it (Anomalous's own words for the AI one line with its tokens, the words a press away),
  whether the AI read it, and its two buttons (hide more words, find it on the timeline); `web/modules/ui_ai_privacy.js` is the header's chip (opening Privacy Overview), the switch
  in its ⋯, and what the model tokens stand for.
  `api/ai_darkroom.py` is the darkroom helper, an extension: a model on this computer (an OpenAI-style server on
  a loopback address, nothing else taken, no proxy, no redirect) that reads for a private task what the AI app
  may not: `write` rewrites a sealed prompt the way the AI says (set_prompt's `rewrite`; the result leaves as a
  token), `check_picture` answers zoom_image with a fixed list of checks, each one of a few allowed words
  (`CHECKS`), so its word cannot carry what the picture shows. `web/modules/ui_ai_darkroom.js` is its part of the
  Gates window, folded until a helper is in use (find the local servers, pick a model, drop it) (`tests/test_ai_darkroom.py`).
  `api/ai_sent.py` keeps what a private task's AI wrote and was answered, as it went (a line per call beside the
  task, the newest 300, gone with it), and `web/modules/ui_ai_sent.js` is the window that lists it and looks for a
  word in it (the task's ⋯ "What the AI was sent"). Privacy mode covers what Anomalous sends, not what an AI app
  opens by itself: `ai_callers.reads_disk` knows the apps that read files and run commands, and the head of their
  private tasks says so (`ui_ai_privacy.privacyReach`)
  (`tests/test_ai_privacy.py`, `tests/test_ai_sealed.py`, `tests/test_ai_sealed_notes.py`, `tests/test_ai_privacy_adjust.py`, `tests/ai_privacy_view.mjs`, `tests/ai_run_recipe.mjs`).
  `ai_pictures.mark_gone` marks a task's pictures no longer in the output folder (`gone`) on its
  `GET`, which `ui_ai_images.gonePicture` shows instead of a broken picture.
  `api/ai_pictures.py` hands the AI output pictures (gallery card menu, the inspector's ✦): a
  `user_pictures` step, delivered as a `pictures` message with the pictures attached and
  what made each (read with ai_run_map); `search_images(with_pictures)` attaches the first
  six. `tests/test_ai_run_map.py`.

- `api/config.py` owns configured paths and active model-folder types.
- `api/path_utils.py` owns containment, filename validation, atomic JSON writes, and resolving
  a saved model value inside the model folders;
  `api/utils.py` is a compatibility export surface.
- `api/metadata.py` owns sidecar and safetensors metadata extraction. A model's information
  has three layers, the user's first: `<model>.anomalous.json` (what the model editor set; only
  the editor writes it), the scan result (`<model>.info`, or another tool's `.civitai.info`
  with Civitai ids; `id: -1` means inferred from the file) and the file itself. Metadata
  reports `info_source` (`civitai` / `local` / empty) and `user_fields`. A cover is Civitai's
  only while it is byte-identical to `<model>.civitai_bak.*`; any other cover is the user's,
  and no scan replaces or deletes it.
- `api/model_catalog.py`, `api/model_resolution.py`, `api/model_metadata.py`, and
  `api/model_media.py` own model listing, identity recovery, mutation, and covers;
  `api/model_folder.py` shows a model file in Explorer / Finder, or without a file name opens
  the models folder (by type, folder index, subfolder and file name, never a path; a POST, so
  only this computer may ask);
  `api/models.py` is a compatibility facade; `api/model_constants.py` holds the
  model, media and sidecar extensions they share. `api/model_type_listing.py` lists a
  whole models folder with its subfolders for the models page's type chips.
- `api/scanner.py` and `scraper.py` own scan orchestration and enrichment; both scan
  routes map request fields to scraper switches in one place (`_scraper_flags`).
  `civitai_client.py` is the scraper's network side (version by hash, model page, media),
  telling "Civitai does not know the file" from "Civitai could not be asked" (and why); it
  asks Civitai's other address (civitai.red) when civitai.com does not answer (`api_hosts`,
  also for import, Model Check and the network test).
  `net_proxy.py` is the proxy every request of the plugin goes through (Settings → Network,
  `NETWORK_PROXY` in api/config.json; empty = urllib's own: HTTPS_PROXY or the Windows proxy),
  handed to the scan process as HTTP(S)_PROXY, and the names of why a request failed;
  `api/network_check.py` (`GET /anomalous/civitai_check`, this computer only) tests Civitai through it.
  `api/scan_report.py` turns the scraper's per-model report lines into one result per
  scan: kept as the last scan (`/anomalous/last_scan`), recorded in the activity log, each
  model located so the browser can open it (`/anomalous/scan_model`).
  `api/kept_images.py` says what each output image was kept as, for the gallery's star: the
  Workflow Recipe, combo or saved prompt that names it as its source image. The full listing reuses its
  encoded response while all three file manifests match; switching the sandbox discards it.
  `api/quick_index.py` (`GET /anomalous/quick_index`) lists every model file in a few words
  (type, place, shown name, base model, a few trigger words, cover URL) for the canvas's
  quick search, read once when the bar opens.
  `api/scan_summary.py` counts models matched on Civitai, unmatched and not yet scanned
  for the scan page and lists the last two, by the same sidecar rules the scraper uses
  (`sidecar_info`, `is_unmatched`, `unmatched_reason` in `model_identity.py`); it also
  lists the model files in other formats, which scans never read, so the page can say so,
  the models set to "don't scan", and the new ones whose header names no drawing model kind.
  It keeps the last summary (memory and user/anomalous/scan_summary.json) for the page to
  show at once, shares one count among the requests meanwhile, and lists the models found on
  Civitai on request (`GET /anomalous/scan_matched`).
  `api/model_heads.py` keeps what each model file's header says (model_kind.inspect_file)
  in user/anomalous/model_heads.json by real path, size and time, so a header is read once per
  file version, also across restarts; get_metadata reads headers through it.
  Models in component folders (VAE, text encoders, CLIP, CLIP Vision, upscalers) are counted
  and listed apart as well (`components`, `component_models`): many are not on Civitai.
  It also lists every model a scan reads for the scan settings' picker
  (`/anomalous/scan_pickable`), with size, cover and the card badge's metadata fields.
  `api/scan_choice.py` saves that choice (`POST /anomalous/scan_choice`, this computer only)
  into each model's `<model>.anomalous.json`.
- `api/mcp_server.py` serves `/anomalous/mcp`, the Model Context Protocol endpoint AI apps
  connect to (Streamable HTTP; the 2026-07-28 stateless protocol and the earlier
  `initialize`-based ones; this computer only, Host and Origin checked against DNS
  rebinding). `api/mcp_tools.py` holds the reading tools (summarised views over the same
  stores the pages use: models, scans, output images, combos, recipes, saved prompts,
  generated audio, activity log) and `call_tool`. `api/mcp_combo_view.py` reads saved combo slots and LoRA controls for lookup and the materials picker. `api/mcp_actions.py` handles
  canvas actions done by the open page, scans and Anomalous TTS speech through this
  server's own routes. `api/mcp_bridge.py` (the page that did the last action gets the next first,
  so a second ComfyUI tab never takes half a task) hands a canvas action to the page over
  ComfyUI's websocket and waits for its answer; `web/modules/mcp_bridge.js` is the page
  side, doing it with Anomalous's canvas code (one Ctrl+Z step each, logged as the AI's; the
  outcome carries the log entry's id as `_activity`, for the AI workbench's undo).
  `api/mcp_fit.py` is the net under every answer: one that is a list and past Antigravity's size
  for answers it files away unread keeps the items that fit and names the rest (`left_out`,
  `more_names`); mcp_server.py runs it after the step is recorded (`tests/test_mcp_fit.py`).
  `api/picture_mask.py` is what LoadImage gets from an input or preview picture (size, MASK area)
  for get_image_info.
  `api/mcp_guide.py` is read_guide, Anomalous's manual for the AI a topic at a time, so the tool list
  keeps names and the details come when needed: the README's parts between `<!-- guide:name -->`
  marks (both languages carry the same names; keep them when editing the README), Model Check's
  rules by section, and the fields of show_panel's blocks (show_panel itself only names them).
  Longer topics come in parts that fit an answer (`tests/test_mcp_guide.py`). run_status with
  `downloads=true` tells the model downloads (the former download_status).
  `api/evolution_engine.py` selects an optional native worker by platform and protocol and dispatches fallbacks.
  `api/engine_worker.py` owns the serial NDJSON pipe, timeout, sandbox-switch cleanup and idle exit.
  `api/engine_download.py` installs official release workers on explicit local request.
  `api/engine_model_scan.py` implements bounded Python history and library lookups.
  `api/engine_combo_lookup.py` projects saved combo model references and previews in Python.
  `api/engine_proof_sheet.py` renders proof sheets and coordinate rulers in Pillow.
  `api/mcp_look.py` is zoom_image, the AI's closer look: part of a picture in the output, input
  or temp folder shown larger, the same part of a second picture beside it, read only (so an AI
  need not crop or compare pictures with code of its own).
  `api/mcp_model_use.py` offers search_models and get_model (mcp_tools.py finds the files)
  with what loads each model: the node types whose drop-down lists it (from `/object_info`),
  or, for a file whose header says it belongs in another folder (model_placement.py), where,
  and `move_model` (behind the "files" gate) moves it there as Tidy does. search_models answers
  small enough to be read: loaded_by once for a type, no fields the model_id says, four trigger
  words, a LoRA's author weight, as many models as fit and the rest by name.
  `api/model_advice.py` is what Anomalous knows about using a model well: get_model's
  `author_examples` (sampler, steps, CFG, size and a LoRA's weight from the example pictures in
  the Civitai record a scan keeps), and add_lora / set_model's `base_model_note` when a LoRA and
  the main model on its line (`graph_splice.js` loraChain / modelLineStart, reported by the page)
  are for different base models. `tests/test_model_advice.py`.
  `api/model_guide.py` is what using a model takes besides its file: the model details'
  `GET /anomalous/model_guide` (type, folder index, subfolder, file name, never a path) and
  get_model's `header_words` and `usage`. The author's example settings
  (`model_advice.example_settings`), the words a LoRA's header suggests when Civitai gave none
  (`header_words.py`), and from `api/model_profiles.json` (data only: per base model family) the
  text encoder and VAE a diffusion models file needs, with the file of that name this ComfyUI
  has, and notes for the AI that say only what was tested here or ComfyUI's own templates do.
  `tests/test_model_guide.py`.
  `api/mcp_canvas_edit.py` holds the tools that build a workflow where the user watches:
  `find_nodes` reads this ComfyUI's node types from its own `/object_info` (kept two
  minutes); `add_node`, `connect_nodes`, `set_values`, `remove_nodes` and `new_workflow` (a
  new tab, blank or built from a workflow in ComfyUI's API form, never the open one) are
  checked for shape there and done by `web/modules/mcp_canvas_edit.js` through the bridge's
  `recorded`, after checking types, settings and choices against the nodes themselves;
  `web/modules/canvas_build.js` is its pure part (type fit, value checks, a free spot, the
  layered layout). `open_workflow` opens one of the user's saved workflows in a new tab, or the
  workflow a gallery picture carries (the page reads it from the PNG, gives it an id of its own and
  drops the marks of the tab it ran on: the saved workflow that tab came from and its group of
  saves); `mcp_fill.opening` says what a name opens, for run_workflow's `workflow` too. The tab's
  mark goes into the workflow before it loads, so ComfyUI finishing the new tab does not drop it.
  `web/modules/canvas_wiring.js` plans unique concrete-type connections, selected-branch insertion,
  splices, the wires of a group added in API form (add_nodes; `canvas_build.placedBlock` lays it
  out as one block), conflict/cycle checks and rollback on application failure (`tests/canvas_wiring.mjs`).
  `api/reference_blocks.py` holds the ready-made blocks distilled from workflows that do one
  thing well (repaints, upscales, ControlNets, face and hand detailing): begin_task hands the
  AI their directory, a line a use (a block's "job"; "want" words ask for its others; the follow line adds `POSE_NOTE`, the standard skeletons by `pose_id`, when the preset block runs here), `add_nodes(use=…, want=…)` has `pick` choose the best block this ComfyUI can run and builds it (or `block=` by name), its nodes and
  the settings that workflow used, a block whose pack is missing naming the pack and a stand-in;
  an upscale block takes an upscale model this ComfyUI has (and on a card of 8 GB or less decodes with
  ComfyUI's VAEDecodeTiled, `small_card`: one 2x decode took 20 minutes on 6 GB), a control block a ControlNet whose
  base model fits the canvas's model (the page's `block_model`, `model_advice.py`) and the
  picture to follow, copied into the input folder (`ai_pictures.to_input`); a block marked
  `scene` takes a second picture the same way (`add_nodes(scene=…)`, `$scene`)
  (`tests/test_reference_blocks.py`). Its links name roles that `web/modules/canvas_roles.js`
  finds on the canvas by their sockets (the sampler, its decode, the output node its picture
  reaches, what feeds an input upstream; several samplers: near_node_id); a node "like" a role
  takes its settings (a path, "$sampler.positive", the node feeding it), one that "replaces" it its links and place too (LanPaint's sampler for the
  KSampler), one "copy_of" "$sampler.model" is a copy of the canvas's model line, loader and LoRAs (a redraw's own model,
  swapped with set_model), before canvas_wiring splices it in (`tests/canvas_roles.mjs`). A "standalone" block (the
  picture from words) names no role: it is built on the model `add_nodes(model=…)` names or the task's picked one, its
  family's own files found beside it ("files": Anima's text encoder and VAE), and only on a canvas making no picture.
  Blocks chain: each says what it gives the next (its sampler and output node, "gives") and names its own
  loader ("own_model"); `api/block_chain.py` builds a list of steps on a new tab, the picture first, each next
  block anchored to what the step before gave (near_node_id and the page-only save_node_id, so several samplers
  and outputs are no guess), a step's model on the block's own loader with its LoRAs (`tests/test_block_chain.py`).
  `api/mcp_plans.py` is `add_nodes(plan=…)`: the AI's big steps for a picture resolved to ready-made blocks
  (use/want as for add_nodes, a model for the first step or a block's own loader), shown as a plan card
  (蓝图, panel block "plan", which only it makes; `api/ai_plans.py` keeps the card's rules: the user drops
  steps but the first, swaps a step's model for one of the same family listed with it, says build or what
  to change, and "build without asking" in ai_plans.json, `POST /anomalous/ai_plans/auto`), built by
  block_chain.py when they say build; a card answered after the AI stopped waiting is built by
  `add_nodes(route=<its panel id>)` (`tests/test_mcp_plans.py`). `web/modules/ui_ai_plan.js` draws the card.
  A plan is two steps or more; a model may be named by its file or name when only one main model has it; a way
  for a picture the user hands over (fix_hands) gives way to its use's way that goes on from the step before.
  Once a plan of several steps is built, the user's rule holds in `mcp_actions.run_workflow`: its first run is
  three bases (task "plan_previews"), and the whole waits for their pick ("plan_pick": refused once without one).
  `api/model_match.py` is the single known-model matcher for `api/reference_blocks.py` and
  `api/example_workflows.py`: it matches `api/block_models.json` specs against ComfyUI
  dropdowns and folders by exact physical byte size first and verified full-file SHA-256
  (reusing memory cache, `get_metadata` sidecar hashes, and `known_hashes.py`) before any
  open filename/header fallback (`model_heads.inspect`) (`tests/test_model_match.py`).
  canvas_roles.js takes a "…model" path past size-bound patches (LLLite, ControlNet, T2I-Adapter) on that line.
  `api/mcp_routes.py` (data: `api/routes.json`, `tests/test_mcp_routes.py`) turns picked main models into choices the user makes: `ask_user(routes=true)`
  shows the routes this ComfyUI can build for them (only for models use picture draws with, `mcp_canvas_edit.draws_picture`, and two of the same loader kind), a saved card using both first, its answer says what to call, and
  `add_nodes(route=…)` builds one from the ways on a new tab (a two-step chain); `get_toolbox` lists each picked model's cards as its examples. It also serves the starter sheets' `Start from` row (`main_models`: those use picture draws with, favourites first, with `cover`, `type`, `file`, `folder`, `base` and `metadata`; `ways_for` without `card`; `apply` sets `[first, second?]` via `ai_toolbox.pick` keeping non-LoRA picks without LoRAs, marks the task's canvas in a context of its own (`ai_task_canvas.begin_call`), builds on the task's tab, and adds a `user_route` step with `routes: true`). `begin_task` and `get_toolbox` tell the AI to ask for a route only while the task's picks still wait for one (`mcp_task_tools._routes_note`, `mcp_routes.waiting`), so a route chosen in the sheet is not asked for again.
  An AI placing nodes itself is a new route (`ai_gates.route_rule`): one reminder a task, or the user's OK.
- The job sheet (任务单): many runs of one canvas one after another, each row a prompt, settings by name or the canvas
  as it is, with its runs, and a rest between pictures if wanted (the viewers' prompt rotation and run interval).
  `web/modules/ui_job_sheet.js` is its sidebar at the canvas's right (Wide view over most of the canvas; while it stands
  at the side AMB's window keeps to its left, `--amb-sheet-room`), folded to a card in the corner (a node's and the
  empty canvas's menu entry in `canvas_menu.js`; closing a changed sheet asks: saved with the workflow through
  ComfyUI's own Save, or not wanted); `web/modules/ui_sheet_beside.js` keeps AMB on Prompts beside the editor
  (opened there by itself with room, AMB closed or on a page with nothing being edited, temporarily docked at the
  canvas's left via `anomalous-docked` so the canvas stays visible between them, and restored by `restoreSheetDock`
  when the sheet closes or widens without changing `localStorage`, unless the user clicks dock/maximize; reopened there by
  `browser.js` `show()` with no page asked for; a bar at the editor's top leads back while Prompt Studio is not open;
  the rail folds away beside the sheet in CSS, `owner.peekRail` shows it); `web/modules/ui_job_sheet_editor.js` its editor, what you see is what runs
  (the boxes the sheet changes among every prompt box of the canvas; the run settings folded to one line);
  `web/modules/ui_job_sheet_frame_cards.js` its frames as cards, a field for each box showing its words, pressed to
  edit them in Prompt Studio (typed in place only with no room for the studio; the frame worked on also
  has the canvas's other boxes to take in, a × to let one go, and its foot: Prompt Studio, a quiet ×n for its own
  runs, move, remove), one at a time under the numbered tabs of `web/modules/ui_job_sheet_frame_strip.js`
  (+ copies the last frame) or as a list, or pasted; `web/modules/job_sheet_draft.js` keeps the draft on its canvas
  (the root graph's `extra.anomalous_job_sheet`, written into the workflow history without a change; a canvas
  without one starts from its own words; dropped when not wanted; the sheet's run copies go without it;
  `tests/job_sheet_draft.mjs`); `web/modules/job_sheet_link.js` the one frame Prompt Studio edits while the editor
  shows, and which of its boxes (pressed in the sheet, a tab in the studio, its node picked on the canvas), and
  whether the studio turned away to a canvas node outside the sheet (`ui_prompt_target.js` shows and writes it,
  `tests/job_sheet_link.mjs`);
  `web/modules/job_sheet_frames.js` turns frames into rows, each frame's words for each box the sheet changes whole
  into that box (pure, `tests/job_sheet_frames.mjs`) and
  `web/modules/job_sheet_targets.js` lists the canvas's prompt boxes; `web/modules/ui_job_sheet_results.js` shows what it
  made by frame, chosen only or all, a star choosing a frame's picture (its prompts kept as a saved prompt through
  `ui_keep_menu.js` keepPictureAs), a press opening the gallery's image workbench,
  `web/modules/job_sheet_run.js` runs it on the page as saves run, from detached copies of the workflow kept at the start
  (the canvas stays as it is), the row filled in by `mcp_fill.js` fillPlan; with a rest the next run goes in once the one
  before has left ComfyUI's queue, with none one waits behind the one going. `web/modules/job_sheet_plan.js` holds the
  rules (`tests/job_sheet_plan.mjs`). `api/job_sheets.py` keeps the one sheet and where it stands, hears the page's
  reports, passes pause / stop / go on to it (from any page, the workbench's stop or the AI's stop_run; with its page
  gone another page takes it over) and writes a sheet the AI gave with `run_workflow(sheet=…)` on that call's run step,
  so run_status and the workbench follow it like a run (`tests/test_job_sheets.py`). Clearing or replacing a stale
  sheet stops its registered pending runs; a stop wins over a late pause report, and a queued run reported after
  stopping is cancelled. Attaching the AI step carries over the sheet's recent pictures once. Interrupted and
  removed runs count as unsuccessful (`tests/test_job_sheet_edges.py`). Every run's pictures are kept by frame (row)
  and round (`made`, capped per run and per sheet, read apart by `GET /anomalous/job_sheet/results` so the
  `anomalous.job_sheet` word stays small); `runs` lists each run's frame and round so `POST job_sheet/more` can add
  rounds of one frame at the end (an ended sheet goes again on the asking page, off the AI's ended step), and
  `POST job_sheet/final` keeps the picture chosen for a frame; a row may carry `label`, the frame's own words
  (`tests/test_job_sheet_frames.py`).
- A model's author text from Civitai in its details opens folded as the user last left it and can be translated
  into the window's language: `web/modules/detail_intro.js` (`tests/detail_intro.mjs`) keeps the fold and picks the
  language, `api/description_translation.py` translates it paragraph by paragraph through
  `translation_routes.translate_chain` (DeepL with a key, Google, MyMemory; long pieces cut smaller) and keeps the
  answer in user/anomalous/translations by the text's hash, never beside the models (`tests/test_description_translation.py`).
- A video cover in a model's details starts by itself and with sound unless turned off in Settings → Look & Interaction:
  `web/modules/detail_video_prefs.js` (`tests/detail_video_prefs.mjs`) keeps the two switches in localStorage, on by
  default, and sets up the details' player from them.
- Covers of the voice characters: `api/voice_covers.py` keeps one small square PNG per character's name (its
  versions share it) in user/anomalous/voice_covers, never in Anomalous_TTS's folders, and takes one away to the
  Recycle Bin; `web/modules/voice_covers.js` draws the cover or the name's first letter in a card's avatar and, on
  a click, picks a picture from the gallery (`ui_ai_gallery_pick.js` pictureGrid) or the computer and cuts it
  square, a tall one keeping its top (`tests/test_voice_covers.py`, `tests/voice_covers.mjs`).
- A prompt the canvas's model cannot read. `api/prompt_language.py` says whether the prompts a run sends are mostly
  Chinese, Japanese or Korean while a loader's model is of a family marked "reads": "English" in `api/model_profiles.json`
  (SD 1.5, SDXL, Pony, Illustrious, Flux, Chroma: CLIP and T5 read English only, and the picture would follow nothing).
  `web/modules/prompt_language.js` asks it before the AI's run_workflow and job sheet (refused once: called again
  unchanged, it runs) and before the job sheet's Start (said once) (`tests/test_prompt_language.py`). The AI's
  run is refused once too when the canvas draws from an empty latent and every positive prompt box is empty
  (`prompt_boxes.promptMissing`): an AI trying the tool out with no arguments drew pictures of nothing.
- An Anima LLLite on a model it was not made for. `api/lllite_fit.py` counts, from the two files' headers, the
  blocks an LLLite has modules for and the blocks of the drawing model it is put on (28 for the 2B Anima models,
  40 for the 2.9B ones): with more blocks than modules the pack stops the run with "depth_embed slices missing".
  `web/modules/lllite_fit.js` reads the uses from the prompt a run would send (each LLLite node and the loader at
  the top of its model line) and asks before the AI's run_workflow, which is refused with the nodes to change; an
  example with a Tile opens on a model the Tile fits (`tests/test_lllite_fit.py`, `tests/lllite_fit.mjs`).
- Saves of a workflow. `api/workflow_saves.py` keeps them, a group for each canvas, found by the key in the workflow's
  extra or by its file (AD-023), and finds a run's pictures in ComfyUI's history; `web/modules/snapshot_store.js` is the page's
  side of its routes, every change going through it so what shows a group hears of it. `web/modules/ui_snapshot_bar.js` is the bar
  under the canvas, following the open tab, with what is used while working there (a node's and the
  empty canvas's menu entry in `canvas_menu.js`, the home page's Saves card ("Compare multiple versions") and the rail's Saves button both open the Saves page through `savesFromHome` / `showSaves`; going back is one of ComfyUI's undo steps on the same tab and puts the save's pictures on their output nodes through the tab's `changeTracker`, a new tab is
  `loadGraphData` as ComfyUI opens a file). `web/modules/ui_saves_pictures.js` is a save's pictures there: a line of what fits, the rest folded into gallery cards. `web/modules/ui_saves_list.js` is the Saves view (opened via the rail's Saves entry, Home's Saves card, the bar, or the Workflows toolbar toggle), with a current-canvas status/step-guide banner on top (a live 3-step `→` strip covering baseline save, editing settings/models/nodes, and running side by side, stacking vertically via container queries at narrow widths, primed synchronously via `peekCanvasSave` and fetched in parallel for open groups so there is no collapsed-to-expanded flash) and a part for each
  canvas, open or not, with each save's pictures, its runs and the one thing a save becomes, a workflow card.
  `web/modules/snapshot_run.js` runs saves for both, on detached copies (`detached_graph.js`,
  `api.queuePrompt`), so no canvas changes and a closed one's saves run too; `web/modules/snapshot_plan.js` holds the rules (which widgets are seeds,
  what each run gets, compiling past a plugin that drops the graph; `tests/snapshot_plan.mjs`); `api/snapshot_routes.py` checks each save with
  ComfyUI's `validate_prompt` before anything is queued. A block's "variants"
  rebuild it for the canvas model's family (`reference_blocks.build`: on Anima an LLLite model
  patch instead of a ControlNet), and an "optional" node that only improves it (KJNodes'
  ColorMatch, the SAM3 pass before the hand detector) goes when its pack or its model (a block's
  "checkpoints") is missing, with the nodes it fed and fed on. `api/block_models.json` lists the models the blocks
  recommend (links, size, SHA256, licence, folder); a block's "models" names them and its
  "tested" says the card and a run's time, both shown in the Ways panel (a missing model is
  downloaded there with `model_download.downloadFrom`) and the time told to the AI with the block.
  `api/ai_skills.py` holds the skills beside them: advice the AI reads for a kind of job (how to
  write a prompt a model draws well), a data file each in `api/skills/`, building nothing.
  begin_task lists the ones on (name and a line), `get_toolbox(skill=…)` gives one, tool
  descriptions only point at them; each one fetched is a "skill" step of the task (`note_use`); advice that depends on the canvas's main model comes in the
  form for its size, its parameters counted from the file's header (`model_kind.diffusion_params`,
  `model_advice.main_params`). A skill on choosing among blocks names their uses ("ways"): its answer lists
  the blocks of those uses that can run here, each with when to take it, from the blocks' own "when"
  (`reference_blocks.whens`), so its words hold only the judgment and no block is written into them;
  every answer must fit `mcp_fit.BUDGET` (`tests/test_ai_skills.py`).
  `web/modules/mcp_canvas_brief.js` is the canvas in brief for an AI (pure): bounded path chains and node lines,
  the inputs a run needs that nothing feeds yet with the outputs that fit them, ComfyUI's
  errors; every canvas change answers with what is still unwired. `api/mcp_situation.py` is
  get_situation: the task, that brief (describe_canvas with `brief`; describe_canvas in full gives a
  big canvas's nodes as lines with their settings to stay readable, and says what to do on an empty one), the latest run and the
  next step in one answer kept under Antigravity's size for answers it files away, for an AI
  starting a new chat or lost (`tests/test_mcp_situation.py`, `tests/mcp_canvas_brief.mjs`).
  `api/mcp_directory.py` is the directory of the tools by what an AI wants to do (as this file is
  for the code): each tool under its stage (`action_catalog.TOOLS`) with its title, built from the
  registry, in begin_task's answer and in get_situation's while there is no task, the tools by
  name alone when the titles would make that answer too long to read (`tests/test_mcp_directory.py`). AI apps are offered every tool (they load what they need
  themselves: Antigravity reads a tool's file before its first call) unless the address names a shorter set:
  `api/mcp_tool_sets.py` serves `?tools=core` (drawing in the AI app's own chat, no workbench) and `?tools=mine`
  (the user's pick, `anomalous/ai_tool_sets.json`), with the instructions cut to the listed tools; only the list
  shrinks, tools/call takes every tool (`tests/test_mcp_tool_sets.py`). A task an app calls through a set without the
  workbench is marked `chat_only` (`note_mode`, right after the call's step begins; cleared when the app comes back with
  every tool), and the task list's rows carry it, so the canvas card keeps away from it but for a gate. `api/ai_starters.py` gives the home page's AI
  cards what they need (GET /anomalous/ai_starters: saved workflows with their presets by file; whether downloads ask, the app
  that came last and which of those lists it holds, whether any app has come and how many base models ComfyUI lists,
  for the line a card's sheet opens with; `tests/test_ai_starters.py`), and the Connect guide the app that
  called last since ComfyUI started (GET /anomalous/ai_callers, from `ai_callers.note` on every request). mcp_directory.py also keeps which
  list each app fetched last (`anomalous/ai_tool_lists.json`), so a call from an app still holding
  the list of an older Anomalous is told so and the task header says how to reconnect it.
  `api/mcp_fill.py` gives run_workflow its blanks, a daily run in one call: a saved workflow, or
  one of its 方案 ("workflow / plan": a saved parameter set of it, `mcp_tools.plans`, which
  list_workflows lists, each card with its route in one line from `api/workflow_route.py`: its passes,
  models, enlargement, control models and finishing nodes, read from the saved graph as `recipe_flow.js`
  reads it on the page; the page opens the workflow and applies the set as its Apply button does),
  opened in the task's tab once and reused (the page marks the tab with the workflow's file, and the set's),
  then the prompts, seed, size and the picture a LoadImage reads filled in by the page's
  `fill_slots`, planned by `web/modules/mcp_fill.js` (pure). Any other setting goes by its name
  (`values`, also set_values without a node): the one node that has it, else the AI names the
  node; the fixed blanks are roles (which prompt, which latent), not a list that grows. With them a run asks as the stricter
  of its gate and the canvas's (`action_catalog.ALSO_CANVAS`). `tests/test_mcp_fill.py`,
  `tests/mcp_fill.mjs`.
  `api/run_refusal.py` says ComfyUI's refusal of a run as what to do next: the page passes it on
  as data (`web/modules/mcp_run.js` refusal), each problem becomes a line naming the node, what
  is wrong and the tool that fixes it. `tests/test_run_refusal.py`, `tests/mcp_run.mjs`.
  `api/ai_toolbox.py` keeps what the user hands the AI to work with in a task ("给 AI 的素材",
  `web/modules/ui_ai_toolbox.js`: the one picker, a large window opened from the message box's "+"
  (`ui_ai_plus.js`, the co-pilot's message box) or the materials part's "Add materials"; it places the task badge and search in
  the modal header and the kinds (models, ways, combos, workflows, prompts, node types) in the top
  toolbar beside the filters all / given / favourites / recent, with a compact 3-column body
  (facets, card grid with base model chips and folded model versions, and detail pane with live
  message-remark input and Hide button in private tasks) plus a picked-chips bar in the tray;
  the picker keeps no copy of message refs or task picks and redraws via `anomalous-refs`,
  `anomalous-ref-note`, and `syncToolboxTask`). Sent, such a ref is handed over: `ai_toolbox.hand_over`, called by
  `ai_panels.leave_message` under the lock that stores the step, puts the refs `ai_toolbox.handed`
  accepts on the task's picks (its own, else the favourites standing in; their mode kept; no step
  of its own). Taking a thing back and changing the mode post the picks at once (a `user_toolbox`
  step). What the picker showed last (kind, second column per kind, base model) and what was sent
  lately (kind and id, 30 at most, nothing from a private task) are kept on this browser:
  `web/modules/ai_toolbox_state.js` (`tests/ai_toolbox_state.mjs`).
  By the names the AI's tools use (and whole custom node packs by folder, `packs`: get_toolbox
  lists their node types, `chosen` counts them picked), with a mode: prefer, or only (add_node / new_workflow then
  refuse other custom or paid node types). Node types come from the page's own definitions
  (`web/modules/ai_toolbox_data.js`: LiteGraph's registered types and their `nodeData`, plus
  `loadPickerSources`, `wayItems`/`fetchUsableWays` from `GET /anomalous/ai_blocks`, so no extra ways table),
  the rest in one answer from `api/ai_toolbox_catalog.py` (combos, workflows with covers and prompts,
  prompts saved or inside combos and workflows as `combo:<name>` / `workflow:<name>`, models with
  covers), read ahead when a task header is drawn and kept a minute.
  (What a task was handed shows as one line over the co-pilot's conversation, `ui_copilot_stream.givenLine`.)
  `web/modules/ui_ai_toolbox_cards.js` draws the cards (in the large window a bar over the cover on the pointer
  or focus, Put on the message and a model's own page, and a picked card's note to the AI on the card,
  `cardExtras`; the detail pane follows a card the pointer rests on, PEEK_DELAY, and keeps a pressed one
  until it is unpinned), the detail pane (a model's
  "Open its page" shows it in the browser through `ui_scan_lists.openListedModel`; its Back reopens the picker on it)
  (including the live message remark box with Hide support) and the full modal's picked-chips bar
  (`renderPickedBar`); `web/modules/ui_ai_toolbox_sources.js` renders the kind tabs (`renderKindRail`),
  filter pills (`renderFilterTabs`), compact subhead (`renderSubhead`), facets, base chips, and
  pack bar while indexing LiteGraph node types and custom node packs; 
  `web/modules/ui_ai_toolbox_icons.js`
  each pack's badge, and the illustrations (`web/assets/toolbox_*.webp`, made
  with ChatGPT): the empty selection and the stand-in cover of a combo, workflow or model. Favourites (`anomalous/ai_toolbox.json`) stand in until the user picks for
  a task. A pick is a `user_toolbox` step or handed-over message attachment the AI gets; begin_task
  names the picks, `get_toolbox` gives them in full, find_nodes lists them first.
  A rewired input shows in the receipt as a `wired` change
  (`activity_diff.js` keeps what feeds each input).
  `web/modules/mcp_run.js` captures exact prompt IDs from one native queue request,
  preserving native seed/widget callbacks and excluding later manual batches. Busy submissions
  and unsupported host request IDs are refused before queueing; wrappers/listeners are released.
  `run_workflow(base_only=true)` queues the first pass alone (`web/modules/base_only.js` cuts each
  queued prompt down to the samplers nothing samples before and what they feed, picture nodes made
  PreviewImage, a base handed on unfinished finished and decoded; a picture made from the base, as the
  mask a later step previews, is not one of them; the canvas never changes); when it
  ends `api/ai_bases.py` puts the previews on a picks panel with their seeds, copies the picked one
  into the output folder and holds its seed, which the task's next run puts on that sampler "fixed"
  and keeps under every try; until newer bases come or the task moves to another canvas, another
  preview may be taken instead (answer `change: true`), kept and held the same way, the AI told. Where the rest takes the base's picture, that run takes the kept picture
  (LoadImage) and the base is not drawn again (`onKeptBase`); a base handed on as a latent (the mid-way
  switch) is drawn again from its seed and the base that run saves is compared with the kept picture.
  `api/mcp_prompts.py` serves `prompts/list` / `prompts/get`: ready-made requests (the AI app's
  slash commands) that tell the AI how to do a common job so the user can follow it on the AI
  workbench. `api/mcp_apps.py` serves the MCP Apps extension (`io.modelcontextprotocol/ui`):
  `api/mcp_app/task_card.html`, Anomalous's own card that apps supporting it show in the
  conversation under `begin_task`, `show_panel`, `report` and `run_workflow` results
  (`resources/list` / `resources/read`, `_meta.ui.resourceUri` on those tools). The card reads
  the task through `app_task_view` (steps, inline gallery thumbnails, open questions) and
  answers the AI's questions through `app_answer`, tools marked for the card only
  (`visibility: ["app"]`, never steps, never given the user's news). It never answers a gate:
  an OK is only given in Anomalous, so no tool an AI can reach grants one.
  User guide: `docs/guides/mcp.md`.
- The AI workbench (1.62). `api/ai_task_summary.py` is a task's row for the lists (title, state, counts, newest
  picture, open questions), reading a damaged record (a step that is not an object, a panel that is text) as
  nothing rather than failing, so one bad file never empties the lists (`tests/test_ai_task_summary.py`).
  `api/ai_tasks.py` keeps every MCP call as a step of a task (one
  file per task in the ComfyUI user folder, `anomalous/ai_tasks/`, the newest 300): a task is
  named by the AI (`begin_task`) or is one app's calls without a long pause (20 minutes); a
  step keeps the tool, a short summary, whether it worked and what it made (models, the combo,
  the canvas change by its activity entry, the spoken audio, the scan; a run's pictures are
  watched in ComfyUI's history until it ends, `api/ai_task_runs.py`, which also reads where it
  stands from ComfyUI's queue and progress registry, never changing them: queued and how many
  are ahead, or the node running, its steps, a percent like ComfyUI's tab title and the nodes
  done; kept on the step in memory, sent to the page as `progress` events that only move the
  step's bar, and given to the AI by `run_status`, which can wait for the run to end, and as
  `your_run` with one sentence in the AI's other answers while it goes and once after it ends
  (that first answer also carries up to four thumbnails of its pictures: `show_pictures`;
  a failed one names the node ComfyUI stopped at and its error from the history's
  `execution_error`, folders cut to the file name: `failure_of`),
  so the AI need not look for itself; the console's lines, time left, memory and the size
  warnings come with it, `api/ai_run_watch.py`, and the page draws them with a stop button,
  `web/modules/ui_ai_run_live.js`). A step a restart left
  `"running"` is marked stopped when the record is read again. What each tool is, in one
  place, is `api/action_catalog.py`: its kind (colours, words, counts), the stage of the work
  it belongs to (model, combo, prompt, canvas, run, picture, voice, library: the flow over a
  task) and its gate (canvas, gpu, download, network: what the user may want to approve); a
  test keeps it and the MCP tools in step. `api/ai_task_changes.py` puts the user's own changes
  (activity entries, `activity_log.add_listener`) made while an AI works into that AI's task
  as `user_activity` steps, which the AI receives once with its next call (a message of kind
  `change`); `activity_log.tag` names the task on the entry, and the activity page links to
  it. `api/ai_gates.py` holds the user's gates: each gate is `auto`, `ask` or `never`
  (`anomalous/ai_gates.json`, `/anomalous/ai_gates`); `mcp_server.py` asks it before running a
  tool. Its three safety levels (`LEVELS`: `careful`, `balanced`, `free`, or `custom` when a
  row differs; `level()`, `set_level()`) set the five gates together with `node_rule`,
  `route_rule`, `no_answer` and `ai_plans.auto()`, leaving unrelated settings alone. It also keeps (`anomalous/ai_tools.json`) how long in all an AI waits for the user's answer (`answer_wait`: 1, 3 or 10 minutes): `api/ai_answer_wait.py`
  tells an AI whose question is still open to wait on with get_answers until then, and while the
  user types (the page posts `POST /anomalous/ai_tasks/{id}/typing`) until a minute after their last
  key; report and show_panel remind it to end each round with ask_user. With `ask` the step waits in state `asking` (what it would do listed) for up to 50 s;
  the user's Allow or No comes through `POST /anomalous/ai_tasks/{id}/gate`. Unanswered by
  then, the AI is told to wait and call again; the later answer reaches it as a message of kind
  `gate`, and the same call made again after an Allow goes ahead without asking twice.
  `api/ai_marks.py` keeps the marks the user draws on an output picture for the AI
  (`POST /anomalous/ai_tasks/{id}/marks`: the marked PNG, checked, kept in
  `anomalous/ai_marks/<task>/`, never the output folder, gone with the task; the marks as
  fractions with notes): a `user_marks` step the AI receives like a message (kind `marks`) with
  the marked picture attached as an image to the same answer. In a private task, where the AI sees no
  picture, the user may release boxes: `api/ai_release.py` cuts each part out of the original (a quarter of
  the box as margin, the box framed in red dashes, drawn anew as a plain PNG with no text in it, at most
  768 px) and keeps it beside the marks; it also makes a stand-in (`POST /anomalous/ai_tasks/{id}/standin`:
  the task's last picture's own workflow with the positive prompt replaced by a harmless one, previewed,
  refused when it reads a picture), a `user_standin` step. These reach the AI marked (`ai_release.RELEASED`)
  and are the only pictures `ai_privacy.guard` keeps in a private call; nothing of `brief()` goes with them,
  and the AI has no tool that cuts. `web/modules/ui_ai_released.js` shows them (the marks' and the stand-in's
  timeline rows, the privacy overview's list) and asks for a stand-in. `web/modules/ui_ai_marker.js` is
  the marker window (box, circle, arrow, pen; three colours; a note per mark; a brush for the
  area to repaint) opened from a picture's ✎ on the AI page, and the timeline row of marks sent.
  The user also picks how to change it (`ai_marks.MODES`: leave it to the AI, only the marked
  areas, the whole picture anew), the first line the AI reads, as the user's choice, and the
  timeline row says it. For only the marked areas the page also sends a mask (white where boxes,
  circles, lines and brush strokes are); the server writes the picture with that area as its alpha to ComfyUI's
  input folder as `anomalous_inpaint_<step>.png` (a new file, never replacing one; kept when the
  task goes, as workflows may load it), and the AI's marks message carries its name with how to
  inpaint with it (LoadImage gives the MASK). The canvas tools read ComfyUI's lists anew once
  when a value is not among a drop-down's choices, so they take such a new file.
  `api/ai_repaint.py` lets the AI agree on that area with the user first (propose_repaint_area:
  boxes or ellipses, grown and softened by pixels): both areas tinted over the picture into the
  task's marks folder, side by side on a panel (block `area`, `ui_ai_panel.js`) with the AI's,
  the user's own or marking again; the picked area is written like the user's mask
  (`ai_marks.write_inpaint`, soft edges kept) before the answer is recorded, so the answer the AI
  reads carries `inpaint_image` and the inpaint note. Building the repaint stays the AI's.
  Options Anomalous makes name a page word (`label_key`). `tests/test_ai_repaint.py`.
  `web/modules/ui_ai_gate.js` draws the card under a step that asks and the Gates window (the safety level first, the
  single settings folded under it, "restore every default": POST {reset: true});
  `ui_ai_handoff.js` is "Hand to AI" on a model's
  page, an output image's inspector and a combo card: a task the user starts with `about`
  (the model's `model_id`, the image, the combo's name; checked in `ai_tasks.start_task`, with an optional `beforeNote` hook before leaving the first note),
  which `begin_task` hands to the AI; after creating the task it opens it in the co-pilot beside the canvas (`openAiTask`). `ui_ai_canvas_hand.js` is "Hand to
  AI…" in a node's and the empty canvas's right-click menu: ready wishes for the canvas or the node, sent to the task
  an AI is on now as a message or as a new task about the canvas (`about` {type: canvas, tab}: `ai_task_canvas.spec`
  gives the page that tab as `from`, so the task's reads, runs and copy start from it, `mcp_task_tab.js`); a run that
  fails on the page offers "Ask the AI" with ComfyUI's words. It tells the page through the
  `anomalous.ai_task` event; `api/ai_tasks_routes.py` serves `/anomalous/ai_tasks` (list, one
  task, start, rename or remove, a panel's answer, a message, `/anomalous/ai_routes` for `main_models`/`ways_for`, and `POST /anomalous/ai_tasks/{id}/route` for `mcp_routes.apply`). The user can start a task first
  (New task): it waits, and the next app that calls takes it over, so its work starts there
  instead of joining its last task (one waiting at a time, found again after a restart).
  `begin_task` resumes a waiting or active task, including preliminary reads, and keeps a user's title;
  `new_task=true` explicitly separates a new request. Ended or idle tasks are not resumed, but for one named by
  its id (`task`, which a new chat's line gives, `ui_ai_call.js`): that one is taken, opened again if it ended (`mcp_task_tools._open_again`).
  `mcp_server.py` starts an in-flight `"running"` step before each call and updates the same step in place when it finishes or fails (the app's name from its client
  info or User-Agent); `api/mcp_task_tools.py` holds the AI's own tools for it, `begin_task`
  and `report` (a note, with pictures from the output folder it made another way).
  `web/modules/ui_copilot.js` is the AI co-pilot, where working with an AI happens: a column docked at
  the canvas's right edge in `.graph-canvas-panel` (the canvas stays in view and in use; below a 720 px canvas it
  takes the width and "Canvas" folds it into the canvas card, `ui_ai_float.setAiFloatCopilotOpen` keeping the card
  away while it is open). Its head: the task's name as the switcher (rename, remove, new task, recent tasks, all
  tasks), "Results" (`ui_copilot_shelf.js`: every picture of the task, round by round, newest first), the lock (the
  AI view, `ui_copilot_lens.js`: the whole conversation as the AI got it, `ai_privacy_view.maskTextForView` and the
  task's `sealed` tokens, pictures as grey blocks; a bar with the privacy switch and Privacy Overview for the
  item-by-item settings), wide (most of the canvas down to its foot: the tasks as a rail at its left,
  `ui_copilot_tasks.js`, which also makes the switcher's list when docked; the task as when docked on the right, its
  switcher then only rename, stop, remove; Canvas left out of the head), the desktop window (it folds into
  the canvas card, `ui_ai_float.popOutAiCard`, and opens again when that window closes), fold, close. Under it the beat, one line of what the AI does now (`copilot_events.beatOf`,
  from `ai_float_state.floatState`) with Pause or Stop. Then the conversation (`ui_copilot_stream.js`, drawing
  `copilot_events.taskEvents`: the user's words right, the AI's words and pictures left; a stretch of looking and
  canvas work as one line of what changed from the activity entries, with "Show on canvas" and Undo; a run with
  its pictures and what it was made with, `ai_run_recipe.recipeOfRun`; a question; panels the AI showed drawn by
  `ui_ai_panel.renderPanel`; quiet lines for the rest; pictures shown and then picked among stand once, in the
  pick). Each event keeps its node while its signature holds. At the foot "your turn" (`ui_copilot_turn.js`,
  `copilot_events.turnOf`: a gate's card, a pick among pictures pressed in the conversation and sent from here, a
  choice's buttons, a question the message box answers, or the way to a card that answers itself) over the message
  box (`ui_ai_message.js`). With no task open, the start (`ui_copilot_home.js`: one box that starts a task on the
  canvas open now, the canvas hand-off's wishes, the tasks to go on with). `ui_copilot_beat.js` draws the beat (when the
  AI went quiet: for how long and "Copy a nudge", a line to send it back). `ui_copilot_glow.js` lets the nodes the
  AI just touched glow on the canvas (outlines in a layer over it that follows pan and zoom; the graph itself is
  untouched) and "Show on canvas" brings them into the part the co-pilot leaves free. `copilot_events.js` holds the
  rules without DOM (`tests/copilot_events.mjs`). The page's "anomalous.ai_task" event keeps it current.
  `web/modules/ui_ai_workbench.js` is the AI page in AMB's window (rail entry `ai`): every task as a grid of cards
  (its newest picture, name and state; those waiting on the user first), opening one closes the window and
  opens it in the co-pilot (`openAiTask`); the ways the AI may use (`ui_ai_blocks.js`); a home page starter card
  laid out here first (`openAiStarter`, `ui_ai_starter_sheet.js`). Also the home page's "What the AI did lately"
  and the rail's dot (`owner.railNews`). Until 2026-11-30 this page was the workbench itself: a task list, a
  timeline and a side column of panels, results and materials (removed, with their modules).
  `ui_ai_message.js` is the message box, made
  once per task and docked at the co-pilot's foot: a growing input, `+` (`ui_ai_plus.js`), the gallery button beside it (no separate materials button), exposes `box.refs` (`ui_ai_mention.js` with `MAX_REFS = 12` and `swap` keeping per-ref note), records sent picker items via `recordRecent`, and
  over it what the message carries (`ui_ai_tray.js`: pictures to mark up with
  `ui_ai_marker.js` or leave out, and chips of attached or `@`-named items each with an optional one-line note box whose placeholder switches in privacy mode), and over that what the task needs or
  does now (`ui_ai_now.js`: a gate to allow, a run's progress with stop, the AI's open question
  to answer there; with none of that, `ui_ai_call.js`'s lines to paste into the AI's chat once it
  has stopped, which `ai_call_lines.js` picks by what waits for the AI: a run it was not told has
  ended (with what to do next: again, another composition, this one larger), a reply it has not got, else go on, and a
  line for a new chat; `tests/ai_call_lines.mjs`). `ui_ai_notify.js` is the desktop notification for a user who is in
  another window when the AI asks, a step waits for their OK or a run ended that the AI was not told of (`ai_notice.js`
  reads that from the "anomalous.ai_task" event, `tests/ai_notice.mjs`); off until turned on in a task's ⋯ or on the
  page of a waiting task, kept in the browser. `ui_ai_float.js` is the AI's unified rounded card over the canvas (in `.graph-canvas-panel`,
  like the saves bar): while AMB's window is shut it follows a task at work with a semantic status icon badge, concise subtitle, top activity accent, a gate's OK, a short
  answer, Pause and an embedded line to the AI; dragged, folded into a capsule pill, or closed by the user (kept in the browser). `ui_ai_float_parts.js`
  draws its body sections; `ai_float_state.js` is, without DOM, when it shows, what it says first and which task it
  follows, and that a `chat_only` task gets it only for a gate (`tests/ai_float_state.mjs`). `ui_ai_float_pip.js` moves
  the card into a desktop window on top of every app (Chrome / Edge's Document Picture-in-Picture, with AMB's stylesheet
  and the theme's classes) and back to the canvas when it closes; a browser without it shows no button for it.
  Workbench rehearsal can float a preview task explicitly. The float restores the previous card and discards
  preview task references and drafts when the rehearsal ends.
  `ui_review_console.js` is the author's hidden review console (Ctrl+Shift+Alt+G, five quick clicks on the version
  number, or `#amb-review` / `?amb_review=1`; loaded only then, styles `styles/64-review-console.css`): it rehearses
  the card on made-up tasks through the card's own drawing (`setAiFloatPreview`: a press on the card goes to the
  console, nothing to the server, nothing kept in the browser), shows the rail of another kind of user
  (`previewPins`, never kept), opens Home's first-run welcome dialog / scan dock in memory (`previewFirstRun`
  cycles `idle`, `offline_choice`, `running`, `done_missing_covers`: its buttons scan nothing, Key save stays
  in memory, and nothing is written to disk or hides the real card), cycles first-visit page tips on Models and
  Gallery in memory (`previewPageTip`), previews theme and language in `interface_settings.js`, and opens a few
  windows. `review_workbench.js` runs the six AI workbench scenes through
  the normal task, timeline, composer and Stage views. It owns scene selection, live progress, locale refresh and
  teardown. The preset's view scope closes its pending AI windows, menus and confirmations through
  `ui_dialog.js`, `ui_ai_connect.js` and `ui_popup_menu.js`. Task handoff
  (`ui_ai_handoff.js`) checks the scope between requests, and `ui_ai_notify.js` keeps the preview
  notification switch in memory. `review_workbench_data.js` owns the DOM-free fixtures and in-memory AI API. Preview writes update
  that store, and results carry inline SVG `preview_url`s for the rail, timeline, lightbox and Results view.
  `review_fetch.js` keeps a single wrapper for both rehearsals. Workbench task routes take priority over empty
  sandbox answers, and the last departing rehearsal restores the original fetch (`tests/review_workbench.mjs`,
  AD-036). The blank sandbox, `review_sandbox.js`, is AMB as a new user meets
  it, kept in memory: while it is on, every `/anomalous/` request goes to the pretend server of
  `review_sandbox_data.js` (a read it has no stand-in for is answered empty; a change it does not stand in for is
  refused with a toast and never sent, uploads by XHR too; Civitai's API is not asked about its fingerprints), AMB's
  `anomalous_*` storage keys (plus ComfyUI's open workflow tab/draft persistence keys via `isWorkflowStorageKey` so a reload
  mid-sandbox leaves no ghost tabs) live in memory (theme and language stay real), the
  canvas in front is a temporary tab of the sandbox's whose model boxes list its files (`app.refreshComboInNodes` and
  `app.loadGraphData` stand in while it is on), and the pages forget what they kept (`resetDownloadMemory`,
  `resetFirstRun`, `setPageTipSandbox`, `clearDoctorBanner`, `forgetCivitaiAnswer`, `forgetTidyCount`, `forgetSources`);
  leaving waits for a scan it started, closes its tab and puts each back. Its storage hooks also support a
  separate workbench overlay for AI preferences and rehearsal navigation. Either overlay can exit first.
  `review_sandbox_data.js` is, without DOM,
  that server: an empty or one-model library, Civitai answering or not, a scan and a download moved on by the clock,
  the routes it answers, `isWorkflowStorageKey`, and the reads it lets through (`tests/review_sandbox.mjs`); `review_sandbox_workflow.js` its
  made-up files: the library's model, the workflow someone shared (four models, with the fingerprints and links a
  shared workflow carries), how the Workflows page lists it and where each can be downloaded from.
  `review_scenarios.js` is, without DOM, those tasks (shaped as `api/ai_tasks.py` keeps them), what a press
  does to them and the users' rail pins (`tests/review_scenarios.mjs`). The task head's "float over canvas" puts a task on it, `browser.js` tells it when
  the window opens and closes, and it opens the workbench through `owner.openAiTask` (set by `watchAiTasks`), so it never
  imports the page; while the window is shut, the page's toast for a panel or a gate gives way to it. `ui_ai_drop.js` takes pictures dropped on the box or pasted, kept in the
  output folder's ai_inbox (`POST /anomalous/ai_pictures/upload`, `ai_pictures.save_upload`). `web/modules/ai_chat_plus.js` holds the DOM-free logic (per-ref note sanitization and `attached: true` serialization; `tests/ai_chat_plus.mjs`). `web/modules/ui_ai_plus.js` is the 4-row "+" menu (`models`, `ways`, `other` -> `combos|workflows|prompts|nodes` else `combos`, opening or switching the single picker in the side column; plus shared `ui_ai_start_from.openBuildRouteWindow` dialog, and `@` hint). `ui_ai_mention.js` holds those refs
  and gives it "@" (the task's pictures, the gallery's newest and those its search finds,
  combos, models, active usable ways, workflows, prompts, node packs and node types from the materials picker's
  data) `ui_ai_gallery_pick.js` is the gallery grid pictures are attached from.
  `api/ai_message_refs.py` checks what the message names (`models`, `combos`, `workflows`, `prompts`, `nodes`, `packs`, `ways`, `pictures`, optional `note` up to 200 chars -> `user_note`, and `attached: True` -> handed over into task picks with `handed: True`) and gives each to the AI
  with the message (in full — `lookup("ways", ...)` gives name, title, about and `reference_blocks.call` —, pictures attached; get_toolbox shares its `lookup`),
  `tests/test_ai_message_refs.py`. The co-pilot's conversation tells the user's own steps, the AI's notes, the skills it fetched and what happened outside Anomalous. `api/ai_outside.py` is that last: when the AI calls (never in the
  background) it looks at the top of the output and input folders, by the files' own times, for
  pictures no ComfyUI run saved and pictures rewritten in place since the AI's previous call
  (an `outside_files` step; the AI is told with its answer), and keeps `log_outside`, the AI's
  own word on a command or script it ran; both are steps of kind `outside`.
  `tests/test_ai_outside.py`.
  `api/ai_decisions.py` reads a task's key decisions for an AI picking it up (begin_task's and
  get_situation's `decisions`, a task going on from it): the user's own choices read from the task's steps (panel answers, gates, materials from `user_toolbox` or handed-over `user_message` attachments, pre-built routes — `user_route`, `ai_panels._collect` `kind: "route"` —, the canvas
  mode — `ai_task_canvas.set_mode` adds a `user_canvas` step — and stops), and `decision` steps
  an AI recorded with `log_decision`. That tool left the list on 2026-11-30 (52 tools): the
  user's choices are kept as they make them and the AI says its own in `report`, so it only
  doubled the timeline; `mcp_task_tools.RETIRED_TOOLS` keeps it answered for an app holding an
  older list (`mcp_server._callable`), never an unknown tool. The page has no Decisions view any
  more: a `decision` step of an old record is one quiet line in the co-pilot's conversation (`ui_copilot_stream.js`).
  `tests/test_ai_decisions.py`. `api/ai_callers.py` names who calls (the
  app from its client info or User-Agent, a session, a task it names); an app whose task ended or
  paused goes on in the task the user wrote to and it has not read (`ai_tasks._take_replied`,
  which opens it again). `api/ai_task_links.py` keeps which task
  a task goes on from (`from`: set when an AI begins a new task while on another, or by the user
  with the ⋯'s "goes on from"; New task always starts one of its own; changed or taken off by the user, never a loop); `GET` of a
  task adds `links` {from, next}, begin_task gives an AI the task it continues and what was
  decided there (`continues`). (the co-pilot does not show these links;
  the old page's `ui_ai_task_links.js` went with it on 2026-11-30); `ui_ai_task_menu.js` is what renaming and removing a task do (the co-pilot's switcher); `ui_ai_halt.js` is Pause and
  Stop and take back (asks, has the server halt the task, then closes the copy made for it, `mcp_task_tab.js` closeCopy,
  or undoes what of the AI's changes on another tab still can be); removing a task
  (`ai_task_links.remove`) joins those after it to the one before. `tests/test_ai_task_links.py`. `ui_ai_recent.js` the home page's list, `ui_ai_shared.js` what the page's parts share. `ai_run_recipe.js` extracts what a run was made with (models, LoRAs, sampler settings, prompts, aligned with privacy tokens) for the co-pilot's "Made with" line. `ui_ai_blocks.js` is the ways the AI may use (出图方法, on the AI page of AMB's window, "Manage" beside its heading): the ready-made
  blocks that can run here by job (GET /anomalous/ai_blocks, `reference_blocks.status`), a short row each
  (a line of its words from its data file, the rest once opened) with a switch that keeps it from the AI
  (POST, `user/anomalous/ai_blocks.json`); then the skills (`ai_skills.status`), each with the same
  switch (`user/anomalous/ai_skills.json`), those of the task's kind only (a private task's, else the
  others), as the AI gets; last, folded, the blocks lacking a pack (a way into ComfyUI-Manager) or a
  model, each saying what. For a run the AI did not wait
  for (`ai_gates.run_wait` "call") the server marks the ended run `call_ai` until the AI is told,
  and the lines over the message box are about it meanwhile.
  `web/modules/ai_task_cache.js` fetches/posts tasks (`fetchTasks`, `postTask`, `readTask`) and caches/fetches activity entries (`keptEntries`, `missingEntries`): a task picked shows at
  once from there (read ahead while the pointer rests on its row) and again, what changed, when the
  server answers. Rehearsal boundaries clear this cache, and a late read cannot refill it. The stage's pictures, like the
  timeline's, load the 512 px thumbnail first and the file itself only when shown larger. `ui_ai_icons.js` is the AI pages' one set of line icons (including the shared animated `thinking` halo-star used across the AI workbench and canvas card) and the icon button, while `ui_ai_now.js` also shows a between-steps thinking bar while the AI was active within `ACTIVE_SECONDS`.
  `ai_text_format.js` lays out what the AI writes (its notes and replies: headings, lists, bold,
  code) with textContent only. A note may answer the user's message or marks (`report`'s
  `reply_to`): the two steps point at each other, and the timeline links them both ways.
  `ui_ai_art.js` holds the AI pages' pictures (`web/assets`, drawn with ChatGPT in one style) and `emptyState`, an empty
  view made of a picture and one line; `warmArt` asks for the first screens' pictures (the starter cards, a new task's steps)
  at high priority when the window opens (`browser.js` `show`), once per page, so they arrive with the words, and `fadeIn`
  lets a picture still on its way fade in. `ui_ai_connect.js` says how to connect an AI app: first, without a waiting
  task, the way the AI works (`ui_ai_tool_set.js`: every tool with the workbench and the canvas card, the short set for
  the AI app's own chat, or the user's checklist by stage; the address follows), then a sentence to send the AI so it
  sets itself up and starts on a waiting task, a line that turns green once an app has called (`connectionLine`), and
  folded under them the address, each common app's way and the rules; in a window from the list's "Connect an AI",
  and as a card (`connectHint`) that opens the guide in place on the empty page and over a task waiting for an AI
  until one has ever come. `ui_ai_starters.js` is the home page's "Let the AI do it"
  (a bar under the tool cards, folded until opened, remembered in the browser: the app that came last, a warning when its
  list is a short one, shown folded too, six starter cards; drawn at once, what needs `GET /anomalous/ai_starters` fills in
  when read; `starterGrid` gives the six cards): the six AI-task starters (`private`, `picture`, `say`, `plan`, `canvas`, `try`) open on the AI page of AMB's window (`openAiStarter` in `ui_ai_workbench.js`) rendering `renderStarterComposer` with a mode-switcher bar; what it starts opens in the co-pilot. `ui_ai_starter_sheet.js`
  holds `STARTERS`, `cardTags`, and the mode composers (fields, readiness lines, what Start ensures; live gallery preview beside "How should it change?" in `picture`, and `privateFields` in one uncluttered scroll with `sealFlow` / LoRAs), creating a
  prepared task with its switches set (a new tab; privacy for the private card) through `ui_ai_handoff.js` `startTask`;
  a card's tags name only what Anomalous makes sure of. The private card puts the prompt the AI gets as a token
  first (`web/modules/ai_name_guard.js` finds, before any message goes, a hidden model named in words the way to the
  AI leaves as written, for `ui_ai_model_lock.js` guardNames to ask about; `tests/ai_name_guard.mjs`);
  Picked models, LoRAs and the chosen saved workflow show as cards outside their picker windows
  (`web/modules/ui_picked_card.js`: cover, name, one line; a press opens the picker, an × drops a LoRA, a dashed card adds one).
  `web/modules/ui_ai_private_sheet.js` adds its optional LoRAs (from the materials catalog with user favourites, named in the first
  message by file name so the task's privacy turns them into tokens, picked in the reusable model picker) and the four-box drawing of what happens to the prompt.
  "Run my preset", one of the home page's smaller tool cards (`openPresetSheet` reads the saved workflows first;
  without changes it runs locally via `ui_ai_preset_sheet.js`, whose "same again" line comes under those cards), steps via
  `web/modules/ui_ai_start_steps.js` (numbered dots, one step's question and fields at a time, Back / Next with a
  step's own check, Start on the last).
  For "say" and "private", `web/modules/ui_ai_start_from.js` draws
  the leading "Start from" row and also exports `openBuildRouteWindow` + shared `newRoutePart` so both the starter sheets and the message box's "+" / `/build` command share the exact same "Build a new one (text to image)" fields (the models picked as numbered cards showing type, Base Model and version via `modelMetaSummary`, with a swap, picked in `web/modules/ui_ai_model_pick.js` backed by pure `web/modules/ai_model_pick.js` / `tests/ai_model_pick.mjs`: **AMB's reusable general model-picker dialog module** for starter sheets, route builder, private LoRAs and future model-selection features; reuses `ui_grid.js` `modelCardFace`, `ui_model_types.js` type chips, `model_bases.js` fine-grained Base Model chips + favourites, `model_versions.js` `groupByPage` keeping all sibling versions expanded side by side, plus a top selected strip and incremental "Show more" paging) and `localStorage` key (choices sharing `.anomalous-ai-start-pills`/`.anomalous-ai-start-choices` in `web/styles/55-ai-starters.css` with `ui_ai_preset_sheet.js`: new text-to-image route via `GET /anomalous/ai_routes` & `POST /anomalous/ai_tasks/{id}/route`, open canvas checking `preset_runs.js` `openTabs` & active `LoadImage` nodes, saved workflow card marked in private mode, shown as a card whose press opens the reusable workflow picker window of `web/modules/ui_workflow_pick.js`, or AI picks) backed by `web/modules/ai_start_from.js` (`filterModels`, `modelFamilies`, selection, validation, and first-message rules; `tests/ai_start_from.mjs`). `ui_ai_preset_sheet.js` is the fields of "Run my preset": the reusable visual workflow card grid (`ui_workflow_pick.js`, in a wide `.is-preset-sheet` dialog) under a strip to the Saves page (`savesFromHome`; what is on the canvas runs in versions there), the presets as chips a press lines up to run, each so many times, and whether its tab
  closes after (`preset_run_list.js`: that list, what of it is kept in the browser for "the same again", what a canvas
  runs with; `tests/preset_run_list.mjs`). `preset_runs.js` runs the list with no AI: the saved
  workflow on a new tab, each preset put on as its Apply button does
  (`recipe_actions.js`) and queued one after another, the tab closed once the run has ended and nobody changed, saved
  or is looking at it. The private card hands its prompt to the AI marked to hide (`ai_hide_mark.js` marked). `ui_ai_tour.js` holds a newcomer's notes: the workbench's
  spotlight tour (new task, connecting, gates, the list, a task's ⋯, the timeline, the message box), by itself the
  first time a task shows and from the home section's "How it works", and `firstHint`, one line with Got it under a
  control that only shows up later (a run's verdict, the undo of the AI's canvas changes, a private task's Hide).
  The workbench rehearsal suppresses automatic tours and their saved receipts. `ui_ai_panel.js` clears
  rehearsal-only answer drafts on reset and exit.
  The AI pages' pictures (`web/assets/ai_*.webp`) were made with ChatGPT. `ai_task_view.js` holds
  its rules without DOM (folding reads and chains of the AI's work, tool words, counts, result addresses,
  including inline preview URLs for results outside the output folder);
  `ai_task_title.js` names a task on every page: its given title, else the one Anomalous took from the AI's
  first step that did something (`title_from` "auto") in the page's tool words, else Untitled;
  `ui_ai_chain.js` draws the folded rows: reads in a row, and a chain of reads, canvas changes and
  decisions as one row of chips with undo for its canvas changes, opening to its steps.
  `ask_user` (`api/mcp_task_tools.py`) is the AI's question in the workbench: a one-block panel
  (choices with an optional `recommended` option and an `other` line, or an input) whose answer
  it waits for in the same call; the server instructions and `begin_task` tell the AI to ask
  this way rather than in its own chat. An option may name a model (`model_id`) or a saved
  workflow (`workflow`) instead of words (`ai_panel_parts.card_option`; one kind per question, the
  block's `pick_kind`): the page shows its card (`web/modules/ui_ai_option_cards.js`: a model's cover,
  type and base, a workflow's Workflows-page face; small covers on the question bar's buttons) and
  "pick one yourself" opens the models' or workflows' picker window, whose pick is the answer
  (`picked`, `ai_panel_parts.picked_card`; the AI reads it with a note that none of its options was taken).
  Panels the AI draws (`show_panel`, `update_panel`): `api/ai_panels.py` checks every block
  against a fixed set (heading, text, images from the output folder, models by id with their
  covers, table, list, params, choices, input; plain strings of bounded
  length, nothing run or read as markup; the parts of a block: `api/ai_panel_parts.py`, also a
  slider's or picks' `zoom`, the part of every picture shown enlarged) and keeps the panel as a step. `update_panel` preserves
  the order already seen: new blocks append; omitted blocks remain; unchanged resubmitted
  blocks match without their ids. Every new block gets a stable id, returned by the tools;
  an explicit existing id edits that block in place without changing its type or position.
  A uniquely labelled progress block also updates in place for clients that omit ids.
  The cumulative limit is 30 blocks; overflow or invalid input rejects the entire update
  before changing the panel, title or answers. Legacy records are not reordered on load;
  blocks without ids receive handles when updated. New phases should use `show_panel`.
  The user's answers come
  in through `POST /anomalous/ai_tasks/{id}/answer` and wait there until the AI reads them
  (`get_answers`, which can wait up to 55 s for one; Anomalous cannot call the AI). The user
  can also write to the AI on a task (`POST /anomalous/ai_tasks/{id}/message`, a `user` step);
  `get_answers` brings those messages too, and with no panel named waits for one; unread answers and user messages are also piggybacked once onto the next successful MCP tool response (`ai_panels.attach_pending`) so AI apps that do not poll `get_answers` still receive them immediately.
  `web/modules/ui_ai_panel.js` draws a panel in the timeline (textContent only) and the toast
  when the AI shows one while the user is elsewhere; a question can be skipped (`{skip: true}`,
  the AI reads `skipped`). `web/modules/ui_ai_delivery.js` is the pill under each answer and
  each thing the user gave the AI: sent and waiting, or the AI has it at `delivered_at` (set
  when `ai_panels._collect` hands it over). The stage blocks are data the page lays
  out, never drawings of the AI's own (no SVG is taken): marks on pictures (circles or boxes at
  fractions of the picture, a label that zooms there), the slider (before and after over each
  other), picks (pictures with a reason, "Take this one", "Put on the canvas" through ComfyUI's
  own file loading, drag onto the canvas) and the diagram (boxes and arrows; a box naming a
  canvas node finds it). `ui_ai_stage.js` draws them, `ai_stage_layout.js` holds where they go
  without DOM (a diagram's layers by its longest chain of arrows, boxes, arrow ends, marks).
- `ui_ai_images.js` connects task outputs and panel pictures to the existing image inspector,
  keep menu and `ui_param_compare.js`: a press opens the gallery's image workbench with the pictures
  shown with it (`openPictures`: a step's, the task's in Outputs, a panel block's, the handed ones), the
  arrows going through them; tools over each output picture (shown on hover), and a
  tick; two ticked pictures, from any step or task, are compared from the bar at the foot of
  the AI page (a third tick replaces the oldest). Videos and temporary files get neither.
  Thumbnails load initially, metadata only after an explicit action. `ui_canvas_changes.js`
  renders the activity record's bounded before/after receipt for both the AI timeline and
  `ui_activity.js`, with a caller-owned locate action. Missing records show unavailable;
  receipts never reconstruct history from the current graph. Numbers show whole, with a word when
  a width or height grew to 1536 or more; an added node that is not an everyday one carries plain
  words from `node_guide.js` (its class type's `nodeGuide_*` key, or a note that AMB has none), and
  on the AI timeline a "Bypass to compare" toggle (ComfyUI's mode 4) when that node is on the canvas
  shown. These words are the page's only; no AI is handed them. The workbench retains only
  its selected task's activity entries and ignores superseded refresh/navigation responses.
- `api/backup.py` is Settings → Backup (`/anomalous/backup/*`): one .zip of the user's stores
  (recipes, combos, materials, parameters, saves, optionally ComfyUI's saved workflows), the plugin
  settings without the Civitai key, and each model's user layer and own cover; putting it
  back adds what is missing, replaces differing files only on request (Recycle Bin first)
  and finds models again by SHA-256, else by folder, path and size. Its model list (every
  model's folder, path, size, SHA-256, link) names the models a new computer lacks.
  `ui_backup.js` is its export and import dialogs; `ui_backup_downloads.js` downloads the
  lacking models again through Model Check's downloads, into the path they had.
- `api/lora_info.py` reads a LoRA's safetensors header to tell whether it trains the text
  encoder (`/anomalous/lora_info`), so inserting it wires the CLIP line only then.
- `api/model_download.py` downloads the models a workflow misses (Model Check's
  "Download", `/anomalous/download/*`): one at a time into `<file>.part`, continued after
  an interruption, checked against the SHA-256 before it gets its name, never over an
  existing file; also where downloads go by default (`download_settings.json`).
  `api/download_sources.py` finds the one exact file: Civitai by hash, a Civitai version
  link, or a Hugging Face / GitHub file link the workflow carries, else a file of the same
  name in ComfyUI-Manager's model list (`api/manager_catalog.py`), checked by the hash;
  `civitai_versions` lists a Civitai model page's versions with their files
  (`GET /anomalous/download/versions`, this computer only, asked from a model's details).
  `api/hf_card.py` gives a model downloaded from Hugging Face its model card's example image
  as cover and its trigger words and example prompts as notes (never over the user's).
- `api/model_import.py` puts model files the user drops on the models page into the right
  models folder (`/anomalous/import/*`): finds the dropped file in this computer's Downloads
  or Desktop and moves it (or uploads a copy), tells what it is, checks it against Civitai
  and the scanned models, never replaces a file (" (2)").
- `api/model_placement.py` is the models page's Tidy check (`/anomalous/placement/*`): models
  whose header names another type than their folder, identical files (by SHA-256), models
  lying right in a type folder whose base model is known (`loose`, Tidy step 3), and moving
  a model with its sidecars to where it belongs; `belongs()` checks one file for the AI, `look()`
  says what one file's header suggests even when unsure. `web/modules/ui_model_retype.js` is
  "Change type" for one model (its page's actions, the toast after an import): the types with
  their loaders, the header's guess marked, where it goes, moved as Tidy moves.
- `api/model_usage.py` is Tidy's "not used lately" (`GET /anomalous/usage/check`, this computer
  only, on a press): when each model and node pack was last used, from the run record, the
  PNG outputs' prompts (image_search's cached records, which keep the node types too), FLAC /
  Ogg sounds' prompts and the saved workflows, recipes, combos and parameter sets; nothing that
  came in the last 30 days is judged. Node packs come from ComfyUI's loaded packs, with whether
  they add to the page and which other packs take what only they make. Read with limits,
  deletes nothing. `POST /anomalous/usage/keep` (this computer only) keeps the packs the user
  says they still use, which no record can show, in `user/anomalous/usage_kept.json`.
- `api/usage_ledger.py` is the run record behind it: ComfyUI's on_prompt hook (registered in
  the plugin's `__init__.py`) notes each queued run's node types and model files with the time,
  and `POST /anomalous/usage/opened` (this computer only, capped lists) what an opened workflow
  holds, apart from the runs, in `user/anomalous/usage_ledger.json`, saved a few seconds later;
  it never stops a run.
- `api/workflow_schema.py`, `api/recipe_schema.py`, `api/recipe_images.py`, and
  `api/recipe_store.py` own recipe validation/shaping, images, CRUD, history, and
  integrity receipts; `api/recipes.py` is the HTTP facade. `api/recipe_constants.py`
  holds the size and count limits shared by recipes, parameters and materials.
- `api/recipe_packages.py` owns bounded inspect-stage-commit package handling.
- `api/workflow_import.py` reads the UI workflow out of a picture dropped on the Workflows page (a PNG's text, a WebP's
  EXIF; at most 64 MB; one keeping only the run's API prompt told apart) for `POST /anomalous/inspect_workflow_file`,
  this computer only; it keeps nothing, the page saves the recipe (`tests/test_workflow_import.py`).
- `api/parameters.py` owns Parameter Notebook persistence and lookup.
- `api/notebooks.py` owns combo (搭配, formerly Prompt Note) persistence and recoverable legacy copying, and
  gives Current node a combo's nodes of a type, read only.
- `api/material_schema.py`, `api/material_assets.py`, and `api/material_store.py`
  own curated material shaping, private assets, persistence/cache, search and
  lifecycle; `api/materials.py` owns HTTP mapping and compatibility entry points.
  `api/node_material.py` saves one canvas node's current values as a
  `node_parameter_selection` material (the current-node panel's "save").
- `api/local_guard.py` decides which requests only this computer may make (every change under
  `/anomalous/`; other devices may look), as one middleware, and lets other devices change
  things too when the server has an `allow_remote_changes` file (cloud servers); see backend.md.
- `api/sandbox.py` is the sandbox: entering copies AMB's own folders in the user folder and every
  store asks `sandbox.home()` for its folder, so it works on the copy; its middleware refuses changes
  that would reach outside the copy; leaving throws the copy away (backend.md "The sandbox").
  `web/modules/sandbox_mode.js` is its switch (Settings -> Help, ComfyUI's menu) and the mark round
  the window while it is on (styles `styles/67-sandbox.css`).
- `api/media_routes.py`, `api/gallery_routes.py`, `api/translation_routes.py`, and
  `api/folder_types.py` own the formerly mixed utility route families. `api/huge_picture.py`
  is run by `media_routes.shrunk_in_child` as a child process to shrink a picture past Pillow's
  pixel limit (a card image, or the viewers' 4096 px copy from `gallery_routes` output_preview).
- `model_policies.py` owns shared backend rename and protected-category policy.
- `model_sidecars.py` says where a model's side files are, shared with the scanner: beside it,
  or the plugin's own ones (`.info`, `.anomalous.json`, `.civitai_bak.*`) in the folder's hidden
  `.amb` (`SIDECAR_LAYOUT` in api/config.json); reading looks in both places. Covers stay beside
  the model. It also tells Civitai's cover from the user's (the SHA-256 a scan notes in the
  `.info`, or a copy kept aside, kept only while the user's own cover shows).
  `api/sidecar_layout.py` is Settings → Models → "Files that come with models"
  (`/anomalous/sidecars/plan|apply`, apply this computer only): saves the place, moves the files
  there and drops Civitai pictures kept twice to the Recycle Bin.
- `model_identity.py` owns file SHA-256 evidence (`lists_file`: whether a Civitai record
  lists the file) and the base model a safetensors header tells, shared with the standalone scanner (which runs as its own process, so the API
  never imports `scraper.py`). `known_hashes.py` hands the scanner the SHA-256 an import
  just read (`.known_hashes.json`, kept while the file's size and time are unchanged). `model_kind.py` reads a .safetensors / .gguf header (never
  formats that can carry code) and says which models folder the file belongs in and its base
  model (model patches such as Anima LLLite go to `model_patches`, not `controlnet`, though a
  node pack may read them there: `form`; an IP-Adapter carrying LoRA layers stays an
  IP-Adapter; a file two loaders read from different folders, such as SUPIR or a whole CLIP,
  is never `sure`); model import and the scanner's offline base model use it. Its rules are
  checked in `tests/test_model_import.py`, layouts once misread included. Like ComfyUI it tells
  Flux Schnell from Dev (no guidance input) and Z-Image from Lumina 2 (the caption embedder's
  width; a GGUF by its parameter count); the families its model detection tells by names of
  their own are told by those names (`NAMED_FAMILIES`, LoRAs included), Flux.2's variant by
  its width (in Flux's own names, a LoRA's too, by its layers' rows: `FLUX_ROWS`), Ming Image
  and Z-Image Pixel on Z-Image's layout as ComfyUI tells them; a GGUF by those tensors first,
  then by ComfyUI-GGUF's architecture name. `header_words.py` reads what a LoRA's header suggests
  for its prompt when Civitai gives no trigger words: the maker's `modelspec.trigger_phrase`,
  else the tags most training pictures share (kohya's `ss_tag_frequency`, generic ones left
  out); the scanner keeps them in the `.info` (`anomalous_header_words`), metadata gives them as
  `headerWords`, never inside `trainedWords` (`tests/test_header_words.py`).
- `recycle_bin.py` is the only way the plugin deletes the user's files (models, covers,
  outputs, recipes, materials, notes, audio): to the system Recycle Bin, together, or not
  at all (`TrashUnavailable` on drives without one). `api/trash.py` is the API's import of it
  plus the message shown when nothing was deleted. The plugin's own temporary files, caches
  and bounded recipe history are still removed directly.
- `api/audio_catalog.py` owns the generated-audio side: the output-audio history,
  temp Preview Audio results (listed, and copied into `output/audio/` on save),
  deletion, and streaming files from the output and temp folders. Characters and
  their reference clips belong to the Anomalous_TTS node and come from its routes.
- `api/audio_metadata.py` reads the ComfyUI `prompt` comment from FLAC and
  Ogg/Opus files (read-only) and extracts the TTS node's speech, sample and seed
  for the audio gallery.
- `api/image_search.py` powers the output gallery search (`gallery_images?q=`):
  it reads only the PNG text chunks before the pixel data (ComfyUI prompt and
  workflow, A1111 `parameters`), caches one record per image by mtime, and
  matches all query terms; hex terms of 8+ characters also match recorded model
  SHA256 values and, via `collect_model_hash_index` in `model_resolution.py`,
  local model files with that hash. Terms arrive as repeated `term` params, one
  phrase each. `ui_search_chips.js` is the reusable search-block input (Enter or a
  comma commits a block); `ui_gallery.js` places it above the gallery.
- `api/version_manager.py` owns the plugin's own version: the installed tag/branch
  (`/anomalous/version`, local only), published releases fetched only on request
  (GitHub releases API, falling back to `git ls-remote` tags; drafts skipped,
  pre-releases never counted as latest), switching to a published tag (detached
  checkout), returning to the default branch (fast-forward only), and undoing the
  last switch (recorded in the ignored `.anomalous_version.local.json`). Every
  switch refuses to run over modified tracked files. `ui_version_manager.js` is
  the version line (shown in the update guide opened by the header "!" button) and panel; nothing goes online until "check for updates"
  is clicked, and restarts go through ComfyUI Manager's reboot route when present.
  Every function takes an optional `Checkout` (another folder and its own state
  file): `api/tts_version.py` uses it for the companion node pack Anomalous_TTS,
  found among the custom_nodes folders by its node class and accepted only as a
  git clone whose `origin` is the official repository (`/anomalous/tts_version`,
  `/releases` local-only, `/update`, `/undo`; last switch in the ignored
  `.anomalous_tts_version.local.json`). `ui_tts_version.js` is its group in the
  GPT-SoVITS settings dialog: installed version, "Check for updates", update to
  the newest stable release or back, then the restart question.
- Generation presets (Anomalous_TTS interface 16): `tts_presets_api.js` holds the
  calls (`/anomalous_tts/presets`) and pure helpers (the language pairs the
  characters can meet, the presets file written back with only what differs from
  the built-in values plus the presets made here (`custom_<id>` with a label),
  where a preset is used and taking it out, a dialog row's numbers in effect
  next to the general ones, a character's `defaults` / `defaults.by_language` as
  rows and back, keeping every other field, where a mode sits between steady and
  lively, a line to listen with in each language). `ui_tts_preset_switch.js`
  draws the tones (the presets) as choices with the caller's listen row, and when
  asked for (Settings' Numbers switch, Voice-over's Numbers tab), the picked one
  against one fixed tone (the default one, or a character's usual): a sentence, a
  steady-to-lively scale and the four numbers as the Current node card's bars, each
  with its plain name and the node's own name (`top_k` …), editable in place. `ui_tts_mode_preview.js` makes
  and keeps the takes for listening (one line, one seed, only the mode changing,
  through Preview Audio). `ui_tts_presets.js` is the group in the GPT-SoVITS
  settings dialog (that switch with a character and a line to listen with, make
  default / reset / new / rename / delete; the rules per pair as a second part), saving each change at once; `ui_tts_tuning.js` is the
  per-character dialog behind the card's Own settings button, shown only
  with interface 16. `ui_tab_strip.js` is the row of tabs over one part at a time, shared by
  that dialog and Voice-over's side panel (the tab left open is remembered).

- `web/main.js` coordinates extension registration (with `?v=...` versioned module imports busting aggressive browser ES Module caching and unconditional legacy storage key purging). `browser.js` owns the shared
  browser class and extracted-method wiring; `browser_entry.js` owns the single
  browser instance plus floating/topbar/menu entry behavior (pointer-capture drag,
  pre-mount positioning to avoid a flash, `anomalous_trigger_pos_v3` persistence);
  the unsaved default position is defined in CSS; `entry_controls.js`
  owns entry mode, trigger size/style normalization, viewport clamping that keeps
  the button out of the sidebar dock, and saved-position storage
  (`isValidSavedTriggerPosition`); `api/__init__.py` sends `Cache-Control: no-cache`
  for this plugin's static files so a normal refresh revalidates them (modules are
  imported without `?v=` query strings, which would create second module
  instances); and `interface_settings.js` owns language and theme preferences (`comfy_palette.js`
  tells whether ComfyUI's palette is dark, by the older class or the newer color-scheme).
- `ui_domain_switcher.js` stores which side is active (image or audio: which list the
  list column shows, which guide "!" opens); the rail's pages switch it through
  `ui_shell_nav.js`. `browser.switchAudioTab` is the single entry for the audio panels
  (rail pages, the audio list's own entries) and `hideAllPanels` stops audio playback.
- `audio_engines.js` owns the audio page's one speech engine, GPT-SoVITS through
  the separate Anomalous_TTS node pack (docs/decisions AD-016), detected at runtime
  through `/object_info/<node class>`. Characters are normalised into one
  voice-group shape (`node_value` = what the node's `character` widget takes), so
  cards, sidebar and the Voice-over view share one implementation. While the pack is
  missing the studio shows install steps instead of cards; nothing else depends on it.
  Its data comes only from the node's HTTP contract, version 13
  (`/anomalous_tts/characters`, `/audio`, `/settings`, `/status`, the pretrained
  download and import routes; the node repo's `docs/INTERFACE.md`); Anomalous never
  reads or writes its model folders. No call names a path on the computer: the
  storage place, other folders and package sources are set only in the node's
  settings file (`status.settings_file`), and imported files are always uploaded. `loadGptSovitsStatus` caches the setup status
  with the engine data (null for a node without `/status`, which hides setup and import). The character list is a
  summary without file lists; `fetchGptSovitsCharacter` gets one character's files.
  Engine presence and loaded voice groups are cached (`MAX_AGE_MS`) so re-renders
  from sidebar clicks, domain switches and the studio + sidebar pair cost no
  requests; `invalidateEngineCache()` drops them after a save or an added voice,
  and `invalidateEngineCache({ rescan: true })` (Refresh button) also makes the node
  re-read its folders (`?refresh=1`).
  `ui_audio_tts_editor.js` is the reference audio editor (a character card's "Reference audio
  and emotions"): a large window with the voices on top (main voice, each emotion, new
  emotion) and every clip of the character below, one row each (listen, file and length, its
  line editable in place, where else it is used, Main / Aux for the voice picked), with filters,
  a search and the first 60 rows then more. It opens at once and loads the character's clips,
  their lines and lengths (`/anomalous_tts/reference_lines`) in the background (save waits for
  them), and keeps settings fields it does not know; 🗑 on a row moves that clip to the
  Recycle Bin through the node (`removeGptSovitsClips`, which also takes it out of the saved
  settings) and out of the window's voices. `tts_voice_refs.js` holds its rules without
  DOM: the voices read from the settings and the node's view (an emotion found from a file
  name is written only once changed), one main reference and any number of auxiliary ones per
  voice, the lines fixed here (`lines`; a voice's own `text` moves there), what keeps it from
  saving, the settings written back, and the order of the list. Auxiliary references and
  fixed lines need Anomalous_TTS interface 18 (auxiliary ones a v1 / v2 / v2Pro model).
  `tts_setup_api.js` holds the other calls (pretrained downloads, chunked
  upload, inspect, commit, discard) and the pure import-form rules (`importKind`,
  `pickWeights`, `nameConflict`, `textFromFile`, `buildImportBody`, `importProblem`,
  `rowState` / `sectionState` for the form's colours,
  `setupSummary`, `pretrainedReminder`, `missingForLanguage`, `formatSize`); no DOM.
  `ui_tts_setup.js` is the GPT-SoVITS settings dialog, opened from the sidebar
  footer (`setupAttention` gives that entry its dot). Missing pretrained files only get a dismissable dot
  when the studio's characters need them (dismissed ids in `localStorage`; a newly
  needed file brings it back); missing packages get a red one. Inside: a status chip
  by the title (ready, files to download, packages missing), then tabs: the tones, the
  tones for speaking another language, the base files (pretrained files and package
  sources, packages; a dot when they need the user, and the dialog opens there), where
  things are (the storage place and other places with characters, shown, not changed,
  and the settings file where folders are changed) and the version.
  It polls the status only while a download runs and it is open.
  `ui_tts_import.js` is the import window. It first asks
  what the user has (`mode`: `single` = one card led by its checklist, `batch` = a
  drop area then one card per draft, one unfolded at a time, `add` = files for an
  existing character, also opened straight from a card's "Add files"), and runs a
  spotlight tour once per screen ("?" replays it). It owns the drafts (characters being built; `target` = files added to an
  existing one), the unassigned tray, the characters waiting for the next batch
  (a large add opens one batch; the next opens on request or once the batch is
  imported), every file row (in exactly one draft's `rows`; a row keeps its own
  name in `original` and gets a clash-free `name` in a draft, sent to the node as
  the file's `name`), a debounced inspect per draft, and imports the ready drafts
  one after another (each commit on its own, without the rows `leftOut` names;
  closing discards uncommitted uploads). `draw()` rebuilds the cards on structural
  changes, `refresh()` only repaints status, so typing never loses focus.
  `ui_tts_import_uploads.js` sends browser files in chunks, three at a time, once
  they are in a draft (tray files wait); `ui_tts_import_player.js` plays one clip
  at a time for comparing (from memory).
  `tts_import_groups.js` holds the pure rules: which folders are never taken
  (`skipFolder` / `isPackage`: Python environments and base models anywhere, a
  package's program and training folders only inside a package, never the chosen
  folder), which draft a file goes to
  (`groupFiles`: a folder with one character's weights and clips is that character;
  other weights by stem; other files follow the character folder, the weights in
  their nearest folder, then folder names or file-name prefixes; unclaimed `.list`
  files go to every character), how an add splits into groups and batches
  (`planGroups`, `splitBatch`), new names for files that would clash inside a
  character (`clashFreeNames`), which files are left out (`leftOut`: clips outside
  3–10 s and their line files), where a draft stands, and its checklist (the next
  step first). `ui_tts_import_sources.js` brings files in: the browser's dialogs and
  drops, all uploaded; every source gives folders starting with the chosen one,
  says which folders were left out, and confirms a very large upload. `ui_tts_import_draft.js` draws a draft's card
  (name in the header, steps left, the checklist with the next step's button and
  the chosen weights, one line per clip with its owner picker, the first clips with
  "show all", left-out files folded, line files, language) and the unassigned card
  (one folded line per folder when large), and builds each row's elements once, so
  they survive redraws and moves; `ui_tts_import_screens.js` holds the fixed
  screens (the window's frame, the toolbar over the cards, the first question, the
  batch drop area, the "add more" menu) and the tour steps. `ui_tts_file_drop.js`
  reads OS drops (walking dropped folders, only files an import can use, up to 5000)
  for the studio, the sidebar and the workbench, and binds the import window's own drop.
- `audio_node_targets.js` is the single table of canvas nodes the audio studio
  writes into (the character widget and the script widget of
  `AnomalousTTS_CharacterSpeech`).
  `planVoiceDrop` decides every character drop and names the reason for each refusal;
  unlisted nodes are refused, never matched by widget name. Supporting a node
  means adding one entry plus a test.
- The rail's Voices entry has three views, switched by `ui_voice_tabs.js` at the top of
  each and sharing the list column: Characters (shell page `voices`), Voice-over (shell
  page `script`) and Audio (shell page `audio-gallery`, `ui_audio_gallery.js`).
  `ui_shell_nav.js` keeps the rail on Voices and reopens the view used last, from the
  rail and from the 9 key; the rail stays within the nine number keys.
  `ui_audio_studio.js` owns the Characters view: the character cards (laid out like a profile: cover, name big,
  version under it, one line of facts, plain buttons, voices as thin-line rows), preview playback,
  tag copying, dragging a card header onto a node through the shared `bindMaterialDrag`
  with `targetHint`/`rejectHint` telling the user what releasing does, each card's
  "Voice-over" button (`owner.openScript(group)`), and its Delete character button
  (node interface 19, local only): after a confirm, `removeGptSovitsCharacter` has the node
  move the character's folder to the Recycle Bin.
  `ui_script_page.js` owns the Voice-over view: it loads the characters and mounts the
  script director, or shows the install steps or the way to import one when there is
  nothing to voice yet. A character picked in the list speaks there; the audio
  gallery's "voice it again" opens a file's lines with its character
  (`owner.openScript(null, { speech, subfolder })`).
  `audio_script.js` holds the pure script rules: splitting, bundling
  (`buildScriptPackage`, with `[take:N]` for retakes), combo value
  matching, and `buildTtsPrompt` (a GPT-SoVITS script as a ComfyUI API prompt
  saving to `output/audio/<character>/`).
  `ui_script_director.js` owns the script director, the Voice-over view's body: the lines,
  each read by its character (the one picked in the list on the left at first; the node's
  own character is the first line's), and a bundle (`[name]` where the speaker changes, a
  line's own `[lang:…][speed:…][preset:…]`) that is generated in the view, or, under "Into your own workflow"
  (`ui_script_workflow.js`), pushed to the selected/only target node, dragged onto one
  (writing the character and script widgets together, one Ctrl+Z step) or copied. The page
  feeds it the voice groups after each fetch. `ui_script_cards.js` draws the line cards: a
  click picks (`ui_script_cast.js`: Ctrl / Shift, the characters' colours), a double-click or
  ✎ edits the text in place, the name opens a menu of characters, emotion chips per the
  line's character, a tag when the line is set for itself, buttons on hover.
  The left side only picks; the side panel follows it (`ui_script_tune.js`) in three
  layers for this script, under a path (Whole script › character › line): nothing picked,
  the whole script (and each character in it); a character clicked in the list
  (`castScriptCharacter`), that character in this script; picked lines, who reads them and
  how. Each layer has the same rows (speed, tone, language) with where each value comes
  from; lasting settings are links at the foot. `script_tune.js` holds the rules without
  DOM: the layers (line over character over whole script over the character's usual
  values), each holding only the fields set on it, and the tags Anomalous_TTS interface 17
  reads (only where a line differs from what the node gives by itself; the whole script's
  values go into the node's inputs). Every script is a draft in the drafts box
  (`ui_script_drafts.js`): one file in ComfyUI's user folder
  (`user/<user>/anomalous_model_browser/voice_over_drafts.json`, through ComfyUI's
  `/userdata` API), saved half a second after a change, read again and joined before each
  write so two tabs do not undo each other; a bar over the script names the open draft
  and leads to New, the box (cards: open, rename, copy, delete) and Close; deleted drafts
  stay in Recently deleted for 30 days. `script_drafts.js` holds its rules without DOM or
  storage (the shapes, the merge, titles, when a draft changed). A reload opens the draft
  that was open; the one draft the earlier version kept in `localStorage` moves in once.
  It puts the cards on one side and generating on the other: beside
  them once the page is wide, below them when it is narrow (docked browser); on a
  wide page `ui_split_bar.js` is the divider between them (dragged, remembered).
  A card is one row (number, text, buttons); "Into your own workflow" is folded.
  `ui_script_run.js` is the director's "Generate" section (the bar with the result and
  a way to the audio gallery; each character's values in this script, starting from its
  saved defaults and Auto, which it draws through `ui_script_tune.js`; the modes in the
  same switch measured against Auto (compact: scale and numbers folded) and heard on a
  line from the panel or the ▶ on its card (the takes heard stay on the side to compare),
  a preset's numbers changed there saved into the preset; links to the presets and to the
  character's generation settings; a node older than interface 17 reads the whole script
  as the first line's character reads, through its inputs): it runs
  the script without the canvas, plays the result, retakes the whole script
  (new seed) or one line (`[take:N]`, the node caches the rest), and saves a
  character's language and speed to its `defaults` (keeping the rest of them)
  (only values that differ from the node's own defaults, which it reads from
  `/object_info`; needs Anomalous_TTS interface 11).
  `ui_tts_pronunciation.js` edits a GPT-SoVITS character's pronunciation table
  (the node's `replace` setting) from its card; each row can be heard as it reads
  now and as replaced, through a Preview Audio run, and saving keeps every other
  settings field.
  `audio_tts_run.js` queues one API prompt with this page's client id and
  follows it (websocket status, `/history` result, cancel = queue delete or
  targeted `/interrupt`); it never touches the canvas.
- In the audio domain the header **!** opens `AUDIO_USAGE_GUIDE` (a how-to, see
  `docs/guides/audio-studio.md`) instead of the visual update guide.
- `ui_audio_sidebar.js` owns the audio navigation and the active audio filter
  (on Voice-over it is the cast: narrower, characters with their colours only, a click
  gives the picked lines to one and never leaves the page):
  characters grouped by language, groups folded
  in `localStorage`, a character unfolds into its clips (a click plays the clip
  through its studio row, switching the studio to that character when needed), a
  search box from six characters on, a red dot for characters that need a look,
  the GPT-SoVITS settings entry at the bottom and file drops on a character. Canvas drags go through `audio_voice_drag.js`, shared with the
  studio cards.
- `ui_audio_gallery.js` owns the generated-audio history (output folder): playback,
  seeking, search, paging, download and deletion, showing the speech/voice/seed
  recorded in each file, plus a section for unsaved temp previews that can be
  copied into `output/audio/`.
- `ui_sidebar.js` assembles the browser window (rail, list column, header, page panels;
  `remote_view.js` adds the header's "view only" chip when opened from another device;
  `headerTools` is a page's own slot in the header, shown on that page: the AI page's side switch)
  and puts the model folder column in the list column (`ui_folder_list.js`: the folders of the
  type the chips show, counts with subfolders, 📂 to open one in Explorer). `ui_shell_rail.js` owns the left icon rail: one
  entry per page, the tool slots and the settings slot; the current page, or the tool whose page is open,
  wears an accent pill. It also owns which entries show: `rail_pins.js` is that state without DOM (localStorage
  `anomalous_rail_pins`): Home, Models, Gallery, Workflows and Model Check always; the other pages and tools only
  when pinned, else listed under More (`ui_rail_more.js`, a menu beside the rail with a pin per row). A browser new
  to Anomalous starts with the core only; one that ran an earlier version (its localStorage keys, read before the
  window writes its own) keeps what it used, also from disk once (`api/rail_hints.py`, `GET /anomalous/rail_hints`:
  one file of each kind, read only, no folder created); Voices comes on when Anomalous_TTS is installed. Once the
  user pins or unpins, nothing decides for them again. The number keys and Home's voice card follow what shows;
  an open page under More lights More instead. `ui_shell_nav.js` owns page
  navigation (`goTo`): the domain each page needs, which pages have a list and whether
  it is open (remembered per page; closed and overlaying below 760 px), the header's
  page title, and the page reopened next time. `ui_home.js` owns the converged three-tier home page (four large cards for
  the rail's four working pages — models with "+ Import models", Model check, gallery, workflows with square art `home_recipes.webp` —,
  the "Let the AI do it" slot, an always-open "More tools" row of the small cards the rail does not show already (Run my preset always),
  and one quiet footer line: tour, help and feedback (the settings page's Help tab), star; model files dropped on Home are imported, bound once on its panel in `ui_sidebar.js`). `ui_shell_frame.js` owns dragging, resizing and keeping the
  floating window on screen, the docked window's width (dragged at its right edge; the limits are in the CSS), the full-window button (double-click on the header too) and the move between the three (`morphFrame`: laid out once, only the picture moves; the window and pages coming and going are `styles/51-shell-motion.css`); `ui_scan_watch.js` polls scan status for the rail's scan
  button, the progress panel and the model reload afterwards: one GET /anomalous/scan_status every 3 s (the folder at hand's
  scan with the whole-library one under "global"; without a folder, the whole-library scan alone), none while the
  browser is closed and no scan runs.
  The activity log (docs/decisions AD-018): `api/activity_log.py` keeps the entries
  (newest first, bounded, in the ComfyUI user folder), records this plugin's and
  Anomalous_TTS's successful write requests in a middleware, and serves
  `/anomalous/activity` (a handler may attach what it changed, `request[ACTIVITY_DETAIL]`;
  scans record themselves when they end); `activity_canvas.js` records canvas changes by comparing a
  snapshot taken when the user presses inside Anomalous with the canvas when they
  next press or type outside it (`activity_diff.js` holds the pure snapshot and
  difference); `activity_log.js` is the client and the words for each entry;
  `ui_activity.js` renders the activity page and the home page's recent list;
  `canvas_undo.js` keeps what each canvas entry did, in full, while the page stays open,
  and undoes an entry from the log while nothing has changed it since (entries that
  removed nodes or rewired existing ones are never offered).
- `canvas_menu.js` is AMB's part of the canvas's right-click menus (the extension's `getNodeMenuItems`
  and `getCanvasMenuItems`, browser_entry.js): for a node, Open in AMB (`showForNode`: the page
  opening with it selected shows; its saved values on Current node), change its model by picture
  (`_openGalleryReplacer`), insert a LoRA before / after, the model's pictures and details
  (`/anomalous/find_model`, `openModelDetail`), save its values or the picked nodes as a combo, each
  only where it applies; for the empty canvas, AMB's pages in one "Open AMB" submenu. `canvas_menu_settings.js`
  keeps which entries are on (only the everyday ones at first; a list the user saved stays as saved), their order
  and whether they sit in one "AMB" submenu or right in the menu (localStorage, no DOM; `enableAllMenuEntries`);
  `ui_canvas_menu_settings.js` is its card in Settings -> Look & Interaction (two placement cards drawing a small
  menu each, a preview line per list, Enable all and Reset).
  `ui_quick_search.js` is the canvas's quick search (Alt+B, the command
  `Anomalous.ModelBrowser.QuickSearch`, or the empty canvas's menu): a bar that finds combos,
  models and saved prompts as you type and puts the chosen one where the pointer was (a combo
  through `sendNotebookToCanvas`, a model through `applyModelToCanvas`, both following the
  pointer; a prompt as a new prompt node, `prompt_card_drag.js` `addPromptNode`); it takes every
  key while open. `quick_search_data.js` reads its lists (kept a minute) and matches without
  DOM; `MODEL_LOADERS` there is also the loader node `applyModelToCanvas` uses for each type.
  `ui_settings_hub.js` owns the display preferences (view mode, scale, atmosphere, window
  layout) and their application, the gear and language redraws; `ui_settings_page.js`
  is the settings page the gear opens (a tool page with Back), in four tabs: Look & Interaction (look and
  language, model cards and memory with the card image cache, the gallery's formats, opening mode and window, the
  right-click menus through `ui_canvas_menu_settings.js`), Models & Network (folders, the proxy and Civitai test,
  where downloads and imports go, where the side files go through `sidecar_layout.js`, the optional fast engine
  through `ui_settings_engine.js`: whether it is used and why not, Download and install only when pressed), Workflows & Tools
  (checks and fingerprints, translation through `ui_settings_translation.js`, the node packs not used lately
  through `ui_pack_usage.js`) and Backup & Help (`ui_backup.js`, help and feedback). `settings_tabs.js` is, without
  DOM, the four tabs and where a link to a tab of before 1.64.2 lands (`resolveSettingsTarget`: its tab now, scrolled
  to its card, `data-settings-section`; `tests/settings_tabs.mjs`); `ui_feedback_dialog.js` is the feedback window (Home and the
  settings page open it): one text box, then `feedback.js` opens a GitHub issue with it in
  the browser's language, the environment folded at the end when attached (versions and
  hardware only, never a path or ComfyUI's command line), or copies the environment, and
  `openRepoPage()` opens the project page for a Star (on a press only; nothing is fetched);
  `ui_rail_tools.js` owns the rail's tool buttons (doctor, then saves, current node and scan when pinned, then More; drawn again on each change of the rail);
  `ui_browser_navigation.js` owns shared panel hiding/cleanup and workspace return,
  including Esc on the workspace panel (`nbPanel`, below the header and right of the
  rail; the list column steps aside while it is open); `ui_key_guard.js` keeps Ctrl+Enter typed
  in our fields from ComfyUI's shortcuts and tells Esc when a ComfyUI dialog is open. Every
  layer of the plugin stays under ComfyUI's dialogs and toasts: `styles/56-layers.css` is the
  one z-index table (window, popup, top). `ui_tooltip.js` draws every `data-amb-tooltip` as one
  bubble on <body> (`styles/58-tooltips.css`), flipped and kept on screen, so no clipping box
  cuts it; `styles/57-long-lists.css` lets off-screen model and gallery cards skip layout.
  `ui_scan_page.js` is the scan page (a tool page like the doctor), quieter the further
  down: the scan card (a band of covers with an empty frame per model not scanned yet, what is left, the scan button with "pick
  models to scan" beside it, online or offline, what the scan will do in one sentence), the
  models' state as a bar and chips (the components on a chip of their own), what needs a look,
  the settings (`ui_scan_settings.js`: the scan options as tiles, the two that change files
  folded under "more"), the last scan in one line; icons from `scan_icons.js`. Each state chip,
  the components and the last scan open a
  list page from `ui_scan_lists.js` (not scanned, unmatched, other formats, the last scan's
  models) with Back, a button for the whole list (scan these / look them up again) and rows
  that open a model, whose Back returns to the list, or scan it;
  `scan_results.js` holds the words for scan results (a cover that did not come, with why:
  `coverMissed`), shared with the activity page;
  `net_failure.js` the words for why Civitai could not be reached (net_proxy.py's codes), for
  the scan results and Settings → Network's connection test.
  `ui_scan_picker.js` is the scan page's model picker: every model a scan reads, by folder,
  state (not scanned, not found, damaged, found, don't scan) and search, as a list or covers;
  the page keeps its picks as items (none: the button scans everything).
  `scan_runner.js` starts and follows scans (every folder, picked or listed models, or one
  model from its card), shows the result and refreshes node drop-downs, hashes and the
  grid afterwards; before an online scan `scan_connection.js` checks whether Civitai can be
  reached and, when not, asks: scan from the files, set a proxy, or not now;
  folder visibility/order lives in
  `ui_folder_manager.js`.
  `scan_progress.js` owns the scan progress panel
  (`updateScanProgress` / `finishScanProgress` / `failScanProgress`): inside the scan
  page while it is shown (`setScanProgressHost`), floating at the bottom right otherwise.
  `shortcut_controls.js` owns the open-browser and Prompt Studio keyboard
  shortcuts (the second keeps its old "materials" ids), their fallback when ComfyUI's keybinding does not fire, and the
  settings control that opens ComfyUI's keybinding editor.
- `ui_model_sources.js` renders the Models page's Sources view (the last type chip): where each model is downloaded, for the open workflow or every model, with each link editable and saved in place; `model_source_links.js` owns its data and actions (collecting the workflow's models, resolving them here, saving a link to the model's information and the workflow, the canvas note and the clipboard list).
- `ui_gallery_card.js` builds one output's gallery card (the picture opens the workbench; cover pick, drag, star, compare, delete; a video's card
  plays in the viewer and has no workbench, star or menu); `gallery_filter.js` holds what the gallery lists (All / Pictures /
  Videos and the formats hidden in Settings, per browser) and `ui_gallery_filter.js` draws both controls;
  `gallery_card_menu.js` is its right-click menu (insert as a Load Image node reading the output file, parameters),
  drawn by `action_menu.js` (a small menu at the pointer or under a button);
  `ui_param_compare.js` compares parameters: a card's ⇄ picks an image, a second image's ⇄ or
  the canvas completes the pair (the image workbench's ⇄ takes the canvas; the Gallery's and
  Activity's ⇄ Canvas vs. newest picture pair the newest output PNG with it), and its window says
  whether both are the same node structure and lists each value that differs (prompts by the tags
  only one side has, seeds apart), writing ticked image values onto the canvas as one Ctrl+Z
  step with Undo; `param_compare.js` reads and compares the two sides without DOM.
  `key_params.js` keeps the starred key parameters (node type + widget name, a hidden ComfyUI
  setting); the window shows them first. `ui_param_set_keys.js` puts presets in view: a
  recipe card's ▤ N chip (first in its specs line) (`GET /anomalous/parameters/signatures`; sets equal to the recipe not counted) opens its details,
  and `setDifferences` counts the values a preset sets unlike the recipe (its tab and head say so).
  `ui_keep_menu.js` is the star's keep menu (also the workbench's Keep): the whole workflow, the combo or the prompts,
  each saying where it goes, opening what was kept already or removing it (to the Recycle Bin through the recipe,
  notebook or material delete route); `image_keep.js` does the keeping (an image as a combo,
  named by `comboTitle` — first LoRA or main model · two telling tags — and renamed by `renameCombo`;
  its prompts as a saved prompt, reading what was kept) without DOM. A new combo's toast is
  `ui_kept_toast.js` (the image's thumbnail, the name in a box to rename it on the spot, Open).
  An image becomes a node-structure combo: `sampler_inputs.js` (no DOM) picks the nodes upstream
  of its samplers' model / positive / negative / conditioning inputs (not through images,
  latents or masks), and `image_keep_nodes.js` saves them with `captureStructure`, every value
  as the image had it, models renamed to where they are on this computer; a workflow with no
  sampler gives the older main model + LoRAs + prompt combo.
- `asset_card_foot.js`: the foot every saved-asset card shares (Workflows and Combos): one quiet canvas button,
  always in the same place, and ⋯ (hand to AI, edit, export, delete); neither lets its press open the details.
- `ui_combos.js` renders the Combos page's list (搭配: a main model, LoRAs and a prompt, formerly Prompt Notes): search,
  New (what a combo is, only while there are none), and a card per combo with its model's cover (one kept from an output image shows that image, the model's cover as a badge) and the shared foot (Put on canvas; ⋯ hand to AI, delete, asked once); a card opens the combo's editor, and dragged onto the
  canvas (`material_drag.js`) becomes a new group of nodes where it is dropped. Combos keep the notes' files.
  A combo can instead hold a node structure (`data.kind === 'nodes'`): `combo_structure.js`
  captures the canvas's picked nodes (subgraphs aside) with the links between them and puts
  them back (other boxes stored by name and restored untouched, slots = model drop-downs and
  text boxes, the folder a drop-down lists read from ComfyUI's own `/models` lists, inputs fed
  from unpicked nodes noted to wire);
  `combo_slots.js` holds its rules that need no canvas; `ui_combo_structure.js` is the save
  dialog, the slot editor, the slot model picker and "New"; `ui_translation_peek.js` is the
  read-only translation panel beside its prompts. `lora_nodes.js` knows the LoRA nodes a default
  combo puts its LoRAs in (ComfyUI's chain, rgthree's Power Lora Loader, Easy-Use's LoRA stack, the
  third-party ones only when installed) and a Power Lora Loader's rows (for structures, and as
  drop-down-like boxes for Model Check); `lora_insert.js` puts several LoRAs into a workflow at once
  as any of them, for the model picker's Insert LoRA; `ui_lora_node_choice.js` is the choice among
  them, in the default combo editor and the picker.
- `detached_graph.js` lays a workflow on a graph of its own, off the canvas, under an id of its own: ComfyUI keeps widget
  values by graph id, so a copy under the canvas's id would write its values onto the canvas.
- `recipe_save.js` saves Workflow Recipes for the canvas save and for an output image's workflow (the gallery's keep menu,
  moving whole workflows kept as materials), laying an image's workflow on a canvas of its own to summarise it.
- `ui_recipe_drop.js` keeps workflow files dropped on the Workflows page as recipes at once (a .json, a picture with its
  workflow, a recipe package's own window), never letting the drop reach the canvas; the recipe keeps the workflow as the
  file has it, the detached graph only gives its settings, so nodes of packs not installed lose nothing.
  `workflow_file_import.js` is, without DOM, what kind a file is, the workflow a .json holds (ComfyUI's, or a recipe
  AMB keeps), the recipe's name and the drop's toast (`tests/workflow_file_import.mjs`).
- `ui_apply_receipt.js` is the receipt of values written to a node from a panel (Current node's parameters) with its Undo. `node_material_actions.js` owns prompt envelope extraction (`extractMaterialPromptEnvelope`) and the node writes shared by those panels and prompt drops.
- `ui_update_guide.js` and `update_guide_data.js` own the non-intrusive update guide modal (accessible via header button `#anomalous-update-notice-btn`, the Help modal and Home's "What's new"; the current guide's ID and steps live in `update_guide_data.js`) with full bilingual localization. `ui_spotlight_tour.js` provides the interactive spotlight mask tour (`startSpotlightTour`), gliding smooth focal box highlights across the rail's pages and tools with directional tooltip cards and keyboard navigation; steps whose target is not on screen are skipped. The browser tour goes in the order the pages are used (rail, Gallery and what its ☆ keeps, Workflows, Combos, Prompts, then the tools), with its text in `locales.js`. Other views pass their own `steps` (text from locale keys) and an optional `onClose`; the GPT-SoVITS import window does.
- `tool_registry.js` holds the tool icons shared by the rail and Home.
- The rail's tool slots (`ui_rail_tools.js`) hold doctor, the pinned ones of saves, current node and scan, and More; settings sits at the rail's bottom. The rail's Prompts entry is Prompt Studio's page (`ui_prompt_composer.js`); its "Beside the canvas" moves the studio into a drawer by the canvas with the browser folded away, and "Back to the window" returns it. There is no toolbox: the other tools open from their pages (share and import on Workflows, Model Sources as a view of Models, opened from the doctor too, translation in Current node).
- `ui_share.js` is share and import (the Workflows page's ⇅): the canvas workflow as a share
  code in Chinese characters or letters, and one place to paste a code or workflow JSON or drop
  a workflow file, an image, a recipe package or a backup .zip. `ui_recipe_package.js` exports
  a recipe package from a card or the detail's More menu and takes one in as a new card. `share_code.js` is the AMB2 code (lean workflow
  checked by rebuilding it, else the whole workflow; AMB0/AMB1 still open); details in
  `docs/architecture/frontend.md`.
- `ui_model_types.js` owns the models page's type chips (one per models folder, with its count) and
  `owner.modelScope`, what the grid lists: a whole type, or one list folder shown as a crumb. The
  grid's cards set `currentType/PathIdx/Subfolder` to their own model's folder (`focusModel`),
  which the editor, the scanner and "add to canvas" read. Its Import chip and files dropped on
  the grid open `ui_model_import.js`, the import window (one card per file: type, base model,
  where it goes, warnings, progress); `model_import.js` reads each file's header and asks,
  moves or uploads it, then scans the new files. The page's tabs (All models, Tidy with how
  many things it found, Sources) head the grid; under All models the type chips and the base
  model chips (`owner.modelBase`; `model_bases.js` names each model's family from its scanned
  base model or its header's guess). The Tidy tab is `ui_model_tidy.js` (`owner.modelView ===
  'tidy'`): cards with covers in steps — models in a folder whose loader cannot read them
  (from → to, Move there), identical copies (pick the one to keep, recycle the rest), and,
  when the download folder names the base model, models lying right in a type folder with the
  base model folder it puts them in (`download_places.baseHome`; Move there or Move all; the
  tab's count leaves this step out); `model_placement.js` does its requests and keeps the
  tab's count. Under the steps
  `ui_model_usage.js` lists the models not used for 30 / 90 days or never (picked ones go to
  the Recycle Bin) and leads to Settings → Workflows & Tools, where `ui_pack_usage.js` lists the node
  packs: each opens ComfyUI Manager's node list searched for it (Manager 3; its name is copied
  for the rest); packs that also add to the page are set apart, those marked "I still use it"
  listed last. `usage_view.js` is what both share: the check, kept in `owner.modelUsage`, and
  each page's head (groups, what the run record vouches for). `usage_notes.js` posts what each workflow ComfyUI opens holds (its own
  `loadGraphData` wrapper, once per content and page load) and the open tabs just before a
  check, so opening a workflow or putting a node on the canvas counts as use. `ui_model_search.js` is the models
  search in the header (shown on the models page through the shell's `data-page`): the grid
  lists the models of its type matching every word (`owner.modelQuery`).
- `model_source.js` shows where a model's information came from: the card badge (marked only
  when inferred from the file, "推断", or not scanned yet), the details' source line with
  the fields the user set, its links (source link, Civitai) and, for a model Civitai
  does not know, the note on what was read from the file.
- `ui_grid.js` and model-detail modules own model presentation: `ui_grid.js` manages chunked card rendering,
  card placeholder ergonomics (eliminating misleading unclickable text in favor of pure centered icon and status),
  card action buttons (one-click canvas addition with plus icon, model metadata editor, direct precision scanner without wizard modal popups)
  with absolute positioning cascades immune to tooltip target conflicts, vibrant hover affordance,
  safe docked sidebar preservation upon node addition, and multi-type node dispatch; `ui_model_guide.js`
  (the details' trigger words, header words, author settings and needed files); `ui_detail.js`
  coordinates detail display (cover column, then the head from `model_detail_head.js`: back crumb, name, source line,
  Add node / Edit / Folder / Outputs; the foot with the path, Copy and Delete, and Show in folder, in
  `model_location.js`), `ui_model_editor.js` owns metadata editing (cover, name, source link, notes;
  styles `styles/31-model-info.css`), and
  `model_widget_path.js` puts a model path into a loader's widget. Versions of one model:
  `model_versions.js` (pure) groups the listed files by their Civitai model page (metadata
  `model_id`, never a file name), newest version first, so the grid folds a model into one card;
  `ui_model_versions.js` draws the card's tab that opens the versions side by side, the pins and
  "Open all versions" (the shown version and the open models are kept in this browser), animates
  the cards moving, and draws the details' row of the versions here;
  `ui_civitai_versions.js` lists the page's versions on Civitai when asked, each opened or
  downloaded beside this one (`tests/model_versions.mjs`, styles `styles/49-model-versions.css`). `ui_gallery.js` (cards in
  `ui_gallery_card.js`, filters in `gallery_filter.js` / `ui_gallery_filter.js`, the large view in `ui_gallery_viewer.js`) and `ui_gallery_detail.js` own generated-output browsing and workbench lifecycle,
  with stage interaction in `ui_image_stage.js` and metadata tabs in
  `ui_image_inspector.js`.
- `ui_recipes.js` / `ui_recipe_detail.js` and `ui_notebooks.js`
  own their respective workspace surfaces and persistence flows. `ui_recipes.js` hands the
  Workflows page (its catalog) the recipe services (save, edit, fetch) and opens a recipe by name. `ui_notebooks.js` owns the Combos workspace (filling the page; its list or one combo's editor,
  under the bar a workflow's details have: Back to the list, Put on canvas and ⋯ with hand to AI and delete, asked once) and combo persistence; `ui_combo_hero.js` is the head of a combo's editor (its picture: the image it was kept from with See the picture, else its model's cover; the name, renamed in place; chips of what it holds; no Save, every change saves itself), also over node-structure combos; `ui_combo_models.js` is the editor's models (the base model, the chosen main model and LoRAs as rows, Change / Add opening a grid of compatible models read only then); `ui_notebook_editor.js` puts them together with the prompt and owns unfolded card editing (modularized into single-responsibility
  sub-functions adhering to the 50-line rule,
  unfolded companion models card with unconstrained multi-column tile flow eliminating nested gallery scrollbars,
  prompt composer with dynamic field-sizing and compact inline find & replace toolbar, and unified dark slim scrollbar ergonomics with complete bilingual dictionary coverage in `locales.js`), and
  `notebook_canvas.js` puts a combo on the canvas as a new wired group of nodes (following the pointer, or at a dropped
  card's position; Esc takes a following group off again); it never changes nodes already there. Combos are a rail page. `ui_recipe_detail.js`
  is a workflow's details, built around its values (styles `styles/29-workflow-detail.css`): a bar
  (Back, the name, the models' state, Open, ⋯ edit and export), then one column: the flow, the row
  of tabs under it (`ui_recipe_sets.js`: the workflow's own values, each preset unlike them with how
  many values it changes, + to save the canvas or copy the one shown; all pictures and versions at
  the end; the row stays in view while the rest scrolls) and the tab chosen in a panel joined to it.
  `ui_recipe_flow.js` draws the flow small, only its structure, for the values shown: the stages in
  the order they run (base, goes on, enlarge and redraw; one these values do not run dashed, "not
  run"), the picture nodes after the samplers (a colour match) and the saves; over the stages one
  lane each for the model files, the LoRAs and the control models, each a bar over the stages it
  feeds (`flowLanes`); a box's values (steps, split, strength) are its tooltip; what the preset
  changes from the workflow's own orange, what it leaves unused dashed. Every box opens its
  node's values under it (`ui_recipe_flow_inspect.js`: changed values against the workflow's own,
  the presets that use an unused box). All of it is read from the saved graph alone by
  `recipe_flow.js` (`readFlow`, `changedNodes`, `touched`; `tests/recipe_flow.mjs`).
  `ui_recipe_set_view.js` is one set: Apply to canvas, ✦ hand it to the AI (`workflow / preset`),
  ⇄ (with the workflow's own or the canvas),
  ⋯ (copy as a new set, rename, delete); the cover, notes and tags for the workflow's own
  (`ui_recipe_info.js`, which also holds the name and the models' state); the workflow's focus
  values (重点参数: `recipe_focus.js` keeps them in the recipe's params and tells comparisons which
  values they are, `ui_recipe_focus.js` draws them with their notes and the ☆ on each node
  value); the main values; the
  prompts; the pictures made with these values; the models (the fold says whether all are here)
  and every node's values, folded, each opening as the viewer last left it (this browser's
  storage); a tip while the workflow has no set, and one pointing at ⇄ on a set until it is used.
  Narrow (docked) details keep the tabs at a readable width and scroll them sideways, as the flow
  (a container query). A new
  set is named after the workflow with the next number (`nextSetName`). `ui_recipe_parameters.js`
  holds what the views share: prompt roles (automatic or set by hand) and their boxes, every node's
  values (unnamed ones labelled by their node type's widgets, `comfyWidgetLabels`), the new set's editor.
  `prompt_boxes.js` is the one place that finds prompt boxes on the live canvas: a
  multiline STRING input by the node's ComfyUI definition, whatever it is called; its
  role is the box's own name (positive / negative) or else the wiring (outputs followed
  to an input named positive / negative). It also plans which box takes which text and
  finds a box's opposite-role partner on the same sampler. `prompt_drop.js` is the
  prompt drag on the canvas: boxes outlined by role, the box under the pointer as the
  target, the text a release writes previewed over it (and its partner), and a hint
  saying what release writes where. `node_material_actions.js`
  extracts prompt envelopes without model file paths and writes them (`fillPrompt`);
  text never crosses roles unless the user picked the box; writes are one undo step.
  Within recipe detail, `ui_recipe_versions.js` owns history comparison/restore,
  `ui_recipe_gallery.js` owns the picture grid (a thumbnail opens the workbench, ⇄ to compare) and the all-pictures view,
  `ui_recipe_models.js` owns the overview's model list (preview, presence under the saved name,
  note, download page; finding missing models is Model Check's) and the recipe cover,
  `ui_recipe_metadata.js` owns inline persistence, and `ui_recipe_detail_dom.js` owns
  the DOM/copy helpers shared by detail subviews. `recipe_identity.js` derives model
  references from native loaders plus a table of verified all-in-one loader layouts
  (`ALL_IN_ONE_LOADER_SPECS`) and two stack nodes by their rows (rgthree's Power Lora Loader,
  Easy-Use's LoRA stack; `nodeModelValues`), all mirrored in `api/recipe_schema.py`; other
  third-party widgets stay parameters. References are keyed by
  `(node_id, widget_index, category, saved_value)`. `recipe_parser.js` summarizes
  models, LoRAs, samplers and prompts (linked prompt nodes before embedded loader
  prompts) and keeps the summary in step with widget edits using the same node rules; which
  LoRAs a node loads is `recipe_loras.js`, and reading a node's boxes `recipe_widgets.js`.
  `api/example_workflows.py` serves the examples Anomalous ships (`api/examples/*.json`: plans, a version per
  model family, no model or picture named: filled in from what is here, a version with a Tile on a model the
  Tile fits, what is missing said; what holds for a whole family is written once, in `model_profiles.json` for
  an AI and in the page's words for the user);
  `ui_recipe_examples.js` is their one card and window on the Workflows page ("Examples & templates", two tabs:
  AMB picks and ComfyUI templates, the last tab used kept in localStorage), and list_workflows gives those
  that can run here to an AI when no saved workflow fits, and names them when one does.
  `official_templates.js` reads ComfyUI's own templates (`GET /anomalous/official_templates`, `/detail`), maps a
  template's `missing_models` onto Model Check's `POST /anomalous/download/lookup` for `ui_model_download.js`'s
  download dialog (files go where the template names them) and opens one in a tab of its own (`app.loadGraphData`).
  `ui_official_templates.js` is the templates tab: search 250 ms after the last key, the category pills the list
  sends, "Only ready to run" and "Hide paid API templates", 30 cards at a time with a status badge, a newer request
  aborting the older (`AbortSignal.any` with the window's scope); `ui_official_template_detail.js` is one template's
  details in place of the list: missing nodes each into ComfyUI-Manager (`findManager` first: without it the window stays and says so, then `openManager`), missing models into the
  download dialog, Open on canvas (Open anyway when something is missing), Check again, and a fresh read when a
  download of one of its models finishes (`watchDownloads`). Styles `styles/69-poses-templates.css`.
  The pose picker: `pose_library.js` holds the pose requests (`/anomalous/poses…`, ComfyUI's own `/upload/image`
  for an imported skeleton PNG), reads the canvas's one sampler (its model loader value and the empty latent's size)
  and places the checked block from `POST /anomalous/poses/block` through `mcp_canvas_edit.js`'s add_nodes with a
  plain `recorded` (one Ctrl+Z step, the user's own change, not logged as the AI's). `ui_pose_picker.js` is the
  window (pose-model status per base family, a missing one opening `ui_ai_blocks.js`'s `recommendedModels` for it;
  category pills; skeleton cards; custom ones deletable), opened from the Follow a skeleton way (`ui_ai_blocks.js`
  "Browse poses") and Home's More tools (`ui_home.js`). `ui_pose_adjust.js` is its side panel: the preview in the
  picture's own shape (size and up/down as a CSS transform matching `pose_render.frame`, mirror and size asked
  anew), Apply to canvas, Render to input, Save as my pose; `ui_pose_save.js` the one-field form that saves a
  skeleton picture as a custom pose (safe file name made on the page, `POST /anomalous/poses/save`). A long list goes without
  settings: an AI app files an answer over about 4,000 characters away, and it may not read it.
  `ui_recipe_catalog.js` is the Workflows page: one bar (search, the filter menu with kind and tag,
  the count, grid or list, share and import, save the canvas), the list, the empty page's three-step
  guide (`renderRecipeEmptyGuide`) and the catalog-wide model readiness check
  (`resolveCatalogRecipeReadiness`). `ui_recipe_cards.js` exports `createRecipeCardFace` (the reusable cover with readiness state (`getRecipeReadiness`: a dot, or words when some are missing), 功能模块 for partial workflows, name, steps/sampler/LoRAs/size meta line, and model row; also reused by `web/modules/ui_workflow_pick.js`'s visual workflow card selector in AI starter/preset flows) and `createRecipeCard` adding the shared foot (`asset_card_foot.js`: Open in new canvas, or Append for a partial
  one; ⋯ hand to AI, edit, export, delete); a press anywhere else or Enter opens the details, a drag opens it on
  the canvas. Opening a workflow on the canvas hides the browser and leaves the Workflows list in place. Its styles are
  `styles/28-workflows.css`. `ui_popup_menu.js` is the small menu under a button they share,
  `ui_recipe_save_dialog.js` is saving the canvas as a workflow (the cover chosen on the left from the canvas,
  the current cover or recent pictures as thumbnails; name, tags, notes and the fingerprint choice on the right;
  the name defaults to the canvas's saved workflow name), `ui_recipe_dialogs.js` the edit dialog, and `ui_recipe_media.js` owns shared cover helpers. Detail sessions synchronize detected model availability back to `owner.recipeRecords` via `syncRecipeReferencesToCatalog`.
- `ui_prompt_composer.js` owns the standalone Prompt Studio drawer (dock side, width, Esc);
  `ui_prompt_workbench.js` fills it: the top bar (tags or text view, the meanings' language) and saving a box
  as a card, and hands the boxes' column its foot, the translation source pill. `ui_translation_source.js` is that
  pill: which provider translates
  prompts in plain words (in Auto the one that did, a fall back or a failure marked with why) and its menu to
  choose Auto, DeepL, Google Translate (free) or MyMemory (free), with the way to the DeepL key in Settings;
  `translation_provider.js` remembers the choice in this browser and what the last answer said, and
  `translation_service.js` sends it with every translation (`tests/translation_source.mjs`). `ui_prompt_target.js` decides what is edited, the prompt boxes of
  the prompt node last selected on the canvas, a job sheet frame linked to it (`job_sheet_link.js`: a tab for each
  of its boxes, the draft never shown while the sheet is open, the way back pinned when turned away to a node) or a
  positive / negative draft, follows the selection and the boxes' text, and owns the studio's Undo; `ui_prompt_box_editor.js` is one
  box as tags (select, weight, edit, remove, reorder, drop, type, translate to English) or text.
  `prompt_tags.js` splits and joins a prompt's tags keeping their separators, and
  `prompt_gloss.js` looks up and keeps the tags' meanings in the picked language. `ui_prompt_source_deck.js`
  owns the card list (three built-in cards and the saved prompts, drawn as notebook pages: the role
  on the spine, the first tags, a ribbon on the one open as the reference), search, new-card form,
  library sync and renaming / deleting a saved prompt, saved prompts with a group (their first tag: a job sheet
  frame's, its workflow's name) together under a folding line; `prompt_material_source.js` reads
  saved prompts as cards and saves one, or a job sheet frame's boxes under its workflow's name
  (`tests/prompt_frame_keep.mjs`); `ui_prompt_reference.js` is the reference column a
  clicked card opens in, between the cards and the boxes (its tags taken one by one or all, ticks
  on those the box has; it widens the drawer while open, and takes the cards' place where three columns do not fit); `ui_prompt_card_popover.js` owns the card preview (hover
  corridor, pin, Copy / Add / Rename / Delete); `prompt_card_drag.js` lets a card or a box be
  dragged out of the drawer onto a canvas prompt box or empty canvas (through `material_drag.js`
  and `prompt_drop.js`), passing through inside the drawer so the boxes still take it.
  `prompt_composition.js` holds the starter cards, composes a saved plan's text and names and sorts prompts.
- `ui_node_prompts.js` is the current-node panel's prompt boxes: role and text, with
  Edit in Prompt Studio. The studio uses `ui_lifecycle.js` for global listeners, request
  cancellation and resize cleanup. Translation requests go through `translation_service.js`.
- The Combos grid requests `notebooks?summary=1`. Editing and placement read the selected filename before using any saved values.
- `ui_dialog.js` owns the plugin's own alert / confirm / prompt dialogs
  (`anomalousAlert`, `anomalousConfirm`, `anomalousPrompt`), used instead of the
  browser's native ones; an alert can carry a line to copy (`copy`), and `copyText`
  also works on a page served over plain http. `ui_prompt_toast.js` is the short toast (optionally with an
  action, such as Undo after a drop) shared across the plugin.
- `canvas_history.js` asks ComfyUI's Ctrl+Z history for a step after each canvas write
  Anomalous makes (applied values, drops, created or inserted nodes, recipes): ComfyUI
  takes steps on mouse-up and key-up, and a drag-and-drop ends in neither.
- `model_policies.js` mirrors `model_policies.py` for the frontend: which folder
  types a loader widget holds, which are never physically renamed, and which
  need a workflow-carried hash before Model Check recovers them.
- `ui_dom.js` provides small DOM/JSON helpers; `material_inspector.js` owns the image
  workbench's metadata and node-parameter rendering; `png_metadata.js` reads the workflow a
  PNG's text chunks carry, in the browser (the gallery detail's fallback).
- `ui_first_run.js` is the first-run welcome card & scan dock: while nothing is scanned yet, it opens a centered
  welcome overlay inside `#anomalous-container` ("Scan my models", optional collapsible inline Civitai API Key
  input, and an offline / retry / proxy strip only when `api/network_check.py` says Civitai does not answer), and
  docks to a compact bottom-right progress pill once scanning starts; when an online scan without a key misses
  covers or leaves models inferred, the done dock offers "Add key & rescan". Never blocks outside clicks or Esc
  (`ui_browser_navigation.js` leaves closing it cleanly), hidden per browser; the review console previews all
  four states in memory only. `first_run_state.js` is, without DOM, what the dialog and dock show in each phase
  (`describeFirstRun`; `tests/first_run_state.mjs`).
- `ui_page_tip.js` renders the dismissible first-visit tip strips on Models (`ui_grid.js`) and Gallery
  (`ui_sidebar.js`) and exposes `previewPageTip` / `clearPageTipPreview` for the review console;
  `page_tips_state.js` holds the DOM-free visibility and per-browser persistence rules (suppressed on
  upgraded browsers and after dismissal, bypassed by memory-only preview; `tests/page_tips_state.mjs`).
- `model_check.js` checks the open workflow's models (drop-downs naming model files, and
  switched-on Power Lora Loader rows through `lora_nodes.js`) against this computer (Model
  Check's verdicts, no DOM; the feature was called Model Doctor, and code and CSS still
  say "doctor") and puts a found file into its node; `ui_doctor.js` is the
  Check page (`19-model-doctor.css` adapts via `@container scanpanel` / `.anomalous-doctor-body` and clears `#anomalous-container.anomalous-docked`) and `ui_doctor_banner.js` the bar over the canvas when an opened workflow
  misses models (refreshing when the language switches; it also owns the check-on-open preference that Settings → Workflows and the
  bar's "Don't show again" set). `model_download.js` finds a missing model's source,
  decides where its file goes (the download settings, `{base}` = its base model's folder),
  follows the downloads and puts each finished file into its nodes (the placement rules
  are `download_places.js`, without imports so they are tested alone); `ui_model_download.js`
  is the page's Download buttons, progress and the dialog that shows and changes where
  each file goes. `file_size.js` says a file's size in KB/MB/GB, without imports: a module low
  in the import graph (the gallery's viewer) takes it from there, not from a page module. `ui_node_assistant.js` owns the current-node panel (model actions, LoRA
  insertion, model cards and history), `ui_node_model_picker.js` owns native combo
  replacement (its cards are the models page's card face, `ui_grid.js` `modelCardFace`), `ui_node_parameters.js` renders the panel's parameters section (each saved
  set as a card with the picture made with it and where it came from, values as bars or
  old → new, or all sets side by side), and
  `node_parameter_sets.js` merges the node type's saved values (material files and recipe
  parameter sets, each source with its origin) and works out what each would change on the node, keeping seeds,
  model files and missing choices, and asks `/anomalous/parameter_pictures` for the recent pictures made with
  the sets' values; saved values (not a recipe's) are deleted there. It also keeps, in this
  browser's storage (`anomalous_applied_sets`, the newest 100 by workflow and node), which set
  was last put into a node, for the panel's line on where the values came from. `model_picker.js`, `node_material_actions.js`, and `graph_splice.js`
  own the remaining explicit graph changes.
- A model's download link lives in its user layer (`source_url` in `<model>.anomalous.json`, via
  `/anomalous/update_metadata`), the same field the model editor edits; for the open workflow's
  models it is also kept in `workflow.extra.anomalous_model_sources`, so shared workflows carry it.
  Workflow models are located here through `/anomalous/resolve_paths_to_previews`.
- `locales.js` is the shared runtime string catalog. Existing inline bilingual
  UI strings remain migration debt; new strings belong in the catalog.
- `styles.css` is the ordered import manifest for `web/styles/*.css`, which own
  presentation and theme overrides. Color values, dimensions
  and visual design descriptions are not duplicated as architectural contracts.

## Cross-system invariants

These rules are intentionally summarized here and specified in the linked topic
documents.

1. **Identity is provenance, not naming.** Model Check may use a cryptographic
   hash, exact byte size under the allowed category policy, and target category.
   Paths, filenames, display names, previews, and fuzzy similarity are never
   identity evidence.
2. **Filesystem input is untrusted.** Backend request paths must pass the shared
   containment and filename helpers. Checking only for `..` is insufficient on
   Windows and in the presence of alternate separators, UNC paths, or symlinks.
3. **User files are changed transactionally and conservatively.** Recipe writes,
   imports, graph mutations, and sidecar operations validate before mutation and
   either complete coherently or restore the prior state.
4. **The event loop stays responsive.** Recursive walks, hashing, metadata
   parsing, and other potentially large disk operations run off the aiohttp
   event loop. UI rendering and media loading are bounded and cancellable.
5. **Host state is preserved.** Browser panels are mutually exclusive,
   Workspace/model-detail transitions are recoverable, and graph edits use
   ComfyUI's change/callback contracts.
6. **Runtime strings are localized safely.** User-visible copy comes from
   `locales.js`; dynamic values stay outside dictionaries and enter the DOM as
   text. Only allowlisted rich content goes through `safe_dom.js`.
7. **Optional integrations fail locally.** Missing graph APIs, metadata, network
   availability, or an optional resolver may disable that capability but must
   not make the main extension disappear.
8. **Presentation data is not authority.** Covers, thumbnails, summaries,
   cached names, and workflow fingerprints never replace the authoritative
   serialized workflow or model provenance record.

## Data and compatibility boundaries

- Runtime settings and newly saved API keys live in `api/config.json`.
  `scraper.py` may read the legacy root `config.json` only as a compatibility
  fallback. API keys are not stored in browser `localStorage`.
- Recipes, Parameter Notebooks, and Material Library records/assets are user data outside the extension directory.
  They are never bundled with or silently migrated into the plugin source.
- The extension may integrate with Civitai and optional translation services
  only through explicit product behavior. External content and dependencies keep
  their own terms.
- Project code and documentation use the MIT license. `TRADEMARKS.md` separately
  defines the project-name and official-branding boundary.
- Internal property names and established routes may remain stable when a
  user-facing surface is renamed. Do not churn compatibility contracts merely
  to match presentation wording.

## Change and snapshot protocol

The per-commit requirements (which document to update, the structure check,
verification, snapshots and pushing) live in section 0 of [AGENTS.md](AGENTS.md)
and are not repeated here. Update this entry point only when the system map,
cross-system invariants, or reading map change; everything else goes in the
narrowest topic document.

Decision records explain enduring choices; they are not a chronological diary.
Git history is the authoritative record of implementation changes. Planning-only
documents must be clearly labeled as proposals and must not describe unshipped
behavior as current architecture.
