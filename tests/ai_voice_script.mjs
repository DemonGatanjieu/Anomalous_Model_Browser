// "Voice a script" on the AI workbench (ui_ai_voice_sheet.js, ai_voice_script.js) and the audio a speak step
// made in the conversation (ui_ai_audio_results.js), with the real modules and texts: with Anomalous_TTS and a
// voice, a pasted or dropped script starts a task whose first message says how (list_voices, speak, ask when
// unsure) and what the user chose, the script following in messages that fit; without Anomalous_TTS, without a
// usable voice or when the list does not come, the page says so, offers the way on, and Start makes no task.
// "/" in the co-pilot's box reaches it, and its form starts the task. No native dialog may open.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

let tts = 'ready';
const CHARACTERS = [
    { name: '小狐', reference: { audio: 'main.wav' }, emotions: { happy: { audio: 'h.wav' } } },
    { name: '旁白', reference: { audio: 'main.wav' } },
    { name: '坏掉的', reference: { audio: 'main.wav' }, error: 'model missing' },
];
const server = recordingFetch((call) => {
    if (call.url.startsWith('/object_info/')) return tts === 'missing' ? {} : { AnomalousTTS_CharacterSpeech: {} };
    if (call.url.startsWith('/anomalous_tts/characters')) {
        if (tts === 'error') return { ok: false, status: 500, json: async () => ({}) };
        return { characters: tts === 'empty' ? [CHARACTERS[2]] : CHARACTERS };
    }
    if (call.url === '/anomalous/ai_tasks') return { task: { id: 't1', title: JSON.parse(call.body).title } };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor; // the co-pilot's start tells a node from a word
const { translate: t } = await import('../web/modules/locales.js');
const { invalidateEngineCache } = await import('../web/modules/audio_engines.js');
const { scriptParts, speakersOf, voiceNote, voiceReadiness, MAX_SCRIPT_CHARS, PART_CHARS } = await import('../web/modules/ai_voice_script.js');
const { voiceFields } = await import('../web/modules/ui_ai_voice_sheet.js');
const { createTask } = await import('../web/modules/ui_ai_handoff.js');
const { audioResults, audioUrl } = await import('../web/modules/ui_ai_audio_results.js');
const { drawHome } = await import('../web/modules/ui_copilot_home.js');
const { renderStartForm } = await import('../web/modules/ui_ai_start_form.js');
const { startDraft } = await import('../web/modules/ai_start_draft.js');

// The pure rules.
assert.deepEqual(speakersOf('小狐：今天下雪了。\n旁白: 她推开窗。\n【小狐】：好冷！\nhttps://x.y\n（风声）\n小狐：走吧'), ['小狐', '旁白']);
assert.deepEqual(speakersOf('一个人自言自语。\n又一句。'), []);
const long = Array.from({ length: 300 }, (_, at) => `甲：第 ${at} 句台词，稍微长一点好凑字数。`).join('\n');
const parts = scriptParts(long);
assert.ok(parts.length > 1 && parts.every(part => part.length <= PART_CHARS), 'every part fits a message');
assert.equal(parts.join('\n'), long, 'cut only between lines, nothing lost');
assert.deepEqual(scriptParts('x'.repeat(PART_CHARS + 5)).map(part => part.length), [PART_CHARS, 5], 'a line too long is cut where it must');
assert.equal(voiceReadiness({ installed: false, groups: [] }), 'missing');
assert.equal(voiceReadiness({ installed: true, groups: [], error: 'HTTP 500' }), 'error');
assert.equal(voiceReadiness({ installed: true, groups: [{ character: 'a', has_main: true, error: 'broken' }] }), 'empty');
assert.match(voiceNote({ parts: 2, speakers: ['甲'], voices: [], split: 'turn', words: '' }, t), /list_voices[\s\S]*show_panel[\s\S]*speak[\s\S]*report/);

async function sheet(state) {
    tts = state;
    invalidateEngineCache();
    const host = document.createElement('div');
    document.body.append(host);
    const fields = voiceFields({ goTo: page => host.dataset.went = page });
    host.append(...fields.nodes);
    await settle();
    return { host, fields };
}
const status = host => host.querySelector('.anomalous-ai-voice-status');

// Ready: the voices that can speak, a pasted script, a chosen voice and split → the first message and the script.
{
    const { host, fields } = await sheet('ready');
    assert.equal(status(host).textContent, t('aiVoiceReady', { count: 2 }), 'a voice with an error is not counted');
    assert.deepEqual(fields.task(), { errorKey: 'aiVoiceNeedScript' }, 'nothing pasted: said, no task');
    const box = host.querySelector('textarea');
    box.value = '小狐：今天下雪了。\n旁白：她推开了窗。';
    fire(box, 'input');
    assert.equal(host.querySelector('.anomalous-ai-voice-found').textContent, t('aiVoiceFound', { names: ['小狐', '旁白'].join(t('listSeparator')) }));
    fire(buttonNamed(host, '旁白'), 'click');
    fire(buttonNamed(host, t('aiVoiceSplit_turn')), 'click');
    const task = fields.task();
    assert.equal(task.title, t('aiVoiceTask', { first: '小狐：今天下雪了。' }));
    assert.equal(task.switches, undefined, 'no new canvas tab for a voice task');
    assert.ok(task.note.includes(t('aiVoiceNoteVoices', { names: '旁白' })) && task.note.includes(t('aiVoiceNoteTurn')));
    assert.ok(task.note.length < 2000, 'the first message fits');
    assert.deepEqual(task.notes, [`${t('aiVoiceScriptPart', { number: 1, count: 1 })}\n小狐：今天下雪了。\n旁白：她推开了窗。`]);
    // Handed over the way Start does: the task, the first message, then the script.
    await createTask(task);
    const sent = server.writes('/anomalous/ai_tasks/t1/message').map(call => JSON.parse(call.body).text);
    assert.deepEqual(sent, [task.note, ...task.notes]);
    fields.stop();
    host.remove();
}
// A script file dropped on the script box: read as text; a picture or one too long is refused and said.
{
    const { host, fields } = await sheet('ready');
    const section = host.querySelectorAll('section')[0];
    const file = (name, text) => ({ name, size: text.length, text: async () => text });
    const drop = async (item) => {
        const event = fire(section, 'drop', { dataTransfer: { files: [item], types: ['Files'] } });
        await settle();
        return event;
    };
    assert.ok((await drop(file('scene.md', '小狐：你好\r\n旁白：雪停了'))).defaultPrevented, 'the page does not open the file');
    assert.equal(host.querySelector('textarea').value, '小狐：你好\n旁白：雪停了');
    assert.ok(host.textContent.includes(t('aiVoiceFileTaken', { name: 'scene.md' })));
    await drop(file('cover.png', 'PNG'));
    assert.ok(host.textContent.includes(t('aiVoiceFileKind', { name: 'cover.png' })));
    await drop(file('epic.txt', 'a'.repeat(MAX_SCRIPT_CHARS + 1)));
    assert.ok(host.textContent.includes(t('aiVoiceFileTooLong', { name: 'epic.txt' })));
    assert.equal(host.querySelector('textarea').value, '小狐：你好\n旁白：雪停了', 'a refused file leaves the script');
    fields.stop();
    host.remove();
}
// No Anomalous_TTS, no usable voice, the list not coming: said gently, the way on, and Start makes no task.
for (const [state, words, action, need] of [
    ['missing', t('aiVoice_missing'), t('aiVoiceHowInstall'), 'aiVoiceNeed_missing'],
    ['empty', t('aiVoice_empty'), t('aiVoiceAddVoice'), 'aiVoiceNeed_empty'],
    ['error', t('aiVoiceReadError', { error: 'HTTP 500' }), t('aiVoiceRetry'), 'aiVoiceNeedRead'],
]) {
    const { host, fields } = await sheet(state);
    assert.ok(status(host).textContent.includes(words), state);
    assert.ok(host.querySelector('.anomalous-ai-voice-field').hidden, `${state}: no voices to pick`);
    host.querySelector('textarea').value = '小狐：你好';
    assert.deepEqual(fields.task(), { errorKey: need }, `${state}: Start says what first`);
    if (state === 'error') {
        tts = 'ready';
        fire(buttonNamed(host, action), 'click');
        await settle();
        assert.equal(status(host).textContent, t('aiVoiceReady', { count: 2 }), 'looked again');
    } else {
        fire(buttonNamed(host, action), 'click');
        assert.equal(host.dataset.went, 'voices');
    }
    fields.stop();
    host.remove();
}
assert.equal(server.writes('/anomalous/ai_tasks').filter(call => call.url === '/anomalous/ai_tasks').length, 1, 'only the ready handover made a task');

// The audio a speak step made: a player per file, read through ComfyUI, and the way to the audio gallery.
{
    const shown = [];
    const box = audioResults({ results: [{ type: 'audio', file: 'audio/小狐/小狐_00001_.flac' }, { type: 'audio', file: 'audio/小狐/小狐_00001_.flac' }, { type: 'image', filename: 'x.png' }] },
        { owner: { show: where => shown.push(where) } });
    const players = box.querySelectorAll('audio');
    assert.equal(players.length, 1, 'each file once');
    assert.equal(players[0].src, audioUrl('audio/小狐/小狐_00001_.flac'));
    assert.equal(players[0].src, `/api/view?${new URLSearchParams({ filename: '小狐_00001_.flac', subfolder: 'audio/小狐', type: 'output' })}`);
    assert.equal(players[0].preload, 'none', 'loaded only when played');
    fire(buttonNamed(box, t('aiAudioFind')), 'click');
    assert.deepEqual(shown, [{ page: 'audio-gallery' }]);
    assert.equal(audioResults({ results: [{ type: 'image' }] }, {}), null, 'a step without audio draws nothing');
}
// The way in: "/" in the co-pilot's box.
{
    const home = document.createElement('div');
    document.body.append(home);
    const forms = [];
    drawHome(home, { tasks: [], connected: true, start() {}, open() {}, allTasks() {}, connect() {}, form: id => forms.push(id) });
    home.querySelector('.anomalous-copilot-home-slash').click();
    fire(home.querySelectorAll('.anomalous-ai-slash-row').find(row => row.dataset.start === 'voice'), 'click');
    assert.deepEqual(forms, ['voice']);
    home.remove();
}
// The three forms open with what the box holds, and "back" leaves it there.
for (const [id, selector] of [['say', 'textarea'], ['private', '.is-sealed textarea'], ['voice', '.anomalous-ai-voice-script']]) {
    startDraft.text = 'a barn at night';
    let backs = 0;
    const host = document.createElement('div');
    document.body.append(host);
    const put = renderStartForm(host, { owner: null, id, back: () => { backs += 1; }, done() {} });
    await settle();
    assert.equal(host.querySelector(selector).value, id === 'voice' ? '' : 'a barn at night', id);
    if (id === 'say') {
        host.querySelector('textarea').value = 'a barn at dawn';
        fire(host.querySelector('textarea'), 'input');
        assert.equal(startDraft.text, 'a barn at dawn', 'the same words, in the box too');
    }
    fire(host.querySelector('.anomalous-copilot-back'), 'click');
    assert.equal(backs, 1);
    put();
    host.remove();
}
await settle();
assert.deepEqual(nativeCalls, []);
console.log('ai_voice_script: ok');
process.exit(0);
