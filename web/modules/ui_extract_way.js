/**
 * "How it reads": the window where the user chooses how poses and depth maps are read from a picture, the built-in way
 * or one of their saved workflows, for each kind. The built-in way opens on a canvas of its own to change and save.
 */
import { translate as t } from './locales_control.js';
import { chooseWay, extractWays, firstDownload } from './control_extract.js';
import { openAsWorkflow } from './pose_library.js';
import { art } from './ui_ai_art.js';
import { aiWindow } from './ui_ai_connect.js';
import { openManager } from './ui_pack_usage.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { openWorkflowPicker, readRecipes } from './ui_workflow_pick.js';

const KINDS = ['pose', 'depth'];

function el(tag, name, text) {
    const node = document.createElement(tag);
    node.className = 'anomalous-extract-way' + (name && '-' + name);
    if (text !== undefined) node.textContent = text;
    return node;
}
function button(label, onClick, name = 'button') {
    const node = el('button', name, label);
    node.type = 'button';
    node.onclick = () => void onClick(node);
    return node;
}

/** One way as a card: its radio, its name, a line about it and what can be done with it. */
function card({ on, title, about, tone = '', onPick, actions = [] }) {
    const box = el('div', 'card');
    box.classList.toggle('is-on', on);
    const pick = button('', onPick, 'choice');
    pick.setAttribute('role', 'radio');
    pick.setAttribute('aria-checked', String(on));
    const words = el('span', 'words');
    const line = el('span', 'about', about);
    if (tone) line.dataset.tone = tone;
    words.append(el('strong', 'title', title), line);
    pick.append(el('span', 'dot'), words);
    box.append(pick);
    if (actions.length) {
        const row = el('div', 'actions');
        row.append(...actions);
        box.append(row);
    }
    return box;
}

/** `owner`: AMB's window, which steps aside when a canvas or the Manager opens. `first`: the kind shown at the top. */
export function openExtractWays(owner, first = 'pose') {
    const body = el('div', 'window');
    const stop = new AbortController();
    const close = aiWindow(t('extractWays'), body, () => stop.abort());
    body.closest('.anomalous-ai-connect-dialog')?.classList.add('is-extract-ways');
    const aside = () => { close(); owner?.close?.(); };

    async function choose(kind, filename, name) {
        try {
            draw(await chooseWay(kind, filename));
            showWorkbenchToast(filename ? t('extractWaySet', { name }) : t('extractWayReset'));
        } catch (error) {
            showWorkbenchToast(t('poseFailed', { error: error.message }));
        }
    }
    async function pick(kind, way, from) {
        const recipes = await readRecipes(stop.signal, { fresh: true }).catch(() => new Map());
        if (stop.signal.aborted) return;
        const workflows = [...recipes].map(([file, recipe]) => ({ file, name: recipe.data?.name || file }));
        if (!workflows.length) return showWorkbenchToast(t('extractWayNoneSaved'));
        openWorkflowPicker({ title: t('extractWayPickTitle'), workflows, picked: way.own?.filename || '', from,
            onDone: chosen => { if (chosen) void choose(kind, chosen.file, chosen.name); } });
    }
    async function copy(kind, way) {
        try {
            await openAsWorkflow(t('extractWay_' + kind), way.builtin.nodes);
            aside();
            showWorkbenchToast(t('extractWayCopied'));
        } catch (error) {
            showWorkbenchToast(t('poseFailed', { error: error.message }));
        }
    }

    function section(kind, way) {
        const { builtin, own, gone } = way;
        const box = el('section', '');
        const cards = el('div', 'cards');
        cards.setAttribute('role', 'radiogroup');
        cards.setAttribute('aria-label', t('extractWay_' + kind));
        const size = firstDownload({ builtin });
        const state = !builtin.usable ? [t('extractWayLacks', { pack: builtin.pack }), 'warn']
            : !builtin.on ? [t('extractWayOff'), 'warn']
                : [size ? t('extractWayFirst', { size }) : t('extractWayReady', { node: builtin.node }), 'ok'];
        cards.append(card({
            on: !own, title: t('extractWayBuiltin'), about: state[0], tone: state[1], onPick: () => own && choose(kind, null),
            actions: !builtin.usable ? [button(t('extractWayGetPack'), () => openManager({ close: aside }, { name: builtin.pack }))]
                : builtin.nodes ? [button(t('extractWayCopy'), () => copy(kind, way))] : [],
        }), card({
            on: Boolean(own), title: t('extractWayOwn'), about: own ? own.name : t(gone ? 'extractWayGone' : 'extractWayOwnNone'), tone: gone ? 'warn' : '',
            onPick: from => own || pick(kind, way, from),
            actions: [button(t(own ? 'extractWayChange' : 'extractWayPick'), from => pick(kind, way, from))],
        }));
        box.append(el('h3', 'head', t('extractWay_' + kind)), cards);
        return box;
    }
    function draw(ways) {
        if (stop.signal.aborted) return;
        const kinds = [first, ...KINDS.filter(kind => kind !== first)];
        const intro = el('div', 'intro');
        intro.append(art('control_extract', 'anomalous-extract-way-art', 56), el('p', 'note', t('extractWaysIntro')));
        body.replaceChildren(intro, ...kinds.map(kind => section(kind, ways[kind])), el('p', 'note', t('extractWayRules')));
    }
    body.append(el('p', 'note', t('tplLoading')));
    extractWays(stop.signal).then(draw).catch(error => {
        if (!stop.signal.aborted) body.replaceChildren(el('p', 'note', t('poseFailed', { error: error.message })));
    });
    return close;
}
