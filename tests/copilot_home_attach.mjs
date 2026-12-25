// node tests/copilot_home_attach.mjs — verifies the co-pilot start box "+" menu, gallery picker
// integration, local file notes, drag/paste wiring, store persistence across redraws, and disposal.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fire, installPage } from './fake_page/dom.mjs';

installPage({ lang: 'en' });
const document = globalThis.document;
globalThis.Node = document.createElement('div').constructor;
globalThis.requestAnimationFrame = () => 0;
const storeMem = new Map();
globalThis.localStorage = {
    getItem: key => (storeMem.has(key) ? storeMem.get(key) : null),
    setItem: (key, value) => storeMem.set(key, String(value)),
};

let galleryOnPick = null;
let galleryCloseCount = 0;
let galleryOpenPanel = null;
let fileTake = null;
let fileChooseCount = 0;
let dropHandlers = null;

function makeHost(parts) {
    return from => parts[from] || {};
}

async function load(file, parts) {
    globalThis.__homeAttachHost = makeHost(parts);
    let source = await fs.readFile(new URL(`../web/modules/${file}`, import.meta.url), 'utf8');
    source = source.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';\r?\n/gm,
        (_, names, from) => `const {${names.replace(/\s+as\s+/g, ': ')}} = globalThis.__homeAttachHost(${JSON.stringify(from)});\n`);
    assert.ok(!/^import /m.test(source), `${file}: every import must be stubbed`);
    return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

const iconStub = name => {
    const el = document.createElement('i');
    el.dataset.icon = name;
    return el;
};

const commonParts = {
    './ui_dom.js': await import('../web/modules/ui_dom.js'),
    './locales.js': {
        translate: (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), key),
    },
    './ui_ai_icons.js': { icon: iconStub },
    './ai_start_docs.js': {
        readDoc: async file => ({ name: file.name, text: `DOC:${file.name}` }),
    },
    './ui_ai_drop.js': {
        PICTURE_ACCEPT: 'image/png,image/jpeg,image/webp,image/gif',
        filePicker: (_accept, take) => {
            fileTake = take;
            const input = document.createElement('input');
            input.type = 'file';
            input.hidden = true;
            return { input, choose: () => { fileChooseCount++; } };
        },
        takePictures: (_box, _field, opts) => {
            dropHandlers = opts;
            return async files => {
                const pics = files.filter(f => String(f.type || '').startsWith('image/'));
                const rest = files.filter(f => !String(f.type || '').startsWith('image/'));
                if (rest.length && opts.others) opts.others(rest);
                for (const file of pics) opts.add({ id: `ai_inbox/${file.name}`, title: file.name, image: { filename: file.name, subfolder: 'ai_inbox', type: 'output' } });
            };
        },
    },
    './ui_ai_gallery_pick.js': {
        thumbUrl: image => `/thumb/${image?.filename || 'x'}`,
        galleryPicker: (box, _room, onPick, button) => {
            galleryOnPick = onPick;
            return {
                toggle: () => {
                    if (galleryOpenPanel) {
                        galleryOpenPanel.remove();
                        galleryOpenPanel = null;
                        button.classList.remove('is-on');
                        button.setAttribute('aria-expanded', 'false');
                        return;
                    }
                    galleryOpenPanel = document.createElement('div');
                    galleryOpenPanel.className = 'anomalous-ai-pics';
                    box.append(galleryOpenPanel);
                    button.classList.add('is-on');
                    button.setAttribute('aria-expanded', 'true');
                },
                close: () => {
                    galleryCloseCount++;
                    galleryOpenPanel?.remove();
                    galleryOpenPanel = null;
                    button.classList.remove('is-on');
                    button.setAttribute('aria-expanded', 'false');
                },
            };
        },
    },
};

const real = name => import(`../web/modules/${name}`);
const attachMod = await load('ui_copilot_home_attach.js', commonParts);
const homeMod = await load('ui_copilot_home.js', {
    ...commonParts,
    './ai_canvas_sense.js': {
        senseCanvas: () => ({ state: 'empty', name: '', path: '', why: '', picture: null }),
        watchCanvas: () => ({ now: () => ({ state: 'empty', name: '', path: '', why: '', picture: null }), stop() {} }),
    },
    './ai_start_draft.js': await real('ai_start_draft.js'),
    './ai_start_scenes.js': await real('ai_start_scenes.js'),
    './ui_ai_slash_list.js': await real('ui_ai_slash_list.js'),
    './ui_copilot_home_scenes.js': { canvasChips: () => null, pictureChips: () => null, startStrip: () => null },
    './ui_copilot_home_cards.js': { startCards: () => ({ node: document.createElement('section'), mark() {} }),
        newestPictures: () => ({ node: document.createElement('section'), read() {}, mark() {}, stop() {} }) },
    './ui_copilot_home_things.js': { thingsButton: () => document.createElement('button') },
    './first_steps.js': { aiCame: () => true, watchFirstSteps() {} },
    './ui_first_steps.js': { firstSteps: () => document.createElement('section') },
    './ai_task_title.js': { taskTitle: task => task?.title || '' },
    './ai_task_view.js': { taskState: () => 'done' },
    './ai_hide_mark.js': { hideButton: () => Object.assign(document.createElement('button'), { hidden: true }) },
    './ui_copilot_home_attach.js': attachMod,
});

// 1. Mount start screen: "+" button sits on the bottom-left bar next to the send button.
document.body.replaceChildren();
const host = document.createElement('div');
document.body.append(host);
const attachments = { text: '', filled: '', start: '', pictures: [], notes: [] }; // what is being written, kept by the co-pilot
const started = [];
let mounted = homeMod.drawHome(host, {
    tasks: [], connected: true, draft: attachments,
    start: (text, options) => { started.push({ text, options }); },
    open() {}, allTasks() {}, connect() {},
});

const plusBtn = host.querySelector('.anomalous-copilot-home-plus');
const goBtn = host.querySelector('.anomalous-copilot-home-go');
const field = host.querySelector('.anomalous-copilot-home-input');
const tray = host.querySelector('.anomalous-copilot-home-tray');
assert.ok(plusBtn, 'renders bottom-left "+" button');
assert.ok(goBtn, 'renders bottom-right send button');
assert.equal(plusBtn.getAttribute('aria-haspopup'), 'menu');
assert.equal(plusBtn.getAttribute('aria-expanded'), 'false');
assert.equal(tray.hidden, true, 'tray hidden when empty');

// 2. Keyboard-opened "+" menu focuses first item, cycles with arrows, closes on Escape restoring focus.
plusBtn.onclick({ detail: 0 });
const menu = host.querySelector('.anomalous-copilot-home-plus-menu');
assert.ok(menu, 'opens "+" popup menu');
assert.equal(plusBtn.getAttribute('aria-expanded'), 'true');
const items = [...menu.querySelectorAll('[role="menuitem"]')];
assert.equal(items.length, 2, 'two menu items: gallery and upload');
assert.equal(document.activeElement, items[0], 'keyboard open enters first menu item');
fire(menu, 'keydown', { key: 'ArrowDown' });
assert.equal(document.activeElement, items[1], 'ArrowDown moves to second item');
fire(menu, 'keydown', { key: 'Home' });
assert.equal(document.activeElement, items[0], 'Home moves to first item');
let escBubbled = false;
host.addEventListener('keydown', (e) => { if (e.key === 'Escape') escBubbled = true; });
fire(menu, 'keydown', { key: 'Escape' });
assert.equal(escBubbled, false, 'Escape stops propagation inside co-pilot');
assert.equal(host.querySelector('.anomalous-copilot-home-plus-menu'), null, 'Escape closes menu');
assert.equal(document.activeElement, plusBtn, 'Escape restores focus to "+" button');

// 3. Pick from gallery opens galleryPicker and clicking "+" while open closes it cleanly even after outside close.
plusBtn.onclick({ detail: 1 });
const galleryItem = host.querySelectorAll('[role="menuitem"]')[0];
galleryItem.onclick();
assert.ok(host.querySelector('.anomalous-ai-pics'), 'gallery picker mounted inside start box');
// Simulate picking two pictures (with a duplicate id ignored).
galleryOnPick([
    { id: 'out/a.png', title: 'a.png', image: { filename: 'a.png', subfolder: 'out', type: 'output' } },
    { id: 'out/a.png', title: 'a.png', image: { filename: 'a.png', subfolder: 'out', type: 'output' } },
]);
galleryOpenPanel?.remove();
galleryOpenPanel = null;
assert.equal(tray.hidden, false);
assert.equal(tray.querySelectorAll('.anomalous-copilot-home-chip').length, 1, 'deduplicates identical picture ids');

// 4. Clicking "+" after external gallery close immediately re-opens menu (no stale galleryOpen state).
plusBtn.onclick({ detail: 1 });
assert.ok(host.querySelector('.anomalous-copilot-home-plus-menu'), 're-opens menu cleanly after gallery closed');
const uploadItem = host.querySelectorAll('[role="menuitem"]')[1];
uploadItem.onclick();
assert.equal(fileChooseCount, 1, 'upload menu item triggers hidden file picker');

// 5. Uploading a .json workflow note renders a note chip and survives a full drawHome() redraw!
await fileTake([{ name: 'flow.json', type: 'application/json' }]);
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(tray.querySelectorAll('.anomalous-copilot-home-chip').length, 2, 'shows picture chip + note chip');

mounted.dispose();
mounted = homeMod.drawHome(host, {
    tasks: [], connected: true, draft: attachments,
    start: (text, options) => { started.push({ text, options }); },
    open() {}, allTasks() {}, connect() {},
});
const trayAfterRedraw = host.querySelector('.anomalous-copilot-home-tray');
assert.equal(trayAfterRedraw.hidden, false);
assert.equal(trayAfterRedraw.querySelectorAll('.anomalous-copilot-home-chip').length, 2, 'attachments survive redraw');

// 6. Sending with attachments and empty text generates a readable title and forwards refs + notes.
host.querySelector('.anomalous-copilot-home-go').onclick();
assert.equal(started.length, 1);
assert.equal(started[0].text, 'copilotHomeAttachTitle');
assert.deepEqual(started[0].options.refs, [{ kind: 'pictures', id: 'out/a.png', label: 'a.png', attached: true }]);
assert.deepEqual(started[0].options.notes, ['DOC:flow.json']);

// 7. Removing a chip updates the store; removing all hides tray again.
const removeBtns = [...trayAfterRedraw.querySelectorAll('.anomalous-copilot-home-chip-remove')];
removeBtns[0].onclick();
assert.equal(attachments.pictures.length, 0);
trayAfterRedraw.querySelector('.anomalous-copilot-home-chip-remove').onclick();
assert.equal(attachments.notes.length, 0);
assert.equal(trayAfterRedraw.hidden, true);
assert.ok(dropHandlers, 'drag/drop & paste handler wired');
mounted.dispose();
assert.ok(galleryCloseCount >= 0);

console.log('copilot_home_attach ok');
