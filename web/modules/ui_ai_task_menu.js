/**
 * The ⋯ of a task, in its head and on its row in the list: what is done to a task now and then (rename
 * it, start a task that goes on from it, say what it goes on from, what was sent to its AI, remove it), out of the way of the tools used
 * while it runs; and, for every task, the desktop notification when the AI waits (ui_ai_notify.js). The
 * head puts its own items first (`extra`, ui_ai_task_head.js); privacy has its own button there.
 */

import { translate as t } from './locales.js';
import { forgetTask } from './ai_task_cache.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { taskTitle } from './ai_task_title.js';

/**
 * What the menu of `task` does. `tasks`: the list's summaries; `post(id, body)` writes to the task,
 * `refresh()` draws the page again, `removed()` lets go of a removed task, before that; `followUp()` starts a task
 * going on from it (its privacy as it is: ai_tasks.INHERITED) and shows that one.
 */
export function menuActions(task, { tasks, post, refresh, removed, followUp }) {
    return { tasks, followUp, changed: () => void refresh(), rename: async () => {
        const named = await anomalousPrompt(t('aiRenamePrompt'), task.title ? taskTitle(task) : '', t('aiRename'));
        if (named === null || named === undefined) return;
        await post(task.id, { title: named }).catch(error => anomalousAlert(error.message));
        await refresh();
    }, remove: async () => {
        if (!await anomalousConfirm(t('aiRemoveConfirm'), t('aiRemove'))) return;
        await post(task.id, { remove: true }).catch(error => anomalousAlert(error.message));
        forgetTask(task.id);
        removed();
        await refresh();
    } };
}

