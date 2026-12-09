// Where the ComfyUI that runs this plugin is, and its Python, for the tools: the plugin folder normally sits
// in ComfyUI/custom_nodes/, and the portable build keeps python_embeded beside ComfyUI. A linked git worktree
// lives elsewhere, so its main checkout (found through git) is tried next. AMB_COMFYUI and PYTHON still win.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const portablePython = comfy => path.join(comfy, '..', 'python_embeded', process.platform === 'win32' ? 'python.exe' : 'python');

/** The plugin folders to look from: `root`, then the main checkout when `root` is a linked worktree. */
function checkouts(root) {
    const found = [path.resolve(root)];
    try {
        const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        const main = path.dirname(path.resolve(root, common));
        if (path.basename(common) === '.git' && !found.includes(main)) found.push(main);
    } catch { /* not a git checkout: only `root` */ }
    return found;
}

/** The ComfyUI folder (the one holding main.py). */
export function comfyRoot(root) {
    if (process.env.AMB_COMFYUI) return path.resolve(process.env.AMB_COMFYUI);
    const candidates = checkouts(root).map(dir => path.resolve(dir, '..', '..'));
    return candidates.find(dir => fs.existsSync(path.join(dir, 'main.py'))) || candidates[0];
}

/** ComfyUI's Python: $PYTHON, the portable build's beside `comfy` or beside a checkout's ComfyUI, else null. */
export function comfyPython(root, comfy = comfyRoot(root)) {
    if (process.env.PYTHON) return process.env.PYTHON;
    const candidates = [comfy, ...checkouts(root).map(dir => path.resolve(dir, '..', '..'))].map(portablePython);
    return candidates.find(file => fs.existsSync(file)) || null;
}
