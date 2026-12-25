/**
 * The pose library's action bar, under the grid and under the editor: the chosen pose with what acts on the pose
 * itself beside its name ("Edit pose", ⋯), one line saying what the button will do on this canvas
 * (ui_pose_actions.js decides), the output size and Control chips, and the one button, its words and icon naming
 * the result. With no pose chosen it says how to choose one.
 */
import { translate } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { familyLabel } from './pose_library.js';
import { pictureTitle } from './pose_use.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    if (tag === 'button') node.type = 'button';
    return node;
}

/** The button's words and icon for each plan: what it ends with on the canvas. */
const LABEL = { loading: 'poseUseGo', swap: 'poseUseSwapGo', wire: 'poseUseGo', module: 'poseUseModuleGo', image: 'poseUseImageGo' };
const ICON = { loading: 'image', swap: 'swap', wire: 'plug', module: 'blocks', image: 'image', missing: 'blocks' };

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
    if (plan === 'wire') return { text: t('poseUseWire', { family }), tone: 'ok' };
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

/** `actions`: ui_pose_actions. `onEdit()`, `onMore(button)`, `onGet(family)` (where to get a control model), `onDraw()` (a draft
 *  taken to Home's box, whatever is on the canvas). `t`: the
 *  words of the tab's kind (locales_control.js kindWords). */
export function poseBar({ actions, onEdit, onMore, onGet, onDraw, t = translate }) {
    let state = null, chosen = false, fixed = false, editing = false, drawn = '';
    const root = el('footer', 'anomalous-pose-use');
    // Nothing chosen, in the docked column: a quiet figure over the words (styles/83-pose-list.css).
    const mark = el('span', 'anomalous-pose-use-mark');
    mark.setAttribute('aria-hidden', 'true');
    mark.append(icon('figure', 30));
    const thumb = el('span', 'anomalous-pose-use-thumb');
    const name = el('strong', 'anomalous-pose-use-name');
    const dot = el('span', 'anomalous-pose-use-dot');
    const words = el('span', 'anomalous-pose-use-words');
    const link = el('button', 'anomalous-pose-use-link');
    const status = el('span', 'anomalous-pose-use-status');
    status.setAttribute('role', 'status');
    status.append(dot, words, link);
    const head = el('div', 'anomalous-pose-use-head');
    const about = el('div', 'anomalous-pose-use-about');
    about.append(head, status);
    const sizeSlot = el('span', 'anomalous-pose-use-size');
    const settings = el('div', 'anomalous-pose-use-settings');
    settings.append(sizeSlot, actions.chip, actions.ways);
    // Edit and ⋯ act on the pose itself, so they sit by its name; the row under the chips is the one button alone.
    const edit = el('button', 'anomalous-pose-quiet anomalous-pose-use-edit');
    edit.append(icon('pencil', 15), el('span'));
    edit.onclick = () => onEdit();
    const more = el('button', 'anomalous-pose-icon-button anomalous-pose-use-more');
    more.append(icon('dots', 16));
    more.title = t('poseMore');
    more.setAttribute('aria-label', t('poseMore'));
    more.setAttribute('aria-haspopup', 'menu');
    more.onclick = () => onMore(more);
    // One outlined pair, so ⋯ reads as a button and as the pose's own, like Edit beside it.
    const tools = el('span', 'anomalous-pose-use-tools');
    tools.append(edit, more);
    head.append(name, tools);
    const go = el('button', 'anomalous-pose-primary anomalous-pose-use-go');
    go.append(icon('image', 16), el('span'));
    go.onclick = () => actions.go();
    const buttons = el('div', 'anomalous-pose-use-buttons');
    const draw = el('button', 'anomalous-pose-secondary anomalous-pose-use-draw');
    draw.append(icon('pencil', 15), el('span', '', t('draftDrawGo')));
    draw.title = t('draftDrawHint');
    draw.onclick = () => onDraw();
    buttons.append(go, draw);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'alert');
    root.append(mark, thumb, about, settings, buttons, note);

    function paint() {
        root.classList.toggle('is-empty', !chosen);
        // A chosen pose takes Esc before AMB's window does: Esc lets go of it, a second Esc goes back as usual.
        root.toggleAttribute('data-anomalous-escape', chosen);
        // Nothing chosen: only the words saying how to choose; size, Control and the buttons come with a pose.
        for (const node of [thumb, settings, buttons, tools]) node.hidden = !chosen;
        mark.hidden = chosen;
        edit.hidden = !chosen || editing || fixed;
        draw.hidden = !fixed;
        if (!chosen) {
            name.textContent = t('poseUseNone');
            words.textContent = t('poseUseNoneHint');
            dot.dataset.tone = 'quiet';
            link.hidden = true;
            return;
        }
        if (!state) return;
        const said = planWords(state, t);
        words.textContent = said.text;
        words.title = said.text;
        dot.dataset.tone = said.tone;
        link.hidden = !said.link;
        link.textContent = said.link ? t(said.link === 'get' ? 'poseModuleGet' : 'poseUsePickAgain') : '';
        link.onclick = () => said.link === 'get' ? onGet(familyLabel(state.control.family)) : actions.openControl();
        const missing = !state.draft && state.plan !== 'swap' && state.control.mode === 'missing';
        go.lastChild.textContent = t(missing ? 'poseUsePickAgain' : LABEL[state.plan]);
        const look = missing ? 'missing' : state.plan;
        if (look !== drawn) go.firstChild.replaceWith(icon(ICON[look] || 'image', 16));
        drawn = look;
        go.setAttribute('aria-busy', String(state.plan === 'loading' || state.busy));
        go.title = said.text;
    }

    return {
        root,
        /** The chosen pose: its name, a copy of its card picture, its size chip and whether it can be edited
         * (`fixed`: a draft, which is neither edited nor sized here). Null for none. */
        show(pose) {
            chosen = Boolean(pose);
            fixed = Boolean(pose?.fixed);
            sizeSlot.hidden = fixed;
            if (pose) {
                name.textContent = pose.title;
                name.title = pose.title;
                thumb.replaceChildren(pose.picture);
                sizeSlot.replaceChildren(pose.sizeChip);
                edit.lastChild.textContent = t(pose.editable ? 'poseEdit' : 'poseAdjustPicture');
            }
            note.textContent = '';
            paint();
        },
        /** The chosen pose's picture changed (a draft made or undone). */
        picture(node) { thumb.replaceChildren(node); },
        /** ui_pose_actions' state after each look at the canvas. */
        update(next) { state = next; paint(); },
        /** In the editor the stage shows the pose: no thumbnail and no way to open the editor again. */
        editing(on) { editing = on; root.classList.toggle('is-editing', on); edit.hidden = !chosen || on || fixed; },
        say(text, tone = '') {
            note.textContent = text;
            note.className = 'anomalous-pose-note' + (tone ? ' is-' + tone : '');
        },
    };
}
