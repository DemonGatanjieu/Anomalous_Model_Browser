/**
 * The control library's column for what is chosen: large, its name with "Edit pose" and ⋯, what it shows, and the two ways to
 * use it. "Write a line and draw" takes it to Home's box, no canvas needed; under "On the canvas" are its size, the control
 * model and the button, which says in a line what it will do on the canvas as it is (ui_pose_actions.js decides). Nothing
 * chosen: what these pictures are for. Under the editor the same parts are one slim row.
 */
import { translate } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { button, el } from './ui_dom.js';
import { familyLabel } from './pose_library.js';
import { pictureTitle } from './pose_use.js';
import { wayPictures } from './ui_way_pictures.js';

/** The button's words and icon for each plan: what it ends with on the canvas. */
const LABEL = { loading: 'poseUseGo', swap: 'poseUseSwapGo', wire: 'poseUseGo', module: 'poseUseModuleGo', image: 'poseUseImageGo' };
const ICON = { loading: 'image', swap: 'swap', wire: 'plug', module: 'blocks', image: 'image', missing: 'blocks' };
/** The way whose two drawings say what a kind is for (ui_way_pictures.js). */
const SHOWS = { pose: 'control_pose_preset', depth: 'control_depth_preset', draft: 'draft_finish' };

/** What the button will do, in one line, and its tone: ok, swap, warn or quiet. `t`: the words of the tab's kind. */
export function planWords({ plan, swap, target, wireProblem, control, draft, way }, t = translate) {
    if (plan === 'loading') return { text: t('poseUseChecking'), tone: 'quiet' };
    if (plan === 'swap') {
        const name = pictureTitle(swap.picture);
        const which = swap.count > 1 ? t(swap.picked ? 'poseUseSwapPicked' : 'poseUseSwapNewest', { n: swap.count }) : '';
        return { text: [name ? t('poseUseSwap', { name }) : t('poseUseSwapAny'), which].filter(Boolean).join(' · '), tone: 'swap' };
    }
    if (draft && wireProblem) return { text: wireProblem, tone: 'warn' };
    if (draft) return { text: t('draftWill_' + (plan === 'wire' ? way : target.problem === 'several' ? 'several' : 'image')), tone: plan === 'wire' ? 'ok' : 'quiet' };
    const family = familyLabel(control.family);
    if (plan === 'wire') return { text: t('poseUseWire'), tone: 'ok' };
    if (plan === 'module') {
        const why = wireProblem || (target.problem ? t('poseCanvas_' + target.problem)
            : t('poseUseOtherFamily', { family: familyLabel(control.choice.family) }));
        // One sentence: the reason without its own full stop, then what the button does.
        return { text: t('poseUseModule', { why: why.replace(/[。.]\s*$/, '') }), tone: 'warn' };
    }
    // The main button already says 「重新选控制模型」: no link saying it again.
    if (control.mode === 'missing') return { text: t('poseModuleMissing'), tone: 'warn' };
    if (control.problem) return { text: control.problem, tone: 'warn' };
    if (!control.count && control.family) return { text: t('poseUseNoModel', { family }), tone: 'warn', link: 'get' };
    return { text: t('poseUseImageOnly'), tone: 'quiet' };
}

/** A wide button: an icon, what it does, and a line saying how that goes. */
function wide(className, iconName, onClick) {
    const node = button('anomalous-pose-way ' + className, undefined, onClick);
    const words = el('span', 'anomalous-pose-way-words'), title = el('strong'), line = el('small');
    words.append(title, line);
    node.append(icon(iconName, 18), words);
    return { node, title, line };
}

/** `actions`: ui_pose_actions. `kind()`: the tab on show. `onEdit()`, `onMore(button)`, `onGet(family)` (where to get a control
 *  model), `onDraw()` (what is chosen goes to Home's box), `onKeep()` (save its change). `t`: the words of the tab's kind (locales_control.js kindWords). */
export function poseBar({ actions, kind = () => 'pose', onEdit, onMore, onGet, onDraw, onKeep, t = translate }) {
    let state = null, chosen = false, fixed = false, editing = false, unsaved = false, drawn = '';
    const root = el('footer', 'anomalous-pose-use');
    const intro = el('div', 'anomalous-pose-use-intro');
    const thumb = el('div', 'anomalous-pose-use-thumb');
    const name = el('strong', 'anomalous-pose-use-name');
    const desc = el('p', 'anomalous-pose-use-desc');
    // Edit and ⋯ act on the pose itself: one outlined pair by its name.
    const edit = button('anomalous-pose-quiet anomalous-pose-use-edit', undefined, () => onEdit());
    edit.append(icon('pencil', 15), el('span'));
    const keep = button('anomalous-pose-quiet anomalous-pose-use-keep', undefined, () => onKeep(), t('poseKeepTip'));
    keep.append(icon('check', 15), el('span', '', t('poseSave')));
    const more = button('anomalous-pose-icon-button anomalous-pose-use-more', undefined, () => onMore(more));
    more.append(icon('dots', 16));
    more.title = t('poseMore');
    more.setAttribute('aria-label', t('poseMore'));
    more.setAttribute('aria-haspopup', 'menu');
    const tools = el('span', 'anomalous-pose-use-tools');
    tools.append(keep, edit, more);
    const head = el('div', 'anomalous-pose-use-head');
    head.append(name, tools);
    const about = el('div', 'anomalous-pose-use-about');
    about.append(head, desc);
    const draw = wide('anomalous-pose-use-draw', 'pencil', () => lacking() ? onGet(familyLabel(state.control.family)) : onDraw());
    const sizeSlot = el('div', 'anomalous-pose-use-size');
    const settings = el('div', 'anomalous-pose-use-settings');
    settings.append(sizeSlot, actions.chip, actions.ways);
    const go = wide('anomalous-pose-use-go', 'image', () => actions.go());
    go.line.classList.add('anomalous-pose-use-status');
    go.line.setAttribute('role', 'status');
    const link = button('anomalous-pose-use-link');
    const canvas = el('div', 'anomalous-pose-use-canvas');
    canvas.append(el('span', 'anomalous-pose-use-where', t('poseUseCanvas')), settings, go.node, link);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'alert');
    root.append(intro, thumb, about, draw.node, canvas, note);

    /** No control model here at all: neither way can follow the picture before one is brought in. */
    const lacking = () => Boolean(state && !state.draft && state.control.mode !== 'loading' && !state.control.problem && !state.control.any);

    /** What the pictures of this tab are for, with nothing chosen. */
    function introduce() {
        if (intro.dataset.kind === kind()) return;
        intro.dataset.kind = kind();
        intro.replaceChildren(el('strong', 'anomalous-pose-use-name', t('poseUseNone')),
            wayPictures(SHOWS[kind()], [t('poseUseStepThis'), t('poseUseStepDrawn')], t('aiBlocksSketch')),
            el('p', '', t('poseUseNoneWhat')), el('p', 'anomalous-pose-use-desc', t('poseUseNoneHint')));
    }

    function paint() {
        root.classList.toggle('is-empty', !chosen);
        // A chosen pose takes Esc before AMB's window does: Esc lets go of it, a second Esc goes back as usual.
        root.toggleAttribute('data-anomalous-escape', chosen);
        intro.hidden = chosen;
        for (const node of [thumb, about, draw.node, canvas]) node.hidden = !chosen;
        edit.hidden = editing || fixed;
        keep.hidden = editing || !unsaved;
        if (!chosen) return introduce();
        draw.title.textContent = t('draftDrawGo');
        draw.line.textContent = draw.node.title = t(lacking() ? 'draftDrawNeeds' : 'draftDrawHint');
        if (!state) return;
        const said = planWords(state, t);
        go.line.textContent = go.node.title = said.text;
        go.node.dataset.tone = said.tone;
        link.hidden = !said.link || lacking();
        link.textContent = said.link ? t('poseModuleGet') : '';
        link.onclick = () => onGet(familyLabel(state.control.family));
        const missing = !state.draft && state.plan !== 'swap' && state.control.mode === 'missing';
        go.title.textContent = t(missing ? 'poseUsePickAgain' : LABEL[state.plan]);
        const look = missing ? 'missing' : state.plan;
        if (look !== drawn) go.node.firstChild.replaceWith(icon(ICON[look] || 'image', 18));
        drawn = look;
        go.node.setAttribute('aria-busy', String(state.plan === 'loading' || state.busy));
        // The way that ends in a picture stands out: the canvas's once it is ready for one, else Home's.
        const ready = ['swap', 'wire', 'loading'].includes(state.plan);
        go.node.classList.toggle('is-main', ready);
        draw.node.classList.toggle('is-main', !ready);
    }

    return {
        root,
        /** The chosen pose: its name and line, a large picture, its size chip and whether it can be edited
         * (`fixed`: a draft, which is neither edited nor sized here; `unsaved`: it was changed). Null for none. */
        show(pose) {
            chosen = Boolean(pose);
            fixed = Boolean(pose?.fixed);
            unsaved = Boolean(pose?.unsaved);
            sizeSlot.hidden = fixed;
            if (pose) {
                name.textContent = name.title = pose.title;
                desc.textContent = pose.desc || '';
                desc.hidden = !pose.desc;
                thumb.replaceChildren(pose.picture);
                sizeSlot.replaceChildren(pose.sizeChip);
                edit.lastChild.textContent = t(pose.editable ? 'poseEdit' : 'poseAdjustPicture');
            }
            note.textContent = '';
            paint();
        },
        /** The chosen pose was changed, or the change undone or saved: its picture now, and whether it is `changed`. */
        picture(node, changed) {
            thumb.replaceChildren(node);
            unsaved = changed;
            paint();
        },
        /** ui_pose_actions' state after each look at the canvas. */
        update(next) { state = next; paint(); },
        /** Under the editor, whose stage and top row already show and name the pose. */
        editing(on) { editing = on; root.classList.toggle('is-editing', on); paint(); },
        say(text, tone = '') {
            note.textContent = text;
            note.className = 'anomalous-pose-note' + (tone ? ' is-' + tone : '');
        },
    };
}
