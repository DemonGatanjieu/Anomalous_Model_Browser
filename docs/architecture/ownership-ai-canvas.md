# AI runs, canvas and saves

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

- `api/config.py` reads and saves the settings file (api/config.json); `change_settings` is the one way to
  write it. `settings_save.js` is the page's side: `saveSettings(changes)`, and the word when a damaged file was kept.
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
  also for import, Model Check and the network test), attaches `CIVITAI_API_KEY` only as an
  unredirected header on API requests, and never sends `Authorization` to media CDN hosts
  (Backblaze B2 behind `image.civitai.com/.../original=true/...` rejects it with HTTP 401).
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
  keeps names and the details come when needed: the handbook's parts (`docs/guides/handbook*.md`) between `<!-- guide:name -->`
  marks (both languages carry the same names; keep them when editing it), Model Check's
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
  `web/modules/pose_wiring.js` accepts the standard text-to-image paths only. It checks every planned
  wire independently and audits the finished connections inside the rollback boundary. Both the picker
  and MCP use one-use canvas tickets and `api/pose_wiring.py` for loader-specific header checks and
  allowlisted control file fingerprints. The block check can run without rendering.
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
  `scene` takes a second picture the same way (`add_nodes(scene=…)`, `$scene`); a way or node known to go wrong on the
  canvas's model (FaceDetailer on Anima) brings a `heads_up` with what to take instead (`api/fit_tips.py`, backend.md)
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
  `add_nodes(route=…)` builds one from the ways on a new tab (a two-step chain); `get_toolbox` lists each picked model's cards as its examples. It also serves the start forms' `Start from` cards (`main_models`: those use picture draws with, favourites first, with `cover`, `type`, `file`, `folder`, `base` and `metadata`; `ways_for` without `card`; `apply` sets `[first, second?]` via `ai_toolbox.pick` keeping non-LoRA picks without LoRAs, marks the task's canvas in a context of its own (`ai_task_canvas.begin_call`), builds on the task's tab, and adds a `user_route` step with `routes: true`). `begin_task` and `get_toolbox` tell the AI to ask for a route only while the task's picks still wait for one (`mcp_task_tools._routes_note`, `mcp_routes.waiting`), so a route chosen in the sheet is not asked for again.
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
  (one line at the foot for the whole sheet's settings, opened over it: runs, rest, seeds, the boxes every frame
  changes among the canvas's prompt boxes);
  `web/modules/ui_job_sheet_frame_list.js` its frames, a line each saying what the frame changes
  (`web/modules/job_sheet_changes.js`: the first against the canvas, the others against the first; pure,
  `tests/job_sheet_changes.mjs`), the frame worked on open under its line with its own words marked box by box,
  pressed to edit them in Prompt Studio (typed in place only with no room for the studio), a menu to move it, give it
  runs of its own or remove it, + copies the last frame, or many pasted at once; `web/modules/job_sheet_draft.js` keeps the draft on its canvas
  (the root graph's `extra.anomalous_job_sheet`, written into the workflow history without a change; a canvas
  without one starts from its own words; dropped when not wanted; the sheet's run copies go without it;
  `tests/job_sheet_draft.mjs`); `web/modules/job_sheet_link.js` the one frame Prompt Studio edits while the editor
  shows, and which of its boxes (pressed in the sheet, a tab in the studio, its node picked on the canvas), and
  whether the studio turned away to a canvas node outside the sheet (`ui_prompt_target.js` shows and writes it,
  `tests/job_sheet_link.mjs`);
  `web/modules/job_sheet_frames.js` turns frames into rows, each frame's words for each box the sheet changes whole
  into that box (pure, `tests/job_sheet_frames.mjs`) and
  `web/modules/job_sheet_targets.js` lists the canvas's prompt boxes; `web/modules/ui_job_sheet_results.js` shows what it
  made by frame, picked only or (Wide view) all, a star picking a frame's picture (its prompts kept as a saved prompt through
  `ui_keep_menu.js` keepPictureAs), a press opening the gallery's image workbench, each frame called by
  `web/modules/job_sheet_names.js` what it has unlike the others, words or settings (`tests/job_sheet_names.mjs`); an
  ended sheet stays readable from the editor (Last results) until the next one starts; the whole way beside the
  Prompts page is walked by `tests/ui_smoke/job_sheet.mjs`;
  `web/modules/job_sheet_run.js` runs it on the page as saves run, from detached copies of the workflow kept at the start
  (the canvas stays as it is), the row filled in by `mcp_fill.js` fillPlan; with a rest the next run goes in once the one
  before has left ComfyUI's queue, with none one waits behind the one going. `web/modules/job_sheet_plan.js` holds the
  rules (`tests/job_sheet_plan.mjs`). `api/job_sheets.py` keeps the one sheet and where it stands, hears the page's
  reports, passes pause / stop / go on to it (from any page, the workbench's stop or the AI's stop_run; with its page
  gone another page takes it over) and writes a sheet the AI gave with `run_workflow(sheet=…)` on that call's run step,
  so run_status and the workbench follow it like a run (`tests/test_job_sheets.py`). Replacing a stale
  sheet stops its registered pending runs; a stop wins over a late pause report, and a queued run reported after
  stopping is cancelled. Attaching the AI step carries over the sheet's recent pictures once. Interrupted and
  removed runs count as unsuccessful (`tests/test_job_sheet_edges.py`). Every run's pictures are kept by frame (row)
  and round (`made`, capped per run and per sheet, read apart by `GET /anomalous/job_sheet/results`, which leaves
  out and counts those no longer in the output folder, so the `anomalous.job_sheet` word stays small); `runs` lists each run's frame and round so `POST job_sheet/more` can add
  rounds of one frame at the end (an ended sheet goes again on the asking page, off the AI's ended step), and
  `POST job_sheet/final` keeps the picture chosen for a frame; a row may carry `label`, the frame's own words
  (`tests/test_job_sheet_frames.py`).
- A model's author text from Civitai in its details opens folded as the user last left it and can be translated
  into the window's language: `web/modules/detail_intro.js` (`tests/detail_intro.mjs`) keeps the fold and picks the
  language, `api/description_translation.py` translates it paragraph by paragraph through
  `translation_routes.translate_chain` (DeepL with a key, Google, MyMemory; long pieces cut smaller) and keeps the
  answer in user/anomalous/translations by the text's hash (the newest 2,000), never beside the models
  (`tests/test_description_translation.py`). A workflow's prompts go the same way, by the provider chosen on the Prompts page.
- A video cover in a model's details starts by itself and with sound unless turned off in Settings → Look & Interaction:
  `web/modules/detail_video_prefs.js` (`tests/detail_video_prefs.mjs`) keeps the two switches in localStorage, on by
  default, and sets up the details' player from them; it rests while it cannot be seen (`ui_video_rest.js`).
- Covers of the voice characters: `api/voice_covers.py` keeps one small square PNG per character's name (its
  versions share it) in user/anomalous/voice_covers, never in Anomalous_TTS's folders, and takes one away to the
  Recycle Bin; `web/modules/voice_covers.js` draws the cover or the name's first letter in a card's avatar and, on
  a click, picks a picture and cuts it square, a tall one keeping its top (`tests/test_voice_covers.py`,
  `tests/voice_covers.mjs`). `ui_cover_pick.js` (style `99-cover-pick.css`) is the window it is picked in, a workflow's cover
  too: the gallery (`ui_ai_gallery_pick.js` pictureGrid) or the computer, a workflow's own pictures first.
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
  empty canvas's menu entry in `canvas_menu.js`, the home page's Saves card ("Compare multiple versions") and the Saves tab of Workflows all open the Saves page (`showSaves`, `goTo('saves')`); going back is one of ComfyUI's undo steps on the same tab and puts the save's pictures on their output nodes through the tab's `changeTracker`, a new tab is
  `loadGraphData` as ComfyUI opens a file). `web/modules/ui_saves_pictures.js` is a save's pictures there: a line of what fits, the rest folded into gallery cards. `web/modules/ui_saves_list.js` is the Saves view (the Saves tab of Workflows, also opened from the bar), with a current-canvas status/step-guide banner on top (a live 3-step `→` strip covering baseline save, editing settings/models/nodes, and running side by side, stacking vertically via container queries at narrow widths, primed synchronously via `peekCanvasSave` and fetched in parallel for open groups so there is no collapsed-to-expanded flash) and a part for each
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
  `api/skill_packs.py` reads the user's own cards and reference packs beside them, from
  `user/anomalous/skill_packs` (its folder moves with the sandbox): `card:<file>`, `pack:<folder>`,
  `pack:<folder>/<chapter>#<page>`, through the same `get_toolbox(skill=…)`, switches and task steps. Text only, no
  links, nothing outside the folder, a chapter looked up among those found and never as a path; pages within
  `mcp_fit.BUDGET`; one marked for a model family is refused on another's canvas; none in a private task.
  `api/skill_pack_install.py` (`POST /anomalous/skill_packs`) adds, updates and removes them: what it offers is
  data (`api/skill_cards/*.md`, `api/data/recommended_packs.json`), the one place a pack is named. `api/skill_pack_cards.py`
  cuts a pack into cards, groups them by AMB's data for it (`api/data/pack_cards_*.json`) and finds the few some words are
  about, for the AI (`pack:<folder>:<words>`) and the user alike. `api/skill_pack_reading.py` (`GET /anomalous/skill_packs/read`)
  is the user's own look into them, and (`/seen`) at what a step says the AI read. `api/skill_card_edit.py` writes one of the user's cards again and takes AMB's own text
  back (the user's to the Recycle Bin), and tells a changed card from an older one of AMB's.
  `tests/test_skill_packs.py`, `tests/test_skill_pack_cards.py`, `tests/test_skill_card_edit.py`.
  `web/modules/mcp_canvas_brief.js` is the canvas in brief for an AI (pure): bounded path chains and node lines,
  the inputs a run needs that nothing feeds yet with the outputs that fit them, ComfyUI's
  errors; every canvas change answers with what is still unwired. `api/mcp_situation.py` is
  get_situation: the task, that brief (describe_canvas with `brief`; describe_canvas in full gives a
  big canvas's nodes as lines with their settings to stay readable, and says what to do on an empty one), the latest run and the
  next step in one answer kept under Antigravity's size for answers it files away, for an AI
  starting a new chat or lost (`tests/test_mcp_situation.py`, `tests/mcp_canvas_brief.mjs`); when
  ComfyUI reports a GPU, `get_situation` includes `vram` (`total_gb`, `free_gb`) from ComfyUI's memory manager.
  `ai_task_runs.summary` names pixel-coordinate `ConditioningSetArea` and the `default` mask mode of
  `ConditioningSetMask` for the 5D `ConditioningSetAreaPercentage` error. Both worked on Anima.
  The `mask bounds` mode failed on the same Anima latent (`tests/test_ai_task_runs.py`). `POSES_NEXT`
  describes how to add a pose preset and connect its controls to the sampler.
  `api/mcp_directory.py` is the directory of the tools by what an AI wants to do (as this file is
  for the code): each tool under its stage (`action_catalog.TOOLS`) with its title, built from the
  registry, in begin_task's answer and in get_situation's while there is no task, the tools by
  name alone when the titles would make that answer too long to read (`tests/test_mcp_directory.py`). AI apps are offered every tool (they load what they need
  themselves: Antigravity reads a tool's file before its first call) unless the address names a shorter set:
  `api/mcp_tool_sets.py` serves `?tools=core` (drawing in the AI app's own chat, no workbench) and `?tools=mine`
  (the user's pick, `anomalous/ai_tool_sets.json`), with the instructions cut to the listed tools; only the list
  shrinks, tools/call takes every tool (`tests/test_mcp_tool_sets.py`). A task an app calls through a set without the
  workbench is marked `chat_only` (`note_mode`, right after the call's step begins; cleared when the app comes back with
  every tool), and the task list's rows carry it, so the canvas card keeps away from it but for a gate. `api/ai_starters.py` gives the ways to
  start with an AI what they need (GET /anomalous/ai_starters: saved workflows with their presets by file; whether downloads ask, the app
  that came last and which of those lists it holds, whether any app has come and how many base models ComfyUI lists,
  for the lines they open with; `tests/test_ai_starters.py`), and the Connect guide the app that
  called last since ComfyUI started (GET /anomalous/ai_callers, from `ai_callers.note` on every request). mcp_directory.py also keeps which
  list each app fetched last (`anomalous/ai_tool_lists.json`), so a call from an app still holding
  the list of an older Anomalous is told so and the task header says how to reconnect it.
  `api/mcp_fill.py` gives run_workflow its blanks, a daily run in one call: a saved workflow, or
  one of its 方案 ("workflow / plan": a saved parameter set of it, `mcp_tools.plans`, which
  list_workflows lists, each card with its route in one line from `api/workflow_route.py`: its passes
  (what each does: base, edit a picture, video from a picture, audio, 3D), models and LoRAs with their
  strengths, enlargement, control models, finishing nodes and what a video, sound or 3D flow puts out,
  read by `api/workflow_flow.py` as `recipe_flow.js` reads it on the page (subgraphs opened by
  `api/workflow_graph.py`, stages, model chains, switches and Primitives by `api/node_context.py`); the page opens the workflow and applies the set as its Apply button does),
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
  (`ui_ai_plus.js`, the co-pilot's message box) or the start's 「我的模型和工作流」; the task badge and the search are in
  the title bar, under it the kinds (models, ways, combos, workflows, prompts, node types) beside the filters
  all / given / favourites / recent, then three columns: facets, the cards with base model chips and folded model
  versions, and what goes along this time. A press on a card takes the thing along or puts it back;
  the picker keeps no copy of message refs or task picks and redraws via `anomalous-refs`). Sent, such a ref is handed over: `ai_toolbox.hand_over`, called by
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
  covers plus `group`/`group_order` from `api/folder_types.py` so facets, cards, and pickers stay
  in lockstep with Settings → Model folders; invalidated immediately via `invalidateCatalog()` and
  `ai_toolbox_catalog.forget()` on folder config changes), read ahead when a task header is drawn and kept a minute.
  (What a task was handed shows as one line over the co-pilot's conversation, `ui_copilot_stream.givenLine`.)
  `web/modules/ui_ai_toolbox_cards.js` draws the cards, `web/modules/ui_ai_toolbox_picked.js` the right column's
  list of what goes along, each with its note to the AI, and `web/modules/ui_ai_toolbox_detail.js` one thing in full
  in that column after 详情 (a model's "Open its page" shows it in the browser through
  `ui_scan_lists.openListedModel`; its Back reopens the picker on it): `tests/ai_toolbox_window.mjs`.
  `web/modules/ui_ai_toolbox_sources.js` renders the kind tabs (`renderKindRail`),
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
