// Player DOM source discovery and temporary panel restoration for NicoPocket.
globalThis.NicoPocketSourceDiscovery = (() => {
    const visible = element => Boolean(element?.isConnected && element.getClientRects().length
        && getComputedStyle(element).visibility !== 'hidden');

    function closeButton(panel) {
        return panel && [...panel.querySelectorAll('button,[role="button"]')].find(element => visible(element)
            && /閉じる|^close$/i.test((element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').trim()));
    }

    function panelWithTitle(title) {
        const heading = [...document.querySelectorAll('h1,h2,h3,span,div')].find(element => visible(element)
            && (element.textContent || '').trim() === title);
        for (let panel = heading?.parentElement; panel && panel !== document.body; panel = panel.parentElement) {
            if (closeButton(panel)) return panel;
        }
        return null;
    }

    function settingsPanel() {
        return [...document.getElementsByClassName(VideoData.PlayerSettingClass)].find(visible)
            || panelWithTitle('動画プレーヤー設定');
    }

    function systemPanel() {
        const dialog = [...document.querySelectorAll('dialog,[role="dialog"]')]
            .find(element => visible(element) && /システムメッセージ/.test(element.textContent || ''));
        if (dialog) return dialog;
        return panelWithTitle('システムメッセージ');
    }

    async function discover({ job, downloader, masterURL, sourceVideos, currentId, guard, sameSource, discovery }) {
        const settings = document.querySelector(VideoData.PlayerSettingQuery);
        const settingsInitiallyOpen = visible(settingsPanel()) || settings?.getAttribute('aria-expanded') === 'true';
        const systemInitiallyOpen = systemPanel();
        const focusBefore = document.activeElement;
        let openedSettings = false, openedSystem = false;
        const deadline = Date.now() + 15000;
        discovery(job, 'checking', { masterAvailable: false, systemMessageAvailable: false, audioCandidateCount: 0 });
        try {
            while (Date.now() < deadline) {
                guard(job);
                const url = masterURL.call(downloader, systemPanel() || document);
                const messages = document.getElementsByClassName(VideoData.SystemMessageContainer);
                if (url && (!sourceVideos.has(url) || sourceVideos.get(url) === job.videoId)) {
                    // Retain the source only in this current job: closing the log may remove its DOM.
                    const parsed = new URL(url);
                    if (parsed.protocol !== 'https:' || parsed.hostname !== 'delivery.domand.nicovideo.jp'
                        || parsed.username || parsed.password) throw new Error('配信元の形式を確認できませんでした。');
                    job.masterUrl = url;
                    sourceVideos.set(url, job.videoId);
                    if (sourceVideos.size > 20) sourceVideos.delete(sourceVideos.keys().next().value);
                    discovery(job, 'source_ready', { masterAvailable: true, systemMessageAvailable: messages.length > 0 });
                    return;
                }
                const video = document.querySelector('video');
                const logButton = [...document.querySelectorAll('button,[role="button"]')]
                    .find(element => visible(element) && (element.textContent || '').trim() === 'システムメッセージを表示');
                discovery(job, messages.length ? 'hls_url_missing' : video && video.readyState === 0
                    ? 'initialization_pending' : 'system_message_pending', { systemMessageAvailable: messages.length > 0 });
                // Existing DOM source is always tried first. Only restore upstream discovery controls.
                if (!openedSystem && !systemInitiallyOpen && logButton) {
                    guard(job); logButton.click(); openedSystem = true;
                } else if (!openedSettings && !settingsInitiallyOpen && !logButton && visible(settings)) {
                    guard(job); settings.click(); openedSettings = true;
                }
                await new Promise(resolve => setTimeout(resolve, 150));
            }
            discovery(job, job.sourceDiscovery.stage, { failed: true });
            throw new Error('音声の配信元を確認できませんでした。動画の再生状態を確認して再試行してください。');
        } finally {
            // Restore only UI opened by this preparation. Never click a save target/body.
            if (currentId() === job.videoId) {
                if (openedSystem && !systemInitiallyOpen) {
                    const panel = systemPanel();
                    const close = closeButton(panel);
                    if (close) close.click();
                    else if (panel instanceof HTMLDialogElement) panel.close();
                    for (let i = 0; i < 10 && systemPanel() && currentId() === job.videoId; i++) {
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                }
                if (openedSettings && !settingsInitiallyOpen) {
                    const panel = settingsPanel();
                    const close = closeButton(panel);
                    if (close) close.click();
                    else if (visible(panel) || settings?.getAttribute('aria-expanded') === 'true') settings?.click();
                    for (let i = 0; i < 10 && (visible(settingsPanel()) || settings?.getAttribute('aria-expanded') === 'true')
                        && currentId() === job.videoId; i++) {
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                }
                if (focusBefore?.isConnected && typeof focusBefore.focus === 'function') {
                    focusBefore.focus({ preventScroll: true });
                }
            }
            job.sourceDiscovery.uiRestored = (!openedSystem || !systemPanel() || Boolean(systemInitiallyOpen))
                && (!openedSettings || !visible(settingsPanel()) && settings?.getAttribute('aria-expanded') !== 'true');
            discovery(job, job.sourceDiscovery.stage, { uiRestored: job.sourceDiscovery.uiRestored });
            if (!job.sourceDiscovery.uiRestored && sameSource(job)) {
                throw new Error('配信元確認に使用したプレーヤー画面を閉じられませんでした。閉じてから再試行してください。');
            }
        }
    }

    return { visible, settingsPanel, systemPanel, panelWithTitle, closeButton, discover };
})();
