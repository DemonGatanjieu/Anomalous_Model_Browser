/** The user's own cards and reference packs (ui_ai_cards.js), added to the shared catalog like locales_model_sources. */
import { i18n } from './locales.js';
export { translate } from './locales.js';

Object.assign(i18n.zh, {
    cardsNew: '自己写一张（进阶）', cardsOff: '关', cardsModels: '只给', cardsFrom: '来自', cardsInside: '内容',
    cardsStep1: '打开卡片文件夹', cardsStep2: '把想让 AI 记住的写成文本文件，存成 .md', cardsStep3: '回到这里，它就在了；删掉文件就没了',
    cardsBuiltin: 'AMB 默认护栏', cardsBuiltinNote: '已自动生效，平时不用改。', cardsMine: '已启用', cardsOffers: '推荐添加', cardsAdvanced: '进阶',
    cardsKind_card: '单页精华卡', cardsKind_pack: '完整资料包', cardsKindFor: '{models} · 精华卡',
    cardsOpen: '打开卡片文件夹', cardsUnread_too_big: '文件太大，读不了', cardsUnread_unreadable: '读不懂这个文件', cardsUnread_empty: '里面还没有字',
    cardsAdd: '放进来', cardsGet: '补齐完整版 · {size}', cardsUpdate: '更新', cardsRemove: '移除', cardsRemovePack: '彻底移除', cardsWorking: '正在处理…', cardsDownloading: '正在下载…',
    cardsBy: '{author} · {license} 协议', cardsPack: '{count} 篇', cardsVersion: '版本', cardsOwnPack: '你自己放进来的', cardsOwnTest: 'AMB 实测，不用联网',
    cardsText: '看原文（AI 读到的就是这些）', cardsPage: '原项目 ↗', cardsYesGet: '下载',
    cardsAskGet: '从 GitHub 下载「{name}」？\n\n作者 {author}，{license} 协议，约 {size}。\n只留下文字，不会运行里面的程序。GitHub 没有提供核对用的指纹，所以只能确认是从原项目下载的。',
    cardsAskUpdate: '去 GitHub 看看「{name}」有没有新版？有就换成新的。\n\n你改过或加过的内容，会先连同旧版一起放进回收站。',
    cardsAskRemove: '移除「{name}」？\n\n文件会放进回收站，AI 不会再看到它。', cardsAskRemovePack: '彻底移除「{name}」？\n\n整个文件夹和开关都会清掉。你改过或加过东西的话，会放进回收站。',
    cardsDone_installed: '「{name}」加好了，下个任务起 AI 就能用。', cardsDone_updated: '「{name}」已经换成新版。', cardsDone_current: '「{name}」已经是最新的。',
    cardsDone_removed: '「{name}」已经移除干净。', cardsDone_trashed: '「{name}」已经移除，文件在回收站里。',
    cardsError_network: '连不上 GitHub（{detail}）。可以在设置里填代理再试，或者自己从 GitHub 下载压缩包，解压后放进卡片文件夹。',
    cardsError_too_big: '这个资料包比预计大太多，没有安装。', cardsError_unsafe: '压缩包里有不安全的文件名，没有安装。', cardsError_bad_archive: '下载的压缩包是坏的，再试一次。',
    cardsError_no_text: '里面没有能读的文章，没有安装。', cardsError_bad_source: '下载被转到了别的网站，已经停下。', cardsError_exists: '文件夹里已经有同名的东西了，先移走它。',
    cardsError_not_offered: '这个已经不在推荐里了。', cardsError_gone: '它已经不在了。', cardsError_busy: '上一个还没弄完，等一下再点。', cardsError_in_use: '文件正被别的程序用着，关掉再试。',
    cardsError_trash: '没能移除，什么都没删：{detail}', cardsError_write: '没写进去：{detail}', cardsError_other: '没做成：{detail}',
});
Object.assign(i18n.en, {
    cardsNew: 'Write your own (advanced)', cardsOff: 'Off', cardsModels: 'Only for', cardsFrom: 'From', cardsInside: 'Holds',
    cardsStep1: 'Open the card folder', cardsStep2: 'Write what the AI should remember in a text file and save it as .md', cardsStep3: 'Come back: it is here. Delete the file and it is gone',
    cardsBuiltin: 'AMB defaults', cardsBuiltinNote: 'Already at work; normally nothing to change.', cardsMine: 'Added', cardsOffers: 'Recommended', cardsAdvanced: 'Advanced',
    cardsKind_card: 'Card', cardsKind_pack: 'Pack', cardsKindFor: '{models} · Card',
    cardsOpen: 'Open the card folder', cardsUnread_too_big: 'The file is too big to read', cardsUnread_unreadable: 'This file cannot be read', cardsUnread_empty: 'Nothing written in it yet',
    cardsAdd: 'Add', cardsGet: 'Get the full pack · {size}', cardsUpdate: 'Update', cardsRemove: 'Remove', cardsRemovePack: 'Remove completely', cardsWorking: 'Working…', cardsDownloading: 'Downloading…',
    cardsBy: '{author} · {license} licence', cardsPack: '{count} chapters', cardsVersion: 'Version', cardsOwnPack: 'Put here by you', cardsOwnTest: 'AMB tests, no download',
    cardsText: 'Read it (this is what the AI gets)', cardsPage: 'The project ↗', cardsYesGet: 'Download',
    cardsAskGet: 'Download "{name}" from GitHub?\n\nBy {author}, {license} licence, about {size}.\nOnly the text is kept; no program in it is run. GitHub gives no fingerprint to check it by, only that it came from the project.',
    cardsAskUpdate: 'Look on GitHub for a newer "{name}" and put it in place of this one?\n\nAnything you changed or added goes to the Recycle Bin first, with the old version.',
    cardsAskRemove: 'Remove "{name}"?\n\nThe file goes to the Recycle Bin and the AI no longer sees it.', cardsAskRemovePack: 'Remove "{name}" completely?\n\nIts folder and its switch go. If you changed or added anything, it goes to the Recycle Bin.',
    cardsDone_installed: '"{name}" is in. The AI can use it from the next task.', cardsDone_updated: '"{name}" is now the new version.', cardsDone_current: '"{name}" is up to date.',
    cardsDone_removed: '"{name}" is gone completely.', cardsDone_trashed: '"{name}" is removed; its files are in the Recycle Bin.',
    cardsError_network: 'GitHub cannot be reached ({detail}). Set a proxy in Settings and try again, or download the archive from GitHub yourself and unpack it into the card folder.',
    cardsError_too_big: 'This pack is far bigger than it should be; nothing was installed.', cardsError_unsafe: 'The archive holds unsafe file names; nothing was installed.', cardsError_bad_archive: 'The archive arrived broken. Try again.',
    cardsError_no_text: 'There is nothing to read in it; nothing was installed.', cardsError_bad_source: 'The download was sent to another site and stopped.', cardsError_exists: 'Something of that name is in the folder already. Move it away first.',
    cardsError_not_offered: 'This is no longer offered.', cardsError_gone: 'It is no longer there.', cardsError_busy: 'The last one is still under way. Try again in a moment.', cardsError_in_use: 'Another program is using the file. Close it and try again.',
    cardsError_trash: 'Could not remove it; nothing was deleted: {detail}', cardsError_write: 'Could not write it: {detail}', cardsError_other: 'It did not work: {detail}',
});
