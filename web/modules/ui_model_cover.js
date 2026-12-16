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

const tag = 'anomalous-cover-video';
let observer;

function videoCover(url, hoverTarget, onError, posterUrl) {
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
            const rest = () => {
                if (this.noPoster) {
                    video.pause();
                    video.currentTime = 0;
                } else release(); // restores the poster and stops buffering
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
            };
            target?.addEventListener('mouseenter', play);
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
                target?.removeEventListener('mouseenter', play);
                target?.removeEventListener('mouseleave', rest);
                if (probe) probe.onload = probe.onerror = null;
                this.visible = null;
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
    Object.assign(clip, { className: 'anomalous-cover-clip', video, raw: url, target: hoverTarget, still: posterUrl, noPoster: !posterUrl });
    clip.append(video);
    return clip;
}

/** Pass an existing thumbnail as imageUrl for stored outputs/assets. Tiny icons use hoverTarget: null. */
export function mountCover(box, url, { fallback, imageUrl, hoverTarget = box }) {
    if (!url) return fallback();
    if (isVideoCover(url)) {
        // An asset route can supply a separate still, or just the raw file.
        const poster = imageUrl === url ? '' : imageUrl || coverVariant(url, 'poster');
        box.append(videoCover(url, hoverTarget, fallback, poster));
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
