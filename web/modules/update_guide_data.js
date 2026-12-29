// Content only. Maintenance checklist: docs/architecture/update-guide.md.
// Change the ID only when users should see a new guide, never for typo fixes.
export const CURRENT_UPDATE_GUIDE = Object.freeze({
    id: '2026-12-characters-home-tab-simplify',
    steps: Object.freeze([
        { id: 'seven-places', icon: '🧭', titleKey: 'updateGuidePlacesTitle', bodyKey: 'updateGuidePlacesBody' },
        { id: 'home-draw', icon: '🎨', titleKey: 'updateGuideHomeTitle', bodyKey: 'updateGuideHomeBody' },
        { id: 'characters', icon: '🪪', titleKey: 'updateGuideCastTitle', bodyKey: 'updateGuideCastBody' },
        { id: 'tab-and-workflows', icon: '⚡', titleKey: 'updateGuideTabTitle', bodyKey: 'updateGuideTabBody' },
        { id: 'ai-and-drafts', icon: '✨', titleKey: 'updateGuideAiTitle', bodyKey: 'updateGuideAiBody' },
    ]),
});

// How-to for the audio studio; the "!" button opens it while the audio domain is active.
// Optional field: titleKey (dialog title).
export const AUDIO_USAGE_GUIDE = Object.freeze({
    id: 'audio-studio-usage',
    titleKey: 'audioGuideTitle',
    steps: Object.freeze([
        { id: 'files', icon: '🎙️', titleKey: 'audioGuideFilesTitle', bodyKey: 'audioGuideFilesBody' },
        { id: 'drag', icon: '🧲', titleKey: 'audioGuideDragTitle', bodyKey: 'audioGuideDragBody' },
        { id: 'tags', icon: '🏷️', titleKey: 'audioGuideTagsTitle', bodyKey: 'audioGuideTagsBody' },
        { id: 'script', icon: '📜', titleKey: 'audioGuideScriptTitle', bodyKey: 'audioGuideScriptBody' },
        { id: 'generate', icon: '🎧', titleKey: 'audioGuideGenerateTitle', bodyKey: 'audioGuideGenerateBody' },
    ]),
});

export function validateUpdateGuide(guide, locales) {
    if (!guide || typeof guide.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(guide.id)) return false;
    if (!Array.isArray(guide.steps) || guide.steps.length < 1 || guide.steps.length > 5) return false;
    if (guide.titleKey !== undefined && !['zh', 'en'].every(locale => typeof locales[locale]?.[guide.titleKey] === 'string')) return false;
    const ids = new Set();
    return guide.steps.every(step => {
        if (!step || typeof step.id !== 'string' || !step.id || ids.has(step.id)) return false;
        ids.add(step.id);
        if (typeof step.icon !== 'string' || !step.icon || step.icon.length > 8) return false;
        return ['titleKey', 'bodyKey'].every(field => typeof step[field] === 'string'
            && ['zh', 'en'].every(locale => typeof locales[locale]?.[step[field]] === 'string'
                && locales[locale][step[field]].trim().length > 0));
    });
}
