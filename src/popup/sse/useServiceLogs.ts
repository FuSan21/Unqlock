// The window's service logs: call trees by the log ID they were asked for, the Service logs tab's search, and the
// titles of the modules they name. All of it stays in this window's memory: service logs hold submission data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildCallTree, emptyFilters, filterProblem, isRoot, logQuery, pageSize, rootQuery, treeLimit, treeQuery, type CallTree, type LogFilters, type ServiceLog } from '@/lib/service-logs';
import { moduleTitles, serviceLogs } from './tab';

export type TreeState =
  | { status: 'loading' }
  // Unqork writes a run's log a moment after it answers, so a missing root is looked for again.
  | { status: 'waiting' }
  | { status: 'missing' }
  | { status: 'error'; error: string }
  | { status: 'ready'; tree: CallTree; more?: boolean; moreError?: string };

export interface Search {
  filters: LogFilters;
  logs: ServiceLog[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
  // Whether another page may follow, and whether it is being read.
  more: boolean;
  loadingMore: boolean;
  // When the search ran; later pages keep its time range.
  at: number;
}

// Delays before looking for a run's log again, when it is not there yet.
export const retryDelays = [1000, 3000];

export function useServiceLogs(tab: number, host: string | undefined, moduleId: string | undefined) {
  const [titles, setTitles] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const [trees, setTrees] = useState<Record<string, TreeState>>({});
  const treesRef = useRef(trees);
  treesRef.current = trees;
  const timers = useRef(new Set<number>());
  const [search, setSearch] = useState<Search>(() => ({ filters:emptyFilters(moduleId), logs:[], status:'idle', more:false, loadingMore:false, at:0 }));
  const searches = useRef(0);

  // Another host holds other logs and other modules.
  const hostRef = useRef(host);
  useEffect(() => {
    if (hostRef.current === host) return;
    hostRef.current = host;
    asked.current.clear();
    setTitles({});
    setTrees({});
    setSearch(current => ({ ...current, logs:[], status:'idle', more:false, error:undefined }));
  }, [host]);
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); }, []);

  const later = (ms: number, then: () => void) => {
    const timer = window.setTimeout(() => { timers.current.delete(timer); then(); }, ms);
    timers.current.add(timer);
  };

  // Titles for the modules a list names, each asked for once.
  const nameModules = useCallback((logs: ServiceLog[]) => {
    const ids = [...new Set(logs.map(log => log.moduleId).filter((id): id is string => Boolean(id) && !asked.current.has(id!)))];
    if (!ids.length) return;
    for (const id of ids) asked.current.add(id);
    moduleTitles(tab, ids).then(found => { if (Object.keys(found).length) setTitles(current => ({ ...current, ...found })); });
  }, [tab]);

  const put = (id: string, state: TreeState) => setTrees(current => ({ ...current, [id]: state }));

  // The whole tree a log belongs to: its root, then every call under it, a thousand at a time.
  const loadTree = useCallback(async (id: string, attempt = 0) => {
    put(id, attempt ? { status:'waiting' } : { status:'loading' });
    const found = await serviceLogs(tab, rootQuery(id));
    if (!found.ok) { put(id, { status:'error', error:found.error }); return; }
    const log = found.logs[0];
    if (!log) {
      if (attempt < retryDelays.length) { put(id, { status:'waiting' }); later(retryDelays[attempt], () => loadTree(id, attempt + 1)); }
      else put(id, { status:'missing' });
      return;
    }
    let root = log;
    if (!isRoot(log)) {
      const top = await serviceLogs(tab, rootQuery(log.rootServiceLogId!));
      if (top.ok && top.logs[0]) root = top.logs[0];
    }
    const calls = await serviceLogs(tab, treeQuery(root._id, 0));
    if (!calls.ok) { put(id, { status:'error', error:calls.error }); return; }
    // A call the root query found but the tree query did not, as when the root is missing, still shows.
    const list = root === log || calls.logs.some(call => call._id === log._id) ? calls.logs : [...calls.logs, log];
    put(id, { status:'ready', tree:buildCallTree(root, list, calls.logs.length >= treeLimit) });
    nameModules([root, ...calls.logs]);
  }, [tab, nameModules]);

  const tree = useCallback((id: string) => trees[id], [trees]);
  // Reads a tree the first time it is shown.
  const ensureTree = useCallback((id: string) => { if (!treesRef.current[id]) loadTree(id); }, [loadTree]);

  // The next thousand calls of a tree that had more.
  const moreTree = useCallback(async (id: string) => {
    const state = treesRef.current[id];
    if (state?.status !== 'ready' || state.more) return;
    put(id, { ...state, more:true, moreError:undefined });
    const { tree } = state;
    const page = Math.ceil((tree.nodes.length - 1) / treeLimit);
    const next = await serviceLogs(tab, treeQuery(tree.rootId, page));
    if (!next.ok) { put(id, { ...state, more:false, moreError:next.error }); return; }
    const calls = [...tree.nodes.slice(1).map(node => node.log), ...next.logs];
    put(id, { status:'ready', tree:buildCallTree(tree.nodes[0].log, calls, next.logs.length >= treeLimit) });
    nameModules(next.logs);
  }, [tab, nameModules]);

  // Runs the filters from the first page; Load more reads the next with the same time range.
  const run = useCallback(async (filters: LogFilters) => {
    const problem = filterProblem(filters);
    if (problem) { setSearch(current => ({ ...current, filters, status:'error', error:problem })); return; }
    const id = ++searches.current;
    const at = Date.now();
    setSearch({ filters, logs:[], status:'loading', more:false, loadingMore:false, at });
    const result = await serviceLogs(tab, logQuery(filters, 0, at));
    if (id !== searches.current) return;
    if (!result.ok) { setSearch(current => ({ ...current, status:'error', error:result.error })); return; }
    setSearch(current => ({ ...current, logs:result.logs, status:'ready', more:result.logs.length >= pageSize }));
    nameModules(result.logs);
  }, [tab, nameModules]);

  const more = useCallback(async () => {
    const current = search;
    if (current.status !== 'ready' || !current.more || current.loadingMore) return;
    const id = searches.current;
    setSearch({ ...current, loadingMore:true, error:undefined });
    const result = await serviceLogs(tab, logQuery(current.filters, Math.ceil(current.logs.length / pageSize), current.at));
    if (id !== searches.current) return;
    if (!result.ok) { setSearch(latest => ({ ...latest, loadingMore:false, error:result.error })); return; }
    // A record written since the first page can shift later pages by one; each is listed once.
    const seen = new Set(current.logs.map(log => log._id));
    setSearch(latest => ({ ...latest, loadingMore:false, logs:[...latest.logs, ...result.logs.filter(log => !seen.has(log._id))], more:result.logs.length >= pageSize }));
    nameModules(result.logs);
  }, [search, tab, nameModules]);

  const setFilters = useCallback((filters: LogFilters) => setSearch(current => ({ ...current, filters, ...(current.status === 'error' ? { status:'idle' as const, error:undefined } : {}) })), []);

  return { titles, tree, ensureTree, loadTree, moreTree, search, run, more, setFilters };
}

export type ServiceLogs = ReturnType<typeof useServiceLogs>;
