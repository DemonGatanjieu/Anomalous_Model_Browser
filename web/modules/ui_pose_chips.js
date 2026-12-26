/** The control library's families of poses as a row of chips, each with how many it holds; narrow, one row that slides. */
import { POSE_CATEGORIES } from './pose_library.js';
import { el } from './ui_dom.js';

/** `onPick(category)` after a press. `draw(items, category)` shows `items` counted, `category` pressed. */
export function familyChips(scope, { t, onPick }) {
    const root = el('div', 'anomalous-pose-chips');
    /** The wheel moves a row that slides sideways, an edge fades where more waits. */
    function edges() {
        const more = root.scrollWidth - root.clientWidth;
        root.classList.toggle('has-before', more > 1 && root.scrollLeft > 1);
        root.classList.toggle('has-after', more > 1 && root.scrollLeft < more - 1);
    }
    scope.listen(root, 'scroll', edges, { passive: true });
    scope.listen(root, 'wheel', event => {
        if (root.scrollWidth <= root.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
        event.preventDefault();
        root.scrollLeft += event.deltaY;
    }, { passive: false });
    const resized = new ResizeObserver(edges);
    resized.observe(root);
    scope.onDispose(() => resized.disconnect());
    return {
        root,
        draw(items, chosen) {
            const count = category => items.filter(item => category === 'all' || item.category === category).length;
            root.replaceChildren(...['all', 'custom', ...POSE_CATEGORIES.filter(key => key !== 'custom')].map(category => {
                const pill = el('button', 'anomalous-pose-chip');
                pill.type = 'button';
                pill.append(el('span', '', t(`poseCategory_${category}`)), el('span', 'anomalous-pose-chip-count', count(category)));
                pill.setAttribute('aria-pressed', String(chosen === category));
                pill.onclick = () => onPick(category);
                return pill;
            }));
            edges();
        },
    };
}
