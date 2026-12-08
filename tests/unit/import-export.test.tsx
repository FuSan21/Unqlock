import { fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as Environment from '@/lib/environment';
import { apiNames, byId, click, memoryStorage, press, query, renderPopup, settle, type } from './harness';

type Store = Record<string, unknown> & { environment: Environment.EnvironmentSettings };

test.each(apiNames)('export by copy and download, review and import by paste and file (%s)', async apiName => {
  const original: Store = {
    appearance:{ enabled:true, compact:true, icons:false, containerGuides:true },
    rowLayout:{ enabled:true, icon:'left', name:'left', type:'middle', chip:'right', actions:'right' },
    canvasToolbar:{ search:'always' },
    componentColors:{ grids:{ light:{ ink:'#0EA5E9' }, dark:{ tint:'#0c4a6e', ink:7 } }, inputs:{ light:{ ink:'not a color' } } },
    componentTheme:'calm',
    builderPanels:{ agent:{ visibility:'always', sizing:'custom', width:420 } },
    panelWidth_explore:333,
    navigationTabs:'hidden',
    canvasLabels:'always',
    navigationTabsCollapsed:true,
    historyPromotions:false,
    historyRestores:'always',
    floating:{ enabled:true, mode:'draggable', corner:'top-right' },
    devOverlayDetach:false,
    sseDebugger:true,
    sseDebuggerReplace:true,
    sseDebuggerKeepRuns:true,
    environment:{ badge:true, blockProduction:true, autoDiscover:false, groups:[{ id:'org', name:'Org', domains:[{ hostname:'org-prod.unqork.io', environment:'production' }] }] }
  };
  // The debugger window's preferences, in the localStorage every extension page shares, and a kept run.
  localStorage.clear();
  localStorage.setItem('unqlock.sse.rail', '400');
  localStorage.setItem('unqlock.sse.inspector', '360');
  localStorage.setItem('unqlock.sse.values', 'true');
  localStorage.setItem('unqlock.sse.inputShape', 'query');
  localStorage.setItem('unqlock.sse.runs', '[]');
  const memory = memoryStorage(original);
  const store = memory.data as Store;
  const messages: { type?: string; replace?: unknown }[] = [];
  let clipboard = '';
  let clipboardBlocked = false;
  let downloaded: { href: string; name: string } | undefined;
  let pickerOpened = false;
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{ writeText:async (text: string) => { if (clipboardBlocked) throw new Error('Blocked'); clipboard = text; } } });
  document.execCommand = () => false;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded = { href:this.href, name:this.download }; });
  await renderPopup(apiName, {
    storage:memory.storage,
    tabs:{
      query:async () => [{ id:7, url:'https://org-prod.unqork.io/app' }],
      sendMessage:async () => ({})
    },
    runtime:{
      ...(apiName === 'browser' ? { getBrowserInfo:async () => ({ name:'Firefox' }) } : {}),
      getManifest:() => ({ version:'9.9.9' }),
      getURL:(file: string) => 'https://extension.test/' + file.replace(/^\//, ''),
      sendMessage:async (message: { type: string; replace?: unknown; on?: boolean; option?: string }) => {
        messages.push(message);
        // Like the background without access to Unqork's builders: an option turns off, but not on.
        if (message.type === 'devOverlay.set') {
          const key = message.option === 'debugger' ? 'sseDebugger' : 'devOverlayDetach';
          if (message.on) return { ok:true, on:false, needsAccess:true };
          store[key] = false;
          return { ok:true, on:false };
        }
        let config = Environment.settings(store.environment);
        if (message.type === 'environment.save' && message.replace) { config = Environment.settings(message.replace); store.environment = structuredClone(config); }
        return { ok:true, config, missingOrigins:Environment.customOrigins(config) };
      }
    },
    permissions:{ request:async () => false },
    scripting:{ executeScript:async () => [{ result:{ ok:true } }] }
  });
  const importStatus = () => byId('import-status').textContent;
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>('#import-sections input')];
  const choose = (names: string[]) => { for (const box of boxes()) if (box.checked !== names.includes(box.name)) click(box); };
  click('open-transfer'); await settle();
  expect(byId('transfer-page').hidden).toBe(false);
  expect(document.activeElement).toBe(byId('transfer-title'));

  // Copy and download export the same normalized settings.
  click('export-copy'); await settle();
  expect(byId('export-status').textContent).toMatch(/copied/);
  expect(byId('export-output').hidden).toBe(true);
  const exported = JSON.parse(clipboard);
  expect(exported.unqlock).toBe(1);
  expect(exported.extensionVersion).toBe('9.9.9');
  expect(exported.settings.appearance.compact).toBe(true);
  expect(exported.settings.appearance.tray).toBe(true);
  expect(exported.settings.rowLayout.type).toBe('middle');
  expect(exported.settings.canvasToolbar).toEqual({ search:'always', sort:'native', results:'always', containers:'always', opened:'native' });
  expect(exported.settings.componentColors).toEqual({ grids:{ light:{ ink:'#0EA5E9' }, dark:{ tint:'#0C4A6E' } } });
  expect(exported.settings.componentTheme).toBe('calm');
  expect(exported.settings.builderPanels.agent.visibility).toBe('always');
  expect(exported.settings.builderPanels.tray.visibility).toBe('native');
  expect(exported.settings.panelWidths).toEqual({ agent:null, explore:333, properties:null, tray:null });
  expect(exported.settings.navigationTabs).toBe('hidden');
  expect(exported.settings.canvasLabels).toBe('always');
  expect(exported.settings.navigationTabsCollapsed).toBe(true);
  expect(exported.settings.historyPromotions).toBe('native');
  expect(exported.settings.historyRestores).toBe('always');
  expect(exported.settings.floating).toEqual({ enabled:true, mode:'draggable', corner:'top-right' });
  expect(exported.settings.environment).toEqual(original.environment);
  expect([exported.settings.devOverlayDetach, exported.settings.sseDebugger, exported.settings.sseDebuggerReplace, exported.settings.sseDebuggerKeepRuns]).toEqual([false, true, true, true]);
  expect(exported.settings.sseDebuggerWindow).toEqual({ inputShape:'query', values:true, hideSetup:false, includeMetadata:false, rail:400, inspector:360 });
  click('export-download'); await settle();
  expect(downloaded!.name).toMatch(/^unqlock-settings-\d{4}-\d{2}-\d{2}\.json$/);
  expect(downloaded!.href).toMatch(/^data:application\/json;charset=utf-8,/);
  expect(JSON.parse(decodeURIComponent(downloaded!.href.split(',')[1])).settings).toEqual(exported.settings);
  expect(byId('export-status').textContent).toMatch(/Download started/);
  clipboardBlocked = true;
  click('export-copy'); await settle();
  expect(byId('export-output').hidden).toBe(false);
  expect(JSON.parse(byId<HTMLTextAreaElement>('export-output').value).settings).toEqual(exported.settings);
  expect(byId('export-status').dataset.state).toBe('error');

  // Invalid input is rejected before anything is written.
  const paste = (text: string) => { type('import-text', text); click('import-review'); };
  for (const [text, message] of [['', /Paste exported settings/], ['{', /not valid JSON/], ['{"a":1}', /not an Unqlock settings export/], ['{"unqlock":2,"settings":{}}', /newer version/], ['{"unqlock":1,"settings":{}}', /no settings/], ['{"unqlock":1,"settings":{"floating":[]}}', /floating value must be an object/], ['{"unqlock":1,"settings":{"canvasLabels":"off"}}', /canvasLabels value must be/], ['{"unqlock":1,"settings":{"componentTheme":"neon"}}', /componentTheme value must be/], ['{"unqlock":1,"settings":{"navigationTabsCollapsed":"yes"}}', /navigationTabsCollapsed value must be true or false/], ['{"unqlock":1,"settings":{"navigationTabs":true}}', /navigationTabs value must be/], ['{"unqlock":1,"settings":{"historyPromotions":1}}', /historyPromotions value must be "native", "icon" or "env"/], ['{"unqlock":1,"settings":{"historyRestores":true}}', /historyRestores value must be "native", "hover" or "always"/], ['{"unqlock":1,"settings":{"sseDebugger":"yes"}}', /sseDebugger value must be true or false/], ['{"unqlock":1,"settings":{"sseDebuggerWindow":[]}}', /sseDebuggerWindow value must be an object/]] as const) {
    paste(text);
    expect(importStatus()).toMatch(message);
    expect(byId('import-preview').hidden).toBe(true);
  }
  const duplicate = structuredClone(exported);
  duplicate.settings.environment.groups.push({ id:'copy', name:'Copy', domains:[{ hostname:'org-prod.unqork.io', environment:'qa' }] });
  paste(JSON.stringify(duplicate));
  expect(importStatus()).toMatch(/^Not imported\. Environments: Each hostname/);
  expect(store).toEqual(original);

  // Review lists every section; only the chosen ones are replaced.
  const incoming = structuredClone(exported);
  // The home switch is off in the file, but an import leaves this browser's switch alone.
  Object.assign(incoming.settings.appearance, { enabled:false, compact:false, icons:true, containerGuides:false });
  incoming.settings.rowLayout.enabled = false;
  incoming.settings.canvasToolbar = { search:'native', sort:'always' };
  incoming.settings.componentColors = { logic:{ dark:{ ink:'#7c3aed' } } };
  incoming.settings.componentTheme = 'redgreen';
  incoming.settings.builderPanels.agent = { visibility:'start', sizing:'native', width:null };
  incoming.settings.navigationTabs = 'native';
  incoming.settings.canvasLabels = 'different';
  incoming.settings.navigationTabsCollapsed = false;
  // An export from before Environment holds a switch.
  incoming.settings.historyPromotions = true;
  incoming.settings.historyRestores = 'native';
  // An export from before Fixed and Draggable has no mode and names the corner position.
  incoming.settings.floating = { enabled:true, position:'bottom-right' };
  incoming.settings.environment = { badge:false, blockProduction:false, autoDiscover:true, groups:[{ id:'team', name:'Team', domains:[{ hostname:'team.example.test', environment:'qa' }] }] };
  paste(JSON.stringify(incoming));
  expect(byId('import-preview').hidden).toBe(false);
  expect(byId('import-summary').textContent).toMatch(/^Unqlock 9\.9\.9 · exported .+\. Choose the settings to replace:$/);
  expect(boxes().map(box => box.name)).toEqual(['style', 'layout', 'panels', 'environments', 'launcher', 'debug']);
  expect(boxes().every(box => box.checked)).toBe(true);
  expect(document.activeElement).toBe(boxes()[0]);
  // Escape dismisses the review first and keeps the page open.
  press('Escape');
  expect(byId('import-preview').hidden).toBe(true);
  expect(byId('transfer-page').hidden).toBe(false);
  expect(importStatus()).toMatch(/canceled/);
  expect(document.activeElement?.id).toBe('import-review');
  expect(store).toEqual(original);
  click('import-review');
  choose([]);
  click('import-apply');
  expect(importStatus()).toMatch(/at least one/);
  choose(['style', 'environments', 'launcher']);
  click('import-apply'); await settle();
  expect(importStatus()).toBe('Imported Component style, Environments, Floating launcher. Open Environments to enable automatic badges on custom domains.');
  expect(byId('import-preview').hidden).toBe(true);
  expect(document.activeElement?.id).toBe('import-review');
  const appearance = store.appearance as Record<string, boolean>;
  expect(appearance.enabled).toBe(true);
  expect(appearance.icons).toBe(true);
  expect(appearance.compact).toBe(true);
  expect(appearance.containerGuides).toBe(true);
  expect((store.rowLayout as { enabled: boolean }).enabled).toBe(true);
  expect(store.canvasToolbar).toEqual(original.canvasToolbar);
  expect(store.componentColors).toEqual({ logic:{ dark:{ ink:'#7C3AED' } } });
  expect(store.componentTheme).toBe('redgreen');
  expect(query<HTMLInputElement>('[data-color="logic-dark-ink"]').value).toBe('#7c3aed');
  expect(query<HTMLSelectElement>('#color-theme').value).toBe('redgreen');
  expect(store.builderPanels).toEqual(original.builderPanels);
  expect(store.panelWidth_explore).toBe(333);
  expect(store.navigationTabs).toBe('hidden');
  expect(store.canvasLabels).toBe('always');
  expect(store.navigationTabsCollapsed).toBe(true);
  expect(store.historyPromotions).toBe(false);
  expect(store.historyRestores).toBe('always');
  expect(store.floating).toEqual({ enabled:true, mode:'fixed', corner:'bottom-right' });
  expect(store.environment).toEqual(incoming.settings.environment);
  expect(messages.filter(message => message.replace)).toHaveLength(1);
  expect(query<HTMLInputElement>('#layout-page [data-appearance="compact"]').checked).toBe(true);
  expect(query<HTMLInputElement>('[data-appearance="icons"]').checked).toBe(true);
  // The home strip follows the imported groups.
  expect(byId('environment-summary').textContent).toMatch(/PRODUCTION · org-prod\.unqork\.io/);

  // The rest, from a file. Firefox's toolbar popup picks files in the prompt window instead.
  const fileInput = byId<HTMLInputElement>('import-file');
  fileInput.click = () => { pickerOpened = true; };
  click('import-file-button'); await settle();
  if (apiName === 'browser') {
    expect(messages.at(-1)).toEqual({ type:'prompt.open', kind:'import' });
    expect(close).toHaveBeenCalled();
    expect(pickerOpened).toBe(false);
  } else expect(pickerOpened).toBe(true);
  const pick = (file: { name: string; size: number; text: () => Promise<string> }) => fireEvent.change(fileInput, { target:{ files:[file] } });
  pick({ name:'team.json', size:2048, text:async () => JSON.stringify(incoming) }); await settle();
  expect(byId('import-summary').textContent).toMatch(/· team\.json\. Choose/);
  choose(['layout', 'panels']);
  click('import-apply'); await settle();
  expect(importStatus()).toBe('Imported Canvas layout, Builder panels.');
  expect((store.appearance as Record<string, boolean>).compact).toBe(false);
  expect((store.appearance as Record<string, boolean>).containerGuides).toBe(false);
  expect((store.appearance as Record<string, boolean>).icons).toBe(true);
  expect((store.rowLayout as { enabled: boolean }).enabled).toBe(false);
  expect(store.canvasToolbar).toEqual({ search:'native', sort:'always', results:'always', containers:'always', opened:'native' });
  expect(store.componentColors).toEqual({ logic:{ dark:{ ink:'#7C3AED' } } });
  expect(query<HTMLInputElement>('input[data-toolbar="sort"]:checked').value).toBe('always');
  expect((store.builderPanels as { agent: { visibility: string } }).agent.visibility).toBe('start');
  expect(store.panelWidth_explore).toBe(333);
  expect(store.navigationTabs).toBe('native');
  expect(store.canvasLabels).toBe('different');
  expect(store.navigationTabsCollapsed).toBe(false);
  expect(store.historyPromotions).toBe('icon');
  expect(store.historyRestores).toBe('native');
  expect(messages.filter(message => message.replace)).toHaveLength(1);

  // Debug tools: the file turns Detach on, which needs access this browser lacks, and the debugger and Keep past
  // runs off, which deletes the kept runs; the window's preferences replace this browser's.
  const debug = structuredClone(exported);
  Object.assign(debug.settings, { devOverlayDetach:true, sseDebugger:false, sseDebuggerReplace:false, sseDebuggerKeepRuns:false, sseDebuggerWindow:{ rail:500, inputShape:'body', hideSetup:true } });
  paste(JSON.stringify(debug));
  choose(['debug']);
  click('import-apply'); await settle();
  expect(importStatus()).toBe('Imported Debug tools. Detach dev overlay stayed off: allow Unqork sites in Site access, then turn it on in Debug tools.');
  expect([store.devOverlayDetach, store.sseDebugger, store.sseDebuggerReplace, store.sseDebuggerKeepRuns]).toEqual([false, false, false, false]);
  expect(messages.filter(message => message.type === 'devOverlay.set')).toEqual([{ type:'devOverlay.set', on:true }, { type:'devOverlay.set', on:false, option:'debugger' }]);
  expect(localStorage.getItem('unqlock.sse.runs')).toBeNull();
  expect(['rail', 'inspector', 'values', 'hideSetup', 'inputShape'].map(name => localStorage.getItem('unqlock.sse.' + name))).toEqual(['500', null, 'false', 'true', 'body']);
  expect(store.navigationTabs).toBe('native');

  pick({ name:'huge.json', size:2 * 1024 * 1024, text:async () => '' }); await settle();
  expect(importStatus()).toMatch(/larger than 1 MB/);

  // A partial file only offers the sections it contains.
  paste('{"unqlock":1,"settings":{"environment":{"badge":true}}}');
  expect(boxes().map(box => box.name)).toEqual(['launcher']);
  click('import-apply'); await settle();
  expect(store.environment.badge).toBe(true);
  expect(store.environment.groups).toEqual(incoming.settings.environment.groups);
  expect(store.floating).toEqual({ enabled:true, mode:'fixed', corner:'bottom-right' });

  // The home switch alone is not a Component style section.
  paste('{"unqlock":1,"settings":{"appearance":{"enabled":false},"floating":{"enabled":true}}}');
  expect(boxes().map(box => box.name)).toEqual(['launcher']);
});
