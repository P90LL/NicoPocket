import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript } from './helpers/load-script.mjs';

function loadEncoder({ fetchImpl, createFFmpegCoreImpl, setTimeoutImpl } = {}) {
    const timers = [];
    const { exported } = loadScript('nico_downloader/pocket/m4a-encoder.js', {
        globals: {
            DebugPrint() {},
            TextEncoder,
            Blob: class MockBlob {
                constructor(parts, opts) { this.parts = parts; this.type = opts?.type || ''; }
            },
            chrome: {
                runtime: { getURL: (p) => p },
            },
            fetch: fetchImpl || (async () => ({ status: 200 })),
            createFFmpegCore: createFFmpegCoreImpl || (async () => ({
                FS: { writeFile() {}, readFile: () => new Uint8Array(), unlink() {}, stat: () => ({}) },
                cwrap: () => () => 0,
                _malloc: () => 0,
                lengthBytesUTF8: () => 0,
                stringToUTF8() {},
                setValue() {},
            })),
            setTimeout: setTimeoutImpl || ((fn, ms) => {
                timers.push(ms);
                queueMicrotask(fn);
                return timers.length;
            }),
            NicoPocketAAC: {
                owns: (job) => Boolean(job && job.outputOwner === 'nicopocket'),
            },
            NicoPocketMetadata: {
                build: () => ({}),
            },
            NicoPocketAudioQuality: {
                outputArgs: () => ['-c:a', 'copy'],
            },
        },
        exportNames: ['fetch_retry', 'sleep', 'DownEncoder', 'parseFFmpegProgress'],
    });
    return { ...exported, timers };
}

function createMockDownloader({ tsUrls = [], onReset } = {}) {
    let downloading = false;
    let faultCount = 0;
    let percentage = 0;
    const buttonTexts = [];
    let resetCalls = 0;

    return {
        _nicoPocketJob: {
            outputOwner: 'nicopocket',
            videoId: 'sm123',
            title: 'test',
            onOutput() {},
            onError() {},
        },
        TSURLs: tsUrls,
        TSFilenames: tsUrls.map((_, i) => `seg_${i}.ts`),
        SetVideFormatByExtension() {},
        CheckVideoFormat() { return true; },
        VideoDownloadingCheck() { return downloading; },
        VideoDownloadingSet() { downloading = true; },
        VideoDownloadingReset() {
            downloading = false;
            resetCalls += 1;
            onReset?.();
        },
        DownloadFaultNumReset() { faultCount = 0; },
        DownloadFaultNumberAdd() { faultCount += 1; },
        DownloadFaultNumCheck() { return faultCount; },
        DownloadPercentageReset() { percentage = 0; },
        DownloadPercentageGet() { return percentage; },
        DownloadPercentageSet(v) { percentage = v; },
        LangText(s) { return s; },
        ButtonTextWrite(text) { buttonTexts.push(text); },
        FSOutputFileNameSet() { return true; },
        FSOutputFileNameGet() { return 'sm123.m4a'; },
        get faultCount() { return faultCount; },
        get resetCalls() { return resetCalls; },
        get downloading() { return downloading; },
        get buttonTexts() { return buttonTexts; },
    };
}

test('fetch_retry stops at retry bound on non-200 HTTP responses and uses async sleep', async () => {
    let calls = 0;
    const { fetch_retry, timers } = loadEncoder({
        fetchImpl: async () => {
            calls += 1;
            return { status: 404 };
        },
    });
    const dl = createMockDownloader();

    await assert.rejects(
        () => fetch_retry('https://example.invalid/seg.ts', dl, {}, 3),
        /HTTPエラー \(404\)/
    );
    assert.equal(calls, 3);
    assert.equal(dl.faultCount, 3);
    assert.deepEqual(timers, [1000, 1000]);
});

test('fetch_retry stops at retry bound on network error', async () => {
    let calls = 0;
    const { fetch_retry, timers } = loadEncoder({
        fetchImpl: async () => {
            calls += 1;
            throw new Error('network down');
        },
    });
    const dl = createMockDownloader();

    await assert.rejects(
        () => fetch_retry('https://example.invalid/seg.ts', dl, {}, 2),
        /network down/
    );
    assert.equal(calls, 2);
    assert.equal(dl.faultCount, 2);
    assert.deepEqual(timers, [1000]);
});

test('fetch_retry aborts immediately without retrying on AbortError or aborted signal', async () => {
    let calls = 0;
    const { fetch_retry, timers } = loadEncoder({
        fetchImpl: async () => {
            calls += 1;
            const err = new Error('aborted');
            err.name = 'AbortError';
            throw err;
        },
    });
    const dl = createMockDownloader();

    // Already-aborted signal should not even invoke fetch
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
        () => fetch_retry('https://example.invalid/seg.ts', dl, { signal: controller.signal }, 5),
        (err) => err.name === 'AbortError'
    );
    assert.equal(calls, 0);
    assert.equal(dl.faultCount, 0);
    assert.deepEqual(timers, []);

    // Fetch throwing AbortError should not retry
    await assert.rejects(
        () => fetch_retry('https://example.invalid/seg.ts', dl, {}, 5),
        (err) => err.name === 'AbortError'
    );
    assert.equal(calls, 1);
    assert.equal(dl.faultCount, 0);
    assert.deepEqual(timers, []);
});

test('sleep returns a Promise backed by setTimeout', async () => {
    const { sleep, timers } = loadEncoder();
    const pending = sleep(250);
    assert.equal(typeof pending.then, 'function');
    await pending;
    assert.deepEqual(timers, [250]);
});

test('DownEncoder always calls VideoDownloadingReset even when createFFmpegCore or Transcode throws', async () => {
    const { DownEncoder: failCoreEncoder } = loadEncoder({
        createFFmpegCoreImpl: async () => {
            throw new Error('wasm init failed');
        },
    });
    const dl1 = createMockDownloader();
    await assert.rejects(
        () => failCoreEncoder(dl1, ['m3u8', 'main.m3u8'], {}),
        /wasm init failed/
    );
    assert.equal(dl1.resetCalls, 1);
    assert.equal(dl1.downloading, false);

    // Transcode failure (Core.exec throws)
    const { DownEncoder: failTranscodeEncoder } = loadEncoder({
        createFFmpegCoreImpl: async () => ({
            FS: { writeFile() {}, readFile: () => new Uint8Array(), unlink() {}, stat: () => ({}) },
            setTimeout() {},
            exec() { throw new Error('ffmpeg crash'); },
            ret: 0,
            reset() {},
        }),
    });
    const dl2 = createMockDownloader();
    await assert.rejects(
        () => failTranscodeEncoder(dl2, ['#EXTM3U', 'main.m3u8'], {}),
        /ffmpeg crash/
    );
    assert.equal(dl2.resetCalls, 1);
    assert.equal(dl2.downloading, false);
});

test('parseFFmpegProgress detects out-of-memory errors and reports time/frame progress', () => {
    const { parseFFmpegProgress } = loadEncoder();
    const dl = createMockDownloader();

    parseFFmpegProgress('RangeError: Array buffer allocation failed', dl);
    parseFFmpegProgress('frame=  120 fps=0.0 q=-1.0 size= 256kB time=00:01:23.45 bitrate= 128.0kbits/s speed=10x', dl);
    parseFFmpegProgress('frame=  42 fps=0.0', dl);

    assert.deepEqual(dl.buttonTexts, [
        'メモリ不足エラー',
        '変換中 (00:01:23.45)',
        '変換中 (フレーム 42)',
    ]);
});
