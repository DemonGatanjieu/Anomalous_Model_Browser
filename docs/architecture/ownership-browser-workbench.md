# Browser, audio and workbench UI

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
  existing character, also opened straight from a card's "Add files"), and explains
  the screen in front when "?" is pressed. It owns the drafts (characters being built; `target` = files added to an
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
  rail and from the 8 key; the rail stays within the nine number keys.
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
  entry for each place to go, always the same seven (docs/decisions AD-048), Voices after them only while
  Anomalous_TTS is installed, and the settings slot; the current page wears an accent pill, and a page without an entry
  (Characters, Combos, Saves, Model Check, the scan, the activity) lights the one it belongs to (`RAIL_OF`, `ui_shell_nav.js`).
  `ui_workflow_tabs.js` is the four tabs (Workflows, Characters, Combos, Saves) the header shows in place of the title on those
  pages. `ui_shell_nav.js` owns page
  navigation (`goTo`): the domain each page needs, which pages have a list and whether
  it is open (remembered per page; closed and overlaying below 760 px), the header's
  page title, the way back before it (to Home from a page one of Home's own buttons opened; to the page Model Check, the
  scan or the activity belongs to; to the page before from the
  poses where they fold the rail away), and the page reopened next time. `canvas_node_hint.js` (pure node capability
  classification, ignoring multi-selection) and `ui_canvas_node_hint.js` (header discovery
  pill, calm accent dot on the rail's Prompts for a node it edits, and one-click return strip inside Current
  node / Prompt Studio) let users notice and jump to a selected canvas node while AMB stays
  open on another page without stealing focus. `ui_home.js` owns the home page (the box to draw from, the getting-started list while it lasts, the shelf,
  and one quiet footer line: the list again, help and feedback (the settings page's Help tab), star; model files dropped on Home are imported, bound once on its panel in `ui_sidebar.js`). `ui_home_draw.js` draws that box (「想画什么？」, styles `89-home-draw.css`): the words, what draws them, the run and its pictures; `ui_draw_parts.js` has its parts (what draws and its menu, the run's line, why it failed in plain words); `draw_here.js` does it with no DOM: the user's words on a graph of its own (never the open canvas), translated when the model reads English only, queued, followed, and its pictures read from ComfyUI's history; it keeps what draws in this browser and the rest for the page's life. `api/draw_here.py` lists the main models one of AMB's one-pass examples suits and gives that example on one of them (`tests/home_draw.mjs`, `tests/test_draw_here.py`). `ui_home_shelf.js` is the shelf 「我攒下的」 (styles `90-home-shelf.css`): six tiles with a count and the latest few of what the user gathered, read in one go from `api/shelf.py`, which asks each store for its newest and reads only those files (`tests/test_shelf.py`, `tests/home_shelf.mjs`). `ui_shell_frame.js` owns dragging, resizing and keeping the
  floating window on screen, the docked window's width (dragged at its right edge; the limits are in the CSS), the full-window button (double-click on the header too), a page borrowing the full window for a while (`holdFullWindow`, the pose editor: put back as it was, remembered nowhere) and the move between the three (`morphFrame`: laid out once, only the picture moves; the window and pages coming and going are `styles/51-shell-motion.css`); `ui_scan_watch.js` polls scan status for the mark on the rail's Models
  and the Scan button of that page, the progress panel and the model reload afterwards: one GET /anomalous/scan_status every 3 s (the folder at hand's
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
  opening with it selected shows; its saved values on Current node), the next node (`startTabComplete`), mark a text box as positive, negative or to be left
  alone (`prompt_boxes.js`), change its model by picture
  (`_openGalleryReplacer`), insert a LoRA before / after, the model's pictures and details
  (`/anomalous/find_model`, `openModelDetail`), save its values or the picked nodes as a combo, each
  only where it applies; for the empty canvas, AMB's pages in one "Open AMB" submenu. `canvas_menu_settings.js`
  keeps which entries are on (only the everyday ones at first; a list the user saved stays as saved), their order
  and whether they sit in one "AMB" submenu or right in the menu (localStorage, no DOM; `enableAllMenuEntries`);
  `ui_canvas_menu_settings.js` is its card in Settings -> Look & Interaction (two placement cards drawing a small
  menu each, a preview line per list, Enable all and Reset).
- `tab_complete.js` is Tab on the canvas (`watchTabComplete`, browser_entry.js; AD-050): the keys, the list of choices for the one
  picked node or for the empty place that was pressed, and putting the chosen one on (`putPlan`) as one undo step, logged like any change AMB makes; its switch is in
  localStorage. `tab_plan.js` (no DOM, tested on its own) works out each choice as a plan: new nodes still off the canvas, their
  places and the wires, the graph untouched. `tab_combos.js` (no DOM either) does the same for the user's
  own combos: the wires a combo waits for say where it goes (into a line, at its end, before a node's empty inputs, or by itself);
  `combo_structure.js` makes its nodes off the canvas (`detachedGroup`). `tab_ghost.js` shows the plan over the canvas, half clear in dashed frames,
  and the list by the node; `tab_paint.js` has ComfyUI draw the nodes (`LGraphCanvas.drawNode`) on a sheet of AMB's before they are
  on the graph; `tab_view.js` says where the list stands (off every node, there or to come) and where the view goes (it stays while what is
  chosen is in sight and the list has a place, and never needs to go back) and glides there; style `97-tab-complete.css`. `tab_names.js` has what
  the list calls things: AMB's plain names (`node_labels.js`) or ComfyUI's, in its language or, set so, in English (`?names=1`). `api/next_nodes.py` (`GET /anomalous/next_nodes`)
  counts what usually follows a node, says what feeds a missing input, how the user last had a loader, and which ready pieces
  (`reference_blocks.py`) can run on the canvas's model or what they lack, and hands over the combos that may fit; `?start=1` is
  what a canvas begins with, `?port=` what goes at one socket (a node's boxes included).
- `tab_drag.js` is Tab with the button still down: from which socket the wire is being drawn, where the pointer is, and letting go of
  the wire. `tab_port.js` (no DOM) works out what goes at that one socket and where it stands, for `tab_complete.js` to show and put on
  as ever; `socketSpot` there says where a socket of a node off the canvas is. (AD-055)
- `tab_habits.js` hears which wires the user draws by hand and, once they have stood for a while, tells `api/wire_habits.py` (`POST
  /anomalous/wire_habits {wires: [{from, kind, to, input, box}]}`, local only, allowed in the sandbox): at most 500 rows of two node types, what
  the wire carries, the input's name and a weight, in `user/anomalous/wire_habits.json`. A row is kept only when both nodes are installed
  and declare those sockets, so no word of the user's can get in; a file that cannot be read is put aside and starts anew.
  `next_nodes.py` weighs them with the saved workflows and the templates. (AD-055)
- `ui_quick_search.js` is the canvas's quick search (Alt+B, the command
  `Anomalous.ModelBrowser.QuickSearch`, or the empty canvas's menu): a bar that finds combos,
  models and saved prompts as you type and puts the chosen one where the pointer was (a combo
  through `sendNotebookToCanvas`, a model through `applyModelToCanvas`, both following the
  pointer; a prompt as a new prompt node, `prompt_card_drag.js` `addPromptNode`); it takes every
  key while open. `quick_search_data.js` reads its lists (kept a minute) and matches without
  DOM; `MODEL_LOADERS` there is also the loader node `applyModelToCanvas` uses for each type.
  `ui_settings_hub.js` owns the display preferences (view mode, scale, atmosphere, window
  layout) and their application, the gear and language redraws; `ui_settings_page.js`
  is the settings page the gear opens (a tool page with Back and a search box), in four tabs, the card changed most open
  and the others one line each, opened in place (`owner.settingsOpened`): Look & Interaction (look and
  language, model cards and the Models page's display with the card image cache, the gallery's formats, opening mode and window, the
  right-click menus through `ui_canvas_menu_settings.js`), Models & Network (where downloads and imports go,
  the proxy and Civitai test, folders, where the side files go through `sidecar_layout.js`, the optional fast engine
  through `ui_settings_engine.js`: whether it is used and why not, Download and install only when pressed), Workflows & Tools
  (checks and fingerprints, translation through `ui_settings_translation.js`, the node packs not used lately
  through `ui_pack_usage.js`) and Backup & Help (`ui_backup.js`, the sandbox, help and feedback). `ui_settings_rows.js` is what those cards are built from,
  here and in the modules that draw one: rows, controls, a card, a card folded to a line, and the help text cut after its first
  sentence with the rest behind 「?」 (`setHelp`). `ui_settings_search.js` is the search: every tab's cards at once, cut down to
  the rows that hold the words, `WORDS` being what people call a setting without knowing its name
  (`tests/settings_search.mjs`, `tests/ui_smoke/settings_page.mjs`); styles in `styles/95-settings.css`. `settings_tabs.js` is, without
  DOM, the four tabs and where a link to a tab of before 1.64.2 lands (`resolveSettingsTarget`: its tab now, scrolled
  to its card, `data-settings-section`; `tests/settings_tabs.mjs`); `ui_feedback_dialog.js` is the feedback window (Home and the
  settings page open it): one text box, then `feedback.js` opens a GitHub issue with it in
  the browser's language, the environment folded at the end when attached (versions and
  hardware only, never a path or ComfyUI's command line), or copies the environment, and
  `openRepoPage()` opens the project page for a Star (on a press only; nothing is fetched);
  `ui_browser_navigation.js` owns shared panel hiding/cleanup and workspace return,
  including Esc on the workspace panel (`nbPanel`, below the header and right of the
  rail; the list column steps aside while it is open); `ui_key_guard.js` keeps Ctrl+Enter typed
  in our fields from ComfyUI's shortcuts and tells Esc when a ComfyUI dialog is open. Every
  layer of the plugin stays under ComfyUI's dialogs and toasts: `styles/56-layers.css` is the
  one z-index table (window, popup, top). `ui_tooltip.js` draws every `data-amb-tooltip` as one
  bubble on <body> (`styles/58-tooltips.css`), flipped and kept on screen, so no clipping box
  cuts it; `styles/57-long-lists.css` lets off-screen model and gallery cards skip layout.
  `ui_scan_page.js` is the scan page (a tool page like the doctor), quieter the further
  down: the scan card (a band of covers, `styles/94-scan-band.css`, those the shield covers left out, with an empty frame per model not scanned yet, what is left, the scan button with "pick
  models to scan" beside it, online or offline, what the scan will do in one sentence), the
  models' state as a bar and chips (the components on a chip of their own), what needs a look,
  the settings (`ui_scan_settings.js`: the scan options as tiles, the two that change files
  folded under "more"), the last scan in one line; icons from `scan_icons.js`. Each state chip,
  the components and the last scan open a
  list page from `ui_scan_lists.js` (not scanned, unmatched, other formats, the last scan's
  models) with Back, a button for the whole list (scan these / look them up again) and rows
  that open a model, whose Back returns to the list, or scan it; an unmatched row first offers
  "paste link" (`ui_link_fetch.js`), and the page is read again after a save;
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
