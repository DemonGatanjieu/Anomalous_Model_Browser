// Structure check, run before every commit: node tools/check_structure.mjs
// Fails when a source file is missing from the architecture map, a web module is
// no longer imported from an entry, a new file starts over the size threshold, a
// file already over it grew since the last commit (AGENTS.md section 2), or a web file
// does not parse as the ES module the browser loads, a CSS :has() matches the style
// attribute, a scroll box does not clip clicks, the UI map's hand-written part (docs/architecture/ui-flows.md) names words,
// files or routes the code no longer has (tools/ui_map.mjs), an architecture doc cites a missing file, or
// two words on screen share a name.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const list = (dir, ext) => fs.readdirSync(path.join(ROOT, dir))
    .filter((f) => f.endsWith(ext))
    .map((f) => path.posix.join(dir, f));

const ENTRIES = ['web/main.js', 'web/hash_resolver.js'];
// Language catalogs and data tables are exempt from the size threshold (AGENTS.md section 2).
const SIZE_EXEMPT = new Set(['web/modules/locales.js']);
const SIZE_LIMIT = 600;

const pythonFiles = [...list('.', '.py'), ...list('api', '.py')].filter((f) => !f.endsWith('__init__.py'));
const webFiles = [...list('web', '.js'), ...list('web/modules', '.js')];
const cssFiles = [...list('web', '.css'), ...list('web/styles', '.css')];
const failures = [];

// 1. Every source file has a line in ARCHITECTURE.md or docs/architecture/.
const docFiles = ['ARCHITECTURE.md', ...list('docs/architecture', '.md')];
const docs = docFiles.map(read).join('\n');
for (const file of [...pythonFiles, ...webFiles]) {
    if (!docs.includes(path.posix.basename(file))) failures.push(`${file}: no line in the architecture map`);
}

// 2. Every web module is reachable by imports from an entry.
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+\.js)['"]/g;
const reached = new Set();
const walk = (file) => {
    if (reached.has(file) || !fs.existsSync(path.join(ROOT, file))) return;
    reached.add(file);
    for (const [, spec] of read(file).matchAll(IMPORT)) walk(path.posix.join(path.posix.dirname(file), spec));
};
ENTRIES.forEach(walk);
for (const file of webFiles) {
    if (!reached.has(file)) failures.push(`${file}: not imported from ${ENTRIES.join(' or ')}; remove it or wire it in`);
}

// 3. Size threshold: files over it are listed; a new file may not start over it, and a
// file already over it may only shrink or stay the same (compared with the last commit).
const lineCount = (text) => text.replace(/\r\n/g, '\n').split('\n').length;
const committedLines = (file) => {
    try {
        return lineCount(execFileSync('git', ['show', `HEAD:${file}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch (_) {
        return null; // not committed yet (a new file), or no git here
    }
};
const large = [...pythonFiles, ...webFiles, ...cssFiles]
    .filter((f) => !SIZE_EXEMPT.has(f))
    .map((f) => [f, lineCount(read(f))])
    .filter(([, lines]) => lines > SIZE_LIMIT)
    .sort((a, b) => b[1] - a[1]);

if (large.length) {
    console.log(`Over ${SIZE_LIMIT} lines (may only shrink, AGENTS.md section 2):`);
    for (const [file, lines] of large) {
        const before = committedLines(file);
        const note = before === null ? '  NEW' : lines > before ? `  grew from ${before}` : '';
        console.log(`  ${lines}\t${file}${note}`);
        if (before === null) failures.push(`${file}: new file over ${SIZE_LIMIT} lines; split it by responsibility`);
        else if (lines > before) failures.push(`${file}: over ${SIZE_LIMIT} lines and grew from ${before} to ${lines}; move a responsibility out first`);
    }
}
// 4. Syntax: every web file must parse as an ES module. `node --check` on a .js file can
// pass what the browser rejects (a raw line break inside a string did), so compile them
// the way the browser does, in one child process. Paths go relative to the plugin: absolute ones
// made the command line longer than Windows takes (32,767 characters) once the files grew past ~260.
const diagnostics = execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings',
    'tools/check_web_modules.mjs', ...webFiles], { encoding: 'utf8', cwd: ROOT });
failures.push(...diagnostics.split(/\r?\n/).filter(Boolean));

// 5. No `:has()` that matches the style attribute. Chrome then treats every inline-style
// write on the page as a possible change and recalculates styles for the whole page; with
// extensions that move overlays every frame, canvas dragging fell to a few fps (v1.57.2,
// issue #22). Mirror the state as a class on an ancestor instead.
for (const file of cssFiles) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
    for (let start = css.indexOf(':has('); start !== -1; start = css.indexOf(':has(', start + 1)) {
        let depth = 0;
        let end = start + 4;
        for (; end < css.length; end++) {
            if (css[end] === '(') depth++;
            else if (css[end] === ')' && --depth === 0) break;
        }
        if (/\[\s*style\b/i.test(css.slice(start, end))) {
            const line = css.slice(0, start).split('\n').length;
            failures.push(`${file}:${line}: :has() matches the style attribute, which makes every inline-style change restyle the whole page; toggle a class instead`);
        }
    }
}

// 6. Every scroll box clips clicks too. Chrome hit-tests what is scrolled out of a scroll box
// (behind content-visibility: auto or an overflow: hidden child) as if it were still there,
// so a card scrolled up under a header took the header buttons' clicks; it came back four
// times, each time in a box made after the last fix (lessons.md, 2026-10-12). `overflow` does
// not stop it; `clip-path: inset(0)` does, or `contain: paint` on a box that paints its own
// shadow or outline. A box with nothing inside to leak (a textarea) says `scroll-clip: none`.
const SCROLLS = /overflow(?:-[xy])?\s*:\s*[^;}]*\b(?:auto|scroll)\b/i;
const CLIPS = /clip-path\s*:\s*inset\(\s*0\s*\)|contain\s*:\s*[^;}]*\b(?:paint|strict|content)\b/i;
for (const file of cssFiles) {
    const raw = read(file);
    const css = raw.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!SCROLLS.test(rule[2]) || CLIPS.test(rule[2]) || raw.slice(rule.index, rule.index + rule[0].length).includes('scroll-clip: none')) continue;
        const line = css.slice(0, rule.index + rule[1].length).split('\n').length;
        failures.push(`${file}:${line}: ${rule[1].trim().replace(/\s+/g, ' ')} scrolls without clip-path: inset(0); cards scrolled out of it would take the clicks above it`);
    }
}
for (const file of webFiles) {
    const lines = read(file).split('\n');
    lines.forEach((text, at) => {
        if (!/overflow[XY]?\s*(?:=|:)\s*['"]?(?:auto|scroll)\b/.test(text)) return;
        if (!/clipPath|clip-path|contain/.test(lines.slice(at, at + 3).join('\n'))) failures.push(`${file}:${at + 1}: scrolls without clip-path: inset(0) on the same box (rule 6)`);
    });
}

// 7. The UI map's hand-written part says what the screen and the code have now.
const { check: uiFlowFailures } = await import('./ui_map.mjs');
failures.push(...await uiFlowFailures());

// 8. Architecture docs must not cite backtick-quoted repo paths that no longer exist.
const ARCH_DOC_PATH = /`((?:api|web)\/[A-Za-z0-9_./-]+\.(?:py|js|css))`/g;
for (const doc of docFiles) {
    read(doc).split(/\r?\n/).forEach((line, at) => {
        for (const [, target] of line.matchAll(ARCH_DOC_PATH)) {
            if (target.includes('*') || /<[^>]*>/.test(target)) continue;
            if (!fs.existsSync(path.join(ROOT, target))) {
                failures.push(`${doc}:${at + 1}: cites ${target}, which does not exist`);
            }
        }
    });
}

// 9. A word on screen has a name of its own: a second one with the same name in a language replaces the first without a sound.
let words = new Map();
read('web/modules/locales.js').split(/\r?\n/).forEach((text, at) => {
    if (/^ {4}(?:zh|en): \{/.test(text)) words = new Map();
    const key = /^ {8}(\w+):/.exec(text)?.[1];
    if (key && words.has(key)) failures.push(`web/modules/locales.js:${at + 1}: ${key} is there already, at line ${words.get(key)}; the later one replaces it`);
    if (key) words.set(key, at + 1);
});

if (failures.length) {
    console.error(`\nStructure check failed:\n  ${failures.join('\n  ')}`);
    process.exit(1);
}
console.log(`\nStructure check passed: ${pythonFiles.length + webFiles.length} source files mapped, ${reached.size} web modules reachable.`);
