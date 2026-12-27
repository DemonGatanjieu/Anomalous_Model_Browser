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

`README.md` (the front page) and `docs/guides/handbook*.md` (every page and feature; read_guide
reads it) are user-facing documentation and `CHANGELOG.md` is user-facing release history. None is the source of truth for internal architecture.

## Official template catalog

- `api/official_templates.py` reads bilingual package indexes and caches graph requirements. Each MCP query evaluates matching templates once against one dependency inventory, deriving counts, cards and missing items from the same reports. It bounds MCP discovery to five ready cards beside a search (up to the limit when asked by name, `official:`; a count and how to list them with no search word), plus `not_ready` (a count, and with a search word up to three others with what they lack).
- `api/template_dependencies.py` traverses active nodes and instantiated subgraphs, checks API nodes and compares typed model references against ComfyUI's current inventory.
- `api/official_template_routes.py` serves the catalog, diagnostics, thumbnails and the existing canvas reader's workflow envelope.

## Control library: poses, depth maps and drafts

- `api/pose_presets.py` owns the original BODY-18 coordinates in `api/data/pose_presets.json` and the custom PNG/JSON library. Optional `ratio` stores the original coordinate aspect of imports independently of output framing. Rendering and semantic adjustments both use it.
- Pose reads for rendering and pose mutations hold the sandbox switch lock across the file operation. The pose picker and MCP bridge share `latentSize` in `canvas_roles.js`. The bridge returns dimensions alongside the chosen sampler’s model. `add_nodes` resolves explicit pose options against that pair or the preset’s aspect.
- The same library keeps depth maps, ids `depth:<name>`, one PNG each in `user/anomalous/depths` beside `poses` (`KINDS` in `pose_presets.py`). They use the pose routes, sandbox, trash and rendering; a flipped depth map is only mirrored, and a 16-bit one is scaled to 8 bits. An asset read from a picture the user hides or blurs keeps that `veil`; a hidden one never reaches an AI.
- `api/pose_wiring.py` names the verified control models of each kind (`CONTROL_MODELS`) and the block that takes each ready picture (`PRESETS`: `control_pose_preset`, `control_depth_preset`). SD 1.5 has no verified depth model yet.
- `api/control_extract.py` reads a skeleton or a depth map out of a picture: one small prompt in ComfyUI's own queue under its own client id (never the page's, so nothing lands on the canvas), followed through `/queue` and `/history/{id}`, its own history entry removed once read. It cuts a workflow of the user's down to one `LoadImage` and one result, with a preview in temp in place of any save. The built-in ways are the blocks `extract_pose` and `extract_depth`; a block's `stand_ins` name the nodes that may take the place of a missing one.
- `api/extract_ways.py` keeps the user's own way for each kind: the file name of a saved workflow in `user/anomalous/extract_ways.json`. One that is gone falls back to the built-in way.
- `api/pose_actions.py` applies semantic edits to one BODY-18 person in an aspect-correct plane.
- `api/mcp_poses.py` validates destinations, guards personal poses, prepares drafts, offers on-demand guidance and asks the user before creating a copy.
- `api/pose_render.py` renders color skeletons, bounded previews and content-addressed ComfyUI input images.
- `api/pose_modules.py` lists local pose control choices and builds detached groups for manual placement, without sampler roles.
- `api/pose_routes.py` exposes the library, mutations, local model availability and the page's checked block (`POST /anomalous/poses/block`). The `control_pose_preset` block reuses the family-aware ControlNet and Anima wiring in `api/reference_blocks.py`.

Drafts are the library's third kind, ids `draft:<name>`, one PNG each in `user/anomalous/drafts`. What AMB knows of one lives in that PNG's own text under `draft`: its origin (`picture`, `svg`, `3d`), a summary, parts with a label, words and a box (0 to 1), small masks of people, and the drawing it came from. A draft always covers the size it is drawn at. Changing one makes a new one.

- `api/svg_check.py` rebuilds an AI's SVG from a fixed list of shapes and attributes: nothing that runs, loads or points outside the drawing goes through. It finds the named parts, and writes the masks of `data-behind` into the copy the page draws.
- `api/draft_notes.py` checks those notes, reads Anomalous Stage's box prompt, joins the parts of a drawing laid on another draft, and writes the box prompt for a size, escaped for ComfyUI's page (which reads `{ | }` as random words).
- `api/drafts.py` makes drafts: a drawing the open page rasterizes, on white or on an earlier draft, and the whole result of a 3D scene (`take_scene`: the grey picture with boxes and masks, the depth map, the skeleton).
- `api/draft_canvas.py` puts one to use through the blocks `draft_finish` (the base the sampler paints over) and `draft_reference` (the picture MOSS-Image looks at, its boxes in the words).
- `api/draft_routes.py` serves `POST /anomalous/drafts/import` (the handover of Anomalous Stage, a program of its own) and `/anomalous/drafts/block` (the library's button). Everything else of a draft goes through the pose routes.
- `api/mcp_drafts.py` is the AI's side of it inside `add_nodes` (`pose_id="draft:…"`) and `get_toolbox(skill="drafts")`: draw, show the user with a question, place. A draft over a picture of the user's own is never sent to the AI.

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

- [AI runs, canvas and saves](docs/architecture/ownership-ai-canvas.md)
- [Workbench, models and storage](docs/architecture/ownership-workbench-storage.md)
- [Browser, audio and workbench UI](docs/architecture/ownership-browser-workbench.md)
- [Model, gallery and workflow UI](docs/architecture/ownership-gallery-workflow.md)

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

Model links have one active scan record. The ordered source links and the user's edits live
in the user sidecar. Clearing a fetched record writes the scanner's unmatched state and leaves
covers in place. `web/modules/locales_model_sources.js` adds model-source and node-card labels
to the existing bilingual catalog.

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
