/**
 * The prompt side of Prompt Studio: the prompt boxes of the prompt node last selected on the
 * canvas, edited in place (each change is a node write and a Ctrl+Z step; Undo here takes the
 * studio's own changes back one by one), or a positive and a negative draft when there is no
 * such node, kept while ComfyUI stays open. The node stays the target when the selection moves
 * to empty canvas or another kind of node; selecting another prompt node switches to it, and
 * the ✕ beside the node's name switches to the draft. The boxes follow edits made on the canvas.
 * A job sheet frame linked to the studio (job_sheet_link.js: a frame's box pressed in the job sheet) is the
 * target while it stays linked: a box for each canvas box the sheet changes (named like it, its role's look),
 * written back to the frame, drawn again when the sheet takes a box in or lets one go; ‹ › go to the frame before
 * and after; a prompt node picked on the canvas or the ✕ lets it go, and the node edited before it
 * (or the draft) comes back.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { materialNodeHeading } from './material_inspector.js';
import { applyNodeMaterialValues, selectedMaterialNode } from './node_material_actions.js';
import { attachStudio, linkedFrame, onFrameLink, unlinkFrame } from './job_sheet_link.js';
import { promptBoxes } from './prompt_boxes.js';
import { createPromptBoxEditor } from './ui_prompt_box_editor.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const POLL_MS = 400;
const MAX_UNDO = 50;
const ROLE_NAMES = { positive: 'promptStudioPositive', negative: 'promptStudioNegative' };

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
}

function button(className, label, title, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    if (title) node.title = title;
    node.onclick = onClick;
    return node;
}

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
 * `onSave(text, role)` keeps a box's text as a card, `onSavePair(positive, negative)` a job sheet frame's whole;
 * `onFrame(linked)` says whether a job sheet frame is edited now. Returns { addCard(card, text), valueFor(card), render() }.
 */
export function createPromptTarget(parent, { owner, drawer, scope, prefs, onSave, onSavePair, onFrame }) {
    const draft = owner.promptStudioDraft ||= { positive: '', negative: '' };
    const panel = el('section', 'anomalous-ps-target');
    const head = el('header', 'anomalous-ps-target-head');
    const label = el('div', 'anomalous-ps-target-label');
    const labelText = el('span', 'anomalous-ps-target-name');
    const toDraft = button('anomalous-ps-target-x', '✕', '', () => (frameLink ? unlinkFrame(frameLink) : show(null)));
    const steps = [-1, 1].map(step => button('anomalous-ps-target-step', step < 0 ? '‹' : '›',
        t(step < 0 ? 'promptStudioFramePrev' : 'promptStudioFrameNext'), () => frameLink?.step(step)));
    label.append(labelText, ...steps, toDraft);
    const undoButton = button('anomalous-ps-mini', t('promptStudioUndo'), t('promptStudioUndoHint'), undo);
    const keepFrame = button('anomalous-ps-mini anomalous-ps-keep-frame', t('promptStudioKeepFrame'), t('promptStudioKeepFrameHint'),
        () => {
            if (!frameLink) return;
            const { positive, negative } = frameLink.pair();
            onSavePair?.(positive, negative);
        });
    head.append(label, keepFrame, undoButton);
    const note = el('p', 'anomalous-ps-target-note', t('promptStudioDraftHint'));
    const boxesEl = el('div', 'anomalous-ps-boxes');
    panel.append(head, note, boxesEl);
    parent.append(panel);

    let targetNode = null;
    let frameLink = null; // the job sheet frame edited (job_sheet_link.js)
    let frameBoxes = ''; // the keys of its boxes, as drawn
    let beforeLink = null; // the node edited before that frame, to go back to
    let seen = null; // the selection last looked at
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
            name: many || box.name !== 'text' ? box.name : '',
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

    /** Edits `node`'s prompt boxes, a job sheet frame (`link`), or the draft (neither). */
    function show(node, link = null) {
        targetNode = link ? null : node;
        frameLink = link;
        setHistory([]);
        const boxes = targetNode ? promptBoxes(targetNode) : [];
        panel.classList.toggle('is-draft', !targetNode && !link);
        panel.classList.toggle('is-frame', Boolean(link));
        keepFrame.hidden = !link;
        onFrame?.(Boolean(link));
        toDraft.hidden = !targetNode && !link;
        toDraft.title = t(link ? 'promptStudioLeaveFrameHint' : 'promptStudioUseDraftHint');
        toDraft.setAttribute('aria-label', toDraft.title);
        drawSteps();
        note.hidden = Boolean(targetNode);
        note.textContent = t(link ? 'promptStudioFrameHint' : 'promptStudioDraftHint');
        labelText.textContent = link ? link.label()
            : targetNode ? t('promptStudioEditing', { node: `${materialNodeHeading(targetNode) || targetNode.type} #${targetNode.id}` })
                : t('promptStudioDraft');
        frameBoxes = link ? boxKeys(link) : '';
        editors = link ? link.boxes().map(box => frameEditor(link, box))
            : targetNode ? boxes.map(box => nodeEditor(targetNode, box, boxes.length > 1)) : ['positive', 'negative'].map(draftEditor);
        boxesEl.replaceChildren(...editors.map(editor => editor.element));
        editors.forEach(editor => editor.render());
    }

    function tick() {
        const selected = selectedMaterialNode(app);
        if (selected !== seen) {
            seen = selected;
            if (selected && selected !== targetNode && promptBoxes(selected).length) {
                if (frameLink) {
                    beforeLink = selected; // the link let go comes back to this node
                    unlinkFrame(frameLink);
                } else show(selected);
                return;
            }
        }
        if (targetNode && !inOpenGraph(targetNode)) { show(null); return; }
        if (frameLink && boxKeys(frameLink) !== frameBoxes) { show(null, frameLink); return; } // a box taken in or let go
        if (frameLink) labelText.textContent = frameLink.label();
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

    /** A frame linked in the job sheet takes the studio; the link let go gives back what was edited before. */
    function follow(now) {
        if (now && now !== frameLink) {
            if (!frameLink) beforeLink = targetNode;
            show(null, now);
        } else if (!now && frameLink) {
            const back = beforeLink && inOpenGraph(beforeLink) ? beforeLink : null;
            beforeLink = null;
            show(back);
        }
    }

    seen = selectedMaterialNode(app);
    const start = seen && promptBoxes(seen).length ? seen : null;
    if (linkedFrame()) {
        beforeLink = start;
        show(null, linkedFrame());
    } else show(start);
    const timer = setInterval(tick, POLL_MS);
    const stopFollowing = onFrameLink(follow);
    const detach = attachStudio();
    scope.onDispose(() => {
        clearInterval(timer);
        stopFollowing();
        detach();
    });

    /** The box a card goes into: the one of its role, or one that takes either; null when none does. */
    const editorFor = card => {
        const role = card.role === 'negative' ? 'negative' : 'positive';
        return editors.find(item => item.role === role) || editors.find(item => !refusal(card, item.role)) || null;
    };

    return {
        /** `text` (the whole card when left out) into the box the card goes into, at the end; false when it did not go in. */
        async addCard(card, text = card.content) {
            const editor = editorFor(card);
            if (!editor) {
                showWorkbenchToast(t('promptStudioNoBoxFor', { card: t(ROLE_NAMES[card.role === 'negative' ? 'negative' : 'positive']) }));
                return false;
            }
            return editor.addText(text);
        },
        /** The text of the box the card goes into, null when there is none. */
        valueFor: card => editorFor(card)?.value() ?? null,
        render: () => editors.forEach(editor => editor.render()),
    };
}