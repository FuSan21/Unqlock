import { defineBackground } from 'wxt/utils/define-background';
import { api, type Stored } from '@/lib/api';
import * as Access from '@/lib/access';
import * as DevOverlay from '@/lib/dev-overlay';
import * as Environment from '@/lib/environment';
import { promptKinds, reply } from '@/lib/messages';
import { runQuickAction, type QuickRequest } from '@/lib/quick-actions';
import * as SseDebugger from '@/lib/sse-debugger';
import * as WhatsNew from '@/lib/whats-new';

export default defineBackground(() => {
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }
  async function readConfig() {
    return Environment.settings((await api.storage.local.get('environment')).environment);
  }
  // The saved custom domains, split by whether the browser has granted each one.
  async function customAccess(config: Environment.EnvironmentSettings) {
    const origins = Environment.customOrigins(config);
    const granted = await Promise.all(origins.map(origin => api.permissions.contains({ origins:[origin] })));
    return { permitted:origins.filter((_, index) => granted[index]), missing:origins.filter((_, index) => !granted[index]) };
  }
  // Registers the badge for the granted custom domains and returns the access each domain has.
  async function syncScripts(config: Environment.EnvironmentSettings) {
    const { permitted, missing } = await customAccess(config);
    const id = 'unqlock-custom-environments';
    const existing = await api.scripting.getRegisteredContentScripts({ ids:[id] });
    if (!permitted.length) {
      if (existing.length) await api.scripting.unregisterContentScripts({ ids:[id] });
    } else {
      const script = { id, matches:permitted.sort(), js:['content-scripts/environment-badge.js'], runAt:'document_idle' as const, persistAcrossSessions:true };
      if (existing.length) await api.scripting.updateContentScripts([script]);
      else await api.scripting.registerContentScripts([script]);
    }
    return { permitted, missing };
  }
  // The dev overlay's scripts exist only while Detach dev overlay or the Unqlock SSE debugger is on and the browser
  // grants Unqork sites, which it may withhold although the manifest asks for it. Turning one on also adds its button to builder tabs already open; the guard, which
  // only Detach needs, can only take effect from their next load.
  const overlayOptions = async () => {
    const stored = await api.storage.local.get([DevOverlay.key, SseDebugger.key]);
    return { detach:DevOverlay.enabled(stored[DevOverlay.key]), debugger:SseDebugger.enabled(stored[SseDebugger.key]) };
  };
  // `turnedOn` names an option just turned on. Its button is injected into open tabs only when the other option
  // was off: otherwise the script is already running there, follows the option itself, and injecting again
  // would only stack another copy of its stylesheet.
  async function syncOverlay(turnedOn?: 'detach' | 'debugger') {
    const granted = await api.permissions.contains({ origins:DevOverlay.matches });
    const options = await overlayOptions();
    const wanted = granted ? DevOverlay.needed(options.detach, options.debugger) : [];
    const ids = DevOverlay.scripts.map(script => script.id);
    const existing = (await api.scripting.getRegisteredContentScripts({ ids })).map(script => script.id);
    const extra = existing.filter(id => !wanted.some(script => script.id === id));
    if (extra.length) await api.scripting.unregisterContentScripts({ ids:extra });
    const missing = wanted.filter(script => !existing.includes(script.id));
    if (missing.length) await api.scripting.registerContentScripts(missing);
    // Persisted registrations keep their definition across updates, so refresh the ones kept.
    const kept = wanted.filter(script => existing.includes(script.id));
    if (kept.length) await api.scripting.updateContentScripts(kept);
    if (!turnedOn || !wanted.length || options[turnedOn === 'detach' ? 'debugger' : 'detach']) return;
    for (const tab of await api.tabs.query({ url:'https://*.unqork.io/*' })) {
      if (tab.id === undefined) continue;
      api.scripting.insertCSS({ target:{ tabId:tab.id }, files:['/content-scripts/dev-overlay.css'] }).catch(() => {});
      api.scripting.executeScript({ target:{ tabId:tab.id }, files:['/content-scripts/dev-overlay.js'] }).catch(() => {});
    }
  }
  async function observe(host: string) {
    const before = await readConfig();
    const config = Environment.discover(before, host);
    if (JSON.stringify(before) !== JSON.stringify(config)) await api.storage.local.set({ environment:config });
    return config;
  }
  // Reading a tab's URL needs host access the badge never requests, so the page in it
  // reports its own address. sender.url comes from the browser, not from page content.
  const sourceKey = (tabId: number) => 'floating.source.' + tabId;
  async function rememberSource(tabId: number, url: string) {
    await api.storage.session.set({ [sourceKey(tabId)]:url });
  }
  async function resolveSource(tabId: number): Promise<string> {
    const live: { url?: string } | undefined = await api.tabs.sendMessage(tabId, { type:'floating.source' }, { frameId:0 }).catch(() => undefined);
    if (live?.url) { await rememberSource(tabId, live.url); return live.url; }
    const key = sourceKey(tabId);
    const stored = (await api.storage.session.get(key))[key];
    return (stored as string | undefined) || (await api.tabs.get(tabId)).url!;
  }
  // The prompt window asks for access or picks a settings file where a popup cannot (src/lib/access.ts).
  const fromPage = (sender: { url?: string }, file: '/popup.html' | typeof Access.page | typeof SseDebugger.page) => sender.url?.split('?')[0] === api.runtime.getURL(file);
  // The address of the top frame that sent a message, from the browser rather than the page, when it is a web
  // page using one of `protocols`.
  function topPage(sender: { url?: string; frameId?: number }, protocols = ['https:']) {
    if (!sender.url || sender.frameId !== 0) return null;
    try {
      const url = new URL(sender.url);
      return protocols.includes(url.protocol) ? url : null;
    } catch { return null; }
  }
  const onUnqork = (url: URL | null) => url !== null && Access.onUnqork(url.hostname);
  async function openPrompt(kind: Access.AccessKind | 'import', tabId?: number, then?: Access.AfterGrant) {
    const query = new URLSearchParams({ kind, ...(tabId === undefined ? {} : { tab:String(tabId) }), ...(then ? { then } : {}) });
    await api.windows.create({ url:api.runtime.getURL(Access.page) + '?' + query, type:'popup', ...Access.sizes[kind === 'import' ? 'import' : 'access'] });
  }
  // A configured web page in a tab, read through the page itself since host access may be missing.
  async function configuredPage(tabId: number) {
    await api.tabs.get(tabId);
    const href = await resolveSource(tabId);
    const url = new URL(href);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Unsupported page.');
    const config = await readConfig();
    if (!Access.onUnqork(url.hostname) && !config.groups.some(group => group.domains.some(domain => domain.hostname === url.hostname))) throw new Error('Page is not configured.');
    return { href, url, config };
  }
  // What each kind of request asks for: Unqork sites, the page a floating menu is on, or the saved custom domains
  // not yet granted.
  async function accessOrigins(kind: Access.AccessKind, tabId?: number) {
    if (kind === 'unqork') return [Access.unqork];
    if (kind === 'page') {
      if (tabId === undefined) throw new Error('Site access needs a page.');
      return [Access.originFor((await configuredPage(tabId)).href)];
    }
    return (await customAccess(await readConfig())).missing;
  }
  const granted = (origins: string[]) => origins.length ? api.permissions.contains({ origins }) : Promise.resolve(true);

  // The access Unqlock holds, and the access the page at `href` needs when Unqlock serves it.
  async function accessState(href?: string): Promise<Access.AccessState> {
    const config = await readConfig();
    const { permitted, missing } = await customAccess(config);
    const unqork = await granted([Access.unqork]);
    let page: Access.AccessState['page'] = null;
    try {
      const url = new URL(href!);
      const served = ['https:', 'http:'].includes(url.protocol) && (Access.onUnqork(url.hostname) || config.groups.some(group => group.domains.some(domain => domain.hostname === url.hostname)));
      if (served) {
        const origin = Access.originFor(url.href);
        page = { origin, host:url.hostname, granted:origin === Access.unqork ? unqork : permitted.includes(origin) || await granted([origin]) };
      }
    } catch { /* No page, or not a web page. */ }
    return {
      unqork,
      domains:[...permitted.map(origin => ({ origin, granted:true })), ...missing.map(origin => ({ origin, granted:false }))].sort((a, b) => a.origin.localeCompare(b.origin)),
      page
    };
  }

  // Turns on the option a grant was asked for, once the browser holds Unqork sites. A Firefox toolbar popup has
  // closed by the time its prompt is answered, and the prompt window closes itself, so the background does it.
  const intentsKey = 'access.intents';
  const intentLife = 60e3;
  async function afterGrant(then?: Access.AfterGrant) {
    if (!then || !await granted([Access.unqork])) return;
    await serial(() => api.storage.local.set({ [then === 'detach' ? DevOverlay.key : SseDebugger.key]:true }));
  }
  async function finishIntents() {
    const stored = ((await api.storage.session.get(intentsKey))[intentsKey] || []) as { then: Access.AfterGrant; at: number }[];
    if (!stored.length) return;
    await api.storage.session.remove(intentsKey);
    for (const intent of stored) if (Date.now() - intent.at < intentLife) await afterGrant(intent.then);
  }
  // Badges on custom domains just granted show in their open tabs at once.
  async function injectBadges() {
    const { permitted } = await customAccess(await readConfig());
    if (permitted.length) for (const tab of await api.tabs.query({ url:permitted })) {
      if (tab.id !== undefined) api.scripting.executeScript({ target:{ tabId:tab.id }, files:['/content-scripts/environment-badge.js'] }).catch(() => {});
    }
  }
  // Where Chrome can show it (133 and later), a tab on a site Unqlock lacks access to gets Chrome's own request in
  // the toolbar, so access can be allowed before the popup is ever opened. Chrome shows a request only on pages
  // matching its pattern, and drops it once the access is granted or the tab leaves the site.
  type HostRequests = { addHostAccessRequest?: (request: { tabId: number; pattern: string }) => Promise<void>; removeHostAccessRequest?: (request: { tabId: number; pattern: string }) => Promise<void> };
  const hostRequests = api.permissions as unknown as HostRequests;
  async function requestHosts(tabId?: number) {
    if (!hostRequests.addHostAccessRequest) return;
    const { missing } = await customAccess(await readConfig());
    const patterns = [...(await granted([Access.unqork]) ? [] : [Access.unqork]), ...missing];
    const tabs = tabId === undefined ? (await api.tabs.query({})).map(tab => tab.id) : [tabId];
    for (const id of tabs) {
      if (id === undefined) continue;
      for (const pattern of patterns) await hostRequests.addHostAccessRequest({ tabId:id, pattern }).catch(() => {});
    }
  }
  // Every extension page that shows access hears of a change at once: popups, floating menus, the prompt window and
  // the debugger window. No page listening is not an error.
  const accessChanged = () => api.runtime.sendMessage({ type:'access.changed' }).catch(() => {});
  api.tabs.onRemoved.addListener(tabId => api.storage.session.remove(sourceKey(tabId)).catch(() => {}));
  // A tab that loads another page no longer holds the page its badge reported, so a site it moves on to cannot
  // frame the menu as if it were that page. The badge reports again when the menu next opens there.
  api.tabs.onUpdated?.addListener((tabId, change) => {
    if (change.status === 'loading') api.storage.session.remove(sourceKey(tabId)).catch(() => {});
    if (change.status === 'complete') requestHosts(tabId).catch(() => {});
  });
  // Window placement shared by the Unqlock SSE debugger, which the background creates, and a detached dev
  // overlay, which the builder page opens itself under a window name and reports once loaded. Both cover the
  // screen. From a full-screen builder they go full screen too, since macOS gives a full-screen window its own
  // Space and a normal window opened from it lands on another one, out of sight. Otherwise a window is first put
  // at bounds known to be visible and only then maximized: Chrome cannot maximize on macOS, where its window layer
  // leaves the state unimplemented, so a popup created maximized was accepted without an error and could open
  // out of sight; maximizing a window that is already on screen at worst leaves it a little short of the screen.
  // The bounds are the builder window's own, which the windows API reports in the coordinates it places windows
  // in, then the work area the page reported, then a fixed size; Chrome refuses bounds mostly off screen, so
  // each is tried in turn.
  type Bounds = { width: number; height: number; left?: number; top?: number };
  async function plan(screen: Record<string, unknown>, sourceWindow?: number, size?: Bounds) {
    const number = (value: unknown, minimum: number) => typeof value === 'number' && Number.isFinite(value) && value >= minimum ? Math.round(value) : undefined;
    const source = sourceWindow === undefined ? undefined : await api.windows.get(sourceWindow).catch(() => undefined);
    const bounds: Bounds[] = [];
    const own = { width:number(source?.width, 480), height:number(source?.height, 480), left:number(source?.left, -100000), top:number(source?.top, -100000) };
    if (source?.state !== 'minimized' && own.width !== undefined && own.height !== undefined && own.left !== undefined && own.top !== undefined) bounds.push(own as Bounds);
    const width = number(screen.width, 480), height = number(screen.height, 480);
    const left = number(screen.left, -100000), top = number(screen.top, -100000);
    if (width !== undefined && height !== undefined) bounds.push({ width, height, ...(left !== undefined ? { left } : {}), ...(top !== undefined ? { top } : {}) });
    if (size) bounds.push(size);
    return { fullscreen:source?.state === 'fullscreen', bounds };
  }
  type Plan = Awaited<ReturnType<typeof plan>>;
  // Places an open window by the plan and focuses it. False when the browser refused every step.
  async function cover(windowId: number, placement: Plan) {
    if (placement.fullscreen) {
      try { await api.windows.update(windowId, { state:'fullscreen', focused:true }); return true; } catch {}
    }
    let placed = false;
    for (const bounds of placement.bounds) {
      try { await api.windows.update(windowId, { ...bounds, focused:true }); placed = true; break; } catch {}
    }
    try { await api.windows.update(windowId, { state:'maximized', focused:true }); placed = true; } catch {}
    return placed;
  }
  // Brings a window forward. Focus alone leaves a minimized window in the Dock or taskbar, so a click would seem
  // to do nothing: it is restored and placed as a new one would be. A window on screen keeps the size the user
  // gave it. False when the window is gone.
  async function raise(windowId: number, placement: () => Promise<Plan>) {
    try {
      const current = await api.windows.get(windowId);
      if (current.state !== 'minimized') await api.windows.update(windowId, { focused:true });
      else {
        await api.windows.update(windowId, { state:'normal' });
        await cover(windowId, await placement());
        await api.windows.update(windowId, { focused:true });
      }
      return true;
    } catch { return false; }
  }
  // Session-stored window IDs, read and written through the background's queue, so two at once lose nothing.
  const readSession = async <T>(key: string, fallback: T) => ((await api.storage.session.get(key))[key] ?? fallback) as T;

  // One debugger window per builder tab: a second click focuses it and moves it to the tab's module.
  const debuggerWindows = 'sse.windows';
  const readWindows = () => readSession<Record<string, number>>(debuggerWindows, {});
  async function openDebugger(tabId: number, screen: Record<string, unknown>, sourceWindow?: number) {
    const existing = (await readWindows())[tabId];
    const placement = () => plan(screen, sourceWindow, SseDebugger.size);
    if (existing !== undefined && await raise(existing, placement)) {
      // The window stays on its module as the tab moves; asking again brings it to the tab's.
      try { await api.runtime.sendMessage({ type:'sse.follow', tab:tabId }); } catch {}
      return;
    }
    const url = api.runtime.getURL(SseDebugger.page) + '?tab=' + tabId;
    // Where full screen and every size are refused, a plain popup.
    const { fullscreen, bounds } = await placement();
    const attempts: Parameters<typeof api.windows.create>[0][] = [...(fullscreen ? [{ state:'fullscreen' as const }] : []), ...bounds, {}];
    let created: { id?: number; state?: string } | undefined;
    let failure: unknown;
    for (const attempt of attempts) {
      try { created = await api.windows.create({ url, type:'popup', ...attempt }); break; } catch (error) { failure = error; }
    }
    if (!created) throw new Error('The browser would not open the Unqlock SSE debugger window: ' + ((failure as Error)?.message || 'unknown error') + '.');
    if (created.id !== undefined && created.state !== 'fullscreen') await api.windows.update(created.id, { state:'maximized', focused:true }).catch(() => {});
    if (created.id !== undefined) await api.storage.session.set({ [debuggerWindows]:{ ...await readWindows(), [tabId]:created.id } });
  }

  // A detached dev overlay's window is placed the first time it loads; a later load, as Detach moves it to
  // another module, only raises it, so a window the user has since resized keeps its size.
  const detachedWindows = 'devOverlay.windows';
  async function placeDetached(windowId: number, openerTab: number | undefined, screen: Record<string, unknown>) {
    const placed = await readSession<number[]>(detachedWindows, []);
    const placement = async () => {
      const opener = openerTab === undefined ? undefined : await api.tabs.get(openerTab).catch(() => undefined);
      return plan(screen, opener?.windowId);
    };
    if (placed.includes(windowId)) return raise(windowId, placement);
    if (!await cover(windowId, await placement())) return false;
    await api.storage.session.set({ [detachedWindows]:[...placed, windowId] });
    return true;
  }
  api.windows?.onRemoved?.addListener(windowId => {
    serial(async () => {
      const windows = await readWindows();
      const kept = Object.fromEntries(Object.entries(windows).filter(([, id]) => id !== windowId));
      if (Object.keys(kept).length !== Object.keys(windows).length) await api.storage.session.set({ [debuggerWindows]:kept });
      const detached = await readSession<number[]>(detachedWindows, []);
      if (detached.includes(windowId)) await api.storage.session.set({ [detachedWindows]:detached.filter(id => id !== windowId) });
    }).catch(() => {});
  });
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'prompt.open') {
      if (!fromPage(sender, '/popup.html') || !(promptKinds as readonly unknown[]).includes(message.kind)) return;
      const then = (Access.afterGrants as readonly unknown[]).includes(message.then) ? message.then as Access.AfterGrant : undefined;
      // A floating menu's page is its own tab, as the browser reports it.
      const tabId = sender.frameId ? sender.tab?.id : undefined;
      if (message.kind === 'page' && tabId === undefined) return;
      return reply(respond, (async () => {
        if (message.kind !== 'import' && await granted(await accessOrigins(message.kind, tabId))) {
          await afterGrant(then);
          return { ok:true, granted:true };
        }
        await openPrompt(message.kind, tabId, then);
        return { ok:true, granted:false };
      })());
    }
    // What access Unqlock holds, for every extension page that shows it. A floating menu's page is its own tab.
    if (message?.type === 'access.state') {
      if (!fromPage(sender, '/popup.html') && !fromPage(sender, Access.page) && !fromPage(sender, SseDebugger.page)) return;
      return reply(respond, (async () => {
        const href = sender.frameId && sender.tab?.id !== undefined ? await resolveSource(sender.tab.id).catch(() => undefined) : message.url;
        return { ok:true, ...await accessState(typeof href === 'string' ? href : undefined) };
      })());
    }
    if (message?.type === 'access.intent') {
      if (!fromPage(sender, '/popup.html') || !(Access.afterGrants as readonly unknown[]).includes(message.then)) return;
      return reply(respond, serial(async () => {
        const stored = ((await api.storage.session.get(intentsKey))[intentsKey] || []) as unknown[];
        await api.storage.session.set({ [intentsKey]:[...stored, { then:message.then, at:Date.now() }] });
        return { ok:true };
      }));
    }
    // Removes a custom domain's access, from Site access. Unqork sites is the manifest's own and stays.
    if (message?.type === 'access.remove') {
      if (!fromPage(sender, '/popup.html') || typeof message.origin !== 'string' || message.origin === Access.unqork) return;
      return reply(respond, (async () => {
        const { permitted } = await customAccess(await readConfig());
        if (!permitted.includes(message.origin)) throw new Error('Unqlock has no access to that domain.');
        await api.permissions.remove({ origins:[message.origin] });
        return { ok:true };
      })());
    }
    // Detach dev overlay and the Unqlock SSE debugger are read and changed here, since a floating menu
    // frame may have no permissions API. Both need Unqork sites, which the manifest holds but a browser may
    // withhold. The prompt window sets them too, when it imports a file holding Debug tools.
    if (message?.type === 'devOverlay.state' || message?.type === 'devOverlay.set') {
      if (!fromPage(sender, '/popup.html') && !fromPage(sender, Access.page)) return;
      const key = message.option === 'debugger' ? SseDebugger.key : DevOverlay.key;
      return reply(respond, serial(async () => {
        const allowed = await granted(DevOverlay.matches);
        if (message.type === 'devOverlay.set') {
          // Turning on needs the access; the popup asks for it, directly or in the prompt window.
          if (message.on === true && !allowed) return { ok:true, on:false, needsAccess:true };
          await api.storage.local.set({ [key]:message.on === true });
        }
        const on = (await api.storage.local.get(key))[key] === true;
        return { ok:true, on:on && allowed };
      }));
    }
    // Open in Unqlock debugger, from the button on Unqork's dev overlay in a builder tab.
    if (message?.type === 'sse.open') {
      if (!sender.tab?.id || !onUnqork(topPage(sender))) return;
      return reply(respond, (async () => {
        if (!(await overlayOptions()).debugger) throw new Error('The Unqlock SSE debugger is off.');
        await serial(() => openDebugger(sender.tab!.id!, { width:message.width, height:message.height, left:message.left, top:message.top }, sender.tab!.windowId));
        return { ok:true };
      })());
    }
    // A detached dev overlay, once loaded, asks for its own window to be placed as the debugger's is. Only the
    // sender's own window is touched; it answers placed:false where the browser refused, and the page fits itself.
    if (message?.type === 'devOverlay.detached') {
      if (sender.tab?.windowId === undefined || !onUnqork(topPage(sender))) return;
      return reply(respond, (async () => {
        if (!(await overlayOptions()).detach) throw new Error('Detach dev overlay is off.');
        const { windowId, openerTabId } = sender.tab!;
        return { ok:true, placed:await serial(() => placeDetached(windowId!, openerTabId, { width:message.width, height:message.height, left:message.left, top:message.top })) };
      })());
    }
    if (message?.type === 'prompt.describe' || message?.type === 'prompt.granted') {
      if (!fromPage(sender, Access.page) || !Access.isAccessKind(message.kind)) return;
      const tabId = message.tab === undefined ? undefined : Number(message.tab);
      if (tabId !== undefined && (!Number.isInteger(tabId) || tabId <= 0)) return;
      return reply(respond, (async () => {
        if (message.type === 'prompt.describe') {
          const origins = await accessOrigins(message.kind, tabId);
          const host = message.kind === 'page' ? Access.originLabel(origins[0]) : undefined;
          return { ok:true, origins, host };
        }
        // Only a grant the browser holds finishes the request.
        const missing = message.kind === 'domains' ? (await accessOrigins('domains')).length > 0 : !await granted(await accessOrigins(message.kind, tabId));
        if (missing) throw new Error('Site access was not granted.');
        await afterGrant((Access.afterGrants as readonly unknown[]).includes(message.then) ? message.then : undefined);
        return { ok:true };
      })());
    }
    if (message?.type === 'floating.open') {
      if (!sender.tab?.id || !topPage(sender, ['https:', 'http:'])) return;
      return reply(respond, (async () => {
        await rememberSource(sender.tab!.id!, sender.url!);
        return { ok:true };
      })());
    }
    if (['floating.target', 'debug.execute'].includes(message?.type)) {
      // Only the floating menu's frame asks: its tab is the page it acts on, as the browser reports it.
      if (!fromPage(sender, '/popup.html') || !sender.frameId) return;
      const tabId = sender.tab?.id;
      if (typeof tabId !== 'number' || !Number.isInteger(tabId) || tabId <= 0) return;
      return reply(respond, (async () => {
        const { href, config } = await configuredPage(tabId);
        const tab = { id:tabId, url:href };
        if (message.type === 'floating.target') return { ok:true, tab };
        const request: QuickRequest | undefined = message.request;
        if (!request || request.url !== href) throw new Error('Page changed. Reopen Debug tools and try again.');
        const current = Environment.detect(href, config);
        const refusal = request.action === 'log' ? null : Environment.productionRefusal(href, config, request.productionConfirmed === true);
        if (refusal) throw new Error(refusal === 'blocked' ? 'Production actions are disabled.' : 'Review and confirm the production action again.');
        const results = await api.scripting.executeScript({
          target:{ tabId }, world:'MAIN', func:runQuickAction,
          args:[{ ...request, production:current.kind === 'production', blockProduction:config.blockProduction }]
        });
        return { ok:true, result:results[0]?.result };
      })());
    }
    if (message?.type === 'environment.observe') {
      const url = topPage(sender);
      if (!url || !onUnqork(url)) return;
      serial(() => observe(url.hostname)).then(config => respond({ ok:true, config }), () => respond({ ok:false }));
      return true;
    }
    // Configuration messages must come from the extension, never a website content script. The prompt
    // window imports settings files.
    if (!fromPage(sender, '/popup.html') && !fromPage(sender, Access.page)) return;
    if (!['environment.save', 'environment.sync', 'environment.read'].includes(message?.type)) return;
    return reply(respond, serial(async () => {
      let config = await readConfig();
      if (message.type === 'environment.save') {
        // An import replaces every group and preference at once.
        if (message.replace) config = Environment.settings(message.replace);
        if (message.deleteId) config.groups = config.groups.filter(group => group.id !== message.deleteId);
        if (message.group) {
          const index = config.groups.findIndex(group => group.id === message.group.id);
          if (index < 0) config.groups.push(message.group);
          else config.groups[index] = message.group;
        }
        config = Environment.settings({ ...config, ...message.preferences, groups:config.groups });
        await api.storage.local.set({ environment:config });
      }
      const { missing } = await syncScripts(config);
      return { ok:true, config, missingOrigins:missing };
    }));
  });
  // The toolbar shows NEW after an update that brings a minor or major release the user has not read.
  // Versions before What's new stored nothing, so their previousVersion is where the notes start.
  const badge = (on: boolean) => Promise.all([
    api.action.setBadgeText({ text:on ? 'NEW' : '' }),
    api.action.setBadgeBackgroundColor({ color:'#6d28d9' })
  ]).catch(() => {});
  const showBadge = () => api.storage.local.get(WhatsNew.key).then(stored => badge(WhatsNew.state(stored[WhatsNew.key]).badge)).catch(() => {});
  async function installed(reason: string, previousVersion?: string) {
    try {
      const current = api.runtime.getManifest().version;
      const stored = WhatsNew.state((await api.storage.local.get(WhatsNew.key))[WhatsNew.key]);
      if (reason === 'install') await api.storage.local.set({ [WhatsNew.key]:{ seen:current, badge:false } });
      else if (reason === 'update') {
        const seen = stored.seen || previousVersion || current;
        await api.storage.local.set({ [WhatsNew.key]:{ seen, badge:stored.badge || WhatsNew.notify(seen, current) } });
      }
    } catch {}
    return showBadge();
  }
  // Persistent registrations survive reloads. Reconcile on grants, revocations and startup.
  const sync = () => serial(async () => syncScripts(await readConfig())).catch(() => {});
  const syncDevOverlay = (turnedOn?: 'detach' | 'debugger') => serial(() => syncOverlay(turnedOn)).catch(() => {});
  // The dev overlay's scripts follow Unqork sites too. Grants made anywhere, in the browser's settings included,
  // finish what they were asked for and reach every open page.
  const changed = async (added: boolean) => {
    await Promise.all([sync(), syncDevOverlay()]);
    if (added) await Promise.all([finishIntents(), injectBadges()]).catch(() => {});
    requestHosts().catch(() => {});
    accessChanged();
  };
  api.permissions.onAdded.addListener(() => { changed(true); });
  api.permissions.onRemoved.addListener(() => { changed(false); });
  api.runtime.onStartup.addListener(() => { sync(); syncDevOverlay(); showBadge(); requestHosts().catch(() => {}); });
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || (!changes[DevOverlay.key] && !changes[SseDebugger.key])) return;
    syncDevOverlay(changes[DevOverlay.key]?.newValue === true ? 'detach' : changes[SseDebugger.key]?.newValue === true ? 'debugger' : undefined);
  });
  api.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
    installed(reason, previousVersion);
    sync();
    syncDevOverlay();
    requestHosts().catch(() => {});
    // Existing Unqork tabs are discovered on installation, without reading page contents.
    api.tabs.query({ url:'https://*.unqork.io/*' }).then(tabs => {
      for (const tab of tabs) {
        if (!tab.url || tab.id === undefined) continue;
        serial(() => observe(new URL(tab.url!).hostname)).catch(() => {});
        api.scripting.executeScript({ target:{ tabId:tab.id }, files:['/content-scripts/environment-badge.js'] }).catch(() => {});
      }
    }).catch(() => {});
  });
});
