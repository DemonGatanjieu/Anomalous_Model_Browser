/**
 * Draws the getting-started list (「起步清单」, first_steps.js), AMB's one guide for someone new. `firstSteps`: the list
 * with a button at each step left, on Home and under the co-pilot's box, and "Let an AI finish it", which makes an
 * ordinary task of it (ui_ai_handoff.js startTask) that the server's answers lead through the same steps.
 * `firstStepsLine`: one line of it over that task's conversation and on its canvas card. Both follow the same list, so
 * what is done in one place is ticked in all. Done, it says so once and is gone; Settings → Help and Home's last line
 * bring it back (showFirstSteps).
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { translate as t, resolveLocale } from './locales.js';
import { changeFirstSteps, firstStepsNow, readFirstSteps, watchFirstSteps } from './first_steps.js';
import { startScan } from './scan_runner.js';
import { startTask } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { pickModelFiles } from './ui_model_import.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { putExample } from './ui_recipe_examples.js';

const SCAN = { virtualRename: true, autoFix: true };
let busy = ''; // the step being done by a press here
let followed = false; // this page saw it unfinished: its end is said here, once
let endSaid = false;

const words = value => value?.[resolveLocale()] || value?.en || '';

/** What a step says under its name. */
const SAY = {
    machine: step => (step.gpu ? t('firstSteps_machineGpu', { gpu: step.gpu.replace(/^NVIDIA (GeForce )?/, ''), vram: step.vram_gb }) : t('firstSteps_machineNone')),
    models: step => (busy === 'models' ? t('firstSteps_modelsBusy') : step.done ? t('firstSteps_modelsDone', { total: step.total, known: step.known })
        : step.total ? t('firstSteps_modelsTodo', { count: step.total - step.known }) : t('firstSteps_modelsNone')),
    workflow: step => t(step.done ? 'firstSteps_workflowDone' : step.ready ? 'firstSteps_workflowTodo' : step.bases ? 'firstSteps_workflowPick' : 'firstSteps_workflowNone'),
    cards: step => (step.done ? t('firstSteps_cardsDone') : t('firstSteps_cardsTodo', { names: step.cards.map(words).join(resolveLocale() === 'zh' ? '、' : ', ') })),
    picture: step => t(step.done ? 'firstSteps_pictureDone' : 'firstSteps_pictureTodo'),
};

/** A press's work with its step marked as going; what went wrong is said. */
async function doing(id, work) {
    busy = id;
    redraw();
    try {
        await work();
    } catch (error) {
        await anomalousAlert(error.message);
    } finally {
        busy = '';
        await readFirstSteps();
        redraw();
    }
}

/** Runs the canvas in front, AMB's window out of the way, and says how it ended. */
function drawFirst(owner) {
    owner?.close?.();
    const ended = (event) => {
        api.removeEventListener('execution_success', ended);
        api.removeEventListener('execution_error', ended);
        if (event.type === 'execution_error') return showWorkbenchToast(t('firstStepsFailed'));
        showWorkbenchToast(t('firstStepsDrawn'), { label: t('firstStepsSeePicture'), run: () => owner?.show?.({ page: 'gallery' }) });
        void readFirstSteps();
    };
    api.addEventListener('execution_success', ended);
    api.addEventListener('execution_error', ended);
    showWorkbenchToast(t('firstStepsDrawing'));
    void app.extensionManager.command.execute('Comfy.QueuePrompt');
}

/** [label, what it does] of a step left to do, or null: nothing to press yet. */
function act(step, owner, steps) {
    if (step.id === 'models') {
        return step.total ? [t('firstStepsDo_models'), () => doing('models', () => startScan(owner, SCAN))] : [t('homeImportModels'), () => pickModelFiles(owner)];
    }
    if (step.id === 'workflow') {
        return step.ready ? [t('firstStepsDo_workflow'), () => doing('workflow', async () => {
            await putExample(step.ready);
            await changeFirstSteps('opened');
        })] : [t('firstStepsDo_pick'), () => owner?.goTo?.('recipes')];
    }
    if (step.id === 'cards') return [t('firstStepsDo_cards'), () => doing('cards', () => changeFirstSteps('cards'))];
    return steps.some(item => item.id === 'workflow' && item.done) ? [t('firstStepsDo_picture'), () => drawFirst(owner)] : null;
}

function row(step, now, owner, steps) {
    const item = el('li', `anomalous-first-steps-row${step.done ? ' is-done' : ''}${now ? ' is-now' : ''}`);
    item.dataset.step = step.id;
    if (now) item.setAttribute('aria-current', 'step');
    const mark = el('span', 'anomalous-first-steps-mark');
    if (step.done) mark.append(icon('check', 13));
    const text = el('div', 'anomalous-first-steps-words');
    text.append(el('span', 'anomalous-first-steps-name', t(`firstSteps_${step.id}`)), el('span', 'anomalous-first-steps-say', SAY[step.id](step)));
    if (step.id === 'models' && step.done && step.covers_missed) {
        text.append(button('anomalous-first-steps-link', t('firstSteps_modelsKey', { count: step.covers_missed }), async () => {
            (await import('./ui_settings_page.js')).openSettingsPage(owner, { tab: 'models', section: 'network' }); // that page draws this list's row
        }));
    }
    item.append(mark, text);
    const press = step.done ? null : act(step, owner, steps);
    if (press) {
        const go = button(`anomalous-first-steps-do${now ? ' is-now' : ''}`, ...press);
        go.disabled = Boolean(busy);
        item.append(go);
    }
    return item;
}

/** Makes the list a task and hands it to an AI, on a tab of its own. */
const handOver = owner => startTask(owner, { title: t('firstStepsTitle'), switches: { canvas: 'new' }, beforeNote: id => changeFirstSteps('task', id) });

/** "Let an AI finish it", or where the AI on it stands. */
function aiPart(list, owner) {
    const part = el('div', 'anomalous-first-steps-ai');
    const say = !list.task ? (list.came ? 'firstStepsAiSay' : 'firstStepsAiNew') : list.task.taken ? 'firstStepsAiWorks' : 'firstStepsAiWaits';
    const go = button('anomalous-first-steps-hand', '', !list.task ? () => handOver(owner)
        : async () => (await import('./ui_ai_workbench.js')).openAiTask(owner, list.task.id)); // that page's start draws this list
    go.append(icon('sparkle', 16), el('span', '', t(!list.task ? 'firstStepsAi' : list.task.taken ? 'firstStepsAiLook' : 'firstStepsAiOpen')));
    part.append(go, el('p', 'anomalous-first-steps-ai-say', t(say)));
    return part;
}

/** Said once by the page that saw it unfinished: all is ticked. */
function overLine() {
    const line = el('div', 'anomalous-first-steps-over');
    line.setAttribute('role', 'status');
    line.append(icon('check', 16), el('b', '', t('firstStepsDone')), el('span', '', t('firstStepsDoneSay')),
        button('anomalous-first-steps-do', t('firstStepsOk'), () => {
            endSaid = true;
            redraw();
        }));
    return line;
}

function head(list) {
    const done = list.steps.filter(step => step.done).length;
    const bar = el('div', 'anomalous-first-steps-head');
    const count = el('span', 'anomalous-first-steps-count', `${done} / ${list.steps.length}`);
    count.setAttribute('aria-label', t('firstStepsCount', { done, total: list.steps.length }));
    const hide = button('anomalous-first-steps-hide', '', () => changeFirstSteps('hide').catch(error => anomalousAlert(error.message)));
    hide.append(icon('close', 14));
    hide.title = t('firstStepsHide');
    hide.setAttribute('aria-label', hide.title);
    bar.append(el('h2', 'anomalous-first-steps-title', t('firstStepsTitle')), count, el('span', 'anomalous-first-steps-lead', t('firstStepsLead')), hide);
    return bar;
}

function drawList(box, list, owner) {
    if (!list.ended) [followed, endSaid] = [followed || list.shown, false];
    const over = Boolean(list.ended && followed && !endSaid);
    const sign = JSON.stringify([list, busy, over, resolveLocale()]);
    if (box.dataset.sign === sign) return;
    box.dataset.sign = sign;
    box.hidden = !over && !list.shown;
    box.classList.toggle('is-over', over);
    if (over) return box.replaceChildren(overLine());
    if (!list.shown) return box.replaceChildren();
    const now = list.steps.find(step => !step.done)?.id;
    const steps = el('ol', 'anomalous-first-steps-list');
    steps.append(...list.steps.map(step => row(step, step.id === now, owner, list.steps)));
    const body = el('div', 'anomalous-first-steps-body');
    body.append(steps, aiPart(list, owner));
    box.replaceChildren(head(list), body);
}

const drawn = new Set(); // the lists on the page, for a press that changes only what is said here
function redraw() {
    for (const box of drawn) {
        if (box.isConnected && firstStepsNow()) drawList(box, firstStepsNow(), box.stepsOwner);
        else if (!box.isConnected) drawn.delete(box);
    }
}

/** The list; hidden, and taking no room, while there is nothing to show. */
export function firstSteps(owner) {
    const box = el('section', 'anomalous-first-steps');
    box.hidden = true;
    box.stepsOwner = owner;
    box.setAttribute('aria-label', t('firstStepsTitle'));
    drawn.add(box);
    watchFirstSteps(box, list => drawList(box, list, owner));
    return box;
}

/** One line of the list for its own task `taskId`: a dot per step and the one it is at; hidden for any other task. */
export function firstStepsLine(taskId) {
    const line = el('div', 'anomalous-first-steps-line');
    line.hidden = true;
    line.setAttribute('role', 'status');
    watchFirstSteps(line, (list) => {
        if (list.task?.id === taskId) line.dataset.mine = '1';
        const steps = list.steps;
        line.hidden = !line.dataset.mine || !steps.length;
        if (line.hidden) return;
        const left = steps.find(step => !step.done);
        const dots = el('span', 'anomalous-first-steps-dots');
        dots.setAttribute('aria-hidden', 'true');
        dots.append(...steps.map(step => el('i', step.done ? 'is-done' : step === left ? 'is-now' : '')));
        line.replaceChildren(dots, el('span', '', left ? t('firstStepsAt', { done: steps.length - steps.filter(step => !step.done).length, total: steps.length, step: t(`firstSteps_${left.id}`) })
            : t('firstStepsDone')));
    });
    return line;
}

/** Brings the list back, on Home: as it was when put away, from the first step when it was done. */
export async function showFirstSteps(owner) {
    try {
        await changeFirstSteps('show');
        owner.goTo('home');
    } catch (error) {
        await anomalousAlert(error.message);
    }
}
