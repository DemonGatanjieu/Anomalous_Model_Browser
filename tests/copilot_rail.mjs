// node tests/copilot_rail.mjs — the AI page's column of tasks (ui_copilot_rail.js): waiting on the user first, then by
// day; found by name; a long list drawn in parts; while tasks change, the words looked for and unchanged rows stay.
import assert from 'node:assert/strict';
import { fire, installPage } from './fake_page/dom.mjs';

installPage({ fetch: async () => ({ ok: true, json: async () => ({}) }) });
globalThis.__loadOrderStand = new Proxy({}, { get: (own, key) => (key === 'then' ? undefined : () => undefined) });
const { translate: t } = await import('../web/modules/locales.js');
const { dayGroups, drawTaskRail, dropTaskRail, findTasks } = await import('../web/modules/ui_copilot_rail.js');

const now = new Date(2026, 11, 25, 9, 0);
const at = (days, hour = 12) => new Date(2026, 11, 25 - days, hour).getTime() / 1000;
const task = (id, updated, more = {}) => ({ id, title: `Task ${id}`, updated, asks: 0, errors: 0, images: 0, ended: updated, cover: null, ...more });

// --- the groups ---------------------------------------------------------------------------------------------------
const tasks = [task('a', at(0, 1)), task('b', at(1, 23)), task('c', at(1, 0)), task('d', at(7, 0)), task('e', at(8, 23)), task('f', at(30), { asks: 1, ended: null })];
assert.deepEqual(dayGroups(tasks, now).map(([key, list]) => [key, list.map(item => item.id).join('')]),
    [['copilotMenuWaiting', 'f'], ['activityToday', 'a'], ['activityYesterday', 'bc'], ['copilotRailWeek', 'd'], ['copilotRailOlder', 'e']],
    'by the calendar day, not by 24 hours; one that waits is first however old');
assert.deepEqual(dayGroups([], now), []);
assert.deepEqual(findTasks([task('1', 1, { title: 'Red Barn at night' }), task('2', 1, { title: 'Barn' })], ' night  barn ').map(item => item.id), ['1'], 'every word, in any order and case');

// --- the column ---------------------------------------------------------------------------------------------------
const rail = document.createElement('nav');
document.body.append(rail);
const opened = [];
const many = Array.from({ length: 70 }, (_, index) => task(`t${index}`, at(0) - index, { title: index % 2 ? `Cat ${index}` : `Dog ${index}` }));
const draw = (list, currentId = null) => drawTaskRail(rail, { tasks: list, currentId, open: id => opened.push(id), newTask: () => opened.push('new'), foot: [['plug', 'aiConnect', () => opened.push('foot')]] });
const rows = () => rail.querySelectorAll('.anomalous-copilot-rail-row');
const find = () => rail.querySelector('.anomalous-copilot-rail-find');
draw(many.slice(0, 5), 't1');
assert.equal(find().hidden, true, 'a few tasks: nothing to look for');
assert.deepEqual([rows().length, rows().findIndex(row => row.classList.contains('is-current'))], [5, 1]);
draw(many);
assert.deepEqual([find().hidden, rows().length], [false, 60], 'a long list in parts');
fire(rail.querySelector('.anomalous-copilot-rail-list').querySelectorAll('button').at(-1), 'click');
assert.equal(rows().length, 70);
find().value = 'cat';
fire(find(), 'input');
assert.equal(rows().length, 35);
const kept = [find(), rows()[0]];
draw(many.map(item => (item.id === 't3' ? { ...item, asks: 1 } : item)), 't1');
assert.deepEqual([rows().length, find() === kept[0], rows()[1] === kept[1]], [35, true, true], 'a task changed: still looking for cats, the other rows as they were');
assert.ok(rows()[0].classList.contains('is-asks'), 'the one that asks is first now');
assert.ok(rows()[1].classList.contains('is-current'));
find().value = 'horse';
fire(find(), 'input');
assert.equal(rail.querySelector('.anomalous-copilot-rail-none').textContent, t('copilotRailNone'));
const outside = rail.querySelectorAll('button').filter(node => node.classList.contains('anomalous-copilot-menu-row'));
assert.equal(outside.length, 2, 'New task and the foot once, however often it is drawn');
outside.forEach(node => fire(node, 'click'));
assert.deepEqual(opened, ['new', 'foot']);
dropTaskRail(rail);
draw(many);
assert.deepEqual([find().value, rows().length], ['', 60], 'opened again: from the start');

console.log('copilot_rail ok');
