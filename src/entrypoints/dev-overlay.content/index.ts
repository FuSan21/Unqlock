import { defineContentScript } from 'wxt/utils/define-content-script';
import { api } from '@/lib/api';
import { detachedName, inIde, isDetached, whenIde } from '@/lib/builder-route';
import * as DevOverlay from '@/lib/dev-overlay';
import { send } from '@/lib/messages';
import * as SseDebugger from '@/lib/sse-debugger';
import { frameScheduler } from '@/lib/frame';
import { watchLocal } from '@/lib/watch-storage';
import './style.css';

const overlaySelector = '[data-testid="dev-overlay"]';
const minimizeSelector = 'button[aria-label="Minimize dev overlay"]';
const expandSelector = 'button[aria-label="Expand dev overlay"]';
const svgNs = 'http://www.w3.org/2000/svg';

// A lucide-style icon with the classes of Unqork's own, so it takes the same size and color.
function icon(like: Element | null, shapes: [string, Record<string, string>][]) {
  const svg = document.createElementNS(svgNs, 'svg');
  for (const [name, value] of Object.entries({ viewBox:'0 0 24 24', fill:'none', stroke:'currentColor', 'stroke-width':'2', 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true' })) svg.setAttribute(name, value);
  svg.setAttribute('class', like?.getAttribute('class') || '');
  for (const [tag, attributes] of shapes) {
    const shape = document.createElementNS(svgNs, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}

// A button before Unqork's Minimize button, or before another added one, styled like Minimize. The row
// spreads its children apart, so style.css pushes the first added button right, next to Minimize.
function button(minimize: HTMLButtonElement, attribute: string, label: string, shapes: [string, Record<string, string>][], action: () => void, before: Element = minimize) {
  const current = minimize.parentElement?.querySelector<HTMLButtonElement>(`:scope > [${attribute}]`);
  if (current?.nextElementSibling === before) return;
  const created = document.createElement('button');
  created.type = 'button';
  created.setAttribute(attribute, '');
  created.setAttribute('aria-label', label);
  created.title = label;
  created.className = minimize.className;
  created.append(icon(minimize.querySelector('svg'), shapes));
  created.addEventListener('click', action);
  current?.remove();
  before.before(created);
}

// The screen this page is on, without the taskbar or dock. availLeft and availTop place it among several
// screens; Firefox and Chrome have them, other engines may not.
function workArea() {
  const area = screen as Screen & { availLeft?: number; availTop?: number };
  return { left:area.availLeft ?? 0, top:area.availTop ?? 0, width:screen.availWidth, height:screen.availHeight };
}

// A short notice at the bottom of the page, for a button that could not do what it says. One at a time;
// it goes after eight seconds or on a click.
function notice(text: string) {
  document.querySelector('[data-unqlock-notice]')?.remove();
  const shown = document.createElement('div');
  shown.setAttribute('data-unqlock-notice', '');
  shown.setAttribute('role', 'alert');
  shown.textContent = text;
  const timer = setTimeout(() => shown.remove(), 8000);
  shown.addEventListener('click', () => { clearTimeout(timer); shown.remove(); });
  document.body.append(shown);
}

// Lucide's bug icon, for Open in Unqlock debugger.
const bug: [string, Record<string, string>][] = [
  ['path', { d:'m8 2 1.88 1.88' }], ['path', { d:'M14.12 3.88 16 2' }], ['path', { d:'M9 7.13v-1a3.003 3.003 0 1 1 6 0v1' }],
  ['path', { d:'M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6' }], ['path', { d:'M12 20v-9' }],
  ['path', { d:'M6.53 9C4.6 8.8 3 7.1 3 5' }], ['path', { d:'M6 13H2' }], ['path', { d:'M3 21c0-2.1 1.7-3.9 3.8-4' }],
  ['path', { d:'M20.97 5c0 2.1-1.6 3.8-3.5 4' }], ['path', { d:'M22 13h-4' }], ['path', { d:'M17.2 17c2.1.1 3.8 1.9 3.8 4' }]
];

export default defineContentScript({
  // Registered by the background on every unqork.io page, since Unqork's module search reaches the
  // builder without a page load, and only while Debug tools → Detach dev overlay or Unqlock SSE debugger
  // is on. It adds the button of each option that is on.
  registration: 'runtime',
  // Don't broadcast WXT's start-up message to the page's own message listeners.
  noScriptStartedPostMessage: true,
  main() {
    const root = document.documentElement;
    const stateAttribute = 'data-unqlock-dev-overlay';
    // Turning the option on also injects this into open builder tabs, which may already have it.
    if (root.hasAttribute(stateAttribute)) return;
    root.setAttribute(stateAttribute, isDetached() ? 'detached' : 'attached');
    let render = () => {};
    const { schedule } = frameScheduler(() => render());
    // Only changes in or around Unqork's drawer need a pass; the rest of the builder, such as streaming Build
    // Agent replies, changes on nearly every frame.
    const holdsOverlay = (node: Node) => node.nodeType === 1 && ((node as Element).matches(overlaySelector) || (node as Element).querySelector(overlaySelector) !== null);
    const observer = new MutationObserver(records => {
      if (records.some(record => (record.target.nodeType === 1 ? record.target as Element : record.target.parentElement)?.closest(overlaySelector)
        || [...record.addedNodes].some(holdsOverlay))) schedule();
    });
    // Set once the script stands down. A watch that starts later, when the route first reaches /ide/, does nothing.
    let stopped = false;
    const watch = (step: () => void, options: MutationObserverInit) => {
      if (stopped) return;
      render = step;
      observer.observe(document.documentElement, { childList:true, subtree:true, ...options });
      schedule();
    };
    // Which buttons to add. Turning an option off removes its button; with both off the script stands down,
    // and reloaded pages no longer get it at all.
    const options = { detach:false, debugger:false, replace:false };
    const remove = (selector: string) => document.querySelectorAll(selector).forEach(button => button.remove());
    // Use instead of Unqork's debugger: style.css hides the dev overlay while the root carries this, and
    // Server-Side Execute opens Unqlock's window. Not in a detached copy, which shows only the overlay.
    const replaceAttribute = 'data-unqlock-sse-replace';
    const replacing = () => options.debugger && options.replace && !isDetached();
    // A failure is shown on the page; swallowed, a click that opened nothing gave no clue why.
    const openDebugger = () => {
      send({ type:'sse.open', ...workArea() }, 'Unqlock could not open its SSE debugger.').catch((error: Error | undefined) => {
        // An update leaves this copy of the script cut off from the extension until the tab reloads.
        notice(/context invalidated/i.test(error?.message || '') ? 'Unqlock was updated. Reload this tab to open its SSE debugger.' : error?.message || 'Unqlock could not open its SSE debugger.');
      });
    };
    // Caught on the window in the capture phase, before React's root listener sees the click.
    function serverSideExecute(event: MouseEvent) {
      if (!replacing() || !inIde()) return;
      const trigger = (event.target as Element | null)?.closest?.('button');
      if (!trigger || trigger.closest(overlaySelector) || trigger.textContent?.trim() !== 'Server-Side Execute') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openDebugger();
    }
    window.addEventListener('click', serverSideExecute, true);
    function apply() {
      if (!options.detach) remove('[data-unqlock-detach], [data-unqlock-reattach]');
      if (!options.debugger) remove('[data-unqlock-debugger]');
      root.toggleAttribute(replaceAttribute, replacing());
      if (options.detach || options.debugger) { schedule(); return; }
      // Standing down: turning an option on again injects a fresh copy, which owns the root attribute.
      stopped = true;
      observer.disconnect();
      render = () => {};
      stopWatching();
      window.removeEventListener('click', serverSideExecute, true);
      root.removeAttribute(stateAttribute);
    }
    // Without storage the script waits, as it was injected or registered for an option that is on.
    const stopWatching = watchLocal([DevOverlay.key, SseDebugger.key, SseDebugger.replaceKey], values => {
      if (DevOverlay.key in values) options.detach = DevOverlay.enabled(values[DevOverlay.key]);
      if (SseDebugger.key in values) options.debugger = SseDebugger.enabled(values[SseDebugger.key]);
      if (SseDebugger.replaceKey in values) options.replace = SseDebugger.enabled(values[SseDebugger.replaceKey]);
      apply();
    }, () => {});

    // The popup is a full copy of the builder showing only the overlay, so dropdowns, editors and
    // Execute keep working as Unqork wrote them. Its debugger state is its own.
    if (isDetached()) {
      if (!inIde()) return;
      // The background places this window as it places the debugger's: maximized, or full screen beside a
      // full-screen builder, and restored if minimized. Where it cannot, the window fits itself to the work
      // area, since Firefox reads the opener's width and height as the content area and adds its frame.
      const area = workArea();
      const fit = () => {
        if (outerWidth > area.width + 8 || outerHeight > area.height + 8) {
          try { moveTo(area.left, area.top); resizeTo(area.width, area.height); } catch {}
        }
      };
      send({ type:'devOverlay.detached', ...area }, 'Unqlock could not place the detached window.').then(reply => { if (!reply.placed) fit(); }, fit);
      // Unqork saves the overlay as minimized when it is detached; open it here, a few times at most.
      let expands = 0;
      watch(() => {
        const overlay = document.querySelector(overlaySelector);
        if (overlay?.getAttribute('aria-hidden') === 'true' && expands < 3) {
          const expand = document.querySelector<HTMLButtonElement>(expandSelector);
          if (expand) { expands++; expand.click(); }
        }
        const minimize = document.querySelector<HTMLButtonElement>(minimizeSelector);
        // Closing the popup is what reattaches; the opener notices and expands its overlay.
        if (minimize && options.detach) button(minimize, 'data-unqlock-reattach', 'Reattach dev overlay', [
          ['rect', { width:'18', height:'18', x:'3', y:'3', rx:'2' }], ['path', { d:'M3 15h18' }], ['path', { d:'m9 10 3 3 3-3' }]
        ], () => window.close());
        if (!document.title.startsWith('Dev overlay · ')) document.title = 'Dev overlay · ' + document.title;
      }, { attributes:true, attributeFilter:['aria-hidden'] });
      return;
    }

    whenIde(() => {
      let popup: Window | null = null;
      let timer = 0;
      function detach() {
        const minimize = document.querySelector<HTMLButtonElement>(minimizeSelector);
        // A page cannot open a window maximized, so the popup covers the screen's work area instead.
        const { left, top, width, height } = workArea();
        // The same name reuses an open popup, which moves to this module.
        const opened = window.open(location.href, detachedName, `popup,left=${left},top=${top},width=${width},height=${height}`);
        if (!opened) {
          notice('The browser blocked the detached dev overlay window. Allow pop-ups for this site, then try again.');
          return;
        }
        opened.focus();
        popup = opened;
        minimize?.click();
        clearInterval(timer);
        timer = window.setInterval(() => {
          if (!popup?.closed) return;
          clearInterval(timer);
          popup = null;
          if (document.querySelector(overlaySelector)?.getAttribute('aria-hidden') === 'true') document.querySelector<HTMLButtonElement>(expandSelector)?.click();
        }, 1000);
      }
      watch(() => {
        const minimize = document.querySelector<HTMLButtonElement>(minimizeSelector);
        if (!minimize) return;
        if (options.detach) button(minimize, 'data-unqlock-detach', 'Detach dev overlay', [
          ['path', { d:'M15 3h6v6' }], ['path', { d:'M10 14 21 3' }], ['path', { d:'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]
        ], detach);
        // Order in the row: Open in Unqlock debugger, Detach, Minimize.
        if (options.debugger) button(minimize, 'data-unqlock-debugger', 'Open in Unqlock debugger', bug, openDebugger,
          minimize.parentElement?.querySelector(':scope > [data-unqlock-detach]') || minimize);
      }, {});
    });
  }
});
