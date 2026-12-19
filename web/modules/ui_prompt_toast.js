/**
 * A short message at the bottom center (replacing any earlier toast so rapid actions never stack).
 * With `action` ({ label, run }, or a list of them) it carries a button each (an undo, say) and a
 * dismiss control, stays slightly longer, and pauses while hovered or focused.
 */
const PLAIN_MS = 1800;
const ACTION_MS = 3600;
const LEAVE_MS = 1200;
let activeClose = null;

export function showWorkbenchToast(message, action = null) {
    activeClose?.(true);
    const toast = document.createElement('div');
    toast.className = 'anomalous-mixer-toast';
    toast.setAttribute('role', 'status');
    toast.append(document.createTextNode(message));
    let timer = null;
    let removeTimer = null;
    let closed = false;
    const close = (immediate = false) => {
        if (closed && !immediate) return;
        closed = true;
        clearTimeout(timer);
        clearTimeout(removeTimer);
        if (activeClose === close) activeClose = null;
        toast.classList.remove('is-show');
        if (immediate) toast.remove();
        else removeTimer = setTimeout(() => toast.remove(), 300);
    };
    activeClose = close;
    const actions = (Array.isArray(action) ? action : [action]).filter(Boolean);
    const wait = (ms = actions.length ? ACTION_MS : PLAIN_MS) => {
        clearTimeout(timer);
        if (closed) return;
        timer = setTimeout(() => close(), ms);
    };
    const isHeld = () => Boolean(toast.matches?.(':hover') || toast.contains?.(document.activeElement));
    if (actions.length) {
        toast.classList.add('has-action');
        for (const item of actions) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'anomalous-mixer-toast-action';
            button.textContent = item.label;
            button.onclick = () => { close(); item.run(); };
            toast.append(button);
        }
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.className = 'anomalous-mixer-toast-close';
        dismiss.textContent = '×';
        dismiss.setAttribute('aria-label', globalThis.window?.anomalous_browser_lang === 'zh' ? '关闭提示' : 'Dismiss');
        dismiss.onclick = () => close();
        toast.append(dismiss);
        toast.onpointerenter = () => clearTimeout(timer);
        toast.onpointerleave = () => { if (!isHeld()) wait(LEAVE_MS); };
        toast.addEventListener?.('focusin', () => clearTimeout(timer));
        toast.addEventListener?.('focusout', () => setTimeout(() => { if (!isHeld()) wait(LEAVE_MS); }, 0));
    }
    document.body.appendChild(toast);
    setTimeout(() => { if (!closed) toast.classList.add('is-show'); }, 10);
    wait();
}
