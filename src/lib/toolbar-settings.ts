import type { Stored } from './api';
import { oneOf } from './normalize';

// Each control either keeps Unqork's own behavior or adds to it, starting from its own default.
export const controls = {
  search: { label:'Search bar', always:'Always visible', fallback:'native' },
  sort: { label:'Sort mode', always:'Switches', fallback:'native' },
  // A list of the search's matches under the field, which goes to the one picked.
  results: { label:'Search results', always:'Dropdown', fallback:'always' },
  // A button before the search that collapses every container on the canvas, or expands them all.
  containers: { label:'Collapse all', always:'Button', fallback:'always' }
} as const;
export type ToolbarControl = keyof typeof controls;
export const modes = ['native', 'always'] as const;
export type ToolbarMode = typeof modes[number];

// What happens to the canvas containers when a module opens: Unqork's default, all collapsed or all expanded.
export const openedModes = [['native', 'Default'], ['collapsed', 'All collapsed'], ['expanded', 'All expanded']] as const;
export type OpenedMode = typeof openedModes[number][0];
export const opened = oneOf(openedModes.map(([id]) => id), 'native');

export type ToolbarSettings = Record<ToolbarControl, ToolbarMode> & { opened: OpenedMode };

export function settings(value?: Stored): ToolbarSettings {
  const result = Object.fromEntries(Object.entries(controls).map(([id, control]) => [id, oneOf(modes, control.fallback)(value?.[id])])) as Record<ToolbarControl, ToolbarMode>;
  return { ...result, opened:opened(value?.opened) };
}
