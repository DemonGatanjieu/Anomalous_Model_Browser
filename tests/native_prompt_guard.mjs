import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(path.join(tmpdir(), 'amb-dialog-guard-'));
try {
    const file = path.join(dir, 'fixture.js');
    writeFileSync(file, [
        'prompt("name");',
        'window.prompt();',
        'globalThis /* host */ . prompt("key");',
        'const result = `name: ${window.prompt?.()}`;',
        '// prompt("comment")',
        '/* globalThis.prompt() */',
        'const quoted = "window.prompt()";',
        "const single = 'prompt()';",
        'const template = `prompt("example")`;',
        'const pattern = /prompt()/u;',
        'const editor = { prompt() {} }; editor /* own */ . prompt();',
        'editor?.prompt(); editor.window.prompt();',
        'anomalousPrompt();',
        '// A comment ending with a dot.',
        'prompt /* reason */ ("next");',
    ].join('\n'));
    const checker = fileURLToPath(new URL('../tools/check_web_modules.mjs', import.meta.url));
    const out = execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', checker, file], { encoding: 'utf8' });
    assert.deepEqual(out.trim().split(/\r?\n/).map(line => line.split(': native prompt')[0]),
        [1, 2, 3, 4, 15].map(n => file + ':' + n));
} finally {
    rmSync(dir, { recursive: true, force: true });
}
