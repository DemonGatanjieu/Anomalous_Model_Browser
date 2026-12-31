# Current Architecture Decisions

This index records concise reasons for enduring product and architecture
boundaries. It is not a changelog. When a decision becomes obsolete, update or
replace the record and rely on Git history for the former implementation.

## AD-001 — One command, exclusive browser entries

The floating trigger, action-bar button, and Extensions command share one
`openBrowser()` command and one browser instance. Presentations are mutually
exclusive, while the Extensions command always remains as a recovery route.
Native ComfyUI command/keybinding infrastructure owns shortcut recording and
modal guards.

## AD-002 — Recipes are templates; notebooks are immutable instances

A Workflow Recipe is the authoritative workflow template. Parameter Notebooks
are immutable generation-value snapshots attached to a recipe and browsed inside
its Parameters tab. The Node Assistant may reuse those snapshots for a selected
same-type node, but this does not replace full-skeleton recipe application.

## AD-003 — Recipe canvas actions follow graph scope

Recipe cards and detail views append partial recipes because their open required
connections make them composition fragments. Complete, independently runnable
recipes load through ComfyUI's workflow path and therefore open as a new canvas
in the current frontend. Structural editing remains a separate, explicitly
confirmed workflow.

## AD-004 — Recipe save hides implementation policy

Save collects identity, notes, tags, and cover/source image. Presentation pins
and snapshot policy are implementation choices, not per-save questions. Legacy
pin data is preserved without exposing a control; new recipes default to none.

## AD-005 — Model identity excludes names and previews

Model Doctor automatically proves identity through provenance hash and required
category; byte size may disambiguate that hash. A unique size-only match is a
manual candidate, never proof or an automatic redirect. Hash/size conflicts are
rejected. Local paths, filenames, display names, previews, and similarity are
presentation or post-resolution routing data. This boundary prevents silent
substitution after local rename or across categories.

## AD-006 — Foundation components are hash-only recovery categories

VAE, VAE Approx, CLIP/Text Encoder, and CLIP Vision files can commonly share
sizes or ambiguous names. Automated redirection therefore requires one exact
in-category hash match. A size-only candidate may still be shown for explicit,
confirmation (AD-037 remembers it as the person's choice for that workflow, never as proof). Existing native combo values remain
usable with a visible identity-change warning when provenance differs. This does
not restrict scan coverage: scanning may calculate hashes for any active
registered folder, including categories whose Civitai metadata coverage is weak.

## AD-007 — Recipe origins and local availability are separate

Official origin metadata can be refreshed or edited independently of saved
identity. Exact-path availability checks and previews describe the current
machine; they do not rewrite imported provenance or activate a local match.

## AD-008 — Prompt roles prefer unknown over a guess

Automatic prompt role tracing follows only allowlisted native prompt,
conditioning, and consumer nodes. Unknown third-party nodes are opaque. Legacy
full-value recovery must be exact and unambiguous, and users may store explicit
recipe-scoped overrides.

## AD-009 — Recipe-to-model navigation is recoverable and exclusive

Model detail temporarily replaces all main content surfaces while retaining a
small recipe return token. Back reconstructs recipe detail; unrelated navigation
abandons the token and cleans stale state. The transition never closes the outer
browser or exposes model detail beside Node Assistant.

## AD-010 — Parameter selection must identify both panes

The active Parameter Notebook is visible in the list and in a right-pane banner
with name and timestamp. Requests are selection-tokened so stale gallery results
cannot overwrite the new notebook. Sidebar input/button rows must remain usable
in the narrow docked layout.

## AD-011 — Output discovery remains bounded and user-refreshed

Recipe matching inspects at most the newest bounded set of PNG metadata and has
no persistent index. The main Gallery scans on open and refreshes manually. This
avoids background polling and hidden indexing cost while retaining predictable
freshness.

## AD-012 — Licensing and branding are separate

The standard MIT `LICENSE` applies to project-owned code and documentation.
`TRADEMARKS.md` separately governs the Anomalous Model Browser name and official
branding. Project-specific restrictions are not appended to the MIT license.

## AD-013 — Beta guidance is scoped to experimental workflow features

Workflow Recipes and recipe-powered Assistant presets carry localized backup and
data-safety guidance until an explicit stability decision removes it. Stable
Node Assistant model replacement and LoRA insertion are outside that warning.
Notices distinguish single-node preset application from full-skeleton Parameter
Notebook application.

Status (2026-10-09): ended with v1.60.0, the first release not marked beta. The
in-app beta notices had already been removed.

## AD-014 — Architecture documentation is state, not history

Architecture documents change only when an owner, data flow, interface contract,
persistence format, security boundary, or critical invariant changes. Ordinary
fixes do not append “unchanged” entries. Git is the implementation history;
`CHANGELOG.md` is user-facing release history; `docs/architecture/lessons.md` holds
only durable recurring traps.

## AD-015 — Recipe model mutations update all identity representations

The authoritative workflow widget, structured model reference, and node-scoped
Model Doctor Hash index form one mutation boundary. Local matching updates all
three through the archived full-recipe path. Partial append remaps Hash records
with node IDs and rolls them back with the inserted graph. Personal model notes
are recipe-scoped presentation data and may be excluded from package export.

## AD-016 — The audio page manages one speech engine

The audio page is built around GPT-SoVITS through the separate Anomalous_TTS
node pack: its characters, emotions, pronunciation and sampling defaults live in
the node's own settings, and the Script Director can run a script without the
canvas. The F5-TTS voice library (files under `input/F5-TTS`, upload, romanization,
Load Audio drags) was removed rather than kept as a parallel engine, so the page
teaches one set of rules. A zero-shot voice (one clip, no trained model) belongs
in Anomalous_TTS as a character kind, not as a second engine here.

## AD-017 — The browser is a rail of pages with a home page

Navigation is one narrow icon rail: a home page, the image pages (models, gallery,
workflows, materials), the audio pages (voices, audio gallery), the canvas tools and
settings. The rail replaces the header tabs, the image/audio toggle and the tool bar
under the folder list, so the list column holds only a list and can close without
hiding any command. Each page decides whether it has a list; the open state is
remembered per page and narrow windows start with it closed. The home page offers
tasks rather than a manual: each card opens its page, and a first visit lands there.
AMB stays the chore layer around ComfyUI (AD-016 keeps one engine per page); a new
page earns a rail entry only when it is a place users return to, not a one-off tool.

Later (1.64.2): the rail keeps a core (Home, Models, Gallery, Workflows, Model Check) and More
holds the other pages and tools, each with a pin to keep it on the rail. One layout for everyone,
no old/new switch: a new install starts with the core, an upgrade keeps what that browser and the
user's files show was used, Voices comes with Anomalous_TTS, and the user's own pins win from then on.

## AD-018 — The activity log records what Anomalous changed, without undo for now

Users need to see what the plugin did to their canvas and files. File changes are
recorded on the server, after a write request succeeds, from one table of routes,
so a new write route is logged by adding a line there. Canvas changes are recorded
without each action reporting itself: a press inside Anomalous takes a snapshot, and
the difference is logged when the user next presses or types outside it, so the
user's own edits are never attributed to the plugin. Opening another workflow is
logged as that, not as removed nodes. The log is bounded and never fails the action
it records. Undo comes later and only for changes that can be reversed safely
(canvas values, renames); deletions go through their own confirmations instead.

## AD-019 — No Civitai browser inside Anomalous; imported files are put in place

New users' trouble is not finding models but knowing which folder a downloaded file goes
in. A Civitai browser inside the plugin would not reach many users (Civitai is often
unreachable from mainland China, where most models come from LiblibAI, cloud drives and
chat groups), would mirror a large site's search, filters and content rating, and would
show its picture feed inside the plugin. Instead the plugin takes a file from wherever it
came from: dropped on the models page, it is told apart by its header (never by running
it), checked against Civitai when that answers, and moved into the folder its type and
base model call for, with every guess shown and changeable before anything moves.

## AD-020 — Downloads extend Model Check's evidence rules; ComfyUI-Manager is a catalog

A missing model is downloaded only from a source that names one file, asked in turn:
Civitai by the workflow's hash, a link the workflow carries, then ComfyUI-Manager's model
list by file name. The list carries no hashes: it answers where a file of that name can be
fetched, never whether a local file is that model, so it is never evidence for local
recovery (AD-005). With the workflow's hash every source must show the same SHA-256 (read
from the host, Hugging Face's headers) before the file counts; a different one is refused.
Without a hash nothing can be checked before or after the download, so a name is at most
"maybe": one list entry of that name and of the node's type is offered as "Download by
name", marked as such, never in Download all nor the MCP's downloads. Foundation components
(AD-006) follow one rule: a name alone only ever proposes, and their same-name candidate
needs a second, independent piece of evidence: the same size for a local file, the
curated list's entry of the right type for a download; the user still presses. Where no
source answers, the plugin opens a search (Hugging Face) for the user rather than pick a
file of a common name itself. The full rules in plain words are in
`docs/guides/model-check-rules.md`.

## AD-021 — A combo remembers; it never changes a value

A combo puts back exactly what was saved: models, LoRA strengths, CLIP skip, prompts and
every other value of its nodes, never node defaults in their place and never values the
plugin chose. A different value is a different combo, made by setting it on the canvas
and saving again. A picture kept as a combo therefore keeps the nodes that made its
sampler's model and prompts as a node structure, values untouched (a workflow without a
sampler falls back to the older main model, LoRAs and positive prompt). Placing a combo
only adds a new group; nodes already on the canvas are never changed (their values are
changed in Current node). Current node lists a combo's values beside the other saved ones: only
the user's press there puts them in, one node at a time, and the combo stays as it is. This is
one of the feature principles in AGENTS.md.

## AD-022 — What an AI does outside Anomalous is seen, not prevented

An AI app may run commands and scripts of its own next to Anomalous's tools; MCP shows a
server only the calls made to it, and Anomalous does not read another app's logs or
history. So it makes its own tools the easy way (the AI is told what each one covers),
asks the AI to say what it did elsewhere (`log_outside`, and rules the user pastes into
the AI app), and sees for itself what matters most: when the AI calls, it looks at the
top of ComfyUI's output and input folders for pictures no run saved and pictures
rewritten in place since its previous call, shows them in the task and tells the AI.
It never looks in the background, never blocks or undoes anything, and words it as
something the user may have done. Anomalous itself never overwrites a file.

## AD-023 — A save belongs to a canvas, and outlives it

A save is a whole workflow, kept as it was, so it needs nothing from the canvas it came from.
A group of saves goes with one canvas through a key of Anomalous's own in the workflow's
extra, because ComfyUI's workflow id is shared by copies and all zeros in some files; a file
that does not carry the key yet is found by its path. Writing the key is not a change, so a
saved workflow does not start asking to be saved. Closing the tab or deleting the file leaves
the saves in place and only the user removes them, to the Recycle Bin; a group past its most
stops taking more and drops nothing. With the canvas open a save goes back in place, as one of
ComfyUI's undo steps; with the canvas gone it opens on a new tab and the group goes on there.
Opening a save on a new tab while its canvas is open is a branch: a new canvas with saves of
its own. Saves are a working history, not finished work: a workflow card made from a save is a
copy, and the two never affect each other. That is the only way out of the saves and there is
none in: presets and combos joined to saves were tried and took more to keep sensible than they
gave, so nothing but the canvas makes a save, and a save only becomes a new card. The Saves page
shows them by canvas and runs one canvas at a time, in the order of the saves; what is clicked
after goes behind it on ComfyUI's queue, so there is no queue of our own to keep.

## AD-024 — Anomalous has no nodes of its own

Everything Anomalous puts on a canvas is ComfyUI's own or from a node pack the user already has,
so a workflow made with it opens on a ComfyUI without it. A LoRA stack, asked for by users, is
therefore a chain of ComfyUI's loaders by default, and rgthree's or Easy-Use's node where that is
installed; a stack node of ours would be simpler to build, and would tie every workflow to us.

## AD-025 — Cards, examples, ways and skills are layers, not pairs

An AI looks from the top down and stops as soon as it can: the user's cards (whole routes they
ran), the official examples (whole routes for an install with no cards), the ways (one job each,
built by Anomalous, where the values live), the skills (how to think about a job, no values). A
light model should stop at the first two. They are not kept one to one: every way with its own
example and skill would be a lot to maintain for little. The one rule is that a lower layer says a
thing once and a higher one points at it instead of copying it; where an example must carry a
way's values to run alone, a test keeps the two in step. Examples stay few on purpose: a plan
gets a version per model family only when the loaders differ, and each version is its own
workflow, so one route per card still holds.

## AD-026 — What the cloud AI may not read, a model on this computer reads

Privacy mode leaves the AI app blind to prompts and pictures; the user is its eyes, which costs
them clicks. The darkroom helper gives that reading to a model on the user's own computer, and
two rules keep it from becoming a way out. It talks to a loopback address only (checked when kept
and when read, no proxy, no redirect), so nothing it is sent can leave. And what it says about a
picture reaches the AI app only as a fixed list of checks with a few allowed words each; free
words are dropped, because a description is the picture again. A prompt it writes leaves as a
token, like any prompt. It is an extension: off until the user picks a model, and Anomalous
installs and downloads nothing for it.

## AD-027 — Users pick from Anomalous's tools; they do not add their own

The tool list sits in the AI's context every round, so a user may offer an AI app fewer tools:
Anomalous's short set or their own pick, named in the address. A tool is never added by the user:
it would run someone else's code inside ComfyUI, and privacy mode could not seal what such a tool
sends. An AI app can connect other MCP servers beside Anomalous for that. A set only shortens the
list; the full list stays the default, because a task handed over in Anomalous needs the workbench.

## AD-028 — What an AI sees of a model is the model's, chosen once

Privacy mode used to decide for all models of a task at once: every name a token, or none. Whether
a name says too much belongs to the model, not to the task, so the user chooses it once on the
model (kept in its own `.anomalous.json`, moving with it) and it holds in every task, private or
not. A model nobody chose for follows the task, so nothing changes for a user who never chooses.
A hidden model keeps what an AI picks by (type, base model, the user's note) and loses what names
it: cover, description, notes, plain trigger words. Of a description only the paragraphs the user
ticks go where the rest stays home: an author's text is long, often off topic, and may name what
the model draws. Privacy mode itself becomes the recommended settings, one press away; covers
never go in a private task, whatever the model's choice, because a picture says more than a name.

## AD-029 — While the AI works, the canvas keeps the room; a card on it follows the task

Users want to watch the AI change nodes and links while it builds or runs, which AMB's window hides.
Making the whole window smaller was the obvious way and the wrong one: every page (models, gallery,
workflows, combos, prompts, voices, settings, the rail, the docked mode) would have to work in a strip
and get a second layout to keep. Instead the window steps aside and a small card on the canvas, beside
the saves bar and the job sheet's card, follows the task: what goes on now, and what waits on the
user (an OK, a short answer, a pause, a line to the AI). Anything bigger (comparing pictures, marking
areas, a plan, many options) goes back to the full workbench in one press. The card shows only while
an AI is at work or waiting on the user, never for a task that ended before the page loaded, and the
user's × holds until something new is asked of them; it never stops the AI. With the window shut the
card is the one place that says so: the toast for a panel or a gate is for a window open on another page.

## AD-030 — The card goes where the user looks; a chat in the AI app keeps it for gates; dropped workflows keep every node

Three follow-ups to AD-029, from use. People driving an AI from a terminal (Claude Code, OpenCode) look at
that terminal, not the canvas, so where the browser can (Chrome / Edge's Document Picture-in-Picture), the
card itself moves into a small window over every app and comes back when it closes; it is the same card,
not a second view to keep in step, and a browser without it just shows no button. An AI connected through
a set without the workbench (?tools=core) talks to the user in its own chat: its task is marked chat_only
and the card keeps away, but for a gate, since a download or file move waiting for Allow would otherwise
stall in silence; the user can still put such a task on the canvas from the workbench. Workflow files
dropped on the Workflows page are kept at once, without the save window: saving should not take four
steps. The recipe keeps the workflow exactly as the file has it; the detached graph is only read for its
settings, because LiteGraph's copy drops what nodes of packs not installed here carry, and a community
workflow must survive until those packs are.

## AD-031 — A hidden review console rehearses what needs an AI, in memory only

The canvas card, pure chat, the desktop window and a new user's rail can only be seen when an AI really works
or on a computer that never ran Anomalous, so checking them cost an AI session, tokens and a mess in the task
list. The author gets a console instead, hidden from users: no button, no setting, its code loaded only by a
key, five clicks on the version number or an address, so it costs others nothing. It rehearses the card on
made-up tasks through the card's own rules and drawing, not a copy of them, so what it shows is what users
get; a press on the card goes to the console and moves the task on as the server would, and nothing reaches
the server or the browser's storage. Another user's rail is shown without being kept. Theme and language are
the real switches (showing them otherwise would be a second theme system to keep), so the console puts them
back as they were when it opened, on Reset and on close.

## AD-032 — A first visit meets one button; the rest waits where it is looked for

(The first-run card and the tour are gone since AD-041, the rail's "More" since AD-048; the rest stands.)

Four places made a first visit heavy. The first-run card listed four numbered steps (the network, a Civitai
key, the scan, the tour) before anything was pressed; it is one line and one button now, "Scan my models",
which checks Civitai on the way. The offline scan, retry and proxy show only when Civitai does not answer,
and a key Civitai refuses only adds a note, because most users need neither; the key is still set on the scan
page and in Settings, and the tour waits for a press. Settings had eight tabs, five holding one card; there
are four now (Look & Interaction, Models & Network, Workflows & Tools, Backup & Help), and a link naming an
old tab opens the tab its card moved to, scrolled to that card, so no way in breaks. The right-click menus
start with the everyday entries (five on a node, four on the empty canvas, AMB's pages in one submenu), the
rest a switch or "Enable all" away; a menu the user already saved is left exactly as saved, since changing
someone's own menu on an update is worse than a long one. Home's four large cards (until AD-045) are the rail's four
working pages, so the two tell one story, and canvas saves lead the small cards. Workflows, canvas saves and
combos each say in half a sentence what they are and are not, where users meet them, since the three were
taken for one another.

## AD-033 — A calm three-tier Home, a floating welcome card that docks, and a folded Key option

(Replaced by AD-041.)

Putting the first-run banner, five secondary tool cards, the AI starter bar, a four-button help row and a
boxed feedback banner on Home stacked four competing visual weights below the four main cards and pushed
them down on startup. Moving the first-run flow into a centered welcome overlay inside the AMB window lets
the four main cards (with a matching 200 px square workflow illustration in the same palette) sit cleanly
at the top; as soon as scanning starts, the card tucks into a small bottom-right dock pill so the user can
keep browsing while models scan. Users who need gated or `civitai.red` covers still want a Civitai API Key
without hunting through scan settings, so an optional collapsed disclosure sits directly under the main
scan CTA for inline paste-and-save, and the finished dock shows a subtle "Add key & rescan" nudge only when
an online scan without a key actually missed covers or left models unmatched. Below Home's main cards and
"Let the AI do it", the five secondary tools fold into a persistent "More tools" bar and onboarding/feedback
links share one quiet footer line.

## AD-034 — First-visit guidance lives inside Models and Gallery, not Home click popups

(Replaced by AD-041.)

New users clicking Home's four main cards still need to discover non-obvious interactions once inside
(dragging model cards onto the canvas/nodes; dragging output pictures back to restore workflows or
searching by prompt/model). Blocking every card click with an intermediate explanation dialog stacks too
many modal interruptions on top of the welcome overlay and frustrates exploration. Instead, first-visit
guidance sits as a single dismissible inline tip strip (`ui_page_tip.js`, `page_tips_state.js`) at the top
of **Models** and **Gallery** — while **Model Check** and **Workflows** stay untouched since both pages
already carry inline explanations and empty-state walkthroughs. Upgraded browsers are left undisturbed
based on existing rail/legacy storage, dismissals persist per page in `localStorage`, Gallery's empty
state softens from a cold "Gallery is empty" notice into a clear next-step hint, and the hidden review
console previews both page tips in memory without touching storage.

## AD-035 — A blank sandbox stands in for the server, not for the pages

Walking through AMB as a new user, or opening someone's workflow whose models are missing, used to need an
emptied model library or a second ComfyUI. The review console's blank sandbox makes both a click away, and it
does so by standing in for the server rather than for the pages: while it is on, the page's requests to
`/anomalous/` are answered by a pretend server in memory (`review_sandbox_data.js`), so Home, the first-run card,
Models, the scan, Model Check with its download dialog and the Workflows page all run their real code, and what
the author sees is what a user would get, its gaps included (the Workflows page checks models by exact name, so
the renamed one shows as missing there while Model Check finds it by fingerprint). Nothing it does not stand in for
can reach the server: a change is refused and said so, uploads too, and AMB's keys in this browser's storage live in
memory. The user's canvas is never in front: the sandbox opens a temporary tab of its own, lists its own files in
that tab's model boxes, and closes it on leaving. A few modules gained a small "forget" entry
(`resetDownloadMemory`, `resetFirstRun`, `setPageTipSandbox`, `clearDoctorBanner`, `forgetCivitaiAnswer`,
`forgetSources`) because they keep what they read for the page's life; that is cheaper and safer than teaching each
page about a sandbox. None of it loads unless the console opens.

## AD-036 — The workbench rehearsal shares the review fetch registry

The AI workbench rehearsal exercises the normal timeline, task list and Stage interactions through the same
request shapes as real tasks. Mocking those components at the DOM boundary would bypass their data-driven state
changes, and independent fetch wrappers would break when the blank sandbox and workbench are switched off out of
order. The shared registry gives task rehearsal requests precedence, lets the sandbox answer its own requests
and restores the original fetch when the last rehearsal ends.

Fixture results carry self-contained SVG `preview_url`s. The rail, timeline, lightbox and Results can use the
same image without recreating ComfyUI's `/view` route or attaching actions that need real output files. The demo
store, AI preference overlay and preview drafts are discarded when rehearsal ends.

## AD-037 — Model Check puts back the same file and the person's own choices on opening

Dragging the same downloaded workflow in again used to bring back every red model, even after Model Check had
fixed it once: nothing was kept, and the one-press fix waited for a press each time. Model Check now runs in
ComfyUI's `afterConfigureGraph`, which ComfyUI awaits before its own missing-model scan, and puts back two kinds of
model there: the same file (one exact hash match, AD-005/AD-006; copies of one file count as it) and a file the
person chose by hand for that workflow before. ComfyUI then never marks those red, and since its history starts
after this step the workflow does not count as changed; one bar says how many and why, with Undo (which holds for
that workflow until the page reloads) and a setting to turn it off. A slow check does not hold the workflow up
(three seconds, then the put-back follows as a step of its own). Choices are the person's decisions, not
evidence: they are remembered per workflow (its id, else the models it opened with) in ComfyUI's user data,
shown as "your choice", never used to call two files the same, and offered to another workflow only as a
suggestion; a same-name or same-size candidate still never goes in without a press. This replaces "checking never
changes the workflow" and "a confirmation is for the current node only" from AD-005/AD-006.

## AD-038 — The AI workbench protects the floor without capping the ceiling

An AI workbench that accumulates conditional art-making rules ("start at X megapixels, upscale Y× at denoise Z") hurts both ends of the model spectrum: stronger models have their ceiling capped by single-model, single-GPU recipes they would otherwise reason past, while weaker models apply conditional rules out of context and repeat the same mistakes whenever the checkpoint, VRAM tier, or framing changes. Hardcoded numbers also rot as image models evolve.

The workbench therefore draws a strict line across three layers. First, **objective facts and deterministic error recovery** belong in the runtime: local state the AI cannot otherwise observe (real GPU VRAM, installed nodes and models, model-header parameter counts, missing links, and ComfyUI errors) plus source-verified crash recovery hints that surface only when that exact failure occurs and cost zero tokens otherwise. Second, **optional mechanical blocks (`api/blocks/`)** save tedious, error-prone node wiring without forcing the AI to pick them; a block enters the repository only after cross-sample verification on real hardware, and existing blocks must not point to nonexistent ones. Third, **conditional drawing heuristics do not enter global skills or default tool descriptions**: `api/skills/` stays small, toggleable, and reserved for objective or workflow-governance framing (such as privacy sealing, model-header size tiers, or showing a first pass before a staged redraw) that never overrides explicit user choices.

## AD-039 — Ways of writing prompts are the user's files, not AMB's code

What makes a good prompt changes with each model and each author, and what helps one model spoils another. AMB
therefore holds only checked facts (which parts a family needs, how its nodes connect) and gives everything else a
slot: cards and packs are text files in the user's folder, read through the tool that already gives skills, with
their own switch. AMB's own try-outs are offered the same way and are off until the user adds them. Packs by others
are named in one data file, credited, downloaded only on a press and never run; removing the file, or the entry,
removes every trace of them. A card for one model family is refused on another's canvas rather than left to the AI's
judgment. No tool is added for any of this: a new source is a file, not a tool.

A library of dozens of long chapters was installed and never used: from chapter titles an AI cannot tell which one
answers "the hand came out wrong". A pack is therefore cut into cards where it is read, and for one AMB offers, AMB adds
what is its own to give: groups, and one line per card on when to read it. The author's text is not copied into AMB, not
rewritten and not stored twice; the data file goes when the entry goes. AMB does not say that a card works: it says which
model it was written for, and leaves the rest to a try-out.

## AD-040 — Drafts are kept pictures, and AMB never becomes a drawing program

An AI can fix a composition far better with a picture than with words, and there are several ways to that picture: a
flat colour drawing, a grey 3D scene, boxes, or a drawing the user made elsewhere. None won in our trials; they are
techniques to pick from and to combine (on MOSS-Image one way did since: AD-049). AMB therefore keeps one thing, a draft: a picture in the control library with
what is known about it (boxes, words, masks) in the same file. Anything that can make a PNG or an SVG can feed it.

The user does not draw in AMB. They look, say what is wrong in their own words, and the AI draws a new draft; those who
do draw use their own program and import the result. No brushes, layers or handles are added: a small editor would be
worse than the program the user already has, and useless to the one who cannot draw. A changed draft is always a new
file, so an earlier version is never lost.

The 3D film set stays a separate program with its own repository and licence, Anomalous Stage. It hands its result to one
local address, and AMB works the same without it. AMB does not download, start or look for it: the drafts tab explains it and
gives the sentence with which the user's own AI sets it up, and learns that it works when the first scene arrives.
An SVG comes from an AI, so it is treated as hostile: rebuilt from known shapes and only ever drawn as an image. No
tool was added: drawing and placing go through `add_nodes`, the guide through `get_toolbox`.

## AD-041 — One getting-started list, ticked by facts, that a person or an AI can work through

Someone new met six guides: a scan card, a four-step first-picture card, a co-pilot tour, a spotlight tour of the window, tip
strips on two pages and a "try it first" starter. Each kept its own idea of how far the user was, in the browser, and
none knew what the others had done. There is one list now (`api/first_steps.py`): this computer, the models, a workflow that
runs here, the experience cards, the first picture. It ends with a picture, since that is what someone installs ComfyUI for.

A step is ticked by what happened (a scan ran, a workflow is open, a picture was made), kept by the server. So it does
not matter whether the user pressed the button, did it their own way or left it to an AI, and in which order. The AI's
way is an ordinary task the user makes with one press; `begin_task` and `get_situation` carry the step that is next while
that task is on, and nothing otherwise. No tool was added, and the tool list costs the AI not a word more. A step that is the
user's decision (which model to download, how much) says so, and the AI asks there and only there.

The list never blocks a page, never opens by itself for someone who already used AMB, and is gone once done; it can be
called back. Page tips and tours are not replaced: what a page needs explained belongs in the page's own words.
Home shows the list, one box to draw from or hand to an AI (AD-044) and what the user has gathered (AD-045). The other tools are on the pages they belong to (AD-048).

## AD-042 — Handing something to the AI is always one box (where it opens: AD-046)

There were six ways to hand something over, each with its own window: a prompt on a model, one on a picture, a canvas
window, a "to which task" chooser, six starter cards with a form each, and the co-pilot's own box. The same sentence
could be typed in three places, and what had been handed over was out of sight once the window shut. Now the thing
becomes a chip on the co-pilot's box with a ready sentence, and Enter sends it. While an AI works, the same box offers to
send it there. A form of its own is kept only where a box cannot hold what is asked: what to build from, a sealed prompt,
a script with voices. A new thing to hand over is one more small function beside the others in `ui_ai_handoff.js`, not a window.

## AD-043 — AMB opens the AI app with the words in it, and never sends them

A task reached the AI by hand: copy, find the app's window, open a conversation, paste. AMB now opens the app through the
link its maker documents (Claude, Codex, Antigravity, OpenCode), on a new conversation with the line already written. The
user presses Send: what an AI is told, and what it may cost, stays their act. Only apps with a documented link get a button;
a guessed one would fail without a word (DeepSeek Harness has a link that only shows its window: copied, as for any other
app). OpenCode's link must name a folder, where its AI may change files unasked: it gets an empty one outside ComfyUI, never
the models or workflows. A page is never told whether an app came up, so the line is always copied on the same press and
the page says what to do if nothing did. AMB does not start an AI in the background, nor wake one whose turn has ended:
it would spend the user's allowance without a press.

One wait is the exception, and only once the user turns it on ("Waiting for runs": "AI comes back"; the default is still that
they tell the AI). A run takes minutes, and an AI that polls for it spends more than one that sleeps. Many AI apps keep a
command going in the background and call their AI again when it ends; so the AI leaves a command that ends when the run does.
The app does the waking, AMB only answers a request on this computer. Nobody can promise that an app wakes its AI, so AMB
looks whether it came, and gives the user the line to copy when it did not.

## AD-044 — Home is one box: say what to draw; an AI is one of two ways, not the entrance

Home had doors to rooms and nowhere to say what one came for. Someone without an AI app met a line about AIs; someone with
one had to know the co-pilot. Hiding what concerns AIs until one is connected was considered and dropped: nobody finds what
is not shown. Now there is one sentence and two buttons, "Draw it" and "Hand to AI", and both are always there.

"Draw it" is not a second workflow engine. It fills the prompt of a workflow that exists (AMB's one-pass example on the
user's model, one they saved, or the open canvas) and queues it, off the canvas, so nothing the user has open changes.
It decides three things and shows each: what draws (changed with one press), the English a model that reads only English
is given, and the steps and cfg, which come from the model author's own example pictures. No strength, style or added
word is chosen for the user. The picture carries its whole workflow, so everything AMB does with a picture works on it, and a
result worth keeping becomes an ordinary workflow card.

## AD-045 — Home shows what the user has gathered, not what the plugin can do

Home's four large cards named four pages the rail names already, each with a sentence about its features. What AMB is for,
keeping things and using them again, was said nowhere, and drafts, prompts and combos were behind "More", where only someone
who knew of them looked. The cards are now six tiles of the user's own things, with how many and the latest few. An empty one
says in a sentence how the first comes in, so it teaches exactly while it is needed. Model Check left Home: it
shows itself when a workflow lacks a model. Where the rest is: AD-048.

## AD-046 — The AI workbench is where the person is: in the window while it is open, beside the canvas when it is not

The AI page was a wall of cards with nothing to do on it. Pressing one closed the window and opened a column beside the canvas;
the way back opened the window again; and a third form, full screen, had what the page lacked: the tasks at the left, the
conversation beside them. Five forms of one conversation, and which of them came up depended on a remembered choice. Now there
is one element with two places and one rule: whoever opens a task, it opens where the person already is. The page is the
workbench (tasks, conversation, the box to start from), full screen is gone (AMB's window can be made as big), and one
button each way moves the same task between the page and the canvas. AD-029 stands: while an AI builds, the canvas is a
press away and keeps its room.

## AD-047 — The canvas is read by what its boxes hold, not by a list of node packs

There is no end to node packs, and a reader that knows nodes by name is out of date with every new one. A box that chooses a
LoRA says so itself: in ComfyUI and the packs looked at (Easy-Use, Impact Pack, KJNodes, Comfyroll, rgthree) every one had
"lora" in its name, and its list is ComfyUI's own. So AMB reads the box, the list and the type of the link; ComfyUI's own nodes
are supported in full, other packs' as far as that goes. Names are kept only for a few much used nodes that cannot be read so
(rgthree, Easy-Use, Efficiency), and one is added on real reports, not in advance.

What is read this way is sometimes incomplete, so it is worded for that. Prompt Studio once said that a LoRA was "taken off the
canvas" when it had been on another workflow: wrong, and sure of itself. A LoRA not recognised costs the user a word typed by
hand; a false statement costs their trust in the true ones. What cannot be told is left unsaid, and what is told changes
nothing until the user presses (the words that go with a LoRA the user swaps, and Model Check, AD-037, are set apart).

Where the wires say nothing or mislead (a wireless bus, a pack's own pipe), the user says it: a text box is marked positive,
negative or to be left alone from the node's right-click menu, and the mark, kept in the workflow, goes before what AMB makes of
it. That one door stands for the many readers of special nodes that are not written.

## AD-048 — The rail is the places to go, always the same; everything else is on the page it belongs to

Fourteen functions stood side by side on one level. Putting nine of them under "More", with pins, hid them without sorting
them: a user had to know a name to look for it, and to manage which icons to keep. Two people's rails differed, so
no guide or number key could say where something is.

The rail now answers one question, where do I want to go: Home, Models, Gallery, Workflows, Prompts, Poses, the AI workbench.
What one does, instead of goes to, is a button where it is needed: the scan on Models, Model Check on Workflows (and by itself
over a canvas that lacks a model). Workflows, combos and saves are three ways to keep something for the canvas and were taken
for one another, so they are three tabs of one page, each with half a sentence on what it keeps. Current node is empty without
a node, so it opens from the node. The activity is on Home. Voices is the one entry that comes and goes, with the node pack it
needs, and stands last so that no other place or key moves.

There is nothing to arrange: no pins, no "More", no layout to choose. A new function gets a rail entry only when it is a place
of its own that people go to on purpose; otherwise it goes on one of these pages. The pins kept in a browser are not read any more.

## AD-049 — On MOSS-Image one way to compose comes first; 3D scenes and drafts are beta helpers

Several rounds of trials with grey 3D scenes, SVG drafts, skeletons, boxes and words, checked by a second AI, came to one steady
answer for MOSS-Image: name every person and thing with its place and its colour, then give each a box. The card and the
model profile start there and say so in the same words. Listing five techniques side by side, as before, left an AI to pick a
slow one first.

The 3D film set and drafts stay as they are and carry the word Beta: they are there for the boxes measured from them, and
for a pose words cannot say. MOSS looks at a draft by default; it no longer paints over one unless the user picks that, since
those pictures came out flat. Skeletons and control LoRAs for MOSS are not mentioned to the AI at all: slow, easy to
get wrong, and nothing in the trials showed them better than words plus boxes. Other models keep their pose and depth ways.

The trials are closed. They open again for a new model, or for a real picture that this way cannot make. Samples were small
(two or three seeds each), and the card says so.

## AD-050 — Tab on the canvas draws first and puts on second; what comes next is counted, not reasoned

Many workflows are a node or two short, and finding and wiring those takes longer than knowing what one wants. Tab offers them.
What follows a node is counted from the user's saved workflows and ComfyUI's templates on this computer. An AI would need an
account, seconds and tokens for something that a count gets right in the first three about nine times in ten (a small sample: ten
workflows of one user), and a trained table would have to be shipped and grow old.

A guess never changes the canvas. The first Tab only draws; the second puts it on as one undo step. Where several wires would do,
the input stays open and is named: one wrong wire costs more than one left to the user. No value of a node there changes. A piece
that cannot run is shown with what it lacks, but a ControlNet is not mentioned when the base model is not known for certain.

What Tab offers looks as it will when it is put on: ComfyUI draws the nodes itself, with the values they will have, on a sheet over
the canvas. ComfyUI's own way to show a node before it stands (its ghost placement) adds it to the graph first, which this must not.
The view stays while the user goes through the list; each choice having its own best view made the canvas jump at every step.

Looking at the rest of the canvas to weigh the count was tried on 656 templates and left out: three points in a hundred better for
the first three, no better for the first. One plain rule stands instead: nodes for a video, a sound or a 3D model come last unless
the canvas has one. The pieces are three; more come only when people miss them.

A combo is a part of a workflow that is not finished yet, and that is why Tab can use it: the wires it was cut from say where it
goes. The user's own combos therefore stand before what is counted. They go in as they were kept, no value changed (AD-021). One
whose models are for another base model than the canvas's is shown last and says so; when either is not known, it stays with the
others. The cards of the Characters page are not offered: a card is a person to look up, a combo a piece to build with, and neither
replaces the other. On an empty place Tab offers the combos that wait for no wire, then the loaders a workflow begins with.

## AD-051 — AMB and ComfyUI give each other copies of workflows; nothing is kept in step

ComfyUI keeps workflows as plain files in its own list; an AMB card is more than that (a cover, presets, versions, its pictures).
People have both and have to remember which one is where. So the Workflows page shows ComfyUI's list as well, opens a file from it
as ComfyUI would, and either side can have a copy of what the other keeps.

A copy, never a link: keeping the two in step would need a rule for which one wins when both changed, and whatever it chose, someone
would lose work without having pressed anything. For the same reason a file of that name is never written over; the copy gets a
number, unless the file there is the same throughout. A file opened from ComfyUI's list is saved by ComfyUI, where it was.

One list for both, not two parts of a page: a ComfyUI file is looked at, compared and opened like a card, with nothing kept. A
cover, a tag or a preset has no place in ComfyUI's file, so the first of them saved makes a card, and the page says so. Making a
card for merely looking would fill AMB with copies nobody asked for; asking first would be a question about something that harms
nothing. The two count as the same workflow with the same name and the same values, or when the values are those AMB's card had
before it was changed there: the page then shows AMB's, the later one. (First both were shown as soon as either changed; a user who
put a missing model in with one press found the workflow there twice.) One changed in ComfyUI holds something AMB has not. When its
name and the workflow's own id say it is still that workflow, there is one card all the same, which says it was changed there; the
card's versions show what is different and take it over with a press, what was there before staying a version. Without an id it
stands beside AMB's: a name alone proves nothing.

ComfyUI's files are read through a route of ours that only reads, and written through ComfyUI's own (`/userdata`), which refuses a
name in use by itself. The sandbox does not write there: it could not take the file back when it is left.

## AD-052 — A combo card is of one thing, and the user says of what

Superseded by AD-053 on the same day, before any release. What stays: the kinds are a character, a style and a scene, at most one of each
goes into a picture, the words of every card exactly as saved; the user says what a card is, never the server; what cannot be carried
over or will hardly work is said before drawing and never a reason to refuse; a note is one free text, not fields.

## AD-053 — A character is someone to look at and draw, not a set of parts

Superseded by AD-054 on the same day, before any release, in what the opened card shows first: models, notes and the core prompt are in
sight now, not folded. What stays: Combos and Characters are two pages over one file; a picture and a name make a card; AMB sorts the
prompt and only offers what it is unsure of; a LoRA goes with the outfit it was made for; a card keeps copies of its pictures.

Two needs had grown on one card. Combos save effort: a few nodes, or a model with its LoRAs, put on a canvas in one go. A character, a
style or a scene is something one makes and returns to. With both on one card, opening a character showed a prompt, a main model and
strengths first, which reads like a workflow. They are two pages now: Combos as it was, and Characters (设定集), where nothing speaks of
models, prompts or the canvas; those are behind ⋯, in the combo's editor, for who wants them. The file is the same (`about` says which
page), so a combo moves over and back with one press and no word or number changes (AD-021 stands).

A picture and a name make one. Everything else is added when it is wanted, by a ＋ at the end of its row; there are no empty fields to
fill in. The picture's prompt is sorted by AMB, not by the user: only what is surely about looks, clothes, pose, style or place goes
there, and what could be two things is offered, never put in. An outfit or a pose may be a name alone, and the name is what is drawn.

Models came back on the page the same evening, asked for by the user, as something that is added like everything else: a LoRA goes with the one
outfit, pose or style it was made for and is used only while that is chosen; a card's own stand folded behind how many there are. The words
a LoRA knows are offered, never written in by themselves.

Reference pictures are for the user's eyes, and the page says so beside them. Few of the models people use here read a reference; a
picture that seems to steer the drawing and does not is worse than none.

A card keeps its own copies of its pictures. People clear their gallery, and a character without a face is lost.

## AD-054 — Everything on a character's card is in sight, in the order one thinks of it

The maintainer's decision, from a prototype drawn for it. What is on a card is what the user gathered: who the character is, words that work, which LoRA
breaks above which strength. Folded behind "2 models" it was forgotten, and three rows of empty boxes said nothing. So the opened
card shows all of it, in this order: who it is (`bio`), the words that always go along, the models with the user's own notes, and one stage for what
changes from picture to picture, one kind at a time (outfits, poses, styles, scenes). A part with nothing in it is a line of text with a
way to begin, never an empty frame. The left side keeps the picture and what is put together in sight.

The page is a library of what the user made up and nothing more (the maintainer's decision of 2026-12-29, "taking away"). For a short while it had
a bar at its foot that drew what was chosen; the bar, the picture it put in place of the cover and the choice of a model for it are gone. Drawing at a
press is Home's box, wires and values are the canvas, and a third place to do it made this page answer for models, encoders and control
nets. What is put together leaves in two ways, both at the top right: `placeCards` puts it on the canvas, `castToAi` gives it to the user's AI, which is
the only solid button on the page. Since the same day its tab says Beta and the page rests: faults are mended, nothing is added until
it has been used for a while. Kept to that, a part of it (outfits, styles) can later become a module of its own without a drawing path
to untangle.

Rules that hold it together:

- The new fields are additions to the combo's file: `bio` (a card without one shows its `note`), `note` on a model or a style, `control_ref` on a pose,
  `ecosystem` on the card; a card that is a group of nodes has its notes in `model_notes`, by the model's path, beside the nodes. Nothing else is rewritten, and no strength, word or number changes by reading or by a note (AD-021).
- A card has one page and no second editor behind it (the maintainer's decision of 2026-12-29). The combo editor was reachable from here for two things, another
  model in a node group and the negative prompt; both are on the card now, the first saved at once with an Undo, the second only where there is one.
  Which file a node loads is the user's choice to change; its numbers and wires are not touched (AD-021).
- The base model on a card says what the card is for and is a label. Something chosen for another base is pointed out where it is chosen (its tile, the line
  under it), never replaced or held back, and the page does not say that everything fits.
- LoRAs need a main model to go behind on the canvas. When no chosen card has one, the user is asked for this once and the card stays as it is; no
  model is picked for them.
- A pose is bound to a skeleton, a depth map or a draft of the library by its id. The AI is told which one; the nodes put on the canvas are without it, and
  that is said. A skeleton shows the pose, so the pose's name stays out of the prompt unless words are written.
- An AI gets the card in words the user can read first. What it answers is offered on the card and goes in with a press, only where
  the card has nothing like it, and comes out again with another. No tool of the AI's writes to a card by itself.
- What is not there yet is quiet, so that what is there can be seen (the maintainer's decision of 2026-12-29). A note not written is two pale words,
  not a yellow strip; nothing chosen shows no summary; an empty row of the stage shows pictures the card has, one press away from being
  its first outfit or pose. Titles are names, without numbers or remarks. A model's base is shown only where it is not the card's.
- The buttons that change a model or take it off show while its card is pointed at, as the cover's does, and always on a touch screen. Pressing the
  card itself does nothing: a note and a strength are written there. A model this computer does not have keeps its button in sight, because
  that one has to be changed.
- The page stays where it is, the second tab of Workflows; the rail does not change (AD-048).

## AD-055 — Tab in the middle of a wire answers for that one socket; two wires by hand make a habit

Someone drawing a wire has already said what they want to go on from and where it should stand. So Tab, pressed before the button is let go,
answers for that socket alone and puts the new node where the wire hung, moved only as far as covers nothing. An output that feeds
something already gets a second branch: a wire drawn out of it asks for one. Putting something in between stays with the picked node's Tab.
Until Tab is pressed ComfyUI's drag is only read, and with the button let go everything is ComfyUI's as before.

With nothing to offer Tab leaves the wire in the hand and says so. ComfyUI's own search could be opened from here at once, and that was
tried on both canvases: it takes a made-up release, and over a node that release joins the wire to it without being asked. The button has to be
let go anyway, and that opens the search, or whatever the user has set in ComfyUI for it.

The list is short rather than full. What only the templates do, and all of them together seldom (a node that finds faces after a checkpoint
loader), is left out unless the user has done it. On 5,858 places in ComfyUI's templates, each template left out in turn, the right node is among the first
three as often as before; a sharper cut began to lose right ones.

What the user wires by hand counts beside their saved workflows and the templates (AD-050), so that someone who saves nothing is known too. Once
is a trial and is shown behind what is usual; twice leads what the templates do. A habit that saved workflows show many times over is not
turned by two wires. When an output goes elsewhere the older ones weigh a tenth less each time, so the order follows what is done now.

By hand means drawn with the mouse, or chosen in Tab's list, and still there after eight seconds. What a workflow, a combo, a template or an AI
brings on says nothing about the hand and is never counted. The count holds node types, a socket and a weight; each row is checked
against the nodes installed here, so that no prompt, file name or title could be in it even by mistake. It has no switch and no "forget"
button of its own: Tab's switch turns it off with Tab, and one more setting for something that corrects itself is one too many.

The list speaks ComfyUI's language, not one of its own. English is a switch in Settings and not on the list: who follows an English tutorial wants it for
good, and the list is for choosing nodes. What ComfyUI and the big packs leave untranslated gets a plain name in `node_labels.js`, only for nodes Tab
really offers; a pack's other nodes keep their author's name, since a guessed one could not be found anywhere else.
