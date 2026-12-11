/** Additional model editor, link preview and node-card words in the shared locale catalog. */
import { i18n } from './locales.js';
export { translate } from './locales.js';

Object.assign(i18n.zh, {
    modelClearFetched: '清除已拉取资料', modelFetchedCleared: '已清除站点资料',
    modelClearExplain: '清除这份站点资料？封面、来源链接和你自己写的内容都会保留。',
    modelAddSource: '添加链接', modelRemoveSource: '移除链接', modelRefreshSource: '从此链接刷新主资料',
    modelCoverFallback: '已保存文字资料，并改用了第 {n} 个封面。', modelCoverTooBig: '封面超过大小上限。',
    modelCoverFormat: '封面格式不受支持。', modelCoverNetwork: '封面读取或保存失败。',
    modelCoverUnavailable: '此封面不可用', loraCopyOnly: '未连接正向框 · 点词复制',
    loraTargetBox: '写入目标', loraPackPrefs: '词包设置',
});
Object.assign(i18n.en, {
    modelClearFetched: 'Clear fetched details', modelFetchedCleared: 'Fetched details cleared',
    modelClearExplain: 'Clear these site details? Your cover, source links and everything you wrote will be kept.',
    modelAddSource: 'Add link', modelRemoveSource: 'Remove link', modelRefreshSource: 'Refresh details from this link',
    modelCoverFallback: 'Saved the details and used cover {n}.', modelCoverTooBig: 'The cover exceeds the size limit.',
    modelCoverFormat: 'Unsupported cover format.', modelCoverNetwork: 'Could not read or save the cover.',
    modelCoverUnavailable: 'Cover unavailable', loraCopyOnly: 'No positive prompt connected · click a word to copy',
    loraTargetBox: 'Write to', loraPackPrefs: 'Word pack settings',
});
