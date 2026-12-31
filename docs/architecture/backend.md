# Backend Architecture

### Civitai model tags / C 站模型标签

A fresh online scan reuses the model description response. Both scanning and confirmed Civitai link imports keep normalized page labels in `model.tags` in the scan record. The model metadata reader also accepts legacy top-level `tags` and exposes `civitai_tags` to the local model UI. An offline lookup never fills missing labels from the network.

主动联网扫描和链接补全复用模型主页数据。标签与触发词、图片分级及用户标签分开。旧记录可读取已有标签，重新联网扫描时补齐。主页请求失败时保留同一模型已有的标签。

### Local media marks / 本地媒体标记

Confirmed source ratings of newly chosen covers live separately in `media-covers.sqlite`. A manual mark takes priority. Resetting it restores that exact example's rating. On an old unverified cover a safe model alone cannot authorize display in presentation mode.
从图库或站点选封面时，记录实际保存的那张图的分级。手动标记优先，恢复自动判断时可回到来源分级。旧封面来源不明时，模型安全不能证明图片安全。

`POST /anomalous/media_marks/read` resolves up to 128 output or cover references. Only the local mutation route `POST /anomalous/media_marks` updates ratings and tags in a single transaction (up to 500 stamped files). The sandbox owns its own copy of `anomalous/media-marks.sqlite`. No MCP fields are added.
模型与图库按文件版本读取分级，替换后旧标记失效。用户标记独立保存，清理索引不会删除标记。PG-13 和 R 为敏感，只有 X 与 XXX 为 R18+。

Read this document for changes to `api/`, `scraper.py`, model files and sidecars,
recipe persistence, or filesystem-facing routes.

### Gallery search / 图库筛选

`modelFiles` and `loraFiles` accept up to 32 relative file names each. The worker compares normalized paths against existing PNG facts and accepts stems for extensionless parameters. These strings never open files. Each group combines picked files and typed substrings as alternatives. Both groups must match when present.

`modelFiles` 与 `loraFiles` 各可选 32 个。后台复用已有 PNG 索引，统一分隔符和大小写后按相对路径匹配。只记录短名的参数也可以按不含扩展名的名称匹配。筛选值只用于比较，不用于打开文件。同组内点选与手填满足任一即可，底模和 LoRA 两组之间同时满足。

`modelTags` joins full SHA-256 values in PNG `workflow.extra.anomalous_hashes` against the same local record that supplies the tags. The gallery stores only the digests with its other file facts. The resolution index keys tag evidence by model and sidecar version. The hash join is retained for compatibility. The model grid counts local tags directly. No match is inferred from names, partial hashes or a conflicting link.

底层保留按完整哈希关联 C 站资料的兼容接口，图库标签界面不再使用。搜索时只查本地记录，文件同名、短哈希和已知冲突链接不作为证据。模型或资料更新会使对应缓存失效。旧图片索引在首次标签查询时按需补充哈希。

`api/rating_rules.py` keeps `gallery` and `models` in one `anomalous/content-rules/rules.json` under the active sandbox home. A legacy file or restored backup becomes Gallery settings in memory. The next save writes both scopes. Local-only `POST /anomalous/rating_rules` returns both configs and built-ins with a shared revision. A write supplies `scope`, `config` and `revision`. Either edit invalidates old queries. `POST /anomalous/gallery_tags` and `GET /anomalous/media_veils/tags?scope=models` offer local UI suggestions only. Rules and manual veils are backed up. Counts and rule data stay outside AI and MCP.

图库与遮罩共用分级引擎。人工标记最高。模型封面依次看来源记录、C 站分级、完整的 C 站标签，最后为未分级。封面若仍是扫描保存的那张（对得上记下的指纹，或与留存的 C 站封面相同），只看那张示例自己的分级：标为安全就算 SFW，但模型本身是红站（模型 nsfw 为真或模型级高于 PG）时至少算敏感。版本级汇总了全部示例，不用来判断红站。别的封面看旁边有没有 ComfyUI-Lora-Manager 的 `<模型名>.metadata.json`：只读，`preview_url` 的文件名就是这张封面时，按 `preview_nsfw_level` 定级（0 算未分级，红站模型至少敏感；标为安全、但图比记录新的不信，可能换过图）。都没有的，认不出或已换过的封面算未分级，不再拿别的示例图或模型标签去猜，由你自己标；只有扫描存的那张、C 站又没给分级时，才按模型的 C 站标签匹配。从图库设为封面时，记下那张图在图库里的分级，含手动标记和按正向提示词判出的结果。分级结果带一个只给页面看的原因（手动、来自图库、封面自己的示例、Lora-Manager 的记录、红站、模型标签词、提示词词），不进入 AI 任务上下文。图库列表的显示等级含「自定义」，请求带上敏感、R18+、未分级各自的显示、模糊或隐藏；隐藏未分级时，没标过的 PNG 先按提示词判过再决定去留。只有图库输出 PNG 进入正向提示词索引，排除负向、常见否定前缀和断开的文本节点。两侧同时命中两档时均取 R18+，规则不推断 SFW。旧规则和旧备份归入图库，首次保存才写入双份结构。沙盒分别保存，任一侧修改都更新共同版本。

`POST /anomalous/gallery_search` takes the existing media, hidden formats, kept state and terms, plus typed filters and display mode. Its opaque cursor pins pagination. A progress response resumes the next bounded batch on demand. The original GET and MCP listing stay separate. Dimensions and model/sampler names live in the disposable `anomalous/cache/gallery-fields-v1.sqlite`. Normalized deduplicated positive terms share the compressed file facts. Raw prompts remain in bounded process memory. Existing rows upgrade lazily by file stamp. 旧索引按需补入归一化标签，改规则不重读 PNG。

按条件先筛再分页。修改时间取文件 mtime，本地日期的结束边界为次日零点。尺寸、模型及采样器按文件版本增量缓存。正负向提示词按连线区分，缺失字段不命中。筛选不进行像素解码。停止请求后，后台不再继续扫描。

## Official template availability

The optional official bundles are read only. Indexed names identify workflows and manifest-listed thumbnails. Dependency summaries are retained by graph mtime and size. Each request shares ComfyUI's directory-mtime filename cache across matching templates. The check follows model choices exposed on each subgraph instance and values wired from primitive widgets into loaders. It compares relative filenames inside their model categories. Opening an official template uses the existing recipe_full canvas reader with a reserved `official:` prefix. list_workflows lists only ready templates, and adds `not_ready` (how many other free ones match, what a few of them lack) so an AI can say what is missing. Model Doctor retains ownership of lookup, confirmation and download.

## Pose storage and rendering

GET `/anomalous/poses/detail?id=…` returns BODY-18 points, per-person hidden indices, framing (size, scale, flip and offsets) and a content revision for editable user JSON. PNG detail has an aspect ratio only, never a path. The save endpoint creates by default. Only a matching JSON revision allows atomic replacement under the store and pose locks, preserving metadata. A stale save returns 409. The list, `GET /anomalous/poses`, gives every pose that has joints its `figure` (points, hidden joints and framing), so the page draws the cards itself; pictures and depth maps keep their previews. Render and block accept a validated in-memory draft whose points and visibility participate in the image key.

The user's poses are single PNG or JSON records under `sandbox.home(user_dir)/anomalous/poses`. A collision returns 409. Deletion recycles the file. Previews are bounded, memory-only and versioned by the source. Rendering creates an atomic PNG under ComfyUI input and is disabled in the sandbox. A rendered skeleton carries in its PNG text (`amb_placed_pose`) the joints, framing and the entry it came from; `GET /anomalous/poses/placed?image=` takes the name of such a picture (`amb_pose_…png` in the input folder, nothing else) and gives back an editable pose, checked like a posted one. One made before this has no such text: its joints are read from the colours of the drawing when the figures stand clear of each other. Nothing is written. A pose may carry `build`, one `{leg, shoulders, hips}` or null per person: the joints already have it, the numbers (.5 to 2) only let the page change it again; the server checks and keeps them. The new skeleton of the page is `blank`, in the detail endpoint only, in no list and unknown to the AI. The HTTP mutations use the shared local guard. The MCP block uses the same renderer. `POST /anomalous/poses/block` is the page's way to the same block: it takes the canvas model's loader value (or a base name), checks the family, node packs and pose models with `reference_blocks.build` before it renders, and answers 409 with a `reason` code (`unknown_base`, `missing_model`, `blocked`) and the family when the canvas cannot take it.

### Detached pose controls

The local page sends `POST /anomalous/poses/module` with `list:true` and an optional loader choice for a family hint. Results contain dropdown values and opaque selection keys, never filesystem roots. Known pose controls use size and SHA-256. A file suggested by name alone needs an explicit first choice and never participates in verified auto-wiring. Placement sends a key with the normal pose render arguments. The server checks the installed dropdown again before rendering. It takes the preset defaults, removes sampler and decoder references and emits only internal links. Union adds an OpenPose selector. Anima requires its LLLite node. The existing block disable switch and mutation guards apply.

### AI pose edits

`get_toolbox(skill="poses")` supplies the action vocabulary only on demand. `get_toolbox(skill="poses:<name or ID>")` searches bilingual titles, descriptions and IDs before truncation. Exact names come first. Personal entries follow most recent file modification order. Private requests search only the built-in table and never enumerate the personal folder. The existing `add_nodes` takes `pose_id` plus a strictly validated `pose_options` object. One-based `person` selects a single BODY-18 figure, defaulting to the first. A mirrored figure exchanges anatomical sides before adjustment. Rotations and two-link reach operate in the source aspect ratio. Missing joints are refused. An unreachable target is shortened or the out-of-frame action is skipped and listed in `limited`. No points or file paths are required from the AI.

- `to="block"` preserves the existing model and sampler checks. `to="image"` creates a LoadImage, or updates the image of the specified `node_id` without changing wires. Both follow the task's canvas permissions, tab and activity history.
- `to="save"` is a library request. `action_catalog.for_call` assigns the internal timeline label `pose_save`. This label is never registered as an MCP tool. The files policy can forbid the request. Otherwise the only approval is the preview in AMB, including under automatic approval. The bridge keeps the preview in memory until a local page claims it. Only an explicit positive reply can create a randomly named JSON copy. Timeout and dismissal never write. The server rechecks privacy, file policy and sandbox state before publication. No input image, graph mutation, workflow tab or canvas activity is created.
- Private tasks get only built-in IDs and cannot resolve or save personal poses. The HTTP library remains available to the person using the UI.

## Runtime and route boundary

`__init__.py` exposes the frontend directory and imports the modular route
package. `api/__init__.py` registers `aiohttp` routes, all prefixed with
`/anomalous/`. Changes to Python modules require a full ComfyUI restart; a
frontend reload alone does not replace registered handlers or module state.
Route registration uses explicit module references, so moving a handler between
modules cannot silently drop, duplicate, or rename an endpoint.

The backend owns filesystem authority. A browser-supplied path, filename,
category, output reference, recipe asset, or archive member is untrusted until
validated. Use the shared helpers in `api/path_utils.py` (also re-exported by the
small `api/utils.py` compatibility facade):

- `resolve_folder_subdir()` for configured model-folder boundaries;
- `resolve_within()` for containment below an owned root;
- `require_filename()` for single-file identifiers (never `.` or `..`);
- `model_file_within()` / `model_reference_within()` for a model file in a resolved folder.

A model file can be a link: on a cloud server (AutoDL) every model in the models folder links
into the platform's shared, read-only model disk, under a name like `6b4679…` without an
extension. Resolving the file would leave the models folder and lose its covers and info, which
are written beside the link. The directory part follows the model-tree rules below.
`model_file_within` joins a validated directory with a bare model filename, `get_metadata` reads the sidecars beside the path it is
given (`abspath`, not `realpath`), and edits, renames and deletes act on the link, never on the
disk behind it. Only when a link has no info beside it are the info files beside the file it
links to read (`_info_base`): another tool (A1111's Civitai Helper) may have left them there. Nothing in the plugin writes into a model file. Tidy's moves and the
import's `move_into` tell a rename from a copy by where the link is (`lstat`), so moving a
linked model renames the link instead of copying the model disk's file onto the server.

Model directory mounts are local filesystem configuration. `model_tree.py` starts from
a ComfyUI root and checks directory components and ancestor identities. A directory
symlink or junction can mount a separate local model directory. A second escape from
that mount, a cycle, an ancestor or volume-root redirect, and a linked `.amb` are refused.
Registered volume roots remain valid. Relative locators retain link names for ComfyUI,
scan reports and MCP. In-place Windows reparse points are allowed only inside the
current boundary. Unknown name surrogates and redirects into the Windows system
directory are rejected. The tree and direct folder requests require at least one
model in the accessible subtree of an external folder. Empty branches, cycles,
second mounts and hidden sidecars cannot supply that model.

After the caller validates the destination, `file_creation.py` resolves the existing
parent on Windows before creating files or directories. The final filename stays
unresolved for exclusive creation. Temporary files and directories stay on the
destination volume. A real collision permits up to eight attempts in total. If
the filesystem reports a collision for a missing entry, creation fails immediately.
Exact names such as scan markers are claimed once.

Subfolder scans pass the registered root to the worker so counting and scanning
rebuild the same ancestor checks as a full walk. Only a target already across an
external link gets `--scoped`. Backup enumeration and cached Model Check directory
membership apply the same directory checks. Cover reads check the exact sibling
model instead of scanning descendants. Only a model's Civitai backup may be served
from its real `.amb` directory. Metadata writes never search for another file.
The general `resolve_within` boundary still applies to imports, downloads and other files.

Never rely only on `..` rejection. Absolute Windows paths, UNC paths, alternate
separators, device paths, and symlinks can bypass naïve string checks. Media
routes also enforce an explicit extension allowlist.

Use ComfyUI's ordered registry after it loads YAML. A physical folder inherits its
canonical type's default, with a drive name for bare volumes. On upgrade, old custom
disk rows for enabled types are restored once and marked `registered_root_defaults`.
Earlier rows did not distinguish intentional hiding from a saved default. Later
settings take precedence. `type_models?type=…&all_roots=1` lists every registered
path for a combo slot. `find_model` accepts an optional comma-separated `folder_types`
hint. Exact node values resolve in registration order. Quick-index identities include
the root index. `root_label` carries a short source label for display and filtering.

Configured model scope, grouping mode, and display ordering belong to one hub,
`api.folder_types` (`get_active_model_groups()` / `get_active_model_roots()`).
Category (`abstract`) mode merges legacy ComfyUI aliases (`unet` → `diffusion_models`,
`clip` → `text_encoders`) and multiple registered paths of a type into one logical group;
disk (`physical`) mode groups by physical folder basename. Saving `folder_types_config`
or `physical_folders_config` syncs the companion mode via `sync_folder_configs()` and
invalidates `ai_toolbox_catalog` so Models, `/anomalous/folders`, `/anomalous/type_models?group=`,
`/anomalous/all_scan_models`, AI Workbench, and reusable pickers share identical grouping,
naming, and order while retaining exact `type`/`path_idx` locators for every file. Real roots
are deduplicated without merging same-named files from different roots. Do not
hardcode a walk across `checkpoints`, `loras`, or another category. A directory
disabled in `config.json` must cause no walk or metadata I/O.

`/anomalous/all_scan_models` follows that current folder-manager mode and keeps
its paginated response plus `limit=0` full-list behavior. Its local source-link
inventory recognizes GGUF and PTH case-insensitively in addition to the existing
list formats. This route-level inventory does not expand global model-format,
scanner, metadata-parser, recovery, or cloud-identification support.

## Requests from other devices

ComfyUI started with `--listen` lets other devices on the network open the page. They may
look; every change under `/anomalous/` answers only the computer ComfyUI runs on. One
middleware (`api/local_guard.py`, registered first in `setup_routes`) decides it for all routes:
a request other than GET must be local unless its path is in `OPEN_POSTS` (reads sent as POST:
`resolve_paths_to_previews`, `resolve_hash_batch`, `inspect_image_material`, `output_models/candidates`, `output_models/open`); a GET is open
unless its path is in `LOCAL_GETS` (`backup/file`, `version/releases`, `import/folders`,
`civitai_check`: the one request before an online scan and behind Settings' "Test" to Civitai, `api/network_check.py`).
`GET /anomalous/quick_index` (`api/quick_index.py`) is an open read like `/anomalous/models`:
every model file in a few words for the canvas's quick search (`?scan=1` adds the card badge's `scan` fields for model pickers, and `sha256`, `size` and `site_file` to tell one file under two names).
`/anomalous/mcp` answers other devices itself. Local means: a loopback peer, no proxy headers
(`Forwarded`, `X-Forwarded-For`, `X-Real-IP`, `X-Forwarded-Host`) and a loopback `Host`, so a
page that reached the server under another name (DNS rebinding) is refused too. ComfyUI listening
on its LAN address only is opened on its own computer at that address: a request whose peer is the
server's own end of the connection (`sockname`, which no other device can have) and whose `Host`
is that same IP is local as well. A refusal is HTTP 403 with `code: local_only` and a bilingual
message that points to the "view only" chip; the settings page's proxy and network test say so
instead of "wrong format" / "Civitai cannot be reached". `GET /anomalous/access` tells the page
whether it is local; `remote_view.js` then shows a "view only" chip in the header.

ComfyUI on a rented cloud server is only ever opened from another device. An empty
`allow_remote_changes` file in the plugin folder, made on the server and read once at start
(`REMOTE_CHANGES`), makes `local_guard.may_change` true for every request: the middleware and
the routes that check for themselves (import, placement, scan choice, recipe focus) use
`may_change`; `is_local` stays for what needs the browser on this computer (import's search of
this computer's Downloads) and for MCP. `GET /anomalous/access` answers `{local, changes}`, and
for another device also `command`: the line that makes the file (or, when it is there, removes
it), with this server's real path, which the chip's dialog offers to copy; it only runs where
someone pastes it, in the server's terminal. The chip reads "remote changes on" while the file
is there. Usage and the risk: `docs/guides/cloud-server.md`.

## The sandbox

`api/sandbox.py` lets the user try AMB on a copy of what it keeps. `POST /anomalous/sandbox {on}`
(local only, like every change) enters or leaves; `GET` says `{on, since}`. Entering copies AMB's
own folders in ComfyUI's user folder (`COPIED`: `workflows/anomalous_materials`, `_recipes`,
`_notebooks`, `_parameters`, `_saves`, and `anomalous/` without its rebuildable `cache` and `amb-next`) to
`user/anomalous_sandbox` using up to twelve copy threads and at most sixteen outstanding files. Each file is an independent copy. A copy error drains outstanding writes before rollback. The switch then writes `sandbox.json` there: a restart stays in the sandbox until it
is left. Each store builds its folder from `sandbox.home(user_dir)` (material_store, recipe_store,
notebooks, parameters, workflow_saves, ai_tasks and all that keeps its files beside the tasks,
activity_log, usage_ledger), so nothing else needs to know. Caches of things about the
model files themselves (thumbnails, `amb-next`) stay where they are. Leaving atomically renames the copy with its state marker, then removes the detached folder on a daemon thread. A failed rename keeps the sandbox active. A later entry retries abandoned discard directories. Links and redirected roots are refused.

Its middleware (after local_guard's) refuses, while it is on, every change local_guard counts as one
unless its route is in `ALLOWED` or under `ALLOWED_UNDER` (`/anomalous/ai_tasks`): routes that write in
the user folder only, or nowhere. Everything else (model files and the notes beside them, scans,
covers, downloads, moving or importing models, settings, version switches, backups, caches, deleting
output pictures, and any new route not listed) answers 403 `code: sandbox` with a bilingual message.
A new route that writes only through `home()` goes into `ALLOWED`; one that writes anywhere else
stays out. Code that writes beside a model and can be reached from an allowed route calls
`sandbox.refuse_outside()` (`ai_model_choice.choose`, reached from a task's privacy rules). Deleting
in the copy (`trash.move_to_trash`) removes at once instead of filling the Recycle Bin. Runs still
save pictures in ComfyUI's output and input folders, as any run does.

Switching waits until ComfyUI's queue is empty (409 otherwise), saves the usage ledger's pending
write, and forgets what was read from the folders left (`_settle`: the activity log, AI tasks and
the AI's current task, sent-line counts, outside watches, the toolbox catalog, tool lists and sets,
parameter notebooks, the scan summary), so nothing read in one place is written in the other. A
module that keeps such data in memory adds itself there. The page reloads after a switch.
`tests/test_sandbox.py` covers entering, leaving with the real folders byte for byte as before,
a restart, refused and allowed routes, deletes, a copy failing halfway and a busy queue.

## Storage ownership

Runtime UI settings and newly stored API keys live in `api/config.json`.
`scraper.py` reads it first and may fall back to the legacy root `config.json`.
Every save goes through `api/config.py` `change_settings(path, edit)`: it starts from what is in the
file now, under one lock, and refuses when the file is there but cannot be opened. The routes answer
`kept_aside`, the name a damaged settings file has now, and `settings_save.js` tells the user.
Secrets are never persisted to browser `localStorage`.

Workflow Recipes live below the active ComfyUI user directory in
`workflows/anomalous_recipes`; Parameter Notebooks live in
`workflows/anomalous_parameters`. They are user data, not repository assets.
Writes validate their bounded schema and use atomic replacement.

Backend modules follow route/domain/storage ownership. Model discovery,
identity recovery, metadata mutation, and cover media live in
`model_catalog.py`, `model_resolution.py`, `model_metadata.py`, and
`model_media.py`; `lora_packs.py` keeps a LoRA's word packs in the user layer (several, the first
mirrored in the older single fields `prompt_words` / `prompt_weight`, so old data is one pack). Recipe graph rules, recipe shaping, image processing, and
persistence/history live in `workflow_schema.py`, `recipe_schema.py`,
`recipe_images.py`, and `recipe_store.py`; `recipes.py` is the HTTP facade.
Material shaping, private assets, and the single persistence lock/summary cache
live in `material_schema.py`, `material_assets.py`, and `material_store.py`;
`materials.py` owns request/response mapping and compatibility entry points.
`GET /anomalous/materials?category=prompts&prompt_texts=1` adds full positive and
negative text to each saved-prompt summary. It batches up to 500 records with a
2 MiB text budget and returns `next_prompt_offset` for a continuation. A single
oversized record is returned intact so opening, dragging and inserting all use the
same text. The old list and detail response contracts remain available.
`api/prompt_candidates.py` builds a scoped, bounded reverse index of UI and execution edges for gallery text candidates. Its structure fingerprint excludes parameter values.
`api/prompt_candidate_fields.py` validates field identity and full literals. Its two-worker schema lookup caches class definitions and misses, never image text.

`api/prompt_links.py` resolves encoder text from PNG prompt metadata and bounded
workflow links for material inspection.
`node_material.py` saves one canvas node's values as a `node_parameter_selection`
material (deduplicated by node type and values like other parameter materials).

The former mixed utility routes are separated: `media_routes.py` owns card
thumbnails and model/output media lookups (a picture past Pillow's pixel limit is shrunk once
by a child process, `huge_picture.py`; a card is never a large original, a picture with none
or a video with no readable first frame gets an SVG placeholder with its size), `gallery_routes.py` owns the bounded
output snapshot (with each file's size and mtime, and the pixel size of big ones), the output thumbnails (a link
with `v`, the picture's mtime, is sent to be kept by the browser for good, so a reloaded gallery asks nothing;
one without is revalidated), the viewers'
`output_preview` (the picture, or a cached 4096 px copy of a very large one) and deletion (searched through `image_search.py`, which reads
PNG text chunks only and caches per-image records by mtime), `translation_routes.py`
owns provider fallback in Auto (DeepL with a saved key, Google, MyMemory; `engine` names the one that translated,
`deepl_error` why DeepL did not) and the one provider the user chose (`provider`: asked alone, and its failure is
an error naming it with a `code`, never another provider's words), `folder_types.py` owns configured visibility and scan scope, and `audio_catalog.py`
owns generated audio: the output-audio history, temp Preview Audio results and
their copy into `output/audio/`, deletion, and streaming from the output and temp
folders only. Character voices are the Anomalous_TTS node's data and never pass
through this plugin's backend.

`version_manager.py` runs git against the plugin checkout only (no shell, no
prompts, `CREATE_NO_WINDOW` on Windows) and accepts only tags that appear in the
published release list. It refuses switches while tracked files are modified,
never rewrites a local branch that has diverged from the remote, and reports
stable error codes (`dirty`, `diverged`, `offline`, `unknown_tag`, ...) that the UI
localizes. Switching changes code only; a ComfyUI restart applies it.

Offline inference sidecars use non-positive Civitai IDs as sentinels. Metadata
normalization must not expose those values as release-page URLs or resolved
model/version identities; only positive IDs may form a Civitai source link.

Combos (搭配, formerly Prompt Notes) use `workflows/anomalous_notebooks`. Repeated listings validate sorted filenames against scandir metadata and retain parsed records up to a 64 MiB input budget. Writes and sandbox transitions invalidate cached records. `api/store_changes.py` checks local Windows directory identity and change notifications on demand. Linked records and other filesystems use per-file validation. MCP reuses an exact-name and normalized-text index of validated cards, rebuilt when the collection changes. Only the returned page projects LoRA controls. `?summary=1` returns grid cards without node graphs. The default list and filename detail keep the full record. First access copies legacy
`api/notebooks` records without deleting originals or overwriting current notes.
Conflicts receive a deterministic recovered filename. A completion marker makes
the copy retryable after write failure and prevents deleted notes reappearing.
Invalid legacy records remain untouched and are listed in the migration marker.
Notebook I/O runs in a worker under its persistence lock; the UI queues snapshots
and reports failed saves instead of showing success. `api.path_utils.atomic_write_json`
owns bounded, flushed temporary writes followed by atomic file replacement. Readers take a file they
cannot read for empty, so before replacing a file this process did not write itself it reads it: one
that is not JSON, or another kind of value, is first renamed to `<name>.unreadable-<time>.bak`
(in `.gitignore`: it may hold keys) and its name returned. When that rename fails nothing is written.

The recipe card endpoint returns lightweight metadata. Full graphs and history
are fetched only for detail, edit, compare, restore, export, or another operation
that needs them. Successful save, update, and restore responses include a compact
integrity receipt containing graph counts and the persisted workflow fingerprint.

Package import is inspect-then-commit. `recipe_packages.py` accepts only bounded
ZIP packages with a manifest, recipe JSON, declared contained WebP assets, and
optional bounded history. It rejects traversal, symlinks, undeclared members,
archive bombs, and checksum failures; stages all content before the final rename;
and restores the previous recipe set if replacement commit fails. Packages never
install code or dependencies.

## Event-loop and scan-state rules

Potentially large disk work does not run on the `aiohttp` event loop. Recursive
walks, bulk metadata parsing, full-file hashing, and similar operations use
`asyncio.to_thread()` or the established worker process/thread path. Reading a
small bounded safetensors header is acceptable; reading a whole multi-gigabyte
model to discover metadata is not.

Background work claims state before launching. Folder scans use
`.scan_in_progress`; global scans use `.global_scan_in_progress`.
Marker files are versioned JSON records containing backend session, owner PID,
worker PID, and job ID. Status checks validate ownership and process liveness;
file existence alone is not proof that a scan is active.

A marker owned by a dead process, or a legacy plain-text marker, represents an
interrupted job. Its marker, progress file, and pending selection may be removed
so a restart does not permanently lock scanning. A still-running orphan worker
remains locked until that recorded process exits.

`scraper.py --progress-file` atomically publishes enumeration state, selected
file count, current index, and filename. Status responses merge worker progress
with parent-owned folder progress. The frontend can reconstruct this state by
polling after its UI has been reopened.

`scraper.py --report-file` appends one JSON line per model it changed (`matched`,
`inferred` with its reason, `failed` with the error, renames and covers) and events
(`civitai_down` with `reason`, net_proxy.py's name for the failure, and `done` with the
unchanged count; the result carries the first reason as `civitai_error`). The scan process
gets Settings' proxy as HTTP(S)_PROXY (`net_proxy.child_env`). Civitai answers its API on
civitai.com and civitai.red, and some networks (a cloud server in mainland China) reach only the
second: `civitai_client.api_hosts` gives both, the one that answered last first, and every API
request (the scan, import's and Model Check's lookups, `civitai_check`, which names the `host`)
asks the other when the first does not answer at all; an HTTP error is Civitai's own answer and
is not asked again. The pictures stay on image.civitai.com, so after `COVERS_DOWN_AFTER` (2)
covers in a row that would not download the scan fetches no more covers (`covers_down`). A cover
that did not come is reported too: `cover` `failed` with `cover_error` (net_proxy.py's name,
from `civitai_client.MediaUnreachable`) or `skipped` (after `covers_down`); the result counts
them as `covers_missed`, and the next scan of such a model tries again (it has no cover). One model's error is reported and
the scan goes on. `ScanJob` in `api/scan_report.py` reads each folder's report when its
worker exits and, before the scan's marker is released, writes the scan's result to
`user/anomalous/last_scan.json` and the activity log, so whoever sees the scan end can
read its result. The scan page's picked or listed models go to `/anomalous/scan_all` as
`targets` (`--targets-file` per folder), so one scan has one result.

An unmatched model's `.info` (`id` -1) keeps why: `anomalous_unmatched_reason` is
`not_found` (Civitai answered 404, or with a version whose files do not list the file's
SHA-256: `model_identity.lists_file`; a VAE once attached to another model's page would
take that model's name, cover and base model), `network` (no answer after the retries),
`offline`, or `damaged`: Civitai had no record and the safetensors header does not read
whole (`model_identity.safetensors_damage`: too short, a header longer than the file, not
JSON, or a tensor ending past the file's end; only the header is read). A damaged header
changes the file's hash, so the file is to be downloaded again; the scan summary counts these
(`damaged`). Online scans look up `network` and `offline` models again; `not_found` and
`damaged` ones wait for "look up again". After `CIVITAI_DOWN_AFTER` models in a row without an answer
a scan stops asking (`--civitai-down` carries this to the next folders) and infers the
rest from the files, instead of waiting for every timeout.

A model can be left out of scans: `"scan": "skip"` in its `<model>.anomalous.json` (the
user's own layer, which scans never write; `model_identity.scan_choice`). A scan of a whole
folder skips it and the scan summary counts it apart (`excluded`), not in the other counts;
picked by hand (`targets`) it is scanned all the same. `"scan": "scan"` records that the user
was asked and kept it. Nothing decides this alone: the summary only marks new models whose
safetensors header reads but names no kind (`model_kind.inspect_file`, kind "": a voice model
say, or a format the rules do not know) as `not_drawing`, shown as "kind not told", and the
scan page asks. Those headers are read
`HEAD_READERS` (16) at a time, since on a network drive each read waits on the network (1041
new models on a cloud server's model disk took 79 s one after another), through
`get_metadata`, which reads headers through `api/model_heads.py`: each file's answer is kept
by real path with its size and time in user/anomalous/model_heads.json (with `model_kind.RULES`:
answers of older rules are read again) (at most 50,000 files,
the longest unused dropped first, written a few seconds after the last change, and only once
`setup_routes` called `keep_on_disk`, so tests stay in memory), so a header is read once per
file version, also after a restart. The last summary is kept too (`_last`, and
user/anomalous/scan_summary.json when it changed): `?quick=1` hands it out at once for the page
to show while a fresh one is worked out, and requests meanwhile await that same count
(`_fresh`). The models found on Civitai are kept with it, components apart, and
`GET /anomalous/scan_matched` lists them (file, Civitai's name, base model; at most 5000), so
the summary the page reads each time stays small. `POST /anomalous/scan_choice`
(`api/scan_choice.py`, this computer only) takes the picked models as scan `targets`, at most
2000, and writes only `.safetensors` files' layers that are readable.

The summary also counts the models in component folders (`COMPONENT_TYPES`: VAE, text
encoders, CLIP, CLIP Vision, upscalers) as `components` and lists them, found ones too, in
`component_models` with their `state`; they stay in the other counts, and their list items carry
`component`, so the page can show them apart. Folder type decides, not the file's header.
`covers` holds up to 48 covers of scanned models, components left out, newest model file first
(`{name, preview_url}`, with `type`, `path_idx`, `rel` and `tags`, so the page knows what you hid),
for the pictures on top of the scan card.

The model editor writes through `POST /anomalous/update_metadata` (only the fields it sends:
`custom_name`, `custom_notes`, `custom_source_url`, which must be empty or an http(s) address,
else 400 and nothing changes) into the user layer, and covers through `set_custom_cover` /
`upload_custom_cover` first. `GET /anomalous/model_covers?type&path_idx&subfolder&filename`
(`api/model_media.py`, read-only) tells it Civitai's kept image (`<model>.civitai_bak.*`, as an
image URL) and whether the cover shown is the user's, so it can offer Civitai's back.

Current node's three by-node-type readers return `context` computed from the original workflow or combo by `api/node_context.py`. Unknown acceleration is null when the model chain cannot be resolved. Shared nodes carry the stage kinds they feed. A single-LoRA loader also carries its own file for a direct base-model comparison when its upstream model is unknown. With `compat=1`, related sampler and single-LoRA types also return `source_type` and validated `named_values`. The original widget values remain available.

Current node's saved values: `GET /anomalous/parameters/by_node_type` gives each recipe set's
file and values' `signature`; `GET /anomalous/parameter_pictures?signatures=a,b`
(`api/parameters.py`, at most 64 signatures, 64 hex characters each) counts, in one pass over
the newest output pictures (`recipe_images._recent_output_pngs`), how many were made with each
set's values and names the newest. A picture's signature is read once per file version
(`lru_cache` of 4096 entries keyed by path and modification time), which the workflow page's
`parameter_gallery` shares.

The scan page's picker reads `GET /anomalous/scan_pickable` (`api/scan_summary.py`): the
same files the summary counts (the scan folders' `.safetensors`, each once), the "don't scan"
ones included, up to 5000 with the exact `total`. Each carries its locator (`type`,
`path_idx`, `rel`), size, cover URL and only the metadata fields its badge needs, not the
descriptions. Its picks go to `/anomalous/scan_all` as `targets`, like a list page's.

## MCP endpoint

`library_overview.top_drawing_families` counts registered drawing components by recorded base label in the existing inventory pass. It includes the eight largest labeled groups and preserves the original inventory totals. `search_models` retains the folder type when a hidden model ID is sealed. Loader menu membership is catalog evidence. Actual loading requires a separate run. For output images, `get_image_info.workflow_embedded` records whether the stored workflow JSON has a canvas node list. Saved sampler inputs can be present independently.

For comparison sheets and source-coordinate grids, `api/mcp_look.py` resolves the gallery paths and delegates decoding, crops, rulers and JPEG encoding to `engine/src/proof_sheet.rs`. The MCP privacy guard processes the image attachment before delivery.


`get_model` can expand two read-only Rust indexes on request. `recent_outputs` lists up to three relative PNG paths matched by the recorded model basename. `related_combos` matches model type, relative path and recorded root where available. Each expansion includes its own total and any skipped count or lookup error. Private tasks seal whole output paths and combo names. Both expansions are omitted for hidden model entries. `check_workflow_models(brief=true)` reads the task tab once for problem model rows and unwired inputs. The default retains ready model rows. The brief ranks socket matches without a known model issue first. For displayed candidates, canvas.check_model_at maps their node IDs to one nearest changed or unresolved model on their upstream connections, including the candidate itself. This is a model-file check, not an execution test.

A call's arguments pass `ai_sealed.expand` first (tokens back to their texts, for the tool only;
the record keeps the tokens), and every tools/call result passes `ai_privacy.guard` last, after
the run's pictures, the user's messages (including `api/ai_sealed_notes.py` per-token brief notes
when edited mid-task via `POST /anomalous/ai_tasks/{task_id}/sealed_notes`, also returned on
`begin_task` and `get_situation`), and `api/ai_sealed_adjust.py` overrides (`POST /anomalous/ai_tasks/{task_id}/privacy_rules`:
per-task `privacy_models` or per-model `public_models` / `private_models` with `sealed_legacy` keeping old tokens
expandable, letting words of a prompt through, and retroactive message phrase sealing delivered via `kind="privacy_adjust"`),
and the outside check were added: for a private task
(ai_privacy.py) image content items are removed and the answer says why, then `ai_sealed.mask`
turns prompt text, picture names and marked words (a split text, `split_prompt`'s `parts` that spell it exactly, reads as
its `sealed_views` view: each kept run its own token, the let-through words as written; `Seals.cover` and `_hide` give
that view wherever the old text still shows up, so the words kept hidden never go out with it;
`ai_panels.leave_message` seals ⟦...⟧ inside both
`text` and each ref's `note` using the task's `Seals`) into tokens (a node's STRING inputs by ComfyUI's node list,
prompt fields, the names and tags the user gave their combos, workflow cards and saved prompts
(`NAMED`), `user_notes` on any `model_id` dict (`_walk` merges `TOOL_KEYS["get_model"]` so `"models"`
message refs seal them too; the dict's `description` is left out, the paragraphs the user picked go as
`about_for_ai`), picture file names, and any text already sealed, also in the text content, which is
masked as data whenever it is JSON). While `ai_privacy.hides_models_for(task)` (the task's own switch,
else user/anomalous/ai_privacy.json `models`, true unless the user set false), and always for the models
the user chose to hide (`api/ai_model_choice.py`: `ai_name` in the model's `.anomalous.json`, read
through the materials catalog only once anything was ever chosen, `user/anomalous/ai_model_choice.json`;
"shown" models keep their names), `ai_sealed_models.hide` runs between the two; outside private tasks
`guard` runs `mask(prompts=False)` for the hidden models alone, with a line on what the token is (`MODEL_NOTE`): every form of a
library model (the materials catalog's list, read at most every 15 s) becomes that model's "[M#]"
token, sealed as its model_id; `"ways"` ref `details` and `id` stay intact against model-name
collisions while `user_note` and `said_as` still pass through; a model's own entry (a dict with
`model_id`) drops name, file, folder, links, hash, description and the user's notes, and its trigger
words become `[P#]` tokens; `get_model` attaches no cover of a hidden model; a model file
the library does not have is a token of its own. A card name of one plain ASCII word is replaced
only where a name stands (`NAME_KEYS`), never inside a sentence. `expand` writes a model token as
the model_id, as the loader's name under a node's values (`WIDGET_KEYS`), and as the card's name
inside other words.
A "prompts" panel block is the user's prompt box: answered only through the answer route with
`seal_answer`, never as plain text (the card in the AI app leaves it out); its `gist` is the one
field that reaches the AI as written, and may be the whole answer; show_panel stores the
prompt_pose skill's words for the canvas's model on its step (`prompt_advice`). Privacy is per task (`task["privacy"]`, else the
Gates default; turning the default off pins the tasks it covered); a call with no task is
private while the default is on or a private task is unfinished. The card's `app_task_view`
gives a private task no pictures. `tests/test_ai_privacy.py` calls every tool with a picture
in its result and checks none leaves; `tests/test_ai_sealed.py` does the same with canary
prompts, picture names and model names. MCP attachments use rendered WebP pixels, including the first frame when the gallery card links to an animation. Original-file bytes stay local. Gallery results seal the complete relative image path, saved-as titles and the freeform A1111/Forge generation block before serializing either MCP representation. Open tasks preserve the first 4,000 characters verbatim and flag longer blocks; when models are marked hidden, foreign angle-bracket tags are sealed because their aliases may differ from local filenames.
The darkroom helper (`ai_darkroom.py`, an extension, off until the user picks a model in the Gates
window; `user/anomalous/ai_darkroom.json` {url, model, vision}) is a model on this computer that
reads what the AI app may not. Its address must be loopback (127.0.0.1, localhost, ::1; checked when
kept and again when read), requests use no proxy and follow no redirect, a call waits at most 50 s.
`set_prompt(prompt, rewrite)` sends it the prompt's text (tokens already put back by `expand`) and
writes its answer to the canvas; the answer leaves as a token like any node text. In a private task
`zoom_image`'s picture goes to it before `guard` takes the picture out
(`ai_darkroom.check_picture`, in mcp_server.py), and `local_check` holds only the keys and words of
`CHECKS`; a helper that fails says so there. begin_task tells a private task's AI what the helper
does (`local_helper`). `GET/POST /anomalous/ai_darkroom` reads, finds (ports 11434, 1234, 8080),
keeps and drops it.
What left is kept for the user: after `guard`, a private task's call goes to `ai_sent.keep` with the
arguments as the AI wrote them (tokens) and the answer's text as it left
(`user/anomalous/ai_sent/<task>/calls.jsonl`, the newest 300 calls, a text cut at 20,000 characters,
removed with the task; the card's own calls are not kept, they do not reach the AI).
`GET /anomalous/ai_tasks/{id}/sent` reads it. The boundary of all this is the MCP channel: an AI
app that reads the disk can open the output folder and the task records (their `sealed` holds the
texts) by itself; `ai_callers.reads_disk(client)` names the known ones and `api_get` passes it to the
page as `reads_disk` along with `privacy_models` (`ai_privacy.hides_models()`).

A block file's `guide` ({zh, en}: what, fits, canvas, needs) is plain words for people: `reference_blocks.status`
hands it to the Ways panel (`GET /anomalous/ai_blocks`) and nothing an AI is handed carries it (directory, begin_task,
`lookup("ways")`, tools/list), which `tests/test_reference_blocks.py` checks, so the tool budget is untouched.

Heads-ups on fit (`api/fit_tips.py`, its data `api/fit_tips.json`) flag a way or a node type known to go wrong on
some canvases: FaceDetailer (`detail_face_hands`) on an Anima model breaks faces and mixes several people's
expressions, so the AI is told what to take instead (crop and stitch per face, a detail LoRA with the Tile upscale).
A tip names its ways and node types, its conditions (`families` as `model_advice.family` reads them,
`card_gb_at_most`) and one sentence; its `instead` names ways, rendered as `add_nodes` calls and kept only when
this ComfyUI runs them on that canvas (a family's variant: crop and stitch on Anima needs its LLLite) and the user has
them on. It speaks in the ways' directory (`fit_tips.directory`, `heads_up` beside the uses in begin_task and in
get_situation without it; the canvas's model from the page's read-only `block_model`, 5 s, nothing without a page)
and on the answer of `add_nodes` (a way, or a group holding the node), `add_node` and a plan. A canvas the tip does
not fit, or whose model is not known, gets nothing, and the canvas's model is asked only when a tip is about what is
being done. It never stops the call, and what is built is the same (`tests/test_fit_tips.py`). A new lesson (a 6 GB
card, a video model) is a tip in the data file; a new kind of condition is an entry in `fit_tips.CONDITIONS`. No tool
and no tool description changes, so the tool count and budget stay.

Skills (`api/ai_skills.py`, one data file each in `api/skills/`) are advice an agent fetches
for a kind of job, beside the blocks that build nodes. A skill holds judgment only: which blocks
there are and when each fits comes from the blocks' own files ("when"), listed with the skill's
answer for the uses it names ("ways") and only those that can run here, so adding a block changes
no skill; an answer over `mcp_fit.BUDGET` would be filed away unread by an AI app, and a test keeps
every skill under it. begin_task lists the skills on (name and
a line), `get_toolbox(skill=…)` returns one, and a skill the user turned off in the Ways panel
(`user/anomalous/ai_skills.json`) is neither listed nor given. A skill's `by_model` advice comes in the
form for the canvas's main model (the page's `block_model`): `model_advice.main_params` counts its
drawing model's parameters from the file's header (`model_kind.diffusion_params`; a checkpoint's
text encoders and VAE left out), "large" from `large_from` (10 billion), else "small", "unknown"
when there is no page, no single sampler or no countable header. Tool descriptions only point at
a skill (the `prompt` of `set_prompt` and `run_workflow` at `prompt_pose`: a pose the model
draws well, nonessential hands optionally hidden, the user's own text and poses kept), so the
tool list stays within its budget; AMB passes prompt text through unchanged.

The user's own cards and packs (`api/skill_packs.py`) are files in `skill_packs` beside the task records, so the
sandbox has its own copy: a Markdown or JSON file is a card, a folder of Markdown a pack. They are read anew each
time (no index, no cache), so a file taken away leaves nothing but its switch, forgotten at the next look
(`ai_skills.forget_missing`). begin_task names at most 700 bytes of them. A pack is answered with its groups of cards
(below), a long chapter with what is on each page, a page within `mcp_fit.BUDGET`. Which model a chapter is for comes from its own
first lines, else the list's `chapter_models`, else a family's mark in its name (`model_profiles.json`).
`api/skill_pack_install.py` downloads only what `api/data/recommended_packs.json` lists, only from
`codeload.github.com`, only on the user's press: at most 20 MB in two minutes, every entry's name and size checked
before anything is written, Markdown and the licence kept, scripts never unpacked. It is written to a `.new-…` folder and
renamed into place; `.amb-pack.json` records the source, the commit and each file's SHA-256, by which an untouched
pack (deleted on removal) is told from one the user changed (Recycle Bin). `POST /anomalous/skill_packs
{do: add|update|remove|restore|save|open, name}` is local only and refused in the sandbox.
A card can be written again on the page (`api/skill_card_edit.py`; packs and AMB's own advice cannot). `save` takes the text the
AI reads, keeps the lines between the two `---` (a JSON card its other keys), and needs the stamp of the text the page showed: a
file changed since is refused, not overwritten. For a card copied from `api/skill_cards`, `.amb-cards.json` beside it holds the
stamp of the text it was copied from, written when it is added or first changed. That tells an untouched older copy (`newer`)
from one the user changed (`yours`, with `news` when AMB's moved on); a copy older than this record only `differs`. AMB's newer
text never goes in by itself: `restore` puts it there, the user's going to the Recycle Bin first.
`api/skill_pack_cards.py` cuts a pack into cards at every look (0.1 s for 39 chapters; nothing is written): a section that
fits one answer is a card, a longer one is cut at its headings, a numbered one ("G46 …") is always one; its id is
`<chapter>@<n>`. An offered pack's `cards` in the list names a data file of AMB's own words: the groups, and by chapter and
heading (or number) `[group, when to read it]`, and a third, AMB's note, where it found out something the text does not
say (with how much it was tried); never the pack's text. A note stands before the text, marked as AMB's. A card it does not name, new in the pack since, goes
to the group `other` and is still found; a group with `"ai": false` is about the pack itself and never handed to an AI. A
pack without the file is grouped by chapter. `get_toolbox(skill="pack:<folder>")` gives the groups,
`pack:<folder>:<words>` the eight cards the words are about and the best one's text, `pack:<folder>:<group>` a group's
cards, `pack:<folder>/<card>` one; each without the cards for another model, saying how many were left out.
`GET /anomalous/skill_packs/read?pack=pack:<folder>` (`api/skill_pack_reading.py`) gives the user's page the groups and the
cards without their text; `&card=<id>` one card's text, `&find=<words>` the ids the same search finds. Ids are looked up among
the cards cut, never used as a path.
`GET /anomalous/skill_packs/seen?name=<a step's skill>` gives the card, pack card, chapter or built-in advice a step of a task names
(`ai_skills.note_use`; a pack searched keeps the card whose text came with the answer): its whole text as it stands now, when its
file was last written, and whose switch keeps it from the AI. A step says that it was read, never that it was followed.

Tool sets (`api/mcp_tool_sets.py`): an AI app keeps the whole tool list in the AI's context, so the
address may name a shorter one. `?tools=core` is a fixed set for drawing in the AI app's own chat (no
workbench, no tools that move, scan or download files, no voice; the ways, skills, zoom_image and
stop_run stay); `?tools=mine` is the user's pick (`user/anomalous/ai_tool_sets.json` {mine: [names]},
written by `POST /anomalous/ai_tool_sets`, this computer only). An unknown name or an empty pick offers
every tool. The set changes tools/list, the instructions (`INSTRUCTION_PARTS` in mcp_server.py: a part
naming a tool outside the set is dropped, and without begin_task, report, ask_user and get_answers the
AI is told to ask in its own chat), the directory, and the list an app is checked against for being
stale; tools/call still takes every tool. The card's own tools come along when a listed tool shows it.
Without begin_task nothing told the AI of the ready-made ways and the skills, so in such a set
get_situation carries them (`chat_start`: the blocks this ComfyUI can run, one at a time since a plan of
steps waits for the user in Anomalous; the skills unless the task is private), on every call: a new chat
of the same app within 20 minutes goes on in the same task.

`track_run(prompt_ids, task, wait_seconds)` attaches existing submissions from this server to
an open task without running anything. IDs must exist in its queue/history; each is owned by
one recorded run. Retrying an identical batch returns that run, not the task's newest run.
External callers must supply their own returned IDs; no queue-difference attribution is used.
`run_workflow` waits up to `wait_seconds` (default 15, max 55) after starting its watcher,
outside the submission semaphore. Text and structured responses include actual state,
results/error and next action. How a longer run is waited for is the user's (`ai_gates.run_wait`): the AI ends its
turn and they tell it (`call`), it polls `run_status(wait_seconds=55)` (`wait`), or its own app brings it back (`wake`,
`api/ai_run_wake.py`), since the stateless MCP transport cannot wake an idle AI. With `wake`, answers about a run
still going carry `wait_command` to an app known to run commands (`ai_callers.reads_disk`; others are told as with `call`):
`curl` on `GET /anomalous/ai_run_wait?step=ID` at the address the app itself came by. That request is held (a look every
2 s, no thread) until the run is done, failed, stopped or gone, then answers one ASCII line saying to call `run_status`. While it is
held, or a `run_status` / `run_workflow` call of the AI's waits, the step has `listening`; when the run ends it is `woken`, and if the AI has made no call 90 s later the step
gets `call_ai` and the page is told, as for a run nobody waited for. A run is watched as long as ComfyUI's queue has it. Task `live` reflects an
in-flight recorded step, not recency of contact.

AI gate decisions are single-use: `ai_gates.check` consumes an immediate approval before
dispatch; only an unused timed-out approval may authorize an identical retry. Missing
step records fail closed for `ask`. `finish_step` preserves decisions received after a
gate timeout; loading an unanswered gate after restart makes it eligible for late-answer
delivery. Gate decisions wake both gate waiters and `get_answers` readers. Explicit task
selection in `ai_panels._collect` is exclusive, including when that task no longer exists;
session-scoped `get_answers` resolves its own active task before collecting input.

`api/ai_task_handoff.py` selects automatic resumption candidates without mutating ownership:
it ranks unread user messages, marks, materials and panel answers
by the input's own timestamp, not the task's last background update. Only inputs less than
two hours old qualify; future timestamps and automatic timeout choices do not. A task with
an in-flight step is excluded from automatic takeover; explicit task selection is unchanged.
One-off queries and completed edits finish with `report(text=…, done=true)`. A question waits for input only when the next step depends on it. `search_images(kept_only=true)` intersects gallery matches with saved keeps before counting and pagination.

For five minutes after `report(done=True)`, reads stay in the finished task and panels/notes
reopen it. `ai_tasks.current_task` applies this to both implicit and explicit task ids, including
step recording without a start receipt. Automatic follow-ups yield to waiting tasks and unread
replies; an explicit id keeps precedence and does not consume another task waiting for an AI.
Task error counts only treat completed successful steps as recovery, never running, asking,
allowed or cancelled steps. New receipts keep a compact `recovery_target` (explicit node,
connection, workflow or resource, and setting names for `set_values`), so another target's
success does not hide the failure. Legacy receipts lacking this identity retain tool-level
matching with each other; no targets are guessed or migrated into historical records.
The Gates' custom-node rule (`ai_tools.json` `nodes`, `ai_gates.node_rule`): with "ways",
`mcp_canvas_edit._allowed` refuses a custom node no ready-made way builds
(`reference_blocks.node_types`) and the task did not pick; ComfyUI's own nodes stay allowed. A
picks block the user left to the AI (`no_answer` "recommended") takes the item it marked
recommended, as a choice does (`ai_answer_wait.take_recommended`). Safety levels
(`ai_gates.LEVELS`: `careful`, `balanced`, `free`, or `custom` when any of those settings
differs; `ai_gates.level`, `ai_gates.set_level`) let `GET/POST /anomalous/ai_gates` read `level`
and apply the five gates together with `node_rule`, `route_rule`, `no_answer` and
`ai_plans.auto()` in one write, leaving `canvas_tab`, `runs`, `answer_wait` and privacy settings
unchanged. POST `{reset: true}` puts the whole window back to a new install's: the balanced level and
those four too (`ai_tasks_routes._reset_gates`; the darkroom helper, a model the user picked, stays).
`ai_callers.note` keeps in memory when each app last made a request (`api_mcp`, after the loopback
check, notifications apart); `GET /anomalous/ai_callers` gives the latest, so the Connect guide can
say an app has come since it was opened. The user's word on a finished
run (`POST /anomalous/ai_tasks/{id}/runs/{step}/verdict`, `ai_run_control.set_verdict`) stays on
the run's step and reaches the AI as a `user_verdict` step; nothing else keeps it. With "bad" go
`issues` (keys of `ai_run_control.ISSUES`: hands, face, body, composition, dark, bright, blurry, style,
subject, extra), said in words in the step's text; while the AI has not fetched the step, a changed
word corrects it in place.

`ai_answer_wait.collect` is shared by `get_answers` and question tools: after the bounded wait,
typing/deadline checks, automatic choices and a final nonblocking collection share the task
lock. A user answer that won the race is returned in that call, without a stale stop note.
Without a panel id, deadlines are checked once per waiting panel, including expired ones.
Typing counts from real keys only (the page posts at most every 5 s) and holds the deadline for
`AFTER_TYPING` after the last one; a question the user typed on since it was asked is never
answered on timeout, the AI is told they began an answer and ends its turn.
Question receipts preserve messages and attach their pictures even when no option was chosen.

Run monitoring failures end the receipt as `stopped` with a reason without cancelling the
host workflow. No detected queue entry is not success. Batch progress keeps the complete
prompt list, and partial errors are saved even before all prompts finish. Marked-image
validation and persistence run in a worker thread; invalid cross-drive paths are validation
errors rather than uncaught route failures.

Run ownership is explicit: the page claims `run_workflow` with the `prompt_ids` capability,
then returns `{prompt_ids, queued, requested, submission_error?}` from native submissions.
An old page's claim fails with a refresh message before dispatch. The server validates the
bounded, unique ID list and retains its order; `ai_task_runs.watch` queries only those IDs,
never a global queue difference. A partial batch continues tracking accepted IDs but finishes
as an error with its pictures retained. `run_status` includes these IDs. Missing receipts
cannot trigger guessing or an automatic retry. `prompts` (1–8, instead of `prompt`, at most 16
tries with `batch`) fills and submits each prompt in turn with the call's other blanks; all
receipts form one run, `by_prompt` says which are which, and a prompt that cannot be filled or
queued stops the rest while the ones queued stay tracked (`submission_error` names it). The canvas
keeps the last prompt.

While a run goes, its watcher adds `api/ai_run_watch.py`'s readings to the progress: the
console lines written since the step began (ComfyUI's `app.logger` buffer, `\r` redraws kept
at their latest, colours stripped), the tqdm bar's note, seconds left and per step (else a pace
from the steps seen), and the card's free / total memory. From the queued prompt it estimates,
once, the size each sampler's `latent_image` works at (following LoadImage's file, empty
latents, scale and upscale-model nodes) and keeps `estimate` on the step: warnings for an
upscale model's output sampled again, a sampler past the card's comfort (4.2 MP on 12 GB,
scaled by its memory) and a huge `VAEDecode`. `run_status` and `your_run` carry them in words.
From the same prompt (or the history of a run quicker than the first look) the watcher keeps
`map` (`api/ai_run_map.py`: boxes by role with their facts, links typed from
`NODE_CLASS_MAPPINGS[...].RETURN_TYPES`, reroutes and primitives wired through, seeds left out
of `params`) and `changes` against the task's previous run with a map.

Canvas actions carry the task's own tab: `mcp_server._call` marks the call with its task
(`ai_task_canvas.begin_call`, a context variable that `asyncio.to_thread` copies), `ask_page`
adds `_task_canvas: {mode, tab, title}` to the page actions in `TAB_ACTIONS` and keeps the tab
an outcome reports (`remember`); `tell` adds `canvas_tab` to the answer once when a tab was made.
`download_missing` carries this context too. A recorded tab that is missing or cannot be
activated fails on the page before executing the action, rather than using another workflow.
Message `@` and `+` references (`api/ai_message_refs.py`: `models`, `combos`, `workflows`, `prompts`,
`nodes`, `packs`, `ways`, `pictures`, with an optional stripped `note` up to 200 chars delivered
as `user_note` without overwriting `nodes`/`packs` `note`, an optional `attached: True` on what
the picker put on the message, and `lookup("ways", name)` returning
`{name, title, about, call}` from `reference_blocks`) resolve combo/workflow names with the internal
`exact_name` filter in `mcp_tools` before limiting results; public combo and recipe queries also prefer an exact saved name, then match all search words. Multi-match combo previews use recorded models and a short prompt excerpt. Named node-combo slots expose recorded core/rgthree LoRA controls in saved order. Recipe lookup uses one card scan for routes and parameter-set membership.
An attached ref of a kind the picks hold is handed over, not only pointed at (`ai_toolbox.handed`;
a picture is not, a way has to be a block): `ai_panels.leave_message` calls `ai_toolbox.hand_over`
under the lock that stores the step, which puts it on the task's picks (the task's own, else the
favourites standing in; the mode kept; a kind over `MAX_ITEMS` refuses the whole message; no step
of its own), `message_of` marks it `handed: true` for the AI, and `ai_decisions.decisions` counts
the message as a `toolbox` decision.
The default mode is in `anomalous/ai_canvas.json` (GET/POST `/anomalous/ai_gates` `canvas_tab`),
a task's own in its `canvas` record (POST `/anomalous/ai_tasks/{id}` `{canvas}`).

The "say" and "private" start forms and the message box's "+" / `/build` window read `GET /anomalous/ai_routes` (`mcp_routes.main_models` including `cover`, `type`, `file`, `folder`, `base`, `metadata`, and
`ways_for`: only the models use picture draws with, `mcp_canvas_edit.draws_picture`, and without the saved workflow `card`) when opened with
"Build a new one" available; on Start, `POST /anomalous/ai_tasks/{id}/route` (loopback-only via
`local_guard`) runs `mcp_routes.apply` in a worker thread to pick `[first, second?]` without
LoRAs while keeping other non-LoRA picks, marks `ai_task_canvas.begin_call`, builds the route on
the task's tab, and records a `user_route` step (`routes: true`, `kind: "route"` in
`ai_panels._collect`, `"route"` decision in `ai_decisions`) referencing models by `model_id` so
`ai_privacy.guard` masks them as tokens in private tasks (`tests/test_mcp_routes.py`,
`tests/test_ai_sealed.py`).

`api/ai_run_control.py` stops a run by its own prompt IDs only (dequeue, then
`interrupt_if_running`); with `stop` set, an interrupted prompt's "error" history and a
dequeued prompt's missing one both count as ended and the step becomes `cancelled`.
`ai_run_control.halt` (`POST /anomalous/ai_tasks/{id}/halt`, `{drop_tab?}`) is the user's halt on a
whole task: every run going is stopped that way, a step waiting at a gate is answered no, and a
`user_halt` step tells the AI. `ai_gates.check` gives that step to the first call with a gate in
place of running it (a read carries it as a `halt` message, `ai_panels._collect`), so nothing is
changed, run or downloaded between the halt and the AI hearing of it. With `drop_tab` the task lets
go of its tab: the page closes a copy Anomalous made (`ai_task_canvas.remember` keeps `made` on it),
and a later change copies the open workflow anew. The summary's `halted`
(`ai_task_handoff.halted`) holds while only the AI's reads and refused calls came after the halt;
a message of the user's, or the AI acting again on their word in its chat, ends it.
When a run ends that the AI did not wait for (`call_ai`, set by `ai_run_wake.ended`), `ai_task_runs._finish_run` adds
`ran: done | error` to that "anomalous.ai_task" event; a panel that asks and a gate already send
`asks`. The page turns those three into a desktop notification while the user is in another
window (`web/modules/ui_ai_notify.js`); the server keeps nothing about it.

`POST /anomalous/mcp` (`api/mcp_server.py`) answers one JSON-RPC message per POST with
one JSON object; GET and DELETE get 405, and nothing is sent unasked. A request whose
`params._meta` carries `io.modelcontextprotocol/protocolVersion` is served as 2026-07-28:
the `MCP-Protocol-Version`, `Mcp-Method` and (for `tools/call`) `Mcp-Name` headers must
match the body, or 400 with -32020; an unknown version gets 400 with -32022 and the
supported list. `initialize` selects the legacy shape (2025-03-26 to 2025-11-25); no
session id is minted, so both eras are stateless. Unknown methods are -32601 (404 for
modern requests).

`api/mcp_arguments.py` owns unambiguous required-argument renaming: one needed argument missing,
one unknown argument whose name is a known other name for it (ALIASES, from the tool exams) and
whose value has its type. For connect_nodes, from_node and to_node map to their respective missing endpoint IDs,
individually or together. Conflicting spellings stay errors. A same-typed value under any other name is not taken. The MCP server normalizes
before recording a step or checking a gate, so the approval signature, displayed arguments,
execution and result references all use the same names. Direct `mcp_tools.call_tool` callers
use the same normalization; the successful receipt tells the AI which name was corrected.

The peer must be loopback with no proxy header (`Forwarded`, `X-Forwarded-*`,
`X-Real-IP`), and the Host and any Origin must name a loopback host; anything else is
403. ComfyUI's own origin middleware also applies.

Tools (`api/mcp_tools.py`) only read and run in worker threads, four at a time. Model ids
are `type:path_idx:relative/path` and images are paths under the output folder; both are
resolved with `resolve_folder_subdir` / `resolve_within`, so an id cannot leave its root.
A tool's own failure (bad id, missing file, unexpected error) is a result with
`isError: true`, not a protocol error. Pictures attached on request are the gallery's
512 px thumbnails (at most 1.5 MB).

Acting tools (`api/mcp_actions.py`, and `api/mcp_canvas_edit.py` for building a workflow)
never delete or rename files; `remove_nodes` removes canvas nodes only, one Ctrl+Z step, and
`new_workflow` opens a new unsaved tab named after the AI's words and the time, so it never
opens or replaces a saved workflow. Canvas actions go
through `mcp_bridge.ask_page`: it sends `{id, action, args}` as the `anomalous.mcp`
websocket event to every open page and waits (30 s, 90 s for model checks; at most 20
waiting). The first page to POST `{id, claim: true}` to `/anomalous/mcp/bridge` gets it
(hidden tabs wait 1.5 s so a visible one wins) and posts `{id, outcome}` back. No page,
no answer in time, or the page's refusal becomes a tool error. Scans and speech call this
server's own `/anomalous/scan_all`, `/anomalous/download/status`, `/anomalous_tts/characters`, `/prompt` and
`/history` over loopback, so they run exactly as from the UI (speech waits up to two
minutes for the file). Downloads go through the page (`model_download.js` downloadMissing /
downloadFrom), so the placement rules and the put-in after a download are the UI's own. Canvas changes are posted to the activity log with `via: "mcp"`.

`find_nodes(query=...)` returns up to five
brief candidates within a small text budget; `types=[...]` explicitly requests full settings.
`add_node` accepts `insert_after`, optional `insert_type`, and `wire_from`/`wire_to` (one ID or up
to eight IDs). `connect_nodes` accepts just two node IDs. Both return actual connections,
remaining required inputs and whether the branch reaches an output; reachability is not run
validation. Same-type sockets of the same name pair up (a ControlNet's positive/negative into a
sampler's). An occupied input that `wire_to` feeds is spliced when the new node takes that type: the
old source feeds the new node's matching input. Otherwise automatic wiring never replaces occupied
inputs without `replace:true`, except the selected downstream edge of an insertion; `insert_after`
splices every type the node passes through (a LoRA's MODEL and CLIP). The legacy explicit `input` form still defaults
to output slot zero and permits replacement. Ambiguity is an error with bounded candidates.
`add_nodes` takes a group in API form for the open canvas: a link names a node of the group or a
canvas node as `"#12"` and an output by slot or name; a node's `wire_to` feeds canvas nodes as
`add_node` does, splicing only into inputs the group itself leaves free. The page lays the group out
as one block in a free spot and applies it in one transaction with the same rollback.
`get_situation` includes at most six path chains and eight node lines; its overall 3600-character
budget trims these and reports omitted counts. Full canvas details remain explicitly available.

## Backups

`api/backup.py` packs the user's data into one .zip (`POST /anomalous/backup/export`, then
`GET /anomalous/backup/file`) in the temp folder (the newest three are kept): the stores
under `stores/<part>/` (recipes, combos, materials, parameters, and `comfy_workflows` =
`user/default/workflows` when chosen; the notebooks' legacy-migration marker stays out),
`settings/config.json` without `CIVITAI_API_KEY` plus `download_settings.json`, and for each
model with a user layer or a user cover `models/<id>/user.json` and `cover<suffix>` (and,
unless left out, its scan file `scan<.info|.civitai.info>`; Civitai's cover only when asked,
stored once as `civitai<.civitai_bak suffix>`), listed
in `manifest.json` with type, relative path, size and SHA-256 (from its sidecars; none is
computed). The manifest's `library` lists every model the same way plus its download page;
inspecting a backup returns the ones this computer lacks, which the frontend looks up and
downloads with the model download routes (into the same folder and path). A cover is the user's when it is not byte-identical to `<model>.civitai_bak.*`,
as in the scanner.

`POST /anomalous/backup/inspect` receives the .zip into the temp folder, refuses anything
that is not this plugin's backup, too large, or has an unsafe member path, and reports per
store how many files are new, the same or different, and how many models it finds here.
`POST /anomalous/backup/apply` then writes only the chosen parts: new files are added, the
same skipped, different ones replaced only with `replace` (the file here goes to the
Recycle Bin first). Models are found by SHA-256, else by models folder, path and equal
size. A scan file is written where the model has none (replaced only with `replace`);
Civitai's cover where it has no cover at all, with its `civitai_bak` copy so it stays
Civitai's. Their user layer is merged field by field (empty fields filled; `replace` takes the
backup's, the old file to the Recycle Bin); the backup's cover replaces a Civitai cover
(whose `civitai_bak` copy stays) but not another user cover unless `replace`. Settings
are written only when chosen, keeping this computer's Civitai key. Export and import are
activity entries (`backup_export`, `backup_import`).

## Model downloads

`api/model_download.py` serves Model Check's downloads. `POST /anomalous/download/lookup`
asks `api/download_sources.py` where each missing model comes from: Civitai by the
workflow's hash (the version's file with that SHA-256 or AutoV2), else a link the
workflow carries — a Civitai link naming a model version (the file of that name, else
its primary file), a Hugging Face or hf-mirror file link (size and SHA-256 from the
site's headers), a GitHub release asset or raw file — else ComfyUI-Manager's model list
(`api/manager_catalog.py`, the installed Manager's `model-list.json`, entries of the same
file name fitting the node's folder type; an entry of no stated type fits only a node of unknown
type; `list_site` says where its file is). The lookup also says whether the list is here
(`manager_list`). With the workflow's hash only a list entry
whose file has that SHA-256 counts (several of one name are each asked); without one,
a single entry of that name is offered marked `by_name`, never in "Download all" or
the MCP's download_missing_models. A link whose file has another SHA-256 than the
workflow's hash is refused (`different_file`). A site that stops answering is skipped
for the rest of the lookup (`down`), the others are still asked, so Civitai failing in
mainland China does not stop Hugging Face through its mirror. It also returns each type's model folders with free
space and subfolders (two levels).

`POST /anomalous/download/start` takes the source, type, root index and a relative path
and refuses: a non-https link or one off Civitai, Hugging Face, hf-mirror or GitHub; a
path leaving the root (`resolve_within`) or not ending in a model extension; a file that
exists; not enough space. Jobs run one at a time in a worker thread into
`<file>.part`; a new start for the same file continues it with a Range request. The
Civitai key is sent to Civitai only, as an unredirected header, so it never reaches the
file storage the download redirects to. An HTML answer (a login page) fails as
`not_a_file`, 401/403 as `needs_key` or `forbidden`. The finished file must match the
source's SHA-256 (else the workflow's hash) or it is removed as `hash_mismatch`; then it
is renamed into place, ComfyUI's file-list caches are cleared and the activity log gets
a `model_download` entry. A file from Hugging Face first gets its repository's model card
(`api/hf_card.py`, `/api/models/<repo>` on the same host): the first example image (else
the repository's first picture) as `<model>.preview.<ext>` when the model has no cover, and
its base model, trigger words (`instance_prompt`) and example prompts as notes plus the
repository as link in the user layer, only where those are empty.

A LoRA's word pack. The user layer may hold `prompt_words` (the words that go in the prompt with it, kept
comma parted, each once, 1000 characters at most) and `prompt_weight` (a number from -10 to 10, two
decimals; null clears it), written by `POST /anomalous/update_metadata` (`model_metadata.prompt_words` /
`prompt_weight`; anything else for the weight answers 400 and changes nothing) and read by `get_metadata`
("" and None when absent, so models saved before need nothing). `model_guide.trigger_guide` gives them
first (source `user_words`), so the AI's `add_lora` fills and reports the user's words; its advice and
`get_model` carry `user_weight` (and `user_prompt_words`). The page reads packs through
`resolve_paths_to_previews`, which already returns each model's metadata; there is no route of its own.

Fill in from a link (`api/link_fetch.py`). `POST /anomalous/link_fetch/preview` takes a model
(type, path_idx, subfolder, filename) and a pasted link. `link_sources.parse_link` reads only the
link's parts; the request goes to an address built from them: ModelScope's
`/api/v1/models/{owner}/{name}` on the link's site (the other of modelscope.cn / .ai on a 404),
its files' SHA-256 from `ModelInfos` else `/repo/files?Revision=master`; Civitai's
`/api/v1/models/{id}` and `/model-versions/{id}` through `civitai_client.api_hosts` with the
saved key. Every request goes through `link_guard.get`: https on the fixed API hosts, pictures
only from the sites' picture servers, no IP literals, user info or other ports, the host's
addresses looked up first (loopback, private and link-local refused; 198.18.0.0/15, a proxy
app's fake IP, allowed; a name that does not resolve here passes when a proxy is set), each
redirect checked the same way, 15 s and 8 MiB (JSON) / 20 MiB (pictures), a picture known by
its first bytes. The answer: the page's name, kind, weight line, the start of its description as
text, each version's base model, trigger words, pictures (as
`GET /anomalous/link_fetch/picture?token&version&index`, only that preview's pictures) and the
fingerprint check against the file's known SHA-256 (never computed here): match, mismatch, the
same size, or unknown; and what the model has now. Previews stay in memory 30 minutes (16 at most).
`POST /anomalous/link_fetch/apply` (token, version, choices, confirmed) answers 409 for a
mismatch until confirmed, then `link_record.apply` writes the page's facts as `<model>.info`
(Civitai's version record as a scan writes it; for ModelScope the same shape without Civitai ids)
with `anomalous_link` {site, url, check, at} and the file's identity, so the metadata reads
`info_source` "link" (or "civitai") with `link_site` / `link_check`, and a scan that finds
nothing on Civitai keeps it (`scraper.py`). The user's layer changes only as ticked: the page as
source link, notes only where empty, their name removed so the page's shows; the AI note never.
A picked picture becomes the cover through `model_media._publish_cover` (old covers kept) and
is noted as the site's (`anomalous_cover_sha256`); over a cover the user chose only when ticked.
Page text is escaped before the few tags `link_text.html_of` adds, and shown through
`safe_dom.setSafeRichHtml`. `GET /anomalous/download/status` lists the jobs of this run,
`POST /anomalous/download/cancel` stops one (its `.part` goes). The default place is
`user/anomalous/download_settings.json` (`{place: workflow | folder, folder, hf_mirror}`).
With `hf_mirror` (the lookup's flag; the page sends the setting, or for a Chinese interface
true while it is unset) Hugging Face files are looked up and fetched on hf-mirror.com, and
without it on huggingface.co, whichever host the link names. The mirror sends networks
outside China back to huggingface.co; the lookup follows such a redirect once for the size
and SHA-256.

## Model import

`api/model_import.py` takes model files the user drops on the models page. A browser gives a
dropped file's name, size, time and bytes but never its path, so `POST
/anomalous/import/inspect` gets the name, size and time with the file's header bytes, and,
asked from this computer (`local_guard.is_local`), looks for the same file (name, size, time
within 2 s) in the Downloads and Desktop known folders and two subfolder levels below. A
found file gets an in-memory token; the client never sends a path. What the file is comes
from `model_kind.py`: the safetensors header's tensor names, shapes and kohya/modelspec
metadata, or a GGUF's `general.architecture` and tensor names; `.ckpt/.pt/.pth/.bin` are never
opened (the user picks the type). Types without a folder in this ComfyUI are not offered.
Files of the same name already in that type's folders are listed. `POST
/anomalous/import/identify` hashes a found file in a thread and asks Civitai by SHA-256 (base
model, model and version name) and the scanned-model hash index for an identical copy.

`POST /anomalous/import/place` (local only) moves the found file into `{type, root, rel}`:
a rename on the same drive, else a copy through `<dest>.part` checked by size, then the
original is removed (or kept with `keep`). `PUT /anomalous/import/upload` (local only) streams the request
body (not limited by ComfyUI's upload size) into `<dest>.part` and renames it when the size
matches. Both check the destination like downloads (`resolve_within`, model extension, free
space) and never replace a file: a taken name becomes `name (2).ext`. A failed copy or
upload removes only its own `.part`. Each import clears the file-list caches and adds a
`model_import` activity entry; the page then scans the new files. The destination the page
proposes follows the download settings' folder (`{base}` = the base model's folder). An upload
answers with a `token` for the copy, as `inspect` does for a found file: when the base model was
unknown and the folder is by base model, the page has `identify` ask Civitai and, if it names one,
`place` moves the copy into that folder before the scan. `identify` notes the hash it read
(`known_hashes.py`) and `place` carries the note to the new place, so the scan that follows
takes it instead of reading the whole file again.

## Tidy check

`api/model_placement.py` serves the models page's Tidy view. `GET /anomalous/placement/check`
also answers `loose`: files right in a type folder (no subfolder) with a known base model, from
the model's info (`get_metadata` baseModel: Civitai or the user's edit) else its header when
`sure`; a scan record whose files do not list the file it was saved for (`lists_file` on its
`anomalous_file_identity`, kept by scans before v1.63.3) gives no base model. The page keeps
those its folder rule puts in a base model folder. The same check
walks every import type's folders once (a folder listed under two types counts for the first;
real paths deduplicated) and reads each header through `model_kind.inspect_file`, kept in
memory per path, size and time. A file whose header names another type than its folder, only
when `sure`, is misplaced; it goes to the same relative path in a folder of that type, on the
same drive when one exists. `works` marks a whole checkpoint in the diffusion models folder
and a lone drawing model in the checkpoints folder (the checkpoint loader reads it as a
diffusion model), which still load there. A file a node pack here reads from its folder (`PACK_READERS`: an
Anima LLLite, `form` "lllite", in controlnet while ComfyUI-Anima-LLLite's node is loaded) is
not misplaced. Identical files are grouped by SHA-256: the scan's (metadata) hash, or
one computed earlier this run; files of one size whose hash is unknown are only counted
(`unchecked`) unless `deep=1` reads them. A group whose copies sit one per folder type, each
loading there, is `shared` (one copy per loader, none extra), not a duplicate. `POST /anomalous/placement/move` (local only) moves the model with
`model_import.destination` and `move_into` (never over a file: " (2)") and then its sidecars
(`SIDECAR_SUFFIXES`; none when another model in the folder shares the stem), reports those that
could not follow (`left`), clears the file-list caches and logs `model_move`. Removing a copy is
`/anomalous/delete_model` (Recycle Bin, sidecars along).

## Metadata and cache behavior

The output gallery keeps one ordered directory snapshot for at most ten seconds
and 50,000 images. Page requests reuse it; explicit refresh and image deletion
invalidate it immediately. Larger inventories are returned normally but not cached. A page filters one inventory and derives its video switch from that same snapshot. PNG search and MCP details accept independently readable API nodes and disregard malformed sibling nodes. Details report unreadable entries separately from readable nodes beyond the preview limit.

Metadata and embedded safetensors-header hashes may be cached only in a bounded
cache. The key includes the model's real path and the physical `size`, `mtime_ns`,
and `ctime_ns` signatures of the model and relevant sidecars. Return independent
copies; never expose cached mutable dictionaries or lists.

A LoRA Civitai gives no trigger words for gets the words its own header suggests
(`header_words.py`): the scanner keeps them in the `.info` it writes as
`anomalous_header_words`, and drops them when Civitai's record brings `trainedWords`;
metadata gives them as `headerWords`, never inside `trainedWords`, and model search (the
page's and the AI's) finds them. Listing reads no header for them. `GET
/anomalous/model_guide` (`api/model_guide.py`), asked when the model details open, reads the
header of a LoRA scanned before the words were kept, and returns the author's example settings
and, for a diffusion models / unet file of a family in `api/model_profiles.json`, the text
encoder and VAE it needs with the file of that name found here (by name only, never a claim
that it is the right file). The model is named by type, folder index, subfolder and file name;
being a read, other devices may ask too.

Folder listing inventories a directory once with `os.scandir()` and preserves
preview priority: `.preview.*` before bare same-stem media. Avoid an `exists()`
sequence for every candidate when the directory inventory already has the
answer.

Preview URLs use the selected preview file's stable nanosecond modification time
as the cache version. Do not append `Date.now()` or random request tokens during
ordinary listing. A changed file must change its URL; an unchanged file should
remain browser-cacheable.

Preview lookup tries a contained exact relative path first and recursively walks
the library only for unresolved basename fallbacks. This locates presentation
for a model value already supplied by ComfyUI; it is not Model Check discovery.

Balanced grid thumbnails are derived, longest-edge 512 px WebP files in
`<user folder>/anomalous/cache/card_thumbnails` (not ComfyUI's temp folder, which
ComfyUI empties on every start). The cache is keyed by source real path and
physical signature and capped at 256 MiB with oldest-accessed eviction; the
settings page reads its size (`GET /anomalous/card_cache`) and empties it
(`POST /anomalous/card_cache/clear`). A video cover's card image is its first frame
(`variant=poster`, decoded with PyAV, which ComfyUI ships); the card shows it until
the video plays. Listing a model type queues the covers without a card image for one
background thread, one decode at a time, at most 512 waiting. The original mode
serves source covers, and detail views always use originals. Derived media never
modifies or sits beside a user's cover; unsupported, animated, or failed inputs
fall back to the original (a video without a readable frame has no poster).

## Model sidecar and cover lifecycle

Sidecar handling is non-negotiable because it can destroy user metadata or
media.

- Where the side files are is `model_sidecars.py`'s to say: every path to `.info`,
  `.anomalous.json` and `.civitai_bak.*` goes through it (`find` to read, `target` to write,
  `existing` / `follow` to move or delete), since they may be beside the model or in the
  folder's `.amb` (Settings → Models & Network, `SIDECAR_LAYOUT`). A file is written where it is
  already, so a folder moved half way never has two copies. Covers and other tools' files
  (`.civitai.info`, `.yaml`, `.txt`) are always beside the model. The folder tree leaves `.amb` out.
- A cover is Civitai's when its SHA-256 is the one the scan noted in the `.info`
  (`anomalous_cover_sha256`) or it is a copy of a `.civitai_bak.*`. A scan saves Civitai's
  picture straight as the cover (fetched under a working name first) and notes it; it keeps a
  `.civitai_bak.*` only while the user's own cover shows. Setting a custom cover first moves
  Civitai's picture aside as `.civitai_bak.*` (the restore source), then changes `.preview.*`.
- Cover reset first restores `.civitai_bak.*` to `.preview.*` (then notes it and drops the
  copy aside); a cover that is Civitai's already stays. Otherwise it may
  remove `.preview.*` only when a bare original cover can take over. If the
  preview is the only image, preserve it and return a visible warning. Reset
  never silently downloads from the network.
- Physical rename is `model_sidecars.rename_model` for the editor and the scan alike: the model and
  every recognized sidecar move to the new stem, or nothing does (what moved is put back). A stem in
  use by any model file or sidecar raises `FileExistsError` first. When a model with another
  extension shares the old stem, the sidecars stay with it and the renamed one gets copies. The
  editor renames before it writes the edits, and takes the rename back when they cannot be written.
  The scan writes `backup_rename_log.json` after each file; `--undo` goes through it newest first, by the
  same function. A scanned file is a copy to clear away only when it is another file with the same
  SHA-256: a name that differs in case alone, or a link, is the model itself. Model
  deletion may clean sidecars only after the main model is successfully deleted.
- Foundation components—`vae`, `vae_approx`, `clip`, `text_encoders`, and
  `clip_vision`—are never physical-rename targets. UI and all backend entry
  points enforce the same denial.
- Model files are `MODEL_EXTENSIONS` in `model_sidecars.py` (re-exported by `api/model_constants.py`; `.safetensors`,
  `.ckpt`, `.pt`, `.pth`, `.bin`, `.sft`, `.gguf`); listing, counting, search and
  lookups test names with `is_model_file()`, without case. They are never
  sidecar suffixes. Cleanup must not delete a same-stem model with another
  extension. If such a sibling remains, ambiguous stem-keyed sidecars remain.
- Rename/delete/reset uses centralized immutable suffix tuples and a constant
  number of exact-path checks (both places for the plugin's own files). Do not walk,
  glob, index or call the network for these operations; only covers (small) are hashed,
  to tell Civitai's picture from the user's.

Keep product wording precise: deletion cleans sidecars; rename migrates them.

## Backend implementation rules

- Prefer standard-library and existing ComfyUI facilities; missing optional
  dependencies must fail as a localized capability, not break plugin import.
- Use `os.path`, `pathlib`, `os.sep`, or normalization helpers for paths. Avoid
  hand-written backslash replacement.
- Update an existing `.civitai.info` dictionary rather than overwriting it with
  a one-field object.
- Large input collections use a JSON `POST` body. Do not place them in a query
  string or pass them as command-line arguments on Windows.
- `tests/` holds the plugin's tests (how to run them: `docs/guides/testing.md`,
  `tools/run_tests.mjs`). Runtime code never imports it.

## Experimental native engine

`api/evolution_engine.py` runs the release executable built from `engine/src/main.rs`.
Without arguments the binary accepts one 64 KiB JSON request over stdin, replies on stdout
and reports failure on stderr. Protocol 2 workers advertising `modes: ["serve"]` also accept
one bounded NDJSON request and return one JSON result (or `worker_error`) per line on inherited
pipes. There is no network listener. Python serializes exchanges, retries transport failures
in one-shot mode, and reaps the worker on binary replacement, sandbox switches, shutdown or
60 seconds of inactivity. Inside a sandbox all new indexes live in its own `amb-next` directory. The switch drains queries and excludes new pipe and one-shot exchanges until the copy is removed. Rust reuses up to eight SQLite connections keyed by canonical path
and file identity. Older protocol 2 binaries continue to use the one-shot contract.
GET `/anomalous/evolution/health` reports availability, the detected and expected
protocol versions, a reason, which worker is used (`source`: `local` or `downloaded`) and
whether an official build exists for this computer (`platform`); Settings shows it
(`ui_settings_engine.js`) and asks only this computer as it opens. Probes are cached by executable path, mtime and
size. Missing, incompatible and failed workers fall back to Python for output history,
model candidates, combo references, source-image keeps and proof sheets. The Python
history reader uses a bounded metadata cache and scans the directory on demand.

A compatible local release build takes precedence over the per-platform, per-protocol
worker in `user/amb-next/bin`. `POST /anomalous/evolution/download` requires a local,
same-origin JSON confirmation. It uses the configured AMB proxy and only follows HTTPS
redirects on the GitHub release hosts. The checked-in release tag fixes the source.
Download, SHA-256 verification and a protocol probe all finish before atomic publication.
There is no background download or request during startup. The sandbox denies this write.

`api/model_history.py` derives the output root and the database under
`user/amb-next/model-history-v1/<root digest>.sqlite`. GET `/anomalous/model_images`
accepts a model filename, offset, limit (1–200) and refresh (0/1); omitting limit
preserves the full legacy list. The response retains each original URL and adds
filename, subfolder, mtime, total, skipped, issue and the number of parsed files.
Each nonempty page supplies its zero-based start and the first and last bookmarks in
sort order. Supply the first as `before` for newer neighbors or the last as `after`
for older ones, with offset zero and the same filter. Bookmarks encode the exact
nanosecond timestamp in decimal and the relative index key after the first colon.
The rank and rows come from one transaction even if the original row has been removed.
`engine/src/history.rs` reconciles additions, replacements and removals in one SQLite
transaction. Between full checks (ten seconds or manual Refresh), the host supplies PNG
names from the last eight completed ComfyUI jobs. A new job updates its saved files and
the job cursor in the same transaction. A gap or oversized receipt triggers one full
check. Direct filesystem edits are picked up by the next full check. Only the host selects paths for filesystem reads. Bookmark
keys are bound as SQL text. Windows reconciliation reuses metadata from directory enumeration.
Up to four workers read changed PNGs. Links and Windows reparse points are excluded.
`engine/src/png.rs` reads ComfyUI prompt chunks, skips pixel payloads and limits
chunk count, text size and inflation. A bad PNG contributes to the skipped count.
An incomplete directory walk rolls back. Filename matches are not hash verification.

On this branch `api/model_media.py` stages a custom cover before publication. It
moves prior user previews into a fresh `.amb/amb-next-covers/previous-*/` directory
beside the model, preserving names and bytes. A known Civitai cover uses its
existing recoverable backup name. A failed publish restores the prior active
previews. Cover and model-import publication share `rename_new` in `api/path_utils.py`.

`api/output_models.py` resolves library folders from registered ComfyUI types. The
three POST routes under `/anomalous/output_models/` accept relative selections.
`candidates` groups requests by model category and looks up names and recorded sizes;
`open` returns the selected catalog detail. `verify` compares one file’s SHA-256
with the image record in a background thread, rejects overlapping verifications,
and follows the host's local-change permission. A mismatch returns no model.
`engine/src/candidates.rs` traverses each requested root once per batch. It ignores
hidden AMB directories and directory links and returns up to twelve candidates per
reference, ordered by path, name and size. An optional relative-path filter searches all matches. Browsing reads filesystem attributes,
preview locations and local notes. The model body is only hashed on request.

`api/store_changes.py` arms local Windows directory change handles before a full keep snapshot. Each read checks directory identity and pending changes. Changed, linked or remote stores use file validation. If a write preserves the file signature, a capable worker rebuilds the keep indexes; older workers use the Python reader for that snapshot. Sandbox switching closes all handles.

GET `/anomalous/kept_images?filename=…&subfolder=…` reports one picture, with optional
`kind=recipe` or `kind=combo` to look up just one type. Combos share the Rust JSON
projection with recipes and keep a separate `user/amb-next/combo-sources-v1` cache.
A whole image menu uses one `kept_image` worker call with three independent cache files. MCP details share this lookup. For 2–50 results, one `kept_page` worker reconciles each store once and runs ordered image lookups against a read snapshot of each SQLite database. Python validates prompt candidates; a missing worker or failed index uses the full saved-card reader, with errors logged. Empty pages skip the stores.
The prompt material index keeps only source-image associations and timestamps. Matching
candidates are validated by the existing material reader in descending timestamp and filename
order. If prompt indexing fails, the host logs the reason and consults the existing material
list. The gallery-wide list and single-kind requests retain their contracts.
The notebook reader skips hidden migration records and selects the first matching filename
in list order. Without the binary, lookup uses the existing Python notebook reader.
`POST /anomalous/save_notebook` with `action=keep` checks the source and publishes
a new filename exclusively under the host lock. `action=rename` updates only the name
on the current disk record. Verified model choices on structured combo keeps are rechecked against the source PNG slot, file identity and ComfyUI folder priority before creating the record. The host patches only the matching model widget or active LoRA row and slot value; receipts are never persisted. `GET /anomalous/notebooks?filename=…` reads one record. Delta parsing and recipe keep semantics
are described in [Workflow Recipes](recipes.md). A successful model verification returns a
process-local receipt and the platform-native workflow widget value.

The model_images endpoint accepts an optional literal path substring named filter. Count and page queries apply the same predicate to the cached relative PNG path. Filtering accepts both path separator styles and ASCII case variants.

Health advertises `ops: ["kept_all"]` so older workers can skip unsupported full-list calls. A separate combo-list index preserves empty legacy display names independently of the single-image menu. The `kept_all` worker operation reconciles each source store once, scans in the public list’s priority order and sends prompt filenames to Python for schema validation. The full gallery route falls back to the Python reader when unavailable. MCP image search marks each page `kept_checked`, including pages with zero keeps.

`api/engine_worker.py` keeps independent named worker channels (`default` for interactive queries and `bulk` for batch ops) with separate locks, child processes, 60-second idle timers and a 4 MiB request frame cap; `close()` and `stopped()` drain and stop every active channel. `api/evolution_engine.py` forwards an optional `channel="default"` kwarg from `invoke()` while keeping `EXPECTED_PROTOCOL_VERSION = 2`. `api/gallery_index.py` batches cache-miss rows (up to 512 per call) through `gallery_facts` on `channel="bulk"` (computing `promptTags` in Python for NFKC/CJK parity and converting `search_record` sets for `image_search._term_matches`), falling back transparently to `gallery_fields.read()`. `api/model_catalog.py` fetches unique existing model roots in one `folder_trees` call on `channel="bulk"` and validates completeness before substituting `_folder_tree()`.

`engine/src/combo_models.rs` projects plain combo model records, saved model slots, fixed widgets of known built-in loaders and Power LoRA rows into a separate SQLite index. The shared record reconciler reparses changed JSON and drops removed files. GET `/anomalous/notebooks/by_model` matches category and relative path, and root index when recorded. The host supplies the combo directory and the database under `amb-next/combo-models-v2`. Linked widget values are excluded. Each match indicates whether its root index was recorded. MCP can ask for both model relations in one protocol-2 `model_relations` exchange, with at most three output paths and three combo summaries. Workers without this capability use the independent lookups. The optional filter matches literal substrings in combo names or indexed LoRA paths before pagination. Each page returns up to 12 combos and eight LoRA rows per preview, plus the first matching path for a longer stack. Invalid or oversized records are counted; the index retains their diagnostics.

Private token allocation reserves each new mapping under the task storage lock. A caller flushes the current task at completion so overlapping responses and privacy adjustments retain their mappings.

模型可见性、主模型选择和完整素材选择器共用 `ai_toolbox_catalog.models()` 的短时缓存。只有完整选择器会读取搭配、配方和素材。

`list_saved_prompts` 使用与搭配相同的精确名称优先规则；`prompt_by_id` 优先复用选择器缓存，冷查时只读命中的素材，保留已有的搭配、配方提示词 ID 和同名优先级。

保存的方案按原文检索；MCP 预览保留字面标记及换行，超长字段通过 `truncated` 列出。私密任务封存文字，普通任务存在隐藏模型时，正面和负面文字中的尖括号标记单独封存。

`material_schema.prompt_plan_text()` 依据 `web/modules/prompt_composition.js` 的版本、分轨、开关及已合成判断读取本地方案；已有正文直接采用时保留其字面空白。

## Stylesheet bundle

`api/style_bundle.py` registers `GET /anomalous/styles.css`, keeping `web/styles.css` as the single source-of-truth manifest and fallback. It validates every `@import` target strictly inside `web/styles/`, rewrites relative asset `url(...)` references to `/extensions/<plugin>/...` (including legacy `url('assets/...')` rules pointing at `web/assets/`), caches the UTF-8 bundle and strong SHA-256 ETag in memory under a lock keyed by `(rel_path, st_mtime_ns, st_size)` signatures, serves `304 Not Modified` on matching `If-None-Match` with `Cache-Control: no-cache`, and runs all disk work via `asyncio.to_thread()`.

## Extracted backend modules (line-limit hardening)

- `api/backup_routes.py`: HTTP route handlers (`export`, `file`, `inspect`, `apply`) and `register_routes` extracted from `api/backup.py`; delegates back through the `backup` module so existing monkeypatches remain effective.
- `api/mcp_tool_registry.py`: shared MCP `ToolError`, `MAX_LIMIT`, schema helpers, `build_read_tools`, `tool_text`, `call_tool`, `retext`, and `_failure` extracted from and re-exported by `api/mcp_tools.py`.
- `api/ai_task_results.py`: pure task record repair (`_mend`, `_stop_running`), formatting (`_short`, `_about`, `summary_of`), media resolution (`_output_media`), and step-result helpers (`_model_result`, `_download_result`, `results_of`, `_count_of`) extracted from and re-exported by `api/ai_tasks.py`.
