const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const background = fs.readFileSync(path.join(__dirname, '../dist/chrome/background.js'), 'utf8');
(async () => {
  for (const apiName of ['chrome', 'browser']) {
    let stored;
    let messageListener;
    let granted = new Set();
    // Every registered script; the environment badge's is the one most checks look at.
    let scripts = [];
    const registrations = () => scripts.filter(script => script.id === 'unqlock-custom-environments');
    let overlayOn;
    let debuggerOn;
    // The debugger windows opened and focused.
    const focused = [];
    const broadcasts = [];
    const closedWindows = new Set();
    let windowCount = 50;
    let refuseMaximized = false;
    // Plain popups too, with or without bounds, as when every attempt fails.
    let refuseAll = false;
    // Sized popups, as Chrome refuses bounds mostly off every screen.
    let refuseBounds = false;
    // Window states by ID, for windows.get; the builder's window is 1.
    const windowStates = { 1:'normal' };
    // Window bounds by ID, as windows.get reports them; the builder's window is on the second screen.
    const windowBounds = { 1:{ left:1940, top:30, width:1800, height:1100 } };
    let openTabs = [];
    const injected = [];
    let floating;
    let popupCalls = [];
    let session = {};
    let pageUrl = 'https://first-prod.unqork.io/app';
    let popupWindows = [];
    let temporaryAccess = false;
    let injection;
    // Chrome's own access requests in the toolbar, where the browser has them.
    const hostRequests = [];
    const events = {};
    const event = key => ({ addListener:fn => { events[key] = fn; } });
    const api = {
      storage:{
        onChanged:event('changed'),
        local:{ get:async () => ({ environment:structuredClone(stored), floating, devOverlayDetach:overlayOn, sseDebugger:debuggerOn }), set:async value => {
          if ('environment' in value) stored = structuredClone(value.environment);
          if ('devOverlayDetach' in value) overlayOn = value.devOverlayDetach;
          if ('sseDebugger' in value) debuggerOn = value.sseDebugger;
        } },
        session:{
          get:async key => (key in session ? { [key]:session[key] } : {}),
          set:async value => { Object.assign(session, value); },
          remove:async key => { delete session[key]; }
        }
      },
      runtime:{
        ...(apiName === 'browser' ? { getBrowserInfo:async () => ({ name:'Firefox' }) } : {}),
        getURL:file => 'extension://test/' + file.replace(/^\//, ''),
        onMessage:{ addListener:fn => { messageListener = fn; } },
        sendMessage:async message => { broadcasts.push(message); },
        onStartup:event('startup'), onInstalled:event('installed')
      },
      permissions:{
        contains:async ({ origins }) => origins.every(origin => granted.has(origin)), remove:async ({ origins }) => { origins.forEach(origin => granted.delete(origin)); return true; },
        onAdded:event('added'), onRemoved:event('removed'),
        // Chrome 133 and later; Firefox has none, so its branch checks the feature test.
        ...(apiName === 'chrome' ? { addHostAccessRequest:async request => { hostRequests.push(request); } } : {})
      },
      scripting:{
        getRegisteredContentScripts:async ({ ids }) => scripts.filter(script => ids.includes(script.id)),
        registerContentScripts:async added => {
          for (const script of added) assert(!scripts.some(existing => existing.id === script.id), 'Already registered: ' + script.id);
          scripts = [...scripts, ...added];
        },
        updateContentScripts:async updated => {
          for (const script of updated) assert(scripts.some(existing => existing.id === script.id), 'Not registered: ' + script.id);
          scripts = scripts.map(existing => updated.find(script => script.id === existing.id) || existing);
        },
        unregisterContentScripts:async ({ ids }) => { scripts = scripts.filter(script => !ids.includes(script.id)); },
        insertCSS:async options => { injected.push(options.files[0]); },
        executeScript:async options => {
          if (options.files) { injected.push(options.files[0]); return []; }
          injection = options;
          if (options.world === 'MAIN') return [{ result:{ ok:true, message:'Done' } }];
          if (!temporaryAccess) throw new Error('Missing host permission');
          return [{ result:true }];
        }
      },
      // Without host access a real browser omits url, so only the page itself can report it.
      tabs:{
        query:async () => openTabs, get:async id => ({ id, windowId:3, active:true }),
        sendMessage:async (id, message, options) => {
          assert.equal(message.type, 'floating.source');
          assert.equal(options.frameId, 0);
          if (!pageUrl) throw new Error('Receiving end does not exist.');
          return { ok:true, url:pageUrl };
        },
        onRemoved:event('removed-tab'),
        onUpdated:event('updated-tab')
      },
      action:{ openPopup:async options => { popupCalls.push(options); } },
      windows:{
        create:async options => {
          if (refuseAll) throw new Error('Window creation failed');
          if (options.state && refuseMaximized) throw new Error('Invalid value for state');
          if (options.width !== undefined && refuseBounds) throw new Error('Invalid value for bounds');
          popupWindows.push(options);
          return { id:++windowCount };
        },
        get:async id => { if (closedWindows.has(id) || !(id in windowStates || id > 50)) throw new Error('No window with id: ' + id); return { id, state:windowStates[id] || 'normal', ...windowBounds[id] }; },
        update:async (id, options) => {
          if (closedWindows.has(id)) throw new Error('No window with id: ' + id);
          if (options.state && options.state !== 'minimized' && refuseMaximized && windowStates[id] !== 'minimized') throw new Error('Invalid value for state');
          if (options.width !== undefined && refuseBounds) throw new Error('Invalid value for bounds');
          focused.push([id, options]);
        },
        onRemoved:event('removed-window')
      }
    };
    const context = vm.createContext({ [apiName]:api, URL, URLSearchParams });
    vm.runInContext(background, context);
    const popup = { url:'extension://test/popup.html' };
    const send = (message, sender = popup) => new Promise(resolve => {
      if (messageListener(message, sender, resolve) !== true) resolve(undefined);
    });
    // Lets the background finish what a permissions event started.
    const flush = async () => { for (let round = 0; round < 20; round++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const unqork = 'https://*.unqork.io/*';
    const plain = value => JSON.parse(JSON.stringify(value));
    const visit = hostname => send({ type:'environment.observe', hostname:'ignored-prod.unqork.io' }, { url:'https://' + hostname + '/app', frameId:0 });
    const embedded = { url:'extension://test/popup.html', frameId:2, tab:{id:7} };
    const page = { url:pageUrl, frameId:0, tab:{id:7} };
    assert.equal((await send({type:'floating.target'}, embedded)).tab.id, 7);
    assert.equal((await send({type:'floating.target'}, embedded)).tab.url, 'https://first-prod.unqork.io/app');
    assert.equal(await send({type:'floating.target'}, {...embedded, url:'https://evil.test/'}), undefined);
    assert.equal(await send({type:'floating.target'}, {...embedded, frameId:0}), undefined);
    // Only the page's own top frame may report an address, and it survives a worker restart.
    assert.equal((await send({ type:'floating.open' }, page)).ok, true);
    assert.equal(popupWindows.length, 0, 'The badge keeps its embedded menu in both browsers');
    // What access Unqlock holds, and what the page a popup or floating menu acts on needs. A toolbar popup names
    // its page; a floating menu's page is its own tab, as the badge reported it.
    assert.deepEqual(plain(await send({ type:'access.state', url:pageUrl })), { ok:true, unqork:false, domains:[], page:{ origin:unqork, host:'first-prod.unqork.io', granted:false } });
    granted.add(unqork);
    assert.deepEqual(plain(await send({ type:'access.state', url:'https://evil.test/' }, embedded)), { ok:true, unqork:true, domains:[], page:{ origin:unqork, host:'first-prod.unqork.io', granted:true } }, 'A frame cannot name another page');
    assert.equal((await send({ type:'access.state', url:'https://example.test/' })).page, null, 'A page Unqlock does not serve needs nothing');
    assert.equal((await send({ type:'access.state' }, { url:'extension://test/sse.html?tab=9', frameId:0, tab:{ id:60 } })).ok, true, 'The debugger window reads it');
    assert.equal(await send({ type:'access.state' }, page), undefined, 'Pages cannot read it');
    // Asking for the page's access from a floating menu opens the prompt window, unless the browser already holds it.
    assert.equal((await send({ type:'prompt.open', kind:'page' }, embedded)).granted, true);
    assert.equal(popupWindows.length, 0, 'Access already held needs no permission window');
    granted.clear();
    assert.equal((await send({ type:'prompt.open', kind:'page' }, embedded)).granted, false);
    assert.equal(popupWindows[0].url, 'extension://test/prompt.html?kind=page&tab=7');
    assert.equal(popupWindows[0].type, 'popup');
    assert.equal(await send({ type:'prompt.open', kind:'page' }, popup), undefined, 'The toolbar popup names no page and asks itself');
    // The prompt window asks the background what to request; its address names only the kind and tab.
    const prompt = { url:'extension://test/prompt.html?kind=page&tab=7', frameId:0, tab:{ id:40 } };
    const described = await send({ type:'prompt.describe', kind:'page', tab:'7' }, prompt);
    assert.deepEqual([...described.origins], [unqork]);
    assert.equal(described.host, 'Unqork sites');
    assert.equal(await send({ type:'prompt.describe', kind:'page', tab:'7' }, popup), undefined, 'Only the prompt window describes a request');
    assert.equal(await send({ type:'prompt.describe', kind:'everything', tab:'7' }, prompt), undefined);
    assert.equal(await send({ type:'prompt.describe', kind:'debug', tab:'7' }, prompt), undefined, 'Kinds before Site access are gone');
    assert.equal(await send({ type:'prompt.describe', kind:'page', tab:'-1' }, prompt), undefined);
    assert.equal((await send({ type:'prompt.granted', kind:'page', tab:'7' }, prompt)).ok, false, 'A grant the browser does not hold finishes nothing');
    granted.add(unqork);
    assert.equal((await send({ type:'prompt.granted', kind:'page', tab:'7' }, prompt)).ok, true);
    granted.clear();
    const request = { action:'log', url:pageUrl };
    assert.equal((await send({type:'debug.execute', request}, embedded)).result.ok, true);
    assert.equal(injection.target.tabId, 7);
    assert.equal(injection.world, 'MAIN');
    assert.equal(injection.func.name, 'runQuickAction');
    assert.equal((await send({type:'debug.execute', request:{...request, url:'https://evil.test/'}}, embedded)).ok, false);
    assert.equal((await send({type:'debug.execute', request:{...request, action:'set'}}, embedded)).ok, false);
    assert.equal(await send({type:'debug.execute', request}, page), undefined);
    // A top-level popup page cannot name another tab: the old detached ?targetTab= address is refused.
    assert.equal(await send({type:'floating.target'}, { url:'extension://test/popup.html?targetTab=7', frameId:0, tab:{id:99} }), undefined);
    assert.equal(await send({type:'debug.execute', request}, { url:'extension://test/popup.html?targetTab=7', frameId:0, tab:{id:99} }), undefined);
    assert.equal(session['floating.source.7'], pageUrl);
    assert.equal(await send({ type:'floating.open' }, { ...page, frameId:2 }), undefined);
    assert.equal(await send({ type:'floating.open' }, { ...page, url:'about:blank' }), undefined);
    assert.equal(await send({ type:'floating.open' }, { url:pageUrl, frameId:0 }), undefined);
    pageUrl = '';
    assert.equal((await send({type:'floating.target'}, embedded)).tab.url, 'https://first-prod.unqork.io/app');
    // Loading another page in the tab forgets the reported page, so a site it moves to cannot use it.
    events['updated-tab'](7, { status:'loading' });
    await Promise.resolve();
    assert.equal('floating.source.7' in session, false);
    assert.equal((await send({type:'floating.target'}, embedded)).ok, false);
    await send({ type:'floating.open' }, page);
    assert.equal((await send({type:'floating.target'}, embedded)).tab.url, 'https://first-prod.unqork.io/app');
    events['removed-tab'](7);
    assert.equal('floating.source.7' in session, false);
    assert.equal((await send({type:'floating.target'}, embedded)).ok, false);
    pageUrl = 'https://first-prod.unqork.io/app';
    // Simultaneous visits cannot lose hosts, and the sender supplies the trusted URL.
    await Promise.all([visit('first-staging.unqork.io'), visit('first-prod.unqork.io'), visit('second-qa.unqork.io')]);
    assert.equal(stored.groups.length, 2);
    assert.equal(stored.groups[0].domains.length, 2);
    assert.equal(stored.groups.flatMap(group => group.domains).some(domain => domain.hostname.startsWith('ignored')), false);
    const before = JSON.stringify(stored);
    assert.equal(await send({ type:'environment.save', deleteId:stored.groups[0].id }, { url:'https://first-prod.unqork.io/app', frameId:0 }), undefined);
    assert.equal(await send({ type:'environment.observe' }, { url:'https://third-prod.unqork.io/app', frameId:1 }), undefined);
    assert.equal(JSON.stringify(stored), before);
    const custom = { id:'custom', name:'Custom', domains:[{ hostname:'custom.test', environment:'production' }] };
    let result = await send({ type:'environment.save', group:custom });
    assert.equal(result.ok, true);
    assert.equal(result.missingOrigins[0], '*://custom.test/*');
    assert.equal(registrations().length, 0);
    granted.add('*://custom.test/*');
    events.added();
    result = await send({ type:'environment.read' });
    assert.equal(result.missingOrigins.length, 0);
    assert.equal(registrations()[0].persistAcrossSessions, true);
    assert.equal(registrations()[0].matches[0], '*://custom.test/*');
    events.startup();
    await send({ type:'environment.read' });
    assert.equal(registrations().length, 1);
    granted.clear();
    events.removed();
    await send({ type:'environment.read' });
    assert.equal(registrations().length, 0);
    assert(stored.groups.some(group => group.id === 'custom'), 'Revocation preserves mappings');
    granted.add('*://custom.test/*');
    await send({ type:'environment.sync' });
    assert.equal(registrations().length, 1);
    await send({ type:'environment.save', deleteId:'custom' });
    assert.equal(registrations().length, 0, 'Deleting groups unregisters their custom domains');
    const edited = structuredClone(stored.groups[0]);
    edited.domains[0].environment = 'uat';
    await send({ type:'environment.save', group:edited });
    await visit('first-staging.unqork.io');
    assert.equal(stored.groups[0].domains[0].environment, 'uat');
    await send({ type:'environment.save', preferences:{ autoDiscover:false } });
    await visit('third-qa.unqork.io');
    assert.equal(stored.groups.length, 2);
    const duplicate = { id:'bad', name:'Bad', domains:[stored.groups[0].domains[0]] };
    assert.equal((await send({ type:'environment.save', group:duplicate })).ok, false);
    assert.equal(stored.groups.length, 2);
    // Imports replace every group and preference, and register any granted custom domain.
    const imported = { badge:true, blockProduction:true, autoDiscover:true, groups:[custom] };
    result = await send({ type:'environment.save', replace:imported });
    assert.deepEqual(stored, imported);
    assert.equal(registrations()[0].matches[0], '*://custom.test/*');
    assert.equal((await send({ type:'environment.save', replace:{ groups:[duplicate, { ...duplicate, id:'other' }] } })).ok, false);
    assert.deepEqual(stored, imported, 'An invalid import changes nothing');
    assert.equal(await send({ type:'environment.save', replace:{ groups:[] } }, { url:'https://first-prod.unqork.io/app', frameId:0 }), undefined, 'Websites cannot replace settings');

    // Detach dev overlay registers its two scripts only while it is on, and adds the button to open
    // builder tabs when turned on. Environment messages share the queue, so one marks the sync done.
    const overlayScripts = () => scripts.filter(script => script.id.startsWith('unqlock-dev-overlay')).map(script => script.id).sort();
    const settled = () => send({ type:'environment.read' });
    openTabs = [{ id:9, url:'https://first-prod.unqork.io/ide/' }];
    events.startup();
    await settled();
    assert.deepEqual(overlayScripts(), [], 'Off by default');
    // On without its site access registers nothing.
    overlayOn = true;
    events.changed({ devOverlayDetach:{ newValue:true } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), []);
    assert.equal(injected.length, 0);
    granted.add('https://*.unqork.io/*');
    events.changed({ devOverlayDetach:{ newValue:true } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay', 'unqlock-dev-overlay-guard']);
    const guard = scripts.find(script => script.id === 'unqlock-dev-overlay-guard');
    assert.equal(guard.world, 'MAIN');
    assert.equal(guard.runAt, 'document_start');
    assert.deepEqual([...guard.matches], ['https://*.unqork.io/*']);
    assert.deepEqual(injected.sort(), ['/content-scripts/dev-overlay.css', '/content-scripts/dev-overlay.js']);
    assert.equal(registrations().length, 1, 'The environment registration is untouched');
    // A restart reconciles without injecting again, and other storage changes are ignored.
    events.startup();
    events.changed({ floating:{ newValue:{} } }, 'local');
    await settled();
    assert.equal(injected.length, 2);
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay', 'unqlock-dev-overlay-guard']);
    // Revoking the access unregisters them, without touching the custom-domain badge.
    granted.delete('https://*.unqork.io/*');
    events.removed();
    await settled();
    assert.deepEqual(overlayScripts(), []);
    assert.equal(registrations().length, 1);
    granted.add('https://*.unqork.io/*');
    events.added();
    await settled();
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay', 'unqlock-dev-overlay-guard']);
    overlayOn = false;
    events.changed({ devOverlayDetach:{ newValue:false } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), []);
    assert.equal(registrations().length, 1);
    openTabs = [];

    // Detach dev overlay and the debugger ask for Unqork sites while the browser withholds them, naming what the
    // grant is for; custom domains and Firefox file imports open the prompt window too.
    const prompted = () => popupWindows.at(-1);
    const unqorkPrompt = { ...prompt, url:'extension://test/prompt.html?kind=unqork&tab=7&then=detach' };
    granted.delete(unqork);
    assert.equal((await send({ type:'prompt.open', kind:'unqork', then:'detach' }, embedded)).granted, false);
    assert.equal(prompted().url, 'extension://test/prompt.html?kind=unqork&tab=7&then=detach', 'A floating menu names its tab');
    assert.equal((await send({ type:'prompt.open', kind:'unqork', then:'everything' }, embedded)).granted, false);
    assert.equal(prompted().url, 'extension://test/prompt.html?kind=unqork&tab=7', 'Only known follow-ups are passed on');
    assert.deepEqual([...(await send({ type:'prompt.describe', kind:'unqork' }, unqorkPrompt)).origins], [unqork]);
    assert.equal((await send({ type:'prompt.open', kind:'import' }, popup)).ok, true);
    assert.equal(prompted().url, 'extension://test/prompt.html?kind=import', 'A toolbar popup names no tab');
    assert.equal(prompted().width, 460);
    assert.equal(await send({ type:'prompt.open', kind:'devOverlay' }, popup), undefined, 'Kinds before Site access are gone');
    assert.equal(await send({ type:'prompt.open', kind:'import' }, { url:'https://evil.test/', frameId:0, tab:{ id:7 } }), undefined);
    // Granting turns the option on in the background, since a Firefox toolbar popup has closed by then.
    granted.add(unqork);
    assert.equal((await send({ type:'prompt.granted', kind:'unqork', tab:'7', then:'detach' }, unqorkPrompt)).ok, true);
    assert.equal(overlayOn, true);
    // The option itself is read and changed here, for menus without a permissions API.
    assert.deepEqual({ ...await send({ type:'devOverlay.state' }, embedded) }, { ok:true, on:true });
    assert.equal(await send({ type:'devOverlay.state' }, page), undefined, 'Pages cannot read it');
    // The prompt window sets it when it imports a file holding Debug tools.
    assert.deepEqual({ ...await send({ type:'devOverlay.state' }, { url:'extension://test/prompt.html?kind=import', frameId:0 }) }, { ok:true, on:true });
    assert.equal(await send({ type:'devOverlay.set', on:false }, { url:'https://evil.test/', frameId:0, tab:{ id:7 } }), undefined);
    assert.deepEqual({ ...await send({ type:'devOverlay.set', on:false }, embedded) }, { ok:true, on:false });
    assert.equal(overlayOn, false);
    assert(granted.has(unqork), 'Turning it off keeps Unqork sites, which the manifest holds');
    granted.delete(unqork);
    assert.deepEqual({ ...await send({ type:'devOverlay.set', on:true }, embedded) }, { ok:true, on:false, needsAccess:true }, 'On needs the access first');
    assert.equal(overlayOn, false);
    granted.add(unqork);
    assert.deepEqual({ ...await send({ type:'devOverlay.set', on:true }, embedded) }, { ok:true, on:true });
    assert.equal(overlayOn, true);
    const windows = popupWindows.length;
    assert.equal((await send({ type:'prompt.open', kind:'unqork' }, popup)).granted, true, 'Access already held needs no window');
    assert.equal(popupWindows.length, windows);

    // A Firefox toolbar popup closes when the browser's prompt opens, so it says first what the grant is for, and
    // the background finishes it when the grant arrives, from any source.
    overlayOn = false;
    granted.delete(unqork);
    events.removed();
    await flush();
    assert.equal(await send({ type:'access.intent', then:'detach' }, page), undefined, 'Pages cannot leave intents');
    assert.equal(await send({ type:'access.intent', then:'everything' }), undefined);
    assert.equal((await send({ type:'access.intent', then:'detach' })).ok, true);
    assert.equal(overlayOn, false);
    broadcasts.length = 0;
    granted.add(unqork);
    events.added();
    await flush();
    assert.equal(overlayOn, true, 'The grant finishes the intent');
    assert.equal('access.intents' in session, false);
    assert.deepEqual(plain(broadcasts), [{ type:'access.changed' }], 'Every open page hears of it');
    // An intent older than a minute is dropped, and one is never finished twice.
    session['access.intents'] = [{ then:'debugger', at:Date.now() - 61e3 }];
    events.added();
    await flush();
    assert.notEqual(debuggerOn, true);
    assert.equal('access.intents' in session, false);
    // Taking access away in the browser reaches every page too.
    broadcasts.length = 0;
    granted.delete(unqork);
    events.removed();
    await flush();
    assert.deepEqual(plain(broadcasts), [{ type:'access.changed' }]);
    // Where Chrome can, a tab that finishes loading while Unqork sites is withheld gets Chrome's own request.
    hostRequests.length = 0;
    events['updated-tab'](9, { status:'complete' });
    await flush();
    assert.deepEqual(plain(hostRequests), apiName === 'chrome' ? [{ tabId:9, pattern:unqork }] : []);
    granted.add(unqork);
    hostRequests.length = 0;
    events['updated-tab'](9, { status:'complete' });
    await flush();
    assert.deepEqual(hostRequests, [], 'Nothing to ask for once it is held');
    events.added();
    await flush();

    // The Unqlock SSE debugger shares the dev overlay's isolated script and access: that script is registered
    // while either option is on, the MAIN-world guard only for Detach.
    granted.add('https://*.unqork.io/*');
    overlayOn = false;
    debuggerOn = true;
    events.changed({ sseDebugger:{ newValue:true } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay']);
    overlayOn = true;
    events.changed({ devOverlayDetach:{ newValue:true } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay', 'unqlock-dev-overlay-guard']);
    // Turning Detach off leaves the debugger on.
    assert.deepEqual({ ...await send({ type:'devOverlay.set', on:false }, embedded) }, { ok:true, on:false });
    assert.deepEqual({ ...await send({ type:'devOverlay.state', option:'debugger' }, embedded) }, { ok:true, on:true });
    events.changed({ devOverlayDetach:{ newValue:false } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), ['unqlock-dev-overlay']);

    // Open in Unqlock debugger: one window per builder tab, created over the builder's own window, which is known
    // to be on screen, and only then maximized, since Chrome on macOS accepts a maximized popup it cannot show.
    const builder = { url:'https://first-staging.unqork.io/ide/builder/workspaces/w/modules/646125c9ce236b1c9e80986d', frameId:0, tab:{ id:9, windowId:1 } };
    const workArea = { left:1920, top:0, width:2560, height:1400 };
    const windowsBefore = popupWindows.length;
    assert.equal((await send({ type:'sse.open', ...workArea }, builder)).ok, true);
    assert.deepEqual(plain(popupWindows.at(-1)), { url:'extension://test/sse.html?tab=9', type:'popup', ...windowBounds[1] });
    assert.deepEqual(plain(focused.at(-1)), [windowCount, { state:'maximized', focused:true }]);
    // A second click focuses it,
    assert.equal((await send({ type:'sse.open' }, builder)).ok, true);
    assert.equal(popupWindows.length, windowsBefore + 1, 'A second click focuses the open window');
    assert.deepEqual(plain(focused.at(-1)), [windowCount, { focused:true }]);
    // and brings it to the module the tab is on.
    assert.deepEqual(plain(broadcasts.at(-1)), { type:'sse.follow', tab:9 });
    // A minimized window is restored and placed again, or the click would seem to do nothing.
    windowStates[windowCount] = 'minimized';
    const raisedFrom = focused.length;
    assert.equal((await send({ type:'sse.open', ...workArea }, builder)).ok, true);
    assert.equal(popupWindows.length, windowsBefore + 1);
    assert.deepEqual(plain(focused.slice(raisedFrom)), [
      [windowCount, { state:'normal' }], [windowCount, { ...windowBounds[1], focused:true }],
      [windowCount, { state:'maximized', focused:true }], [windowCount, { focused:true }]
    ]);
    delete windowStates[windowCount];
    const closeDebugger = async () => {
      closedWindows.add(windowCount);
      events['removed-window'](windowCount);
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    await closeDebugger();
    // Without the builder window's bounds, it covers the work area the page reported, on that page's screen;
    // a browser that refuses to maximize leaves it there.
    const builderBounds = windowBounds[1];
    delete windowBounds[1];
    refuseMaximized = true;
    assert.equal((await send({ type:'sse.open', ...workArea }, builder)).ok, true);
    assert.equal(popupWindows.length, windowsBefore + 2, 'A closed window is opened again');
    assert.deepEqual(plain(popupWindows.at(-1)), { url:'extension://test/sse.html?tab=9', type:'popup', ...workArea });
    refuseMaximized = false;
    await closeDebugger();
    // Without a usable work area, the fallback size.
    assert.equal((await send({ type:'sse.open', width:'wide' }, builder)).ok, true);
    assert.deepEqual(plain(popupWindows.at(-1)), { url:'extension://test/sse.html?tab=9', type:'popup', width:1280, height:800 });
    await closeDebugger();
    // Where bounds are refused too, a plain popup, still maximized after.
    windowBounds[1] = builderBounds;
    refuseBounds = true;
    assert.equal((await send({ type:'sse.open', ...workArea }, builder)).ok, true);
    assert.deepEqual(plain(popupWindows.at(-1)), { url:'extension://test/sse.html?tab=9', type:'popup' });
    assert.deepEqual(plain(focused.at(-1)), [windowCount, { state:'maximized', focused:true }]);
    refuseBounds = false;
    await closeDebugger();
    // From a full-screen builder window, as on a macOS full-screen Space, the debugger opens full screen too.
    windowStates[1] = 'fullscreen';
    assert.equal((await send({ type:'sse.open', ...workArea }, builder)).ok, true);
    assert.deepEqual(plain(popupWindows.at(-1)), { url:'extension://test/sse.html?tab=9', type:'popup', state:'fullscreen' });
    await closeDebugger();
    windowStates[1] = 'normal';
    // When the browser opens no window at all, the page is told why rather than left with a click that did nothing.
    refuseAll = true;
    const refused = await send({ type:'sse.open', ...workArea }, builder);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /would not open the Unqlock SSE debugger window: Window creation failed/);
    refuseAll = false;
    assert.equal(await send({ type:'sse.open' }, { ...builder, frameId:3 }), undefined, 'Only the top frame');
    assert.equal(await send({ type:'sse.open' }, { ...builder, url:'https://evil.test/ide/' }), undefined, 'Only Unqork pages');
    assert.equal(await send({ type:'sse.open' }, embedded), undefined);
    debuggerOn = false;
    assert.equal((await send({ type:'sse.open' }, builder)).ok, false, 'Not while the option is off');
    debuggerOn = true;

    // A detached dev overlay, opened by the builder page itself, asks once loaded for its window to be placed the
    // same way: over the opener's window or the work area, then maximized, or full screen beside a full-screen builder.
    // Its opener tab (9) is in window 3.
    const detached = { ...builder, tab:{ id:20, windowId:70, openerTabId:9 } };
    overlayOn = false;
    assert.equal((await send({ type:'devOverlay.detached', ...workArea }, detached)).ok, false, 'Not while Detach is off');
    overlayOn = true;
    const detachedFrom = focused.length;
    assert.deepEqual({ ...await send({ type:'devOverlay.detached', ...workArea }, detached) }, { ok:true, placed:true });
    assert.deepEqual(plain(focused.slice(detachedFrom)), [[70, { ...workArea, focused:true }], [70, { state:'maximized', focused:true }]]);
    // A later load, as Detach moves it to another module, only raises it, so a size the user chose is kept,
    windowStates[70] = 'normal';
    const placedBefore = focused.length;
    assert.deepEqual({ ...await send({ type:'devOverlay.detached', ...workArea }, detached) }, { ok:true, placed:true });
    assert.deepEqual(JSON.parse(JSON.stringify(focused.slice(placedBefore))), [[70, { focused:true }]]);
    // and restores it when minimized.
    windowStates[70] = 'minimized';
    const restoredFrom = focused.length;
    await send({ type:'devOverlay.detached', ...workArea }, detached);
    assert.deepEqual(plain(focused.slice(restoredFrom)), [[70, { state:'normal' }], [70, { ...workArea, focused:true }], [70, { state:'maximized', focused:true }], [70, { focused:true }]]);
    // A closed window is forgotten, so a new one under the same ID would be placed again.
    closedWindows.add(70);
    events['removed-window'](70);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual([...session['devOverlay.windows']], []);
    closedWindows.delete(70);
    windowStates[70] = 'normal';
    // Beside a full-screen builder it goes full screen.
    windowStates[3] = 'fullscreen';
    await send({ type:'devOverlay.detached', ...workArea }, { ...detached, tab:{ ...detached.tab, windowId:71 } });
    assert.deepEqual(JSON.parse(JSON.stringify(focused.at(-1))), [71, { state:'fullscreen', focused:true }]);
    windowStates[3] = 'normal';
    // Where a state is refused, it covers the work area,
    refuseMaximized = true;
    await send({ type:'devOverlay.detached', ...workArea }, { ...detached, tab:{ ...detached.tab, windowId:72 } });
    assert.deepEqual(JSON.parse(JSON.stringify(focused.at(-1))), [72, { ...workArea, focused:true }]);
    // and where bounds are refused too, the page is told so and fits itself.
    refuseBounds = true;
    assert.deepEqual({ ...await send({ type:'devOverlay.detached', ...workArea }, { ...detached, tab:{ ...detached.tab, windowId:73 } }) }, { ok:true, placed:false });
    refuseBounds = refuseMaximized = false;
    assert.equal(await send({ type:'devOverlay.detached' }, { ...detached, frameId:3 }), undefined, 'Only the top frame');
    assert.equal(await send({ type:'devOverlay.detached' }, { ...detached, url:'https://evil.test/ide/' }), undefined, 'Only Unqork pages');
    overlayOn = false;

    // The window reads and runs its tab itself (src/popup/sse/tab.ts), so the background answers neither.
    const debuggerWindow = { url:'extension://test/sse.html?tab=9', frameId:0, tab:{ id:60 } };
    assert.equal(await send({ type:'sse.context', tab:9 }, debuggerWindow), undefined);
    assert.equal(await send({ type:'sse.execute', tab:9, request:{} }, debuggerWindow), undefined);
    debuggerOn = false;
    events.changed({ sseDebugger:{ newValue:false } }, 'local');
    await settled();
    assert.deepEqual(overlayScripts(), []);
    // Custom domains ask for the saved ones still missing; the grant registers and injects their badges.
    granted.delete('*://custom.test/*');
    events.removed();
    await flush();
    assert.deepEqual(plain((await send({ type:'access.state' })).domains), [{ origin:'*://custom.test/*', granted:false }]);
    assert.equal((await send({ type:'prompt.open', kind:'domains' }, popup)).granted, false);
    const domainPrompt = { ...prompt, url:'extension://test/prompt.html?kind=domains' };
    assert.deepEqual([...(await send({ type:'prompt.describe', kind:'domains' }, domainPrompt)).origins], ['*://custom.test/*']);
    assert.equal((await send({ type:'prompt.granted', kind:'domains' }, domainPrompt)).ok, false);
    granted.add('*://custom.test/*');
    openTabs = [{ id:12, url:'https://custom.test/app' }];
    injected.length = 0;
    events.added();
    await flush();
    assert.equal((await send({ type:'prompt.granted', kind:'domains' }, domainPrompt)).ok, true);
    assert.equal(registrations()[0].matches[0], '*://custom.test/*');
    assert(injected.includes('/content-scripts/environment-badge.js'), 'Open tabs on the domain get the badge');
    assert.deepEqual(plain((await send({ type:'access.state', url:'https://custom.test/app' })).page), { origin:'*://custom.test/*', host:'custom.test', granted:true });
    openTabs = [];
    // Site access removes a custom domain's access, never Unqork sites', and only from the popup.
    assert.equal(await send({ type:'access.remove', origin:unqork }), undefined);
    assert.equal(await send({ type:'access.remove', origin:'*://custom.test/*' }, page), undefined);
    assert.equal((await send({ type:'access.remove', origin:'*://other.test/*' })).ok, false);
    assert.equal((await send({ type:'access.remove', origin:'*://custom.test/*' })).ok, true);
    assert(!granted.has('*://custom.test/*'));
    assert(granted.has(unqork));
    // The prompt window imports settings files through the same environment messages.
    assert.equal((await send({ type:'environment.read' }, { ...prompt, url:'extension://test/prompt.html?kind=import' })).ok, true);
  }
  console.log('PASS: serialized discovery, group edits, sender validation, persistent custom-domain registration, Detach dev overlay and SSE debugger registration, debugger windows, site access state, broadcasts, intents, Chrome’s host access requests, prompt window requests and grants, revocation, deletion, imports and startup in both API branches.');
})().catch(error => { console.error(error); process.exitCode = 1; });
