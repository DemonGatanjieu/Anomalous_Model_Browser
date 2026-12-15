/**
 * The pose library's "Control" chip on its action bar: which local control model a pose brings, or the pose image
 * only. A choice is remembered per base family as soon as it is made (pose_module.js). A short menu (recent ones and
 * a few of this base), and AMB's model picker for the whole list. ui_pose_actions.js decides what that means here.
 */
import { translate as t } from './locales.js';
import { createViewScope } from './ui_lifecycle.js';
import { icon } from './ui_ai_icons.js';
import { poseModule, poseModuleLoader, POSE_FAMILIES } from './pose_library.js';
import { RECENT, preferredModule, recentModules, rememberModule } from './pose_module.js';
import { modelIndex, modelInFolder, nameForValue } from './model_names.js';
import { openModelPicker } from './ui_ai_model_pick.js';

function el(tag, name, text) {
    const node = document.createElement(tag);
    node.className = 'anomalous-pose-module-' + name;
    if (tag === 'button') node.type = 'button';
    if (text) node.textContent = text;
    return node;
}
const short = file => file.split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt|pth|bin|sft)$/i, '');
const types = {control:'ControlNet', union:'Union · OpenPose', anima:'Anima LLLite'};
/** Up to this many models the menu lists them all; past it, the recent ones, a few of this family and AMB's picker. */
const FEW = 5, FAMILY_ROWS = 4;
const kindOf = row => types[row.kind] + (row.verified ? '' : ' · ' + t('poseModuleUnverified'));

/** `active()`: is a pose window showing. `onChange()` after a pick or a new list. */
export function poseModuleControl({scope, active, showLack, problemText, onChange}) {
    const chips = new Set();
    let family = '', choices = [], choice = null, missing = false, problem = '', loading = true;
    let context, generation = 0, popup, found = null;
    /** AMB's name for a model (its Civitai or own name, or the file when file names are shown). */
    const nameOf = row => (found && nameForValue(found, row.model)) || short(row.model);

    /** Waiting, a remembered model gone, the image only, or a model chosen. */
    const mode = () => loading ? 'loading' : missing ? 'missing' : choice ? 'module' : 'image';

    function paint() {
        for (const {chip, name, kind} of chips) {
            chip.disabled = loading;
            chip.classList.toggle('is-missing', mode() === 'missing');
            name.textContent = loading ? t('poseChecking') : missing ? t('poseModuleGone')
                : choice ? nameOf(choice) : t('poseModuleImage');
            kind.textContent = mode() === 'module' ? types[choice.kind] : '';
            kind.hidden = !kind.textContent;
            chip.title = mode() === 'module' ? [choice.family, choice.model].filter(Boolean).join('\n')
                : missing ? t('poseModuleMissing') : t('poseModuleImageHint');
        }
    }

    async function refresh(force = false) {
        if (scope.signal.aborted || !active()) return;
        const loader = poseModuleLoader();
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
            ({choice = null, missing} = preferredModule(choices, family));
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
        rememberModule(row, family);
        paint();
        onChange();
    }

    function menu(entry) {
        if (popup) return popup.dispose();
        const session = popup = createViewScope();
        const {chip} = entry;
        const panel = el('div','menu');
        panel.setAttribute('role','dialog');
        panel.setAttribute('data-anomalous-escape','');
        panel.setAttribute('aria-label',t('poseModulePick'));
        const list = el('div','list');
        panel.append(list);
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
            panel.style.left = Math.max(8,Math.min(box.left, innerWidth-width-8))+'px';
            panel.style.top = Math.max(8,box.bottom+height+14 <= innerHeight ? box.bottom+6 : box.top-height-6)+'px';
        };
        const option = (title, info, pressed, onPick, tooltip = '') => {
            const pick = el('button','pick');
            if (tooltip) pick.title = tooltip;
            pick.setAttribute('aria-pressed', String(pressed));
            const caption = el('span','caption');
            caption.append(el('strong','name',title), el('small','info',info));
            pick.append(caption);
            if (pressed) pick.append(icon('check',16));
            pick.onclick = () => { onPick(); close(); };
            list.append(pick);
        };
        const section = (title, rows) => {
            if (!rows.length) return;
            list.append(el('div','heading',title));
            for (const row of rows) option(nameOf(row), kindOf(row), row.key === choice?.key, () => select(row), row.model);
        };
        option(t('poseModuleImage'), t('poseModuleImageHint'), mode() === 'image', () => select(null));
        if (problem || missing || !choices.length)
            list.append(el('div','info',problem || t(missing ? 'poseModuleMissing' : 'poseModuleNone')));
        if (choices.length <= FEW) {
            // A few models: all of them, this workflow's family first.
            for (const name of [...new Set([family, ...POSE_FAMILIES, ''])])
                section(name === family && name ? t('poseModuleCurrent',{family:name}) : name || t('poseModuleUnknown'),
                    choices.filter(item => item.family === name));
        } else {
            // Many: the recent ones, a few of this workflow's family, and the whole list in AMB's picker. A choice
            // never used yet (the family's default) leads the family's rows rather than claiming to be recent.
            let recent = recentModules(choices).slice(0, RECENT);
            const lead = choice && !recent.includes(choice) ? [choice] : [];
            if (!family) recent = [...lead, ...recent];
            section(t('poseModuleRecent'), recent);
            if (family) section(t('poseModuleCurrent',{family}), [...lead,
                ...choices.filter(item => item.family === family && !recent.includes(item) && item !== choice).slice(0, FAMILY_ROWS)]);
            const all = el('button','all',t('poseModuleBrowse',{n:choices.length}));
            all.append(icon('chevronRight',14));
            all.onclick = () => { session.dispose(); void browse(chip); };
            list.append(all);
        }
        const get = el('button','get',t('poseModuleGet'));
        get.onclick = () => { session.dispose(); showLack(family); };
        list.append(get);
        panel.append(el('p','foot', family ? t('poseModuleRemember',{family}) : t('poseModuleRememberAll')));
        position();
        (panel.querySelector('[aria-pressed=true]') || panel.querySelector('button'))?.focus({preventScroll:true});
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

    /** Every control model here in AMB's model picker: covers, names, search and the base model filter. */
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
                metadata: { baseModel: row.family || model?.base || '', base_guess: model?.base_guess || '',
                    version_name: [row.kind === 'control' ? '' : types[row.kind], row.verified ? '' : t('poseModuleUnverified')].filter(Boolean).join(' · ') },
            };
        });
        openModelPicker({
            title: t('poseModuleBrowseTitle'), models, picked: choice ? [choice.key] : [], max: 1, min: 1, from: chip,
            note: t('poseModuleBrowseNote'),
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

    scope.listen(window,'focus',() => void refresh(true));
    return {chip, mode, open, refresh, state: () => ({mode: mode(), choice, family, problem, count: choices.filter(row => row.family === family).length})};
}
