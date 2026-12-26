/**
 * A video on AMB's pages plays only while it can be seen. A window that fills the screen over the pages says so with
 * coverPages() and takes it back with uncoverPages(): the videos under it rest meanwhile. playWhileSeen() does the same
 * for one video when its page is hidden or left. What was rested here goes on where it stopped; what the user paused
 * stays paused.
 */

const PAGES = '#anomalous-container';
const covers = []; // the windows over the pages, the top one last
const resting = new Set();
let sight = null;
let listening = false;

function isUnder(video) {
    const top = covers.at(-1);
    return Boolean(top && video.closest?.(PAGES) && !top.contains(video));
}

function rest(video) {
    if (video.paused) return;
    video.pause();
    resting.add(video);
}

function goOn() {
    for (const video of resting) {
        if (!video.isConnected) resting.delete(video);
        else if (!isUnder(video) && video.getClientRects().length) {
            resting.delete(video);
            if (video.hasAttribute('src')) video.play().catch(() => {}); // left again at once: the next pause breaks it off
        }
    }
}

export function coverPages(over) {
    if (covers.includes(over)) return;
    covers.push(over);
    if (!listening) {
        listening = true;
        // Drawn again or unveiled meanwhile (a saved cover, a rating that came late): it waits too.
        document.addEventListener('play', (event) => { if (isUnder(event.target)) rest(event.target); }, true);
    }
    for (const video of document.querySelectorAll(`${PAGES} video`)) if (isUnder(video)) rest(video);
}

export function uncoverPages(over) {
    const at = covers.indexOf(over);
    if (at < 0) return;
    covers.splice(at, 1);
    requestAnimationFrame(goOn); // the same press may go to another page, where it would sound for a moment
}

/** For a video on a page: it rests while its page is hidden. */
export function playWhileSeen(video) {
    sight ??= new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            if (isIntersecting) continue;
            rest(target);
            if (target.isConnected) continue;
            sight.unobserve(target);
            resting.delete(target);
        }
        if (entries.some(entry => entry.isIntersecting)) goOn();
    });
    sight.observe(video);
}
