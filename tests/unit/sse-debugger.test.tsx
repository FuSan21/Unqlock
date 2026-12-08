import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { historyKey, readRuns, writeRuns } from '@/lib/sse-history';
import type { SseRequest } from '@/lib/sse-run';
import type { ServiceLog } from '@/lib/service-logs';
import { apiNames, byId, click, press, query, settle, type ApiName, type as typeInto } from './harness';
import { entry, log } from './sse-fixture';

// The debugger window draws lanes with ResizeObserver and copies with the clipboard, neither in jsdom.
beforeEach(() => {
  // The window keeps its switches in its own storage; each test starts without them.
  localStorage.clear();
  (globalThis as Record<string, unknown>).ResizeObserver = class { observe() {} disconnect() {} };
  Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{ writeText:vi.fn(async () => {}) } });
});

const context = {
  url:'https://acme-staging.unqork.io/ide/builder/workspaces/w/modules/646125c9ce236b1c9e80986d',
  moduleId:'646125c9ce236b1c9e80986d', title:'Application: Update (API)', host:'acme-staging.unqork.io',
  identity:{ mode:'designer', designerRole:'Viewer', expressRole:'' }
};
const success = (request: SseRequest) => ({
  ok:true, status:200, ms:317, headers:{ 'x-assume-role':'Administrator', 'x-service-log-id':'6ae7e4bcf8cab860cdbcca9a' },
  body:{ data:{ resolved:{ applicationId:'APP-1', status:'done' } }, metadata:{}, validationErrors:[], invalidNavigationPanels:[], eventLog:log },
  sent:{ url:'https://acme-staging.unqork.io/fbu/uapi/modules/' + request.moduleId + '/execute', method:'PUT', headers:{ 'Content-Type':'application/json', 'x-xsrf':'' }, body:{ moduleId:request.moduleId, data:request.data, verbose:true } }
});
const failure = () => ({
  ok:false, status:412, ms:1900, headers:{ 'x-assume-role':'Administrator' },
  body:{ executionError:{ component:'callService', message:'Request failed with status code 500', code:500 }, eventLog:log.slice(0, -1) }
});

interface State { serviceLogs?: ServiceLog[]; logQueries?: string[]; hiddenRoots?: number; titles?: Record<string, string>; open?: { moduleId: string; title: string }; modules?: Record<string, string>; kind?: string; blocked?: boolean; keepRuns?: boolean; roles?: string[]; responses?: ((request: SseRequest) => object)[] }

// The browser's side, which the window uses directly: its builder tab, the unqork.io grant, saved
// environments, and the two functions it injects into the tab's MAIN world.
function setup(apiName: ApiName, state: State = {}) {
  const runs: { request: SseRequest }[] = [];
  const injections: { target: { tabId: number }; world?: string; func: { name: string }; args?: unknown[] }[] = [];
  const listeners = { updated:[] as ((id: number, change: object) => void)[], removed:[] as ((id: number) => void)[], stored:[] as ((changes: object, area: string) => void)[], messages:[] as ((message: object) => void)[] };
  const opened = () => state.open ? { ...context, ...state.open, url:context.url.replace(context.moduleId, state.open.moduleId) } : context;
  const page = () => state.kind === 'production' ? { ...opened(), url:opened().url.replace('acme-staging', 'acme-prod'), host:'acme-prod.unqork.io' } : opened();
  const api = {
    tabs:{
      get:async (id: number) => ({ id, url:page().url }),
      onUpdated:{ addListener:(fn: typeof listeners.updated[number]) => listeners.updated.push(fn), removeListener:() => {} },
      onRemoved:{ addListener:(fn: typeof listeners.removed[number]) => listeners.removed.push(fn), removeListener:() => {} }
    },
    permissions:{ contains:async () => true },
    runtime:{ onMessage:{ addListener:(fn: typeof listeners.messages[number]) => listeners.messages.push(fn), removeListener:() => {} } },
    storage:{
      local:{ get:async () => ({ environment:{ blockProduction:state.blocked === true }, sseDebuggerKeepRuns:state.keepRuns === true }) },
      onChanged:{ addListener:(fn: typeof listeners.stored[number]) => listeners.stored.push(fn), removeListener:() => {} }
    },
    scripting:{ executeScript:async (options: typeof injections[number]) => {
      injections.push(options);
      if (options.func.name === 'readSseContext') return [{ result:{ ...page(), ...(state.roles ? { roles:state.roles } : {}) } }];
      if (options.func.name === 'readSseModule') {
        const id = options.args![0] as string;
        return [{ result:state.modules?.[id] ? { moduleId:id, title:state.modules[id] } : { error:'No module with that ID on this environment.' } }];
      }
      // Service logs, answered as Unqork's endpoint would for the few query forms the window sends.
      if (options.func.name === 'readServiceLogs') {
        const query = options.args![0] as string;
        (state.logQueries ??= []).push(query);
        const params = new URLSearchParams(query);
        const all = state.serviceLogs ?? [];
        if (params.get('_id')) {
          if (state.hiddenRoots) { state.hiddenRoots--; return [{ result:{ ok:true, logs:[] } }]; }
          return [{ result:{ ok:true, logs:all.filter(each => each._id === params.get('_id')) } }];
        }
        if (params.get('rootServiceLogId')) return [{ result:{ ok:true, logs:all.filter(each => each.rootServiceLogId === params.get('rootServiceLogId')) } }];
        const skip = Number(params.get('skip')), limit = Number(params.get('limit'));
        return [{ result:{ ok:true, logs:[...all].sort((a, b) => b.created.localeCompare(a.created)).slice(skip, skip + limit) } }];
      }
      if (options.func.name === 'readModuleTitles') return [{ result:Object.fromEntries((options.args![0] as string[]).filter(id => state.titles?.[id]).map(id => [id, state.titles![id]])) }];
      const request = options.args![0] as SseRequest;
      runs.push({ request });
      return [{ result:(state.responses?.shift() || success)(request) }];
    } }
  };
  const contexts = () => injections.filter(injection => injection.func.name === 'readSseContext').length;
  return { api, runs, injections, contexts, listeners };
}

async function renderDebugger(apiName: ApiName, api: object, query = 'tab=7') {
  vi.resetModules();
  history.replaceState(null, '', 'https://extension.test/sse.html?' + query);
  (globalThis as Record<string, unknown>)[apiName] = api;
  const { Debugger } = await import('@/popup/sse/Debugger');
  const result = render(<Debugger />);
  await settle();
  return result;
}

const runButton = () => byId<HTMLButtonElement>('run-module');
const mark = (key: string, kind: string) => query(`.lane[data-key="${key}"] [data-kind="${kind}"]`);
const tab = (name: string) => query(`[role="tab"][id="view-tab-${name}"]`);

test.each(apiNames)('runs the module and shows its steps, changes, output and raw response (%s)', async apiName => {
  const { api, runs, injections } = setup(apiName);
  await renderDebugger(apiName, api);
  expect(query('h1').textContent).toBe('Application: Update (API)');
  expect(document.title).toBe('Application: Update (API) · Unqlock debugger');
  expect(query('.env').textContent).toBe('STAGING');
  // Run as starts from Unqork's own choice.
  expect(query<HTMLSelectElement>('select[aria-label="Identity"]').value).toBe('designer');
  expect(query<HTMLInputElement>('input[aria-label="Role"]').value).toBe('Viewer');
  expect(query('.state').textContent).toMatch(/The input is empty, so it runs with no data/);

  typeInto('sse-input', '{"applicationId":"APP-1"}');
  expect(byId('sse-input-meta').textContent).toBe('Valid JSON1 field');
  click(runButton()); await settle();
  expect(runs).toHaveLength(1);
  expect(runs[0].request).toEqual({ url:context.url, moduleId:context.moduleId, data:{ applicationId:'APP-1' }, shape:'data', submissionId:undefined, validate:false, hydrate:false, save:false, mode:'designer', role:'Viewer' });
  // Both read and run the window's own tab, in its MAIN world.
  expect(injections.map(injection => [injection.target.tabId, injection.world, injection.func.name])).toEqual([[7, 'MAIN', 'readSseContext'], [7, 'MAIN', 'runSseExecute']]);

  // The outcome in one line, and no callout for a clean run.
  expect(query('.outcome').textContent).toBe('200Ran as Administrator · 317 ms · 3 steps · 5 values set');
  expect(document.querySelector('.callout')).toBeNull();
  expect(document.querySelectorAll('.lane')).toHaveLength(7);
  expect(document.querySelectorAll('.lanes-head [role="columnheader"]')).toHaveLength(4);
  expect(query('[data-kind="wait"]').textContent).toBe('4 ms');

  // Selecting a mark opens the inspector with how it got there; Escape closes it.
  click(mark('save', 'set'));
  const inspector = query('.inspector');
  expect(query('.inspector h2').textContent).toBe('save');
  expect(query('.inspector .lead').textContent).toBe('Set a value in step 3, caused by buildFlags.');
  expect([...inspector.querySelectorAll('.path li')].map(item => item.querySelector('.mono')?.textContent)).toEqual(['init', 'buildFlags', 'save']);
  expect(query('.lanes').hasAttribute('data-focused')).toBe(true);
  expect(mark('save', 'set').getAttribute('aria-pressed')).toBe('true');
  // The chain stays bright and the rest fades.
  expect([mark('init', 'queued'), mark('buildFlags', 'ran'), mark('env', 'set')].map(each => each.hasAttribute('data-related'))).toEqual([true, true, false]);
  // The path moves the selection.
  click(within(inspector).getByRole('button', { name:'init' }));
  expect(query('.inspector h2').textContent).toBe('init');
  // Its edge widens it with Left, stops where the lanes keep 240 px, is remembered, and resets on a double-click.
  const edge = query('[role="separator"][aria-label="Resize details panel"]');
  edge.parentElement!.getBoundingClientRect = () => ({ left:0, right:1000, width:1000 }) as DOMRect;
  press('ArrowLeft', edge);
  expect(edge.getAttribute('aria-valuenow')).toBe('324');
  expect(localStorage.getItem('unqlock.sse.inspector')).toBe('324');
  for (let index = 0; index < 30; index++) press('ArrowLeft', edge);
  expect(edge.getAttribute('aria-valuenow')).toBe('760');
  press('ArrowRight', edge);
  expect(edge.getAttribute('aria-valuenow')).toBe('736');
  fireEvent.doubleClick(edge);
  expect(edge.getAttribute('aria-valuenow')).toBe('300');
  // The component column's edge starts from the width shown and, reset, goes back to the stylesheet's.
  const column = query('[role="separator"][aria-label="Resize component names"]');
  column.parentElement!.getBoundingClientRect = () => ({ left:0, right:204, width:204 }) as DOMRect;
  column.closest('.view')!.getBoundingClientRect = () => ({ left:0, right:900, width:900 }) as DOMRect;
  press('ArrowRight', column);
  expect(query('.lanes').style.getPropertyValue('--lane-key')).toBe('228px');
  fireEvent.doubleClick(column);
  expect(query('.lanes').style.getPropertyValue('--lane-key')).toBe('');
  press('Escape', document.body);
  expect(document.querySelector('.inspector')).toBeNull();

  // The filter applies to lanes, and follows to Changes.
  typeInto(query('input[type="search"]'), 'sa');
  expect([...document.querySelectorAll('.lane')].map(lane => lane.getAttribute('data-key'))).toEqual(['save']);
  typeInto(query('input[type="search"]'), '');

  click(tab('changes'));
  expect(tab('changes').textContent).toBe('Changes5');
  expect([...document.querySelectorAll('.changes h3')].map(head => head.textContent)).toEqual(['Step 1 3 values · 1 ms', 'Step 2 no changes', 'Step 3 2 values · 8 ms']);
  const row = [...document.querySelectorAll<HTMLButtonElement>('.change-row')].find(button => button.textContent?.startsWith('save'))!;
  expect(row.textContent).toBe('saveby buildFlagstrue');
  click(row);
  expect(row.getAttribute('aria-expanded')).toBe('true');
  click(within(row.parentElement!).getByRole('button', { name:'Show in steps' }));
  expect(tab('steps').getAttribute('aria-selected')).toBe('true');
  expect(query('.inspector h2').textContent).toBe('save');

  click(tab('output'));
  expect(query('[aria-label="Resolved data"]').textContent).toMatch(/applicationId: "APP-1"/);
  click(tab('raw'));
  expect(query('.raw .request-line').textContent).toBe('PUT https://acme-staging.unqork.io/fbu/uapi/modules/646125c9ce236b1c9e80986d/execute');
  expect(query('.raw').textContent).toMatch(/x-service-log-id6ae7e4bcf8cab860cdbcca9a/);
  click(within(query('.raw')).getByRole('button', { name:'Copy request as fetch' })); await settle();
  expect((navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatch(/^await \(await fetch\("https:\/\/acme-staging/);

  // Alt+1 goes back to Steps; the run is in the history.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'1', altKey:true, bubbles:true }));
  await settle();
  expect(tab('steps').getAttribute('aria-selected')).toBe('true');
  expect(document.querySelectorAll('.runs li')).toHaveLength(1);
});

test.each(apiNames)('a failed run names the component that stopped it and selects its failure (%s)', async apiName => {
  const { api, runs } = setup(apiName, { responses:[failure, success] });
  await renderDebugger(apiName, api);
  click(runButton()); await settle();
  expect(query('.outcome').textContent).toBe('412Stopped at callService · ran as Administrator · 1.90 s · step 3 of 3');
  expect(query('.outcome').getAttribute('data-state')).toBe('fail');
  expect(query('.callout').textContent).toMatch(/^callService stopped the run in step 3\.Request failed with status code 500 · Code 500/);
  // The failure is selected, so its lane is in view with the error and the open wait that led to it.
  expect(query('.inspector h2').textContent).toBe('callService');
  expect(query('.inspector .error-text').textContent).toMatch(/Request failed with status code 500/);
  expect(query('[data-kind="wait"]').textContent).toBe('no finish');

  // A second run joins the history; the first can be shown again.
  click(runButton()); await settle();
  expect(runs).toHaveLength(2);
  const history = [...document.querySelectorAll<HTMLButtonElement>('.runs .run-entry')];
  expect(history.map(button => button.querySelector('[data-state]')?.textContent)).toEqual(['200', '412']);
  click(history[1]);
  expect(query('.outcome .status').textContent).toBe('412');
});

test('input that is not valid JSON names the line and runs nothing', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  typeInto('sse-input', '{\n  "a": 1,\n}');
  expect(byId('sse-input').getAttribute('aria-invalid')).toBe('true');
  expect(byId('sse-input-meta').textContent).toBe('Unexpected "}" · line 3');
  click(runButton()); await settle();
  expect(runs).toHaveLength(0);
  expect(query('.notice').textContent).toBe('Fix the input first: Unexpected "}" (line 3).');
  expect(document.activeElement?.id).toBe('sse-input');
});

test.each(apiNames)('production asks before every run, and blocked production cannot run (%s)', async apiName => {
  const { api, runs } = setup(apiName, { kind:'production' });
  await renderDebugger(apiName, api);
  expect(query('.env').textContent).toBe('Production');
  click(runButton()); await settle();
  expect(runs).toHaveLength(0);
  expect(query('.confirm').textContent).toMatch(/runs Application: Update \(API\) on production \(acme-prod\.unqork\.io\)/);
  click(within(query('.confirm')).getByRole('button', { name:'Cancel' }));
  expect(document.querySelector('.confirm')).toBeNull();
  expect(document.activeElement).toBe(runButton());
  click(runButton()); await settle();
  click(within(query('.confirm')).getByRole('button', { name:'Run on production' })); await settle();
  expect(runs).toHaveLength(1);

  cleanup();
  const blocked = setup(apiName, { kind:'production', blocked:true });
  await renderDebugger(apiName, blocked.api);
  expect(runButton().disabled).toBe(true);
  expect(query('.state').textContent).toMatch(/Production actions are turned off/);
});

test('saving asks first and names the submission', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  click('sse-save');
  expect(runButton().textContent).toMatch(/^Run and save/);
  click(runButton()); await settle();
  expect(query('.confirm').textContent).toBe('The result is saved to a new submission.Run and saveCancel');
  click(within(query('.confirm')).getByRole('button', { name:'Cancel' }));
  typeInto('sse-submission', 'abc123');
  // Ctrl+Enter runs, and confirms an open confirmation.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, bubbles:true })); await settle();
  expect(query('.confirm').textContent).toMatch(/saved to submission abc123, replacing its data/);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, bubbles:true })); await settle();
  expect(runs[0].request).toMatchObject({ save:true, submissionId:'abc123' });
});

test('opening a run puts its input and shape back in the rail without running it', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  const shapes = query('[role="group"][aria-label="Input goes in"]');
  typeInto('sse-input', '{"a":1}');
  click(runButton()); await settle();
  click(within(shapes).getByRole('button', { name:'query' }));
  typeInto('sse-input', '{"b":2}');
  click(runButton()); await settle();
  // The older run is second in the list.
  click(document.querySelectorAll<HTMLButtonElement>('.run-entry')[1]); await settle();
  expect(byId<HTMLTextAreaElement>('sse-input').value).toBe(JSON.stringify({ a:1 }, null, 2));
  expect(within(shapes).getByRole('button', { name:'data' }).getAttribute('aria-pressed')).toBe('true');
  expect([...document.querySelectorAll('.code-fixed')].map(each => each.textContent)).toEqual(['{\n  "data":', '}']);
  click(document.querySelectorAll<HTMLButtonElement>('.run-entry')[0]); await settle();
  expect(byId<HTMLTextAreaElement>('sse-input').value).toBe(JSON.stringify({ b:2 }, null, 2));
  expect(within(shapes).getByRole('button', { name:'query' }).getAttribute('aria-pressed')).toBe('true');
  expect(runs).toHaveLength(2);
});

test('the input shape changes the fixed wrapper and keeps the typed input, and Rerun restores it', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  const shapes = query('[role="group"][aria-label="Input goes in"]');
  const fixed = () => [...document.querySelectorAll('.code-fixed')].map(each => each.textContent);
  expect(within(shapes).getByRole('button', { name:'data' }).getAttribute('aria-pressed')).toBe('true');
  expect(fixed()).toEqual(['{\n  "data":', '}']);
  typeInto('sse-input', '{"id":"7"}');
  click(within(shapes).getByRole('button', { name:'query' }));
  expect(fixed()).toEqual(['{\n  "data": {\n    "_request": {\n      "query":', '    }\n  }\n}']);
  expect(byId<HTMLTextAreaElement>('sse-input').value).toBe('{"id":"7"}');
  click(runButton()); await settle();
  expect(runs[0].request).toMatchObject({ data:{ id:'7' }, shape:'query' });
  expect(localStorage.getItem('unqlock.sse.inputShape')).toBe('query');
  click(within(shapes).getByRole('button', { name:'body' }));
  click(query('.runs .rerun')); await settle();
  expect(runs[1].request).toMatchObject({ data:{ id:'7' }, shape:'query' });
  expect(within(shapes).getByRole('button', { name:'query' }).getAttribute('aria-pressed')).toBe('true');
});

test('Include metadata adds the metadata beside data in every shape, and a run puts it back', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  const shapes = query('[role="group"][aria-label="Input goes in"]');
  const fixed = () => [...document.querySelectorAll('.code-fixed')].map(each => each.textContent);
  expect(document.getElementById('sse-metadata')).toBeNull();
  typeInto('sse-input', '{"id":"7"}');
  click(within(shapes).getByRole('button', { name:'query' }));
  click(byId('sse-metadata-include'));
  expect(localStorage.getItem('unqlock.sse.includeMetadata')).toBe('true');
  expect(fixed()).toEqual(['{\n  "data": {\n    "_request": {\n      "query":', '    }\n  },\n  "metadata":', '}']);
  // Invalid metadata stops the run and says why.
  typeInto('sse-metadata', '{"source":');
  click(runButton()); await settle();
  expect(runs).toHaveLength(0);
  expect(query('.notice').textContent).toMatch(/Fix the metadata first/);
  typeInto('sse-metadata', '{"source":"test"}');
  click(runButton()); await settle();
  expect(runs[0].request).toMatchObject({ data:{ id:'7' }, shape:'query', metadata:{ source:'test' } });
  click(within(shapes).getByRole('button', { name:'data' }));
  expect(fixed()).toEqual(['{\n  "data":', ',\n  "metadata":', '}']);
  // Turned off, the wrapper is as before and no metadata is sent.
  click(byId('sse-metadata-include'));
  expect(fixed()).toEqual(['{\n  "data":', '}']);
  click(runButton()); await settle();
  expect(runs[1].request.metadata).toBeUndefined();
  // Opening the first run turns it back on with its metadata; opening the second turns it off again.
  click(document.querySelectorAll<HTMLButtonElement>('.run-entry')[1]); await settle();
  expect(byId<HTMLInputElement>('sse-metadata-include').checked).toBe(true);
  expect(byId<HTMLTextAreaElement>('sse-metadata').value).toBe(JSON.stringify({ source:'test' }, null, 2));
  click(document.querySelectorAll<HTMLButtonElement>('.run-entry')[0]); await settle();
  expect(byId<HTMLInputElement>('sse-metadata-include').checked).toBe(false);
});

test('without Keep past runs, runs stay in the window, and turning it on and off saves and deletes them', async () => {
  const day = 24 * 60 * 60 * 1000;
  writeRuns(localStorage, [{ id:'stale', at:Date.now() - day, title:context.title, moduleId:context.moduleId,
    request:{ url:context.url, moduleId:context.moduleId, data:{}, shape:'data', mode:'designer', role:'Viewer' }, response:failure() }]);
  const { api, listeners } = setup('chrome');
  await renderDebugger('chrome', api);
  // Off, a window shows no saved runs and deletes any left behind.
  expect(localStorage.getItem(historyKey)).toBeNull();
  expect(query('.runs').textContent).toMatch(/Runs from this window appear here\. They are kept only while it is open\./);
  typeInto('sse-input', '{"a":1}');
  click(runButton()); await settle();
  expect(document.querySelectorAll('.runs li')).toHaveLength(1);
  expect(localStorage.getItem(historyKey)).toBeNull();

  // Turned on in Debug tools, the window saves the run it already has.
  listeners.stored.forEach(fn => fn({ sseDebuggerKeepRuns:{ newValue:true } }, 'local')); await settle();
  expect(readRuns(localStorage).map(each => each.request.data)).toEqual([{ a:1 }]);
  expect(document.querySelectorAll('.runs li')).toHaveLength(1);
  // Turned off, the saved runs are deleted and this window keeps its own.
  listeners.stored.forEach(fn => fn({ sseDebuggerKeepRuns:{ newValue:false } }, 'local')); await settle();
  expect(localStorage.getItem(historyKey)).toBeNull();
  expect(document.querySelectorAll('.runs li')).toHaveLength(1);
});

test('with Keep past runs, past runs outlast the window, follow other windows, and Clear removes them', async () => {
  const { api, runs } = setup('chrome', { keepRuns:true });
  await renderDebugger('chrome', api);
  typeInto('sse-input', '{"a":1}');
  click(runButton()); await settle();
  typeInto('sse-input', '{"b":2}');
  click(runButton()); await settle();
  expect(readRuns(localStorage).map(each => each.request.data)).toEqual([{ b:2 }, { a:1 }]);

  // A new window lists them, shows a stored run's result worked out again, and reruns it.
  cleanup();
  await renderDebugger('chrome', api);
  expect(document.querySelectorAll('.runs li')).toHaveLength(2);
  click(document.querySelectorAll<HTMLButtonElement>('.run-entry')[1]); await settle();
  expect(query('.outcome .status').textContent).toBe('200');
  expect(mark('callService', 'wait')).toBeTruthy();
  click(document.querySelectorAll<HTMLButtonElement>('.runs .rerun')[1]); await settle();
  expect(runs[2].request).toMatchObject({ data:{ a:1 } });
  expect(readRuns(localStorage)).toHaveLength(3);

  // A run another window saved, from an earlier day, appears with its date.
  const stored = readRuns(localStorage);
  const yesterday = { ...stored[0], id:'other-window', at:Date.now() - 24 * 60 * 60 * 1000 };
  writeRuns(localStorage, [...stored, yesterday]);
  window.dispatchEvent(new StorageEvent('storage', { key:historyKey }));
  await settle();
  expect(document.querySelectorAll('.runs li')).toHaveLength(4);
  expect(document.querySelectorAll('.run-entry')[3].textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}:\d{2}/);

  click(within(query('.runs')).getByRole('button', { name:'Clear' })); await settle();
  expect(localStorage.getItem(historyKey)).toBeNull();
  expect(query('.runs').textContent).toMatch(/Your last 10 runs appear here, kept for 30 days or until you clear them/);
});

test.each(apiNames)('Stop and Escape end the wait for a run in flight (%s)', async apiName => {
  const { api } = setup(apiName);
  // The tab answers a run only when it is stopped, as a long run would.
  const execute = api.scripting.executeScript;
  let release: ((value: { result: object }[]) => void) | undefined;
  const stops: unknown[] = [];
  api.scripting.executeScript = async (options: Parameters<typeof execute>[0]): Promise<{ result: object }[]> => {
    if (options.func.name === 'runSseExecute') return new Promise<{ result: object }[]>(resolve => { release = resolve; });
    if (options.func.name === 'stopSseExecute') {
      stops.push(options.args![0]);
      release?.([{ result:{ ok:false, ms:4200, headers:{}, body:null, error:'You stopped waiting for this run. Unqork may still finish it on the server.' } }]);
      return [{ result:true as unknown as object }];
    }
    return execute(options);
  };
  await renderDebugger(apiName, api);
  for (const how of ['button', 'escape']) {
    click(runButton()); await settle();
    const stopButton = byId<HTMLButtonElement>('stop-run');
    expect(document.getElementById('run-module')).toBeNull();
    expect(query('.progress').hasAttribute('data-running')).toBe(true);
    if (how === 'button') click(stopButton);
    else press('Escape', document.body);
    await settle();
    expect(document.getElementById('stop-run')).toBeNull();
    expect(query('.outcome .status').textContent).toBe('No response');
    expect(query('.callout').textContent).toMatch(/You stopped waiting for this run\. Unqork may still finish it on the server\./);
    expect(document.activeElement).toBe(runButton());
  }
  // Each Stop named the run in flight, and each stopped run is listed.
  expect(stops).toHaveLength(2);
  expect(stops[0]).not.toBe(stops[1]);
  expect(document.querySelectorAll('.runs li')).toHaveLength(2);
});

test('a run too large to save in full is kept trimmed, listed, and can be rerun', async () => {
  // Storage that refuses any list holding an event log, as a full quota would for a big module.
  const setItem = Storage.prototype.setItem;
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key === historyKey && value.includes('eventLog')) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  try {
    const { api, runs } = setup('chrome', { keepRuns:true });
    await renderDebugger('chrome', api);
    typeInto('sse-input', '{"a":1}');
    click(runButton()); await settle();
    // This window still has everything, and says only part of it is kept.
    expect(mark('callService', 'wait')).toBeTruthy();
    expect(query('.result').textContent).toMatch(/This run is too large to save in full\. Once this window closes, only its input, options and result are kept\./);
    const outcome = query('.outcome').textContent;
    expect(readRuns(localStorage)[0]).toMatchObject({ trimmed:true, request:{ data:{ a:1 } } });

    // A new window lists it with the same result line, explains what is missing, and reruns it.
    cleanup();
    await renderDebugger('chrome', api);
    click(query('.run-entry')); await settle();
    expect(query('.outcome').textContent).toBe(outcome);
    expect(query('.state.trimmed').textContent).toMatch(/^Steps, changes, output and the raw response weren’t saved for this run\. They were too large for the browser’s storage, so only its input, options and result were kept\. Rerun it to see them again\./);
    expect(document.querySelector('[role="tablist"][aria-label="Run views"]')).toBeNull();
    click(within(query('.state.trimmed')).getByRole('button', { name:'Rerun' })); await settle();
    expect(runs[1].request).toMatchObject({ data:{ a:1 } });
    expect(mark('callService', 'wait')).toBeTruthy();
  } finally { spy.mockRestore(); }
});

test('a run too large to save at all stays listed in its window after later runs and other windows’ saves', async () => {
  // Storage that refuses any list holding this input, as a full quota would for an input too large to keep.
  const setItem = Storage.prototype.setItem;
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key === historyKey && value.includes('too-large')) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  try {
    const { api } = setup('chrome', { keepRuns:true });
    await renderDebugger('chrome', api);
    typeInto('sse-input', '{"pad":"too-large"}');
    click(runButton()); await settle();
    expect(query('.result').textContent).toMatch(/This run is too large to save, so it is gone once this window closes\./);
    typeInto('sse-input', '{"a":1}');
    click(runButton()); await settle();
    expect(document.querySelectorAll('.runs li')).toHaveLength(2);
    expect(readRuns(localStorage)).toHaveLength(1);
    // Another window saves or clears; this window keeps the run it alone holds.
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key:historyKey })); });
    await settle();
    expect(document.querySelectorAll('.runs li')).toHaveLength(2);
  } finally { spy.mockRestore(); }
});

test('a window drops stored runs older than 30 days when it opens', async () => {
  const { api } = setup('chrome', { keepRuns:true });
  const day = 24 * 60 * 60 * 1000;
  const stored = (id: string, at: number) => ({ id, at, title:context.title, moduleId:context.moduleId,
    request:{ url:context.url, moduleId:context.moduleId, data:{}, shape:'data' as const, mode:'designer' as const, role:'Viewer' }, response:failure() });
  localStorage.setItem(historyKey, JSON.stringify([stored('recent', Date.now() - 29 * day), stored('stale', Date.now() - 31 * day)]));
  await renderDebugger('chrome', api);
  expect(document.querySelectorAll('.runs li')).toHaveLength(1);
  expect(readRuns(localStorage).map(each => each.id)).toEqual(['recent']);
  expect(JSON.parse(localStorage.getItem(historyKey)!).map((each: { id: string }) => each.id)).toEqual(['recent']);
});

test.each(apiNames)('Rerun puts a past run’s input and options back and runs it again (%s)', async apiName => {
  const { api, runs } = setup(apiName);
  await renderDebugger(apiName, api);
  typeInto('sse-input', '{"a":1}');
  click(query('.options input[type="checkbox"]'));
  typeInto('sse-submission', 'sub-1');
  click(runButton()); await settle();
  typeInto('sse-input', '{"b":2}');
  click(query('.options input[type="checkbox"]'));
  typeInto('sse-submission', '');
  click(runButton()); await settle();
  expect(runs.map(each => each.request.data)).toEqual([{ a:1 }, { b:2 }]);
  // The older run is second in the history.
  click(document.querySelectorAll<HTMLButtonElement>('.runs .rerun')[1]); await settle();
  expect(runs).toHaveLength(3);
  expect(runs[2].request).toMatchObject({ data:{ a:1 }, submissionId:'sub-1', validate:true });
  expect(byId<HTMLTextAreaElement>('sse-input').value).toBe(JSON.stringify({ a:1 }, null, 2));
  expect(byId<HTMLInputElement>('sse-submission').value).toBe('sub-1');
});

test('Rerun of a run that saved asks first, and the confirmation stays up', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  click('sse-save');
  click(runButton()); await settle();
  click(within(query('.confirm')).getByRole('button', { name:'Run and save' })); await settle();
  click('sse-save');
  click(query('.runs .rerun')); await settle();
  expect(runs).toHaveLength(1);
  expect(byId<HTMLInputElement>('sse-save').checked).toBe(true);
  expect(query('.confirm').textContent).toBe('The result is saved to a new submission.Run and saveCancel');
  click(within(query('.confirm')).getByRole('button', { name:'Run and save' })); await settle();
  expect(runs).toHaveLength(2);
});

test.each(apiNames)('In values finds components by the values they set, and setup lanes can be hidden (%s)', async apiName => {
  const { api } = setup(apiName);
  await renderDebugger(apiName, api);
  click(runButton()); await settle();
  const lanes = () => [...document.querySelectorAll('.lane')].map(lane => lane.getAttribute('data-key'));
  const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('.viewbar .switch')].find(each => name.test(each.textContent || ''))!;
  // Keys alone: nothing is called "staging".
  typeInto(query('input[type="search"]'), 'staging');
  expect(document.querySelector('.lane')).toBeNull();
  click(button(/^In values/));
  expect(button(/^In values/).getAttribute('aria-pressed')).toBe('true');
  expect(query('input[type="search"]').getAttribute('placeholder')).toBe('Filter keys and values');
  expect(lanes()).toEqual(['env']);
  expect(mark('env', 'set').hasAttribute('data-found')).toBe(true);
  // It follows to Changes, and is remembered by the window.
  click(tab('changes'));
  expect([...document.querySelectorAll('.change-key')].map(key => key.textContent)).toEqual(['env']);
  expect(localStorage.getItem('unqlock.sse.values')).toBe('true');
  click(tab('steps'));
  typeInto(query('input[type="search"]'), '');

  // env and vars only received setup values.
  expect(button(/^Hide setup values/).textContent).toBe('Hide setup values 2');
  click(button(/^Hide setup values/));
  expect(lanes()).toEqual(['init', 'buildFlags', 'callService', 'validate', 'save']);
  click(query('.mode button:last-child'));
  expect([...document.querySelectorAll('.event-list .row-button')].map(each => each.textContent)).not.toContain('env');
  click(button(/^Hide setup values/));
  expect([...document.querySelectorAll('.event-list .row-button')].map(each => each.textContent)).toContain('env');
});

test('slow runs and waits carry a Slow badge, and the outcome links to the slowest', async () => {
  const slowLog = [
    entry(0, 'addTrigger', '__setup__', 'calc', 'calculator', 0),
    entry(1, 'executeComponent', '__setup__', 'calc', 'calculator', 0),
    entry(1, 'setData', 'calc', 'total', 'hidden', 250, { value:3 }),
    entry(1, 'executeComponentAsyncStart', 'calc', 'plug', 'plugin', 300),
    entry(2, 'executeComponentAsyncFinish', 'plug', 'plug', 'plugin', 3800)
  ];
  const { api } = setup('chrome', { responses:[request => ({ ...success(request), body:{ data:{}, eventLog:slowLog } })] });
  await renderDebugger('chrome', api);
  click(runButton()); await settle();
  expect([...document.querySelectorAll('.lanes .slow')].map(badge => badge.closest('.lane')!.getAttribute('data-key'))).toEqual(['calc', 'plug']);
  expect(mark('calc', 'ran').getAttribute('aria-label')).toBe('calc ran in step 2, slow: 300 ms');
  const link = within(query('.outcome')).getByRole('button', { name:'2 slow' });
  click(link);
  expect(query('.inspector h2').textContent).toBe('plug');
  expect(query('.inspector .lead + .lead').textContent).toBe('Slow Took 3.50 s. A wait usually needs under 3.00 s.');
  click(query('.mode button:last-child'));
  expect([...document.querySelectorAll('.event-list .slow')]).toHaveLength(2);
});

test('follows the builder tab and says when it closes', async () => {
  const { api, contexts, listeners } = setup('browser');
  await renderDebugger('browser', api);
  expect(contexts()).toBe(1);
  listeners.updated.forEach(fn => fn(7, { url:context.url + '/x' })); await settle();
  listeners.updated.forEach(fn => fn(8, { url:'https://other.test/' })); await settle();
  expect(contexts()).toBe(2);
  listeners.removed.forEach(fn => fn(7)); await settle();
  expect(query('.state[role="alert"]').textContent).toMatch(/builder tab this window belongs to was closed/);
  expect(runButton().disabled).toBe(true);
  click(within(query('.state')).getByRole('button', { name:'Reconnect' })); await settle();
  expect(contexts()).toBe(3);
});

test('a window opened without a tab says so', async () => {
  const { api, injections } = setup('chrome');
  await renderDebugger('chrome', api, '');
  expect(query('.state[role="alert"]').textContent).toMatch(/opened without a builder tab/);
  expect(injections).toHaveLength(0);
});

// Firefox offers no full screen of its own for popup windows, so the window has a button that asks for it.
test('Full screen asks the page to fill the screen, and leaves it again', async () => {
  let element: Element | null = null;
  Object.defineProperty(document, 'fullscreenEnabled', { configurable:true, value:true });
  Object.defineProperty(document, 'fullscreenElement', { configurable:true, get:() => element });
  document.documentElement.requestFullscreen = vi.fn(async () => { element = document.documentElement; document.dispatchEvent(new Event('fullscreenchange')); });
  document.exitFullscreen = vi.fn(async () => { element = null; document.dispatchEvent(new Event('fullscreenchange')); });
  try {
    const { api } = setup('browser');
    await renderDebugger('browser', api);
    const button = byId('sse-fullscreen');
    expect([button.textContent, button.getAttribute('aria-pressed')]).toEqual(['Full screen', 'false']);
    click(button); await settle();
    expect(document.documentElement.requestFullscreen).toHaveBeenCalled();
    expect([button.textContent, button.getAttribute('aria-pressed')]).toEqual(['Exit full screen', 'true']);
    click(button); await settle();
    expect(document.exitFullscreen).toHaveBeenCalled();
    expect(button.textContent).toBe('Full screen');
  } finally {
    delete (document as { fullscreenEnabled?: boolean }).fullscreenEnabled;
    delete (document as { fullscreenElement?: Element }).fullscreenElement;
  }
});

// Run as offers the environment's roles, read from the builder tab with its context.
test.each(apiNames)('Run as picks a role from the environment’s roles, and falls back to typing one (%s)', async apiName => {
  const { api, runs } = setup(apiName, { roles:['Administrator', 'Underwriter'] });
  await renderDebugger(apiName, api);
  const role = () => query<HTMLSelectElement>('select[aria-label="Role"]');
  // Unqork's saved choice is kept at the top when the environment lacks it.
  expect([...role().options].map(option => option.value)).toEqual(['Viewer', 'Administrator', 'Underwriter']);
  expect(role().value).toBe('Viewer');
  typeInto(role(), 'Underwriter');
  click(runButton()); await settle();
  expect(runs[0].request).toMatchObject({ mode:'designer', role:'Underwriter' });
  // Express starts with the account's own role, which sends none.
  typeInto(query('select[aria-label="Identity"]'), 'express');
  expect([...role().options].map(option => option.textContent)).toEqual(['Account’s own role', 'Administrator', 'Underwriter']);
  expect(role().value).toBe('');
  click(runButton()); await settle();
  expect(runs[1].request).toMatchObject({ mode:'express', role:'' });
});

test('without a role list, Run as takes a typed role', async () => {
  const { api } = setup('chrome');
  await renderDebugger('chrome', api);
  const role = query<HTMLInputElement>('input[aria-label="Role"]');
  expect(role.title).toMatch(/Couldn’t load the environment’s roles/);
});

test('the module ID is shown in full, and copying it says so beside it', async () => {
  const { api } = setup('chrome');
  await renderDebugger('chrome', api);
  const id = query('.module-id');
  expect(id.textContent).toBe(context.moduleId);
  expect(query('.copied').textContent).toBe('');
  click(id); await settle();
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(context.moduleId);
  expect([id.textContent, query('.copied').textContent]).toEqual([context.moduleId, 'Copied']);
});

test.each(apiNames)('an edited module ID loads that module’s name and runs it until the builder’s module is chosen again (%s)', async apiName => {
  const other = '0123456789abcdef01234567';
  const { api, runs, injections, listeners } = setup(apiName, { modules:{ [other]:'Applicant: Lookup' } });
  await renderDebugger(apiName, api);
  click('sse-edit-module');
  const field = byId<HTMLInputElement>('sse-module-id');
  expect(field.value).toBe(context.moduleId);
  expect(document.activeElement).toBe(field);

  // Not an ID: refused without asking the tab.
  typeInto(field, 'not-an-id');
  fireEvent.submit(field.form!); await settle();
  expect(byId('sse-module-id-error').textContent).toMatch(/24 characters/);
  expect(injections.some(injection => injection.func.name === 'readSseModule')).toBe(false);

  // An ID that names no module stays in the editor with the tab's answer.
  typeInto(field, 'ffffffffffffffffffffffff');
  fireEvent.submit(field.form!); await settle();
  expect(byId('sse-module-id-error').textContent).toBe('No module with that ID on this environment.');
  expect(query('h1').textContent).toBe('Application: Update (API)');

  // Escape closes the editor without closing anything else, and Edit takes focus back.
  press('Escape', field); await settle();
  expect(document.getElementById('sse-module-id')).toBeNull();
  expect(document.activeElement).toBe(byId('sse-edit-module'));

  click('sse-edit-module');
  typeInto('sse-module-id', ' ' + other.toUpperCase() + ' ');
  fireEvent.submit(byId('sse-module-id').closest('form')!); await settle();
  expect(injections.filter(injection => injection.func.name === 'readSseModule').map(injection => [injection.target.tabId, injection.world, injection.args])).toEqual([[7, 'MAIN', ['ffffffffffffffffffffffff']], [7, 'MAIN', [other]]]);
  expect(query('h1').textContent).toBe('Applicant: Lookup');
  expect(query('.module-id').textContent).toBe(other);
  expect(document.title).toBe('Applicant: Lookup · Unqlock debugger');

  // Runs go to the chosen module, from the builder tab's page.
  click(runButton()); await settle();
  expect(runs[0].request).toMatchObject({ url:context.url, moduleId:other });
  expect(document.querySelector('.result .notice')).toBeNull();

  // Open in Unqlock debugger, chosen again in the tab, goes back to the builder's module, and the earlier run is
  // now another module's. A message for another tab's window changes nothing.
  for (const listener of listeners.messages) listener({ type:'sse.follow', tab:8 }); await settle();
  expect(query('h1').textContent).toBe('Applicant: Lookup');
  for (const listener of listeners.messages) listener({ type:'sse.follow', tab:7 }); await settle();
  expect(query('h1').textContent).toBe('Application: Update (API)');
  expect(query('.module-id').textContent).toBe(context.moduleId);
  expect(query('.result .notice').textContent).toMatch(/This run was for Applicant: Lookup, not the module this window runs now/);
  click(runButton()); await settle();
  expect(runs[1].request.moduleId).toBe(context.moduleId);
});

test.each(apiNames)('the window stays on its module as the builder tab opens others, until the host changes (%s)', async apiName => {
  const state: State = {};
  const { api, runs, listeners } = setup(apiName, state);
  await renderDebugger(apiName, api);
  const navigate = async () => { for (const listener of listeners.updated) listener(7, { status:'complete' }); await settle(); };

  state.open = { moduleId:'0123456789abcdef01234567', title:'Applicant: Lookup' };
  await navigate();
  expect(query('h1').textContent).toBe('Application: Update (API)');
  // Runs go from the page the tab is on now.
  click(runButton()); await settle();
  expect(runs[0].request).toMatchObject({ moduleId:context.moduleId, url:context.url.replace(context.moduleId, '0123456789abcdef01234567') });

  // A module ID belongs to its environment: on another host the window takes the tab's module.
  state.kind = 'production';
  await navigate();
  expect(query('h1').textContent).toBe('Applicant: Lookup');
});

// A confirmation approves only what it showed: when the builder moves to a production module, it is withdrawn.
test('a held Ctrl+Enter does not approve the confirmation its first press opened', async () => {
  const { api, runs } = setup('chrome');
  await renderDebugger('chrome', api);
  click('sse-save');
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, bubbles:true })); await settle();
  expect(query('.confirm').textContent).toMatch(/saved to a new submission/);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, repeat:true, bubbles:true })); await settle();
  expect(runs).toHaveLength(0);
  expect(query('.confirm').textContent).toMatch(/saved to a new submission/);
});

test('a change in Environments applies at once, without a reload of the builder tab', async () => {
  const state: State = { kind:'production' };
  const { api, listeners } = setup('chrome', state);
  await renderDebugger('chrome', api);
  expect(runButton().disabled).toBe(false);
  state.blocked = true;
  listeners.stored.forEach(fn => fn({ environment:{ newValue:{} } }, 'local')); await settle();
  expect(runButton().disabled).toBe(true);
  expect(runButton().title).toMatch(/Production actions are turned off/);
});

test('roles are fetched once per host, and a moving tab keeps them', async () => {
  const { api, injections, listeners } = setup('chrome', { roles:['Administrator', 'Viewer'] });
  await renderDebugger('chrome', api);
  listeners.updated.forEach(fn => fn(7, { url:context.url })); await settle();
  const reads = injections.filter(injection => injection.func.name === 'readSseContext');
  expect(reads.map(injection => injection.args)).toEqual([[''], ['acme-staging.unqork.io']]);
  expect([...query<HTMLSelectElement>('select[aria-label="Role"]').options].map(option => option.value)).toEqual(['Administrator', 'Viewer']);
});

test('a pending confirmation is withdrawn when the builder tab moves', async () => {
  const state: State = {};
  const { api, runs, listeners } = setup('chrome', state);
  await renderDebugger('chrome', api);
  click('sse-save');
  click(runButton()); await settle();
  expect(query('.confirm').textContent).toMatch(/saved to a new submission/);
  state.kind = 'production';
  listeners.updated.forEach(fn => fn(7, { url:context.url })); await settle();
  expect(document.querySelector('.confirm')).toBeNull();
  // Ctrl+Enter now asks again, this time naming production, instead of running.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, bubbles:true })); await settle();
  expect(runs).toHaveLength(0);
  expect(query('.confirm').textContent).toMatch(/on production/);
});

// A run's service log: the root the response names, an API module under it that calls a failing service, and a
// second API module, on one time axis.
const logId = '6ae7e4bcf8cab860cdbcca9a';
const apiA = 'aaaaaaaaaaaaaaaaaaaaaaaa', apiB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const stampAt = (ms: number) => new Date(Date.UTC(2026, 11, 8, 19, 0, 0) + ms).toISOString();
const call = (id: string, start: number, end: number, fields: Partial<ServiceLog>): ServiceLog => ({ _id:id, type:'remoteExecuteApi', requestTime:stampAt(start), responseTime:stampAt(end),
  duration:end - start, created:stampAt(end), responseCode:200, responseText:'OK', method:'put', url:'https://acme-staging.unqork.io/fbu/uapi/modules/x/execute', userId:'eric@example.com', ...fields });
const tree = () => [
  call(logId, 0, 3000, { type:'remoteExecute', moduleId:context.moduleId, requestBody:{ data:{ a:1 } }, responseBody:{ data:{ resolved:{ ok:true } } } }),
  call('a1', 100, 2600, { moduleId:apiA, rootServiceLogId:logId, parentServiceLogId:logId, componentKey:'getRequirements' }),
  call('s1', 200, 2500, { type:'service', serviceName:'docusign', moduleId:context.moduleId, responseCode:412, responseText:'Precondition Failed', method:'post',
    url:'https://api.docusign.net/v2/envelopes', componentKey:'callService', rootServiceLogId:logId, parentServiceLogId:'a1' }),
  call('a2', 2700, 2900, { moduleId:apiB, rootServiceLogId:logId, parentServiceLogId:logId })
];
const titles = { [context.moduleId]:'Application: Update (API)', [apiA]:'Get Requirements', [apiB]:'Save Application' };
const items = () => [...document.querySelectorAll('[role="treeitem"]')].map(item => item.querySelector('.call-title')!.textContent);

test.each(apiNames)('a run’s Service log shows every call it made as a tree, with the failing call one click away (%s)', async apiName => {
  const state: State = { serviceLogs:tree(), titles };
  const { api, injections } = setup(apiName, state);
  await renderDebugger(apiName, api);
  click(runButton()); await settle();
  // Nothing is read until the view opens.
  expect(state.logQueries).toBeUndefined();
  click(tab('logs')); await settle();
  expect(state.logQueries).toEqual(['_id=' + logId + '&limit=1', 'rootServiceLogId=' + logId + '&sort=created&skip=0&limit=1000']);
  expect(injections.filter(injection => /^read(ServiceLogs|ModuleTitles)$/.test(injection.func.name)).every(injection => injection.target.tabId === 7 && injection.world === 'MAIN')).toBe(true);
  expect(items()).toEqual(['Application: Update (API)', 'Get Requirements', 'docusign', 'Save Application']);
  expect(query('.calls-summary').textContent).toBe('3.00 s4 calls · 3 modules · 3 levels · 1 failed · most own time in docusign, 2.30 s');
  // The filter and In values of the other views give way to the tree's own.
  expect(document.querySelector('.filter input[aria-label^="Filter component keys"]')).toBeNull();

  click(within(query('.calls-summary')).getByText('1 failed')); await settle();
  expect(byId('call-title').textContent).toBe('docusign');
  expect(query('.inspector .lead').textContent).toBe('External service from callService, called by Get Requirements. 412 Precondition Failed');
  expect(query('.inspector').textContent).toMatch(/Request body Not captured\. Unqork keeps service bodies only when Capture Response & Request Bodies is on/);
  // The parent ID opens that call.
  click(within(query('.inspector')).getByRole('button', { name:'a1' })); await settle();
  expect(byId('call-title').textContent).toBe('Get Requirements');
  press('Escape', document.body); await settle();
  expect(document.getElementById('call-title')).toBeNull();

  click(within(query('.calls-bar')).getByRole('button', { name:/Errors only/ })); await settle();
  expect(items()).toEqual(['Application: Update (API)', 'Get Requirements', 'docusign']);
  click(within(query('.calls-bar')).getByRole('button', { name:/Errors only/ })); await settle();

  // Left collapses a call, Right opens it again.
  const row = document.querySelectorAll<HTMLElement>('[role="treeitem"]')[1];
  press('ArrowLeft', row); await settle();
  expect(items()).toEqual(['Application: Update (API)', 'Get Requirements', 'Save Application']);
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(row.querySelector('.chip')!.textContent).toBe('1 below');
  press('ArrowRight', row); await settle();
  expect(items()).toHaveLength(4);

  // The run's calls, listed in the Service logs tab.
  click(document.querySelectorAll<HTMLElement>('[role="treeitem"]')[3]); await settle();
  click(within(query('.inspector')).getByRole('button', { name:'List this run’s calls in Service logs' })); await settle();
  expect(byId('area-logs').getAttribute('aria-selected')).toBe('true');
  expect(new URLSearchParams(state.logQueries!.at(-1)).get('rootServiceLogId')).toBe(logId);
  expect(state.logQueries!.at(-1)).not.toMatch(/moduleId=|created%3E|created>/);
  expect(document.querySelectorAll('.log-list tbody tr')).toHaveLength(3);
});

test('a run’s service log that Unqork has not written yet is looked for again', async () => {
  const state: State = { serviceLogs:tree(), titles, hiddenRoots:1 };
  const { api } = setup('chrome', state);
  await renderDebugger('chrome', api);
  click(runButton()); await settle();
  click(tab('logs')); await settle();
  expect(query('.result').textContent).toMatch(/Unqork hasn’t written this service log yet\. Checking again…/);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); }); await settle();
  expect(items()).toHaveLength(4);
});

test('a run whose response names no service log says so', async () => {
  const { api } = setup('chrome', { responses:[failure] });
  await renderDebugger('chrome', api);
  click(runButton()); await settle();
  click(tab('logs')); await settle();
  expect(query('.result .empty').textContent).toBe('Unqork’s response named no service log for this run (no x-service-log-id header).');
});

test.each(apiNames)('Service logs searches with the dashboard’s filters, pages, and opens a result as its run’s tree (%s)', async apiName => {
  const older = Array.from({ length:60 }, (_, index) => call('old' + index, -100000 * (index + 1), -100000 * (index + 1) + 40, { type:'remoteExecute', moduleId:context.moduleId }));
  const state: State = { serviceLogs:[...tree(), ...older], titles };
  const { api } = setup(apiName, state);
  await renderDebugger(apiName, api);
  click('area-logs'); await settle();
  expect(query('.result').textContent).toMatch(/Search Unqork’s service logs for this environment/);
  // The module filter starts on the window's module.
  expect(byId<HTMLInputElement>('logs-module').value).toBe(context.moduleId);
  click(within(query('.log-filters')).getByRole('button', { name:'Errors' }));
  click('logs-search'); await settle();
  const sent = new URLSearchParams(state.logQueries![0]);
  expect([sent.get('moduleId'), sent.get('responseCode>'), sent.get('sort'), sent.get('skip'), sent.get('limit')]).toEqual([context.moduleId, '400', '-created', '0', '50']);
  expect(sent.get('created>')).toMatch(/^\d{4}-\d\d-\d\dT/);
  expect(query('.logs-count').textContent).toBe('50 logs · newest first');
  click('logs-more'); await settle();
  expect(new URLSearchParams(state.logQueries!.at(-1)).get('skip')).toBe('50');
  expect(query('.logs-count').textContent).toBe('64 logs · newest first');
  expect(query('.calls-more').textContent).toBe('That’s every log these filters match.');

  // A result opens the tree of the run it belongs to, with that call selected; Escape steps back.
  click(within(query('.log-list')).getByText('docusign').closest('button')!); await settle();
  expect(items()).toHaveLength(4);
  expect(byId('call-title').textContent).toBe('docusign');
  press('Escape', document.body); await settle();
  expect(document.getElementById('call-title')).toBeNull();
  press('Escape', document.body); await settle();
  expect(document.querySelector('.log-list')).toBeTruthy();

  // Body values: as many rows as needed, every one sent; Remove drops a row.
  click(within(query('.log-filters')).getByRole('button', { name:'More filters' }));
  typeInto(query('[aria-label="Request key 1"]'), 'companyName');
  typeInto(query('[aria-label="Request value 1"]'), 'Acme');
  click(within(query('.log-filters')).getByRole('button', { name:'Add request value' }));
  typeInto(query('[aria-label="Request key 2"]'), 'data.state');
  typeInto(query('[aria-label="Request value 2"]'), 'NY');
  click(within(query('.log-filters')).getByRole('button', { name:'Add request value' }));
  click(query('[aria-label="Remove request value 3"]'));
  typeInto(query('[aria-label="Response key 1"]'), 'status');
  typeInto(query('[aria-label="Response value 1"]'), '200');
  click('logs-search'); await settle();
  const bodies = [...new URLSearchParams(state.logQueries!.at(-1)).entries()].filter(([name]) => /Body\./.test(name));
  expect(bodies).toEqual([['requestBody.data.companyName', 'string(Acme),Acme'], ['requestBody.data.state', 'string(NY),NY'], ['responseBody.data.resolved.status', 'string(200),200']]);
  expect(document.querySelectorAll('.body-row')).toHaveLength(3);

  // Ctrl+Enter searches here; a filter that cannot be sent says why.
  typeInto('logs-module', 'nope');
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', ctrlKey:true, bubbles:true })); await settle();
  expect(query('.log-actions .module-error').textContent).toBe('A module ID is 24 characters, 0–9 and a–f.');
});
