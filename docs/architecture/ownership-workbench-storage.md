# Workbench, models and storage

- `api/gallery_fields.py` reads dimensions and typed generation fields without decoding pixels. `api/gallery_index.py` handles paged combinations, suggestion lists and bounded index work. 图片尺寸和生成参数按需索引，提示词只留在内存。

- `api/media_ratings.py` resolves version-bound user marks, recorded cover sources, Civitai levels and model tags. Only output PNGs go to Gallery prompt rating. 模型封面只用自己的资料，手动标记始终优先。
- `api/media_veils.py` keeps what you set yourself in `content-rules/veils.json` beside the rating words (legacy single-`tags` files migrate cleanly), so the AMB backup carries it. Models use 「不显示」 (`hide`), 「藏封面」 (`cover`) or 「模糊」 (`blur`) by `type:path_idx:path` and `modelTags` (Civitai tags); Gallery uses 「不显示」 (`hide`) and 「模糊」 (`blur`) by `output:path` and `galleryTags` (your picture tags), normalizing legacy gallery `cover` entries to `hide` so they stay out of normal listings/AI tools and remain recoverable in the local `gone` view. Model lists that offer models (quick index, the model pickers' previews, related models, the materials picker) carry `veil` or leave 「不显示」 out; the AI tools never list a 「不显示」 model or picture. 写入只接受本机请求，读取开放（局域网查看时同样藏起来）。
- `api/model_tags_fill.py` fetches the Civitai tags of models scanned before AMB kept them (later scans skip a scanned model): only when 「补标签」 is pressed, one request per model page (versions share it), no new hash, written into the scan record; a page with no tags is noted as asked (`model_identity.civitai_tags_unasked`). 只接受本机请求。
- `api/veil_tags.py` offers scoped tags on the 「手动遮挡」 page (`scope=models&mode=veil` counts only models' Civitai tags, `scope=gallery&mode=veil` counts only your Gallery picture tags, without tags already veiled in that scope). The local model-rule picker counts only Civitai tags, once per model file. 模型与图库两边的隐藏候选标签互不混杂。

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
  away while it is open), or full screen on `document.body` over the whole window at AMB's window level
  (ComfyUI's bars and canvas out of sight, AMB's popups, the picture viewer and the compare board still over it).
  Which of the two it opens in is the person's, kept in `localStorage` by `copilot_view.js`: only Full screen /
  Back to the edge and "Show on canvas" (which must dock to show the nodes) change it; opening, another task, a
  new one, a task running or ending never do, and while it is full screen `ui_ai_float.deskFirst` leaves a new
  task in the co-pilot instead of the desktop window. Its head: the task's name as the switcher (rename, remove, new task, recent tasks, all
  tasks), "Results" (`ui_copilot_shelf.js`: every picture of the task, round by round, newest first), the lock (the
  AI view, `ui_copilot_lens.js`: the whole conversation as the AI got it, `ai_privacy_view.maskTextForView` and the
  task's `sealed` tokens, pictures as grey blocks; a bar with the privacy switch and Privacy Overview for the
  item-by-item settings), Full screen (the tasks as a rail at its left when the window has room,
  `ui_copilot_tasks.js`, which also makes the switcher's list when docked; the task as when docked on the right in a
  reading column, its switcher then only rename, stop, remove; Canvas left out of the head), the desktop window (it folds into
  the canvas card, `ui_ai_float.popOutAiCard`, and opens again on the card's task when that window closes), fold,
  close; with no task open, fold and the desktop window take the start along, small (`ui_ai_float.startAiFloat`). Under it the beat, one line of what the AI does now (`copilot_events.beatOf`,
  from `ai_float_state.floatState`) with Pause or Stop. Then the conversation (`ui_copilot_stream.js`, drawing
  `copilot_events.taskEvents`: the user's words right, the AI's words and pictures left; a stretch of looking and
  canvas work as one line of what changed from the activity entries, with "Show on canvas" and Undo, and under it
  each ComfyUI template the AI opened (`ai_task_view.templateOf`: its picture, name, what it does, "See this
  template"); a run with its pictures and what it was made with, `ai_run_recipe.recipeOfRun`, the template first;
  a question; panels the AI showed drawn by
  `ui_ai_panel.renderPanel`; quiet lines for the rest; pictures shown and then picked among stand once, in the
  pick). Each event keeps its node while its signature holds. At the foot "your turn" (`ui_copilot_turn.js`,
  `copilot_events.turnOf`: a gate's card, a pick among pictures pressed in the conversation and sent from here, a
  choice's buttons, a question the message box answers, or the way to a card that answers itself) over the message
  box (`ui_ai_message.js`). With no task open, the start (`ui_copilot_home.js`: one box, drawn once
  and then only told what changed, with a bottom-left `+` menu in `ui_copilot_home_attach.js` to pick gallery pictures, upload
  local pictures or `.json`/`.txt`/`.md` notes, or drop/paste screenshots; under it `ui_copilot_home_scenes.js` draws the rows
  for someone no AI ever worked for (over them the first picture step by step, below), the strip of the way to start picked and the chips for the canvas in front; then the
  tasks to go on with). `ai_start_scenes.js` is the one table of the ways to start and of what to ask about a canvas: names,
  ready sentences, the words that find them, which fit which canvas, who counts as new (`familiarity`), the last two used
  (names only, in the browser) and what the task is made of (`startTaskOf`: a way to start works on a new tab, an ask about
  the canvas on the one open now). `ai_canvas_sense.js` reads that canvas from the page alone, about once a second while a
  start is open: empty, its last run failed or was refused, a saved picture on it, or none of these. `ai_start_draft.js` is
  what is being written, one in memory for the start and the canvas card: a ready sentence gives way to the next, the user's
  own words never do. `ui_ai_slash_list.js` is the list "/" opens in the box (a listbox the box keeps the focus of); in a
  task's message box "/" finds the canvas's asks with the same words (`canvasCommands`). Tests:
  `tests/ai_start_scenes.mjs` (the rules), `tests/copilot_start_page.mjs` (the page and the card as used). `ai_first_picture.js` (no DOM) holds
  "Your first picture, step by step": who gets it (nobody an AI ever worked for, settled once, kept in the browser as
  on / said / connected / over), which of its four steps (connect, say it, paste it, see it) is on at the start and in a
  task, and `holdFirstPicture` for the workbench rehearsal. `ui_first_picture.js` draws it as a small card: under the box of
  the start, over a task's conversation, and small in the canvas card and its desktop window; during the first step it
  asks `/anomalous/ai_callers` every 2.5 s whether an app has come; skipping it also settles the tour
  (`tests/first_picture.mjs`). In full screen or when opened from AMB's window, the
  head also shows a top-left back pill returning to the previous AMB page, while the close button explicitly closes to
  the canvas.
  "Voice a script" (`ui_ai_voice_sheet.js`, a starter composer on the AI page; the co-pilot opens it through `openStartForm`)
  first reads whether Anomalous_TTS is installed with a usable character voice (`audio_engines.js` loadVoices) and,
  without, says so with the way to the Voices page and starts nothing; then the script, pasted or a .txt / .md (read
  as text, 9000 characters), and the voices, split and words wanted. `ai_voice_script.js` (no DOM) finds the speakers,
  cuts the script into messages of 1700 characters and writes the first message: the steps with list_voices and
  speak, asking with show_panel when a speaker has no voice. No MCP tool or tool description changes. A speak step's
  audio plays under it in the conversation (`ui_ai_audio_results.js`, ComfyUI's /api/view, loaded only when played)
  with the way to the audio gallery. While no AI has taken the task,
  `ui_copilot_handoff.js` gives the sentence to paste into the AI app, with "Copy, then to the desktop window" as the
  main button where the browser has that window. `ui_ai_desk_nudge.js` leads to the desktop window when the user
  comes back from another app (blur, then focus at least 4 s later) with the co-pilot or the canvas card in sight: a
  bubble under the button (in the card, a line under its head), once per visit, three times at most, never again
  after Got it or once the window opened by any button (`ui_ai_float_pip.js` sends "anomalous-ai-desk-opened"); kept
  in the browser. The co-pilot's tour ends on that button. `ui_copilot_beat.js` draws the beat (when the
  AI went quiet: for how long and "Copy a nudge", a line to send it back). `ui_copilot_glow.js` lets the nodes the
  AI just touched glow on the canvas (outlines in a layer over it that follows pan and zoom; the graph itself is
  untouched) and "Show on canvas" brings them into the part the co-pilot leaves free. `copilot_events.js` holds the
  rules without DOM (`tests/copilot_events.mjs`). The page's "anomalous.ai_task" event keeps it current.
  `web/modules/ui_ai_workbench.js` is the AI page in AMB's window (rail entry `ai`): every task as a grid of cards
  (its newest picture, name and state; those waiting on the user first), opening one closes the window and
  opens it in the co-pilot (`openAiTask`); the ways the AI may use (`ui_ai_blocks.js`); a home page starter card
  laid out here first (`openAiStarter`, `ui_ai_starter_sheet.js`; with no task yet the page is those cards, after that a
  little menu beside the new-task button). Also the home page's "What the AI did lately"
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
  follows, and that a `chat_only` task gets it only for a gate (`tests/ai_float_state.mjs`). `ui_ai_float_start.js` is
  the card's start: the co-pilot's start made small (one box, the same privacy switch, at most three chips for the canvas in
  front, the way back to the task it showed), shown when the co-pilot's start folds or after the card's "New task"; it makes the task
  with `ui_ai_handoff.createTask` (`startTaskOf`, shared with the co-pilot's start) and the card follows it where it is,
  on the canvas or in the desktop window, without opening the co-pilot. A task no AI took yet shows the line to copy
  into the AI app there. A task started anywhere (the co-pilot's start, the card's start, the canvas hand-off's
  `startTask`) goes straight to the card in the desktop window where the browser has one (`ui_ai_float.deskFirst`:
  the line for the AI copied on that same press, the co-pilot shut, the card says "That line is copied"); without
  that window the co-pilot opens as before. `ui_ai_float_head.js` draws the card's head (badge, name, the window's
  buttons) and the start's. `ui_ai_float_pics.js` puts pictures on the card: the newest results as a row of four
  with "See all", the AI's pick among up to 12 pictures answered right there (press to pick, a corner button to see
  it big, `ai_float_state.pickFloatAsk` inline 'picks'), the pictures a question is about under its words (`askedView`),
  and a viewer inside the card (arrows, Esc, "Pick this one";
  the desktop window grows for it). Back on the canvas from the desktop window ("Back on the canvas"), the card and
  the co-pilot show a bar under the head with "Back to the desktop window" (`ui_ai_desk_nudge.deskBackBar`) until
  it is used, hidden or the card closes. The create-task response includes `recent_client`, computed from the newest 20 records without summarizing their steps. The desktop handoff can copy its sentence while the opener is still focused. The picture viewer is released when its task or surface closes. `ui_ai_float_drag.js` owns canvas mounting and resize observation and drags the card by its head (`placeFloat` puts
  it back where it was kept). `ui_ai_float_pip.js` moves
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
  AD-036). Newcomer mode, the blank sandbox of `review_sandbox.js`, is AMB as a new user meets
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
  `review_sandbox_ai.js`, without DOM too, is the sandbox's pretend AI app on the workbench rehearsal's store: it answers the
  AI routes (tasks, callers, starters), and goes one step on at each press in the console (`nextMove` / `moveOn`: connect,
  take the task, finish the picture); nothing it makes is written. The sandbox also hides what the browser keeps about
  the AI pages (`anomalous_ai_*`, `anomalous_copilot_*`), the half-written start and the card, and puts them back on leaving.
  `review_scenarios.js` is, without DOM, those tasks (shaped as `api/ai_tasks.py` keeps them), what a press
  does to them and the users' rail pins (`tests/review_scenarios.mjs`). The task head's "float over canvas" puts a task on it, `browser.js` tells it when
  the window opens and closes, and it opens the workbench through `owner.openAiTask` (set by `watchAiTasks`), so it never
  imports the page; while the window is shut, the page's toast for a panel or a gate gives way to it. `ui_ai_drop.js` takes pictures dropped on the box or pasted, kept in the
  output folder's ai_inbox (`POST /anomalous/ai_pictures/upload`, `ai_pictures.save_upload`); a new task's start page takes
  them too (`ui_ai_start_attach.js`: pictures chosen, dropped or pasted, attached to the task's first message, and notes, a
  workflow .json or .txt / .md words that `ai_start_docs.js` reads in the page as data only, size-checked first, a workflow
  described by its nodes and models, each sent as a message of its own; `ui_ai_handoff.js` `createTask` sends them). `web/modules/ai_chat_plus.js` holds the DOM-free logic (per-ref note sanitization and `attached: true` serialization; `tests/ai_chat_plus.mjs`). `web/modules/ui_ai_plus.js` is the 4-row "+" menu (`models`, `ways`, `other` -> `combos|workflows|prompts|nodes` else `combos`, opening or switching the single picker in the side column; plus shared `ui_ai_start_from.openBuildRouteWindow` dialog, and `@` hint). `ui_ai_mention.js` holds those refs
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
  (`ai_task_links.remove`) joins those after it to the one before. `tests/test_ai_task_links.py`. `ui_ai_recent.js` the home page's list, `ui_ai_shared.js` what the page's parts share. `ai_run_recipe.js` extracts what a run was made with (models, LoRAs, sampler settings, prompts, aligned with privacy tokens) for the co-pilot's "Made with" line. `ui_ai_blocks.js` is
  what the AI may use (on the AI page of AMB's window), in two tabs: the ready-made ways
  (GET /anomalous/ai_blocks, `reference_blocks.status`), and the advice (`ai_skills.status`) with the user's own cards and
  packs and those that can be added (`ui_ai_cards.js`, words in `locales_cards.js`; a pack is downloaded only after a yes).
  `ui_pack_reader.js` is a pack opened for a person: its records of try-outs one at a time, search, every chapter, a sentence
  copied, a record handed to the AI. `pack_records.js` cuts a chapter into its records (pure); `markdown_view.js` shows
  Markdown by others as page elements, always as text, and leaves to its caller what a word of code stands for. `tests/pack_reader.mjs`.
  The ways' four groups (`WAY_GROUPS`) are this list's own; a block's `job` stays what the AI and the materials window go by.
  A way's side shows what it does in small drawings, `ui_way_pictures.js` (`WAYS`, by the block's file name; one figure and one
  landscape in several sets of colours, static SVG): a new block needs its drawings there and, in its `guide`, their words (`steps`)
  and a sentence to say to the AI (`say`), which `tests/way_pictures.mjs` holds together.
  Each tab is `ui_ai_split.js`: a list of names beside the one chosen, which alone shows its words, its switch
  (POST, `user/anomalous/ai_blocks.json` and `ai_skills.json`) and, folded, its technical part; narrow, it opens under its
  name. "Switches" puts every switch in the list; the ways lacking a pack or a model are folded at its end and say what they
  lack. A private task's own skill is not listed (`tests/ui_smoke/cards.mjs`). For a run the AI did not wait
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
  folded under them the address, each common app's way and the rules, and a last line to `ui_stage_connect.js`; in a window from the list's "Connect an AI",
  and as a card (`connectHint`) that opens the guide in place on the empty page and over a task waiting for an AI
  until one has ever come. `ui_ai_starters.js` is the home page's "Let the AI do it"
  (a bar under the tool cards, folded until opened, remembered in the browser: the app that came last, a warning when its
  list is a short one, shown folded too, six starter cards; drawn at once, what needs `GET /anomalous/ai_starters` fills in
  when read; `starterGrid` of `ui_ai_starter_cards.js` gives the six cards and a slim bar under them for `voice`, "Voice a script"): the six AI-task starters (`private`, `picture`, `say`, `plan`, `canvas`, `try`) open on the AI page of AMB's window (`openAiStarter` in `ui_ai_workbench.js`) rendering `renderStarterComposer` with a mode-switcher bar; what it starts opens in the co-pilot. `ui_ai_starter_sheet.js`
  holds `STARTERS`, `VOICE`, `cardTags`, and the mode composers (fields, readiness lines, what Start ensures; live gallery preview beside "How should it change?" in `picture`, and `privateFields` in one uncluttered scroll with `sealFlow` / LoRAs), creating a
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
  spotlight tour (new task, connecting, gates, the list, a task's ⋯, the timeline, the message box), by itself once a
  task has its first picture and nothing waits (never over the first picture's steps) and from the home section's "How it works", and `firstHint`, one line with Got it under a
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
  `web/modules/ui_ai_panel.js` draws a panel in the timeline (textContent only; a reading_view block, a
  workflow's reading page the AI saved or set beside the user's, by `ui_ai_panel_reading.js`) and the toast
  when the AI shows one while the user is elsewhere; a question can be skipped (`{skip: true}`,
  the AI reads `skipped`). `web/modules/ui_ai_delivery.js` is the pill under each answer and
  each thing the user gave the AI: sent and waiting, or the AI has it at `delivered_at` (set
  when `ai_panels._collect` hands it over). The stage blocks are data the page lays
  out, never drawings of the AI's own (no SVG is taken): marks on pictures (circles or boxes at
  fractions of the picture, a label that zooms there), the slider (before and after over each
  other), picks (pictures with a reason, "Take this one", "Put on the canvas" through ComfyUI's
  own file loading, drag onto the canvas) and the diagram (boxes and arrows; a box naming a
  canvas node finds it). `ui_ai_stage.js` draws them, `ai_stage_layout.js` holds where they go
  without DOM (a diagram's layers by its longest chain of arrows, boxes, arrow ends, marks). A slider and
  side-by-side pictures stand at most about half the window tall in a conversation (`--amb-compare-max-height`),
  whole; "Compare full size" opens `ui_ai_compare_board.js`: the two over each other on `document.body` at AMB's
  popup level, the divider dragged as on the slider, wheel or buttons to zoom, a drag to move the picture, the
  task's other pictures to switch either side to, Esc or × back with the focus where it was. Its geometry (fit,
  zoom about a point, drag bounds, where the divider cuts the picture at any zoom, which pictures may be compared)
  is `compare_board_view.js`, without DOM; its styles `styles/70-ai-compare-board.css`.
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
- Fill in from a link (`/anomalous/link_fetch/*`, this computer only): `api/link_fetch.py`
  has the routes (preview, the preview's pictures, apply) and keeps previews a while in memory;
  `api/link_sources.py` reads what a pasted link names (ModelScope `/models/{owner}/{name}…`,
  Civitai model, version and download links, anything else "web"), one reader per site;
  `api/link_modelscope.py` and `api/link_civitai.py` ask each site's API and put the page in
  one shape (name, kind, description, weight line, versions with base, trigger words, pictures
  and files' SHA-256); `api/link_guard.py` is their only way to the web (fixed API hosts and
  picture servers, https, no local addresses, redirects checked, time and size limits,
  pictures known by their first bytes); `api/link_text.py` makes the page's words safe HTML and
  finds the weight line; `api/link_record.py` checks the fingerprint and keeps it: the page's
  facts as the scan record (`anomalous_link`), the user's layer touched only as ticked, a cover
  kept the way an upload keeps one.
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
- `file_creation.py` provides bounded temporary files, directories and exclusive file creation for the API and scanner.
- `model_tree.py` validates logical directory links and walks model trees for both the server and scanner.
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

- Model pages accept ModelScope's optional `aigc` prefix. Link cover requests validate image, MP4 or WebM
  headers within the same download limits. Apply tries the other candidates on failure and reports
  the chosen index or failure reason independently of saving the text.
- The first `source_urls` entry is also exposed as `source_url`. Old one-link records remain readable.
  `POST /anomalous/link_fetch/clear` writes the scanner's unmatched marker to the primary record.
  User metadata, local file identity and cover provenance survive. A legacy Civitai file can contribute
  user edits while a primary record exists, but its remote fields cannot override the primary record.
