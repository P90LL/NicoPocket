// Lightweight watch JSON only. Reuses upstream acquisition and JSON accessors.
const NicoPocketVideo = (() => {
    const currentId = () => /^\/watch\/([a-zA-Z0-9]+)\/?$/.exec(location.pathname)?.[1];
    function collectJsonLdThumbnails(node, out) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (const item of node) collectJsonLdThumbnails(item, out);
            return;
        }
        const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
        if (types.includes('VideoObject') && node.thumbnailUrl != null) {
            if (Array.isArray(node.thumbnailUrl)) out.push(...node.thumbnailUrl);
            else out.push(node.thumbnailUrl);
        }
        if (Array.isArray(node['@graph'])) collectJsonLdThumbnails(node['@graph'], out);
    }
    function readDomJsonLdThumbnails() {
        const urls = [];
        const scripts = typeof document.querySelectorAll === 'function'
            ? document.querySelectorAll('script[type="application/ld+json"]')
            : [];
        for (const script of scripts) {
            const raw = script?.textContent;
            if (typeof raw !== 'string' || !raw.trim()) continue;
            try { collectJsonLdThumbnails(JSON.parse(raw), urls); } catch { /* Ignore malformed JSON-LD. */ }
        }
        return urls;
    }
    async function readCurrent() {
        const videoId = currentId();
        if (!videoId || location.origin !== 'https://www.nicovideo.jp') throw new Error('対象動画を確認できません。');
        const sourceUrl = 'https://www.nicovideo.jp/watch/' + videoId;
        const video = new NicovideoClass();
        let failed = false;
        try { await video.SetAllFromVideoSm(videoId); } catch { failed = true; }
        if (videoId !== currentId()) throw new Error('動画が切り替わりました。現在の動画で再度開いてください。');
        const returnedId = video.JsonToId();
        if (returnedId && returnedId !== videoId) throw new Error('動画情報のIDが一致しません。');
        const data = video.GetWatchData();
        const thumbnail = video.GetVideo().thumbnail ?? {};
        const originalTitle = video.JsonToTitle() || document.querySelector('h1')?.textContent?.trim()
            || document.querySelector('meta[property="og:title"]')?.content || '';
        const uploader = video.JsonToUser() || data.owner?.nickname || data.channel?.name
            || data.metadata?.jsonLd?.author?.name || '';
        const watchJsonLdThumbnails = [];
        if (data.metadata?.jsonLd) {
            const raw = data.metadata.jsonLd.thumbnailUrl;
            if (Array.isArray(raw)) watchJsonLdThumbnails.push(...raw);
            else if (typeof raw === 'string') watchJsonLdThumbnails.push(raw);
            collectJsonLdThumbnails(data.metadata.jsonLd, watchJsonLdThumbnails);
        }
        const videoEl = document.querySelector('video[poster]') || document.querySelector('video');
        const videoPoster = videoEl?.getAttribute?.('poster') || videoEl?.poster || '';
        const thumbnailCandidates = NicoPocketPolicy.normalizeThumbnailCandidates([
            thumbnail.largeUrl, thumbnail.player, thumbnail.ogp, thumbnail.url, thumbnail.middleUrl,
            ...watchJsonLdThumbnails,
            ...readDomJsonLdThumbnails(),
            videoPoster,
            document.querySelector('meta[property="og:image"]')?.content
        ]);
        const thumbnailUrl = thumbnailCandidates[0] || '';
        // Keep quality descriptors, never signed media URLs or session tokens.
        const audios = data.media?.domand?.audios;
        const audioQualities = Array.isArray(audios) ? audios.map(audio => ({
            id: typeof audio.id === 'string' ? audio.id : '',
            available: audio.isAvailable === true,
            bitrate: Number.isFinite(audio.bitrate) && audio.bitrate > 0 ? audio.bitrate : null
        })).filter(audio => audio.id) : [];
        let videoTags = [];
        try { videoTags = NicoPocketMetadata.normalizeTags(video.JsonToTags()); } catch { /* Missing/malformed tags must not prevent saving. */ }
        return {
            videoId, sourceUrl, originalTitle,
            title: NicoPocketTitle.normalize(originalTitle, videoId),
            uploader, thumbnailUrl, thumbnailCandidates, audioQualities, videoTags,
            genre: video.JsonToGenre(), series: video.JsonToSeries(), registeredAt: video.JsonToRegisteredAt(),
            informationSource: failed || !returnedId ? 'page-fallback' : 'upstream-json',
            incomplete: !originalTitle || !uploader || !thumbnailUrl
        };
    }
    return { readCurrent };
})();
