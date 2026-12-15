/** One control choice for the preview and editor. Persist only after a successful placement. */
import { translate as t } from './locales.js';
import { createViewScope } from './ui_lifecycle.js';
import { icon } from './ui_ai_icons.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { putPoseModule } from './mcp_canvas_edit.js';
import { bindPoseDrag, followPose } from './pose_drop.js';
import { poseModule, poseModuleLoader, POSE_FAMILIES } from './pose_library.js';
import { moduleCount, preferredModule, rememberModule } from './pose_module.js';

function el(tag, name, text) {
    const node = document.createElement(tag);
    node.className = 'anomalous-pose-module-' + name;
    if (tag === 'button') node.type = 'button';
    if (text) node.textContent = text;
    return node;
}
const short = file => file.split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt|pth|bin|sft)$/i, '');
const types = {control:'ControlNet', union:'Union · OpenPose', anima:'Anima LLLite'};

export function poseModuleControl({owner, scope, params, showLack, run, finish, problemText}) {
    const controls = [];
    let family = '', choices = [], choice, missing = false, problem = '', loading = true;
    let context, generation = 0, popup;

    function paint() {
        const subtitle = loading ? t('poseChecking') : problem || (missing ? t('poseModuleMissing')
            : choice ? short(choice.model) : t('poseModulePick'));
        for (const {main, arrow, model} of controls) {
            model.textContent = subtitle;
            main.title = choice ? [choice.family, choice.model, t('poseModuleHint')].filter(Boolean).join('\n') : subtitle;
            main.draggable = Boolean(choice);
            main.disabled = arrow.disabled = loading;
        }
    }

    async function refresh(force = false) {
        if (scope.signal.aborted || !params()) return;
        const loader = poseModuleLoader();
        const key = JSON.stringify(loader);
        if (!force && key === context) return;
        context = key;
        const request = ++generation;
        popup?.dispose();
        loading = true;
        choice = null;
        problem = '';
        paint();
        try {
            const info = await poseModule({list:true, ...loader});
            if (request !== generation || scope.signal.aborted) return;
            family = info.family;
            choices = info.choices;
            ({choice, missing} = preferredModule(choices, family));
        } catch (error) {
            if (request !== generation || scope.signal.aborted) return;
            choices = [];
            problem = problemText(error);
        }
        loading = false;
        paint();
    }

    function payload(row) {
        const wanted = params();
        if (!row || !wanted || loading) return null;
        if (JSON.stringify(poseModuleLoader()) !== context) {
            void refresh();
            showWorkbenchToast(t('poseStale'));
            return null;
        }
        return {row, wanted, family};
    }

    function place(data, _node, position, destination) {
        return run(async () => {
            destination();
            const {row, wanted} = data;
            let result;
            try { result = await poseModule({...wanted, key:row.key}); }
            catch (error) {
                if (error.reason === 'module_missing') void refresh(true);
                throw error;
            }
            putPoseModule(result.nodes, row, position, destination);
            rememberModule(row, data.family);
            choice = row;
            missing = false;
            paint();
            showWorkbenchToast(t('poseModulePlaced', {n:moduleCount(row.kind)}));
            finish();
        });
    }

    function follow(event, stage, row) {
        const data = payload(row);
        if (data) followPose(event, stage(), owner, scope,
            (position, destination) => place(data, null, position, destination),
            t('poseModuleCount', {n:moduleCount(row.kind)}));
    }

    function menu({split, arrow, stage}) {
        if (popup) return popup.dispose();
        const session = popup = createViewScope();
        const panel = el('div','menu');
        panel.setAttribute('role','dialog');
        panel.setAttribute('data-anomalous-escape','');
        panel.setAttribute('aria-label',t('poseModulePick'));
        const list = el('div','list');
        panel.append(list);
        document.body.append(panel);
        arrow.setAttribute('aria-expanded','true');
        const release = scope.onDispose(() => session.dispose());
        session.onDispose(() => {
            release();
            panel.remove();
            arrow.setAttribute('aria-expanded','false');
            popup = null;
        });
        const position = () => {
            const box = split.getBoundingClientRect();
            const {width, height} = panel.getBoundingClientRect();
            panel.style.left = Math.max(8,Math.min(box.right-width, innerWidth-width-8))+'px';
            panel.style.top = Math.max(8,box.bottom+height+14 <= innerHeight ? box.bottom+6 : box.top-height-6)+'px';
        };
        const group = name => {
            const rows = choices.filter(item => item.family === name);
            if (!rows.length) return;
            list.append(el('div','heading', name === family && name ? t('poseModuleCurrent',{family:name}) : name || t('poseModuleUnknown')));
            for (const row of rows) {
                const pick = el('button','pick');
                pick.title = row.model;
                pick.setAttribute('aria-pressed', String(row.key === choice?.key));
                const caption = el('span','caption');
                const duplicate = rows.some(other => other !== row && short(other.model) === short(row.model));
                caption.append(el('strong','name',duplicate ? row.model : short(row.model)),
                    el('small','info',types[row.kind] + (row.verified ? '' : ' · ' + t('poseModuleUnverified'))));
                pick.append(caption);
                if (row.key === choice?.key) pick.append(icon('check',16));
                pick.onclick = event => { session.dispose(); follow(event, stage, row); };
                list.append(pick);
            }
        };
        const families = [...POSE_FAMILIES, ''];
        if (problem || missing || !choices.length)
            list.append(el('div','info',problem || t(missing ? 'poseModuleMissing' : 'poseModuleNone')));
        const fold = family && choices.some(item => item.family === family);
        if (fold) group(family);
        const get = el('button','get',t('poseModuleGet'));
        get.onclick = () => { session.dispose(); showLack(family); };
        if (fold && choices.some(item => item.family !== family)) {
            const more = el('button','other',t('poseModuleOther'));
            more.append(icon('chevronRight',14));
            more.onclick = () => {
                more.remove();
                for (const name of families) if (name !== family) group(name);
                list.append(get);
                position();
            };
            list.append(more);
        } else if (!fold) families.forEach(group);
        list.append(get);
        position();
        (panel.querySelector('[aria-pressed=true]') || panel.querySelector('button'))?.focus({preventScroll:true});
        session.listen(window,'resize',position);
        session.listen(window,'pointerdown',event => {
            if (!panel.contains(event.target) && !split.contains(event.target)) session.dispose();
        },true);
        session.listen(window,'keydown',event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            session.dispose();
            arrow.focus({preventScroll:true});
        },true);
    }

    function button(stage) {
        const split = el('div','split');
        const main = el('button','main');
        main.setAttribute('aria-label',t('poseModule'));
        const arrow = el('button','arrow');
        arrow.append(icon('chevronDown',16));
        arrow.title = t('poseModulePick');
        arrow.setAttribute('aria-label',arrow.title);
        arrow.setAttribute('aria-haspopup','dialog');
        arrow.setAttribute('aria-expanded','false');
        const caption = el('span','caption');
        const model = el('small','name');
        caption.append(el('strong','name',t('poseModule')),model);
        main.append(icon('blocks',16),caption);
        split.append(main,arrow);
        const entry = {split, stage, main, arrow, model};
        controls.push(entry);
        arrow.onclick = () => menu(entry);
        main.onclick = event => {
            if (!choice) return menu(entry);
            popup?.dispose();
            follow(event,stage,choice);
        };
        bindPoseDrag(main, owner, scope, () => payload(choice), place, true);
        paint();
        return split;
    }
    scope.listen(window,'focus',() => void refresh(true));
    return {button, refresh};
}
