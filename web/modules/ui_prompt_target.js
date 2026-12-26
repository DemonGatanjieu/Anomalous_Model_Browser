/**
 * The prompt side of Prompt Studio: the prompt boxes of the prompt node last selected on the
 * canvas, with the box of the opposite role on the same sampler (positive first, each named by its node), edited in
 * place (each change is a node write and a Ctrl+Z step; Undo here takes the
 * studio's own changes back one by one), or a positive and a negative draft when there is no
 * such node, kept while ComfyUI stays open. The node stays the target when the selection moves
 * to empty canvas, another kind of node or the other node shown; selecting another prompt node switches to it, and
 * the ✕ beside the node's name switches to the draft. The boxes follow edits made on the canvas. A box whose text comes
 * by a link is edited where it is written (prompt_boxes.js promptPlaces), said above the boxes; where that is not one
 * place, a line in its stead says so and leads to the nodes it is written in.
 * While the job sheet's editor shows, its frame linked (job_sheet_link.js) is the target and the draft never is:
 * a tab for each canvas box the sheet changes ("正向 #6"), the box worked on shown,
 * written back to the frame; ‹ › go to the frame before and after. Picking on the canvas the node of a box in the
 * sheet goes to that box; another prompt node turns the studio away to it, with "Back to the job sheet" pinned at
 * the top. The sheet gone, the node edited before it (or the draft) comes back.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { materialNodeHeading } from './material_inspector.js';
import { applyNodeMaterialValues, selectedMaterialNode } from './node_material_actions.js';
import { attachStudio, linkFrame, linkedBox, linkedFrame, onFrameLink, studioAway, studioOnFrame } from './job_sheet_link.js';
import { partnerBox, promptPlaces } from './prompt_boxes.js';
import { button as domButton, el } from './ui_dom.js';
import { ROLE_KEYS, createPromptBoxEditor } from './ui_prompt_box_editor.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const POLL_MS = 400;
const MAX_UNDO = 50;
const ROLE_NAMES = { positive: 'promptStudioPositive', negative: 'promptStudioNegative' };

const button = (className, label, title, onClick) => domButton(className, label, onClick, title);

/** The places to edit for `node` (promptPlaces): its prompts, and with prompts of one role the box of the other on the
 * same sampler, the positive first. */
function boxesWith(node) {
    const own = node ? promptPlaces(node) : [];
    const role = own[0]?.role;
    const other = own.every(place => place.role === role) ? partnerBox(own[0]?.box ? own[0].node : node, role) : null;
    if (!other) return own;
    return role === 'negative' ? [other, ...own] : [...own, other];
}
const keyOf = places => places.map(({ node, box, role, writers }) => `${node?.id}:${box ? box.index + box.role : role + writers.map(writer => `#${writer.id}`)}`).join();
const takesPrompt = node => promptPlaces(node).length > 0;
const pickedPrompt = () => [selectedMaterialNode(app)].find(takesPrompt) || null;
const nodeName = node => `${materialNodeHeading(node) || node.type} #${node.id}`;

const inOpenGraph = node => Boolean(node?.graph && node.graph.getNodeById(node.id) === node
    && (node.graph === app.graph || node.graph === app.canvas?.graph));

/** Why a card of its role may not go into a box of `boxRole` ('' when it may). */
function refusal(card, boxRole) {
    const cardRole = card.role === 'negative' ? 'negative' : 'positive';
    if ((boxRole === 'positive' || boxRole === 'negative') && boxRole !== cardRole) {
        return t('promptStudioWrongBox', { card: t(ROLE_NAMES[cardRole]), box: t(ROLE_NAMES[boxRole]) });
    }
    return '';
}

/**
 * Fills `parent`. `owner` keeps the draft; `prefs` is the studio's { view, glossLang };
 * `onSave(text, role)` keeps a box's text as a card, `onSaveFrame(keep)` a job sheet frame's boxes (the link's keep());
 * `onFrame(linked)` says whether a job sheet frame is edited now; `tools` (how the words are shown and translated) and
 * `place` (beside the canvas, back to the window, close) stand in the head with the node's name.
 * Returns { addCard(card, text), valueFor(card), render(), positive() (the positive box's editor, or null), reveal(editor), node() (the
 * canvas node of that box, or null), markPacks(packs) (the word packs to find in the boxes) }.
 */
export function createPromptTarget(parent, { owner, drawer, scope, prefs, onSave, onSaveFrame, onFrame, tools, place }) {
    const draft = owner.promptStudioDraft ||= { positive: '', negative: '' };
    const panel = el('section', 'anomalous-ps-target');
    // Turned away from the job sheet to a canvas node: the way back, pinned at the top.
    const back = button('anomalous-ps-back-to-sheet', '', t('promptStudioBackToSheetHint'), () => {
        if (sheetLink) linkFrame(sheetLink, linkedBox());
    });
    const head = el('header', 'anomalous-ps-target-head');
    const label = el('div', 'anomalous-ps-target-label');
    const labelText = el('span', 'anomalous-ps-target-name');
    const toDraft = button('anomalous-ps-target-x', '✕', t('promptStudioUseDraftHint'), () => show(null));
    toDraft.setAttribute('aria-label', toDraft.title);
    const steps = [-1, 1].map(step => button('anomalous-ps-target-step', step < 0 ? '‹' : '›',
        t(step < 0 ? 'promptStudioFramePrev' : 'promptStudioFrameNext'), () => frameLink?.step(step)));
    label.append(labelText, ...steps, toDraft);
    const undoButton = button('anomalous-ps-mini', t('promptStudioUndo'), t('promptStudioUndoHint'), undo);
    const keepFrame = button('anomalous-ps-mini anomalous-ps-keep-frame', t('promptStudioKeepFrame'), t('promptStudioKeepFrameHint'),
        () => frameLink && onSaveFrame?.(frameLink.keep()));
    tools.append(keepFrame, undoButton);
    head.append(label, tools, place);
    const tabsEl = el('div', 'anomalous-ps-box-tabs');
    tabsEl.setAttribute('role', 'group');
    tabsEl.setAttribute('aria-label', t('promptStudioBoxTabs'));
    const note = el('p', 'anomalous-ps-target-note', t('promptStudioDraftHint'));
    const boxesEl = el('div', 'anomalous-ps-boxes');
    panel.append(back, head, tabsEl, note, boxesEl);
    parent.append(panel);

    let targetNode = null; // the node picked on the canvas
    let places = []; // what is there for it (promptPlaces)
    let shown = []; // those of them with a box, one for each editor
    let frameLink = null; // the job sheet frame shown
    let sheetLink = null; // the frame linked in the job sheet: shown unless turned away to a canvas node
    let frameBoxes = ''; // the keys of its boxes, as drawn
    let frameKeys = []; // the same, one for each editor
    let beforeLink = null; // the node edited before the job sheet, to go back to
    let seen = null; // the prompt node last seen selected
    let editors = [];
    let history = [];

    function setHistory(next) {
        history = next;
        undoButton.disabled = !history.length;
    }

    function undo() {
        const entry = history[history.length - 1];
        if (!entry) return;
        setHistory(history.slice(0, -1));
        try {
            entry();
        } catch {
            showWorkbenchToast(t('materialUndoChanged'));
            setHistory([]);
        }
        editors.forEach(editor => editor.render());
    }

    function nodeEditor(node, box, many) {
        const role = box.role === 'negative' ? 'negative' : 'positive';
        return createPromptBoxEditor({
            role: box.role,
            name: [many || !['text', 'value'].includes(box.name) ? box.name : '', shown.some(item => item.node !== node) ? `#${node.id}` : ''].filter(Boolean).join(' '),
            getValue: () => String(box.widget.value ?? ''),
            write(value) {
                try {
                    const applied = applyNodeMaterialValues(app, node, [{ index: box.index, value }]);
                    setHistory([...history.slice(1 - MAX_UNDO), () => applied.undo()]);
                    return true;
                } catch (error) {
                    showWorkbenchToast(t(error.message) === error.message ? t('materialApplyFailed') : t(error.message));
                    return false;
                }
            },
            refuse: card => refusal(card, box.role),
            onSave: value => onSave(value, role),
            prefs, drawer, scope,
        });
    }

    function draftEditor(role) {
        return createPromptBoxEditor({
            role,
            name: '',
            getValue: () => draft[role],
            write(value) {
                const before = draft[role];
                draft[role] = value;
                setHistory([...history.slice(1 - MAX_UNDO), () => {
                    if (draft[role] !== value) throw new Error('materialUndoChanged');
                    draft[role] = before;
                }]);
                return true;
            },
            refuse: card => refusal(card, role),
            onSave: value => onSave(value, role),
            prefs, drawer, scope,
        });
    }

    /** One box of a job sheet frame (`box`: {key, role, name}), read and written through its link. */
    function frameEditor(link, box) {
        return createPromptBoxEditor({
            role: box.role,
            name: box.name,
            getValue: () => link.read(box.key),
            write(value) {
                const before = link.read(box.key);
                link.write(box.key, value);
                setHistory([...history.slice(1 - MAX_UNDO), () => {
                    if (link.read(box.key) !== value) throw new Error('materialUndoChanged');
                    link.write(box.key, before);
                }]);
                return true;
            },
            refuse: card => refusal(card, box.role),
            onSave: value => onSave(value, box.role === 'negative' ? 'negative' : 'positive'),
            prefs, drawer, scope,
        });
    }
    const boxKeys = link => link.boxes().map(box => box.key).join('\n');

    /** In the stead of a box whose text is not written in one place: where it comes from, and the ways to where it is written. */
    function fedLine({ node, role, writers }) {
        const line = el('section', 'anomalous-ps-fed');
        const card = t(ROLE_KEYS[role] || 'materialPromptText');
        line.append(el('p', '', node ? t('promptStudioFedMade', { card, node: nodeName(node) }) : t('promptStudioFedOutside', { card })));
        if (!writers.length) return line;
        line.append(el('p', '', t('promptStudioFedEdit')));
        const ways = el('div', 'anomalous-ps-fed-ways');
        ways.append(...writers.map(writer => button('anomalous-ps-mini', t('promptStudioFedGo', { node: nodeName(writer) }), t('promptStudioFedGoHint'), () => {
            app.canvas?.selectNode?.(writer);
            app.canvas?.centerOnNode?.(writer);
            tick();
        })));
        line.append(ways);
        return line;
    }

    /** Edits `node`'s prompt boxes, a job sheet frame (`link`), or the draft (neither; never while the sheet shows). */
    function show(node, link = null) {
        targetNode = link ? null : node;
        frameLink = link;
        setHistory([]);
        places = boxesWith(targetNode);
        shown = places.filter(place => place.box);
        const nodes = [...new Set(shown.map(item => item.node))];
        const fed = shown.filter(item => item.into);
        const unknown = shown.find(item => !item.role && !item.box.role);
        panel.classList.toggle('is-draft', !targetNode && !link);
        panel.classList.toggle('is-frame', Boolean(link));
        keepFrame.hidden = !link;
        onFrame?.(Boolean(link));
        toDraft.hidden = !targetNode || Boolean(sheetLink);
        drawBack();
        drawSteps();
        note.hidden = Boolean((targetNode && !fed.length && !unknown) || link);
        note.textContent = !targetNode ? t('promptStudioDraftHint')
            : [...fed.map(item => t('promptStudioFedFrom', { node: nodeName(item.node), into: nodeName(item.into) })),
                unknown ? t('promptStudioMarkIt', { node: nodeName(unknown.node), positive: t('canvasMenuMark_positive'), negative: t('canvasMenuMark_negative') }) : ''].join(' ').trim();
        labelText.textContent = link ? t('promptStudioEditingFrame', { number: link.number() })
            : nodes.length > 1 ? t('promptStudioEditingTwo', { first: nodeName(nodes[0]), second: nodeName(nodes[1]) })
                : targetNode ? t('promptStudioEditing', { node: nodeName(targetNode) }) : t('promptStudioDraft');
        labelText.title = labelText.textContent;
        const frameBoxList = link ? link.boxes() : [];
        frameBoxes = link ? boxKeys(link) : '';
        frameKeys = frameBoxList.map(box => box.key);
        editors = link ? frameBoxList.map(box => frameEditor(link, box))
            : targetNode ? shown.map(({ node: own, box }) => nodeEditor(own, box, shown.filter(item => item.node === own).length > 1)) : ['positive', 'negative'].map(draftEditor);
        boxesEl.replaceChildren(...(targetNode ? places.map(place => (place.box ? editors[shown.indexOf(place)].element : fedLine(place))) : editors.map(editor => editor.element)));
        drawTabs();
        editors.forEach(editor => editor.render());
    }

    /** A frame shown: a tab for each of its boxes, only the box worked on showing. */
    function drawTabs() {
        tabsEl.hidden = !frameLink;
        if (!frameLink) {
            tabsEl.replaceChildren();
            return;
        }
        const boxes = frameLink.boxes();
        const at = Math.max(0, frameKeys.indexOf(linkedBox()));
        tabsEl.replaceChildren(...boxes.map((box, index) => {
            const tab = button(`anomalous-ps-box-tab is-${box.role || 'text'}${index === at ? ' is-on' : ''}`, box.short, box.name,
                () => linkFrame(frameLink, box.key));
            tab.setAttribute('aria-pressed', String(index === at));
            return tab;
        }));
        editors.forEach((editor, index) => { editor.element.hidden = index !== at; });
    }

    /** Turned away from the sheet: the way back says which frame. */
    function drawBack() {
        back.hidden = !sheetLink || Boolean(frameLink);
        if (sheetLink) back.textContent = t('promptStudioBackToSheet', { number: sheetLink.number() });
    }

    /** The key of `node`'s box in the sheet (the one worked on when it is one of its), '' when it has none there. */
    function sheetKeyOf(node) {
        if (!sheetLink || node.graph !== (app.rootGraph || app.graph)) return '';
        const own = sheetLink.boxes().filter(box => box.key.startsWith(`${node.id}:`)).map(box => box.key);
        return own.includes(linkedBox()) ? linkedBox() : own[0] || '';
    }

    function tick() {
        const selected = pickedPrompt();
        if (selected !== seen) {
            seen = selected;
            if (selected) {
                const key = sheetKeyOf(selected);
                if (key) return void linkFrame(sheetLink, key); // its box in the frame
                const at = shown.findIndex(item => item.node === selected || item.into === selected);
                if (at >= 0) { // it, or the other one of the two
                    targetNode = selected;
                    editors[at].element.scrollIntoView({ block: 'nearest' });
                } else {
                    show(selected);
                    if (sheetLink) studioAway(true);
                    return;
                }
            }
        }
        if (targetNode && !(inOpenGraph(targetNode) && takesPrompt(targetNode))) { // gone, or marked to be left alone
            const left = shown.flatMap(item => [item.into, item.node]).find(item => inOpenGraph(item) && takesPrompt(item));
            if (sheetLink) linkFrame(sheetLink, linkedBox()); // back to the sheet, never the draft
            else show(left || null);
            return;
        }
        // The other box came, went or is on another sampler now; not under the hands of who is writing.
        if (targetNode && !boxesEl.contains(document.activeElement) && keyOf(boxesWith(targetNode)) !== keyOf(places)) return void show(targetNode);
        if (frameLink && boxKeys(frameLink) !== frameBoxes) { show(null, frameLink); return; } // a box taken in or let go
        if (frameLink) labelText.textContent = t('promptStudioEditingFrame', { number: frameLink.number() });
        drawBack();
        drawSteps();
        editors.forEach(editor => editor.refresh());
    }

    /** The job sheet frame's ‹ ›: there while a frame is edited, off at the first and the last. */
    function drawSteps() {
        steps.forEach((node, index) => {
            node.hidden = !frameLink?.step;
            node.disabled = !frameLink?.can?.(index ? 1 : -1);
        });
    }

    /** The job sheet's frame takes the studio, at its box worked on; turned away, only the way back changes; the
     * sheet gone gives back what was edited before it. */
    function follow(now) {
        if (!now) {
            if (!sheetLink) return;
            sheetLink = null;
            const backTo = [beforeLink, targetNode].find(inOpenGraph) || null;
            beforeLink = null;
            show(backTo);
            return;
        }
        if (!sheetLink) beforeLink = targetNode;
        sheetLink = now;
        if (!studioOnFrame()) return void drawBack();
        if (frameLink !== now || boxKeys(now) !== frameBoxes) show(null, now);
        else drawTabs();
    }

    const start = seen = pickedPrompt();
    if (linkedFrame()) {
        beforeLink = start;
        sheetLink = linkedFrame();
        show(null, sheetLink);
    } else show(start);
    const timer = setInterval(tick, POLL_MS);
    const stopFollowing = onFrameLink(follow);
    const detach = attachStudio();
    studioAway(false); // opened again, it shows the sheet
    scope.onDispose(() => {
        clearInterval(timer);
        stopFollowing();
        detach();
    });

    /** The box a card goes into: the box shown when it takes it, else the one of its role, or one that takes either;
     * null when none does. */
    const editorFor = (card) => {
        const role = card.role === 'negative' ? 'negative' : 'positive';
        const worked = frameLink ? editors.find(item => !item.element.hidden) : null;
        if (worked && !refusal(card, worked.role)) return worked;
        return editors.find(item => item.role === role) || editors.find(item => !refusal(card, item.role)) || null;
    };

    /** A frame's box about to be written is the one shown. */
    const reveal = (editor) => {
        if (frameLink && editor.element.hidden) linkFrame(frameLink, frameKeys[editors.indexOf(editor)]);
    };

    return {
        /** `text` (the whole card when left out) into the box the card goes into, at the end (a frame's box it goes
         * into shown); false when it did not go in. */
        async addCard(card, text = card.content) {
            const editor = editorFor(card);
            if (!editor) {
                showWorkbenchToast(t('promptStudioNoBoxFor', { card: t(ROLE_NAMES[card.role === 'negative' ? 'negative' : 'positive']) }));
                return false;
            }
            reveal(editor);
            return editor.addText(text);
        },
        /** The text of the box the card goes into, null when there is none. */
        valueFor: card => editorFor(card)?.value() ?? null,
        render: () => editors.forEach(editor => editor.render()),
        positive: () => editorFor({ role: 'positive' }),
        reveal,
        node: () => shown.find(item => item.box.role === 'positive')?.node || targetNode,
        markPacks(packs) {
            prefs.wordPacks = packs;
            editors.forEach(editor => editor.refresh(true));
        },
    };
}
