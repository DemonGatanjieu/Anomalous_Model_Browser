// The AI's part in a workflow's reading view (ui_reading_ai.js) and its block in an AI's panel
// (ui_ai_panel_reading.js), with the real modules and texts: 交给 AI 整理 on a draft and 让 AI 润色 on a saved
// page start a task about this workflow (about: reading_view); an AI's page waiting beside the user's is
// shown on 看看, taken on 换上 (undone from its toast) or dropped; a page an AI wrote goes back with
// 换回原来的; a failed decision says so and changes nothing; the panel card opens the workflow on 阅读.
// The page and the server are stand-ins, and no native dialog may open.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

const MINE = { version: 1, blocks: [{ type: 'idea', title: 'Mine', text: '' }] };
const AIS = { version: 1, blocks: [{ type: 'idea', title: 'The AI’s', text: '' }] };
let answer = () => ({});
const server = recordingFetch(call => answer(call));
installPage({ fetch: server.fetch });
const { translate: t } = await import('../web/modules/locales.js');
const { aiShownView, renderAiBar, renderAiHand } = await import('../web/modules/ui_reading_ai.js');
const { readingViewCard } = await import('../web/modules/ui_ai_panel_reading.js');

function context(recipe) {
    const main = document.createElement('div');
    document.body.append(main);
    const ctx = {
        recipe, owner: { recipeDetailFilename: 'ink.json' }, reading: { mode: 'read', draft: null }, draws: 0,
        rerender() {
            ctx.draws += 1;
            main.replaceChildren();
            renderAiBar(main, ctx);
        },
    };
    ctx.rerender();
    return { ctx, main };
}
const lastBody = path => JSON.parse(server.writes(path).at(-1).body);
const toast = () => document.querySelectorAll('.anomalous-mixer-toast').at(-1);

// 交给 AI 整理 on a draft: a task about the workflow, named for it (the server refuses here, said in AMB's own dialog).
{
    const { ctx, main } = context({ name: 'Ink fox' });
    renderAiHand(main, ctx);
    answer = call => call.url === '/anomalous/ai_tasks' ? { ok: false, status: 503, json: async () => ({ error: 'no AI yet' }) } : {};
    fire(buttonNamed(main, `✦ ${t('readingAiHand')}`), 'click');
    await settle();
    assert.deepEqual(lastBody('/anomalous/ai_tasks'), {
        title: t('readingAiTaskWrite', { name: 'Ink fox' }), about: [{ type: 'reading_view', name: 'Ink fox', label: 'Ink fox' }] });
    assert.ok(document.querySelector('.anomalous-dialog-overlay')?.textContent.includes('no AI yet'), 'the failure is said in a dialog of AMB’s');
    document.querySelector('.anomalous-dialog-overlay').remove();
    main.remove();
}
// 让 AI 润色 on a saved page.
{
    const { ctx, main } = context({ name: 'Ink fox', reading_view: MINE });
    renderAiHand(main, ctx);
    fire(buttonNamed(main, `✦ ${t('readingAiPolish')}`), 'click');
    await settle();
    assert.equal(lastBody('/anomalous/ai_tasks').title, t('readingAiTaskPolish', { name: 'Ink fox' }));
    document.querySelector('.anomalous-dialog-overlay')?.remove();
    main.remove();
}
// An AI's page waits beside the user's: 看看 shows it, 换上 takes it and the toast's Undo goes back.
{
    const { ctx, main } = context({ name: 'Ink fox', reading_view: MINE, reading_view_ai: { proposal: { view: AIS } } });
    assert.ok(main.textContent.includes(t('readingAiWaiting')));
    assert.equal(aiShownView(ctx), null, 'the user’s page shows first');
    fire(buttonNamed(main, t('readingAiPeek')), 'click');
    assert.equal(aiShownView(ctx), AIS);
    assert.ok(main.textContent.includes(t('readingAiPeeking')));
    fire(buttonNamed(main, t('readingAiPeekMine')), 'click');
    assert.equal(aiShownView(ctx), null);
    answer = call => {
        const body = JSON.parse(call.body);
        if (body.ai === 'accept') return { status: 'success', reading_view: AIS, reading_view_ai: { by_ai: true, previous: true, proposal: null } };
        if (body.ai === 'undo') return { status: 'success', reading_view: MINE, reading_view_ai: { by_ai: false, previous: false, proposal: null } };
        return { status: 'success' };
    };
    fire(buttonNamed(main, t('readingAiAccept')), 'click');
    await settle();
    assert.deepEqual(lastBody('/anomalous/recipe_reading_view'), { filename: 'ink.json', ai: 'accept' });
    assert.equal(ctx.recipe.reading_view, AIS);
    assert.ok(main.textContent.includes(t('readingAiByAi')));
    fire(buttonNamed(toast(), t('readingAiUndoToast')), 'click');
    await settle();
    assert.deepEqual(lastBody('/anomalous/recipe_reading_view'), { filename: 'ink.json', ai: 'undo' });
    assert.equal(ctx.recipe.reading_view, MINE);
    assert.equal(main.textContent, '', 'the user’s page again: no bar');
    main.remove();
}
// 不要了, and a decision the server refuses changes nothing.
{
    const { ctx, main } = context({ name: 'Ink fox', reading_view: MINE, reading_view_ai: { proposal: { view: AIS } } });
    answer = () => ({ ok: false, status: 400, json: async () => ({ status: 'error', message: 'No reading view of the AI’s waits' }) });
    fire(buttonNamed(main, t('readingAiDrop')), 'click');
    await settle();
    assert.equal(ctx.recipe.reading_view_ai.proposal.view, AIS, 'refused: still waiting');
    assert.ok(toast().textContent.includes(t('readingAiFailed', { message: 'No reading view of the AI’s waits' })));
    answer = () => ({ status: 'success', reading_view: MINE, reading_view_ai: { by_ai: false, previous: false, proposal: null } });
    fire(buttonNamed(main, t('readingAiDrop')), 'click');
    await settle();
    assert.equal(ctx.recipe.reading_view_ai.proposal, null);
    assert.equal(main.textContent, '');
    main.remove();
}
// A page an AI wrote over a draft: 换回原来的 goes back to the draft.
{
    const { ctx, main } = context({ name: 'Ink fox', reading_view: AIS, reading_view_ai: { by_ai: true, previous: true } });
    answer = () => ({ status: 'success', reading_view: null, reading_view_ai: { by_ai: false, previous: false, proposal: null } });
    fire(buttonNamed(main, t('readingAiUndo')), 'click');
    await settle();
    assert.equal(ctx.recipe.reading_view, undefined, 'back to the draft');
    main.remove();
}
// The panel's card: saved or waiting, and 打开看看 opens the workflow on 阅读.
{
    const opened = [];
    const owner = { show: where => opened.push(where), openRecipeByFilename: async (file) => { owner.recipeReturnState = null; await null; opened.push([file, owner.recipeReturnState]); } };
    const saved = readingViewCard({ type: 'reading_view', workflow: 'Ink fox', filename: 'ink.json', outcome: 'saved' }, { owner });
    assert.equal(saved.querySelector('p').textContent, t('aiReadingSaved', { name: 'Ink fox' }));
    const waiting = readingViewCard({ type: 'reading_view', workflow: 'Ink fox', filename: 'ink.json', outcome: 'waiting' }, { owner });
    assert.equal(waiting.querySelector('p').textContent, t('aiReadingWaiting', { name: 'Ink fox' }));
    fire(buttonNamed(waiting, t('aiReadingOpen')), 'click');
    await settle();
    assert.deepEqual(opened, [{ page: 'recipes' }, ['ink.json', { readingMode: 'read' }]], 'opened on 阅读, the state set after the page forgot it');
}
await settle();
assert.deepEqual(nativeCalls, []);
console.log('reading_ai: ok');
process.exit(0);
