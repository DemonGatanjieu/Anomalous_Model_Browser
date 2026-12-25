/**
 * Drawings that follow something for as long as their node is on the page (no DOM of its own). A page draws itself
 * anew at every visit; one that was left lets go here, else it would stay in memory with all its elements.
 */
export function pageWatchers() {
    const watchers = new Map(); // node -> { draw, shown }

    /** What still draws: a node not on the page yet counts, one that left it does not. */
    function live() {
        for (const [node, watcher] of watchers) {
            if (node.isConnected) watcher.shown = true;
            else if (watcher.shown) watchers.delete(node);
        }
        return [...watchers.values()].map(watcher => watcher.draw);
    }

    function add(node, draw) {
        live();
        watchers.set(node, { draw, shown: false });
        setTimeout(live); // on the page by then, as a page is put there at once: known as shown when it leaves
    }

    return { add, live };
}
