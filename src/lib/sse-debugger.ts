import type { Stored } from './api';
import { flag, oneOf } from './normalize';
import { inputShapes, type InputShape } from './sse-run';

// Unqlock SSE debugger, an opt-in Debug tools option beside Detach dev overlay and independent of it.
// While on, the dev-overlay content script adds Open in Unqlock debugger to Unqork's drawer, which opens
// this extension's own window for that builder tab. It shares Detach's unqork.io access.
export const key = 'sseDebugger';
// While the debugger is on: hide Unqork's dev overlay and open Unqlock's debugger from Server-Side Execute.
export const replaceKey = 'sseDebuggerReplace';
// While the debugger is on: keep its past runs after the window closes (src/lib/sse-history.ts). Off by
// default, since they hold submission data; turning it off deletes them.
export const keepRunsKey = 'sseDebuggerKeepRuns';
export const enabled = flag;
export const page = '/sse.html';
// The window opens maximized; this is its size only where a browser refuses that and the screen is unknown.
export const size = { width:1280, height:800 };

// The debugger window's own preferences, which it keeps in the extension's localStorage, shared by every debugger
// window and the popup, so Import & export can carry them: panel and column widths, the view switches, and where
// the input goes. A width is absent until it is first dragged.
export const windowKeys = {
  rail:'unqlock.sse.rail', inspector:'unqlock.sse.inspector', callName:'unqlock.sse.callName', laneKey:'unqlock.sse.laneKey',
  values:'unqlock.sse.values', hideSetup:'unqlock.sse.hideSetup', includeMetadata:'unqlock.sse.includeMetadata', inputShape:'unqlock.sse.inputShape'
} as const;
const widthNames = ['rail', 'inspector', 'callName', 'laneKey'] as const;
const switchNames = ['values', 'hideSetup', 'includeMetadata'] as const;
export const shapeIds = inputShapes.map(shape => shape.id);
export type WindowPrefs = Partial<Record<typeof widthNames[number], number>> & Record<typeof switchNames[number], boolean> & { inputShape: InputShape };

const width = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 100 && value <= 4000 ? Math.round(value) : undefined;
const shape = oneOf(shapeIds, 'data');

// A file's or the window's values, each falling back to its default.
export function windowPrefs(value?: Stored): WindowPrefs {
  const prefs = { inputShape:shape(value?.inputShape) } as WindowPrefs;
  for (const name of switchNames) prefs[name] = value?.[name] === true;
  for (const name of widthNames) { const each = width(value?.[name]); if (each !== undefined) prefs[name] = each; }
  return prefs;
}

export function readWindowPrefs(storage: Pick<Storage, 'getItem'>): WindowPrefs {
  const stored: Stored = { inputShape:storage.getItem(windowKeys.inputShape) };
  for (const name of switchNames) stored[name] = storage.getItem(windowKeys[name]) === 'true';
  for (const name of widthNames) stored[name] = Number(storage.getItem(windowKeys[name])) || undefined;
  return windowPrefs(stored);
}

// Writes them as the window reads them; a width the file lacks goes back to the window's default.
export function writeWindowPrefs(storage: Pick<Storage, 'setItem' | 'removeItem'>, prefs: WindowPrefs) {
  storage.setItem(windowKeys.inputShape, prefs.inputShape);
  for (const name of switchNames) storage.setItem(windowKeys[name], String(prefs[name]));
  for (const name of widthNames) {
    if (prefs[name] === undefined) storage.removeItem(windowKeys[name]);
    else storage.setItem(windowKeys[name], String(prefs[name]));
  }
}
