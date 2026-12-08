import { expect, test } from 'vitest';
import { bodyValue, buildCallTree, callName, emptyFilters, filterProblem, logQuery, rootQuery, treeQuery, visibleCalls, type ServiceLog } from '@/lib/service-logs';

const at = (ms: number) => new Date(Date.UTC(2026, 11, 8, 19, 0, 0) + ms).toISOString();
let next = 0;
function log(fields: Partial<ServiceLog> & { start: number; end: number }): ServiceLog {
  const { start, end, ...rest } = fields;
  return { _id:'log' + ++next, type:'remoteExecuteApi', requestTime:at(start), responseTime:at(end), duration:end - start, created:at(end), responseCode:200, moduleId:'646125c9ce236b1c9e80986d', ...rest };
}
const decoded = (query: string) => query.split('&').map(part => { const [, name, op, value] = /^([^<>=]+)([<>]?=)(.*)$/.exec(part)!; return [decodeURIComponent(name), op, decodeURIComponent(value)]; });

test('filters become an api-query-params query, newest first, a page at a time', () => {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0);
  expect(decoded(logQuery(emptyFilters('646125C9CE236B1C9E80986D'), 0, now))).toEqual([
    ['moduleId', '=', '646125c9ce236b1c9e80986d'],
    ['created', '>=', new Date(now - 3600e3).toISOString()],
    ['sort', '=', '-created'], ['skip', '=', '0'], ['limit', '=', '50']
  ]);
  const filters = { ...emptyFilters(), type:'services' as const, serviceName:'docu.sign (v2)', time:'any' as const, status:'errors' as const,
    submissionId:' 6a1 ', userId:'unqorkgsuite_a.b@x.com', componentKey:'callService', url:'/api/a?b=1&c', rootId:'r1', parentId:'p1',
    request:[{ key:'companyName', value:'Acme, Inc' }, { key:'data.state', value:'NY' }, { key:'', value:'' }], response:[{ key:'data.resolved.status', value:'done' }] };
  expect(decoded(logQuery(filters, 2, now))).toEqual([
    ['type', '=', 'service'], ['serviceName', '=', '/docu\\.sign \\(v2\\)/i'],
    ['responseCode', '>=', '400'],
    ['submissionId', '=', '6a1'], ['userId', '=', 'unqorkgsuite_a.b@x.com'], ['componentKey', '=', 'callService'],
    ['url', '=', '/\\/api\\/a\\?b=1&c/i'], ['rootServiceLogId', '=', 'r1'], ['parentServiceLogId', '=', 'p1'],
    ['requestBody.data.companyName', '=', '/^Acme, Inc$/'], ['requestBody.data.state', '=', 'string(NY),NY'], ['responseBody.data.resolved.status', '=', 'string(done),done'],
    ['sort', '=', '-created'], ['skip', '=', '100'], ['limit', '=', '50']
  ]);
  // An ampersand or comma in a value stays in it.
  expect(logQuery(filters, 0, now)).toContain('url=' + encodeURIComponent('/\\/api\\/a\\?b=1&c/i'));
  expect(decoded(logQuery({ ...emptyFilters(), type:'modules', time:'custom', from:'2026-12-08T10:00', to:'', status:'code', code:'412' }, 0, now)).slice(0, 3)).toEqual([
    ['type', '=', 'remoteExecute,remoteExecuteApi'], ['created', '>=', new Date('2026-12-08T10:00').toISOString()], ['responseCode', '=', '412']
  ]);
  expect(decoded(logQuery({ ...emptyFilters(), status:'success' }, 0, now))).toContainEqual(['responseCode', '=', '200,202']);
  expect(rootQuery('abc')).toBe('_id=abc&limit=1');
  expect(treeQuery('abc', 1)).toBe('rootServiceLogId=abc&sort=created&skip=1000&limit=1000');
});

// Checked against Unqork: api-query-params reads 412, true or an ISO date as that type, so a body value goes both as
// text and as typed; a comma or a leading slash would change the syntax, so those match as exact text.
test('a body value matches the text typed and what it reads as', () => {
  expect(bodyValue('412')).toBe('string(412),412');
  expect(bodyValue('2026-12-08T19:00:00.000Z')).toBe('string(2026-12-08T19:00:00.000Z),2026-12-08T19:00:00.000Z');
  expect(bodyValue('a,b')).toBe('/^a,b$/');
  expect(bodyValue('/x.y')).toBe(String.raw`/^\/x\.y$/`);
});

test('filters that cannot be sent say why', () => {
  expect(filterProblem(emptyFilters('646125c9ce236b1c9e80986d'))).toBeUndefined();
  expect(filterProblem(emptyFilters('nope'))).toMatch(/24 characters/);
  expect(filterProblem({ ...emptyFilters(), status:'code', code:'41' })).toMatch(/three digits/);
  expect(filterProblem({ ...emptyFilters(), time:'custom' })).toMatch(/starts or ends/);
  expect(filterProblem({ ...emptyFilters(), time:'custom', from:'2026-12-09T10:00', to:'2026-12-08T10:00' })).toMatch(/ends before/);
  expect(filterProblem({ ...emptyFilters(), request:[{ key:'data.a', value:'1' }, { key:'data.b', value:'' }] })).toBe('Each request value needs both a key and a value.');
  expect(filterProblem({ ...emptyFilters(), response:[{ key:'', value:'done' }] })).toBe('Each response value needs both a key and a value.');
});

test('a run becomes a tree on one time axis, each call with its own time', () => {
  const root = log({ type:'remoteExecute', start:0, end:1000 });
  // Two calls overlap in time under one parent; a third fails; an orphan's parent was not read.
  const a = log({ start:100, end:600, rootServiceLogId:root._id, parentServiceLogId:root._id });
  const b = log({ start:400, end:800, rootServiceLogId:root._id, parentServiceLogId:root._id });
  const a1 = log({ type:'service', serviceName:'docusign', start:150, end:450, responseCode:412, rootServiceLogId:root._id, parentServiceLogId:a._id });
  const orphan = log({ start:900, end:950, rootServiceLogId:root._id, parentServiceLogId:'gone' });
  const tree = buildCallTree(root, [orphan, b, a1, a]);
  expect(tree.nodes.map(node => [node.id, node.depth])).toEqual([[root._id, 0], [a._id, 1], [a1._id, 2], [b._id, 1], [orphan._id, 1]]);
  expect(tree.span).toBe(1000);
  // The root is covered by a and b from 100 to 800, and by the orphan from 900 to 950.
  expect(tree.byId.get(root._id)!.own).toEqual([[0, 100], [800, 900], [950, 1000]]);
  expect(tree.byId.get(root._id)!.ownMs).toBe(250);
  expect(tree.byId.get(a._id)!.own).toEqual([[100, 150], [450, 600]]);
  expect(tree.byId.get(a1._id)!.ownMs).toBe(300);
  expect(tree.stats).toEqual({ calls:5, modules:1, depth:3, failed:1 });
  expect(callName(a1)).toBe('docusign');
  expect(callName(a, { '646125c9ce236b1c9e80986d':'Get Requirements' })).toBe('Get Requirements');

  // Errors only keeps the failing call and every call above it; a filter matches names, URLs and components.
  expect(visibleCalls(tree, '', true, {}, new Set()).map(node => node.id)).toEqual([root._id, a._id, a1._id]);
  expect(visibleCalls(tree, 'DOCU', false, {}, new Set()).map(node => node.id)).toEqual([root._id, a._id, a1._id]);
  // Collapsing a call hides the calls under it.
  expect(visibleCalls(tree, '', false, {}, new Set([a._id])).map(node => node.id)).toEqual([root._id, a._id, b._id, orphan._id]);
});

test('a slow call is marked, and a cycle in bad data does not hang the tree', () => {
  const root = log({ type:'remoteExecute', start:0, end:5000 });
  const slow = log({ start:0, end:4000, rootServiceLogId:root._id, parentServiceLogId:root._id });
  const loop1 = log({ start:10, end:20, rootServiceLogId:root._id, parentServiceLogId:'x' });
  loop1.parentServiceLogId = loop1._id;
  const tree = buildCallTree(root, [slow, loop1]);
  expect(tree.byId.get(slow._id)!.slow).toBe(true);
  expect(tree.byId.get(root._id)!.slow).toBe(true);
  expect(tree.nodes).toHaveLength(3);
});
