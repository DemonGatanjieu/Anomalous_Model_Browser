import { icon } from './ui_ai_icons.js';
import { translate as t } from './locales.js';

/** Model thumbnails use the server's card/poster variants. Only a visible video with
 * no usable poster, or one the user plays, needs the original file. */
export const isVideoCover = url => /\.(mp4|webm|mov|avi|mkv)(?:[?&#]|$)/i.test(url);

export function coverVariant(url, variant) {
    const [path, fragment] = url.split(/#(.*)/s);
    const query = path.indexOf('?');
    const params = new URLSearchParams(query < 0 ? '' : path.slice(query + 1));
    params.set('variant', variant);
    return (query < 0 ? path : path.slice(0, query)) + '?' + params + (fragment === undefined ? '' : '#' + fragment);
}

/** ui_visibility.js starts such a video once its rating lets it show. */
function playsByItself(video, on) {
    if (on) video.dataset.anomalousAutoplay = 'true';
    else delete video.dataset.anomalousAutoplay;
}

const tag = 'anomalous-cover-video';
let observer;

function videoCover(url, hoverTarget, onError, posterUrl, plays) {
    if (!customElements.get(tag)) customElements.define(tag, class extends HTMLElement {
        connectedCallback() {
            const { video, raw, target } = this;
            const attach = () => {
                if (!video.hasAttribute('src')) video.src = raw;
            };
            const release = () => {
                video.pause();
                if (!video.hasAttribute('src')) return;
                video.removeAttribute('src');
                video.load();
            };
            const play = () => {
                if (video.dataset?.ambMask && video.dataset.ambMask !== 'show') return;
                attach();
                video.play().catch(() => {}); // A quick exit can interrupt the play promise.
            };
            const hoverPlay = () => { if (this.plays === 'hover') play(); };
            const rest = () => {
                if (this.plays !== 'hover') return;
                if (this.noPoster) {
                    video.pause();
                    video.currentTime = 0;
                } else release(); // restores the poster and stops buffering
            };
            this.toggle = () => {
                this.plays = video.paused ? 'on' : 'off'; // by hand, so the pointer changes nothing any more
                playsByItself(video, this.plays === 'on');
                if (this.plays === 'on') play();
                else video.pause();
            };
            let probe;
            this.visible = visible => {
                if (!visible) {
                    release();
                    return;
                }
                if (this.noPoster) attach();
                else if (!video.poster && !probe) {
                    // Video has no poster-error event. Check the still before assigning it.
                    probe = new Image();
                    probe.onload = () => { video.poster = probe.src; probe = null; };
                    probe.onerror = () => {
                        probe = null;
                        this.noPoster = true;
                        video.preload = 'metadata';
                        if (this.inView) attach();
                    };
                    probe.src = this.still;
                }
                if (this.plays === 'on') play();
            };
            target?.addEventListener('mouseenter', hoverPlay);
            target?.addEventListener('mouseleave', rest);
            observer ??= new IntersectionObserver(entries => {
                for (const entry of entries) {
                    entry.target.inView = entry.isIntersecting;
                    entry.target.visible?.(entry.isIntersecting);
                }
            });
            observer.observe(this);
            this.dispose = () => {
                observer.unobserve(this);
                target?.removeEventListener('mouseenter', hoverPlay);
                target?.removeEventListener('mouseleave', rest);
                if (probe) probe.onload = probe.onerror = null;
                this.visible = this.toggle = null;
                this.inView = false;
                release();
            };
        }
        disconnectedCallback() { this.dispose(); }
    });
    const clip = document.createElement(tag);
    const video = document.createElement('video');
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'none' });
    video.onerror = () => { if (video.error && clip.isConnected) onError(); };
    video.onloadedmetadata = () => {
        if (clip.noPoster && video.paused) video.currentTime = 0.001; // request a displayable first frame
    };
    if (!posterUrl) video.preload = 'metadata';
    Object.assign(clip, { className: 'anomalous-cover-clip', video, raw: url, target: hoverTarget, still: posterUrl, noPoster: !posterUrl, plays });
    clip.append(video);
    return clip;
}

/** The play / pause button in a cover's corner, always shown: a touch screen has no pointer to play it with. */
function playButton(clip) {
    const { video } = clip;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'anomalous-cover-play';
    const show = () => {
        const label = t(video.paused ? 'coverPlay' : 'coverPause');
        button.title = label;
        button.setAttribute('aria-label', label);
        button.replaceChildren(icon(video.paused ? 'play' : 'pause', 16));
    };
    video.addEventListener('play', show);
    video.addEventListener('pause', show);
    video.addEventListener('emptied', show); // let go of while playing, it says no 'pause'
    button.onclick = (event) => {
        event.stopPropagation();
        clip.toggle?.();
    };
    show();
    return button;
}

/**
 * Pass an existing thumbnail as imageUrl for stored outputs/assets. Tiny icons use hoverTarget: null.
 * `player`: a video plays while the pointer is on it ('hover') or by itself ('on'), and has a play / pause button.
 * `video`: says what an address without a file name (a blob) holds.
 */
export function mountCover(box, url, { fallback, imageUrl, hoverTarget = box, player, video = isVideoCover(url) }) {
    if (!url) return fallback();
    if (video) {
        // An asset route can supply a separate still, or just the raw file.
        const poster = imageUrl === url ? '' : imageUrl || coverVariant(url, 'poster');
        const clip = videoCover(url, hoverTarget, fallback, poster, player || 'hover');
        if (player === 'on') playsByItself(clip.video, true);
        box.append(clip);
        if (player) box.append(playButton(clip));
        return;
    }
    const img = document.createElement('img');
    Object.assign(img, { alt: '', loading: 'lazy', decoding: 'async', onerror: fallback });
    img.src = imageUrl || coverVariant(url, 'card');
    box.append(img);
}

// Reflow briefly moves covers across the observer margin. Suspend playback immediately,
// but release the decoder only when a video stays away from the viewport.
const pendingRelease = new WeakMap();

export function cancelCoverRelease(media) {
    clearTimeout(pendingRelease.get(media));
    pendingRelease.delete(media);
}

export function updateCardVisibility(entries) {
    for (const { target: media, isIntersecting } of entries) {
        if (media.classList.contains('anomalous-card')) {
            media.classList.toggle('is-distant', !isIntersecting);
            continue;
        }
        cancelCoverRelease(media);
        if (!isIntersecting) {
            media.pause();
            if (media.getAttribute('src')) {
                pendingRelease.set(media, setTimeout(() => {
                    pendingRelease.delete(media);
                    media.removeAttribute('src');
                    media.load();
                }, 600));
            }
        } else if (media.dataset.anomalousAutoplay === 'true') {
            if (media.dataset.ambMask && media.dataset.ambMask !== 'show') continue;
            if (!media.getAttribute('src')) media.src = media.dataset.anomalousSrc;
            media.play().catch(() => {});
        }
    }
}
