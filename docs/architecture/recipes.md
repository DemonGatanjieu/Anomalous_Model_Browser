# Workflow Recipes and Parameter Notebooks

Read this document for recipe schemas, cards/detail behavior, package handling,
result galleries, Parameter Notebooks, prompt roles, and the recipe-powered Node
Assistant.

## Recipe packages

A recipe package (配方包) gives one recipe to someone else; a backup (`api/backup.py`) is
for the user's own data and a share code (`share_code.js`) for a workflow alone. Reopened
by the user's decision on 2026-10-07 after round-trip and failure tests.

`POST /anomalous/export_recipe_package` (`api/recipe_packages.py`) returns a .zip named
after the recipe: `recipe.json` (its `source_image` cleared), the cover and the models'
thumbnails as WebP assets (`include_snapshots`, on by default), its versions only with
`include_history`, and `manifest.json` listing every entry with size and SHA-256. The card's
export button and the detail's More menu open `ui_recipe_package.js`.

Importing goes through the Workflows page's ⇅ (`ui_share.js`): a dropped .zip is tried as a
recipe package, else as a backup. `POST /anomalous/import_recipe_package_inspect` checks
entry names, count, sizes, compression ratio, the manifest's checksums, the schema and that
every referenced asset is a WebP and nothing unreferenced is there, then keeps it for ten
minutes under a token. `POST /anomalous/import_recipe_package_commit` always writes a new
recipe: a taken name gets " (2)", nothing is replaced. Assets and versions are moved in
first and the recipe file last; a failure removes this import's own new folders and leaves
no half recipe.

## Keeping a verified model from a picture (AMB-Next)

The workbench keeps successful SHA-256 selections by node ID and widget index for the current
picture. The Keep menu lets the creator use those paths in the new workflow or retain the
original names. When a node stores values both by position and by widget name, the workbench
uses the detached graph's serialized widget order to update the matching name. Both the new
recipe and its initial preset retain the picture's original node fields. The original
PNG, canvas and unselected widgets retain their values. An existing recipe opens directly.
`api/recipe_output.py` compares each selected slot and fingerprint with the PNG at save time.
The host checks the verification receipt, file attributes and ComfyUI folder priority before
writing assets. Verification receipts expire on host restart and stay out of the recipe.

`engine/src/recipe_sources.rs` indexes recipe filename, display name, timestamp and source
picture in `user/amb-next/recipe-sources-v1/`. Each lookup checks the recipe directory and only
reads new or changed JSON files. Unchanged size and modification time reuse the indexed record.
Concurrent image keeps in one host share a check-and-create lock. One existing entry wins,
including on retry. The full gallery list still uses the compatibility endpoint.

## Product and data model

Workspace contains Combos (formerly Prompt Notes) and Workflow Recipes.
Recipe Parameter Notebooks are presented as presets (预设). Internal
notebook route and property names may remain stable for compatibility even when
the user-facing presentation changes.

A Workflow Recipe stores the authoritative serialized graph plus bounded
metadata for browsing and comparison. Summary adapters expose common model,
LoRA, prompt, and sampling semantics; generic bounded widget summaries cover
other nodes, including third-party nodes. Summaries are presentation only. Edit,
apply, structural validation, and detailed values resolve from the contained
serialized workflow by node ID and widget index.

The card API stays lightweight. Full workflow and history payloads are loaded on
demand. A version (the previous full recipe, bounded to 20) is kept only when the workflow or its
default values change (`recipe_store._workflow_changed`: `_version_key`, the workflow without its `extra`, and
the parameter signature), when a missing model is fixed, and as the backup before a restore; a name, tags, notes, a
cover, focus values or the reading view keep none, and a version equal to the newest kept one is not
kept twice. Each carries `_archived` `{ at, kind: workflow | model_fix | restore, fixes, presets }`
(`recipe_store.HISTORY_NOTE`), never part of the card: the history route answers `archived_at` and a
`reason`, the version route and a restore drop it; an older version without one is an earlier save, timed by its file name (`version_<ms>_…`).
Versions the old rule left that repeat the one kept just before (same `_version_key`) are counted by the
history route (`repeats`); `POST /anomalous/recipe_history_tidy` `{ filename }` (this computer only,
allowed in the sandbox) sends them to the Recycle Bin, keeping the first of each run, on the details'
"合并" press only.
The details show each state: the workflow now and every kept version, by when it came to be (the `archived_at`
of the version kept just before it), what was changed then in words and the newest picture made with its
values (`recipe_versions.js`, `ui_recipe_versions.js`); each kept version is read whole once when the page
first shows. A model whose file only moved or was renamed is said as that, not as another model
(`modelChange`, `preset_changes.js`): by the hash of either file, the one that state recorded, else one another
version of the card recorded for it, else that of the file there now (`filesBetween`). Without both hashes a
move is told by the file name, and a rename by Civitai's name for the file here being the old one
(`likelyOneFile`, `site_file` of the quick index): said as likely, never as the same model, and used for
these words only, never to put a file in place. The chosen version's models are looked for here, so its card
says before a restore what it would lack (`backNotes`). Opening one puts it on a new canvas as it was; only a restore changes the card. The structural fingerprint
(`sha256-structural-v2`) is an integrity and version-comparison value, not model identity evidence.

Backend ownership is split by responsibility: `workflow_schema.py` owns graph
validation, fingerprints, signatures and integrity receipts; `recipe_schema.py`
owns recipe/model-reference normalization; `recipe_images.py` owns source images,
covers and output-gallery inspection; `recipe_store.py` owns directory, record and
history I/O. `recipes.py` maps HTTP requests and errors and retains narrow
compatibility exports only. `recipe_packages.py`, `parameters.py`, and materials
import those owners directly rather than reaching through the route facade.

The current persisted recipe schema is v7. Earlier schema steps introduced the
structural fingerprint, explicit model-reference identity records, and optional
recipe-owned preview descriptors; v5 separates model identity from editable
official-origin fields. V6 records whether the saved graph is a partial or
complete recipe. V7 adds bounded recipe-scoped model notes and makes Hash
synchronization across local matching and partial append an explicit invariant.
Normal save/update paths preserve compatible imported
records rather than rebuilding identity from the current machine. An explicit
save-time verification choice may replace missing identity with a freshly
computed SHA-256 for supported model categories.

Recipe model references separate saved identity from current-machine
availability and official origin metadata. Origin refresh is an explicit
enrichment mode. A refresh-only request clones the stored recipe before
enrichment so it cannot be rejected by complete-recipe validation or discard the
workflow. Normal updates preserve imported identity/origin records when the
current machine cannot resolve them.

## Save, edit, and presentation

Save captures the live graph exactly once before opening the dialog; that fixed
snapshot is the graph sent to the backend. The dialog records recipe identity,
notes, tags, and cover/source image. It does not ask users to select presentation
pins or a per-recipe snapshot policy. Existing `params.pinned` values survive an
edit, while new recipes use an empty list.

Before the dialog opens, an advisory check reads only the captured workflow hash
records and cached local metadata. Recognized model references without verified
identity appear as an optional action. The checkbox is off by default; enabling
it computes the exact full-file SHA-256 in a worker thread during persistence.
Foundation components such as VAE and text encoders are included because Model
Doctor requires their hash for automatic recovery and treats size-only evidence
as a manual candidate at most.
Inspection failure never blocks the workflow snapshot from being saved.

The details are built around the recipe's values: a bar (Back, the name, the models'
state, Open, ⋯ edit and export), a row of pages (阅读, 参数, all pictures, versions) and the page
chosen. 阅读, 参数 and the versions have the pictures of the values shown at the left; the first two also the preset cards (the
recipe's own values, then its saved presets whose value signature differs from the recipe's, newest
first). 参数 then shows a set: Apply to canvas, ⇄ (with the recipe's values or the canvas), what it
changes, the flow (its structure, the changes in orange), every node's values, prompts and models; the
recipe's own values have its notes and tags too. Compact cards may ellipsize bounded values while preserving their
full copy value. Detail rows provide visible expand/collapse and copy controls
for long values and prompts; they do not silently truncate authoritative data.

`ui_recipe_detail.js` coordinates the detail session (the view: a set, all pictures or versions)
and the bar; `ui_reading_view.js` the row of pages and 阅读; `ui_recipe_side.js` the pictures at the
left; `ui_preset_cards.js` the preset cards (words from `preset_changes.js`); `ui_recipe_sets.js` the
listed presets and the set actions (save the canvas, rename, delete); `ui_recipe_set_view.js` one
set; `ui_recipe_info.js` the name, notes, tags and
models' state (styles in `styles/29-workflow-detail.css`); `ui_recipe_parameters.js` prompt roles
and raw nodes; `ui_value_edit.js` a value changed in place (another model picked: `ui_value_model.js`), its
bar `ui_page_save_back.js` (styles in `styles/75-save-back.css`); and `ui_recipe_models.js`
lists the models with previews and whether each is here under its saved name. Inline persistence is centralized
in `ui_recipe_metadata.js`, with pure ordering/value helpers in
`ui_recipe_parameter_utils.js`. The catalog shell lives in `ui_recipe_catalog.js`,
cards in `ui_recipe_cards.js` with the foot the Combos cards share (`asset_card_foot.js`; styles in
`styles/28-workflows.css`; the ⋯ and filter menus are `ui_popup_menu.js`), the save dialog in `ui_recipe_save_dialog.js`, the
window for a card's name and cover in `ui_recipe_edit.js`, both in the frame of `ui_recipe_dialogs.js`, and shared cover helpers in
`ui_recipe_media.js`.
`ui_recipe_versions.js` owns the versions page (its states and changes from `recipe_versions.js`) and restore, while
`ui_recipe_gallery.js` owns result rendering and opens `ui_gallery_detail.js`
directly for image inspection. Shared detail DOM/copy primitives live in
`ui_recipe_detail_dom.js`; the subviews return refresh/finish decisions through
callbacks instead of redrawing one another.

Model names in compact recipe presentation use a basename or official model
name, never a full filesystem path; the saved path is a secondary line and the
detail shows no hashes (Model Check shows that evidence). A preview or exact path can locate current-machine presentation
only after the reference is already understood; it cannot establish identity.

The recipe detail replaces only a model this computer lacks, and only on the person's press (A missing
model, below); a model it has is never replaced there. Opening the workflow hands a missing one to
Model Check (model-resolution.md), which finds renamed or moved files on the canvas; its sync or saving
the recipe again keeps the change, with the previous version archived.
Model-reference `user_note` is recipe-scoped presentation metadata and never
match evidence.

Recipe-owned model preview snapshots are bounded, content-addressed WebP files
below `.assets/<recipe-stem>/`. They are at most 320 px or 96 KiB each, limited
to 12 images and 1.25 MiB per save/update. Static local preview files are
accepted; original videos are never packaged, though a bound local video may
contribute a bounded first-frame thumbnail. Deleting a recipe removes only its
contained assets after the recipe file is deleted. History may share an asset
ID.

## Canvas actions

Recipe cards and details expose a scope-aware canvas action. A live graph with
an active output node and no unconnected required inputs is saved as a complete
recipe and opens as a new workflow canvas. A graph without an output node or
with required connection boundaries is saved as a partial recipe and appends to
the current canvas. Append clones saved nodes, assigns collision-free IDs,
remaps links, places/selects the inserted content, treats groups as first-class
items, remaps node-scoped model Hash records, and rolls back nodes/groups/Hash
records together on failure. Legacy recipes without
scope metadata are complete recipes because earlier releases only documented
and captured complete workflows.

Structural editing is separate from composition. It may load a recipe into a new
canvas after explicit confirmation and saves back through the full-recipe update
path. It is not presented as an ambiguous “Open to canvas” recipe action.

All list/detail actions await the shared transaction before reporting success or
restoring controls. A failure must leave the button usable and the host graph in
its prior state.

## Result galleries

Recipe result discovery uses `sha256-node-types-v1`: the sorted node class
composition and count. It intentionally ignores seeds, prompts, model values,
and other parameters, so ordinary generation variations can match. This is
separate from the structural integrity fingerprint.

Opening detail scans at most the newest 200 PNG files below the ComfyUI output
directory and reads only bounded embedded `workflow` or API `prompt` metadata.
There is no persistent output index or background polling. A chosen result may
become the recipe-owned compressed cover; its original output path remains a
local convenience reference rather than package content or identity evidence.

The main output Gallery performs its page-one scan when opened and exposes a
manual Refresh action. It does not poll in the background and preserves scroll
position across manual refresh.

## Parameter Notebooks

Parameter Notebooks are immutable generation-value snapshots owned by a recipe.
Saving or updating a recipe creates a new snapshot, equal to the recipe's own values, so
the details leave it out of the list. The details are a two-pane browser: the left pane selects a notebook and the right pane
prominently identifies the active name and timestamp. Selection requests carry a
token so an older gallery response cannot overwrite a newer selection. Parameter
result matching uses the separate `sha256-params-v2` signature: node types and their saved values, a run's seeds left out;
those of the subgraphs the workflow uses count too, each subgraph once (`_used_nodes`), beside what its box holds.

What a seed is, one rule (`_volatile_widget_indexes`, `workflow_schema.py`; `isVolatileWidget`, `node_material_actions.js`,
for live widgets): KSampler's and KSamplerAdvanced's own place, a number with ComfyUI's after-run choice beside it in any
node, a number named seed (by `widgets_values_named`, which ComfyUI writes beside the values, else by the inputs when they
name them all: a picture's workflow keeps only the wired ones), and the first number of a seed node
(rgthree's Seed drops the after-run choice). A Primitive's number set to `fixed` is a chosen value, as widths and steps
are kept there. v1 knew the two samplers only and read no subgraph; for workflows of those without one, v1 and v2 give the same value. A signature an
earlier rule gave is worked out again as a card, version or preset is given to the page (`_with_current_signature`, a
fraction of a millisecond) and the file is not rewritten; pictures' signatures are never stored.

A preset is put on a workflow level by level, the workflow's own nodes, then those of each subgraph it uses
(`assertRecipeSkeleton`, `recipe_actions.js`), and is compared with it the same way (`save_back_changes.js` `valueChanges`).
A value shown on a subgraph's box is the box's own and wins over the one inside, as in ComfyUI.

“New parameter note” clones the selected recipe/snapshot into an editable draft
and saves a new immutable snapshot. Rename uses the dedicated parameter endpoint
and atomic persistence. Delete accepts only the validated notebook filename,
invalidates in-flight requests, reloads the list, and selects the newest remaining
note when necessary. The recipe's current baseline is not a deletable stored row.

Runtime-volatile values such as sampler seeds remain visible by field name but
their values are excluded from summaries, copying, editing, matching, and apply.
The serialized workflow retains the slots for compatibility.

“Read current and create” and “Apply to current workflow” share a skeleton
preflight. Every saved node must match a local node by type and shape, preferring
stable ID/title evidence; extra local nodes are allowed. Read-current refuses to
create a draft if the skeleton is incomplete. Apply validates all widget slots
before mutation, resolves serialized records to live nodes, invokes ComfyUI
callbacks, and rolls values back if a callback fails.

The Node Assistant queries bounded notebook presets by selected node type. Its
cache is invalidated by save/delete and bypassed by an explicit refresh. Applying
a preset is a single-node transaction; it does not apply the full workflow.

## Prompt roles

Automatic prompt roles are conservative. `recipe_parser.js` traces backward
from allowlisted official sampler/Guider conditioning inputs through allowlisted
conditioning pass-through nodes to native `CLIPTextEncode` nodes. Unknown
third-party nodes are opaque; titles, type-name guesses, prompt content, and a
default-positive rule are not semantic evidence.

Saved role metadata joins to assistant records by string-safe node ID. Legacy
recipes may recover a role only from an exact, unambiguous full prompt value in
the saved positive/negative arrays. The same value in both arrays remains
unknown.

Manual overrides live in `params.promptRoleOverrides`, keyed by string-safe node
ID and guarded by saved node type. Values are `positive`, `negative`, `both`,
`ignored`, or `unknown`. An override wins over automatic/legacy metadata; removing
it restores the saved automatic result. Updates retain it only while ID and type
still match.

## Focus values

A workflow's focus values (重点参数) live in `params.focusParams`: at most 12
`{ node, type, widget, note }`, all strings (node ID, saved node type, widget
name, a note of at most 120 characters). `api/recipe_schema.py` refuses any other
shape and drops repeats. A star or a note saves them alone through
`POST /anomalous/recipe_focus` (`api/recipes.py`, from this computer only): the
recipe file is read (up to its size limit), only `focusParams` changes, and no
version is kept, unlike a recipe update. They are shown, compared and kept only while a node of
that ID and type is still in the workflow (`recipe_focus.js focusEntries`); an
update from the canvas keeps the ones still true. Its parameter sets, the canvas
it opens and its pictures share the node IDs, so comparisons among them
(`compareParams`' `isKey(type, widget, bId, aId)`) list the focus values first
with the starred key parameters, which hold for every workflow instead.

## Reading view

A workflow's reading view (阅读视图) lives in the recipe as `reading_view`: `{ version: 1, blocks }`,
at most 12 blocks one under another, no coordinates, plain text and references only, never markup:

| block | fields | limits |
| --- | --- | --- |
| `idea` | `title`, `text` (line breaks kept) | 80, 1200 |
| `flow` | `title`, `steps: [{ title, text, stage }]`; `stage` a sampler's or finishing node's id, or "" | 1-8 steps; 40, 200 |
| `models` | `title`, `items: [{ node, value, why }]`; `value` the saved model value | 1-8; why 300 |
| `params` | `title`, `items: [{ node, widget, note }]`; the value is read live, never stored | 1-6; note 200 |
| `pictures` | `title`, `items: [{ filename, subfolder, caption }]` in ComfyUI's output folder | 1-2; caption 120 |

`api/reading_view.py` refuses the whole view for anything else: an unknown block, key or version,
a value of the wrong kind or too long, a node id that is not one, text that reads as markup or a
script (`<tag`, `&entity;`, `javascript:`, an `onclick=`; a plain "<" stays) or holds a control or
direction character, a picture outside the output folder. Repeated items are dropped. A recipe save
or update takes one when it sends one (`reading_view: null` takes it away) and an update that does
not mention it keeps the one saved (an older page, a version restored from before one), so old files
need nothing. `POST /anomalous/recipe_reading_view` `{ filename, reading_view }` writes it alone
(from this computer only, allowed in the sandbox): only `reading_view` changes and no version is
kept, as with focus values. Packages carry it with the recipe; a picture not on the receiving
computer is said so.

An AI writes it too, with no MCP tool of its own (still 52). `read_guide(topic='reading_view')` gives it
the rules (plain words, why each step and model, 4-6 values worth changing, no node ids or machine words)
and the blocks; with `workflow=its name` it gives that workflow's material (`api/reading_view_material.py`:
notes, route, stages with their sampler ids, models and every node's named values, the page saved now and
who wrote it), in parts that fit an answer. The AI saves it with `show_panel`, a block
`{type: 'reading_view', workflow, view}` (`api/reading_view_ai.py` take_blocks): checked whole by the same
rules (and the panel's other blocks) before anything is written, then saved over a draft or a page an AI
wrote, keeping the page from before any AI under `reading_view_ai.previous`; over a page the user saved it
is not written but kept under `reading_view_ai.proposal` until they take it or drop it. The panel keeps
`{type, workflow, filename, outcome}` (saved | waiting); update_panel takes no such block. The same route
`{filename, ai: accept | drop | undo}` takes the user's word: accept (their page kept as the one to go back
to), drop, undo (back to the page from before the AI's, a draft when none). The user's own save
(`{filename, reading_view}`) makes the page theirs and keeps only what waits; a card update keeps
`reading_view_ai` while the page is unchanged. Every write is in the activity log: `recipe_reading` (the
route), `recipe_reading_ai` and `recipe_reading_ai_wait` (an AI's). A task started from the page has
`about: [{type: 'reading_view', name}]`; begin_task tells the AI to read the material first.

Blocks of one kind may come more than once (a note between the steps and the pictures, models in
two groups), in any order; the editor (`reading_compose.js`) keeps every limit as it changes the
copy, and `tests/fixtures/reading_view_composed.json`, made by `tests/reading_compose.mjs` with
the editor's own changes, is read back unchanged by `tests/test_reading_view.py`.

The page (`ui_reading_view.js`, `ui_reading_blocks.js`, `ui_reading_edit.js`) never stores what it can read: model names,
covers and availability come from the recipe's model references (`reading_view.js referenceFor`,
`modelState`), key values from the workflow or preset shown, and a step whose stage is gone is
drawn without its link. Without a saved view the draft (`draftReadingView`) is written from
`recipe_flow.js` readFlow: the name and notes or the flow summary, a step per running stage bound
to its sampler and one for the finishing nodes, the models the stages are fed, the focus values
then the stages' steps, CFG or guidance, sampler, redraw, enlargement and a video's frames and
frame rate, and the picture the workflow was kept from. The page draws a view's pictures in the frame's
left column and adds the workflow's prompts itself, so neither needs a block of its own.

## A missing model, fixed in the card

A card's models are one list (`recipe_identity.js deriveRecipeModelReferences`): the references it
saved, then every other model file its nodes name, inside subgraphs too. Single-file loaders of other
folders are known by type in both `LOADER_SPECS` (front end and `api/recipe_schema.py`): ComfyUI's
`ModelPatchLoader` (model_patches, where the Anima LLLite tile model is loaded through
`AnimaLLLiteApply`), `UpscaleModelLoader`, `StyleModelLoader`, and `AnimaLLLiteApply_sdscripts`
reading the controlnet folder. A value no table knows takes the folders `model_policies.js` infers,
or none, and is then looked up in every folder (`referenceFolderTypes` null), never in a guessed one.
The details bar, the reading view's model cards and the values page's model list read the state
from these same objects, so they cannot disagree; presence is asked 16 at a time
(`ui_recipe_models.js loadCurrentPreviews`, the route answers at most 16 per request).

For a missing one, `workflow_model_fix.js findCandidates` asks the hash route as Model Check does: the
file with the recorded hash (`via: 'hash'`, the same file), else the one file of the recorded size
(`'size'`, `'name-size'`), a contradiction left out. In the model list the very same file (`'hash'`) goes in
with one press (`useFoundModel`), the same request as the window's. Clicking a missing model's cover or state, in the
reading view or the model list, opens `ui_model_fix_panel.js`: the saved value, node, size and hash
recorded, the download page, the candidate with "Use it and save to the workflow", and a list of the
files ComfyUI lists in its folders (its own `/models/{folder}` route), the same name first, to pick by
hand. `POST /anomalous/recipe_model_fix` `{ filename, fixes: [{ from, to, folders }] }`
(`api/recipe_model_fix.py`, this computer only, allowed in the sandbox) takes only a `to` ComfyUI lists
in one of `folders` (every folder when empty; an old name such as `unet` is the folder ComfyUI keeps it under), keeps the card in its version history first, then swaps
the value in every node (subgraphs, Power Lora Loader rows), the saved values except focus notes, the
hash records (re-keyed; replaced by the new file's hash and size unless it is the same file), the
reading view's models and the references (each keeps its note). It refuses a `from` ComfyUI lists:
only a file this computer lacks is fixed here. The page then opens again where it was.

The card's presets follow (`api/preset_model_sync.py`): a preset whose node of the same scope and id
holds the dead file in the same slot (`api/model_slots.py`: widget index, a Power Lora Loader row its
own) gets the new file there, its hash records, summary and references renamed, its
`parameter_signature` computed again, so the preset saved with the card's own values stays hidden
(`listedSets`). A preset holding another model in that slot keeps it. The changes are noted in the
version kept before the fix (`_archived.presets`); restoring that version puts each slot still on the
new file back, and the backup kept before the restore notes the reverse. A card fixed before presets
followed can still have presets on the dead file: `POST /anomalous/recipe_stale_presets` `{ filename,
align }` names those where the card now holds a listed file in the same slot and once held the
preset's (a kept version) or recorded the same hash for both. Listed means in that node's own
drop-downs, as ComfyUI's node definition offers them (another pack's or an unknown node: any folder): a
file of the same name in a folder the node never reads (a model patch beside an LLLite control model)
leaves the preset on a dead file all the same. Likewise a fix refuses a `from` only when one of its
`folders` lists it. The details offer "一起改好"
(`ui_preset_stale.js`), and only on that press are they aligned. Combos are other files and stay as
they were.

Model Check's fixes on the canvas (`model_check_sync.js`: one fix, Put in all, a put-back, a pick by
hand) are kept while the node still holds the file; the Check page shows a quiet bar and the canvas
bar a button, never a question after each fix. Its window (`ui_model_sync.js`) lists the card the
canvas came from (`extra.anomalous_card`, set by Put on canvas, or the AI's `anomalous_saved`), ticked,
and the other cards naming the same old file (`POST /anomalous/recipe_model_users`), unticked; a card
whose recorded hash for the old file differs from the file put in cannot be ticked. Each ticked card
is fixed by the same route, its old state in its history.

## Recipe-to-model navigation

Opening a resolved local model from Recipe Overview keeps the outer browser open
and temporarily replaces all main content surfaces with model detail. A compact
return token retains the recipe payload, active tab, scroll position, and prior
Workspace return state.

Model-detail Back, or reopening Workspace and selecting Workflow Recipes,
consumes that token and reconstructs the exact recipe detail. Navigating directly
to another main panel or closing Workspace abandons the transition and clears
stale media/DOM/return state. Opening Workspace during the transition must not
overwrite the earlier outer-panel return state.

Workflow Recipes and recipe-powered Assistant parameter presets were beta
surfaces until v1.60.0, the first release not marked beta (2026-10-09). Localized
notices identify their data directories and distinguish single-node preset apply
from full-skeleton Parameter Notebook apply.
