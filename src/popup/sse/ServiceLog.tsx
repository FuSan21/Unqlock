// Service logs: a run's calls as a tree on one time axis, the inspector for a call, and the Service logs tab's
// filters and results. Each bar's outline is the call's whole duration and only its own time is filled, so a
// call that only waited on the calls it made reads hollow and the one that spent the time stands out.
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { callKind, callName, callTarget, filterProblem, timeChoices, visibleCalls, type CallNode, type CallTree, type BodyFilter, type LogFilters, type ServiceLog, type StatusFilter, type TypeFilter } from '@/lib/service-logs';
import { windowKeys } from '@/lib/sse-debugger';
import { duration } from '@/lib/sse-trace';
import { stamp } from './runs';
import { ColumnResizer, InspectorResizer, useColumnWidth, useInspectorWidth } from './Resizer';
import type { Search, TreeState } from './useServiceLogs';
import { CopyButton, Empty, JsonTree } from './views';

const kindNames = { module:'Module execute', api:'API module call', service:'External service' } as const;

export function CallGlyph({ log, small }: { log: Pick<ServiceLog, 'type'>; small?: boolean }) {
  const kind = callKind(log);
  return <i className={'call-glyph' + (small ? ' small' : '')} data-kind={kind} title={kindNames[kind]} aria-hidden="true" />;
}

function Code({ log }: { log: ServiceLog }) {
  const failed = typeof log.responseCode === 'number' && log.responseCode >= 400;
  return (
    <span className="call-code mono" data-failed={failed || undefined} title={[log.responseCode, log.responseText].filter(value => value !== undefined && value !== null && value !== '').join(' ') || undefined}>
      {log.responseCode ?? '—'}{failed && <i className="glyph small" data-kind="fail" aria-label="failed" />}
    </span>
  );
}

const utc = (value?: string | null) => value ? new Date(value).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '';
const clock = (value?: string | null) => value ? stamp(new Date(value)) : '—';
const percent = (value: number, span: number) => (value / span * 100).toFixed(3) + '%';

// ---- A tree of calls --------------------------------------------------------------------------------------

interface CallTreeProps {
  state: TreeState | undefined;
  titles: Record<string, string>;
  selected?: string;
  onSelect: (id?: string) => void;
  onRetry: () => void;
  onMore: () => void;
  onList: (rootId: string) => void;
  // What to say when there is no log to read, such as a run that got no response.
  none?: ReactNode;
}

export function CallTreeView({ state, titles, selected, onSelect, onRetry, onMore, onList, none }: CallTreeProps) {
  const [filter, setFilter] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [inspector, setInspector] = useInspectorWidth();
  const tree = state?.status === 'ready' ? state.tree : undefined;
  // A new tree starts open and unfiltered.
  useEffect(() => { setCollapsed(new Set()); setFilter(''); setErrorsOnly(false); }, [tree?.rootId]);
  const shown = useMemo(() => tree ? visibleCalls(tree, filter, errorsOnly, titles, collapsed) : [], [tree, filter, errorsOnly, titles, collapsed]);
  if (none) return <Empty>{none}</Empty>;
  if (!state || state.status === 'loading') return <p className="empty" role="status">Reading the service log…</p>;
  if (state.status === 'waiting') return <p className="empty" role="status">Unqork hasn’t written this service log yet. Checking again…</p>;
  if (state.status === 'missing' || state.status === 'error') {
    return (
      <div className="state" role="alert">
        <p>{state.status === 'missing' ? 'Unqork has no service log for this run yet. Logs usually appear within a few seconds; Unqork may also skip them for some runs.' : state.error}</p>
        <button type="button" className="secondary" onClick={onRetry}>Check again</button>
      </div>
    );
  }
  const node = selected ? state.tree.byId.get(selected) : undefined;
  const toggle = (id: string) => setCollapsed(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  return (
    <>
      <TreeSummary tree={state.tree} titles={titles} onSelect={onSelect} />
      <div className="viewbar calls-bar">
        <div className="filter">
          <input type="search" placeholder="Filter calls" aria-label="Filter calls by name, URL or component" value={filter} spellCheck={false} onChange={event => setFilter(event.target.value)} />
        </div>
        <button type="button" className="switch" aria-pressed={errorsOnly} disabled={!state.tree.stats.failed} title="Show only calls that answered 400 or above, with the calls above them"
          onClick={() => setErrorsOnly(!errorsOnly)}>Errors only <span className="count">{state.tree.stats.failed}</span></button>
        <button type="button" className="link" onClick={onRetry} title="Read this service log again">Refresh</button>
      </div>
      <div className="work" data-inspector={node ? 'open' : 'closed'} style={{ ['--inspector' as string]:inspector + 'px' }}>
        <div className="view">
          {shown.length ? <Calls tree={state.tree} shown={shown} titles={titles} selected={selected} onSelect={onSelect} collapsed={collapsed} toggle={toggle} narrowed={Boolean(filter.trim()) || errorsOnly} />
            : <Empty>No calls match{filter.trim() ? ` “${filter.trim()}”` : ''}{errorsOnly ? ' among the failed ones' : ''}.</Empty>}
          {state.tree.partial && (
            <p className="calls-more">
              Showing the first {state.tree.nodes.length - 1} calls under this run.{' '}
              <button type="button" className="link" disabled={state.more} onClick={onMore}>{state.more ? 'Loading…' : 'Load the next 1,000'}</button>
              {state.moreError && <span className="module-error"> {state.moreError}</span>}
            </p>
          )}
        </div>
        {node && <InspectorResizer width={inspector} setWidth={setInspector} />}
        {node && <CallInspector tree={state.tree} node={node} titles={titles} onSelect={onSelect} onList={onList} />}
      </div>
    </>
  );
}

// One sentence, like a run's outcome line: how many calls, across how many modules, how deep, what failed.
function TreeSummary({ tree, titles, onSelect }: { tree: CallTree; titles: Record<string, string>; onSelect: (id?: string) => void }) {
  const root = tree.nodes[0];
  const { stats } = tree;
  const firstFailure = tree.nodes.find(node => node.failed && node !== root) ?? (root.failed ? root : undefined);
  const busiest = [...tree.nodes].sort((a, b) => b.ownMs - a.ownMs)[0];
  const parts: ReactNode[] = [
    `${stats.calls} ${stats.calls === 1 ? 'call' : 'calls'}`,
    `${stats.modules} ${stats.modules === 1 ? 'module' : 'modules'}`,
    `${stats.depth} ${stats.depth === 1 ? 'level' : 'levels'}`
  ];
  if (stats.failed) parts.push(<button type="button" className="link fail-link" onClick={() => firstFailure && onSelect(firstFailure.id)}>{stats.failed} failed</button>);
  if (busiest && tree.nodes.length > 1) parts.push(<>most own time in <button type="button" className="link" onClick={() => onSelect(busiest.id)}>{callName(busiest.log, titles)}</button>, {duration(busiest.ownMs)}</>);
  return (
    <p className="outcome calls-summary" data-state={root.failed ? 'fail' : 'ok'}>
      <span className="status">{duration(root.log.duration ?? root.end - root.start)}</span>
      <span>{parts.map((part, index) => <span key={index}>{index > 0 && <span className="sep"> · </span>}{part}</span>)}</span>
    </p>
  );
}

interface CallsProps {
  tree: CallTree;
  shown: CallNode[];
  titles: Record<string, string>;
  selected?: string;
  onSelect: (id?: string) => void;
  collapsed: Set<string>;
  toggle: (id: string) => void;
  narrowed: boolean;
}

// The rows: name and indent, code, duration, and the bar on the shared axis. One tab stop, moved with the arrows.
function Calls({ tree, shown, titles, selected, onSelect, collapsed, toggle, narrowed }: CallsProps) {
  const [focused, setFocused] = useState<string>(selected ?? tree.rootId);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const current = shown.some(node => node.id === focused) ? focused : shown[0]?.id;
  // A call chosen elsewhere, such as from the summary or the inspector, comes into view.
  useEffect(() => {
    if (!selected) return;
    setFocused(selected);
    rows.current.get(selected)?.scrollIntoView?.({ block:'nearest' });
  }, [selected]);
  const move = (id: string | undefined) => {
    if (!id) return;
    setFocused(id);
    rows.current.get(id)?.focus();
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>, node: CallNode) => {
    const index = shown.indexOf(node);
    const open = node.children.length > 0 && (narrowed || !collapsed.has(node.id));
    const handled = ({
      ArrowDown:() => move(shown[index + 1]?.id),
      ArrowUp:() => move(shown[index - 1]?.id),
      Home:() => move(shown[0]?.id),
      End:() => move(shown[shown.length - 1]?.id),
      ArrowRight:() => { if (node.children.length && !open && !narrowed) toggle(node.id); else if (open) move(shown[index + 1]?.id); },
      ArrowLeft:() => { if (open && !narrowed) toggle(node.id); else move(node.parent); },
      Enter:() => onSelect(node.id === selected ? undefined : node.id),
      ' ':() => onSelect(node.id === selected ? undefined : node.id)
    } as Record<string, () => void>)[event.key];
    if (!handled) return;
    event.preventDefault();
    handled();
  };
  const ticks = [0, .5, 1];
  const [nameWidth, setNameWidth] = useColumnWidth(windowKeys.callName);
  return (
    <div className="calls" role="tree" aria-label="Calls in this service log" aria-multiselectable="false" style={nameWidth ? { ['--call-name' as string]:nameWidth + 'px' } : undefined}>
      <div className="calls-head">
        <span><span aria-hidden="true">Call</span>
          <ColumnResizer label="Resize call names" width={nameWidth} setWidth={setNameWidth} min={140}
            max={handle => handle.closest('.calls')!.getBoundingClientRect().width - 62 - 70 - 160} />
        </span>
        <span aria-hidden="true">Code</span><span className="num" aria-hidden="true">Time</span>
        <span className="axis" aria-hidden="true">{ticks.map(tick => <i key={tick} style={{ left:percent(tick, 1) }}>{duration(Math.round(tree.span * tick))}</i>)}</span>
      </div>
      {shown.map(node => {
        const open = node.children.length > 0 && (narrowed || !collapsed.has(node.id));
        return (
          <div key={node.id} ref={element => { if (element) rows.current.set(node.id, element); else rows.current.delete(node.id); }}
            className="call" role="treeitem" aria-level={node.depth + 1} aria-selected={node.id === selected}
            aria-expanded={node.children.length ? open : undefined} tabIndex={node.id === current ? 0 : -1}
            data-failed={node.failed || undefined} data-kind={callKind(node.log)}
            onClick={() => { setFocused(node.id); onSelect(node.id === selected ? undefined : node.id); }} onKeyDown={event => keyDown(event, node)}>
            <span className="call-name" style={{ paddingLeft:8 + node.depth * 16 }}>
              {node.depth > 0 && <span className="guides" style={{ width:node.depth * 16 }} aria-hidden="true" />}
              {node.children.length > 0
                ? <span className="caret" aria-hidden="true" data-open={open || undefined} onClick={event => { event.stopPropagation(); if (!narrowed) toggle(node.id); }} />
                : <span className="caret-space" aria-hidden="true" />}
              <CallGlyph log={node.log} />
              <span className="call-title">{callName(node.log, titles)}</span>
              {node.log.componentKey && <span className="call-component mono">{node.log.componentKey}</span>}
              {!open && node.children.length > 0 && <span className="chip">{countBelow(tree, node)} below</span>}
            </span>
            <Code log={node.log} />
            <span className="call-ms mono num" data-slow={node.slow || undefined}>{duration(node.log.duration ?? node.end - node.start)}</span>
            <span className="track" aria-hidden="true">
              <span className="bar" style={{ left:percent(node.start, tree.span), width:percent(Math.max(node.end - node.start, tree.span / 400), tree.span) }}>
                {node.own.map(([from, to]) => <i key={from} style={{ left:percent(from - node.start, Math.max(1, node.end - node.start)), width:percent(to - from, Math.max(1, node.end - node.start)) }} />)}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

const countBelow = (tree: CallTree, node: CallNode): number => node.children.reduce((sum, id) => sum + 1 + countBelow(tree, tree.byId.get(id)!), 0);

// ---- One call ---------------------------------------------------------------------------------------------

function CallInspector({ tree, node, titles, onSelect, onList }: { tree: CallTree; node: CallNode; titles: Record<string, string>; onSelect: (id?: string) => void; onList: (rootId: string) => void }) {
  const { log } = node;
  const parent = node.parent ? tree.byId.get(node.parent) : undefined;
  const target = callTarget(log);
  const ids: [string, string | null | undefined][] = [['Service log', log._id], ['Root', log.rootServiceLogId], ['Parent', log.parentServiceLogId], ['Submission', log.submissionId], ['User', log.userId]];
  return (
    <aside className="inspector" aria-labelledby="call-title">
      <header>
        <CallGlyph log={log} />
        <h2 id="call-title">{callName(log, titles)}</h2>
        <button type="button" className="close" aria-label="Close call details" onClick={() => onSelect(undefined)}>×</button>
      </header>
      <p className="lead">
        {kindNames[callKind(log)]}{log.componentKey ? <> from <b className="mono">{log.componentKey}</b></> : ''}{parent ? <>, called by <button type="button" className="link" onClick={() => onSelect(parent.id)}>{callName(parent.log, titles)}</button></> : ''}.
        {' '}<span className={node.failed ? 'call-answer fail' : 'call-answer'}>{log.responseCode ?? 'No code'}{log.responseText ? ' ' + log.responseText : ''}</span>
      </p>
      <section>
        <h3>Timing</h3>
        <dl className="headers">
          <dt>Took</dt><dd>{duration(log.duration ?? node.end - node.start)}{node.slow && <> <span className="slow">Slow</span></>}</dd>
          <dt>Own time</dt><dd title="Time no call it made was running">{duration(node.ownMs)}</dd>
          {node.depth > 0 && <><dt>Started</dt><dd>{duration(node.start)} into the run</dd></>}
          <dt>Requested</dt><dd title={utc(log.requestTime)}>{clock(log.requestTime)}</dd>
          <dt>Answered</dt><dd title={utc(log.responseTime)}>{clock(log.responseTime)}</dd>
        </dl>
      </section>
      {target && (
        <section>
          <h3 className="section-head">Request <CopyButton text={() => log.url ?? ''} label="Copy URL" /></h3>
          <p className="mono request-line"><b>{(log.method || '').toUpperCase()}</b> {target}</p>
        </section>
      )}
      <section>
        <h3>IDs</h3>
        <dl className="headers ids">
          {ids.filter(([, value]) => value).map(([name, value]) => [
            <dt key={name + ':'}>{name}</dt>,
            <dd key={name}><IdValue value={value!} onShow={tree.byId.has(value!) && value !== log._id ? () => onSelect(value!) : undefined} /></dd>
          ])}
          {log.moduleId && [<dt key="module:">Module</dt>, <dd key="module"><IdValue value={log.moduleId} /></dd>]}
        </dl>
        <button type="button" className="link" onClick={() => onList(tree.rootId)}>List this run’s calls in Service logs</button>
      </section>
      {log.applicationContext !== undefined && log.applicationContext !== null && <BodySection title="Application context" value={log.applicationContext} />}
      <BodySection title="Request body" value={log.requestBody} empty={log.type === 'service' ? 'Not captured. Unqork keeps service bodies only when Capture Response & Request Bodies is on in Services Administration.' : 'None.'} />
      <BodySection title="Response body" value={log.responseBody} empty={log.type === 'service' ? 'Not captured. Unqork keeps service bodies only when Capture Response & Request Bodies is on in Services Administration.' : 'None.'} />
    </aside>
  );
}

function IdValue({ value, onShow }: { value: string; onShow?: () => void }) {
  return <span className="id-value">{onShow ? <button type="button" className="link mono" title="Show this call" onClick={onShow}>{value}</button> : <span className="mono">{value}</span>}<CopyButton text={() => value} label="Copy" /></span>;
}

function BodySection({ title, value, empty = 'None.' }: { title: string; value: unknown; empty?: string }) {
  const present = value !== undefined && value !== null && !(typeof value === 'object' && !Array.isArray(value) && !Object.keys(value as object).length);
  return (
    <section>
      <h3 className="section-head">{title} {present && <CopyButton text={() => JSON.stringify(value, null, 2)} label="Copy JSON" />}</h3>
      {present ? <JsonTree value={value} open={1} label={title} /> : <p className="when">{empty}</p>}
    </section>
  );
}

// ---- The Service logs tab ---------------------------------------------------------------------------------

interface FiltersProps {
  filters: LogFilters;
  setFilters: (filters: LogFilters) => void;
  onSearch: (filters: LogFilters) => void;
  onClear: () => void;
  busy: boolean;
  moduleId?: string;
}

const typeChoices: [TypeFilter, string][] = [['any', 'Any'], ['modules', 'Modules'], ['services', 'Services']];
const statusChoices: [StatusFilter, string][] = [['all', 'All'], ['errors', 'Errors'], ['success', 'Success'], ['code', 'Code']];

function Choice<T extends string>({ label, choices, value, onChange }: { label: string; choices: [T, string][]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="log-choice" role="group" aria-label={label}>
      <span className="log-label">{label}</span>
      <div className="input-shape">{choices.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</div>
    </div>
  );
}

function Text({ label, value, onChange, placeholder, mono = true, id }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; mono?: boolean; id?: string }) {
  return <label className="field">{label}<input id={id} className={mono ? 'mono' : undefined} placeholder={placeholder} spellCheck={false} autoComplete="off" value={value} onChange={event => onChange(event.target.value)} /></label>;
}

// Values a request or response body must hold, every row together; one row always shows, and Remove on the last
// one clears it.
function BodyFilters({ label, rows, onChange, placeholder }: { label: string; rows: BodyFilter[]; onChange: (rows: BodyFilter[]) => void; placeholder: string }) {
  const lower = label.toLowerCase();
  const update = (index: number, row: Partial<BodyFilter>) => onChange(rows.map((each, at) => at === index ? { ...each, ...row } : each));
  const remove = (index: number) => onChange(rows.length > 1 ? rows.filter((_, at) => at !== index) : [{ key:'', value:'' }]);
  return (
    <fieldset className="body-filters" aria-label={label + ' values'}>
      <legend className="log-label">{label} values</legend>
      {rows.map((row, index) => (
        <div key={index} className="body-row">
          <input className="mono" aria-label={`${label} key ${index + 1}`} placeholder={index ? 'Key' : placeholder} spellCheck={false} autoComplete="off" value={row.key} onChange={event => update(index, { key:event.target.value })} />
          <input className="mono" aria-label={`${label} value ${index + 1}`} placeholder="Value" spellCheck={false} autoComplete="off" value={row.value} onChange={event => update(index, { value:event.target.value })} />
          <button type="button" className="remove" aria-label={`Remove ${lower} value ${index + 1}`} title="Remove" disabled={rows.length === 1 && !row.key && !row.value} onClick={() => remove(index)}>×</button>
        </div>
      ))}
      <button type="button" className="link add-row" onClick={() => onChange([...rows, { key:'', value:'' }])}>Add {lower} value</button>
    </fieldset>
  );
}

// The rail under Service logs: the dashboard's filters, sent when searched.
export function ServiceLogFilters({ filters, setFilters, onSearch, onClear, busy, moduleId }: FiltersProps) {
  const set = <K extends keyof LogFilters>(key: K) => (value: LogFilters[K]) => setFilters({ ...filters, [key]:value });
  const [more, setMore] = useState(false);
  const extra = Boolean(filters.submissionId || filters.userId || filters.componentKey || filters.rootId || filters.parentId
    || [...filters.request, ...filters.response].some(row => row.key || row.value));
  const submit = (event: FormEvent) => { event.preventDefault(); onSearch(filters); };
  const problem = filterProblem(filters);
  return (
    <form className="request log-filters" aria-label="Service log filters" onSubmit={submit}>
      <div className="rail-head"><h2>Filters</h2><div className="rail-actions"><button type="button" className="link" onClick={onClear}>Clear</button></div></div>
      <label className="field">Module ID
        <span className="field-row">
          <input id="logs-module" className="mono" placeholder="Any module" spellCheck={false} autoComplete="off" value={filters.moduleId} onChange={event => set('moduleId')(event.target.value)} />
          {moduleId && filters.moduleId.trim().toLowerCase() !== moduleId && <button type="button" className="link" onClick={() => set('moduleId')(moduleId)} title="Filter by the module this window runs">This module</button>}
        </span>
      </label>
      <Choice label="Type" choices={typeChoices} value={filters.type} onChange={set('type')} />
      {filters.type === 'services' && <Text label="Service name contains" value={filters.serviceName} onChange={set('serviceName')} mono={false} />}
      <Choice label="Time" choices={timeChoices.map(choice => [choice.id, choice.label])} value={filters.time} onChange={set('time')} />
      {filters.time === 'custom' && (
        <div className="field-pair">
          <label className="field">From<input type="datetime-local" step="1" value={filters.from} onChange={event => set('from')(event.target.value)} /></label>
          <label className="field">To<input type="datetime-local" step="1" value={filters.to} onChange={event => set('to')(event.target.value)} /></label>
        </div>
      )}
      <Choice label="Response" choices={statusChoices} value={filters.status} onChange={set('status')} />
      {filters.status === 'code' && <Text label="Response code" value={filters.code} onChange={set('code')} placeholder="412" />}
      <Text label="URL contains" value={filters.url} onChange={set('url')} placeholder="/execute" />
      <button type="button" className="link more-filters" aria-expanded={more || extra} onClick={() => setMore(!(more || extra))}>{more || extra ? 'Fewer filters' : 'More filters'}</button>
      {(more || extra) && <>
        <Text label="Submission ID" value={filters.submissionId} onChange={set('submissionId')} />
        <Text label="User ID" value={filters.userId} onChange={set('userId')} />
        <Text label="Component key" value={filters.componentKey} onChange={set('componentKey')} />
        <Text label="Root service log ID" value={filters.rootId} onChange={set('rootId')} id="logs-root" />
        <Text label="Parent service log ID" value={filters.parentId} onChange={set('parentId')} />
        <BodyFilters label="Request" rows={filters.request} onChange={set('request')} placeholder="data.companyName" />
        <BodyFilters label="Response" rows={filters.response} onChange={set('response')} placeholder="data.resolved.status" />
      </>}
      <div className="log-actions">
        <button id="logs-search" type="submit" className="run" disabled={busy}>{busy ? 'Searching…' : 'Search'} <kbd>↵</kbd></button>
        {problem && <span className="module-error">{problem}</span>}
      </div>
    </form>
  );
}

interface ResultsProps {
  search: Search;
  titles: Record<string, string>;
  onOpen: (log: ServiceLog) => void;
  onMore: () => void;
}

// The results, newest first; a row opens the run it belongs to as a tree, with that call selected.
export function ServiceLogResults({ search, titles, onOpen, onMore }: ResultsProps) {
  const { logs, status } = search;
  if (status === 'idle') return <div className="state"><p>Search Unqork’s service logs for this environment: every module execute, API module call and external service call. Choose filters on the left, then <b>Search</b>.</p></div>;
  if (status === 'loading') return <p className="empty" role="status">Searching service logs…</p>;
  if (status === 'error' && !logs.length) return <div className="state" role="alert"><p>{search.error}</p></div>;
  if (!logs.length) {
    const time = timeChoices.find(choice => choice.id === search.filters.time);
    return <div className="state"><p>No service logs match these filters{time?.phrase ? ` in the ${time.phrase}` : ''}.{time?.phrase ? ' Widen the time range, or clear a filter.' : ' Clear a filter to see more.'}</p></div>;
  }
  return (
    <div className="view">
      <p className="logs-count" role="status">{logs.length} {logs.length === 1 ? 'log' : 'logs'} · newest first</p>
      <table className="event-list log-list">
        <thead><tr><th>Time</th><th>Call</th><th>Code</th><th className="num">Took</th><th>Component</th><th>User</th></tr></thead>
        <tbody>
          {logs.map(log => (
            <tr key={log._id} data-failed={typeof log.responseCode === 'number' && log.responseCode >= 400 || undefined} onClick={() => onOpen(log)}>
              <td className="mono muted" title={utc(log.created)}>{clock(log.requestTime || log.created)}</td>
              <td><button type="button" className="row-button log-open" onClick={event => { event.stopPropagation(); onOpen(log); }}>
                <CallGlyph log={log} small /><span className="call-title">{callName(log, titles)}</span>
              </button></td>
              <td><Code log={log} /></td>
              <td className="mono num">{duration(log.duration)}</td>
              <td className="mono muted">{log.componentKey || ''}</td>
              <td className="muted log-user" title={log.userId || undefined}>{log.userId || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="calls-more">
        {search.more ? <button id="logs-more" type="button" className="secondary" disabled={search.loadingMore} onClick={onMore}>{search.loadingMore ? 'Loading…' : 'Load 50 more'}</button>
          : <span className="muted">That’s every log these filters match.</span>}
        {search.error && <span className="module-error"> {search.error}</span>}
      </p>
    </div>
  );
}
