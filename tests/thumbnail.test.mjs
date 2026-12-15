import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './helpers/load-script.mjs';

function createVideoInfoEnv({
    videoId = 'sm12345',
    watchData = {},
    thumbnail = {},
    jsonLdScripts = [],
    videoPoster = '',
    ogImage = '',
    title = 'テスト動画',
    uploader = 'テスト投稿者',
} = {}) {
    class MockNicovideoClass {
        async SetAllFromVideoSm() {}
        JsonToId() { return videoId; }
        GetWatchData() { return watchData; }
        GetVideo() { return { thumbnail }; }
        JsonToTitle() { return title; }
        JsonToUser() { return uploader; }
        JsonToTags() { return []; }
        JsonToGenre() { return ''; }
        JsonToSeries() { return ''; }
        JsonToRegisteredAt() { return ''; }
    }

    const document = {
        querySelector(selector) {
            if (selector === 'video[poster]' || selector === 'video') {
                return videoPoster
                    ? { poster: videoPoster, getAttribute: (name) => (name === 'poster' ? videoPoster : null) }
                    : null;
            }
            if (selector === 'meta[property="og:image"]') {
                return ogImage ? { content: ogImage } : null;
            }
            if (selector === 'h1') return { textContent: title };
            if (selector === 'meta[property="og:title"]') return { content: title };
            return null;
        },
        querySelectorAll(selector) {
            if (selector === 'script[type="application/ld+json"]') {
                return jsonLdScripts.map((textContent) => ({ textContent }));
            }
            return [];
        },
    };

    const { exported } = loadScripts(
        [
            'nico_downloader/pocket/policy.js',
            'nico_downloader/pocket/title.js',
            'nico_downloader/pocket/metadata.js',
            'nico_downloader/pocket/video-info.js',
        ],
        {
            globals: {
                location: {
                    origin: 'https://www.nicovideo.jp',
                    pathname: `/watch/${videoId}`,
                },
                document,
                NicovideoClass: MockNicovideoClass,
            },
            exportNames: ['NicoPocketVideo'],
        }
    );
    return exported.NicoPocketVideo;
}

function createElement(id = '') {
    const listeners = new Map();
    const attrs = new Map();
    const el = {
        id,
        hidden: false,
        disabled: false,
        open: false,
        inert: false,
        src: '',
        alt: '',
        textContent: '',
        value: '1',
        min: '1',
        max: '4',
        width: 0,
        height: 0,
        clientWidth: 400,
        clientHeight: 400,
        dataset: {},
        style: {},
        isConnected: true,
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        dispatchEvent(event) {
            for (const fn of listeners.get(event.type) ?? []) fn(event);
        },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
        setAttribute(name, val) { attrs.set(name, String(val)); },
        removeAttribute(name) {
            attrs.delete(name);
            if (name === 'src') el.src = '';
        },
        contains() { return false; },
        focus() {},
        click() {},
        close() { el.open = false; },
        showModal() { el.open = true; },
        querySelectorAll() { return []; },
        getBoundingClientRect() { return { width: 400, height: 400 }; },
        getContext() {
            return {
                imageSmoothingEnabled: true,
                imageSmoothingQuality: 'high',
                fillStyle: '',
                fillRect() {},
                clearRect() {},
                drawImage() {},
            };
        },
        toBlob(cb, mime) {
            cb({ size: 512, type: mime || 'image/jpeg' });
        },
    };
    return el;
}

function createArtworkEnv({ fetchImpl, createImageBitmapImpl } = {}) {
    const elements = new Map();
    const getEl = (id) => {
        if (!elements.has(id)) elements.set(id, createElement(id));
        return elements.get(id);
    };
    const stage = createElement('stage');
    const shell = createElement('shell');

    const document = {
        activeElement: null,
        documentElement: { style: {} },
        getElementById: getEl,
        querySelector(sel) {
            if (sel === '.artwork-stage') return stage;
            if (sel === '.app-shell') return shell;
            return null;
        },
        createElement(tag) {
            return createElement(tag);
        },
        addEventListener() {},
    };

    const windowEvents = [];
    const windowObj = {
        addEventListener() {},
        dispatchEvent(event) {
            windowEvents.push(event?.type);
        },
    };

    let blobUrlSeq = 0;
    const CustomURL = class extends URL {
        static createObjectURL() { return `blob:mock-${++blobUrlSeq}`; }
        static revokeObjectURL() {}
    };

    const { exported } = loadScripts(
        [
            'nico_downloader/pocket/policy.js',
            'nico_downloader/pocket/modal-guard.js',
            'nico_downloader/pocket/artwork.js',
        ],
        {
            globals: {
                window: windowObj,
                document,
                Event: class MockEvent { constructor(type) { this.type = type; } },
                ResizeObserver: class MockResizeObserver { observe() {} },
                AbortController,
                URL: CustomURL,
                chrome: {
                    runtime: {
                        connect: () => ({ disconnect() {} }),
                        sendMessage: async () => ({ ok: true }),
                    },
                },
                fetch: fetchImpl,
                createImageBitmap: createImageBitmapImpl || (async () => ({
                    width: 1280,
                    height: 720,
                    close() {},
                })),
            },
            exportNames: ['NicoPocketArtwork'],
        }
    );

    return {
        artwork: exported.NicoPocketArtwork,
        elements: { get: getEl },
        windowEvents,
    };
}

test('video-info collects thumbnail candidates in priority order, deduplicates, and upgrades http URLs', async () => {
    const video = createVideoInfoEnv({
        thumbnail: {
            largeUrl: 'http://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L',
            player: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.player',
            ogp: 'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L', // duplicate after upgrade
            url: 'https://tn.smilevideo.jp/smile?i=12345',
            middleUrl: 'https://example.com/should-be-rejected.jpg',
        },
        ogImage: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.og',
    });

    const info = await video.readCurrent();
    assert.equal(info.thumbnailUrl, 'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L');
    assert.deepEqual(info.thumbnailCandidates, [
        'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L',
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.player',
        'https://tn.smilevideo.jp/smile?i=12345',
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.og',
    ]);
});

test('video-info falls back to DOM JSON-LD VideoObject and video poster while ignoring malformed JSON-LD', async () => {
    const video = createVideoInfoEnv({
        thumbnail: {},
        jsonLdScripts: [
            '{ malformed json <<<',
            JSON.stringify({ '@type': 'Organization', thumbnailUrl: 'https://img.cdn.nimg.jp/ignore-org.jpg' }),
            JSON.stringify({
                '@graph': [
                    {
                        '@type': 'VideoObject',
                        thumbnailUrl: [
                            'http://img.cdn.nimg.jp/s/nicovideo/thumbnails/999/999.jsonld1',
                            'https://nicovideo.cdn.nimg.jp/thumbnails/999/999.jsonld2',
                        ],
                    },
                ],
            }),
        ],
        videoPoster: 'https://tn.smilevideo.jp/smile?i=999.poster',
        ogImage: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/999/999.og',
    });

    const info = await video.readCurrent();
    assert.equal(info.thumbnailUrl, 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/999/999.jsonld1');
    assert.deepEqual(info.thumbnailCandidates, [
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/999/999.jsonld1',
        'https://nicovideo.cdn.nimg.jp/thumbnails/999/999.jsonld2',
        'https://tn.smilevideo.jp/smile?i=999.poster',
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/999/999.og',
    ]);
    assert.equal(info.incomplete, false);
});

test('artwork.js falls back to next candidate on 404/error without mutating target.thumbnailUrl', async () => {
    const requestedUrls = [];
    const primaryUrl = 'https://nicovideo.cdn.nimg.jp/thumbnails/777/777.L';
    const fallbackUrl = 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/777/777.player';

    const { artwork, elements } = createArtworkEnv({
        fetchImpl: async (url) => {
            requestedUrls.push(url);
            if (url === primaryUrl) {
                return { ok: false, status: 404 };
            }
            return {
                ok: true,
                status: 200,
                blob: async () => ({ size: 1024, type: 'image/jpeg' }),
            };
        },
    });

    const editor = { downloading: false };
    const context = {
        sourceTabId: 10,
        videoId: 'sm777',
        sourceUrl: 'https://www.nicovideo.jp/watch/sm777',
        thumbnailUrl: primaryUrl,
        thumbnailCandidates: [primaryUrl, fallbackUrl],
    };

    artwork.setContext(context, editor);
    await artwork.ready(context);

    assert.deepEqual(requestedUrls, [primaryUrl, fallbackUrl]);
    assert.ok(editor.artwork.blob, 'Expected fallback candidate to populate artwork blob');
    // Crucial invariant: target.thumbnailUrl must remain the primary context URL
    assert.equal(editor.artwork.thumbnailUrl, primaryUrl);
    assert.equal(elements.get('artwork-state').textContent, '中央クロップ');
});

test('artwork.js reports error only when all thumbnail candidates fail', async () => {
    const requestedUrls = [];
    const c1 = 'https://nicovideo.cdn.nimg.jp/thumbnails/888/888.L';
    const c2 = 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/888/888.og';

    const { artwork, elements } = createArtworkEnv({
        fetchImpl: async (url) => {
            requestedUrls.push(url);
            if (url === c1) throw new Error('network error');
            return { ok: false, status: 403 };
        },
    });

    const editor = { downloading: false };
    const context = {
        sourceTabId: 11,
        videoId: 'sm888',
        sourceUrl: 'https://www.nicovideo.jp/watch/sm888',
        thumbnailUrl: c1,
        thumbnailCandidates: [c1, c2],
    };

    artwork.setContext(context, editor);
    await artwork.ready(context);

    assert.deepEqual(requestedUrls, [c1, c2]);
    assert.equal(editor.artwork.blob, null);
    assert.equal(editor.artwork.thumbnailUrl, c1);
    assert.equal(elements.get('artwork-state').textContent, '読み込み失敗');
    assert.equal(elements.get('artwork-auto-source').disabled, false);

    // Ensure artwork dialog stops keydown propagation (prevents bubbling to shell/window)
    let keydownStopped = false;
    elements.get('artwork-dialog').dispatchEvent({
        type: 'keydown',
        key: 'a',
        preventDefault() {},
        stopPropagation() { keydownStopped = true; },
    });
    assert.equal(keydownStopped, true);
});

test('background.js np:open-editor normalizes thumbnailCandidates and aligns thumbnailUrl', async () => {
    const messageListeners = [];
    const sessionStore = {};
    const localStore = { downFile_setting: 'm4a' };
    const noopEvent = () => ({ addListener() {} });

    loadScripts(
        [
            'nico_downloader/pocket/policy.js',
            'nico_downloader/pocket/title.js',
            'nico_downloader/pocket/metadata.js',
            'nico_downloader/pocket/background.js',
        ],
        {
            globals: {
                importScripts() {},
                chrome: {
                    runtime: {
                        id: 'ext-id',
                        getURL: (p) => `chrome-extension://ext-id/${p}`,
                        onInstalled: noopEvent(),
                        onStartup: noopEvent(),
                        onConnect: noopEvent(),
                        onMessage: { addListener: (fn) => messageListeners.push(fn) },
                    },
                    storage: {
                        local: {
                            get: async () => localStore,
                            set: async (obj) => Object.assign(localStore, obj),
                        },
                        session: {
                            get: async () => ({ ...sessionStore }),
                            set: async (obj) => Object.assign(sessionStore, obj),
                            remove: async (key) => { delete sessionStore[key]; },
                        },
                    },
                    windows: {
                        create: async () => ({ id: 42 }),
                        update: async () => ({}),
                        onRemoved: noopEvent(),
                    },
                    tabs: {
                        sendMessage: async () => ({ ok: true }),
                        onUpdated: noopEvent(),
                        onRemoved: noopEvent(),
                    },
                    downloads: {
                        onCreated: noopEvent(),
                        onChanged: noopEvent(),
                        search: async () => [],
                        cancel: async () => {},
                    },
                },
            },
        }
    );

    const openListener = messageListeners[0];
    assert.equal(typeof openListener, 'function');

    const reply = await new Promise((resolve) => {
        openListener(
            {
                kind: 'np:open-editor',
                context: {
                    videoId: 'sm555',
                    sourceUrl: 'https://www.nicovideo.jp/watch/sm555',
                    title: 'テスト',
                    originalTitle: 'テスト',
                    uploader: '投稿者',
                    thumbnailUrl: '',
                    thumbnailCandidates: [
                        'http://img.cdn.nimg.jp/s/nicovideo/thumbnails/555/555.L',
                        'https://example.com/evil.jpg',
                        'https://nicovideo.cdn.nimg.jp/thumbnails/555/555.M',
                        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/555/555.L',
                    ],
                    audioQualities: [],
                },
            },
            {
                id: 'ext-id',
                frameId: 0,
                url: 'https://www.nicovideo.jp/watch/sm555',
                tab: { id: 9, url: 'https://www.nicovideo.jp/watch/sm555' },
            },
            resolve
        );
    });

    assert.equal(reply.ok, true);
    const saved = sessionStore['np:videoContext'];
    assert.equal(saved.thumbnailUrl, 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/555/555.L');
    assert.deepEqual([...saved.thumbnailCandidates], [
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/555/555.L',
        'https://nicovideo.cdn.nimg.jp/thumbnails/555/555.M',
    ]);
});
