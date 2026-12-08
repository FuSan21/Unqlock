import type { Stored } from './api';
import { slowAfter } from './sse-trace';

// Unqork's service logs: one record for every module execute, API module call and external service call, read
// from GET /fbu/uapi/logs/services with the builder's session. A module execute is the root of a tree; every
// call under it holds that root's ID in rootServiceLogId and its direct caller's in parentServiceLogId.
// The query string is api-query-params (https://github.com/loris/api-query-params): field=value, field=a,b for
// any of, field>=value, field=/regex/i, sort, skip and limit, at most 1,000. A projection (fields=) is ignored, so
// every record comes with its bodies.
export type CallType = 'remoteExecute' | 'remoteExecuteApi' | 'service';

export interface ServiceLog {
  _id: string;
  type: CallType | string;
  submissionId?: string | null;
  componentKey?: string | null;
  requestTime: string;
  responseTime: string;
  duration: number;
  serviceName?: string | null;
  userId?: string | null;
  url?: string | null;
  method?: string | null;
  responseText?: string | null;
  responseCode?: number | null;
  requestBody?: Stored;
  responseBody?: Stored;
  applicationContext?: Stored;
  eventLogCaptured?: boolean;
  rootServiceLogId?: string | null;
  parentServiceLogId?: string | null;
  moduleId?: string | null;
  created: string;
  expireAt?: string;
}

export type LogsResult = { ok: true; logs: ServiceLog[] } | { ok: false; status?: number; error: string };

// One page of results in the Service logs tab, and the most one tree reads at a time.
export const pageSize = 50;
export const treeLimit = 1000;

// Injected into the builder tab's MAIN world by scripting.executeScript, which serializes the function's
// source. It must stay self-contained: no imports, closures or helpers from this module.
export async function readServiceLogs(query: string): Promise<LogsResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(location.origin + '/fbu/uapi/logs/services?' + query, { credentials:'include', headers:{ 'x-xsrf':'' }, signal:controller.signal });
    const status = response.status;
    if (!response.ok) return { ok:false, status, error:status === 401 || status === 440 ? 'Your Unqork session ended. Sign in again in the builder tab, then try again.'
      : status === 403 ? 'Unqork refused to show service logs to your account. Reading them needs the Application View permission.'
      : 'Unqork answered ' + status + ' when asked for service logs.' };
    const body = await response.json().catch(() => undefined);
    if (!Array.isArray(body)) return { ok:false, status, error:'Unqork’s answer was not a list of service logs.' };
    return { ok:true, logs:body };
  } catch {
    return { ok:false, error:controller.signal.aborted ? 'Unqork took longer than 20 seconds to answer, so Unqlock stopped waiting.' : 'The request for service logs did not reach Unqork.' };
  } finally { clearTimeout(timer); }
}

// The filters of the Service logs tab, as typed; empty text means no filter.
export type TypeFilter = 'any' | 'modules' | 'services';
export type StatusFilter = 'all' | 'errors' | 'success' | 'code';
export type TimeFilter = '15m' | '1h' | '24h' | '7d' | 'any' | 'custom';

// A value in a request or response body: a key under data, or data.resolved, and the value it holds.
export interface BodyFilter { key: string; value: string }

export interface LogFilters {
  moduleId: string;
  type: TypeFilter;
  serviceName: string;
  time: TimeFilter;
  // Local date and time, as a datetime-local field holds it.
  from: string;
  to: string;
  status: StatusFilter;
  code: string;
  submissionId: string;
  userId: string;
  componentKey: string;
  url: string;
  rootId: string;
  parentId: string;
  // Every row must match; a row left empty is ignored.
  request: BodyFilter[];
  response: BodyFilter[];
}

export const emptyFilters = (moduleId = ''): LogFilters => ({ moduleId, type:'any', serviceName:'', time:'1h', from:'', to:'', status:'all', code:'',
  submissionId:'', userId:'', componentKey:'', url:'', rootId:'', parentId:'', request:[{ key:'', value:'' }], response:[{ key:'', value:'' }] });

// Each time range's short label for the switch, and how a sentence names it.
export const timeChoices: { id: TimeFilter; label: string; phrase?: string; ms?: number }[] = [
  { id:'15m', label:'15 min', phrase:'last 15 minutes', ms:15 * 60e3 }, { id:'1h', label:'1 h', phrase:'last hour', ms:60 * 60e3 },
  { id:'24h', label:'24 h', phrase:'last 24 hours', ms:24 * 60 * 60e3 }, { id:'7d', label:'7 d', phrase:'last 7 days', ms:7 * 24 * 60 * 60e3 },
  { id:'any', label:'Any' }, { id:'custom', label:'Custom' }
];

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// A body key as Unqork's dashboard asks for it: data.key for the request, data.resolved.key for the response;
// either may be typed with or without that prefix.
const bodyKey = (key: string, prefix: string) => {
  const trimmed = key.trim().replace(/^\.+|\.+$/g, '');
  return trimmed.startsWith(prefix) ? trimmed : prefix + trimmed;
};
// A body value as typed matches the same text, or the number, boolean or date it reads as: api-query-params
// turns 412, true or an ISO date into that type, which misses a value stored as text, so the value is sent both
// ways, string(v),v. A comma separates such a list and a leading slash starts a regex, so a value with either is
// matched as that exact text by a regex instead.
export const bodyValue = (value: string) => /,|^\//.test(value) ? '/^' + escapeRegex(value) + '$/' : 'string(' + value + '),' + value;
const localTime = (value: string) => { const time = new Date(value).getTime(); return Number.isFinite(time) ? new Date(time).toISOString() : undefined; };

// What is wrong with the filters, if anything, before they are sent.
export function filterProblem(filters: LogFilters): string | undefined {
  if (filters.moduleId.trim() && !/^[0-9a-f]{24}$/i.test(filters.moduleId.trim())) return 'A module ID is 24 characters, 0–9 and a–f.';
  if (filters.status === 'code' && !/^[1-5]\d\d$/.test(filters.code.trim())) return 'A response code is three digits, such as 412.';
  if (filters.time === 'custom') {
    const from = filters.from ? localTime(filters.from) : undefined, to = filters.to ? localTime(filters.to) : undefined;
    if (!filters.from && !filters.to) return 'Choose when the time range starts or ends.';
    if ((filters.from && !from) || (filters.to && !to)) return 'That time is not a date Unqlock can read.';
    if (from && to && from > to) return 'The time range ends before it starts.';
  }
  if (filters.request.some(row => Boolean(row.key.trim()) !== Boolean(row.value.trim()))) return 'Each request value needs both a key and a value.';
  if (filters.response.some(row => Boolean(row.key.trim()) !== Boolean(row.value.trim()))) return 'Each response value needs both a key and a value.';
}

// The query for one page of the filters, newest first. `now` fixes the end of a preset range for every page.
export function logQuery(filters: LogFilters, page: number, now: number): string {
  const parts: [string, string][] = [];
  const add = (name: string, value: string) => parts.push([name, value]);
  const text = (name: string, value: string) => { if (value.trim()) add(name + '=', value.trim()); };
  text('moduleId', filters.moduleId.toLowerCase());
  if (filters.type === 'modules') add('type=', 'remoteExecute,remoteExecuteApi');
  if (filters.type === 'services') {
    add('type=', 'service');
    if (filters.serviceName.trim()) add('serviceName=', '/' + escapeRegex(filters.serviceName.trim()) + '/i');
  }
  const preset = timeChoices.find(choice => choice.id === filters.time)?.ms;
  if (preset) add('created>=', new Date(now - preset).toISOString());
  if (filters.time === 'custom') {
    const from = filters.from && localTime(filters.from), to = filters.to && localTime(filters.to);
    if (from) add('created>=', from);
    if (to) add('created<=', to);
  }
  if (filters.status === 'errors') add('responseCode>=', '400');
  if (filters.status === 'success') add('responseCode=', '200,202');
  if (filters.status === 'code' && filters.code.trim()) add('responseCode=', filters.code.trim());
  text('submissionId', filters.submissionId);
  text('userId', filters.userId);
  text('componentKey', filters.componentKey);
  if (filters.url.trim()) add('url=', '/' + escapeRegex(filters.url.trim()) + '/i');
  text('rootServiceLogId', filters.rootId);
  text('parentServiceLogId', filters.parentId);
  for (const row of filters.request) if (row.key.trim() && row.value.trim()) add('requestBody.' + bodyKey(row.key, 'data.') + '=', bodyValue(row.value.trim()));
  for (const row of filters.response) if (row.key.trim() && row.value.trim()) add('responseBody.' + bodyKey(row.key, 'data.resolved.') + '=', bodyValue(row.value.trim()));
  add('sort=', '-created');
  add('skip=', String(page * pageSize));
  add('limit=', String(pageSize));
  // Names keep their operator; values are encoded, so a comma, slash or ampersand in one stays in it.
  return parts.map(([name, value]) => encodeURIComponent(name.replace(/[<>=]+$/, '')) + name.match(/[<>=]+$/)![0] + encodeURIComponent(value)).join('&');
}

// A tree's root by ID, and one page of the calls under it, oldest first.
export const rootQuery = (id: string) => '_id=' + encodeURIComponent(id) + '&limit=1';
export const treeQuery = (rootId: string, page: number) => 'rootServiceLogId=' + encodeURIComponent(rootId) + '&sort=created&skip=' + page * treeLimit + '&limit=' + treeLimit;

export const failed = (log: Pick<ServiceLog, 'responseCode'>) => typeof log.responseCode === 'number' && log.responseCode >= 400;
// A call's shape in the window: a module execute, an API module or an external service.
export const callKind = (log: Pick<ServiceLog, 'type'>) => log.type === 'service' ? 'service' : log.type === 'remoteExecuteApi' ? 'api' : 'module';
export const isRoot = (log: Pick<ServiceLog, 'rootServiceLogId'>) => !log.rootServiceLogId;

// The name a call goes by: its service, the title of the module it ran, or that module's ID.
export function callName(log: ServiceLog, titles: Record<string, string> = {}) {
  if (log.type === 'service') return log.serviceName?.trim() || hostOf(log.url) || 'Service';
  return (log.moduleId && titles[log.moduleId]) || log.moduleId || 'Module';
}
function hostOf(url?: string | null) { try { return url ? new URL(url).hostname : ''; } catch { return ''; } }
// The URL without the host, for a module call; the whole URL for a service.
export function callTarget(log: ServiceLog) {
  if (!log.url) return '';
  if (log.type === 'service') return log.url;
  try { const url = new URL(log.url); return url.pathname + url.search; } catch { return log.url; }
}

export interface CallNode {
  log: ServiceLog;
  id: string;
  depth: number;
  parent?: string;
  children: string[];
  // Milliseconds from the tree's start.
  start: number;
  end: number;
  // The stretches no call under it covers, and their total: the time the call spent itself.
  own: [number, number][];
  ownMs: number;
  slow: boolean;
  failed: boolean;
}

export interface CallTree {
  rootId: string;
  // In tree order: each call followed by the calls it made, by start time.
  nodes: CallNode[];
  byId: Map<string, CallNode>;
  span: number;
  stats: { calls: number; modules: number; depth: number; failed: number };
  // More calls than one read returns.
  partial: boolean;
}

const time = (value: string) => { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : NaN; };

// The tree under a root. A call whose parent is not among those read hangs under the root, so none goes missing.
export function buildCallTree(root: ServiceLog, calls: ServiceLog[], partial = false): CallTree {
  const all = [root, ...calls.filter(call => call._id !== root._id)];
  const ids = new Set(all.map(call => call._id));
  const startOf = (log: ServiceLog) => { const start = time(log.requestTime); return Number.isFinite(start) ? start : time(log.created); };
  const endOf = (log: ServiceLog) => { const end = time(log.responseTime); return Number.isFinite(end) ? end : startOf(log) + (log.duration || 0); };
  const origin = Math.min(...all.map(startOf).filter(Number.isFinite));
  const children = new Map<string, ServiceLog[]>();
  for (const call of all.slice(1)) {
    const parent = call.parentServiceLogId && ids.has(call.parentServiceLogId) && call.parentServiceLogId !== call._id ? call.parentServiceLogId : root._id;
    const list = children.get(parent);
    if (list) list.push(call); else children.set(parent, [call]);
  }
  for (const list of children.values()) list.sort((a, b) => startOf(a) - startOf(b) || a._id.localeCompare(b._id));
  const nodes: CallNode[] = [];
  const byId = new Map<string, CallNode>();
  const seen = new Set<string>();
  // Walks the tree without recursion, since a long chain of calls could be deep; a cycle in bad data stops at
  // a call already placed.
  const stack: { log: ServiceLog; depth: number; parent?: string }[] = [{ log:root, depth:0 }];
  while (stack.length) {
    const { log, depth, parent } = stack.pop()!;
    if (seen.has(log._id)) continue;
    seen.add(log._id);
    const start = Math.max(0, startOf(log) - origin), end = Math.max(start, endOf(log) - origin);
    const node: CallNode = { log, id:log._id, depth, parent, children:[], start, end, own:[], ownMs:0, slow:(log.duration ?? end - start) >= slowAfter.wait, failed:failed(log) };
    nodes.push(node);
    byId.set(node.id, node);
    if (parent) byId.get(parent)!.children.push(node.id);
    const kids = children.get(log._id) || [];
    for (let index = kids.length - 1; index >= 0; index--) stack.push({ log:kids[index], depth:depth + 1, parent:log._id });
  }
  for (const node of nodes) {
    // Own time: the call's span less the union of its children's, which may overlap when they ran at once.
    const covered = node.children.map(id => byId.get(id)!).map(child => [Math.max(child.start, node.start), Math.min(child.end, node.end)] as [number, number])
      .filter(([from, to]) => to > from).sort((a, b) => a[0] - b[0]);
    let at = node.start;
    for (const [from, to] of covered) {
      if (from > at) node.own.push([at, from]);
      at = Math.max(at, to);
    }
    if (node.end > at) node.own.push([at, node.end]);
    node.ownMs = node.own.reduce((sum, [from, to]) => sum + to - from, 0);
  }
  const span = Math.max(1, ...nodes.map(node => node.end));
  return { rootId:root._id, nodes, byId, span, partial,
    stats:{ calls:nodes.length, modules:new Set(nodes.filter(node => node.log.type !== 'service' && node.log.moduleId).map(node => node.log.moduleId)).size,
      depth:Math.max(...nodes.map(node => node.depth)) + 1, failed:nodes.filter(node => node.failed).length } };
}

// The calls to show for a filter and Errors only: those that match, with every call above them, so the tree
// still reads from the root.
export function visibleCalls(tree: CallTree, filter: string, errorsOnly: boolean, titles: Record<string, string>, collapsed: Set<string>): CallNode[] {
  const needle = filter.trim().toLowerCase();
  const narrowed = Boolean(needle) || errorsOnly;
  const keep = new Set<string>();
  if (narrowed) {
    for (const node of tree.nodes) {
      const text = [callName(node.log, titles), node.log.url, node.log.componentKey, node.log.method, String(node.log.responseCode ?? '')].join(' ').toLowerCase();
      if ((!needle || text.includes(needle)) && (!errorsOnly || node.failed)) {
        for (let id: string | undefined = node.id; id && !keep.has(id); id = tree.byId.get(id)?.parent) keep.add(id);
      }
    }
  }
  const shown: CallNode[] = [];
  let hiddenBelow = Infinity;
  for (const node of tree.nodes) {
    if (node.depth > hiddenBelow) continue;
    hiddenBelow = Infinity;
    if (narrowed && !keep.has(node.id)) continue;
    shown.push(node);
    // A filter opens the way to what it found; otherwise a collapsed call hides the calls under it.
    if (!narrowed && collapsed.has(node.id)) hiddenBelow = node.depth;
  }
  return shown;
}

// Injected like readServiceLogs, so also self-contained: the titles of the modules a tree or a page of results
// names, read as readSseModule reads one. An ID that does not answer is left out and shows as its ID.
export async function readModuleTitles(ids: string[]): Promise<Record<string, string>> {
  const titles: Record<string, string> = {};
  await Promise.all(ids.filter(id => /^[0-9a-f]{24}$/i.test(id)).slice(0, 100).map(async id => {
    for (const base of ['/fbu/uapi', '/api/1.0']) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(location.origin + base + '/modules/' + id, { credentials:'include', headers:{ 'x-xsrf':'' }, signal:controller.signal });
        if (!response.ok) continue;
        const body = await response.json().catch(() => undefined);
        const module = body && typeof body === 'object' && body.data && typeof body.data === 'object' && !Array.isArray(body.data) && !('title' in body) ? body.data : body;
        const title = [module?.title, module?.name].find((value): value is string => typeof value === 'string' && value.trim() !== '');
        if (title) { titles[id] = title.trim(); return; }
      } catch {} finally { clearTimeout(timer); }
    }
  }));
  return titles;
}
