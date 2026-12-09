// Called by check_structure with --experimental-vm-modules. Parse only, never evaluate the plugin.
import fs from 'node:fs';
import vm from 'node:vm';

const trivia = String.raw`(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n\r]*(?:[\n\r]|$))*`;
// The browser's own boxes: a page can be told to block them, and then the button looks dead. AMB has its own.
const replacements = { alert: 'anomalousAlert', confirm: 'anomalousConfirm', prompt: 'anomalousPrompt' };
const directDialog = new RegExp(String.raw`(?<![\w$])(?:(?:window|globalThis)${trivia}(?:\?\.|\.)${trivia})?(alert|confirm|prompt)${trivia}(?:\?\.${trivia})?\(`, 'g');

function parses(source) {
    try { new vm.SourceTextModule(source); return true; }
    catch (error) { if (error instanceof SyntaxError) return false; throw error; }
}

for (const file of process.argv.slice(2)) {
    const source = fs.readFileSync(file, 'utf8');
    try { new vm.SourceTextModule(source); }
    catch (error) {
        console.log(`${file}: does not parse (${error.message})`);
        continue;
    }
    for (const match of source.matchAll(directDialog)) {
        const before = source.slice(0, match.index);
        // Insert an argument after the opening parenthesis. A spread is valid in calls but
        // invalid in parameter lists. @ is invalid code, yet harmless inside quoted text,
        // template text, comments and regexps. Let the same JS parser distinguish them.
        const at = match.index + match[0].length;
        const tail = source.slice(at);
        if (parses(source.slice(0, at) + '@' + tail)) continue;
        // A unary operator can precede a free call, but cannot sit after a member-access dot.
        const asCall = before + '!' + match[0] + '...[], ' + tail;
        if (!parses(asCall)) continue;
        const line = before.split('\n').length;
        console.log(`${file}:${line}: native ${match[1]}() can be suppressed by the browser; use ${replacements[match[1]]} from ui_dialog.js`);
    }
}
