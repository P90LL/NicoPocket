import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './helpers/load-script.mjs';

const { exported } = loadScripts(
    ['nico_downloader/pocket/policy.js', 'nico_downloader/pocket/audio-quality.js'],
    { exportNames: ['NicoPocketPolicy', 'NicoPocketAudioQuality'] }
);
const { NicoPocketPolicy, NicoPocketAudioQuality } = exported;

test('NicoPocketPolicy defines frozen standard bitrate and limits', () => {
    assert.equal(Object.isFrozen(NicoPocketPolicy), true);
    assert.equal(NicoPocketPolicy.standardBitrateKbps, 192);
});

test('NicoPocketAudioQuality.outputArgs returns copy or 192k AAC-LC re-encode appropriately', () => {
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('standard', 128), ['-c:a', 'copy']);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('standard', 192), ['-c:a', 'copy']);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('standard', 256), [
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-profile:a',
        'aac_low',
    ]);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('high', 192), ['-c:a', 'copy']);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('high', 256), ['-c:a', 'copy']);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('standard', null), ['-c:a', 'copy']);
    assert.deepEqual(NicoPocketAudioQuality.outputArgs('standard', Number.NaN), ['-c:a', 'copy']);
});

test('NicoPocketAudioQuality.select chooses 192kbps or below for standard, and highest for high', () => {
    const renditions = [
        { TYPE: 'AUDIO', ID: 'audio-aac-128kbps', URI: 'https://example.com/hls/audio-aac-128kbps/playlist.m3u8' },
        { TYPE: 'AUDIO', ID: 'audio-aac-192kbps', URI: 'https://example.com/hls/audio-aac-192kbps/playlist.m3u8' },
        { TYPE: 'AUDIO', ID: 'audio-aac-256kbps', URI: 'https://example.com/hls/audio-aac-256kbps/playlist.m3u8' },
    ];
    const qualities = [
        { id: 'audio-aac-128kbps', available: true, bitrate: 128000 },
        { id: 'audio-aac-192kbps', available: true, bitrate: 192000 },
        { id: 'audio-aac-256kbps', available: true, bitrate: 256000 },
    ];

    const std = NicoPocketAudioQuality.select(renditions, qualities, 'standard');
    assert.equal(std?.id, 'audio-aac-192kbps');
    assert.equal(std?.bitrate, 192);

    const high = NicoPocketAudioQuality.select(renditions, qualities, 'high');
    assert.equal(high?.id, 'audio-aac-256kbps');
    assert.equal(high?.bitrate, 256);
});

test('NicoPocketAudioQuality.select falls back to >192kbps in standard mode when no <=192kbps rendition exists', () => {
    const renditions = [
        { TYPE: 'AUDIO', ID: 'audio-aac-256kbps', URI: 'https://example.com/hls/audio-aac-256kbps/playlist.m3u8' },
    ];
    const qualities = [{ id: 'audio-aac-256kbps', available: true, bitrate: 256000 }];

    const selected = NicoPocketAudioQuality.select(renditions, qualities, 'standard');
    assert.equal(selected?.id, 'audio-aac-256kbps');
    assert.equal(selected?.bitrate, 256);
});

test('NicoPocketAudioQuality.select excludes unavailable qualities and returns null when unrankable candidates exist', () => {
    const renditions = [
        { TYPE: 'AUDIO', ID: 'audio-aac-192kbps', URI: 'https://example.com/hls/audio-aac-192kbps/playlist.m3u8' },
        { TYPE: 'AUDIO', ID: 'audio-aac-256kbps', URI: 'https://example.com/hls/audio-aac-256kbps/playlist.m3u8' },
    ];
    const qualities = [
        { id: 'audio-aac-192kbps', available: true, bitrate: 192000 },
        { id: 'audio-aac-256kbps', available: false, bitrate: 256000 },
    ];

    const high = NicoPocketAudioQuality.select(renditions, qualities, 'high');
    assert.equal(high?.id, 'audio-aac-192kbps');

    // Mixed unrankable candidate returns null for safety
    const mixedRenditions = [
        ...renditions,
        { TYPE: 'AUDIO', ID: 'unknown-stream', URI: 'https://example.com/hls/unknown/playlist.m3u8' },
    ];
    assert.equal(NicoPocketAudioQuality.select(mixedRenditions, qualities, 'high'), null);
});

test('NicoPocketAudioQuality.rewriteMasterManifest keeps only selected audio rendition and rewrites STREAM-INF AUDIO group', () => {
    const manifest = [
        '#EXTM3U',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-128",NAME="128k",URI="https://example.com/audio-128.m3u8"',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-192",NAME="192k",URI="https://example.com/audio-192.m3u8"',
        '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="ja",URI="https://example.com/subs.m3u8"',
        '#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO="audio-128"',
        'https://example.com/video.m3u8',
    ].join('\n');

    const rewritten = NicoPocketAudioQuality.rewriteMasterManifest(
        manifest,
        'https://example.com/audio-192.m3u8'
    );
    assert.ok(rewritten);
    assert.equal(rewritten.includes('audio-128.m3u8'), false);
    assert.equal(rewritten.includes('audio-192.m3u8'), true);
    assert.equal(rewritten.includes('TYPE=SUBTITLES'), true);
    assert.equal(rewritten.includes(',AUDIO="audio-192"'), true);

    // Returns null when URI is not found, inputs are invalid, or STREAM-INF AUDIO is absent
    assert.equal(
        NicoPocketAudioQuality.rewriteMasterManifest(manifest, 'https://example.com/missing.m3u8'),
        null
    );
    assert.equal(NicoPocketAudioQuality.rewriteMasterManifest('', 'https://example.com/audio-192.m3u8'), null);
    assert.equal(
        NicoPocketAudioQuality.rewriteMasterManifest(
            '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-192",URI="https://example.com/a.m3u8"',
            'https://example.com/a.m3u8'
        ),
        null
    );
});
