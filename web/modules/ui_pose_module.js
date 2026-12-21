/**
 * The pose library's "Control" chip on its action bar and the small panel it opens: what placing a pose does, as two
 * cards, wire up pose control or put the pose image only. Under the first, the one model it uses now and "Change (N)",
 * AMB's model picker, where one click picks. The panel never lists models, so it keeps its size however many there
 * are. A choice is remembered per base family as soon as it is made (pose_module.js). ui_pose_actions.js decides what
 * that means here; while the button swaps a pose picture already on the canvas, the chip says the image alone changes.
 */
import { translate } from './locales.js';
import { createViewScope } from './ui_lifecycle.js';
import { icon } from './ui_ai_icons.js';
import { poseModule, poseModuleLoader } from './pose_library.js';
import { moduleLines, preferredModule, recentModules, rememberModule } from './pose_module.js';
import { modelIndex, modelInFolder, nameForValue, nameParts } from './model_names.js';
import { openModelPicker } from './ui_ai_model_pick.js';

function el(tag, name, text) {
    const node = document.createElement(tag);
    node.className = 'anomalous-pose-module-' + name;
    if (tag === 'button') node.type = 'button';
    if (text) node.textContent = text;
    return node;
}
const short = file => file.split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt|pth|bin|sft)$/i, '');
const types = {control:'ControlNet', union:'Union', anima:'Anima LLLite'};
/** What a model's kind adds to its second line: a plain ControlNet says nothing. */
const tags = {union:'Union', anima:'LLLite'};

/** `active()`: is a pose window showing. `onChange()` after a pick or a new list. `kind()`: "pose" or "depth", the tab on
 *  show, each with its own models and its own choice; `t`: its words. */
export function poseModuleControl({scope, active, showLack, problemText, onChange, kind:kindNow = () => 'pose', t = translate}) {
    const chips = new Set();
    let family = '', choices = [], choice = null, missing = false, problem = '', loading = true, swapping = false;
    let context, generation = 0, popup, found = null;
    /** AMB's name for a model (its Civitai or own name, or the file when file names are shown). */
    const nameOf = row => (found && nameForValue(found, row.model)) || short(row.model);
    const partsOf = row => (found && nameParts(found, row.model)) || [short(row.model), ''];
    /** A model's two lines: the part that tells it apart first (moduleLines), then the rest with Union or LLLite,
     *  unless the first line says so already. */
    function linesOf(row) {
        const [first, second] = moduleLines(partsOf(row), choices.map(item => partsOf(item)[0]));
        const tag = tags[row.kind] && !first.toLowerCase().includes(tags[row.kind].toLowerCase()) ? tags[row.kind] : '';
        return [first, [second, tag].filter(Boolean).join(' · ')];
    }

    /** Waiting, a remembered model gone, the image only, or a model chosen. */
    const mode = () => loading ? 'loading' : missing ? 'missing' : choice ? 'module' : 'image';
    /** Wiring up pose control is chosen (its model may be gone). */
    const wiring = () => ['module', 'missing'].includes(mode());

    /** The chip says what placing does, in words, then the model's short name; a swap changes the image alone. */
    function paint() {
        const now = loading ? 'loading' : swapping ? 'swap' : mode();
        for (const {chip, name, kind} of chips) {
            chip.disabled = loading;
            chip.classList.toggle('is-missing', now === 'missing');
            name.textContent = {loading:t('poseChecking'), swap:t('poseModuleChipSwap'), missing:t('poseModuleGone'),
                module:t('poseModuleChipAuto'), image:t('poseModuleImage')}[now];
            kind.textContent = now === 'module' ? linesOf(choice)[0] : now === 'swap' ? t('poseModuleChipSwapHint') : '';
            kind.hidden = !kind.textContent;
            chip.title = now === 'module' ? [nameOf(choice), choice.family, choice.model].filter(Boolean).join('\n')
                : now === 'swap' ? t('poseModuleSwapNote') : now === 'missing' ? t('poseModuleMissing') : t('poseModuleImageHint');
        }
    }

    async function refresh(force = false) {
        if (scope.signal.aborted || !active()) return;
        const loader = {...poseModuleLoader(), kind:kindNow()};
        const key = JSON.stringify(loader);
        if (!force && key === context) return;
        context = key;
        const request = ++generation;
        popup?.dispose();
        loading = true;
        problem = '';
        paint();
        try {
            const [info, index] = await Promise.all([poseModule({list:true, ...loader}), modelIndex().catch(() => null)]);
            found = index;
            if (request !== generation || scope.signal.aborted) return;
            family = info.family;
            choices = info.choices;
            ({choice = null, missing} = preferredModule(choices, family, undefined, loader.kind));
        } catch (error) {
            if (request !== generation || scope.signal.aborted) return;
            choices = [];
            choice = null;
            missing = false;
            problem = problemText(error);
        }
        loading = false;
        paint();
        onChange();
    }

    function select(row) {
        choice = row;
        missing = false;
        rememberModule(row, family, undefined, kindNow());
        paint();
        onChange();
    }

    /** The model "wire up pose control" takes after the image only: this base's last pick, its first verified model,
     *  any of its own; on an unknown base the last pick or a verified one. None: the card says where to get one. */
    function fallback() {
        const fits = row => !family || row.family === family;
        return recentModules(choices, undefined, kindNow()).find(fits) || choices.find(row => fits(row) && row.verified) || choices.find(fits) || null;
    }

    function menu(entry) {
        if (popup) return popup.dispose();
        const session = popup = createViewScope();
        const {chip} = entry;
        const panel = el('div','menu');
        panel.setAttribute('role','dialog');
        panel.setAttribute('data-anomalous-escape','');
        panel.setAttribute('aria-label',t('poseModulePick'));
        document.body.append(panel);
        chip.setAttribute('aria-expanded','true');
        const release = scope.onDispose(() => session.dispose());
        session.onDispose(() => {
            release();
            panel.remove();
            chip.setAttribute('aria-expanded','false');
            popup = null;
        });
        const close = () => { session.dispose(); chip.focus({preventScroll:true}); };
        const position = () => {
            const box = chip.getBoundingClientRect();
            const {width, height} = panel.getBoundingClientRect();
            // Inside AMB's window when it has the room (the narrow dock), so it never covers the canvas; else the screen.
            const room = chip.closest('#anomalous-container')?.getBoundingClientRect();
            const [low, high] = room && room.width >= width+16 ? [room.left+8, room.right-8] : [8, innerWidth-8];
            panel.style.left = Math.max(low,Math.min(box.left, high-width))+'px';
            panel.style.top = Math.max(8,box.bottom+height+14 <= innerHeight ? box.bottom+6 : box.top-height-6)+'px';
        };
        // "Wire up" pressed with no model for it: its card shows where to get one, the image only still chosen.
        let asked = false;
        const browseFrom = () => { session.dispose(); void browse(chip); };
        const link = (name, words, onClick) => {
            const node = el('button', name, words);
            node.append(icon('chevronRight',13));
            node.onclick = onClick;
            return node;
        };

        function card(kind, on, title, hint, onPick) {
            const box = el('div','card');
            box.classList.toggle('is-on', on);
            const pick = el('button','choice');
            pick.setAttribute('role','radio');
            pick.setAttribute('aria-checked',String(on));
            pick.dataset.choice = kind;
            const words = el('span','words');
            words.append(el('strong','title',title), el('small','hint',hint));
            pick.append(el('span','dot'), words);
            pick.onclick = onPick;
            box.append(pick);
            return box;
        }

        /** Under "wire up": the model it uses now, or where to get one. */
        function slot() {
            const box = el('div','slot');
            if (!wiring()) {
                box.classList.add('is-guide');
                box.append(el('strong','first', family ? t('poseModuleNoneFor',{family}) : t('poseModuleNone')));
                if (problem) box.append(el('small','note',problem));
                const links = el('div','links');
                links.append(link('get', t('poseModuleGetRecommended'), () => { session.dispose(); showLack(family); }));
                if (choices.length) links.append(link('change', t('poseModuleBrowseAll',{n:choices.length}), browseFrom));
                box.append(links);
                return box;
            }
            const head = el('div','slot-head');
            const base = choice?.family || family;
            head.append(el('span','label', base ? t('poseModuleSlot',{family:base}) : t('poseModuleSlotPlain')));
            if (choices.length) head.append(link('change', t('poseModuleChange',{n:choices.length}), browseFrom));
            box.append(head);
            if (mode() === 'missing') box.append(el('strong','first',t('poseModuleGone')), el('small','second',t('poseModuleMissing')));
            else {
                const [first, second] = linesOf(choice);
                const name = el('strong','first',first);
                name.title = nameOf(choice) + '\n' + choice.model;
                box.append(name);
                if (second) box.append(el('small','second',second));
            }
            if (problem) box.append(el('small','note',problem));
            else if (!family) box.append(el('small','note',t('poseModuleUnknownBase')));
            return box;
        }

        function draw() {
            const on = wiring();
            const auto = card('auto', on, t('poseModuleAuto'), t('poseModuleAutoHint'), () => {
                if (wiring()) return;
                const row = fallback();
                if (row) select(row);
                else asked = true;
                draw();
                panel.querySelector('[data-choice="auto"]')?.focus({preventScroll:true});
            });
            if (on || asked) auto.append(slot());
            const image = card('image', !on, t('poseModuleImage'), t('poseModuleImageHint'), () => {
                if (wiring()) select(null);
                close();
            });
            const cards = el('div','cards');
            cards.setAttribute('role','radiogroup');
            cards.setAttribute('aria-label',t('poseModuleHead'));
            cards.append(auto, image);
            const parts = [el('p','head',t('poseModuleHead'))];
            if (swapping) parts.push(el('p','note',t('poseModuleSwapNote')));
            parts.push(cards);
            if (on || !asked) parts.push(link('more', t('poseModuleGetMore'), () => { session.dispose(); showLack(family); }));
            panel.replaceChildren(...parts);
            position();
        }

        draw();
        panel.querySelector('[aria-checked="true"]')?.focus({preventScroll:true});
        session.listen(window,'resize',position);
        session.listen(window,'pointerdown',event => {
            if (!panel.contains(event.target) && !chip.contains(event.target)) session.dispose();
        },true);
        session.listen(window,'keydown',event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
        },true);
    }

    /** Every control model here in AMB's model picker: covers, names, search and the base model filter; one click picks. */
    async function browse(chip) {
        const index = await modelIndex().catch(() => found);
        if (scope.signal.aborted) return;
        found = index || found;
        const models = choices.map(row => {
            const model = modelInFolder(found, row.model, 'controlnet');
            return {
                id: row.key, value: row.model, name: nameOf(row), filename: row.model.split(/[\\/]/).pop(), type: 'controlnet',
                preview_url: model?.preview_url || '',
                // The card already says ControlNet; its pill adds only Union or LLLite, and whether the model is unverified.
                metadata: { ...(model?.scan || {}), baseModel: row.family || model?.base || '', base_guess: model?.base_guess || '',
                    version_name: [row.kind === 'control' ? '' : types[row.kind], row.verified ? '' : t('poseModuleUnverified')].filter(Boolean).join(' · ') },
            };
        });
        openModelPicker({
            title: t('poseModuleBrowseTitle'), models, picked: choice ? [choice.key] : [], max: 1, min: 1, from: chip,
            note: t('poseModuleBrowseNote'), hint: t('poseModuleBrowseHint'), pickCloses: true,
            onDone: ids => {
                const row = choices.find(item => item.key === ids[0]);
                if (row) select(row);
            },
        });
    }

    /** The chip on the action bar. */
    function chip() {
        const node = el('button','chip');
        node.setAttribute('aria-haspopup','dialog');
        node.setAttribute('aria-expanded','false');
        const name = el('strong','name');
        const kind = el('small','kind');
        node.append(icon('blocks',15), name, kind, icon('chevronDown',14));
        const entry = {chip:node, name, kind};
        chips.add(entry);
        node.onclick = () => menu(entry);
        paint();
        return node;
    }

    /** Ask again, on the chip that is seen: a remembered model that is gone. */
    function open() {
        const entry = [...chips].find(item => item.chip.checkVisibility?.() ?? item.chip.isConnected);
        if (entry) menu(entry);
    }

    /** The button now swaps a pose picture already in use (ui_pose_actions.js): the chip says the image alone changes. */
    function setSwapping(on) {
        if (swapping === on) return;
        swapping = on;
        paint();
    }

    scope.listen(window,'focus',() => void refresh(true));
    return {chip, mode, open, refresh, swapping: setSwapping,
        state: () => ({mode: mode(), choice, family, problem, count: choices.filter(row => row.family === family).length,
            short: choice ? linesOf(choice)[0] : ''})};
}
