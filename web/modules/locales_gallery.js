/** Gallery and content visibility, added to the shared catalog like locales_model_sources. */
import { i18n } from './locales.js';
export { translate } from './locales.js';

Object.assign(i18n.zh, {
    visTitle: '内容可见度', visHelp: '应用到模型封面、示例图和图库。仅 SFW 会隐藏未分级内容。分级来自已有资料和手动标记，不分析画面。',
    vis_all: '全部显示', vis_blur: '模糊敏感内容', vis_hide: '隐藏 R18+', vis_sfw: '仅 SFW · 演示',
    visReveal: '临时查看这张图', visLock: '重新遮住', visBlocked: '内容已隐藏', visCover: '封面分级',
    rate_safe: 'SFW', rate_sensitive: '敏感', rate_adult: 'R18+', rate_unknown: '未分级', rate_reset: '恢复自动判断',
    markEdit: '分级和标签', markRating: '内容分级', markTags: '标签', markSame: '保持不变',
    markSave: '保存标记', markError: '未能保存，请刷新后重试。最多 32 个标签，每个不超过 48 个字符。',
    markAdd: '添加标签', markRemove: '移除标签', markSaved: '已保存标记', markSelect: '选择图片',
    markDone: '完成', markCount: '已选 {n} 项', markPage: '选本页', markLimit: '每次最多选择 500 项',
    gfModelTags: 'C 站模型标签', gfModelHint: '按模型哈希关联', gfModelHelp: '仅匹配 PNG 中记录了完整模型 SHA-256 且本地有对应标签的图片。',
    visHints: '按正向提示词辅助模糊', visHintsHelp: '在模糊或隐藏 R18+ 模式下，未分级 PNG 的正向提示词命中 nsfw、nude、全裸等词时也会模糊。可能误判或漏掉，不改分级。',
    rate_hint: '正向词命中，待复核', rate_review: '正向词待复核', gfReviewHelp: '只找正向含敏感词的未分级 PNG，忽略负向词。不会自动标记。',
    gfTitle: '筛选', gfApply: '应用筛选', gfClear: '清除筛选', gfReset: '重置', gfCancel: '取消',
    gfWhen: '文件修改时间', gfToday: '今天', gfWeek: '近 7 天', gfMonth: '近 30 天',
    gfShape: '画幅', gfWide: '横图', gfTall: '竖图', gfSquare: '方图', gfFormats: '格式',
    gfModels: '底模 / UNet', gfLoras: 'LoRA', gfSampler: '采样器', gfPositive: '正向提示词', gfNegative: '负向提示词',
    gfFrom: '开始日期', gfTo: '结束日期', gfWidth: '宽度', gfHeight: '高度', gfMin: '最小', gfMax: '最大',
    gfGuide: '同一项满足任一值，不同项须同时满足。多值用逗号分隔。', gfAny: '不限',
    gfLoading: '正在读取图片信息… {done} / {total}', gfInvalid: '请检查范围或筛选条件。',
    gfNote: '未记录参数的文件不会匹配参数条件。可见度与设置中隐藏的格式始终优先。',
});

Object.assign(i18n.en, {
    visTitle: 'Content visibility', visHelp: 'Applies to model covers, examples and Gallery. SFW only hides unrated media. Ratings use existing metadata and manual marks, without image analysis.',
    vis_all: 'Show all', vis_blur: 'Blur sensitive media', vis_hide: 'Hide R18+', vis_sfw: 'SFW only · Presentation',
    visReveal: 'Reveal this image temporarily', visLock: 'Mask again', visBlocked: 'Content hidden', visCover: 'Rate cover',
    rate_safe: 'SFW', rate_sensitive: 'Sensitive', rate_adult: 'R18+', rate_unknown: 'Unrated', rate_reset: 'Use automatic rating',
    markEdit: 'Ratings and tags', markRating: 'Rating', markTags: 'Tags', markSame: 'Keep unchanged',
    markSave: 'Save marks', markError: 'Could not save. Refresh and retry. Use up to 32 tags of 48 characters each.',
    markAdd: 'Add tags', markRemove: 'Remove tags', markSaved: 'Marks saved', markSelect: 'Select media',
    markDone: 'Done', markCount: '{n} selected', markPage: 'Select page', markLimit: 'Select up to 500 items at once',
    gfModelTags: 'Civitai model tags', gfModelHint: 'By model hash', gfModelHelp: 'Requires a full model SHA-256 in the PNG matching a locally tagged model.',
    visHints: 'Blur positive prompt matches', visHintsHelp: 'In Blur and Hide R18+ modes, blur unrated PNGs with positive terms such as nsfw or nude. Matches can be wrong or incomplete. Ratings stay unchanged.',
    rate_hint: 'Positive prompt match, needs review', rate_review: 'Review prompt hits', gfReviewHelp: 'Find unrated PNGs with sensitive positive terms. Negative prompts are ignored. No automatic ratings.',
    gfTitle: 'Filters', gfApply: 'Apply filters', gfClear: 'Clear filters', gfReset: 'Reset', gfCancel: 'Cancel',
    gfWhen: 'File modified', gfToday: 'Today', gfWeek: 'Last 7 days', gfMonth: 'Last 30 days',
    gfShape: 'Orientation', gfWide: 'Landscape', gfTall: 'Portrait', gfSquare: 'Square', gfFormats: 'Format',
    gfModels: 'Checkpoint / UNet', gfLoras: 'LoRA', gfSampler: 'Sampler', gfPositive: 'Positive prompt', gfNegative: 'Negative prompt',
    gfFrom: 'Start date', gfTo: 'End date', gfWidth: 'Width', gfHeight: 'Height', gfMin: 'Min', gfMax: 'Max',
    gfGuide: 'Match any value in a field and all fields together. Separate values with commas.', gfAny: 'Any',
    gfLoading: 'Reading image details… {done} / {total}', gfInvalid: 'Check your ranges and filters.',
    gfNote: 'Missing parameters do not match parameter filters. Visibility and hidden formats always apply.',
});
