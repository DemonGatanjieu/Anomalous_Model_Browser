import { indexedModel, valueLabel } from './model_names.js';
import { isModelFilePath } from './node_material_actions.js';

export const outputQuery = image => new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '' });

/** The entry's picture: the newest made with its values, else the one it was kept from; null for none. */
function pictureOf(entry, pictures) {
    for (const source of entry.sources) {
        const made = source.signature && pictures[source.signature]?.newest;
        if (made) return { thumb: `/anomalous/output_thumbnail?${outputQuery(made)}`, full: `/view?${outputQuery(made)}&type=output`, title: made.filename };
    }
    for (const source of entry.sources) {
        if (source.preview) return { thumb: source.preview, full: source.image ? `/view?${outputQuery(source.image)}&type=output` : source.preview, title: source.image?.filename || source.label };
        if (source.image) return { thumb: `/anomalous/output_thumbnail?${outputQuery(source.image)}`, full: `/view?${outputQuery(source.image)}&type=output`, title: source.image.filename };
    }
    return null;
}

/** Prefer the target model (changed slots first), then the output made with these values. */
export function setMedia(rows, entry, pictures, models) {
    const targets = rows.filter(row => isModelFilePath(row.to));
    const changed = targets.filter(row => row.status === 'model');
    const target = (changed.length ? changed : targets).find(row => indexedModel(models, row.to)?.preview_url);
    const output = pictureOf(entry, pictures);
    const media = [];
    if (target) media.push({ full: indexedModel(models, target.to).preview_url, title: valueLabel(models, target.to) });
    if (output) media.push(output);
    return media;
}
