/**
 * An opened card of the Characters page, everything about it in sight. On the left the picture and what is put together
 * (ui_cast_portrait.js); on the right the name, the base model it is for, who it is in the user's words, the core prompt
 * (ui_cast_traits.js), the models with the user's notes (ui_cast_models.js) and the stage with outfits, poses, styles and scenes
 * (ui_cast_stage.js). The other tab is the board of references and drawn pictures (ui_cast_board.js). A style and a scene open
 * the same way, asking whom to draw. Nothing is drawn here: what is put together goes on the canvas (placeCards) or to the
 * user's AI (AD-054). Every change saves itself; what is chosen lasts as long as the page (cast_choice.js).
 */

import { outputPicture, uniquePictures } from './ai_task_view.js';
import { BIO_CHARS, addTraits, bioOf, chooseFamily, chosenFamily, dropWords, familyOfRefs, isCast, itemsOf, newItem, setBio, setControl, traitsOf } from './cast_cards.js';
import { castBrief } from './cast_brief.js';
import { castChoice } from './cast_choice.js';
import { keepPicture } from './cast_from_picture.js';
import { MAIN_FOLDERS, modelRefs, partsOf, putTogether } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { getCombo, readCombos } from './image_keep.js';
import { translate as t } from './locales.js';
import { countBases, entryFamily } from './model_bases.js';
import { modelInFolder, nameForValue } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { castAnswer, castToAi } from './ui_cast_ai.js';
import { castBoard } from './ui_cast_board.js';
import { makeCard, makeItem } from './ui_cast_make.js';
import { castModels } from './ui_cast_models.js';
import { castPortrait } from './ui_cast_portrait.js';
import { castStage } from './ui_cast_stage.js';
import { castPart, castTabs, castTag, growing } from './ui_cast_tiles.js';
import { castCore } from './ui_cast_traits.js';
import { keptModel } from './ui_combo_card.js';
import { pickComboCover, pickedPicture, picturesWith } from './ui_combo_cover.js';
import { pickComboModel } from './ui_combo_dialog.js';
import { drawComboTitle } from './ui_combo_head.js';
import { pickCover } from './ui_cover_pick.js';
import { button, el } from './ui_dom.js';
import { scheduleComboSave } from './ui_notebooks.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const FAMILIES_SHOWN = 14; // base models in the menu, the ones the user has most of
const BEGIN_SHOWN = 5, BEGIN_REFS = 3; // pictures an empty row of the stage begins with, a line of them; references among them

/**
 * Puts `cards` ([{ about, name, data }]) with the words `extra` on the canvas as one wired group; a card alone goes down as it was
 * kept, whatever nodes it has. LoRAs need a main model to go behind: without one it is asked for, of base `family` first, for this
 * once. What stays out is said: the `control` a pose is bound to, the other nodes of a node group.
 */
export async function placeCards(owner, { cards, extra, control }, family) {
    const [{ data: only }] = cards;
    const alone = cards.length === 1 && !extra.length && !only.traits;
    let data = alone ? only : putTogether(cards, extra);
    if (data.kind !== STRUCTURED && !data.mainModel && (data.loras?.length || !data.promptEn)) {
        const main = await pickComboModel({ title: t('castPlaceMain'), folders: MAIN_FOLDERS.slice(0, 2), base: family });
        if (!main) return;
        data = { ...data, mainModel: keptModel(main) };
    }
    const without = [control && t('castPlaceNoControl', { kind: t(`castControl_${control.kind}`) }),
        ...(alone ? [] : cards.filter(card => partsOf(card.data).more).map(({ name }) => t('castPlaceNodes', { name })))].filter(Boolean);
    if (without.length) showWorkbenchToast(without.join(' '));
    placeCombo(owner, data);
}

/**
 * Draws card `note` in `host`. `index`: modelIndex's or null; `scope`: this view's. Returns { tabs: the
 * line of its two tabs, place(): puts what is chosen on the canvas, pickCover(), toAi() }.
 */
export function renderCastSheet(owner, host, note, { index, scope }) {
    const { data, filename } = note;
    const { about } = data;
    const choice = castChoice(note);
    const keep = () => void owner.saveCurrentNotebook(note);
    const typed = () => scheduleComboSave(owner, note);
    const entryAt = (folder, path) => modelInFolder(index, path, folder);
    const familyOf = refs => (index ? familyOfRefs(refs, (folder, path) => entryFamily(entryAt(folder, path))) : '');
    const family = () => chosenFamily(data) || familyOf(modelRefs(data));
    let found = []; // of the gallery, made with its words; a card of before may name some it made itself (`made`)
    const madeOf = () => uniquePictures([...(Array.isArray(data.made) ? data.made : []), ...found].map(outputPicture).filter(Boolean));
    /** Pictures of the card to make an outfit, a pose or a style of: references and drawn ones, else its cover. */
    function beginWith() {
        const made = madeOf().map(image => ({ image })), refs = (data.refs || []).map(pic => ({ pic }));
        const own = [...refs.slice(0, Math.max(BEGIN_REFS, BEGIN_SHOWN - made.length)), ...made].slice(0, BEGIN_SHOWN);
        return own.length || !data.cover_pic ? own : [{ pic: data.cover_pic, image: data.cover_image || null }];
    }

    // ---- the picture, and those to look at ----
    function pickAnother() {
        pickComboCover(note, Promise.resolve(madeOf()), (kept) => {
            Object.assign(data, kept);
            keep();
            left.picture();
        });
    }
    /** Keeps `picture` ({ image } of output or { pic } of the card's own) as its cover or with its references. */
    async function keepAs(kind, picture) {
        try {
            const name = picture.pic || await keepPicture(picture);
            if (kind === 'cover') Object.assign(data, { cover_pic: name, cover_image: picture.image ? outputPicture(picture.image) : null, cover_data: '' });
            else data.refs = [...new Set([...(data.refs || []), name])];
        } catch (error) {
            console.error('[AMB] The picture could not be kept:', error);
            return void showWorkbenchToast(t('castMakeFailed'));
        }
        keep();
        if (kind === 'cover') left.picture();
        paintPictures();
        showWorkbenchToast(t('castKept'));
    }
    const addRef = () => pickCover({
        title: t('castRefsPick'), lead: t('castRefsLead'), many: true,
        async take(picked) {
            const name = await keepPicture(await pickedPicture(picked));
            data.refs = [...new Set([...(data.refs || []), name])];
            keep();
            paintPictures();
        },
    });
    const left = castPortrait(owner, note, { choice, index, on: {
        addRef, cover: pickAnother, board: () => showTab('board'),
        let: (row) => { choice.choose(row, ''); chosen(); }, clear: () => { choice.clear(); chosen(); }, show(row) {
            stage.show(row);
            stage.element.scrollIntoView({ block: 'nearest' });
        },
        light(colour) {
            host.classList.toggle('has-light', Boolean(colour));
            host.style.setProperty('--amb-cast-light', colour);
        },
    } });
    const board = castBoard(owner, note, { on: {
        made: madeOf, addRef, cover: picture => void keepAs('cover', picture), ref: image => void keepAs('refs', { image }), item: (kind, image) => addItem(kind, { picture: { image } }),
        dropRef(name) {
            data.refs = data.refs.filter(other => other !== name);
            keep();
            paintPictures();
        },
    } });

    // ---- who it is ----
    const title = el('div', 'amb-cast-title');
    const called = el('div', 'amb-cast-name');
    drawComboTitle(owner, called, note);
    const base = button('amb-cast-base', '', () => openPopupMenu(base, baseMenu()), t('castEcoHint'));
    base.setAttribute('aria-haspopup', 'menu');
    const counts = el('span', 'amb-cast-counts');
    title.append(called, base, counts);

    /** The base models this computer has models of, to say which one the card is for; it marks and warns, it never changes a model. */
    function baseMenu() {
        const own = familyOf(modelRefs(data)), said = chosenFamily(data);
        const mains = index ? [...index.byPath.values()].filter(entry => MAIN_FOLDERS.includes(entry.type)).map(entry => ({ metadata: { baseModel: entry.base, base_guess: entry.base_guess } })) : [];
        const names = [...new Set([said, own, ...countBases(mains).map(([name]) => name)])].filter(Boolean).slice(0, FAMILIES_SHOWN);
        const say = (name) => {
            chooseFamily(data, name);
            keep();
            paintTitle();
            models.draw();
            stage.draw();
        };
        return [{ heading: t('castEcoWhich') }, { label: own ? t('castEcoAuto', { family: own }) : t('castEcoAutoNone'), checked: !said, run: () => say('') }, ...names.map(name => ({ label: name, checked: said === name, run: () => say(name) }))];
    }
    function paintTitle() {
        const name = family();
        base.textContent = `${name ? t('castEco', { family: name }) : t('castEcoNone')} ▾`;
        base.classList.toggle('is-open', !name);
        const kinds = about === 'character' ? [['outfits', itemsOf(data, 'outfits').length], ['poses', itemsOf(data, 'poses').length], ['styles', itemsOf(data, 'styles').length]] : [];
        counts.textContent = [...kinds, ['models', modelRefs(data).length]].filter(([, count]) => count).map(([kind, count]) => t(`castCount_${kind}`, { count })).join(' · ');
    }
    const bio = el('section', 'amb-cast-bio');
    function paintBio() {
        const head = el('div', 'amb-cast-bio-head');
        head.append(el('span', '', t(`castBio_${about}`)), castTag(t('castBioRead')));
        bio.replaceChildren(head, growing('amb-cast-bio-words', { value: bioOf(data), label: t(`castBio_${about}`), hint: t(`castBioHint_${about}`), most: BIO_CHARS, typed: (text) => {
            setBio(data, text);
            typed();
        } }));
    }
    const answer = castAnswer(note, { signal: scope.signal, filled() {
        keep();
        paintBio();
        core.draw();
        models.look();
        chosen();
    } });
    const core = castCore(data, { file: filename, signal: scope.signal, extract: answer.ask, changed(typing) {
        if (typing) typed();
        else keep();
        models.look();
    } });

    const models = castModels(data, { main: true, base: family, none: t(data.kind === STRUCTURED ? 'castModelsNoneNodes' : 'castModelsNone'), words: { text: () => traitsOf(data).join(', '), add(text) {
        addTraits(data, text);
        keep();
        core.draw();
    }, drop(gone) {
        dropWords(data, gone);
        keep();
        core.draw();
    } }, changed(typing) {
        if (typing) return typed();
        keep();
        paintTitle();
        stage.draw();
    } });
    const carried = castPart(t('castModels'), '', ...(models.add ? [models.add] : []));
    carried.append(models.element);

    // ---- what goes with them ----
    function addItem(kind, { picture = null, control = null } = {}) {
        const put = (item) => {
            data[kind] = [...itemsOf(data, kind), item];
            choice.choose(kind, item.id);
            keep();
            stage.show(kind);
            chosen();
        };
        if (!control) return makeItem({ kind, picture, base: family, made: put });
        const item = newItem({ name: control.name || t(`castControl_${control.kind}`), words: control.words, pic: '' });
        setControl(item, control);
        put(item);
    }
    const stage = castStage(owner, note, { choice, index, family: familyOf, mine: family, on: {
        chosen, typed, kept() { keep(); chosen(); }, add: addItem, pictures: beginWith, open: file => void owner.showCast({ file }),
        change(kind, item, row) {
            const put = (list) => {
                data[kind] = list;
                keep();
                chosen();
            };
            makeItem({ kind, item, base: family, made: changed => put(itemsOf(data, kind).map(other => (other.id === item.id ? changed : other))),
                removed: () => put(itemsOf(data, kind).filter(other => other.id !== item.id)) });
        },
        newCard: (part, picture) => makeCard({ about: part, picture, async made({ filename: file }) {
            await readCards();
            choice.choose(part, file);
            chosen();
        } }),
    } });

    /** Shows what is chosen now, wherever it shows; a card chosen for the first time is read whole. */
    function chosen() {
        paintTitle();
        stage.draw();
        left.chosen();
        void readChosen();
    }
    async function readChosen() {
        const wanted = choice.unread();
        await Promise.all(wanted.map(async (file) => {
            const read = await getCombo(file, scope.signal).catch(() => null);
            if (read) choice.whole.set(file, read);
        }));
        if (wanted.length && !scope.signal.aborted) stage.draw();
    }
    async function readCards() {
        const read = await readCombos(true).catch(() => ({ combos: [] }));
        if (scope.signal.aborted) return;
        choice.take(read.combos.filter(({ card }) => isCast(card)));
        chosen();
    }

    /** The card and what is chosen, on the canvas. */
    async function place() {
        await readChosen();
        if (!scope.signal.aborted) await placeCards(owner, choice.now(), family());
    }
    /** The card and what is chosen in words, for an AI. */
    async function toAi() {
        await readChosen();
        if (scope.signal.aborted) return;
        const entries = choice.rows.map(row => [row, choice.chosen(row)]).filter(([, entry]) => entry)
            .map(([row, entry]) => ({ label: t(row === 'character' ? 'castKind_character' : `castTab_${row}`), entry, data: choice.whole.get(entry.value)?.data }));
        castToAi(note, extra => castBrief(note, { entries, extra, family: family(),
            nameOf: (folder, path) => nameForValue(index, path) || String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, '') }));
    }

    // ---- the two tabs ----
    const right = el('div', 'amb-cast-right');
    right.append(title, bio, answer.element, core.element, carried, stage.element);
    const who = el('div', 'amb-cast-who');
    who.append(left.element, right);
    const sheet = el('div', 'amb-cast-sheet');
    sheet.append(who, board.element);
    for (const panel of [who, board.element]) panel.setAttribute('role', 'tabpanel');
    const pages = { who: t(about === 'character' ? 'castPage_who' : `castPage_who_${about}`), board: t('castPage_board') };
    who.setAttribute('aria-label', pages.who);
    board.element.setAttribute('aria-label', pages.board);
    const tabs = castTabs({ label: t('shellCast'), tabs: Object.entries(pages).map(([id, label]) => ({ id, label })), pick: showTab });
    function showTab(id) {
        sheet.dataset.tab = id;
        who.hidden = id !== 'who';
        board.element.hidden = id !== 'board';
        tabs.show(id);
        sheet.scrollTo({ top: 0 });
    }
    function paintPictures() {
        left.refs();
        board.draw();
        stage.pictures();
        tabs.count('board', (data.refs?.length || 0) + madeOf().length);
    }

    host.replaceChildren(sheet);
    showTab('who');
    paintBio();
    left.picture();
    paintPictures();
    chosen();
    void readCards();
    picturesWith(data, scope.signal).then((images) => {
        if (scope.signal.aborted) return;
        found = images;
        paintPictures();
    }, () => { /* the gallery could not be read: the card is the same without */ });
    return { tabs: tabs.element, place, pickCover: pickAnother, toAi };
}
