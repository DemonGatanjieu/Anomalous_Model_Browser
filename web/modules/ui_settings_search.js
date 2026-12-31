/**
 * Searching the settings page: every tab's cards at once, with only the rows that hold the words typed. A row is
 * found by its name in either language, by what it offers, by its card's title and by the everyday words in
 * WORDS; only when none is, by what the help texts say. Rows that fill in later (a card asking the server first)
 * are looked at when they come.
 * ui_settings_page.js draws the cards and gives them here.
 */

import { i18n, translate as t } from './locales.js';
import { el } from './ui_dom.js';

// What people call a setting when they do not know its name (by its title key). Never shown; the page walk looks each one up.
export const WORDS = Object.freeze({
    sidebarViewMode: '布局 密度 卡片大小 layout density card size',
    sidebarUiScale: '字体 字号 大小 放大 缩小 font text size zoom bigger smaller',
    settingsTheme: '夜间 黑色 白色 暗色 亮色 颜色 配色 皮肤 color colour skin night',
    mainLanguageSetting: '语言 英文 英语 language chinese',
    settingsCards: '封面 cover',
    sidebarCardQuality: '封面 清晰 模糊 省内存 cover blurry sharp memory',
    settingsCacheTitle: '清理 空间 占用 磁盘 clean disk space',
    visTitle: '安全盾 盾牌 nsfw r18 打码 遮挡 隐私 shield blur censor',
    mainEntryModeSetting: '按钮 图标 悬浮 立方体 快捷键 cube icon shortcut hotkey',
    settingsLayout: '找不到窗口 窗口跑了 移动 window lost move',
    canvasTab: '补全 自动连线 按键 键盘 complete autocomplete wire key',
    tabEnglish: '节点名 语言 英文 中文 node names language chinese',
    canvasMenuGroup: '右键 鼠标 context mouse',
    settingsProxy: '梯子 vpn 科学上网 翻墙 连不上 clash v2ray cannot connect',
    settingsNetworkTest: 'c站 连不上 网络不好 cannot connect ping',
    settingsEngineRow: '加速 太慢 卡 speed slow',
    settingsDownloads: '保存位置 目录 路径 path save',
    settingsHfMirror: '抱脸 huggingface hf 太慢 加速 slow',
    settingsDownloadKey: 'c站 密钥 登录 token login',
    settingsSidecars: '多余的文件 文件夹乱 json clutter sidecar',
    settingsPutBackOnOpen: '标红 红框 缺模型 自动修复 red missing repair',
    settingsCheckOnOpen: '标红 红框 缺模型 提醒 red warning',
    sidebarProvenance: '哈希 hash sha256',
    settingsDeeplKey: '翻译 英文 谷歌 google translate',
    tidyUsagePacksTitle: '插件 清理 custom nodes unused',
    settingsBackup: '搬家 换电脑 重装 迁移 恢复 还原 move restore reinstall',
    settingsGuide: '教程 帮助 文档 手册 manual docs',
    updateGuideReplay: '版本 更新日志 version changelog',
    settingsFeedback: 'bug 出错 报错 联系作者 error contact',
    settingsElseScan: '扫描 改名 改文件名 重新获取 civitai c站 名称 rename refetch',
    settingsElseAi: 'ai 大模型 机器人 mcp claude gemini chatgpt codex 自动 agent',
});
const UNITS = '.anomalous-scan-setting, .anomalous-menu-entry';
const HELP = '.anomalous-scan-setting-help, .anomalous-menu-entry-help';

const plain = text => String(text || '').normalize('NFKC').toLowerCase();

/** Whether every word of `query` is somewhere in `text`. */
export const holds = (query, text) => {
    const words = plain(query).split(/\s+/).filter(Boolean), within = plain(text);
    return words.length > 0 && words.every(word => within.includes(word));
};

/** All a setting may be found by: its names, the everyday words, and `shown` (what stands on the page). */
export const wordsFor = (key, shown = '') => [i18n.zh[key], i18n.en[key], WORDS[key], shown].filter(Boolean).join('\n');

/** What stands in `unit`, its help text only with `helps`. */
function shownIn(unit, helps) {
    const help = unit.querySelector(HELP)?.textContent;
    return helps || !help ? unit.textContent : unit.textContent.replace(help, '');
}

/** `card`'s rows cut down to those `query` finds (with `helps`, in the help texts too); false, the card hidden, when it finds none. */
function narrow(card, query, helps) {
    const title = wordsFor(card.dataset.setting, card.querySelector('h3')?.textContent);
    const units = [...card.querySelectorAll(UNITS)];
    const whole = holds(query, units.length || !helps ? title : `${title}\n${card.textContent}`);
    const hits = units.filter(unit => whole || holds(query, `${title}\n${wordsFor(unit.dataset.setting, shownIn(unit, helps))}`));
    for (const unit of units) unit.hidden = !hits.includes(unit);
    card.classList.toggle('is-narrowed', !whole);
    card.hidden = !whole && !hits.length;
    return !card.hidden;
}

/** The box the words are typed in; `onSearch(words)` at each change. Esc empties it before it closes anything. */
export function searchBox(words, onSearch) {
    const input = el('input', 'amb-tag-search anomalous-settings-search');
    input.type = 'search';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = t('settingsSearch');
    input.setAttribute('aria-label', t('settingsSearch'));
    input.value = words;
    input.oninput = () => onSearch(input.value);
    input.onkeydown = (event) => {
        if (event.key !== 'Escape' || !input.value) return;
        event.preventDefault();
        event.stopPropagation();
        input.value = '';
        onSearch('');
    };
    return input;
}

/**
 * The results in `body`, from `tabs` ([{ label, cards }]). Returns { show(words), stop() }: `show` cuts the cards
 * down to new words, `stop` ends the watch for rows that come later.
 */
export function searchResults(body, tabs) {
    const none = el('p', 'anomalous-settings-none');
    none.setAttribute('role', 'status');
    const parts = tabs.map(({ label, cards }) => ({ head: el('h2', 'anomalous-settings-from', label), cards }));
    body.replaceChildren(...parts.flatMap(({ head, cards }) => [head, ...cards]), none);
    let words = '';
    const show = (typed = words) => {
        words = typed;
        const look = helps => parts.map(({ head, cards }) => {
            const found = cards.filter(card => narrow(card, words, helps)).length > 0;
            head.hidden = !found;
            return found;
        }).includes(true);
        const any = look(false) || look(true);
        const says = any ? '' : t('settingsSearchNone', { words: words.trim() });
        none.hidden = any;
        if (none.textContent !== says) none.textContent = says;
    };
    // Only what is added to the cards; hiding a row or saying "nothing found" is no such change.
    const watch = new MutationObserver(() => show());
    for (const { cards } of parts) for (const card of cards) watch.observe(card, { childList: true, subtree: true });
    return { show, stop: () => watch.disconnect() };
}
