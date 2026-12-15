import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript } from './helpers/load-script.mjs';

function createMockNode(name) {
    const listeners = new Map();
    const attrs = new Map();
    let focusedCount = 0;
    return {
        name,
        open: false,
        inert: false,
        disabled: false,
        isConnected: true,
        contained: new Set(),
        controls: [],
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        emit(type, event) {
            for (const fn of listeners.get(type) ?? []) fn(event);
        },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        removeAttribute(k) { attrs.delete(k); },
        showModal() { this.open = true; },
        close() { this.open = false; },
        contains(target) { return this === target || this.contained.has(target); },
        querySelectorAll() { return this.controls; },
        focus() { focusedCount += 1; },
        get focusedCount() { return focusedCount; },
    };
}

test('NicoPocketModalGuard manages activate/restore, blocks shell events, traps Tab/Escape, and contains focusin', () => {
    const docListeners = new Map();
    const triggerBtn = createMockNode('trigger');
    const firstCtrl = createMockNode('first');
    const lastCtrl = createMockNode('last');
    const shell = createMockNode('shell');
    const dialog = createMockNode('dialog');
    dialog.controls = [firstCtrl, lastCtrl];
    dialog.contained.add(firstCtrl);
    dialog.contained.add(lastCtrl);

    const document = {
        activeElement: triggerBtn,
        documentElement: { style: { overflow: 'auto' } },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        emit(type, event) {
            for (const fn of docListeners.get(type) ?? []) fn(event);
        },
    };

    const { exported } = loadScript('nico_downloader/pocket/modal-guard.js', {
        globals: { document },
        exportNames: ['NicoPocketModalGuard'],
    });

    const guard = exported.NicoPocketModalGuard.create({
        dialog,
        shell,
        focusFallback: () => firstCtrl,
    });

    guard.activate(firstCtrl);
    assert.equal(dialog.open, true);
    assert.equal(shell.inert, true);
    assert.equal(shell.getAttribute('aria-hidden'), 'true');
    assert.equal(document.documentElement.style.overflow, 'hidden');
    assert.equal(firstCtrl.focusedCount, 1);

    // Shell events are blocked while open
    let prevented = false;
    let stopped = false;
    shell.emit('click', {
        preventDefault() { prevented = true; },
        stopImmediatePropagation() { stopped = true; },
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);

    // Tab wraps from last to first and stops keydown propagation on dialog
    document.activeElement = lastCtrl;
    let tabPrevented = false;
    let tabStopped = false;
    dialog.emit('keydown', {
        key: 'Tab',
        shiftKey: false,
        preventDefault() { tabPrevented = true; },
        stopPropagation() { tabStopped = true; },
    });
    assert.equal(tabPrevented, true);
    assert.equal(tabStopped, true);
    assert.equal(firstCtrl.focusedCount, 2);

    // Empty controls list does not throw on Tab
    dialog.controls = [];
    dialog.emit('keydown', {
        key: 'Tab',
        shiftKey: false,
        preventDefault() {},
        stopPropagation() {},
    });

    // Focus escaping outside dialog returns to fallback
    document.emit('focusin', { target: shell });
    assert.equal(firstCtrl.focusedCount, 3);

    // Escape closes dialog
    let escPrevented = false;
    dialog.emit('keydown', {
        key: 'Escape',
        preventDefault() { escPrevented = true; },
        stopPropagation() {},
    });
    assert.equal(escPrevented, true);
    assert.equal(dialog.open, false);

    // Restore resets inert, aria-hidden, overflow, and prior focus
    guard.restore();
    assert.equal(shell.inert, false);
    assert.equal(shell.getAttribute('aria-hidden'), null);
    assert.equal(document.documentElement.style.overflow, 'auto');
    assert.equal(triggerBtn.focusedCount, 1);
});
