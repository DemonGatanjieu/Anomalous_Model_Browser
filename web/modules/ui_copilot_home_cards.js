/**
 * What the co-pilot's start (ui_copilot_home.js) shows under its box, so nothing has to be known beforehand: a card for
 * each thing an AI does here (every way to start, and enlarging a picture; ai_start_scenes.js), and the newest output
 * pictures, one press each to bring along or leave. They only draw; what a press does is the start's.
 */

import { translate as t } from './locales.js';
import { startOf } from './ai_start_scenes.js';
import { art } from './ui_ai_art.js';
import { galleryPictures, pictureTile } from './ui_ai_gallery_pick.js';
import { button, el } from './ui_dom.js';

// Way to start -> its picture (ui_ai_art.js), in the order they stand: four about pictures, then the rest.
const CARDS = { say: 'way_picture', picture: 'way_repaint', upscale: 'way_upscale', like: 'way_process', plan: 'notes', models: 'start_models', voice: 'start_voice', private: 'start_private' };
const PICTURES = 8;
const READ = 16; // videos among them are left out

/** The cards; `pick(start)`: one was pressed. Returns {node, mark(id) (the one in the box is lit)}. */
export function startCards(pick) {
    const node = el('section', 'anomalous-copilot-home-cans');
    const grid = el('div', 'anomalous-copilot-home-can-grid');
    for (const [id, picture] of Object.entries(CARDS)) {
        const start = startOf(id);
        const card = button('anomalous-copilot-home-can', '', () => pick(start));
        const words = el('span', 'anomalous-copilot-home-can-words');
        words.append(el('b', '', start.name), el('span', '', t(`copilotCan_${id}`)));
        card.dataset.start = id;
        card.append(art(picture, 'anomalous-copilot-home-can-art', 44), words);
        grid.append(card);
    }
    node.append(el('div', 'anomalous-copilot-home-label', t('copilotHomeCan')), grid);
    return {
        node,
        mark(id) {
            for (const card of grid.children) {
                card.classList.toggle('is-on', card.dataset.start === id);
                card.setAttribute('aria-pressed', String(card.dataset.start === id));
            }
        },
    };
}

/**
 * The newest pictures. `has(id)`: whether one is in the box; `press(item)`: puts it in or takes it out; `all()`: the
 * gallery to pick from. Returns {node (hidden while there is none), read() (looks for new ones), mark(wanted) (which are
 * in the box; `wanted`: the start in the box still lacks its picture), stop()}.
 */
export function newestPictures({ has, press, all }) {
    const abort = new AbortController();
    const node = el('section', 'anomalous-copilot-home-recent');
    const label = el('div', 'anomalous-copilot-home-label');
    const head = el('div', 'anomalous-copilot-home-recent-head');
    head.append(label, button('anomalous-copilot-link', t('copilotHomePlusGallery'), all));
    const row = el('div', 'anomalous-copilot-home-pics');
    node.append(head, row);
    node.hidden = true;
    let shown = '';
    let lacking = false;
    const mark = (wanted = lacking) => {
        lacking = wanted;
        label.textContent = t(wanted ? 'copilotHomePicsWanted' : 'copilotHomePics');
        node.classList.toggle('is-wanted', wanted);
        for (const tile of row.children) {
            tile.classList.toggle('is-picked', has(tile.dataset.id));
            tile.setAttribute('aria-pressed', String(has(tile.dataset.id)));
        }
    };
    return {
        node, mark,
        async read() {
            const found = await galleryPictures(1, READ, '', abort.signal).catch(() => null);
            if (!found || abort.signal.aborted) return; // the box still has its own way to the gallery
            const images = found.images.filter(image => image.media_type !== 'video').slice(0, PICTURES);
            const now = JSON.stringify(images.map(image => [image.subfolder, image.filename, image.mtime]));
            if (now !== shown) row.replaceChildren(...images.map(image => pictureTile(image, press)));
            shown = now;
            node.hidden = !images.length;
            mark();
        },
        stop: () => abort.abort(),
    };
}
