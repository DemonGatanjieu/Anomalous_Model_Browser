/**
 * 「我的模型和工作流」 in the start's box (ui_copilot_home.js): the materials window (ui_ai_toolbox.js) for a task not made
 * yet. What is picked there lies in the draft's `things`, a chip each like what is handed over from elsewhere in Anomalous
 * (ui_ai_handoff.js), and goes with the first message. `ask.refs` is the window's handle to them, as a task's message box has one.
 */

import { serializeRef, refNote } from './ai_chat_plus.js';
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { MAX_REFS } from './ui_ai_mention.js';
import { openToolbox } from './ui_ai_toolbox.js';
import { button, el } from './ui_dom.js';

/** The button for box `ask`; `draft` as ai_start_draft.js keeps it. `secret()`: privacy is on; `changed()`: something came or left; `closed()`: the window went. */
export function thingsButton(ask, draft, { owner, secret, changed, closed }) {
    const named = () => draft.things.filter(thing => thing.ref);
    const find = (kind, id) => named().find(thing => thing.ref.kind === kind && thing.ref.id === id);
    const thingOf = item => ({ name: item.title, item, ref: { kind: item.kind, id: item.id, label: item.title, attached: true } });
    const put = (at, gone, ...things) => {
        draft.things.splice(at, gone, ...things);
        changed();
        ask.dispatchEvent(new Event('anomalous-refs'));
    };
    ask.refs = {
        has: (kind, id) => Boolean(find(kind, id)),
        count: () => named().length,
        countOf: kind => named().filter(({ ref }) => ref.kind === kind || (kind === 'nodes' && ref.kind === 'packs')).length,
        itemsOf: kind => named().map(thing => thing.ref).filter(ref => ref.kind === kind),
        items: () => named().map(({ ref, item }) => ({ ...ref, item, note: ref.note || '' })),
        noteOf: (kind, id) => find(kind, id)?.ref.note || '',
        setNote(kind, id, text) {
            const thing = find(kind, id);
            if (thing) thing.ref = serializeRef({ ...thing.ref, note: refNote(text) });
            return Boolean(thing);
        },
        room: () => Math.max(0, MAX_REFS - named().length - draft.pictures.length),
        add(item) {
            if (find(item.kind, item.id)) return true;
            if (!ask.refs.room()) return false;
            put(draft.things.length, 0, thingOf(item));
            return true;
        },
        remove(kind, id) {
            const thing = find(kind, id);
            if (thing) put(draft.things.indexOf(thing), 1);
        },
        swap(kind, id, item) {
            const thing = find(kind, id);
            if (thing) put(draft.things.indexOf(thing), 1, thingOf(item));
        },
    };
    const open = button('anomalous-copilot-home-things', '', () => {
        const task = { id: '', title: t('copilotNewTask'), private: secret() }; // no id: nothing of its own to show or save yet
        void openToolbox(task, () => {}, { kind: 'models', messageBox: ask, onClose: closed, owner, messageBoxOf: () => document.querySelector('.anomalous-copilot-home-ask') });
    });
    open.append(icon('models', 15), el('span', '', t('copilotHomeThings')));
    open.title = t('copilotHomeThingsTip');
    return open;
}
