/**
 * Files into the control library: picked, dropped or pasted. A pose file (JSON) or a picture that already is a skeleton or
 * a depth map is previewed here and saved only when the user says so; an ordinary picture goes to be read for its pose or
 * depth (ui_control_extract.js). On the drafts tab any picture or SVG is taken as it is. A PNG is told apart by its pixels; the preview offers the other way when that is wrong.
 */
import { resolveLocale } from './locales.js';
import { controlLook, isPicture } from './control_outputs.js';
import { draftCanvas, isDraftFile } from './draft_svg.js';
import { parsePose } from './pose_exchange.js';
import { poseStage } from './ui_pose_stage.js';
import { sizeForAspect, uploadPosePicture } from './pose_library.js';
import { poseSaveForm } from './ui_pose_save.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { aiWindow } from './ui_ai_connect.js';

function fail(reason) { throw new Error(reason); }

async function lookOf(file) {
    const bitmap = await createImageBitmap(file, { resizeWidth: 96, resizeHeight: 96, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const paint = canvas.getContext('2d', { willReadFrequently: true });
    paint.drawImage(bitmap, 0, 0);
    bitmap.close();
    return controlLook(paint.getImageData(0, 0, 96, 96).data);
}

async function pngPreview(file, kind, t) {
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
    return {...pixelsOf(preview, kind), note:t('poseRaster')};
}

/** Any picture, or an SVG drawing, as a draft: on white, brought to a size a draft may have. */
async function draftPreview(file, t) {
    const preview = await draftCanvas(file);
    preview.className = 'anomalous-pose-confirm';
    return {...pixelsOf(preview, 'draft'), note:t('draftImportNote', {width:preview.width, height:preview.height})};
}

/** What is saved of a previewed picture: only the pixels, never workflow metadata, user paths or unrelated PNG chunks. */
function pixelsOf(preview, kind) {
    const source = async () => {
        const blob = await new Promise(resolve => preview.toBlob(resolve,'image/png'));
        if (!blob || blob.size > 32 * 1024 * 1024) fail('poseSaveBadPicture');
        const png = new File([blob], 'pose-' + Date.now().toString(36) + '.png', {type:'image/png'});
        return {type:'temp', image:await uploadPosePicture(png), kind};
    };
    return {preview, source};
}

async function jsonPreview(file, t) {
    if (file.size > 1024*1024) fail('poseJsonLarge');
    const {draft, title, fitted, dropped} = parsePose(await file.text());
    const [width,height] = sizeForAspect(draft.aspect);
    const preview = document.createElement('div');
    preview.className = 'anomalous-pose-stage';
    const figure = poseStage(preview, () => {}, {readOnly:true});
    figure.draw({...draft, view:{width,height,scale:1,flip:false,offset_x:0,offset_y:0,...draft.view}});
    preview.inert = true;
    const name = title?.[resolveLocale()] || title?.en || title?.zh;
    const note = t('poseImportedJoints',{n:draft.people.length}) + (fitted ? ' · ' + t('poseAutoFrame') : '')
        + (dropped ? ' · ' + t('extractDropped') : '');
    return {preview, title:typeof name === 'string' && name.trim(), source:() => draft, note};
}

/**
 * `kind()`: the tab on show, "pose" or "depth"; `t`: its words. `saved(asset)` after an import; `extract(file)` for an
 * ordinary picture. Gives {open, pick}: choose a ready-made file, or a picture to read.
 */
export function poseImport(body, scope, { kind, t, saved, extract }) {
    const picker = (className, accept, onFiles) => {
        const input = document.createElement('input');
        Object.assign(input, {type:'file', className, accept, hidden:true});
        input.onchange = () => {
            const files = [...input.files];
            input.value = '';
            void onFiles(files);
        };
        body.append(input);
        return input;
    };
    const ready = picker('anomalous-pose-file', '', files => receive(files, true));
    const photo = picker('anomalous-control-photo', '.png,.jpg,.jpeg,.webp,.bmp,image/*', files => { if (files[0]) extract(files[0]); });
    const hint = document.createElement('div');
    hint.className = 'anomalous-pose-drop-zone';
    hint.hidden = true;
    body.append(hint);

    let open = false, closeDialog;
    scope.onDispose(() => closeDialog?.());
    /** `asIs`: chosen as a ready-made file, so a PNG is taken for one whatever it looks like. */
    async function receive(files, asIs = false) {
        if (open || scope.signal.aborted || !files.length) return;
        if (files.length !== 1) return showWorkbenchToast(t('extractOneFile'));
        const [file] = files, now = kind();
        const pose = /\.json$/i.test(file.name), draft = now === 'draft';
        open = true;
        try {
            if (draft ? !isDraftFile(file.name) : pose ? now !== 'pose' : !isPicture(file.name)) fail(draft ? 'draftBadFile' : now === 'pose' ? 'poseFileType' : 'extractBadFile');
            if (!draft && !pose && !(asIs && /\.png$/i.test(file.name)) && await lookOf(file).catch(() => null) !== now) {
                open = false;
                return extract(file);
            }
            const data = draft ? await draftPreview(file, t) : pose ? await jsonPreview(file, t) : /\.png$/i.test(file.name) ? await pngPreview(file, now, t) : fail('poseFileType');
            if (scope.signal.aborted) return;
            const content = document.createElement('div');
            content.className = 'anomalous-pose-import-preview';
            const note = document.createElement('p');
            note.className = 'anomalous-pose-side-desc';
            note.textContent = data.note;
            const form = poseSaveForm({
                title:(data.title || file.name.replace(/\.\w{2,5}$/,'')).slice(0,60),
                source:data.source,
                onSaved:pose => {
                    closeDialog?.();
                    if (!scope.signal.aborted) saved(pose);
                },
                onCancel:() => closeDialog?.(),
            });
            content.append(data.preview,note,form);
            if (!pose && !draft) {
                const other = document.createElement('button');
                other.type = 'button';
                other.className = 'anomalous-pose-import-other';
                other.textContent = t('extractInstead_' + now);
                other.onclick = () => { closeDialog?.(); extract(file); };
                content.append(other);
            }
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
            const keys = ['poseInvalidJson','poseSingleFrame','poseJsonLarge','poseFileType','poseSaveBadPicture','poseNobody','extractBadFile','draftBadFile','draftBadSvg','draftTooLarge'];
            if (!scope.signal.aborted) showWorkbenchToast(t(keys.includes(error.message) ? error.message : 'poseFileType'));
        }
    }
    // Handle only an explicit paste inside this view. Never read the system clipboard on our own.
    scope.listen(window, 'paste', event => {
        const data = event.clipboardData;
        if (!data || open || event.defaultPrevented || !body.contains(event.target) ||
            event.target.closest('textarea, [contenteditable], .anomalous-pose-save')) return;
        const files = [...data.files];
        if (files.length) {
            if (!files.some(f => /\.json$/i.test(f.name) || isDraftFile(f.name))) return;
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
            hint.textContent = t('extractDropHint_' + kind());
            hint.hidden = false;
        }
    };
    for (const type of ['dragenter','dragover','drop']) scope.listen(window,type,drag,true);
    scope.listen(body,'dragleave',event => { if (!body.contains(event.relatedTarget)) end(); });
    scope.listen(window,'dragend',end,true);
    scope.listen(window,'blur',end);
    return {
        open() {
            ready.accept = { pose:'.png,.json,image/png,application/json', depth:'.png,image/png', draft:'.svg,.png,.jpg,.jpeg,.webp,.bmp,image/*' }[kind()];
            ready.click();
        },
        pick: () => photo.click(),
    };
}
