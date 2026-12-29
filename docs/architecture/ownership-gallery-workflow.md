# Model, gallery and workflow UI

- `ui_filter_sheet.js` owns nested dialogs and their focus and cleanup. 图库与模型筛选共用窗口框架。
- `ui_float_pop.js` floats a small panel or menu beside the button that opened it (on the open dialog's top layer, so nothing shifts), supporting `align: 'end'` for right-aligned triggers such as the shield so the panel stays anchored without jumping sides. 点词设分级、盾牌的显示方式、筛选小面板、模型库全部标签都用这个浮层。
- `ui_content_rules.js` opens the Models or Gallery editor with separate switches, drafts, words and Manual rules lists per source. `ui_veil_page.js` owns the scoped manual tag editor (3 pools for Models: blur/cover/hide; 2 pools for Gallery: blur/hide, normalizing legacy gallery `cover` entries to `hide`) and single-item list, loading each scope's tag suggestions on first visit. 模型与图库分开编辑规则，「手动遮挡」页也按模型（三池）与图库（两池）各自独立。
- `ui_rule_state.js` queues edits by scope against one revision and owns the rating menu. 写入成功才通知其他界面。
- `ui_tag_browser.js` renders Gallery prompt and personal tags for filtering, and offers source-specific terms in the rules window. 模型侧按本地 C 站标签挑词，图库侧按图片统计正向词。
- `model_tag_rank.js` holds pure Civitai tag ranking and noise suppression for the Models page (built-in structural meta-tag stop list redundant with Type/Base bars, high-coverage >=80% and singleton filtering, discriminating-power sorting; `browsableModelTags` is the 「全部」 list, without the structural ones; raw `countModelTags` stays intact for the search). `ui_model_tag_filter.js` draws the last part of the models page's filter panel: ten tags, a search, the rest in place; the picks are `model_filter.js` state and end with the category. `ui_model_tags_fill.js` is its 「补标签」 for models scanned before tags were kept: pressed, it fetches this category's tags a few model pages at a time and shows what is left. 模型库按当前分类智能筛选并多选 C 站标签。
- `model_display_prefs.js` stores browser-local Models page display preferences (`anomalous.modelDisplay`: `baseBar`, `cardFilename`, `cardBadges` `always`/`hover`/`hide`) with live subscriber notifications. `ui_model_display.js` renders the 「显示」 button & floating popover at the end of `.anomalous-model-bases`, applies instant `data-amb-card-*` CSS attributes on `#anomalous-grid`, and mounts the synchronized `model-display` settings card in Settings -> Look & Interaction. 模型页栏目与卡片显示自定义。
- `model_filter.js` owns pure Models page filtering (metadata status, file format, cover rating, Civitai tags; OR within a group, AND across groups), counts and post-grouping entry sorting (`name`, `newest` via backend `mtime`, `largest`, `smallest`), persisting the sort choice in `localStorage`. `ui_model_filter.js` renders the 「筛选」 button at the end of the base-model bar, its floating 「筛选与排序」 panel (`ui_float_pop.js`), lazy chunked cover-rating lookup (`POST /anomalous/media_marks/read`, only when rating filters are selected, invalidated on `amb-marks-reload`), and the removable active-filter strip. 模型页轻量筛选与排序浮层。

- `ui_gallery_models.js` adapts the local model index for the shared card picker and keeps draft selections in the Gallery dialog. 图库复用模型卡片、多选与搜索，选择结果在筛选窗口中暂存。
- `ui_search_suggestions.js` owns the themed list and keyboard navigation for model tags and Gallery fields. 模型搜索和图库输入共用跟随主题的候选列表。

- `ui_gallery_tools.js` owns the filters, the removable condition chips, selection and the cancellable Gallery search, and tells whichever filter view is open each search's progress and count; `ui_gallery_quick.js` the small panel under 「筛选」 (shape, rating, the most used words); `ui_gallery_filters.js` the full 「筛选图片」 window (everyday conditions open, rare ones added from 「更多条件」); `ui_gallery_marks.js` the 「分级和标签」 window. 筛选一改就生效，没有“应用”这一步。图库筛选、临时选择和标记窗口随当前页面管理。

- `media_veils.js` is the page's copy of what you set yourself (ids of models and pictures, tags; `api/media_veils.py` keeps it): skipping no-op `change` events on unchanged `loadVeils(true)` refreshes so opening Manage rules never flashes the grid. Models use 「不显示」 (`hide`), 「藏封面」 (`cover`) or 「模糊」 (`blur`); Gallery uses 「不显示」 (`hide`) and 「模糊」 (`blur`, normalizing legacy `cover` to `hide`); it decides a model's veil and which models a list may offer (the quick search, the shared model picker, a node's model chooser leave 「不显示」 out when Row 4 honors manual rules; the current node shows its model covered; backend AI/MCP tools stay strictly blind via `hidden_model`/`hidden_output`). `ui_veil_menu.js` offers the scoped choices on a right-click (model card, Gallery card, a tag) and in the Gallery's multi-select, each with an undo (and a quick Switch to Standard action when currently Off), never in a demo. `ui_gone_view.js` is the 「不显示」 view entry and shared in-page banner (`renderGoneBanner`). `ui_model_gone.js` isolates the Models page's cross-type 「不显示」 view (snapshotting/restoring search, tag, base and filter state, rendering gone-only type chips from `/anomalous/gone_models`, refreshing accurate hidden-subtracted counts from `/anomalous/folders`). 单个和按标签的设置由安全等级第 4 行「手动遮挡」统一控制（仅影响自己界面，AI 永远看不到「不显示」的内容）。
- `media_visibility.js` defines browser display rules (Row 4 `manualPolicy` governs manual veils: Off shows in UI only, Light blurs, Standard applies per-item rules, Green blocks all with no peek, Custom chooses individually), `showsHiddenItems()`, local media references and requests, and `galleryListKey()` (encoding both hidden ratings and Row 4 hidden-item visibility). `ui_visibility.js` owns the shield and its stepped icon, the level and 4-row custom choices, cover marks and temporary reveal controls; shield switches with the same `galleryListKey()` update masks synchronously in place (`reapplyPolicy`) without reloading the Gallery or refetching marks, and switching into `sfw` exits the Models gone view immediately. `ui_shield_panel.js` draws the right-aligned shield card (`align: 'end'`) and the same level chooser in Settings with all four rows and scope-aware copy while sharing one global safety level (Models: `藏封面`, Gallery: `不显示`, Settings: `屏蔽`; Row 4: `按设定`). `ui_mask_reason.js` tells on a covered picture's eye why it is covered, with a way to change the rating. `locales_gallery.js` registers the bilingual catalog. 模型封面与图库共用一套四行安全等级与临时解锁状态。

- `ui_model_sources.js` renders the Models page's Sources view (the last type chip): where each model is downloaded, for the open workflow or every model, with each link editable and saved in place; `model_source_links.js` owns its data and actions (collecting the workflow's models, resolving them here, saving a link to the model's information and the workflow, the canvas note and the clipboard list).
- `ui_gallery_card.js` builds one output's gallery card (the picture opens the workbench; cover pick, drag, star, compare, delete; a video's card
  plays in the viewer and has no workbench, star or menu); `gallery_filter.js` holds what the gallery lists (All / Pictures /
  Videos and the formats hidden in Settings, per browser) and `ui_gallery_filter.js` draws both controls; `ui_gallery_bar.js` gives the bar above the Gallery one button look (icon and short word) in two groups, picking pictures and acting on them;
  `gallery_card_menu.js` is its right-click menu (parameters, put on canvas as Load Image, hand to AI, save pose, separated from rating/tags and the one-row visibility toggle),
  drawn by `action_menu.js` (a small menu at the pointer or under a button, with `<hr>` separators, one-row segmented controls, and arrow-key navigation);
  `ui_param_compare.js` compares parameters: a card's ⇄ picks an image, a second image's ⇄ or
  the canvas completes the pair (the image workbench's ⇄ takes the canvas; the Gallery's and
  Activity's ⇄ Canvas vs. newest picture pair the newest output PNG with it), and its window says
  whether both are the same node structure and lists each value that differs (prompts by the tags
  only one side has, seeds apart), writing ticked image values onto the canvas as one Ctrl+Z
  step with Undo; `param_compare.js` reads and compares the two sides without DOM.
  `key_params.js` keeps the starred key parameters (node type + widget name, a hidden ComfyUI
  setting); the window shows them first. `ui_param_set_keys.js` puts presets in view: a
  recipe card's ▤ N chip (first in its specs line) (`GET /anomalous/parameters/signatures`; sets equal to the recipe not counted) opens its details,
  and `workflowParams` reads a saved workflow's values for the comparisons.
  `ui_keep_menu.js` is the star's keep menu (also the workbench's Keep): the whole workflow, the combo or the prompts,
  each saying where it goes, opening what was kept already or removing it (to the Recycle Bin through the recipe,
  notebook or material delete route), and a card of the Characters page of it (`ui_cast_make.js`); `image_keep.js` does the keeping (an image as a combo,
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
- `ui_cast.js` is the Characters page (设定集): characters, styles and scenes as cards (combos with `about` in their file), a new one,
  ⋯ on each, a card as a file, and an opened card's head: two tabs, 「放到画布」, 「交给 AI」 and ⋯. Nothing is drawn here (AD-054). `ui_cast_sheet.js` puts the opened card together, saves it
  and says to each part what changed; it owns the name, the base model it is for and the words about it, and `placeCards`, which puts what is
  chosen on the canvas through `placeCombo` (asks once for a main model when LoRAs have none, says what stays out). Its parts: `ui_cast_portrait.js` the left side (picture, what is
  chosen if anything is, a few references, the light behind the page), `ui_cast_traits.js` the core prompt by word or as text and under it the negative one, `ui_cast_models.js` the models with
  strengths and the user's notes, each changed for another where it stands (in a node group: the file its slot loads, `modelSlots`), also in the window of one outfit, pose or style, `ui_cast_stage.js` the stage (a kind at a time, a tile
  each, what is chosen under them; a kind with nothing in it begins with pictures of the card), `ui_cast_board.js` the other tab (references, drawn pictures), `ui_cast_ai.js` the card handed to the user's AI and its answer offered back, `ui_cast_tiles.js` what they are built of (cards, tabs,
  tiles, notes, tags); `ui_cast_make.js` the one window that makes a card, an outfit, a pose or a style. Without DOM: `cast_cards.js` says
  what such a card holds beside a combo's words and models (`bio`, a model's `note`, a node group's `model_notes`, a pose's `control_ref`, `ecosystem`; a card without
  them reads as before) and which part of a prompt is about what; `cast_choice.js` is what is chosen, as long as the page lasts, and what it adds
  up to; `cast_brief.js` the card in words for an AI, and an AI's lines read and put on it; `cast_from_picture.js` makes a card's data out of a picture and
  keeps copies of pictures (`tests/cast_cards.mjs`). Styles `101-cast.css`; walk `tests/ui_smoke/cast_page.mjs`.
- `ui_combos.js` renders the Combos page's list (搭配, formerly Prompt Notes), all but those cards: search, New and a card per combo with
  one picture and the shared foot (Put on canvas; ⋯ to Characters, cover, hand to AI, delete, asked once); a card opens the combo's editor,
  and dragged onto the canvas (`material_drag.js`) becomes a new group of nodes where it is dropped. Combos keep the notes' files.
  `combo_cards.js` (no DOM) says what a card brings whichever way it was kept (words, LoRAs with strengths, main model), puts several
  together as one plain combo, warns of what will not go well and cuts a prompt into pieces (`tests/combo_cards.mjs`).
  `ui_combo_cover.js` is a combo's one picture everywhere it shows, the pictures made with its words (`/anomalous/gallery_images?term=`)
  and the window to change it. Styles `02-notebooks.css`.
  A combo can instead hold a node structure (`data.kind === 'nodes'`): `combo_structure.js`
  captures the canvas's picked nodes (subgraphs aside) with the links between them and puts
  them back (other boxes stored by name and restored untouched, slots = model drop-downs and
  text boxes, the folder a drop-down lists read from ComfyUI's own `/models` lists, inputs fed
  from unpicked nodes noted to wire);
  `combo_slots.js` holds its rules that need no canvas; `ui_combo_structure.js` is the save
  dialog, the slot editor and "New".
  The editors of both kinds are made of the same parts: `ui_combo_side.js` (the cover and the pictures made with it,
  and the note), `ui_combo_card.js` (one model as a card, the dashed card that adds one, a part's heading), `ui_combo_dialog.js` (the combos' windows and the model picker, for one model or several),
  `ui_combo_head.js` (the name in the page's bar, renamed in place),
  `ui_combo_words.js` (a model's word packs on its card: which are in the prompt, put in or taken out),
  `ui_combo_prompts.js` (the prompt side: Prompt Studio's boxes, the view switches and an Undo of its own) and
  `ui_combo_recipe.js` (a model's name, path, cover and kind for all of them). `lora_nodes.js` knows the LoRA nodes a default
  combo puts its LoRAs, each as strong as it was kept, in (ComfyUI's chain, rgthree's Power Lora Loader, Easy-Use's LoRA stack, the
  third-party ones only when installed) and a Power Lora Loader's rows (for structures, and as
  drop-down-like boxes for Model Check); `lora_insert.js` puts several LoRAs into a workflow at once
  as any of them, for the model picker's Insert LoRA; `ui_lora_node_choice.js` is the choice among
  them, in the default combo editor and the picker.
- A LoRA's words (LoRA 词包): `lora_words.js` is its word pack (the user's own words, else a "触发词：" line
  in their note for the AI, else Civitai's trigger words) and recommended strength, its several packs (the
  first the default, `api/lora_packs.py`), which pack a prompt holds, and the plain text edits of a prompt with them (add the missing words after a comma, take out
  only whole comma-parted entries, no word twice); `lora_canvas.js` lists the canvas's LoRAs (every box that
  names one, in any node pack's node, told by the box's name or its list being ComfyUI's LoRA list; stack rows and
  Power Lora rows each, on / muted / bypassed / off) and finds the positive prompt boxes reachable from each LoRA
  (its model, stack or pipe line to the samplers, their positive inputs back to the prompt nodes; a line that cannot be
  followed counts as going with the prompt). Taken off the canvas is said only of a LoRA no node of the workflow,
  subgraphs included, names any more (`tests/lora_any_node.mjs`). The loader remembers a chosen widget while it remains connected;
  `lora_sync.js` writes words and strengths through `node_material_actions.js`, one Ctrl+Z step with an undo,
  keeping the words of LoRAs still on; `lora_words_data.js` reads packs from the metadata through
  `resolve_paths_to_previews` (kept for the visit, forgotten when the editor saves). On screen:
  `ui_lora_words_field.js` (the editor's standalone Word packs tab: full create/edit/reorder-default/delete multi-pack manager for LoRAs and base models, words only for base models),
  `ui_lora_words_card.js` (Current node's word packs for LoRAs and base models: scannable pack rows with 1-click
  apply/active badges, visible edit/default/delete, live inserted-state badges and toggle chips),
  `ui_lora_card_menus.js` (anchored floating auto-sync popover and interactive canvas target picker with live
  prompt snippets & hover glow), `ui_lora_pack_form.js` (centered modal dialog for creating/editing a pack),
  `ui_pack_preview.js` (a word pack's preview, on `ui_hover_preview.js`, and the model picker's footer pack chooser),
  `ui_lora_auto_sync.js` (what goes with Insert LoRA or a LoRA/base model swapped in the picker, done
  with it in its Ctrl+Z step as the remembered ticks and chosen pack say, with an Undo toast),
  `prompt_model_packs.js` (models read once for any prompt box: name, cover, word packs),
  `ui_prompt_model_words.js` (Prompt Studio's "This model": the packs of the main model and the LoRAs feeding the
  prompt edited, `lora_canvas.js` `modelsFor`, each a button that puts its words in or takes them out, a pack made
  for a model without one, the words left of a LoRA switched off or taken out of this workflow, quality words aside; `ui_prompt_model_covers.js` draws the models' small
  covers, on the packs, and as the row that stands for the packs where it is narrow; `ui_prompt_pack_groups.js` finds
  the packs in a box's text and frames their tags under the pack's and the model's name;
  `prompt_model_words.js` is its word logic without DOM; `tests/prompt_model_words.mjs`; styles in `styles/91-prompt-model-words.css`); styles in `styles/78-lora-words.css`.
- `detached_graph.js` lays a workflow on a graph of its own, off the canvas, under an id of its own: ComfyUI keeps widget
  values by graph id, so a copy under the canvas's id would write its values onto the canvas. A subgraph's box there is a
  stand-in until its workflow was opened once; its values are given their names (`nameStandIns`).
- Saving a changed workflow back: `canvas_source.js` marks the open canvas with the card and the preset it came from (extra
  `anomalous_card`, `anomalous_preset`; the AI's `anomalous_saved` read too; `anomalous_opened`: its values when opened, so an untouched canvas has no bar when its card is saved anew) and loads the rest with the first such canvas.
  `save_back_changes.js`, which tells presets and versions apart too, compares the whole canvas, subgraphs too, with that card (and its preset's values,
  `recipe_actions.js` `workflowWithValues`), without DOM: the changes in `preset_changes.js`' words, where each value sits for
  taking back one alone, and whether a preset can hold them all (values, no nodes or wires). `save_back.js` writes: over the
  card, over a preset, or a preset more. `ui_canvas_save_back.js` owns the bar on the canvas, `ui_save_back_bar.js` draws it
  (`75-save-back.css`), `ui_canvas_dock.js` is the place at the canvas's bottom edge it shares with the saves bar.
  On the workflow's page `page_edits.js` keeps what was changed and not saved in the browser (only the values set, by card and
  preset) and lays it over what is saved, so the page's flow, orange marks and words read the changed values as a preset;
  `ui_page_save_back.js` owns the bar at the page's bottom; `page_try.js` runs the changed values once, from the seeds of the
  newest picture (`tests/page_edits.mjs`). `ui_workflow_compare.js` is the 比一比 page (`75-workflow-compare.css`): sets of values
  side by side from the same seeds, two at a time without their names in `ui_compare_blind.js`; `compare_plan.js` decides, without
  the page, which sets there are, what is written under each, the pairs and who won, and `compare_runs.js` makes the missing
  pictures and remembers in the browser which picture belongs to which values and seeds (`tests/compare_plan.mjs`).
  `off_canvas_runs.js` runs a workflow without the canvas for both and for Home's box: checked first, queued on a graph of its own, followed by its id, its pictures read from ComfyUI's history. On the server
  `api/preset_values.py` puts new values in a preset (the old file to the Recycle Bin first) and keeps the set saved with a card's
  own values in step with an update or a restore, so it never shows up as a preset nobody made.
- `recipe_save.js` saves Workflow Recipes for the canvas save and for an output image's workflow (the gallery's keep menu,
  moving whole workflows kept as materials), laying an image's workflow on a canvas of its own to summarise it.
- `ui_recipe_drop.js` keeps workflow files dropped on the Workflows page as recipes at once (a .json, a picture with its
  workflow, a recipe package's own window), never letting the drop reach the canvas; the recipe keeps the workflow as the
  file has it, the detached graph only gives its settings, so nodes of packs not installed lose nothing.
  `workflow_file_import.js` is, without DOM, what kind a file is, the workflow a .json holds (ComfyUI's, or a recipe
  AMB keeps), the recipe's name and the drop's toast (`tests/workflow_file_import.mjs`).
- `ui_comfy_cards.js` puts ComfyUI's own workflows among AMB's cards, with the switch 全部 / AMB / ComfyUI (style
  `98-comfy-workflows.css`). `comfy_twins.js` (no DOM) says which one is a card as well, listed once under 全部: it has the
  card's name (a copy's number aside) and its parameter signature, now or in one of the versions it kept; or, changed in ComfyUI
  since, the very name and the workflow's own id. `/anomalous/recipes` names those earlier signatures and the id
  (`earlier_signatures`, `workflow_id`, `api/comfy_workflows.py` note_copies, never written to a card) for the cards named like a
  ComfyUI file; a card's first version is never dropped (`_archive_recipe`), so it stays known for the file it began as.
  `ui_comfy_twin.js` says on the versions page that ComfyUI has it too and what was changed there, and puts that in the card. A
  card without a cover shows the newest picture made with its values, else ComfyUI's sketch.
  `ui_comfy_workflows.js` reads their list, opens one, and offers a card's copy to ComfyUI. `comfy_workflows.js` (no DOM) is the
  way to ComfyUI's page: opening a file through its workflow store, so its own save goes back there, and writing a copy through
  `/userdata` with `overwrite=false` (`tests/comfy_workflows.mjs`).
- `comfy_card.js` (no DOM) is such a workflow on the details page without a card: the page's file is `comfy:folder/name.json`
  (`ctx.loose`), its pictures are asked for by its signatures, `recipeDetailFilename` is null. Everything saved from the details
  asks `cardFile` (`ui_recipe_metadata.js`) which card to write to; on such a page that makes the card, once, moves the page's
  unsaved changes to it and says so. New things to save from the details go the same way (`tests/comfy_card.mjs`).
- `api/comfy_workflows.py` only reads, in the asking user's folder without `subgraphs/`: `GET /anomalous/comfy_workflows`, what the
  newest 300 are made of (once until the file changes), with a sketch of their nodes; `GET /anomalous/comfy_workflow?path=`, one
  of them with its signatures.
- `ui_apply_receipt.js` is the receipt of values written to a node from a panel (Current node's parameters) with its Undo. `node_material_actions.js` owns prompt envelope extraction (`extractMaterialPromptEnvelope`) and the node writes shared by those panels and prompt drops.
- `ui_update_guide.js` and `update_guide_data.js` own the non-intrusive update guide modal (accessible via header button `#anomalous-update-notice-btn` and the Help modal; the current guide's ID and steps live in `update_guide_data.js`) with full bilingual localization.
- The rail's Prompts entry is Prompt Studio's page (`ui_prompt_composer.js`); its "Beside the canvas" moves the studio into a drawer by the canvas with the browser folded away, and "Back to the window" returns it. There is no toolbox: the other tools open from their pages (share and import and Model Check on Workflows, the scan on Models, Model Sources as a view of Models, opened from the doctor too, translation in Current node).
- `ui_share.js` is share and import (the Workflows page's ⇅): the canvas workflow as a share
  code in Chinese characters or letters, and one place to paste a code or workflow JSON or drop
  a workflow file, an image, a recipe package or a backup .zip. `ui_recipe_package.js` exports
  a recipe package from a card or the detail's More menu and takes one in as a new card. `share_code.js` is the AMB2 code (lean workflow
  checked by rebuilding it, else the whole workflow; AMB0/AMB1 still open); details in
  `docs/architecture/frontend.md`.
- `model_type_labels.js` is the pure, zero-DOM source of truth for model-group display names,
  default priority order (`typeOrderRank`), group matching (`sameGroup`, `findModelGroup`), and
  group key/order extraction (`modelGroupKey`, `modelGroupOrder`), shared by `ui_model_types.js`,
  `ui_folder_list.js`, `ui_folder_manager.js`, `ai_toolbox_data.js`, `ui_ai_toolbox_sources.js`,
  and `ai_model_pick.js`.
- `ui_model_tabs.js` is the Models page's three tabs (library, Tidy with its count, Sources), which the header shows
  in place of the title, as `ui_workflow_tabs.js` does for Workflows.
- `ui_model_types.js` owns the models page's type bar (a chip per unified model group from
  `api.folder_types`, with its total count across merged paths; the types seldom browsed, `isBrowsedType` in
  `model_type_labels.js`, under one menu button; Scan and Import at the end) and
  `owner.modelScope`, what the grid lists: a whole group (`/anomalous/type_models?group=`), one
  root inside a multi-root group, or one subfolder shown as a crumb. The bars wrap; nothing on them
  slides sideways. `ui_model_type_tools.js` gives that menu its last entry (Model folders, `openSettingsPage(owner, { view: 'folders' })`, whose Back returns to
  the Models page) and a chip's right-click: fold that type away (`ui_folder_manager.js`
  `setFolderShown`, with undo) or open the same page. The bars' small icons come from `scan_icons.js`. The
  grid's cards set `currentType/PathIdx/Subfolder` to their own model's folder (`focusModel`),
  which the editor, the scanner and "add to canvas" read. The page's tab bar heads the grid
  with All models, Tidy (with how many things it found) and Sources inside `role="tablist"`,
  plus the right-aligned Import action outside `role="tablist"` (keeping the type chip row free
  of orphan right-aligned wraps); Import and files dropped on
  the grid open `ui_model_import.js`, the import window (one card per file: type, base model,
  where it goes, warnings, progress); `model_import.js` reads each file's header and asks,
  moves or uploads it, then scans the new files. Under All models sit the type chips and the base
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
  when inferred from the file, "推断", or confirmed not scanned yet via explicit `info_source: ""`
  or `scan_choice: "skip"`, so loading placeholders in `ui_node_model_picker.js` and partial picker
  records in `ai_model_pick.js` never falsely flash "Not scanned"), the details' source line with
  the fields the user set, its links (source link, Civitai) and, for a model Civitai
  does not know, the note on what was read from the file with a box to paste its page's link.
  A model filled in from another site's page reads as "link" and names the site.
- "Fill in from a link" (贴链接补全): `ui_link_fetch.js` is the dialog (paste a ModelScope or
  Civitai model page, Fetch, look, Save; Esc, × and Cancel save nothing; a link to another site
  is kept as the source link only), `ui_link_preview.js` draws what the page says (version,
  fingerprint check with its own tick when the file differs, base model, trigger words, weight
  line, description as text, cover pictures) and what happens to what the user wrote,
  `link_fetch_data.js` asks `/anomalous/link_fetch/*` and sets what starts ticked (their name,
  notes, AI note, cover and source link stay unless ticked). Opened from the scan page's
  unmatched rows (`ui_scan_lists.js` / `ui_scan_page.js`), an unmatched model's note
  (`model_source.js`, `ui_detail.js`) and the editor's "fetch from the link". Styles in
  `styles/77-link-fetch.css`.
- `ui_grid.js` and model-detail modules own model presentation: `ui_grid.js` manages chunked card rendering,
  card placeholder ergonomics (eliminating misleading unclickable text in favor of pure centered icon and status),
  card action buttons (one-click canvas addition with plus icon, model metadata editor, direct precision scanner without wizard modal popups)
  with absolute positioning cascades immune to tooltip target conflicts, vibrant hover affordance,
  safe docked sidebar preservation upon node addition, and multi-type node dispatch; `ui_model_guide.js`
  (the details' trigger words, header words, author settings and needed files); `ui_detail.js`
  coordinates detail display (cover column, then the head from `model_detail_head.js`: back crumb, name, source line,
  Add node / Edit / Folder / Outputs; the foot with the path, Copy and Delete, and Show in folder, in
  `model_location.js`), `ui_model_editor.js` (with `ui_model_editor_sources.js` for the read-only recognized
  Civitai/ModelScope site page and editable user source links, and `ui_lora_words_field.js` for the standalone
  multi-pack tab) owns tabbed metadata editing (fixed cover column with labeled Upload/Gallery buttons; top tabs
  for Basic & notes, Sources & site, and Word packs with live dirty dots and pack counts; Esc or a click
  beside closes at once only while nothing changed, else asks first; closing never writes;
  styles `styles/31-model-info.css`), and
  `model_widget_path.js` puts a model path into a loader's widget. What a model is called: `model_names.js`
  (pure apart from its kept choice) gives the one name rule every page uses, the name AMB keeps (yours, else
  Civitai's) with its version, or the file name while "Show file names" is on, and names a node's value
  from `GET /anomalous/quick_index?scan=1` (bringing card scan state for model pickers), and tells one model in two versions (`versionChange`) so comparisons
  say "Name: v1 → v2" (Current node's parameters, Parameter compare); `ui_model_name_switch.js` draws that
  switch as a tick (Current node card, Parameter compare) or a chip (models page), every page redrawing its
  names on a switch, and `paintModelName` names a model value in place on pages drawn at once (workflow
  cards and details, a parameter set's models, a model's combos' LoRAs). Versions of one model:
  `model_versions.js` (pure) groups the listed files by their Civitai model page (metadata
  `model_id`, never a file name), newest version first, so the grid folds a model into one card;
  `ui_model_versions.js` draws the card's tab that opens the versions side by side, the pins and
  "Open all versions" (the shown version and the open models are kept in this browser), animates
  the cards moving, and draws the details' row of the versions here;
  `ui_civitai_versions.js` lists the page's versions on Civitai when asked, each opened or
  downloaded beside this one (`tests/model_versions.mjs`, styles `styles/49-model-versions.css`). `ui_gallery.js` (cards in
  `ui_gallery_card.js`, filters in `gallery_filter.js` / `ui_gallery_filter.js`, the large view in `ui_gallery_viewer.js`, choosing a model's cover with its own bar and way back to the editor) and `ui_gallery_detail.js` own generated-output browsing and workbench lifecycle,
  with stage interaction in `ui_image_stage.js` and metadata tabs in
  `ui_image_inspector.js`.
- `ui_recipes.js` / `ui_recipe_detail.js` and `ui_notebooks.js`
  own their respective workspace surfaces and persistence flows. `ui_recipes.js` hands the
  Workflows page (its catalog) the recipe services (save, edit, fetch) and opens a recipe by name. `ui_notebooks.js` owns the Combos workspace (filling the page; its list or one combo's editor,
  the Characters page's two views in the same frame,
  under the bar a workflow's details have: Back to the list, Put on canvas and ⋯ with hand to AI and delete, asked once) and combo persistence; `ui_combo_models.js` is the default combo's models (main model
  and LoRAs with their strengths as cards, changed, added or taken out with Undo; a LoRA made for another base model says so); `ui_notebook_editor.js` puts the
  picture beside the note, the prompt and the models, for the default combo and for one with a node structure; no Save, every change saves itself; and
  `notebook_canvas.js` puts a combo on the canvas as a new wired group of nodes (following the pointer, or at a dropped
  card's position; Esc takes a following group off again); it never changes nodes already there. Combos are a rail page. `ui_recipe_detail.js`
  is a workflow's details, built around its values (styles `styles/29-workflow-detail.css`): a bar
  (Back, the name, the models' state, Open, ⋯ edit and export; with a preset chosen Open names it, opens
  the workflow and fills the preset's values), then one row of pages (`renderDetailTabs`): 阅读, 参数, all
  pictures, versions. 阅读, 参数 and the versions share one frame (`ui_recipe_side.js renderFrame`): at the left the
  pictures of the values shown (`ctx.shown`: a preset, a version, or none for the workflow's own), in view while the rest scrolls, the others made with them small under it;
  at the right the view's own part. 阅读 and 参数 have the same preset cards (`ui_preset_cards.js`: the workflow's
  own values, then each preset unlike them, with the newest picture made with it and what it sets
  otherwise in words); the choice stays when the view changes. `preset_changes.js` works those words out
  without DOM (`changesBetween`: the size as one thing, switched nodes, models, values, prompts; never a
  seed), `widget_labels.js` has the plain names of ComfyUI's common values (locales `widgetName_*`).
  `ui_recipe_sets.js` lists the presets and owns their actions (save the canvas, copy, rename, delete).
  `ui_recipe_flow.js` draws the flow small, only its structure, for the values shown: the stages in
  the order they run (base, goes on, enlarge and redraw; a base that edits a loaded picture, draws
  from one wired into its prompts, makes a video from a picture, a sound or a 3D model, by what the
  saves take in; one these
  values do not run dashed, "not run"), the picture nodes after the samplers (a colour match) and
  the saves; over the stages one lane each for the model files, the LoRAs and the control models,
  each a bar over the stages it feeds (`flowLanes`); every box says its key values on its one line
  and its others in its tooltip, models by AMB's names (`model_names.js`, redrawn on the "Show file
  names" switch); what the preset changes from the workflow's own orange, what it leaves unused
  dashed. A click picks a box: the values under the tabs start with only its nodes
  (`ui_recipe_flow_pick.js`: a stage's sampler and what it rests on, inside subgraphs too, a part's
  own nodes; the presets that use an unused box; Show all, or a second click, drops the pick); every
  node's values mark what a preset changed against the workflow's own. `workflow_summary.js` says
  the same flow short: the boxes' one-line values and, where the workflow (or preset) has no notes,
  a sentence or two of what it does in the notes' place (never over notes someone wrote). Common
  nodes go by plain names there, on the finishing boxes and on the node values' titles (`node_labels.js`,
  locales `nodeName_*`; the type stays in the tooltip or pale after it). All of it
  is read from the saved graph alone by `recipe_flow.js` (`readFlow`, `changedNodes`, `touched`):
  subgraphs opened first (`workflow_graph.js`: inner nodes "outer:inner", a box's own values reach
  them as Primitive nodes), samplers and model chains as Current node reads them
  (`workflow_stages.js`), split samplers (SamplerCustomAdvanced with guider, scheduler, sampler pick,
  SplitSigmas) read through those nodes, a value wired in from a Primitive or a ComfyUI Switch set
  to a known side read there and any other left out, each enabled row of a Power Lora Loader a
  LoRA, a video's frames and frame rate where the graph says them (its length in seconds said by `video_length.js`), a hand-written list of
  sigmas as its steps, viewers and logic nodes (compare, switch, batch, loop) never a finishing step
  (`tests/recipe_flow.mjs`, `tests/workflow_parse.mjs`).
  阅读 (`ui_reading_view.js`, its blocks drawn by `ui_reading_blocks.js`) is the workflow's reading view,
  plain blocks (idea, steps, models, key values, the prompts) with nothing to type into; a
  step bound to a stage jumps to 参数 with that stage picked in the flow, models show their covers, AMB
  names and whether this computer has them, key values are read from the values shown (the workflow's
  own or a preset: what it changes stands in orange beside the struck own value). The details open on 阅读 when a reading view is saved, else on
  参数, and 阅读 then shows a draft written from the workflow. 编辑 opens an assembly table
  (`ui_reading_edit.js`: the bar, the two columns, every change, saving it alone): the paper on the
  left draws the blocks as they read with their words typed in place (`ui_reading_paper.js`), the parts
  tray on the right offers what the workflow has as tabs (`ui_reading_tray.js`: models, steps, key
  values by stage without the values that change on every run, pictures, a text block); a part clicked goes where
  it fits best, a part or a grip dragged goes where it is let go (`ui_reading_drag.js`, pointer events,
  the drop worked out from the boxes on the paper). `ui_reading_model_card.js` draws a model the same
  way for reading, the paper and the tray. `reading_view.js` is the view without DOM (the draft, the
  live reads, text made plain, the view tidied), `reading_compose.js` every change the table makes and
  the parts it offers, and `api/reading_view.py` checks and stores it ([recipes.md](recipes.md#reading-view)).
  `ui_reading_ai.js` is the AI's part on the page: ✦ 交给 AI 整理 / 让 AI 润色 beside 编辑 (a task about
  the workflow; the co-pilot opening puts the details away, the AI's panel card opens them on the new page),
  and the bar over the page (an AI's page waiting beside the user's: 看看 AI 写的,
  换上, 不要了; or one an AI wrote: 换回原来的). `ui_ai_panel_reading.js` is the same page's block in the
  AI's panel (saved or waiting, 打开看看); styles in `styles/79-reading-ai.css`.
  `ui_recipe_set_view.js` is one set: Apply to canvas, ✦ hand it to the AI (`workflow / preset`),
  ⇄ (with the workflow's own or the canvas),
  ⋯ (copy as a new set, rename, delete); the cover, notes and tags for the workflow's own
  (`ui_recipe_info.js`, which also holds the name and what the workflow lacks here: models, and node types by
  `missing_nodes.js`, which looks inside subgraphs and group nodes); the workflow's focus
  values (重点参数: `recipe_focus.js` keeps them in the recipe's params and tells comparisons which
  values they are, `ui_recipe_focus.js` draws them with their notes and the ☆ on each node
  value); a preset's changes in full, from what to what; the flow; node values grouped by their first
  sampling stage, followed by models. A picked stage includes its shared nodes. With no stage the list
  stays flat. Pure noise nodes fold away. The parameter view shares the reading paper palette
  (`styles/73-workflow-parameters.css`); narrow flows wrap on the main scroll surface and the pictures go on top. A new
  set is named after the workflow with the next number (`nextSetName`). `ui_recipe_parameters.js`
  holds what the views share: prompt roles (automatic or set by hand; the menu stands as the prompt's
  name in its node's row) and every node's values as a table, the node at the left and its values at the
  right in columns that line up (plain names from `widget_labels.js`, unnamed ones labelled by their node
  type's widgets, `comfyWidgetLabels`; a seed in words, its number only when it stays; a model's name opens
  its details when this computer has it). `ui_value_edit.js` makes a value there, and on the reading page, one to
  change in place, in what its box is in ComfyUI; `ui_value_model.js` is a model's 换一个: AMB's model picker
  (`ui_ai_model_pick.js`) with this computer's models of the box's kind (`recipe_identity.js modelSlotFolders`).
  `ui_preset_models.js` looks up a shown preset's models once, makes model names links to their details
  (`linkModel`) and gives the reading view's models as the preset has them (`presetItem`).
  `prompt_boxes.js` is the one place that finds prompt boxes on the live canvas: a
  multiline STRING input by the node's ComfyUI definition, whatever it is called; its
  role is the box's own name (positive / negative) or else the wiring (outputs followed
  to an input named positive / negative; muted nodes only when there is no other way). What the user marked the box as
  goes before both (`markPrompt`, from the node's right-click menu; kept in `node.properties.anomalous_prompt_roles` as
  `{box name: 'positive' | 'negative' | 'ignored'}`, so in the workflow's file): an ignored box is left out of
  `promptBoxes` like a fed one. A marked box whose way to a sampler is not to be seen is never taken to feed one: it
  is the partner of the one other so, a LoRA's target when none is wired, and two of one side are not filled with one text
  (`tests/prompt_marks.mjs`). It also plans which box takes which text and
  finds a box's opposite-role partner on the same sampler. A box whose text comes by a link is not
  read by a run: `promptBoxes` leaves it out unless asked (`fed`, only to tell what a node is), so nothing writes to
  it, and `promptPlaces` follows the link back to the box the text is written in, through reroutes and nodes that are one text box and
  nothing else. Joined, picked or changed on the way, it gives only the nodes the text is written in
  (`tests/prompt_fed_box.mjs`). `prompt_drop.js` is the
  prompt drag on the canvas: boxes outlined by role, the box under the pointer as the
  target, the text a release writes previewed over it (and its partner), and a hint
  saying what release writes where. `node_material_actions.js`
  extracts prompt envelopes without model file paths and writes them (`fillPrompt`);
  text never crosses roles unless the user picked the box; writes are one undo step.
  Within recipe detail, `ui_recipe_versions.js` owns the versions page (a card per state with its picture, when it came to be and
  what was changed then; the chosen one says what putting it back changes) and restore, `recipe_versions.js` works the states and
  changes out without DOM (`tests/recipe_versions.mjs`),
  `ui_recipe_gallery.js` owns the picture grid (a thumbnail opens the workbench, ⇄ to compare) and the all-pictures view,
  `ui_prompt_meaning.js` (style `100-prompt-meaning.css`) puts a prompt's meaning in the page's language under it, in 阅读 and
  参数: asked for by a press, kept by `api/description_translation.py`, shown by itself the next time (`tests/prompt_meaning.mjs`),
  `ui_recipe_cover.js` changes the cover: 换封面 in the corner of a card's cover, 设为封面 on a picture; the one route
  `/anomalous/set_recipe_gallery_cover` takes a picture of output or the bytes of one of the user's (`tests/test_recipe_cover.py`),
  `ui_recipe_models.js` owns the overview's model list (preview, presence under the saved name,
  note, download page; the missing ones first and marked, each with what was found here and its fix) and the recipe cover; `workflow_model_fix.js`
  finds a missing model's candidate and asks the backend to put a file in (`api/recipe_model_fix.py`),
  `ui_model_fix_panel.js` is the window doing it (docs/architecture/recipes.md, A missing model);
  `api/preset_model_sync.py` keeps the card's presets in step with a fix and a restore, on the slots
  `api/model_slots.py` finds; `ui_preset_stale.js` offers to align presets an older fix left behind,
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
  details in place of the list: missing nodes each into ComfyUI-Manager (`ui_missing_nodes.js`, Model Check's list too: `findManager` first, without it the window stays and says so, then `openManager`), missing models into the
  download dialog, Open on canvas (Open anyway when something is missing), Check again, and a fresh read when a
  download of one of its models finishes (`watchDownloads`). Styles `styles/69-poses-templates.css`.
  A template the AI opens or runs (`open_workflow` / `run_workflow` with "official:<name>") is kept on its task step
  (`official_templates.used`: name, both titles, a line of what it does, the picture; `ai_tasks.results_of`), so
  the co-pilot names it in the user's language and leads to it: `ui_recipe_examples.showOfficialTemplate` opens
  this window on its details. Attribution reads only the versioned bilingual catalog, skips missing or
  malformed metadata, and never inventories models or parses template graphs. `mcp_fill.opening`
  obtains both titles in a single catalog lookup.
  The pose picker: `pose_library.js` holds the pose requests (`/anomalous/poses…`, ComfyUI's own `/upload/image`
  for an imported skeleton PNG staged in temp), reads the canvas's one sampler (its model loader value and the empty latent's size)
  and places the checked block from `POST /anomalous/poses/block` through `mcp_canvas_edit.js`'s add_nodes with a
  plain `recorded` (one Ctrl+Z step, attributed to the user). Rail and Home route to the `poses` shell
  page. `ui_pose_picker.js` owns the window: the grid (search, filters, card drags and right-click menu), the
  editor in the grid's place while one pose is changed, the chosen pose and the drafts. Docked panels stay open on
  placement. The "Use a saved skeleton" way opens the same content in a nested dialog. `ui_pose_bar.js` is the
  column beside the grid (a slim row under the editor): the chosen pose large, Edit, ⋯ (`action_menu.js`: export, picture
  only, delete), and its two uses: into Home's box, or on the canvas with its size, the control model and one line on what
  that button does there. `ui_pose_drawing.js` draws a pose for the cards, the column, the editor and Home: the skeleton, and
  under it the body it stands for (`pose_silhouette.js`, no page: one path per limb from the joints), which no render, save or
  export ever has, and which a switch turns off everywhere at once (`bodySwitch`). `ui_pose_editor.js` owns the
  focused editor: draft history and tools, and leaves the saving to its owner. Its top row, `ui_pose_keep.js`, is the name typed over in
  place, whether it is saved, and the one save button; `pose_keep.js` (no page) is what a save does to which record, used by the
  row and by the column's own Save. Several joints go as one: `ui_pose_parts.js` is the column that chooses a part of the body,
  `ui_pose_group.js` the box round what is chosen (move, turn, size), and `pose_body.js` moves the joints. `pose_build.js` (no page)
  gives people another build, longer legs, a smaller person or a bigger one, the pose kept and hands back on what they lay on;
  the pose says each person's in `build`, as times its own joints, so another build takes the place of it and never adds up.
  `ui_pose_build.js` is its row in the editor and keeps, for this computer, the build AMB's own poses come in: the picker
  dresses what the server lists and gives in it, and a pose used straight from its card then goes as a draft.
  `ui_pose_chips.js` is the row of families over the grid. The changes of a page
  live in the picker until the page is left, also while the library is closed. `pose_use.js` decides what the button does (no page,
  no server): swap the picture of a pose picture already in use, auto-wire, place a control group beside the
  workflow, or the picture alone beside it; it also finds the free spot right of the workflow. `ui_pose_actions.js`
  does it: it rechecks the canvas, asks the server first whether a wire would be refused, places, and says which
  layer takes Esc. Auto-wiring sends the chosen model's catalogue key, which `pose_routes.block` checks against
  the canvas family before `reference_blocks.build` uses it in place of the verified pick. `ui_pose_module.js`
  owns the control model's row and its floating menu (all models when there are a few; else the recent ones, a few of
  this family and `ui_ai_model_pick.js` for the whole list); a pick is remembered at once. `pose_module.js`
  resolves per-family preferences ("image only" included; else the family's first verified model), the loader
  hint and the internal-only shape check. `ui_pose_size.js` holds the window's output size choice (follow the
  canvas, the pose's own framing, a ratio or exact size; one choice per window) with `pose_size.js` doing the
  arithmetic. `ui_pose_models.js` shows which base families have a pose model and opens
  `ui_ai_blocks.js`'s `recommendedModels` for a missing one, from "Get control models". `pose_drop.js`
  uses the material drag surface for a card dropped on blank canvas or on a LoadImage. `mcp_canvas_edit.js`
  checks the workflow and target again after rendering and records one host undo step. `canvas_build.js`
  publishes the rendered filename to the image widget directly. `newNode` of `mcp_canvas_edit.js` makes the nodes the AI, the poses and Tab put on, and leaves a LoadImage room for its picture (growing later would be an undo step of its own). Auto-wiring retains the full graph guard. The gallery and LoadImage menus can collect PNG copies. `ui_pose_stage.js` captures pointer gestures. `ui_pose_view.js` zooms and moves the editor's view (wheel, Space or middle drag, the corner zoom and map) by transforming the stage, so hit tests read its box on screen; dots and limbs keep their screen size through `--amb-pose-zoom`, and the view never touches the pose or output.
  `ui_pose_import.js` handles file drops, paste events inside the library and local previews. `pose_exchange.js` validates
  single-frame BODY-18/25 data, maps it to 18 joints and exports only portable AMB geometry and title. Styles: the window, search bar, grid, cards, stage and buttons in `styles/69-poses-templates.css`; the size panel, the column, the control model's menu, editor, narrow layouts and the smaller windows in `styles/81-pose-views.css`; the editor's zoom, map, size slider's note and compact editing chrome (slim header, toolbar and single-row footer) in `styles/82-pose-zoom.css`; the dock's list (family titles, a line of description) in `styles/83-pose-list.css`.
  `pose_geometry.js` owns projection, visibility and one point moved alone (Pull freely); `pose_body.js` (no page) is how a
  body moves when a joint is dragged, with bone lengths kept, and sets pulled bones right (Even out). `ui_pose_save.js` names an
  imported JSON or PNG record. The library holds depth maps on a second tab and drafts on a third: `ui_control_tabs.js` draws the tabs, "From a picture"
  and what the shield does to an asset read from a covered picture; every other piece takes the tab's `kind` and its words
  (`locales_control.js` kindWords). Reading a pose or a depth map out of a picture: `control_extract.js` asks the server
  (`api/control_extract.py`), compiles a workflow of the user's own off the canvas, polls, and saves the result with the
  picture it came from, so the server keeps that picture's veil; `ui_control_extract.js` is the one flow behind the
  library, the Gallery card menu and the canvas menu (progress line, Cancel, what went wrong, the way to the new asset);
  `ui_extract_way.js` is the window choosing the built-in way or a saved workflow. `control_outputs.js` (no page, no
  server) finds what a pose or depth node on the canvas already gave, so keeping it runs nothing. `control_photos.js`
  remembers, in the page's memory only, the picture behind a pose; `ui_pose_trace.js` lays it (or one the user picks) under
  the figure in the editor, and `ui_pose_stage.js` stageCopy leaves it out of every copy. `pose_people.js` (no page) adds
  and removes whole people, for the People row of `ui_pose_people.js`, and fits them into a picture of another shape; an edit that reaches past the frame a smaller pose lies in makes the whole picture its frame (`inPicture`), except over the photo it was read from, which fits the old one. A skeleton
  on the canvas is taken back by `editPlaced` (`ui_control_extract.js`, the canvas menu) or the library's own button, through
  `placedPose` (`pose_library.js`) and `GET /anomalous/poses/placed`; the change is aimed at that node (`swapAt`, `pose_use.js`). Styles:
  `styles/86-control-library.css`. Drafts: `draft_svg.js` draws an SVG always through an `<img>` (for the server, which
  asks over the bridge as `draw_svg`, with a box for each named part; and for an imported file, laid on white);
  `ui_draft_use.js` is the button on the drafts tab: which ways the canvas's model has, the small choice between them, and
  placing the group. `ui_draft_pick.js` is the window that takes a draft where one goes in, Home's box. `ui_control_pick.js` is the one that takes any kind of control for
  a pose of a character, which only remembers its id. `draftOnto` in `pose_library.js` wires one
  into a graph off the canvas, where the picture begins (`firstSampler`, `canvas_roles.js`), through the same `groupOnto`
  (`mcp_canvas_edit.js`) the canvas uses; `controlOnto` beside it does so for a pose or a depth map, into the picture of its kind in
  use there, else wired with the control model chosen for the base. A draft is neither edited nor sized in the library. `ui_draft_empty.js` is the tab before its first draft: what a
  draft is for (the drawings of `ui_way_pictures.js`) and the ways to one. `ui_stage_connect.js` is the window about Anomalous
  Stage, the separate 3D film set: the sentence with which the user's AI sets it up, and whether a scene has come. A long list goes without
  settings: an AI app files an answer over about 4,000 characters away, and it may not read it.
  `ui_recipe_catalog.js` is the Workflows page: one bar (search, the filter menu with kind and tag,
  the count, grid or list, share and import, save the canvas), the list, the empty page's three-step
  guide (`renderRecipeEmptyGuide`) and the catalog-wide model readiness check
  (`resolveCatalogRecipeReadiness`). `ui_recipe_cards.js` exports `createRecipeCardFace` (the reusable cover with readiness state (`getRecipeReadiness`: a dot, or words when some are missing), 功能模块 for partial workflows, name, steps/sampler/LoRAs/size meta line, and model row; also reused by `web/modules/ui_workflow_pick.js`'s visual workflow card selector in AI starter/preset flows) and `createRecipeCard` adding the shared foot (`asset_card_foot.js`: Open in new canvas, or Append for a partial
  one; ⋯ hand to AI, name and cover, a copy to ComfyUI, export, delete); a press anywhere else or Enter opens the details, a drag opens it on
  the canvas. Opening a workflow on the canvas hides the browser and leaves the Workflows list in place. Its styles are
  `styles/28-workflows.css`. `ui_popup_menu.js` is the small menu under a button they share,
  `ui_recipe_save_dialog.js` is saving the canvas as a workflow (the cover chosen on the left from the canvas,
  the current cover or recent pictures as thumbnails; name, tags, notes and the fingerprint choice on the right;
  the name defaults to the canvas's saved workflow name), `ui_recipe_dialogs.js` the window it stands in, which
  `ui_recipe_edit.js` uses too for changing a card's name, cover, tags and notes (nothing kept before Save), and `ui_recipe_media.js` owns shared cover helpers. Detail sessions synchronize detected model availability back to `owner.recipeRecords` via `syncRecipeReferencesToCatalog`.
- `ui_prompt_composer.js` owns the standalone Prompt Studio drawer (dock side, width, Esc);
  `ui_prompt_workbench.js` fills it: the line over the boxes (`ui_prompt_view.js`: tags or text view, the meanings' language; the
  translation source pill, where the studio stands) and saving a box as a card. `ui_translation_source.js` is that
  pill: which provider translates
  prompts in plain words (in Auto the one that did, a fall back or a failure marked with why) and its menu to
  choose Auto, DeepL, Google Translate (free) or MyMemory (free), with the way to the DeepL key in Settings;
  `translation_provider.js` remembers the choice in this browser and what the last answer said, and
  `translation_service.js` sends it with every translation (`tests/translation_source.mjs`). `ui_prompt_target.js` decides what is edited, the prompt boxes of
  the prompt node last selected on the canvas (with the opposite one on the same sampler), a job sheet frame linked to it (`job_sheet_link.js`: a tab for each
  of its boxes, the draft never shown while the sheet is open, the way back pinned when turned away to a node) or a
  positive / negative draft, follows the selection and the boxes' text, and owns the studio's Undo; `ui_prompt_box_editor.js` is one
  box as tags (select, weight, edit, remove, reorder, drop, type, translate to English) or text.
  `prompt_tags.js` splits and joins a prompt's tags keeping their separators, and
  `prompt_gloss.js` looks up and keeps the tags' meanings in the picked language. `ui_prompt_materials.js` is the
  column of words to add, one list at a time behind three tabs (This model, My prompts, Common; the tab remembered),
  or one row under the boxes where it is narrow, opening over itself what is pressed.
  `ui_prompt_source_deck.js` owns the card lists (three built-in cards, or the saved prompts, drawn as notebook pages: the role
  on the spine, the first tags), search, new-card form,
  library sync and renaming / deleting a saved prompt, saved prompts with a group (their first tag: a job sheet
  frame's, its workflow's name) together under a folding line; `prompt_material_source.js` reads
  saved prompts as cards and saves one, or a job sheet frame's boxes under its workflow's name
  (`tests/prompt_frame_keep.mjs`); `ui_prompt_reference.js` is the reference a
  clicked card opens in, in the cards' place (its tags taken one by one or all, ticks
  on those the box has); `ui_prompt_card_popover.js` owns the card preview (hover
  corridor, pin, Copy / Add / Rename / Delete); `prompt_card_drag.js` lets a card or a box be
  dragged out of the drawer onto a canvas prompt box or empty canvas (through `material_drag.js`
  and `prompt_drop.js`), passing through inside the drawer so the boxes still take it.
  `prompt_composition.js` holds the starter cards, composes a saved plan's text and names and sorts prompts.
- `ui_node_size.js` is the current-node panel's picture size and video length (styles in `styles/76-node-size.css`):
  swap width and height and five common shapes on a node with width and height boxes, and on a node with frames
  its length in seconds, three common lengths and a way back onto the node's step; each choice one write through
  `node_material_actions.js` (one Ctrl+Z step) with the Undo receipt. `canvas_size.js` is its size rules without DOM:
  a box's step read as the front end reads it (step2, else a legacy step over 10 divided by ten), values snapped from
  the minimum and kept in range, a shape about as large on the training sizes when the steps allow.
  `video_length.js` says frames as seconds ("约 2.0 秒（49 帧 · 24fps）", a rate not found said, never guessed) for
  the panel and a workflow's details alike (there only for the frames the flow's video has), owns the frame and rate box names `recipe_flow.js` and `reading_view.js`
  read, and on the canvas finds the frame rate a node's frames reach downstream (`tests/node_size.mjs`).
- `ui_node_prompts.js` is the current-node panel's prompt boxes: their text as the canvas has it (role and name where there
  are several; for a box fed by a link the text and node it comes from), with Edit in Prompt Studio. The studio uses `ui_lifecycle.js` for global listeners, request
  cancellation and resize cleanup. Translation requests go through `translation_service.js`.
- The Combos grid requests `notebooks?summary=1`. Editing and placement read the selected filename before using any saved values.
- `ui_dialog.js` owns the plugin's own alert / confirm / prompt dialogs
  (`anomalousAlert`, `anomalousConfirm`, `anomalousPrompt`), used instead of the
  browser's native ones, all three the same window (`ask`; `.anomalous-dialog-overlay` in
  04-dialogs-materials.css is the dim layer other dialogs use too); an alert can carry a line to copy (`copy`), and `copyText`
  also works on a page served over plain http. `ui_prompt_toast.js` is the short toast (optionally with an
  action, such as Undo after a drop) shared across the plugin.
- `canvas_history.js` asks ComfyUI's Ctrl+Z history for a step after each canvas write
  Anomalous makes (applied values, drops, created or inserted nodes, recipes): ComfyUI
  takes steps on mouse-up and key-up, and a drag-and-drop ends in neither.
- `model_policies.js` mirrors `model_policies.py` for the frontend: which folder
  types a loader widget holds, which are never physically renamed, and which
  need a workflow-carried hash before Model Check recovers them.
- `ui_dom.js` provides the shared DOM builders and `http_json.js` the requests to AMB's server (a refusal throws with
  its `code` and `reason`; `ask` gives it back instead); `material_inspector.js` owns the image
  workbench's metadata and node-parameter rendering; `png_metadata.js` reads the workflow a
  PNG's text chunks carry, in the browser (the gallery detail's fallback).
- `api/first_steps.py` keeps the getting-started list (「起步清单」), AMB's one guide for someone new (AD-041): the steps as
  data, each ticked by what really happened (the card read, a scan, a workflow opened, the experience cards for the models
  here, a picture), whoever did it; which task an AI does it in, and what `begin_task` and `get_situation` tell that AI
  about the step that is next (`for_ai`; nothing for other tasks, no tool of its own). Kept in
  `user/anomalous/first_steps.json`; someone who had scanned with AMB before it existed never sees it unasked
  (`tests/test_first_steps.py`). `first_steps.js` reads and changes it for the page and asks again only after its own
  change, a finished run or a step of the AI on it, and only while a drawing of it is on the page; `ui_first_steps.js`
  draws it: the list with a button per step on Home (`ui_home.js`) and the co-pilot's start (`ui_copilot_home.js`), and one
  line of it over its own task and on the canvas card (`tests/first_steps.mjs`, styles `88-first-steps.css`).
- `model_check.js` checks the open workflow's models (drop-downs naming model files, and
  switched-on Power Lora Loader rows through `lora_nodes.js`) against this computer (Model
  Check's verdicts, no DOM; the feature was called Model Doctor, and code and CSS still
  say "doctor") and puts a found file into its node; `ui_doctor.js`, which lists the missing node types too, is the
  Check page (`19-model-doctor.css` adapts via `@container scanpanel` / `.anomalous-doctor-body` and clears `#anomalous-container.anomalous-docked`) and `ui_doctor_banner.js` the bar over the canvas when an opened workflow
  misses models (refreshing when the language switches; it also owns the check-on-open preference that Settings → Workflows and the
  bar's "Don't show again" set). `model_check_sync.js` keeps the fixes made on the canvas, and `ui_model_sync.js` is the bar and window saving them into saved workflows.
  `model_download.js` finds a missing model's source,
  decides where its file goes (the download settings, `{base}` = its base model's folder),
  follows the downloads and puts each finished file into its nodes (the placement rules
  are `download_places.js`, without imports so they are tested alone); `ui_model_download.js`
  is the page's Download buttons, progress and the dialog that shows and changes where
  each file goes. `file_size.js` says a file's size in KB/MB/GB, without imports: a module low
  in the import graph (the gallery's viewer) takes it from there, not from a page module. `ui_node_assistant.js` owns the current-node panel (the node's name and
  place, LoRA insertion, its sections), `ui_node_model_card.js` is the card of a model the node loads (cover, name, change it,
  its page, the LoRA buttons when it is the node's only model, words, note and works; styles in `styles/92-node-model.css`, a video cover's button in `styles/93-cover-play.css`), `ui_node_model_picker.js` owns native combo
  replacement (its cards are the models page's card face, `ui_grid.js` `modelCardFace`), `ui_node_parameters.js` renders the panel's parameters section (each saved
  set as a card or side-by-side column). Both views share the differences-only preference
  (`anomalous_node_params_only_v2`, on by default). Cards group by workflow, combo or material,
  putting the best matching slot first and folding other nodes under a disclosure.
  `ui_node_param_rows.js` formats concise parameter and model transitions through `model_names.js`, and a saved prompt as its
  words from the first the node's text lacks on, the shared ones faint. A node that is all prompt (its boxes are prompt boxes) gets
  saved prompts instead of values: no table, newest first, with the Prompts page's own among them; `node_prompt_cards.js` (no DOM)
  merges those in and saves the node's prompt there (`tests/node_panel.mjs`).
  `node_parameter_sets.js` merges the sources and derives each conclusion and its actions from the
  same rows. Parameter actions skip models, seeds and missing choices. Explicit model actions write
  only models offered by the node. The applied record tracks the selected action. Closest matches
  require meaningful agreement. Sets saved from the same place (the node's own title,
  its id in this workflow, its prompt's role: `slotRank`) are listed and matched first; it asks `/anomalous/parameter_pictures` for the recent pictures made with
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

Model editor source rows share the effective record with the detail page. A link preview holds verified media object URLs for the selected version and releases them on close, a new lookup or a version change. Size and duration share the current-node receipt and refresh only their own section while the panel is open.
