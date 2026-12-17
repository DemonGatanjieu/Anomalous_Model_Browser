// A web module that calls another module's exported helper must import it. A missing import parses
// fine and only fails when that line runs (the Models page once lost its cards to one), so this reads
// every module: a call to a name some module exports, which this one neither imports nor declares
// (a function, a variable, a parameter, a destructured name, a method), is reported.
// Usage: node tests/web_module_imports.mjs [modules folder]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'modules');

// Comments and the inside of strings go: words there are not code.
const strip = source => source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""');

const escape = name => name.replace(/\$/g, '\\$');

export function missingImports(dir) {
    const files = fs.readdirSync(dir).filter(file => file.endsWith('.js'));
    const code = Object.fromEntries(files.map(file => [file, strip(fs.readFileSync(path.join(dir, file), 'utf8'))]));
    const exported = new Map();
    for (const file of files) {
        for (const match of code[file].matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)) {
            if (!exported.has(match[1])) exported.set(match[1], file);
        }
    }
    const found = [];
    for (const file of files) {
        const source = code[file];
        const known = new Set();
        for (const match of source.matchAll(/import\s*\{([^}]*)\}/g)) {
            for (const part of match[1].split(',')) known.add(part.trim().split(/\s+as\s+/).pop());
        }
        for (const match of source.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,|from)/g)) known.add(match[1]);
        for (const match of source.matchAll(/import\s*\*\s*as\s+([\w$]+)/g)) known.add(match[1]);
        for (const match of source.matchAll(/(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) known.add(match[1]);
        for (const [name, from] of exported) {
            if (known.has(name) || from === file) continue;
            const id = escape(name);
            if (!new RegExp(`(?<![\\w$.])${id}\\s*\\(`).test(source)) continue;
            // A parameter or destructured name, a method, an arrow's parameter: declared here after all.
            if (new RegExp(`[({,]\\s*(?:\\.\\.\\.)?${id}\\s*[,)}=:]`).test(source)) continue;
            if (new RegExp(`^\\s*(?:async\\s+)?${id}\\s*\\([^)]*\\)\\s*\\{`, 'm').test(source)) continue;
            if (new RegExp(`(?<![\\w$.])${id}\\s*=>`).test(source)) continue;
            found.push(`${file}: calls ${name}() (exported by ${from}) without importing it`);
        }
    }
    return found;
}

const found = missingImports(DIR);
assert.deepEqual(found, [], found.join('\n'));
console.log('Web module imports: every helper called from another module is imported.');
