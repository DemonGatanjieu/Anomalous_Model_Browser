/**
 * One thing of the materials picker in full, in its right column (ui_ai_toolbox.js) after 详情 on a card: its
 * picture and name, taking it along, the star, a combo's or workflow's prompt alone, a model's own page; then
 * what it is: a node's sockets and settings, a combo's model and LoRAs, a prompt's words. A model has the switch
 * for its name, which paragraphs of its description AIs read (ui_ai_model_lock.js), and where its file lies.
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { aboutSection, nameSwitch } from './ui_ai_model_lock.js';
import { givenBadge, itemName, modelLine, picture, socketRow, tags, takeBackButton, tbButton, versionWord } from './ui_ai_toolbox_cards.js';
import { sourceBadge } from './ui_ai_toolbox_icons.js';
import { paintModelName } from './ui_model_name_switch.js';
import { el } from './ui_dom.js';

function section(title, children) {
    const box = el('section', 'anomalous-tb-section');
    box.append(el('h4', 'anomalous-tb-section-title', title), ...children);
    return box;
}

function textBlock(text, className = '') {
    return el('p', `anomalous-tb-text${className ? ` ${className}` : ''}`, text);
}

function socketList(sockets, side) {
    const list = el('div', 'anomalous-tb-socket-list');
    for (const socket of sockets) {
        const row = socketRow(socket, side);
        row.append(el('span', 'anomalous-tb-socket-type', socket.type));
        list.append(row);
    }
    return list;
}

function settingList(settings) {
    const list = el('div', 'anomalous-tb-setting-list');
    for (const setting of settings) {
        const row = el('div', 'anomalous-tb-setting');
        const value = setting.type === 'choice' ? t('aiTbChoices', { count: setting.choices }) : setting.default !== undefined ? String(setting.default).slice(0, 40) : setting.type;
        row.append(el('span', 'anomalous-tb-setting-name', setting.name), el('span', 'anomalous-tb-setting-value', value));
        list.append(row);
    }
    return list;
}

/** `list` of model files by AMB's names. */
function modelList(list) {
    const box = el('div', 'anomalous-tb-text is-list');
    box.append(...list.map(file => paintModelName(el('div', '', file), file)));
    return box;
}

/** What `item` is, under its buttons. */
function facts(item, ctx) {
    const prompt = [
        ...(item.positive || item.prompt ? [section(t('aiTbPositive'), [textBlock(item.positive || item.prompt, 'is-prompt')])] : []),
        ...(item.negative ? [section(t('aiTbNegative'), [textBlock(item.negative, 'is-prompt is-negative')])] : []),
    ];
    if (item.kind === 'nodes') {
        return [
            item.description && textBlock(item.description),
            item.category && section(t('aiTbCategory'), [textBlock(item.category.replaceAll('/', ' › '), 'is-soft')]),
            item.page && textBlock(t('aiTbPageExplain'), 'is-soft'),
            item.paid && textBlock(t('aiTbPaidExplain'), 'is-warn'),
            item.inputs.length && section(t('aiTbInputs'), [socketList(item.inputs, 'in')]),
            item.settings.length && section(t('aiTbSettingsTitle'), [settingList(item.settings)]),
            item.outputs.length && section(t('aiTbOutputs'), [socketList(item.outputs, 'out')]),
        ];
    }
    if (item.kind === 'packs') return [textBlock(t('aiTbPackHint'), 'is-soft')];
    if (item.kind === 'ways') return [item.about && textBlock(item.about)];
    if (item.kind === 'combos') return [item.loras?.length && section(t('aiTbLoraList'), [modelList(item.loras)]), ...prompt];
    if (item.kind === 'workflows') return [item.notes && textBlock(item.notes), ...prompt];
    if (item.kind === 'prompts') return prompt;
    const words = el('div', 'anomalous-tb-tags');
    words.append(...(item.words || []).map(word => el('span', 'anomalous-tb-tag', word)));
    return [
        nameSwitch(item, ctx), aboutSection(item, ctx),
        item.words?.length && section(t('aiTbWords'), [words]),
        section(t('aiTbFile'), [textBlock([item.folder, item.file].filter(Boolean).join('/'), 'is-soft is-path')]),
    ];
}

/** The detail of `item`. `ctx` as for card(), plus pickPrompt(id) and promptPicked(id) for the prompt inside a
 * combo or workflow, and openModel(item) (a model's own page) or null. */
export function detail(item, ctx) {
    const box = el('div', `anomalous-tb-detail is-${item.kind}`);
    if (['combos', 'workflows', 'models'].includes(item.kind)) box.append(picture(item, 'anomalous-tb-detail-cover'));
    const head = el('div', 'anomalous-tb-detail-head');
    if (item.source?.kind) head.append(sourceBadge(item.source, 40));
    const words = el('div', 'anomalous-tb-detail-words');
    words.append(el('div', 'anomalous-tb-detail-title', item.kind === 'models' ? itemName(item) : item.title));
    const sub = item.kind === 'nodes' ? [item.id, item.source.kind === 'pack' ? item.source.label : t(`aiTbSource_${item.source.kind}`)].join(' · ')
        : item.kind === 'models' ? versionWord(item) : '';
    if (sub) words.append(el('div', 'anomalous-tb-detail-sub', sub));
    words.append(...[modelLine(item, 'anomalous-tb-detail-sub')].filter(Boolean));
    head.append(words);
    const meta = tags(item);
    meta.prepend(givenBadge(ctx, item));
    const on = ctx.picked(item);
    const take = tbButton(`anomalous-tb-take${on ? ' is-on' : ''}`, [icon(on ? 'check' : 'plus', 15), t(on ? 'aiTbPicked' : 'aiTbPick')], () => ctx.toggle(item));
    take.setAttribute('aria-pressed', String(on));
    const liked = ctx.favorite(item);
    const actions = el('div', 'anomalous-tb-detail-actions');
    actions.append(tbButton(`anomalous-tb-like${liked ? ' is-on' : ''}`, [icon(liked ? 'starOn' : 'star', 15), t(liked ? 'aiToolboxUnfavorite' : 'aiToolboxFavorite')], () => void ctx.star(item)));
    const inner = item.kind === 'combos' ? `combo:${item.id}` : item.kind === 'workflows' ? `workflow:${item.id}` : null;
    if (inner && (item.prompt || item.negative)) {
        const has = ctx.promptPicked(inner);
        actions.append(tbButton('anomalous-tb-like', [icon(has ? 'check' : 'prompts', 15), t(has ? 'aiTbPromptPicked' : 'aiTbPickPrompt')], () => ctx.pickPrompt(inner)));
    }
    if (item.kind === 'models' && ctx.openModel) {
        actions.append(tbButton('anomalous-tb-like', [icon('page', 15), t('aiTbOpenModelPage')], () => ctx.openModel(item), t('aiTbOpenModelPageHint')));
    }
    actions.append(takeBackButton(ctx, item, true));
    box.append(head, meta, take, actions, ...facts(item, ctx).filter(Boolean));
    return box;
}
