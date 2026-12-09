// The structure check (tools/check_web_modules.mjs) stops the browser's own alert(), confirm() and prompt() coming back:
// a free or window/globalThis call is caught, however it is spaced or commented; the same words in comments,
// strings, templates, regexps, an object's own method or a local value's property are let through.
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
        'if (!confirm("Delete?")) {}',
        'window.confirm("Sure?");',
        'const sure = globalThis?.confirm?.("Sure?");',
        'confirm // why',
        '  ("next");',
        '// confirm("comment")',
        "const text = 'window.confirm()';",
        'const dialog = { confirm() {} }; dialog.confirm();',
        'const confirm2 = { disabled: true }; confirm2.disabled = false;',
        'await anomalousConfirm("Sure?");',
        'const pick = (wf, confirm = false) => confirm;',
        'alert("Saved");',
        'window . alert(`done ${1}`);',
        'globalThis?.alert?.("x");',
        'if (bad) alert /* old */ ("no");',
        '// alert("comment")',
        "const note = 'window.alert(\"x\")';",
        'const tpl = `alert("x")`;',
        'const re = /alert\\(/;',
        'const toast = { alert(text) { return text; } }; toast.alert("ok");',
        'void anomalousAlert("Saved");',
        'const alerted = true;',
    ].join('\n'));
    const checker = fileURLToPath(new URL('../tools/check_web_modules.mjs', import.meta.url));
    const out = execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', checker, file], { encoding: 'utf8' });
    const found = out.trim().split(/\r?\n/).map(line => line.match(/^(.*): native (\w+)\(\) .* use (\w+) from/).slice(1));
    assert.deepEqual(found, [
        ...[1, 2, 3, 4, 15].map(n => [file + ':' + n, 'prompt', 'anomalousPrompt']),
        ...[16, 17, 18, 19].map(n => [file + ':' + n, 'confirm', 'anomalousConfirm']),
        ...[27, 28, 29, 30].map(n => [file + ':' + n, 'alert', 'anomalousAlert']),
    ]);
} finally {
    rmSync(dir, { recursive: true, force: true });
}
