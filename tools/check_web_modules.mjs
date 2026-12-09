// Called by check_structure with --experimental-vm-modules. Parse only, never evaluate the plugin.
import fs from 'node:fs';
import vm from 'node:vm';

const trivia = String.raw`(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n\r]*(?:[\n\r]|$))*`;
const directPrompt = new RegExp(String.raw`(?<![\w$])(?:(?:window|globalThis)${trivia}(?:\?\.|\.)${trivia})?prompt${trivia}(?:\?\.${trivia})?\(`, 'g');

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
    for (const match of source.matchAll(directPrompt)) {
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
        console.log(`${file}:${line}: native prompt() can be suppressed by the browser; use anomalousPrompt from ui_dialog.js`);
    }
}
