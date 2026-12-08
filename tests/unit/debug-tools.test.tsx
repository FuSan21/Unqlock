import { expect, test, vi } from 'vitest';
import { apiNames, byId, click, press, query, renderPopup, settle, type, type ApiName } from './harness';

// Toolbar popups run actions directly, under activeTab; the floating menu goes through the background and needs
// the page's site access first, which its controls ask for.
const cases: [ApiName, boolean][] = [['chrome', false], ['chrome', true], ['browser', false], ['browser', true]];

type Listener = (message: { type?: string }) => void;

test.each(cases)('home logging, site access, confirmation and tabs (%s, embedded %s)', async (apiName, embedded) => {
  let calls = 0;
  let granted = !embedded;
  const listeners: Listener[] = [];
  const prompts: unknown[] = [];
  const api = {
    storage:{ local:{ get:async () => ({}), set:async () => {} } },
    tabs:{ query:async () => [{ id:7, url:'https://example.test/app' }] },
    runtime:{ getManifest:() => ({ version:'1.0.0' }), onMessage:{ addListener:(fn: Listener) => { listeners.push(fn); }, removeListener:() => {} },
      sendMessage:async (message: { type: string; kind?: string; request?: { url: string } }) => {
        if (message.type === 'debug.execute') {
          calls++;
          expect(message.request!.url).toBe('https://example.test/app');
          return { ok:true, result:{ ok:true, message:'Done' } };
        }
        if (message.type === 'access.state') return { ok:true, unqork:true, domains:[], page:{ origin:'*://example.test/*', host:'example.test', granted } };
        if (message.type === 'prompt.open') { prompts.push(message); return { ok:true }; }
        if (message.type === 'environment.read') return { ok:true, config:{}, missingOrigins:[] };
        expect(message.type).toBe('floating.target');
        return { ok:true, tab:{ id:7, url:'https://example.test/app' } };
      } },
    scripting:{ executeScript:async (injection: { world: string; target: { tabId: number }; args: { url: string }[] }) => {
      calls++;
      expect(injection.world).toBe('MAIN');
      expect(injection.target.tabId).toBe(7);
      expect(injection.args[0].url).toBe('https://example.test/app');
      return [{ result:{ ok:true, message:'Done' } }];
    } }
  };
  await renderPopup(apiName, api, { url:'https://extension.test/popup.html', embedded });
  expect(byId('environment-summary').textContent).toMatch(/UNKNOWN · example\.test/);
  if (embedded) expect(byId('floating-close').hidden).toBe(false);
  const homeLog = byId('home-log');

  if (embedded) {
    // Without the page's access the home menu says so, and Log page data is unavailable with a tooltip; clicking
    // it asks, here in the prompt window, since this frame has no permissions API.
    expect(byId('access-summary').textContent).toBe('Unqlock needs access to example.test to work on this page.');
    const wrapper = homeLog.closest<HTMLElement>('.has-reason.activates')!;
    expect(wrapper.querySelector('[role="tooltip"]')!.textContent).toBe('Needs access to example.test. Click to allow.');
    click(wrapper); await settle();
    expect(prompts).toEqual([{ type:'prompt.open', kind:'page' }]);
    expect(calls).toBe(0);
    expect(query('#access-notice [role="status"]').textContent).toBe('Allow access in the Unqlock window.');

    // Debug tools shows the same in its header, and every action asks rather than runs.
    click(query('[aria-controls="quick-page"]')); await settle();
    expect(query('#quick-page .access-chip').textContent).toBe('No access to example.test');
    const log = query('[data-quick-action="log"]');
    expect(log.closest('.has-reason')).not.toBeNull();
    press('Enter', log.closest('.activates')!); await settle();
    expect(prompts).toHaveLength(2);

    // The browser grants it in the window; the background's broadcast updates the open menu at once.
    granted = true;
    for (const listener of listeners) listener({ type:'access.changed' });
    await settle();
    expect(document.querySelector('#quick-page .access-chip')).toBeNull();
    expect(log.closest('.has-reason')).toBeNull();
    click(query('#quick-page .page-back')); await settle();
    expect(document.getElementById('access-notice')).toBeNull();
    expect(homeLog.closest('.has-reason')).toBeNull();
  } else {
    expect(document.getElementById('access-notice')).toBeNull();
  }

  // Home logs directly once the page can be reached.
  click(homeLog); await settle();
  expect(calls).toBe(1);
  expect(byId('home-log-status').textContent).toBe('Done');
  expect(byId('quick-page').hidden).toBe(true);
  calls = 0;

  click(query('[aria-controls="quick-page"]')); await settle();
  expect(byId<HTMLFieldSetElement>('quick-controls').disabled).toBe(false);

  // Data changes ask first; editing a value withdraws the question.
  expect(byId('panel-inspect').hidden).toBe(false);
  click('tab-data');
  type('property-key', 'test');
  const button = query('[data-quick-action="set"]');
  click(button); await settle();
  expect(calls).toBe(0);
  expect(byId('debug-confirmation').hidden).toBe(false);
  click('cancel-action');
  expect(byId('debug-confirmation').hidden).toBe(true);
  click(button);
  type('property-value', '1');
  expect(byId('debug-confirmation').hidden).toBe(true);
  click(button);
  click('confirm-action'); await settle();
  expect(calls).toBe(1);
  expect(byId('debug-confirmation').hidden).toBe(true);
  expect(query('#panel-data .debug-feedback').textContent).toBe('Done');

  // Arrow keys move between tabs; Escape dismisses a pending confirmation before leaving.
  press('ArrowRight', byId('tab-data'));
  expect(byId('panel-execute').hidden).toBe(false);
  expect(document.activeElement?.id).toBe('tab-execute');
  type('component-key', 'run');
  click(query('[data-quick-action="trigger"]'));
  press('Escape');
  expect(byId('debug-confirmation').hidden).toBe(true);
  expect(byId('quick-page').hidden).toBe(false);
  click(query('#quick-page .page-back'));
  expect(byId('quick-page').hidden).toBe(true);
  expect(document.activeElement?.id).toBe('open-quick');
  // On the home menu of the floating launcher, Escape closes the menu.
  if (embedded) {
    press('Escape');
    expect(window.parent.postMessage).toHaveBeenCalledWith({ type:'unqlock.close' }, 'https://example.test');
  }
});

// The background's side of Detach dev overlay: it saves the option, refusing to turn it on while the browser
// withholds Unqork sites, and never gives that access back, since the manifest holds it.
function overlayBackground(state: { stored: Record<string, unknown>; unqork: boolean }) {
  return (message: { type: string; on?: boolean }) => {
    if (message.type === 'access.state') return { ok:true, unqork:state.unqork, domains:[], page:null };
    if (message.type === 'devOverlay.set') {
      if (message.on && !state.unqork) return { ok:true, on:false, needsAccess:true };
      state.stored.devOverlayDetach = message.on;
    }
    if (message.type.startsWith('devOverlay.')) return { ok:true, on:state.stored.devOverlayDetach === true && state.unqork };
    return { ok:true, config:{}, missingOrigins:[] };
  };
}

test.each(apiNames)('Detach dev overlay is a plain switch while Unqork sites are allowed (%s)', async apiName => {
  const state = { stored:{} as Record<string, unknown>, unqork:true };
  const requests: string[][] = [];
  const removed: unknown[] = [];
  const api = {
    storage:{ local:{ get:async () => ({}), set:async () => {} } },
    tabs:{ query:async () => [{ id:7, url:'https://example.test/app' }] },
    permissions:{ request:async ({ origins }: { origins: string[] }) => { requests.push(origins); return true; }, remove:async (value: unknown) => { removed.push(value); return true; } },
    runtime:{ getManifest:() => ({ version:'1.0.0' }), sendMessage:async (message: { type: string; on?: boolean }) => overlayBackground(state)(message) },
    scripting:{ executeScript:async () => [{ result:true }] }
  };
  await renderPopup(apiName, api);
  click(query('[aria-controls="quick-page"]')); await settle();
  const option = query<HTMLInputElement>('input[name="dev-overlay-detach"]');
  expect(option.checked).toBe(false);
  expect(option.closest('.has-reason')).toBeNull();

  click(option); await settle();
  expect(state.stored.devOverlayDetach).toBe(true);
  expect(option.checked).toBe(true);
  expect(byId('dev-overlay-status').textContent).toMatch(/^On\./);

  // Off saves only: no prompt on the way in, and nothing given back on the way out.
  click(option); await settle();
  expect(state.stored.devOverlayDetach).toBe(false);
  expect(option.checked).toBe(false);
  expect(requests).toEqual([]);
  expect(removed).toEqual([]);
});

test.each(apiNames)('Detach dev overlay asks for Unqork sites while the browser withholds them, then turns on (%s)', async apiName => {
  const state = { stored:{ devOverlayDetach:true } as Record<string, unknown>, unqork:false };
  const requests: string[][] = [];
  const messages: { type: string; then?: string }[] = [];
  let allow = false;
  const api = {
    storage:{ local:{ get:async () => ({}), set:async () => {} } },
    tabs:{ query:async () => [{ id:7, url:'https://example.test/app' }] },
    permissions:{ request:async ({ origins }: { origins: string[] }) => { requests.push(origins); if (allow) state.unqork = true; return allow; } },
    runtime:{ getManifest:() => ({ version:'1.0.0' }), sendMessage:async (message: { type: string; on?: boolean; then?: string }) => { messages.push(message); return overlayBackground(state)(message); } },
    scripting:{ executeScript:async () => [{ result:true }] }
  };
  await renderPopup(apiName, api);
  click(query('[aria-controls="quick-page"]')); await settle();
  const option = query<HTMLInputElement>('input[name="dev-overlay-detach"]');
  // Saved on, but it cannot run, so it shows off, unavailable with the reason.
  expect(option.checked).toBe(false);
  const wrapper = option.closest<HTMLElement>('.has-reason.activates')!;
  expect(wrapper.querySelector('[role="tooltip"]')!.textContent).toBe('Needs access to Unqork sites. Click to allow.');

  // Declining changes nothing.
  click(wrapper); await settle();
  expect(requests).toEqual([['https://*.unqork.io/*']]);
  expect(option.checked).toBe(false);
  expect(byId('dev-overlay-status').textContent).toBe('Access was not allowed, so it stays off.');

  // Allowing it asks the same way, tells the background what it was for, and turns the option on.
  allow = true;
  click(wrapper); await settle();
  expect(requests).toHaveLength(2);
  expect(messages.filter(message => message.type === 'access.intent')).toEqual([{ type:'access.intent', then:'detach' }, { type:'access.intent', then:'detach' }]);
  expect(option.checked).toBe(true);
  expect(option.closest('.has-reason')).toBeNull();
  expect(byId('dev-overlay-status').textContent).toMatch(/^On\./);
});

// The floating menu in Firefox asks in the prompt window, which finishes the request: it saves the option once
// the browser grants access, and the menu follows the broadcast and the storage change.
test('in Firefox, the floating menu turns Detach dev overlay on in the prompt window', async () => {
  const storage: ((changes: object, area: string) => void)[] = [];
  const runtime: Listener[] = [];
  const state = { stored:{} as Record<string, unknown>, unqork:false };
  const background = overlayBackground(state);
  const messages: { type: string; kind?: string; then?: string }[] = [];
  const api = {
    storage:{ local:{ get:async () => ({}), set:async () => {} }, onChanged:{ addListener:(fn: typeof storage[number]) => { storage.push(fn); }, removeListener:() => {} } },
    tabs:{ query:async () => [{ id:7, url:'https://org.unqork.io/app' }] },
    permissions:{ request:async () => { throw new Error('Not from a frame'); } },
    runtime:{ getBrowserInfo:async () => ({ name:'Firefox' }), getManifest:() => ({ version:'1.0.0' }),
      onMessage:{ addListener:(fn: Listener) => { runtime.push(fn); }, removeListener:() => {} },
      sendMessage:async (message: { type: string; kind?: string; on?: boolean }) => {
        messages.push(message);
        if (message.type === 'prompt.open') return { ok:true };
        if (message.type === 'floating.target') return { ok:true, tab:{ id:7, url:'https://org.unqork.io/app' } };
        return background(message);
      } },
    scripting:{ executeScript:async () => [{ result:true }] }
  };
  await renderPopup('browser', api, { embedded:true });
  click(query('[aria-controls="quick-page"]')); await settle();
  const option = query<HTMLInputElement>('input[name="dev-overlay-detach"]');
  click(option.closest('.activates')!); await settle();
  expect(messages.filter(message => message.type === 'prompt.open')).toEqual([{ type:'prompt.open', kind:'unqork', then:'detach' }]);
  expect(option.checked).toBe(false);
  expect(byId('dev-overlay-status').textContent).toBe('Allow access in the Unqlock window.');

  // The window grants access and saves the option; the menu follows.
  state.unqork = true;
  state.stored.devOverlayDetach = true;
  for (const listener of runtime) listener({ type:'access.changed' });
  for (const listener of storage) listener({ devOverlayDetach:{ newValue:true } }, 'local');
  await settle();
  expect(option.checked).toBe(true);
  expect(option.closest('.has-reason')).toBeNull();
  expect(byId('dev-overlay-status').textContent).toMatch(/^On\./);

  // Off from the menu saves only.
  click(option); await settle();
  expect(option.checked).toBe(false);
  expect(state.stored.devOverlayDetach).toBe(false);
  expect(messages.filter(message => message.type === 'prompt.open')).toHaveLength(1);
});

// The Unqlock SSE debugger switch shares the background's messages with Detach, naming its option.
test.each(apiNames)('Unqlock SSE debugger turns on and off on its own, beside Detach dev overlay (%s)', async apiName => {
  const stored: Record<string, unknown> = { devOverlayDetach:true };
  // What the popup saves directly, such as Use instead of Unqork's debugger.
  const local: Record<string, unknown> = {};
  let granted = true;
  const messages: { type: string; on?: boolean; option?: string }[] = [];
  const api = {
    storage:{ local:{ get:async (key: string) => (key in local ? { [key]:local[key] } : {}), set:async (values: Record<string, unknown>) => { Object.assign(local, values); } } },
    tabs:{ query:async () => [{ id:7, url:'https://example.test/app' }] },
    permissions:{ request:async () => granted },
    runtime:{ getManifest:() => ({ version:'1.0.0' }), sendMessage:async (message: { type: string; on?: boolean; option?: string }) => {
      messages.push(message);
      if (!message.type.startsWith('devOverlay.')) return { ok:true, config:{}, missingOrigins:[] };
      const key = message.option === 'debugger' ? 'sseDebugger' : 'devOverlayDetach';
      if (message.type === 'devOverlay.set') stored[key] = message.on;
      return { ok:true, on:stored[key] === true && granted };
    } },
    scripting:{ executeScript:async () => [{ result:true }] }
  };
  await renderPopup(apiName, api);
  click(query('[aria-controls="quick-page"]')); await settle();
  const detach = query<HTMLInputElement>('input[name="dev-overlay-detach"]');
  const option = query<HTMLInputElement>('input[name="sse-debugger"]');
  expect([detach.checked, option.checked]).toEqual([true, false]);
  // Each switch is described by the tooltip beside its name.
  const help = (input: HTMLInputElement) => byId(input.getAttribute('aria-describedby')!).textContent;
  expect([detach, option].map(help)).toEqual(['Opens Unqork’s debugger in its own window.', 'Runs a module and shows each step.']);
  expect(query('#quick-page .settings-heading').textContent).toBe('Unqork dev overlay');
  // Use instead of Unqork's debugger shows only while the debugger is on.
  expect(document.querySelector('input[name="sse-debugger-replace"]')).toBeNull();

  click(option); await settle();
  expect(stored).toEqual({ devOverlayDetach:true, sseDebugger:true });
  expect(option.checked).toBe(true);
  expect(byId('sse-debugger-status').textContent).toBe('On. The debugger button is in the dev overlay.');
  const replace = query<HTMLInputElement>('input[name="sse-debugger-replace"]');
  expect(replace.checked).toBe(false);
  expect(help(replace)).toMatch(/hides Unqork’s Shortcuts manager/);
  click(replace); await settle();
  expect(local.sseDebuggerReplace).toBe(true);
  expect(replace.checked).toBe(true);
  expect(messages.filter(message => message.type === 'devOverlay.set')).toEqual([{ type:'devOverlay.set', on:true, option:'debugger' }]);
  // Keep past runs is off by default; turning it off deletes the runs the debugger window saved, since that
  // window shares this page's localStorage.
  const keep = query<HTMLInputElement>('input[name="sse-debugger-keep-runs"]');
  expect(keep.checked).toBe(false);
  expect(help(keep)).toBe('Stores the last 10 runs, submission data included, in this browser for 30 days.');
  click(keep); await settle();
  expect([keep.checked, local.sseDebuggerKeepRuns]).toEqual([true, true]);
  localStorage.setItem('unqlock.sse.runs', '[]');
  click(keep); await settle();
  expect([keep.checked, local.sseDebuggerKeepRuns]).toEqual([false, false]);
  expect(localStorage.getItem('unqlock.sse.runs')).toBeNull();

  click(option); await settle();
  expect([detach.checked, option.checked]).toEqual([true, false]);
  expect(stored.sseDebugger).toBe(false);
  // Off hides the choice but keeps it for next time.
  expect(document.querySelector('input[name="sse-debugger-replace"]')).toBeNull();
  expect(document.querySelector('input[name="sse-debugger-keep-runs"]')).toBeNull();
  expect(local.sseDebuggerReplace).toBe(true);
  // Detach's own messages name no option, as before.
  expect(messages.filter(message => message.type === 'devOverlay.state' && !message.option)).not.toHaveLength(0);
});
