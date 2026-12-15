// NicoPocket の出力仕様と保存待ちの上限。各実行画面で同じ値を使う。
globalThis.NicoPocketPolicy = Object.freeze({
    standardBitrateKbps: 192,
    artworkSize: 768,
    artworkJpegQuality: 0.9,
    artworkInputMaxBytes: 10 * 1024 * 1024,
    artworkMaxBytes: 2 * 1024 * 1024,
    saveIdleTimeoutMs: 10 * 60 * 1000,
    artworkAllowedHosts: Object.freeze(['nicovideo.cdn.nimg.jp', 'tn.smilevideo.jp', 'img.cdn.nimg.jp']),
    normalizeThumbnailUrl(value) {
        if (typeof value !== 'string') return '';
        const trimmed = value.trim();
        if (!trimmed) return '';
        try {
            const url = new URL(trimmed);
            if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return '';
            if (!NicoPocketPolicy.artworkAllowedHosts.includes(url.hostname.toLowerCase())) return '';
            if (url.protocol === 'http:') url.protocol = 'https:';
            return url.href;
        } catch { return ''; }
    },
    normalizeThumbnailCandidates(values, maxCount = 10) {
        const limit = Number.isInteger(maxCount) && maxCount > 0 ? maxCount : 10;
        const list = Array.isArray(values) ? values : [values];
        const seen = new Set();
        const result = [];
        for (const value of list) {
            const normalized = NicoPocketPolicy.normalizeThumbnailUrl(value);
            if (!normalized || seen.has(normalized)) continue;
            seen.add(normalized);
            result.push(normalized);
            if (result.length >= limit) break;
        }
        return result;
    }
});
