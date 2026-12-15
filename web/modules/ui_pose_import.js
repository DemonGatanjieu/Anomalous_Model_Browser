/** File picker and external drops share a local preview. Save is always an explicit, create-only action. */
import { resolveLocale, translate as t } from './locales.js';
import { parsePose } from './pose_exchange.js';
import { poseStage } from './ui_pose_stage.js';
import { sizeForAspect, uploadPosePng } from './pose_library.js';
import { poseSaveForm } from './ui_pose_save.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { aiWindow } from './ui_ai_connect.js';

function fail(reason) { throw new Error(reason); }

async function pngPreview(file) {
    if (file.size > 32 * 1024 * 1024 || file.size < 24) fail('poseSaveBadPicture');
    const head = new DataView(await file.slice(0,24).arrayBuffer());
    const width = head.getUint32(16), height = head.getUint32(20);
    if (head.getUint32(0) !== 0x89504e47 || head.getUint32(4) !== 0x0d0a1a0a ||
        head.getUint32(12) !== 0x49484452 || !width || !height || width*height > 4096**2 ||
        Math.max(width,height) > 16384) fail('poseSaveBadPicture');
    const bitmap = await createImageBitmap(file).catch(() => fail('poseSaveBadPicture'));
    const preview = document.createElement('canvas');
    preview.className = 'anomalous-pose-confirm';
    preview.width = bitmap.width;
    preview.height = bitmap.height;
    const paint = preview.getContext('2d', {alpha:false});
    paint.drawImage(bitmap,0,0);
    bitmap.close();
    // Send only the pixels, never workflow metadata, user paths or unrelated PNG chunks.
    const source = async () => {
        const blob = await new Promise(resolve => preview.toBlob(resolve,'image/png'));
        if (!blob || blob.size > 32 * 1024 * 1024) fail('poseSaveBadPicture');
        const png = new File([blob], 'pose-' + Date.now().toString(36) + '.png', {type:'image/png'});
        return {type:'temp', image:await uploadPosePng(png)};
    };
    return {preview, source, note:t('poseRaster')};
}

async function jsonPreview(file) {
    if (file.size > 1024*1024) fail('poseJsonLarge');
    const {draft, title, fitted} = parsePose(await file.text());
    const [width,height] = sizeForAspect(draft.aspect);
    const preview = document.createElement('div');
    preview.className = 'anomalous-pose-stage';
    const figure = poseStage(preview, () => {}, {readOnly:true});
    figure.draw({...draft, view:{width,height,scale:1,flip:false,offset_x:0,offset_y:0,...draft.view}});
    preview.inert = true;
    const name = title?.[resolveLocale()] || title?.en || title?.zh;
    const note = t('poseImportedJoints',{n:draft.people.length}) + (fitted ? ' · ' + t('poseAutoFrame') : '');
    return {preview, title:typeof name === 'string' && name.trim(), source:() => draft, note};
}

export function poseImport(body, scope, saved) {
    const input = document.createElement('input');
    Object.assign(input,{type:'file',accept:'.png,.json,image/png,application/json',hidden:true});
    const hint = document.createElement('div');
    hint.className = 'anomalous-pose-drop-zone';
    hint.textContent = t('poseDropFile');
    hint.hidden = true;
    body.append(input, hint);

    let open = false, closeDialog;
    scope.onDispose(() => closeDialog?.());
    async function receive(files) {
        if (open || scope.signal.aborted || !files.length) return;
        if (files.length !== 1) return showWorkbenchToast(t('poseSingleFile'));
        const [file] = files;
        open = true;
        try {
            const data = /\.json$/i.test(file.name) ? await jsonPreview(file)
                : /\.png$/i.test(file.name) ? await pngPreview(file) : fail('poseFileType');
            if (scope.signal.aborted) return;
            const content = document.createElement('div');
            content.className = 'anomalous-pose-import-preview';
            const note = document.createElement('p');
            note.className = 'anomalous-pose-side-desc';
            note.textContent = data.note;
            const form = poseSaveForm({
                title:(data.title || file.name.replace(/\.(png|json)$/i,'')).slice(0,60),
                source:data.source,
                onSaved:pose => {
                    closeDialog?.();
                    if (!scope.signal.aborted) saved(pose);
                },
                onCancel:() => closeDialog?.(),
            });
            content.append(data.preview,note,form);
            closeDialog = aiWindow(t('poseImportHead'),content,() => {
                open = false;
                closeDialog = null;
                if (!scope.signal.aborted) body.focus({preventScroll:true});
            });
            content.closest('.anomalous-ai-connect-dialog').classList.add('is-pose-import');
            const name = form.querySelector('input');
            name.focus();
            name.select();
        } catch (error) {
            open = false;
            const keys = ['poseInvalidJson','poseSingleFrame','poseJsonLarge','poseFileType','poseSaveBadPicture'];
            if (!scope.signal.aborted) showWorkbenchToast(t(keys.includes(error.message) ? error.message : 'poseFileType'));
        }
    }
    input.onchange = () => {
        const files = [...input.files];
        input.value = '';
        void receive(files);
    };
    // Handle only an explicit paste inside this view. Never read the system clipboard on our own.
    scope.listen(window, 'paste', event => {
        const data = event.clipboardData;
        if (!data || open || event.defaultPrevented || !body.contains(event.target) ||
            event.target.closest('textarea, [contenteditable], .anomalous-pose-save')) return;
        const files = [...data.files];
        if (files.length) {
            if (!files.some(f => /\.(png|json)$/i.test(f.name))) return;
        } else {
            const text = data.getData('text/plain');
            if (text.length > 1024*1024 || !/^\s*[[{]/.test(text) || !/"people"\s*:\s*\[/.test(text)) return;
            files.push(new File([text], 'pose.json', {type:'application/json'}));
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        void receive(files);
    }, true);
    const end = () => { hint.hidden = true; };
    const drag = event => {
        if (!event.dataTransfer?.types.includes('Files') || !body.contains(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === 'drop') {
            end();
            void receive(event.dataTransfer.files);
        } else {
            event.dataTransfer.dropEffect = 'copy';
            hint.hidden = false;
        }
    };
    for (const type of ['dragenter','dragover','drop']) scope.listen(window,type,drag,true);
    scope.listen(body,'dragleave',event => { if (!body.contains(event.relatedTarget)) end(); });
    scope.listen(window,'dragend',end,true);
    scope.listen(window,'blur',end);
    return () => input.click();
}
