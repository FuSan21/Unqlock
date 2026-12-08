import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { keptDays, keptRuns } from '@/lib/sse-history';
import { inputShapes, inputWrapper, outcome as outcomeOf, parseInput, type IdentityMode, type InputShape, type SseContext, type SseRequest, type SseResponse } from '@/lib/sse-run';
import { buildTrace, duration } from '@/lib/sse-trace';
import { params } from '../runtime';
import { emptyFilters, type LogFilters, type ServiceLog } from '@/lib/service-logs';
import { TabList } from '../components/Tabs';
import { CopyId, logIdOf, RunResult, views, type ViewId } from './Result';
import { CallTreeView, ServiceLogFilters, ServiceLogResults } from './ServiceLog';
import { stamp, type Run } from './runs';
import type { StepsMode } from './Steps';
import { readContext, readModule, run as runModule, stop as stopRun, type TabEnvironment } from './tab';
import { useLocalState } from './useLocalState';
import { useRunHistory } from './useRunHistory';
import { useServiceLogs } from './useServiceLogs';

const tab = Number(params().get('tab'));
const railKey = 'unqlock.sse.rail';
// The value search and setup switches, kept with the rail's width in this window's own storage.
const valuesKey = 'unqlock.sse.values';
const setupKey = 'unqlock.sse.hideSetup';
// Where the input goes, kept the same way.
const shapeKey = 'unqlock.sse.inputShape';
const metadataKey = 'unqlock.sse.includeMetadata';
const railDefault = 340;

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
// The environment's roles, keeping a chosen role the list lacks at the top, as Unqork's menu does.
const roleOptions = (roles: string[], current: string) => current && !roles.includes(current) ? [current, ...roles] : roles;
const clampRail = (width: number) => Math.round(Math.min(window.innerWidth * .6, Math.max(280, width)));

export function Debugger() {
  const [context, setContext] = useState<SseContext>();
  const [environment, setEnvironment] = useState<TabEnvironment>();
  const [unavailable, setUnavailable] = useState<string>();
  const [input, setInput] = useState('');
  const [shape, setShape] = useLocalState<InputShape>(shapeKey, stored => inputShapes.find(each => each.id === stored)?.id ?? 'data', value => value);
  // Include metadata adds the body's metadata beside data, typed in its own field.
  const [withMetadata, setWithMetadata] = useLocalState(metadataKey, stored => stored === 'true');
  const [metadata, setMetadata] = useState('');
  const [submissionId, setSubmissionId] = useState('');
  const [validate, setValidate] = useState(false);
  const [hydrate, setHydrate] = useState(false);
  const [save, setSave] = useState(false);
  const [mode, setMode] = useState<IdentityMode>('designer');
  const [role, setRole] = useState('');
  const identityChosen = useRef(false);
  const history = useRunHistory();
  const { runs, keeping } = history;
  const [current, setCurrent] = useState<string>();
  const [running, setRunning] = useState(false);
  // The run in flight, which Stop ends the wait for.
  const active = useRef<string | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  const [confirm, setConfirm] = useState<{ text: ReactNode; action: string }>();
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<ViewId>('steps');
  const [stepsMode, setStepsMode] = useState<StepsMode>('lanes');
  const [filter, setFilter] = useState('');
  const [values, setValues] = useLocalState(valuesKey, stored => stored === 'true');
  const [hideSetup, setHideSetup] = useLocalState(setupKey, stored => stored === 'true');
  const [rerun, setRerun] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [rail, setRail] = useLocalState(railKey, stored => clampRail(Number(stored) || railDefault));
  const [railOpen, setRailOpen] = useState(false);
  const inputField = useRef<HTMLTextAreaElement>(null);
  const metadataField = useRef<HTMLTextAreaElement>(null);
  const filterField = useRef<HTMLInputElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  // The module the window runs: the builder tab's when the window opens, or one whose ID was typed in the header,
  // under the name loaded for it. It stays as the tab opens other modules, until Open in Unqlock debugger is chosen
  // again there; a module ID belongs to its environment, so a tab that moves to another host takes its own.
  const [chosen, setChosen] = useState<{ moduleId: string; title: string }>();
  // The window's two areas: Run, and Service logs, which searches Unqork's service logs. The run's own Service
  // log view and the Service logs tab each keep the call they have selected; the tab also the tree it opened.
  const [area, setArea] = useState<'run' | 'logs'>('run');
  const [runCall, setRunCall] = useState<string>();
  const [logsTree, setLogsTree] = useState<string>();
  const [logsCall, setLogsCall] = useState<string>();
  const followTab = useRef(true);
  const [editingId, setEditingId] = useState(false);
  const [draftId, setDraftId] = useState('');
  const [idError, setIdError] = useState('');
  const [loadingId, setLoadingId] = useState(false);
  const idField = useRef<HTMLInputElement>(null);
  const editIdButton = useRef<HTMLButtonElement>(null);
  const module = chosen ?? (context ? { moduleId:context.moduleId, title:context.title } : undefined);
  const logs = useServiceLogs(tab, context?.host, module?.moduleId);

  const parsed = useMemo(() => parseInput(input), [input]);
  const parsedMetadata = useMemo(() => parseInput(metadata), [metadata]);
  const inputValid = parsed.ok && (!withMetadata || parsedMetadata.ok);
  // The input and the metadata are each indented two spaces past the key they sit under.
  const wrapper = useMemo(() => {
    const fixed = inputWrapper(shape, withMetadata);
    const indent = (text: string) => /^ */.exec(text.split('\n').pop()!)![0].length + 2;
    return { ...fixed, indent:indent(fixed.before), metadataIndent:indent(fixed.between ?? '') };
  }, [shape, withMetadata]);
  const run = runs.find(entry => entry.id === current);

  // One navigation reports a new address and then a finished load, so loads can overlap; only the latest one
  // counts. Roles are fetched once per host.
  const loads = useRef(0);
  const keptHost = useRef('');
  const roles = useRef<{ host: string; list: string[] } | undefined>(undefined);
  const load = useCallback(async () => {
    if (!Number.isInteger(tab) || tab <= 0) { setUnavailable('This window was opened without a builder tab. Open it from the Unqlock debugger button in Unqork’s dev overlay.'); return; }
    const id = ++loads.current;
    const known = roles.current?.host;
    const result = await readContext(tab, known);
    if (id !== loads.current) return;
    if (!result.ok) { setUnavailable(result.error); return; }
    const { host } = result.context;
    if (followTab.current || keptHost.current !== host) setChosen({ moduleId:result.context.moduleId, title:result.context.title });
    followTab.current = false;
    keptHost.current = host;
    // A list that failed to load is asked for again next time.
    if (host !== known) roles.current = result.context.roles ? { host, list:result.context.roles } : undefined;
    setUnavailable(undefined);
    setContext({ ...result.context, roles:roles.current?.list });
    setEnvironment(result.environment);
    // Start from Unqork's own Run as choice, until one is made here.
    if (!identityChosen.current) {
      setMode(result.context.identity.mode);
      setRole(result.context.identity.mode === 'express' ? result.context.identity.expressRole : result.context.identity.designerRole);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Reads the builder tab again as it navigates, since runs are sent from the page it is on, and notices when it
  // closes.
  useEffect(() => {
    const updated = (id: number, change: { url?: string; status?: string }) => { if (id === tab && (change.url || change.status === 'complete')) load(); };
    const removed = (id: number) => { if (id === tab) setUnavailable('The builder tab this window belongs to was closed. Open a module in the builder, then choose Open in Unqlock debugger in its dev overlay.'); };
    // Environments decides what is production and whether it may run, so its changes apply at once.
    const stored = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && changes.environment) load(); };
    // Open in Unqlock debugger, chosen again in the tab, brings the window to the module the tab is on.
    const message = (sent: { type?: string; tab?: number } | undefined) => { if (sent?.type === 'sse.follow' && sent.tab === tab) { followTab.current = true; load(); } };
    api.tabs?.onUpdated?.addListener(updated);
    api.tabs?.onRemoved?.addListener(removed);
    api.storage?.onChanged?.addListener(stored);
    api.runtime?.onMessage?.addListener(message);
    return () => { api.tabs?.onUpdated?.removeListener(updated); api.tabs?.onRemoved?.removeListener(removed); api.storage?.onChanged?.removeListener(stored); api.runtime?.onMessage?.removeListener(message); };
  }, [load]);

  // Firefox offers no full screen of its own for popup windows, so the page asks for it.
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFullscreen = () => {
    (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  };

  useEffect(() => { document.title = (module ? module.title + ' · ' : '') + 'Unqlock debugger'; }, [module?.title]);
  // The input is as tall as its text, plus a horizontal scrollbar when a long line needs one, so the fixed
  // closing lines sit right under its last line rather than at the bottom of the box.
  useLayoutEffect(() => {
    for (const field of [inputField.current, metadataField.current]) {
      if (!field) continue;
      field.style.height = '0';
      field.style.height = field.scrollHeight + (field.offsetHeight - field.clientHeight) + 'px';
    }
  }, [input, metadata, wrapper, rail, railOpen]);
  // A narrower window keeps the rail within its share, and Expand and Collapse follow the new width.
  useEffect(() => {
    const resized = () => setRail(width => clampRail(width));
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  // A confirmation approves only what it described: a new module, environment or save choice withdraws it.
  // A reload that finds the same module and environment leaves it be.
  useEffect(() => { setConfirm(undefined); }, [module?.moduleId, context?.host, environment?.kind, environment?.blocked, save, submissionId]);

  // Rerun puts a past run's input and options back in the rail, then runs once they are in place, after the
  // effect above, so a confirmation it asks for is not withdrawn at once.
  useEffect(() => { if (rerun) execute(); }, [rerun]);
  // A past run's input, the shape it went in and its metadata, put back in the rail; opening a run does this,
  // and Rerun also restores its options and runs it. A run sent without metadata leaves the metadata typed here.
  function restoreInput(request: SseRequest) {
    const text = (value: Record<string, unknown>) => Object.keys(value).length ? JSON.stringify(value, null, 2) : '';
    setInput(text(request.data));
    setShape(inputShapes.some(each => each.id === request.shape) ? request.shape : 'data');
    const sent = request.metadata && typeof request.metadata === 'object' && !Array.isArray(request.metadata) ? request.metadata : undefined;
    setWithMetadata(Boolean(sent));
    if (sent) setMetadata(text(sent));
    setNotice('');
  }
  function runAgain(entry: Run) {
    const { request } = entry;
    restoreInput(request);
    setSubmissionId(request.submissionId ?? '');
    setValidate(request.validate === true);
    setHydrate(request.hydrate === true);
    setSave(request.save === true);
    identityChosen.current = true;
    setMode(request.mode);
    setRole(request.role);
    setNotice('');
    setRerun(count => count + 1);
  }

  function openIdEditor() {
    if (!module) return;
    setDraftId(module.moduleId);
    setIdError('');
    setEditingId(true);
  }
  function closeIdEditor() {
    setEditingId(false);
    setIdError('');
  }
  // Saving an ID loads that module's name in the builder tab; an ID that names no module stays in the editor.
  async function saveModuleId() {
    const id = draftId.trim().toLowerCase();
    if (!/^[0-9a-f]{24}$/.test(id)) { setIdError('A module ID is 24 characters, 0–9 and a–f.'); return; }
    if (id === module?.moduleId) { closeIdEditor(); return; }
    if (context && id === context.moduleId) { setChosen({ moduleId:context.moduleId, title:context.title }); closeIdEditor(); return; }
    setLoadingId(true);
    const result = await readModule(tab, id);
    setLoadingId(false);
    if (!result.ok) { setIdError(result.error); return; }
    setChosen({ moduleId:result.moduleId, title:result.title });
    closeIdEditor();
    setNotice('');
  }
  // The field takes focus as it opens, and Edit takes it back as it closes.
  const idEditorOpened = useRef(false);
  useEffect(() => {
    if (editingId) { idEditorOpened.current = true; idField.current?.focus(); idField.current?.select(); }
    else if (idEditorOpened.current) { idEditorOpened.current = false; editIdButton.current?.focus({ preventScroll:true }); }
  }, [editingId]);
  // The field goes back to focus after a failed save, which disabled it while loading.
  useEffect(() => { if (idError && editingId && !loadingId) idField.current?.focus(); }, [idError, loadingId]);

  // Service logs: a run's tree is read when its view first shows, the tab's when it opens. The filters start on
  // the window's module until a search is made.
  const runLog = run ? logIdOf(run) : undefined;
  useEffect(() => { if (view === 'logs' && runLog && !unavailable) logs.ensureTree(runLog); }, [view, runLog, unavailable]);
  useEffect(() => { setRunCall(undefined); }, [current]);
  useEffect(() => { if (logsTree && !unavailable) logs.ensureTree(logsTree); }, [logsTree, unavailable]);
  useEffect(() => {
    if (module && logs.search.status === 'idle' && !logs.search.at) logs.setFilters({ ...logs.search.filters, moduleId:module.moduleId });
  }, [module?.moduleId]);
  function openLogTree(id: string, call?: string) {
    setArea('logs');
    setLogsTree(id);
    setLogsCall(call);
  }
  // Every call of one run, as a list in the Service logs tab.
  function listRun(rootId: string) {
    const filters: LogFilters = { ...emptyFilters(''), rootId, time:'any' };
    setArea('logs');
    setLogsTree(undefined);
    setLogsCall(undefined);
    logs.run(filters);
  }
  function search(filters: LogFilters) {
    setLogsTree(undefined);
    setLogsCall(undefined);
    logs.run(filters);
  }

  const production = environment?.kind === 'production';
  const blockReason = environment?.blocked ? 'Production actions are turned off in Environments, so this module can’t run here.' : '';

  async function execute(confirmed = false) {
    if (!context || !module || running || unavailable) return;
    if (!parsed.ok) {
      setNotice(`Fix the input first: ${parsed.message}${parsed.line ? ` (line ${parsed.line})` : ''}.`);
      setRailOpen(true);
      inputField.current?.focus();
      return;
    }
    if (withMetadata && !parsedMetadata.ok) {
      setNotice(`Fix the metadata first: ${parsedMetadata.message}${parsedMetadata.line ? ` (line ${parsedMetadata.line})` : ''}.`);
      setRailOpen(true);
      metadataField.current?.focus();
      return;
    }
    if (blockReason) { setNotice(blockReason); return; }
    if (!confirmed && (production || save)) {
      const target = submissionId.trim();
      setConfirm({
        action:production ? (save ? 'Run and save on production' : 'Run on production') : 'Run and save',
        text:<>
          {production && <>This runs <b>{module.title}</b> on <b>production</b> ({context.host}). Its integrations and saves are real. </>}
          {save && (target ? <>The result is saved to submission <b className="mono">{target}</b>, replacing its data.</> : <>The result is saved to a new submission.</>)}
        </>
      });
      return;
    }
    setConfirm(undefined);
    setNotice('');
    setRunning(true);
    const request: SseRequest = { url:context.url, moduleId:module.moduleId, data:parsed.data, shape, ...(withMetadata && parsedMetadata.ok ? { metadata:parsedMetadata.data } : {}), submissionId:submissionId.trim() || undefined, validate, hydrate, save, mode, role:role.trim() };
    const id = crypto.randomUUID();
    active.current = id;
    const result = await runModule(tab, request, production && confirmed, id);
    active.current = undefined;
    setStopping(false);
    const response: SseResponse = result.ok ? result.response : { ok:false, ms:0, headers:{}, body:null, error:result.error };
    const outcome = outcomeOf(response);
    const trace = buildTrace(response.body?.eventLog, outcome.problem);
    const entry: Run = { id, at:new Date(), title:module.title, moduleId:module.moduleId, request, response, outcome, trace };
    history.add(entry);
    setCurrent(entry.id);
    setSelected(trace.failure?.id);
    setRunning(false);
  }

  // Ends the wait for the run in flight; it comes back as a run that stopped, and Run module is focused again.
  async function stop() {
    const id = active.current;
    if (!id || stopping) return;
    setStopping(true);
    if (!await stopRun(tab, id) && active.current === id) {
      setStopping(false);
      setNotice('Couldn’t stop the run. The builder tab may have moved or closed; its run ends with it.');
    }
  }
  // Run module replaces Stop when the run ends; focus left with Stop moves to it rather than to the page.
  const ran = useRef(false);
  useEffect(() => {
    if (running) { ran.current = true; return; }
    if (ran.current && (!document.activeElement || document.activeElement === document.body)) runButton.current?.focus({ preventScroll:true });
    ran.current = false;
  }, [running]);

  function cancelConfirm() {
    setConfirm(undefined);
    runButton.current?.focus();
  }

  // Shows a component in Steps: its failure if it has one, otherwise its last event.
  function showKey(key: string) {
    if (!run) return;
    const events = run.trace.events.filter(event => event.key === key);
    const target = events.find(event => event.kind === 'fail') || events[events.length - 1];
    setView('steps');
    setStepsMode('lanes');
    setFilter('');
    setSelected(target?.id);
  }

  function showEvent(id: string) {
    setView('steps');
    setStepsMode('lanes');
    setFilter('');
    setSelected(id);
  }

  // Ctrl/Cmd+Enter runs (or searches service logs), / filters, Alt+1–5 switch views, Escape backs out of a
  // confirmation, a selection or an open service log.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      // A held key repeats; only a fresh press may approve a confirmation.
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (event.repeat) return;
        if (area === 'logs') search(logs.search.filters);
        else if (confirm) execute(true); else execute();
        return;
      }
      if (event.key === '/' && !typing(event.target)) { event.preventDefault(); filterField.current?.focus(); return; }
      if (event.altKey && area === 'run' && /^[1-5]$/.test(event.key)) { event.preventDefault(); setView(views[Number(event.key) - 1][0]); return; }
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (running) { event.preventDefault(); stop(); }
        else if (confirm) { event.preventDefault(); cancelConfirm(); }
        else if (railOpen) { event.preventDefault(); setRailOpen(false); }
        else if (area === 'logs') {
          if (logsCall) { event.preventDefault(); setLogsCall(undefined); }
          else if (logsTree) { event.preventDefault(); setLogsTree(undefined); }
        }
        else if (view === 'logs' && runCall) { event.preventDefault(); setRunCall(undefined); }
        else if (selected) { event.preventDefault(); setSelected(undefined); }
      }
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  });

  // Formats the input, and the metadata while it is included, leaving one that is empty or invalid as it is.
  function format() {
    if (parsed.ok && input.trim()) setInput(JSON.stringify(parsed.data, null, 2));
    if (withMetadata && parsedMetadata.ok && metadata.trim()) setMetadata(JSON.stringify(parsedMetadata.data, null, 2));
  }
  const formattable = (parsed.ok && input.trim() !== '') || (withMetadata && parsedMetadata.ok && metadata.trim() !== '');

  // The rail's edge: drag it, or arrow keys while it has focus.
  function resizeStart(event: React.PointerEvent<HTMLDivElement>) {
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    handle.dataset.dragging = '';
    const move = (moved: PointerEvent) => setRail(clampRail(moved.clientX));
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', () => { handle.removeEventListener('pointermove', move); delete handle.dataset.dragging; }, { once:true });
  }
  function resizeKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setRail(width => clampRail(width + (event.key === 'ArrowRight' ? 24 : -24)));
  }
  const expanded = rail >= window.innerWidth * .45;

  const changes = run?.trace.sets ?? 0;

  return (
    <div className="app" style={{ ['--rail' as string]:rail + 'px' }} data-rail={railOpen ? 'open' : undefined}>
      <header className="runbar">
        <img className="brand" src="/icons/icon-32.png" width="22" height="22" alt="" />
        <TabList className="tabs areas" label="Debugger areas" selected={area} onSelect={setArea} tabId={id => 'area-' + id} panelId={() => 'area-panel'}
          tabs={[{ id:'run', label:'Run' }, { id:'logs', label:'Service logs' }]} />
        <div className="module">
          <h1 className="module-title" title={module?.title}>{module?.title || 'Unqlock debugger'}</h1>
          {editingId ? (
            <form className="module-edit" onSubmit={event => { event.preventDefault(); saveModuleId(); }}>
              <input ref={idField} id="sse-module-id" className="mono" aria-label="Module ID" aria-invalid={Boolean(idError) || undefined} aria-describedby={idError ? 'sse-module-id-error' : undefined}
                maxLength={40} spellCheck={false} autoComplete="off" value={draftId} disabled={loadingId}
                onChange={event => { setDraftId(event.target.value); setIdError(''); }}
                onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeIdEditor(); } }} />
              <button type="submit" className="link" disabled={loadingId}>{loadingId ? 'Loading…' : 'Save'}</button>
              <button type="button" className="link" disabled={loadingId} onClick={closeIdEditor}>Cancel</button>
              {idError && <span id="sse-module-id-error" className="module-error" role="alert">{idError}</span>}
            </form>
          ) : module && <>
            <CopyId id={module.moduleId} />
            <button ref={editIdButton} type="button" id="sse-edit-module" className="link module-action" disabled={running} title="Run another module by its ID" onClick={openIdEditor}>Edit</button>
          </>}
          {environment && <span className="env" data-kind={environment.kind}>{environment.kind === 'production' ? 'Production' : environment.label}</span>}
        </div>
        <button type="button" className="input-toggle" aria-expanded={railOpen} aria-controls="request-rail" onClick={() => setRailOpen(!railOpen)}>
          {area === 'logs' ? 'Filters' : <>Input{inputValid ? ` · ${parsed.fields} ${parsed.fields === 1 ? 'field' : 'fields'}` : ' · invalid'}</>}
        </button>
        {document.fullscreenEnabled && <button type="button" id="sse-fullscreen" className="native" aria-pressed={fullscreen} onClick={toggleFullscreen}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>}
        {area === 'run' && <>
        <fieldset className="runas">
          <legend>Run as</legend>
          <select aria-label="Identity" value={mode} onChange={event => { identityChosen.current = true; setMode(event.target.value as IdentityMode); if (context) setRole(event.target.value === 'express' ? context.identity.expressRole : context.identity.designerRole); }}>
            <option value="designer">Designer</option>
            <option value="express">Express</option>
          </select>
          {context?.roles ? (
            <select aria-label="Role" value={role} onChange={event => { identityChosen.current = true; setRole(event.target.value); }}>
              {/* Express runs as the signed-in account's own roles unless one is picked to impersonate. */}
              {mode === 'express' && <option value="">Account’s own role</option>}
              {roleOptions(context.roles, role).map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          ) : (
            <input aria-label="Role" placeholder={mode === 'express' ? 'Express role' : 'Role'} value={role} spellCheck={false}
              title={context ? 'Couldn’t load the environment’s roles. The role typed here is the one sent.' : undefined}
              onChange={event => { identityChosen.current = true; setRole(event.target.value); }} />
          )}
        </fieldset>
        {running ? (
          <button id="stop-run" type="button" className="run stop" disabled={stopping} title="Stop waiting for this run. Unqork may still finish it on the server." onClick={stop}>
            {stopping ? 'Stopping…' : 'Stop'} <kbd>Esc</kbd>
          </button>
        ) : (
          <button ref={runButton} id="run-module" type="button" className="run" disabled={!context || Boolean(unavailable) || Boolean(blockReason)} title={blockReason || undefined} onClick={() => execute()}>
            {save ? 'Run and save' : 'Run module'} <kbd>Ctrl ↵</kbd>
          </button>
        )}
        </>}
      </header>
      <div className="progress" data-running={running ? '' : undefined} aria-hidden="true" />

      <aside id="request-rail" className="rail" aria-label={area === 'logs' ? 'Service log filters' : 'Request'}>
        <div className="resizer" role="separator" aria-orientation="vertical" aria-label="Resize request panel" aria-valuenow={rail} aria-valuemin={280} tabIndex={0}
          onPointerDown={resizeStart} onKeyDown={resizeKey} onDoubleClick={() => setRail(railDefault)} />
        {area === 'logs' ? (
          <section className="request logs-rail">
            <ServiceLogFilters filters={logs.search.filters} setFilters={logs.setFilters} onSearch={search} busy={logs.search.status === 'loading'} moduleId={module?.moduleId}
              onClear={() => logs.setFilters({ ...emptyFilters(''), time:logs.search.filters.time })} />
          </section>
        ) : <>
        <section className="request">
          <div className="rail-head">
            <h2><label htmlFor="sse-input">Input</label></h2>
            <div className="rail-actions">
              <button type="button" className="link" disabled={!formattable} onClick={format}>Format</button>
              <button type="button" className="link" aria-pressed={expanded} onClick={() => setRail(expanded ? railDefault : clampRail(window.innerWidth * .5))}>{expanded ? 'Collapse' : 'Expand'}</button>
            </div>
          </div>
          {/* The wrapper the input goes in is fixed and follows the shape; only its inside is edited, and it is kept across shapes. */}
          <div className="input-shape" role="group" aria-label="Input goes in">
            {inputShapes.map(each => <button key={each.id} type="button" aria-pressed={shape === each.id} onClick={() => setShape(each.id)}>{each.label}</button>)}
          </div>
          <label className="include-metadata"><input id="sse-metadata-include" type="checkbox" checked={withMetadata} onChange={event => setWithMetadata(event.target.checked)} /> Include metadata</label>
          <div className="code-wrap" data-invalid={!inputValid || undefined} onClick={event => { if (event.target === event.currentTarget) inputField.current?.focus(); }}>
            <code className="code-fixed" aria-hidden="true" title="Always sent around the input">{wrapper.before}</code>
            <textarea ref={inputField} id="sse-input" className="code-input" wrap="off" spellCheck={false} aria-invalid={!parsed.ok} aria-describedby="sse-input-meta"
              style={{ paddingLeft:`calc(10px + ${wrapper.indent}ch)` }}
              placeholder={'{\n  "key": "value"\n}'} value={input} onChange={event => { setInput(event.target.value); setNotice(''); }} />
            {wrapper.between !== undefined && <>
              <code className="code-fixed" aria-hidden="true">{wrapper.between}</code>
              <textarea ref={metadataField} id="sse-metadata" className="code-input" wrap="off" spellCheck={false} aria-label="Metadata" aria-invalid={!parsedMetadata.ok} aria-describedby="sse-metadata-meta"
                style={{ paddingLeft:`calc(10px + ${wrapper.metadataIndent}ch)` }}
                placeholder={'{\n  "key": "value"\n}'} value={metadata} onChange={event => { setMetadata(event.target.value); setNotice(''); }} />
            </>}
            <code className="code-fixed" aria-hidden="true">{wrapper.after}</code>
          </div>
          <p id="sse-input-meta" className="input-meta" data-state={parsed.ok ? 'ok' : 'error'}>
            {parsed.ok
              ? <><span>{input.trim() ? 'Valid JSON' : 'Empty: runs with no data'}</span><span>{parsed.fields} {parsed.fields === 1 ? 'field' : 'fields'}</span></>
              : <span>{parsed.message}{parsed.line ? ` · line ${parsed.line}` : ''}</span>}
          </p>
          {withMetadata && (
            <p id="sse-metadata-meta" className="input-meta" data-state={parsedMetadata.ok ? 'ok' : 'error'}>
              {parsedMetadata.ok
                ? <><span>{metadata.trim() ? 'Metadata: valid JSON' : 'Metadata: empty, sent as {}'}</span><span>{parsedMetadata.fields} {parsedMetadata.fields === 1 ? 'field' : 'fields'}</span></>
                : <span>Metadata: {parsedMetadata.message}{parsedMetadata.line ? ` · line ${parsedMetadata.line}` : ''}</span>}
            </p>
          )}
          <label className="field">Submission ID <input id="sse-submission" className="mono" placeholder="None: runs without a submission" spellCheck={false} value={submissionId} onChange={event => setSubmissionId(event.target.value)} /></label>
          <fieldset className="options">
            <legend className="visually-hidden">Execute options</legend>
            <label><input type="checkbox" checked={validate} onChange={event => setValidate(event.target.checked)} /> Validate after running</label>
            <label><input type="checkbox" checked={hydrate} onChange={event => setHydrate(event.target.checked)} /> Fill data before running</label>
            <label><input id="sse-save" type="checkbox" checked={save} onChange={event => setSave(event.target.checked)} /> Save to submission</label>
          </fieldset>
        </section>
        <section className="runs" aria-labelledby="runs-title">
          <div className="rail-head"><h2 id="runs-title">Runs</h2>{runs.length > 0 && <button type="button" className="link" title={keeping ? 'Remove every saved run' : undefined} onClick={() => { history.clear(); setCurrent(undefined); setSelected(undefined); }}>Clear</button>}</div>
          {runs.length ? (
            <ol>
              {runs.map(entry => (
                <li key={entry.id}>
                  <button type="button" className="run-entry" aria-current={entry.id === current} onClick={() => { setCurrent(entry.id); setSelected(entry.trace.failure?.id); restoreInput(entry.request); }}>
                    <span className="dot" aria-hidden="true" />
                    <span className="mono muted">{stamp(entry.at)}</span>
                    <span className="mono" data-state={entry.outcome.ok ? 'ok' : 'fail'}>{entry.response.status ?? '—'}</span>
                    <span className="mono muted">{duration(entry.response.ms)}</span>
                    {entry.moduleId !== module?.moduleId && <span className="other">{entry.title}</span>}
                  </button>
                  <button type="button" className="link rerun" disabled={!context || running || Boolean(unavailable) || Boolean(blockReason)}
                    aria-label={`Run again with the input from ${stamp(entry.at)}`} title="Run again with this run’s input and options" onClick={() => runAgain(entry)}>Rerun</button>
                </li>
              ))}
            </ol>
          ) : <p className="muted">{keeping ? `Your last ${keptRuns} runs appear here, kept for ${keptDays} days or until you clear them.` : 'Runs from this window appear here. They are kept only while it is open.'}</p>}
        </section>
        </>}
      </aside>

      <main id="area-panel" className="result" role="tabpanel" aria-labelledby={'area-' + area}>
        {unavailable ? (
          <div className="state" role="alert">
            <p>{unavailable}</p>
            <button type="button" className="secondary" onClick={load}>Reconnect</button>
          </div>
        ) : confirm && area === 'run' ? (
          <div className="confirm" role="alertdialog" aria-labelledby="confirm-text" data-production={production || undefined}>
            <p id="confirm-text">{confirm.text}</p>
            <div className="confirm-actions">
              <button type="button" className="run" autoFocus onClick={() => execute(true)}>{confirm.action}</button>
              <button type="button" className="secondary" onClick={cancelConfirm}>Cancel</button>
            </div>
          </div>
        ) : null}
        {notice && area === 'run' && <p className="notice" role="alert">{notice}</p>}
        {!unavailable && area === 'logs' && (logsTree ? <>
          <nav className="crumbs" aria-label="Service logs">
            <button type="button" className="link" onClick={() => { setLogsTree(undefined); setLogsCall(undefined); }}>← {logs.search.logs.length ? 'Results' : 'Service logs'}</button>
          </nav>
          <CallTreeView state={logs.tree(logsTree)} titles={logs.titles} selected={logsCall} onSelect={setLogsCall}
            onRetry={() => logs.loadTree(logsTree)} onMore={() => logs.moreTree(logsTree)} onList={listRun} />
        </> : <ServiceLogResults search={logs.search} titles={logs.titles} onMore={logs.more}
          onOpen={(log: ServiceLog) => openLogTree(log._id, log._id)} />)}
        {!unavailable && area === 'run' && (run ? <RunResult run={run} view={view} setView={setView} stepsMode={stepsMode} setStepsMode={setStepsMode}
          filter={filter} setFilter={setFilter} values={values} setValues={setValues} hideSetup={hideSetup} setHideSetup={setHideSetup} filterField={filterField} selected={selected} setSelected={setSelected} changes={changes}
          showKey={showKey} showEvent={showEvent} current={module?.moduleId}
          onRerun={!context || running || unavailable || blockReason ? undefined : () => runAgain(run)}
          onOpenLog={id => openLogTree(id)}
          serviceLog={<CallTreeView state={runLog ? logs.tree(runLog) : undefined} titles={logs.titles} selected={runCall} onSelect={setRunCall}
            onRetry={() => runLog && logs.loadTree(runLog)} onMore={() => runLog && logs.moreTree(runLog)} onList={listRun}
            none={runLog ? undefined : run.response.status === undefined ? 'No response came back, so Unqork named no service log for this run.' : 'Unqork’s response named no service log for this run (no x-service-log-id header).'} />} /> : context && !confirm && (
          <div className="state">
            <p>Run <b>{module?.title}</b> on the server to see each step. {parsed.ok && !parsed.fields ? 'The input is empty, so it runs with no data.' : 'It runs with the input on the left.'}</p>
            <button type="button" className="run" disabled={running || Boolean(blockReason)} onClick={() => execute()}>{save ? 'Run and save' : 'Run module'}</button>
            {blockReason && <p className="muted">{blockReason}</p>}
          </div>
        ))}
      </main>
    </div>
  );
}
