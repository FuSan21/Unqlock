import { defineContentScript } from 'wxt/utils/define-content-script';
import { inBuilder, moduleOf, moduleRoute, whenIde } from '@/lib/builder-route';
import { type Stored } from '@/lib/api';
import { frameScheduler } from '@/lib/frame';
import { watchLocal } from '@/lib/watch-storage';
import './style.css';
import * as Toolbar from '@/lib/toolbar-settings';
import * as Containers from '@/lib/canvas-containers';

export default defineContentScript({
  // Every unqork.io page, since Unqork's module search reaches the builder without a page load.
  matches: ['https://*.unqork.io/*'],
  runAt: 'document_idle',
  // Don't broadcast WXT's start-up message to the page's own message listeners.
  noScriptStartedPostMessage: true,
  main() {
    whenIde(() => {
      const toolbarSelector = '[role="toolbar"][aria-label="Editing toolbar"]';
      let settings = Toolbar.settings();
      let clicks: number[] = [];
      let stopped = false;
      let route = location.pathname;
      const { schedule } = frameScheduler(render);
      // Only an always-visible search, the containers button or an opening choice needs to watch the page;
      // Unqork's default costs nothing.
      const observer = new MutationObserver(schedule);
      // The module whose containers still wait for the opening choice, and until when it may apply. Rows keep
      // mounting for a moment after a module opens, so the choice applies again for a short while, until the
      // builder is used.
      let opening = '';
      let openingUntil = 0;
      const openingWindow = 2000;
      let expanding = false;
      function opened() {
        opening = settings.opened !== 'native' ? moduleRoute() : '';
        openingUntil = 0;
      }
      // Any press or key in the page is the builder being used, so the opening choice stops there.
      const used = (event: Event) => { if (event.isTrusted) opening = ''; };
      window.addEventListener('pointerdown', used, true);
      window.addEventListener('keydown', used, true);

      // While the field is always visible, Close search and Escape clear the text instead of closing it.
      // The native value setter bypasses React's value tracker, so the input event reaches its onChange.
      function clearSearch(input: HTMLInputElement) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles:true }));
      }
      function alwaysSearch(target: Element) {
        return settings.search === "always" && !stopped && inBuilder() && target.closest?.(toolbarSelector);
      }
      // Capture on window runs before React's listeners on its root, so Unqork never sees the close.
      window.addEventListener("click", event => {
        const close = (event.target as Element).closest?.('button[aria-label="Close search"]');
        if (!close || !alwaysSearch(close)) return;
        const input = close.closest('[data-slot="input-group"]')?.querySelector<HTMLInputElement>('input[aria-label="Search configuration"]');
        if (!input) return;
        event.preventDefault();
        event.stopPropagation();
        clearSearch(input);
        input.focus();
      }, true);
      window.addEventListener("keydown", event => {
        const input = event.target as HTMLInputElement;
        if (event.key !== "Escape" || event.isComposing || !input.matches?.('input[aria-label="Search configuration"]') || !alwaysSearch(input)) return;
        event.preventDefault();
        event.stopPropagation();
        // Escape on an empty field leaves it, as closing would have.
        if (input.value) clearSearch(input);
        else input.blur();
      }, true);

      // Unqork focuses the field it opens; give focus back to whatever had it, or to nothing.
      function restoreFocus(toolbar: Element, previous: Element | null) {
        const input = toolbar.querySelector<HTMLInputElement>('input[aria-label="Search configuration"]');
        if (!input || document.activeElement !== input || previous === input) return;
        if (previous && previous !== document.body && previous.isConnected) (previous as HTMLElement).focus({ preventScroll:true });
        else input.blur();
      }

      function openSearch(toolbar: Element, button: HTMLButtonElement) {
        const now = Date.now();
        clicks = clicks.filter(time => now - time < 2000);
        // A field that never opens must not turn into a click loop; fall back to Unqork's button
        // until the next module or settings change.
        if (clicks.length >= 6) { stopped = true; return; }
        clicks.push(now);
        const previous = document.activeElement;
        button.click();
        restoreFocus(toolbar, previous);
        // The field may take focus after it mounts; check once more on the next frame.
        requestAnimationFrame(() => restoreFocus(toolbar, previous));
      }

      function render() {
        if (route !== location.pathname) {
          // A different module is a module opening; other route changes inside it are not.
          if (moduleRoute() !== moduleOf(route)) opened();
          route = location.pathname;
          stopped = false;
          clicks = [];
        }
        if (!inBuilder()) { removeButtons(); return; }
        applyOpening();
        renderButtons();
        if (settings.search !== "always" || stopped) return;
        for (const toolbar of document.querySelectorAll(toolbarSelector)) {
          const button = toolbar.querySelector<HTMLButtonElement>('button[aria-label="Search configuration"]');
          if (button) openSearch(toolbar, button);
        }
      }

      // Applies the opening choice to the module's containers once they render, and to any that mount in the
      // moments after, unless the builder is used meanwhile.
      function applyOpening() {
        if (!opening || opening !== moduleRoute() || expanding) return;
        if (!Containers.rows().length) return;
        const now = Date.now();
        if (!openingUntil) {
          openingUntil = now + openingWindow;
          // Rows that mount later are seen by the observer; this looks once more as the window closes.
          setTimeout(schedule, openingWindow + 50);
        } else if (now > openingUntil) { opening = ''; return; }
        if (settings.opened === 'collapsed') Containers.collapseAll();
        else if (settings.opened === 'expanded') Containers.expandRendered();
      }

      // The containers button, before the search field or its button in each toolbar that has one.
      // Lucide's chevrons-down-up and chevrons-up-down.
      const icons = {
        collapse:['m7 20 5-5 5 5', 'm7 4 5 5 5-5'],
        expand:['m7 15 5 5 5-5', 'm7 9 5-5 5 5']
      };
      const svgNs = 'http://www.w3.org/2000/svg';
      function icon(kind: keyof typeof icons) {
        const svg = document.createElementNS(svgNs, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('data-icon', kind);
        for (const d of icons[kind]) {
          const path = document.createElementNS(svgNs, 'path');
          path.setAttribute('d', d);
          svg.append(path);
        }
        return svg;
      }
      function removeButtons() {
        document.querySelectorAll('[data-unqlock-containers]').forEach(button => button.remove());
      }
      function containersButton() {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-unqlock-containers', '');
        button.addEventListener('click', async () => {
          const action = Containers.next();
          // The press itself must not end an opening choice still being applied after it.
          opening = '';
          if (action === 'collapse') Containers.collapseAll();
          else if (action === 'expand') {
            expanding = true;
            try { await Containers.expandAll(); } finally { expanding = false; }
          }
          schedule();
        });
        return button;
      }
      function renderButtons() {
        if (settings.containers !== 'always') { removeButtons(); return; }
        const action = Containers.next();
        const label = action === 'expand' ? 'Expand all containers' : action === 'collapse' ? 'Collapse all containers' : 'No containers to collapse';
        const kind = action === 'expand' ? 'expand' : 'collapse';
        for (const toolbar of document.querySelectorAll(toolbarSelector)) {
          const control = toolbar.querySelector('input[aria-label="Search configuration"], button[aria-label="Search configuration"]');
          const search = control?.closest('[data-slot="input-group"]') || control;
          let button = toolbar.querySelector<HTMLButtonElement>('[data-unqlock-containers]');
          if (!search || search.parentElement !== toolbar) { button?.remove(); continue; }
          button ||= containersButton();
          // Every write is checked first, so the mutations this causes change nothing on the next pass.
          if (button.nextElementSibling !== search) toolbar.insertBefore(button, search);
          if (button.getAttribute('aria-label') !== label) { button.setAttribute('aria-label', label); button.title = label; }
          if (button.disabled !== !action) button.disabled = !action;
          if (button.querySelector('svg')?.getAttribute('data-icon') !== kind) {
            const text = document.createElement('span');
            text.textContent = kind === 'expand' ? 'Expand all' : 'Collapse all';
            button.replaceChildren(icon(kind), text);
          }
        }
      }

      let first = true;
      function apply(value?: Stored) {
        settings = Toolbar.settings(value);
        // The page loading into the builder is the first module opening; a later settings change is not.
        if (first) { first = false; opened(); }
        stopped = false;
        clicks = [];
        // canvas-toolbar-bridge.js runs in MAIN and reads this attribute to show the sort switches.
        document.documentElement.setAttribute("data-unqlock-sort-mode", settings.sort);
        // canvas-search-bridge.js, also in MAIN, lists the search's matches while this attribute is on.
        document.documentElement.toggleAttribute("data-unqlock-search-results", settings.results === "always");
        observer.disconnect();
        // aria-expanded follows a container opening or closing, for the button's label.
        if (settings.search === "always" || settings.containers === "always" || settings.opened !== "native") {
          observer.observe(document.body, { childList:true, subtree:true, ...(settings.containers === "always" ? { attributeFilter:["aria-expanded"] } : {}) });
        }
        schedule();
      }

      watchLocal(["canvasToolbar"], values => apply(values.canvasToolbar));
    });
  }
});
