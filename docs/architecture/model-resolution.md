# Model Identity and Scanning

Read this document for Model Check, workflow provenance, missing-model recovery,
hash caches, Civitai metadata resolution, or model scanning. The rules as a whole, in plain
words (what counts as the same model, the confidence levels, foundation components, download
sources), are in `docs/guides/model-check-rules.md` and its English copy `model-check-rules.en.md`; keep all three in step.

## Identity boundary

Model Check recovers the same physical model referenced by provenance embedded
in a workflow or image. Local renames and path differences are the problem it
solves, so names cannot also be its proof.

Allowed automatic evidence is:

1. plugin-carried cryptographic hash;
2. exact physical byte size only as a disambiguator for that hash;
3. the model category required by the target widget.

Without a hash, one unique in-category size match is only a candidate. Model
Doctor shows it, but it cannot redirect the node until the user takes that
candidate. A confirmation is the person's choice: it is remembered for that
workflow (see "Put back on opening" below), never as proof that the files are the
same. Several files with the requested hash are copies of one file: the copy with
the saved file name is returned, else the first by path (`copies` says how many).
A file with the hash but another size than the record means the record contradicts
itself: an identity conflict, rejected. Files of the same size whose hashes differ
are other files: `{"found": False}`, not a conflict.

Paths, filenames, source filenames, display/custom names, previews, workflow
fingerprints, and fuzzy/visual similarity never establish identity. They may
be used only after identity is established to return a local dropdown value,
locate presentation media, and verify the value against ComfyUI's native choices.
One exception, for ordinary models only: when the workflow carries no record at
all (a workflow saved without the plugin), the single file of the same name
among the widget's own choices is offered as a candidate (`via: 'name'`); a
size-only candidate whose name also matches is shown as likely (`via:
'name-size'`). Both take a press on their row and never count among the files
put in at once. Several files of that name leave the model ambiguous.

Foundation components—`vae`, `vae_approx`, `clip`, `text_encoders`, and
`clip_vision`—are hash-only automatic-recovery categories. Byte size alone
cannot automatically repair them, and they are never offered by name. When size provenance is available it may be
shown as the same explicit manual candidate, but a supplied hash mismatch never
falls back to a filename or size-only guess.
This is a Model Check confidence boundary, not a scanner-support boundary. The
scanner may traverse any active registered model folder and can still
calculate a local hash when Civitai has no matching record. Sparse or ambiguous
remote metadata is a reason to require cryptographic identity, not to exclude
the category from scanning.

An existing native combo value remains loadable even if a foundation component's
current local hash differs from stored provenance. Model Check shows a
non-blocking identity-change warning instead of declaring the node missing or
replacing it. If the value is absent, redirection requires one exact in-category
hash match. Missing or ambiguous evidence remains unresolved for manual action.

Slash normalization of a value that already has an exact native-option
equivalent is representation normalization, not discovery. The resolver must
never append a foreign or cross-category value to `widget.options.values` merely
to claim success.

`api/resolution_index.py` caches directory membership by filesystem identity and modification time
for up to five seconds (one current listing per directory, at most 512 directories). Each lookup checks the current model size and
file version, including linked targets. SHA-256 evidence uses the same sidecar selection and
identity checks as model details. The separate cache holds up to 8192 scalar hashes keyed by the
model and selected sidecar versions. Clearing metadata or switching sandbox clears both caches.
Only an exact-size candidate without known evidence can trigger a full-file hash. A file that
changes during hashing is discarded, and sandbox checks never write a fallback sidecar.
The native index checks the resolved root before opening its database, including Windows
short-path aliases to a sandbox that has already closed.

## Frontend provenance cache and injection

`window.anomalous_hash_cache` maps model widget values to exact SHA-256 and size
records. It is fetched by the optional resolver from `/anomalous/all_hashes`.
Relative-path and basename aliases exist only when unambiguous; if two files
share an alias but differ in identity, omit that alias. Lookups prefer the full
widget value before basename fallback.

After a scan writes new metadata, `window.anomalous_reload_hashes()` refreshes
the frontend cache.

The first read starts with ComfyUI's page and is never awaited in `setup`: ComfyUI shows its
page only after every extension's setup. What needs the whole cache awaits
`window.anomalous_hashes_ready` (saving a workflow, the AI's model check); a workflow serialized
before keeps the fingerprints it had, and the history takes the new ones without a step
(`tests/hash_start.mjs`).

When provenance injection is enabled, the compatible active graph constructor's
`serialize` path writes
`extraObj.anomalous_hashes[node_id_filename] = {hash, size}` for known model
widgets. The cache covers ordinary models and foundation categories. A
foundation component without a recorded hash receives no size-only provenance.
The same pass writes `extraObj.anomalous_model_sources`: links the workflow keeps
win; a model present here without one gets its own information's link (the
editor's first, else Civitai's), marked `auto` so a newer one replaces it; links
for names no node holds any more are dropped. The live graph is never changed.
The share-code export may leave the links out.
A missing compatible graph API disables only injection and recovery integration,
not the main browser.

Exact-path checks are limited to preflight confirmation that an already resolved
local value exists. Backend discovery constrains candidates to the inferred
category and intersects saved hash/size evidence. One unique in-category
size-only match is returned as a confirmation-required candidate; it is never
an automatic result. Multiple equal-sized candidates remain unresolved. A real
hash/size conflict is rejected.

## Metadata association

A Civitai `.info` record can describe multiple physical files, such as a model,
text encoder, and VAE. `get_metadata()` selects the matching `files[]` entry by
exact physical byte size. An unmatched entry may be used only when it is the sole
hash candidate. Never take the first SHA-256 or select among entries by filename.

Metadata refresh is enrichment, not identity mutation. Offline generated
metadata includes the discovered hash, but consumers still associate the record
with the current physical file through the established size/name rules; array
position is not identity.

## Scanning

A scan (the scan page) runs outside the aiohttp event loop and identifies a model through
the established fallback sequence:

1. use existing valid file SHA-256 metadata when the scan does not request refresh;
2. otherwise calculate the complete file SHA-256, never a ModelSpec header digest;
3. if the remote service has no record, infer a bounded local base-model family
   from tensor/header fingerprints and write offline metadata.

`model_identity.py` owns digest validation and the `anomalous_file_identity`
sidecar record: algorithm, file scope, digest, physical size/mtime, and computed
source. ModelSpec hashes may describe tensor content and are never full-file
identity ([specification](https://github.com/Stability-AI/ModelSpec)). Old locally
inferred sidecars without this record keep their display data but need an explicit
scan or successful on-demand SHA-256 check before supplying identity again.
Successful on-demand verification preserves existing notes and remote metadata.
Imported workflow provenance stays intact; it must match valid local file evidence.

Remote metadata requests are part of an explicit user-initiated scan. Local
browsing and offline inference remain usable when the service is unavailable.

Physical rename conflicts are non-destructive. If the generated target filename
already exists, hash both complete files. Deletion is allowed only when their
full SHA-256 values match. Distinct files with the same generated display name
are both preserved.

## Resolution execution

The frontend finds unresolved workflow nodes and sends provenance hash, byte
size, and inferred model category to the batch endpoint, falling back to the
single-item endpoint if batching fails. Requests are grouped by the exact model
category tuple so the backend scans each group once, but every result retains
the same hash, size, category, conflict, and ambiguity rules.

If a size-selected candidate lacks cached hash metadata, the backend may hash it
on demand. Only an exact hash match establishes identity; successful discovery
may write offline metadata for later reuse.

After a hash match—or explicit confirmation of a size-only candidate—the
frontend refreshes ComfyUI's native combo definitions and accepts the returned
path only if it is present in the target widget's choices. Then it updates the
dropdown through the node's widget hooks, which also clears ComfyUI's
missing-model mark.

The check reads every drop-down naming a model file, and rgthree's Power Lora Loader's
switched-on rows, which are no drop-downs (`powerLoraRowBoxes` in `lora_nodes.js` shows each
as one: ComfyUI's LoRA list as its choices, a fix changing only the row's LoRA). The
fingerprints a saved workflow carries (`hash_resolver.js`) and a picture's model search
(`api/image_search.py`) read those rows too.

A model that is not here can also be found in ComfyUI-Manager's model list (the installed
Manager's `model-list.json`, `api/manager_catalog.py`): an entry of the same file name whose
SHA-256 matches the workflow's fingerprint is a certain source and is downloaded like the
others; an entry of the same name with no fingerprint to check is offered as "Download by
name", marked as such, for the user to decide. The page says where each link comes from.

Checking itself never changes the workflow (`model_check.js`).

A model that is not here can be downloaded from the page when its source names one
exact file: Civitai by the workflow's hash, or a file link the workflow carries. The
download is checked against the SHA-256 before it gets its name, so a wrong file never
lands in a models folder; the file keeps the workflow's name, and nodes are pointed at
it only when it went to another folder than the workflow says.

Provenance-rich workflows skip the redundant full filename-to-hash cache refresh.
Legacy workflows without injected provenance may refresh it for compatibility.
This is an I/O optimization only and does not change identity evidence.

Civitai lookup by hash may resolve a model/version page and route mature content
to the configured domain. Hash-detail UI may compare and copy workflow and local
hash/size values. Neither presentation feature changes recovery rules.

## Put back on opening

`model_check_open.js` runs in ComfyUI's `afterConfigureGraph` for every load (a
file, a picture, a tab, the startup restore). ComfyUI awaits it before its own
`runMissingModelPipeline`, which scans the live graph, so whatever is put in here is
never flagged; and since `afterLoadNewGraph` takes the change tracker's first state
after it, the workflow does not count as modified. It checks without reloading
ComfyUI's model lists and puts back, unless Settings turns it off:

1. `fixable` entries (one hash match, or only slashes differ);
2. entries the person chose a file for in this workflow before (`model_memory.js`:
   per workflow id, else by the workflow's model values as opened; a pick keeps the
   file's hash so a renamed copy is followed through the hash cache; a pick whose file
   is gone is shown, not applied).

The before-configure hook captures the serialized workflow id before the host generates
one. A file with its own id cannot inherit another named workflow's choices by signature.
Each asynchronous check retains the graph and load generation it started on. The opening
derives its final rows from the successful widget writes and the first lookup. Undo checks
the current values, restores only unchanged writes and uses one memory-aware result for
the banner and any visible doctor page.

A check slower than three seconds lets the workflow open; the put-back then follows
as its own Ctrl+Z step. One bar says how many and why, with Undo (`undoPutBack`),
which holds for that workflow until the page reloads (tab switches reload the graph
and would otherwise put them back again). A remembered choice is recorded when a
missing model's box (watched from opening) changes to a value in its choices outside
Model Check's own put-back: the page's buttons, the model picker, or ComfyUI's
drop-down. Choices are offered for the same file name in another workflow only as a
suggestion. The memory file lives in ComfyUI user data
(`anomalous_model_browser/model_check_memory.json`), re-read before each write so
another tab's choices survive; the review console's sandbox holds it
(`holdOpenCheck`). Same-name and same-size candidates still go in only on a press;
the page can take all same-name candidates at once, each counting as a choice. A
scan with "fix the open workflow" on puts hash matches in when it ends.

ComfyUI's own per-node model list (`properties.models`, as in official templates)
may carry `hash` with `hash_type` SHA256; with no AMB record, that hash is the
workflow's record for the model.

## Known-model matching (Ways & example workflows)

Ready-made blocks (`api/reference_blocks.py`), their "installed" badges, and the
example workflows (`api/example_workflows.py`) resolve recommended/required models in
`api/block_models.json` through one shared matcher (`api/model_match.py`):

1. **Exact identity first (Layer 1)**: check physical byte size (`os.path.getsize`) as an
   $O(1)$ fast-reject, and only when the size matches verify the full-file SHA-256 via
   the bounded memory cache, verified sidecar hash (`get_metadata`), `known_hashes.py`, or
   on-demand `model_identity.file_sha256` (read-only; routes run it in `asyncio.to_thread`).
   Renamed or mirror-downloaded files match deterministically, while corrupt or
   wrong-version files sharing the canonical filename never pass `_installed`.
2. **Open fallback (Layer 2)**: when no local file matches a known digest (future versions
   or compatible community models), fall back to compatible basename/version matching
   guarded by header inspection (`model_heads.inspect` rejects confirmed non-LLLite
   `.safetensors` files on LLLite loaders). Never hardcode a single filename as the sole
   identity check for a recommended or required model.
