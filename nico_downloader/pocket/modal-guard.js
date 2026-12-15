// Shared modal focus trap, background inert lock, and restoration helper for editor dialogs.
globalThis.NicoPocketModalGuard = (() => {
    const DEFAULT_SHELL_EVENTS = Object.freeze([
        'click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'keydown', 'keyup', 'input', 'change', 'wheel'
    ]);
    const DEFAULT_DIALOG_EVENTS = Object.freeze([
        'click', 'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'keydown', 'keyup', 'input', 'change', 'wheel'
    ]);
    const DEFAULT_FOCUS_SELECTOR = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]';

    function create({
        dialog,
        shell,
        focusSelector = DEFAULT_FOCUS_SELECTOR,
        filterControl = null,
        shouldIgnoreKey = null,
        isActive = () => Boolean(dialog.open),
        focusFallback = null,
        shellEvents = DEFAULT_SHELL_EVENTS,
        dialogStopEvents = DEFAULT_DIALOG_EVENTS
    }) {
        let priorFocus = null;
        let priorOverflow = '';
        let priorAria = null;

        for (const name of shellEvents) {
            shell.addEventListener(name, event => {
                if (!dialog.open) return;
                event.preventDefault();
                event.stopImmediatePropagation();
            }, { capture: true, passive: false });
        }
        for (const name of dialogStopEvents) {
            dialog.addEventListener(name, event => event.stopPropagation());
        }
        dialog.addEventListener('keydown', event => {
            if (shouldIgnoreKey?.()) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                dialog.close();
                return;
            }
            if (event.key !== 'Tab') return;
            const rawControls = [...dialog.querySelectorAll(focusSelector)];
            const controls = filterControl ? rawControls.filter(filterControl) : rawControls;
            if (!controls.length) return;
            const first = controls[0];
            const last = controls.at(-1);
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
        document.addEventListener('focusin', event => {
            if (!isActive() || dialog.contains(event.target)) return;
            focusFallback?.()?.focus({ preventScroll: true });
        });

        function activate(initialFocus) {
            priorFocus = document.activeElement;
            priorOverflow = document.documentElement.style.overflow;
            priorAria = shell.getAttribute('aria-hidden');
            dialog.showModal();
            shell.inert = true;
            shell.setAttribute('aria-hidden', 'true');
            document.documentElement.style.overflow = 'hidden';
            initialFocus?.focus?.({ preventScroll: true });
        }

        function restore() {
            shell.inert = false;
            if (priorAria == null) shell.removeAttribute('aria-hidden');
            else shell.setAttribute('aria-hidden', priorAria);
            document.documentElement.style.overflow = priorOverflow || '';
            if (priorFocus?.isConnected && !priorFocus.disabled) {
                priorFocus.focus({ preventScroll: true });
            }
            priorFocus = null;
        }

        return { activate, restore };
    }

    return { create };
})();
