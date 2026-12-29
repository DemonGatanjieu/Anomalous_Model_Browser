/**
 * A node that is not on the canvas yet, drawn as ComfyUI draws its own: title, sockets, boxes and their values,
 * in the theme of the canvas (tab_ghost.js shows it half clear). ComfyUI's own drawing does it, on a sheet of
 * AMB's; the text boxes, which ComfyUI lays over its canvas as page elements, are filled in here. With ComfyUI's
 * "Nodes 2.0", whose nodes are page elements altogether, the classic look stands in.
 */

/**
 * The box of a text field, which ComfyUI's canvas leaves empty: its words, or what it asks for. They are read from the field itself:
 * a widget's `value` goes by its node's number, and the nodes off the canvas, all having the same one, would show each other's words.
 */
function paintText(ctx, node, widget, colour) {
    const { value, placeholder } = widget.element;
    const { NODE_WIDGET_HEIGHT: row = 20 } = LiteGraph;
    const margin = widget.margin ?? 10;
    const [left, top, width, height] = [margin, (widget.y ?? 0) + margin, node.size[0] - 2 * margin, (widget.computedHeight ?? 3 * row) - 2 * margin];
    if (!(width > 0 && height > 0)) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.fillStyle = colour('--comfy-input-bg', '#222');
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = value ? colour('--input-text', '#ddd') : colour('--descrip-text', '#999');
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    (value || placeholder || widget.name).split('\n').forEach((line, at) => ctx.fillText(line, left + 4, top + 13 + at * 13));
    ctx.restore();
}

/** Draws `node` on `ctx` (whose units are the graph's) at its place; false when an extension's node cannot be drawn off the canvas. */
export function paintNode(view, ctx, node) {
    const { vueNodesMode } = LiteGraph;
    const current = view.current_node;
    // ComfyUI puts pictures into a node here, by its number, and nodes off the canvas all have the same one: each would keep the picture of the one that loads it.
    const pictures = Object.getOwnPropertyDescriptor(node, 'onDrawBackground');
    const style = getComputedStyle(document.body);
    ctx.save();
    try {
        ctx.translate(node.pos[0], node.pos[1]);
        LiteGraph.vueNodesMode = false;
        node.onDrawBackground = null;
        view.drawNode(node, ctx);
        for (const widget of node.widgets || []) {
            if (widget.element?.tagName === 'TEXTAREA' && !widget.hidden) paintText(ctx, node, widget, (name, other) => style.getPropertyValue(name).trim() || other);
        }
        return true;
    } catch (error) {
        console.warn(`[AMB] Tab: ${node.type} cannot be drawn before it is on the canvas:`, error);
        return false;
    } finally {
        LiteGraph.vueNodesMode = vueNodesMode;
        delete node.onDrawBackground;
        if (pictures) Object.defineProperty(node, 'onDrawBackground', pictures);
        view.current_node = current;
        ctx.restore();
    }
}
