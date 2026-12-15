import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript } from './helpers/load-script.mjs';

const { exported } = loadScript('nico_downloader/pocket/policy.js', {
    exportNames: ['NicoPocketPolicy'],
});
const { NicoPocketPolicy } = exported;

test('NicoPocketPolicy.artworkAllowedHosts is frozen and contains exact allowed hosts', () => {
    assert.equal(Object.isFrozen(NicoPocketPolicy), true);
    assert.equal(Object.isFrozen(NicoPocketPolicy.artworkAllowedHosts), true);
    assert.deepEqual(NicoPocketPolicy.artworkAllowedHosts, [
        'nicovideo.cdn.nimg.jp',
        'tn.smilevideo.jp',
        'img.cdn.nimg.jp',
    ]);
});

test('NicoPocketPolicy.normalizeThumbnailUrl accepts valid https URLs and upgrades allowed-host http URLs', () => {
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L'
        ),
        'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L'
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('https://tn.smilevideo.jp/smile?i=12345'),
        'https://tn.smilevideo.jp/smile?i=12345'
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.original/r1280x720l?key=abc'
        ),
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/12345/12345.original/r1280x720l?key=abc'
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://NICOVIDEO.CDN.NIMG.JP/thumbnails/12345/12345.L'
        ),
        'https://nicovideo.cdn.nimg.jp/thumbnails/12345/12345.L'
    );

    // Upgrade http:// -> https:// for allowed hosts only
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'http://nicovideo.cdn.nimg.jp/thumbnails/123/123.L'
        ),
        'https://nicovideo.cdn.nimg.jp/thumbnails/123/123.L'
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('http://tn.smilevideo.jp/smile?i=123'),
        'https://tn.smilevideo.jp/smile?i=123'
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            '  http://IMG.CDN.NIMG.JP/s/nicovideo/thumbnails/123/123.L  '
        ),
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/123/123.L'
    );
});

test('NicoPocketPolicy.normalizeThumbnailUrl rejects unallowed hosts, unsupported protocols, credentials, custom ports, and non-strings', () => {
    // Non-http(s) protocols and unallowed-host http
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('http://example.com/thumbnails/123/123.L'),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('javascript:alert(1)'),
        ''
    );

    // Unallowed hosts and subdomain spoofing
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl('https://example.com/a.jpg'), '');
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://nicovideo.cdn.nimg.jp.evil.example/a.jpg'
        ),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl('https://sub.nicovideo.cdn.nimg.jp/a.jpg'),
        ''
    );

    // Embedded credentials
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://user:pass@nicovideo.cdn.nimg.jp/thumbnails/123/123.L'
        ),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'http://user:pass@img.cdn.nimg.jp/thumbnails/123/123.L'
        ),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://user@tn.smilevideo.jp/smile?i=123'
        ),
        ''
    );

    // Explicit non-default port
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'https://nicovideo.cdn.nimg.jp:8443/thumbnails/123/123.L'
        ),
        ''
    );
    assert.equal(
        NicoPocketPolicy.normalizeThumbnailUrl(
            'http://img.cdn.nimg.jp:8080/thumbnails/123/123.L'
        ),
        ''
    );

    // Relative paths, empty strings, and non-strings
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl('/thumbnails/123/123.L'), '');
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl(''), '');
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl(null), '');
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl(undefined), '');
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl(123), '');
    assert.equal(NicoPocketPolicy.normalizeThumbnailUrl({}), '');
});

test('NicoPocketPolicy.normalizeThumbnailCandidates normalizes, deduplicates, and caps candidate URLs', () => {
    const candidates = NicoPocketPolicy.normalizeThumbnailCandidates([
        'http://nicovideo.cdn.nimg.jp/thumbnails/1/1.L',
        'https://nicovideo.cdn.nimg.jp/thumbnails/1/1.L',
        'https://example.com/blocked.jpg',
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/1/1.original',
        '',
        null,
        'http://tn.smilevideo.jp/smile?i=1',
    ]);
    assert.deepEqual([...candidates], [
        'https://nicovideo.cdn.nimg.jp/thumbnails/1/1.L',
        'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/1/1.original',
        'https://tn.smilevideo.jp/smile?i=1',
    ]);

    const many = Array.from(
        { length: 15 },
        (_, i) => `https://img.cdn.nimg.jp/thumbnails/${i}/${i}.L`
    );
    assert.equal(NicoPocketPolicy.normalizeThumbnailCandidates(many).length, 10);
    assert.equal(NicoPocketPolicy.normalizeThumbnailCandidates(many, 3).length, 3);
});
