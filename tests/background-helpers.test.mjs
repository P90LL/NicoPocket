import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './helpers/load-script.mjs';

function loadBackgroundHelpers() {
    const noopEvent = () => ({ addListener() {} });
    const { exported } = loadScripts(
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
                        onMessage: noopEvent(),
                    },
                    storage: {
                        local: { get: async () => ({ downFile_setting: 'm4a' }), set: async () => {} },
                        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
                    },
                    windows: { create: async () => ({ id: 1 }), update: async () => ({}), onRemoved: noopEvent() },
                    tabs: { sendMessage: async () => ({ ok: true }), onUpdated: noopEvent(), onRemoved: noopEvent() },
                    downloads: {
                        onCreated: noopEvent(),
                        onChanged: noopEvent(),
                        search: async () => [],
                        cancel: async () => {},
                    },
                },
            },
            exportNames: ['NicoPocketBackgroundHelpers'],
        }
    );
    return exported.NicoPocketBackgroundHelpers;
}

const helpers = loadBackgroundHelpers();

test('validateArtworkBytes accepts valid JPEG matching context and rejects mismatched or malformed payloads', () => {
    const context = {
        videoId: 'sm123',
        sourceTabId: 5,
        sourceUrl: 'https://www.nicovideo.jp/watch/sm123',
        thumbnailUrl: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/123/123.L',
    };
    const validJpeg = [0xff, 0xd8, 0x00, 0x10, 0xff, 0xd9];

    assert.deepEqual(
        [...helpers.validateArtworkBytes({ ...context, bytes: validJpeg }, context)],
        validJpeg
    );

    // Context mismatch
    assert.equal(
        helpers.validateArtworkBytes({ ...context, thumbnailUrl: 'https://tn.smilevideo.jp/other', bytes: validJpeg }, context),
        null
    );
    // Invalid magic bytes
    assert.equal(
        helpers.validateArtworkBytes({ ...context, bytes: [0x89, 0x50, 0x4e, 0x47] }, context),
        null
    );
    // Non-byte element
    assert.equal(
        helpers.validateArtworkBytes({ ...context, bytes: [0xff, 0xd8, 256, 0xff, 0xd9] }, context),
        null
    );
});

test('sanitizeSourceDiscovery and sanitizeAudioSelection enforce whitelists and numeric bounds', () => {
    assert.equal(helpers.sanitizeSourceDiscovery({ stage: 'unknown_stage' }), undefined);
    assert.deepEqual(
        {
            ...helpers.sanitizeSourceDiscovery({
                stage: 'source_ready',
                masterAvailable: true,
                systemMessageAvailable: 1,
                audioCandidateCount: 999,
                uiRestored: true,
                failed: false,
            }),
        },
        {
            stage: 'source_ready',
            masterAvailable: true,
            systemMessageAvailable: false,
            audioCandidateCount: 100,
            uiRestored: true,
            failed: false,
        }
    );

    assert.deepEqual(
        {
            ...helpers.sanitizeAudioSelection(
                { selectedAudioId: 'audio-aac-192kbps', selectedBitrate: 192, fallback: false },
                'standard'
            ),
        },
        {
            requestedQuality: 'standard',
            selectedAudioId: 'audio-aac-192kbps',
            selectedBitrate: 192,
            fallback: false,
        }
    );
    assert.deepEqual(
        {
            ...helpers.sanitizeAudioSelection(
                { selectedAudioId: 'bad id!', selectedBitrate: -1, fallback: true },
                'high'
            ),
        },
        {
            requestedQuality: 'high',
            selectedAudioId: null,
            selectedBitrate: null,
            fallback: true,
        }
    );
});
