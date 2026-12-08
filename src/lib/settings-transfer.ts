// Settings export and import. Pure functions over stored values; the popup does the reading and writing.
import type { Stored } from './api';
import { appearanceSettings, layoutKeys, styleKeys } from './appearance';
import * as Colors from './component-colors';
import * as DevOverlay from './dev-overlay';
import * as Environment from './environment';
import * as Labels from './label-settings';
import { choices } from './normalize';
import * as Panels from './panel-settings';
import * as RowLayout from './row-layout';
import * as SseDebugger from './sse-debugger';
import * as Toolbar from './toolbar-settings';

export const format = 1;
// An export is far smaller; anything larger is refused before it is read or parsed.
export const maxSize = 1024 * 1024;
export const tooLarge = 'This file is larger than 1 MB and is not an Unqlock export.';
// Sections follow the popup pages, so an import can replace one page's settings and keep the rest.
export const sections = {
  style: 'Component style',
  layout: 'Canvas layout',
  panels: 'Builder panels',
  environments: 'Environments',
  launcher: 'Floating launcher',
  debug: 'Debug tools'
};
export type SectionId = keyof typeof sections;
export interface Parsed { sections: SectionId[]; extensionVersion: string; exportedAt: Date | null; settings: Stored }

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const pick = <T extends object>(source: T, keys: string[]) => Object.fromEntries(keys.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key as keyof T]]));

function panelWidths(stored: Stored) {
  return Object.fromEntries(Panels.panelIds.map(id => [id, Panels.width(stored[Panels.rememberedKey(id)])]));
}

// The storage keys an export reads and an import may replace.
// Debug tools' four options; the two that need access to Unqork's builders are turned on through the background.
const debugKeys = [DevOverlay.key, SseDebugger.key, SseDebugger.replaceKey, SseDebugger.keepRunsKey];
export const storedKeys = [...debugKeys, 'appearance', 'rowLayout', 'canvasToolbar', Labels.key, 'componentColors', Colors.themeKey, 'builderPanels', Panels.tabsKey, Panels.tabsCollapsedKey, Panels.promotionsKey, Panels.restoresKey, 'environment', 'floating', ...Panels.panelIds.map(Panels.rememberedKey)];

// The debugger window's preferences live in the extension's localStorage rather than storage.local, so the
// popup reads them and passes them in.
interface CreateOptions { version: string; now?: Date; debuggerWindow?: SseDebugger.WindowPrefs }

export function create(stored: Stored, { version, now = new Date(), debuggerWindow }: CreateOptions) {
  return {
    unqlock: format,
    extensionVersion: version,
    exportedAt: now.toISOString(),
    settings: {
      appearance: appearanceSettings(stored.appearance),
      rowLayout: RowLayout.settings(stored.rowLayout),
      canvasToolbar: Toolbar.settings(stored.canvasToolbar),
      canvasLabels: Labels.mode(stored[Labels.key]),
      componentColors: Colors.settings(stored.componentColors),
      componentTheme: Colors.theme(stored[Colors.themeKey]),
      builderPanels: Panels.settings(stored.builderPanels),
      panelWidths: panelWidths(stored),
      navigationTabs: Panels.tabsMode(stored[Panels.tabsKey]),
      navigationTabsCollapsed: Panels.tabsCollapsed(stored[Panels.tabsCollapsedKey]),
      historyPromotions: Panels.promotionsMode(stored[Panels.promotionsKey]),
      historyRestores: Panels.restoresMode(stored[Panels.restoresKey]),
      environment: Environment.settings(stored.environment),
      floating: Environment.floatingSettings(stored.floating),
      ...Object.fromEntries(debugKeys.map(key => [key, SseDebugger.enabled(stored[key])])),
      sseDebuggerWindow: SseDebugger.windowPrefs(debuggerWindow)
    }
  };
}

export function stringify(stored: Stored, options: CreateOptions) {
  return JSON.stringify(create(stored, options), null, 2) + '\n';
}

// Returns the sections present in a file. Invalid values are rejected here, before anything is written.
export function parse(text: unknown): Parsed {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Paste exported settings or choose a JSON file.');
  if (text.length > maxSize) throw new Error(tooLarge);
  let file: Stored;
  try { file = JSON.parse(text); } catch { throw new Error('This is not valid JSON. Copy the whole export and try again.'); }
  if (!isObject(file) || !Number.isInteger(file.unqlock) || !isObject(file.settings)) throw new Error('This JSON is not an Unqlock settings export.');
  if ((file.unqlock as number) > format) throw new Error('These settings come from a newer version of Unqlock. Update Unqlock and try again.');
  const settings = file.settings;
  for (const key of ['appearance', 'rowLayout', 'canvasToolbar', 'componentColors', 'builderPanels', 'panelWidths', 'environment', 'floating', 'sseDebuggerWindow']) {
    if (Object.hasOwn(settings, key) && !isObject(settings[key])) throw new Error('The ' + key + ' value must be an object.');
  }
  if (Object.hasOwn(settings, Panels.tabsKey) && !(Panels.tabsModes as readonly unknown[]).includes(settings[Panels.tabsKey])) throw new Error('The navigationTabs value must be ' + choices(Panels.tabsModes) + '.');
  if (Object.hasOwn(settings, Panels.restoresKey) && !(Panels.restoresModes as readonly unknown[]).includes(settings[Panels.restoresKey])) throw new Error('The historyRestores value must be ' + choices(Panels.restoresModes) + '.');
  if (Object.hasOwn(settings, Colors.themeKey) && Colors.theme(settings[Colors.themeKey]) !== settings[Colors.themeKey]) throw new Error('The componentTheme value must be ' + choices(Colors.themes.map(entry => entry.id)) + '.');
  if (Object.hasOwn(settings, Labels.key) && Labels.mode(settings[Labels.key]) !== settings[Labels.key]) throw new Error('The canvasLabels value must be ' + choices(Labels.modes.map(([id]) => id)) + '.');
  // Exports before Environment hold true or false for promotion badges.
  if (Object.hasOwn(settings, Panels.promotionsKey) && typeof settings[Panels.promotionsKey] !== 'boolean' && !(Panels.promotionsModes as readonly unknown[]).includes(settings[Panels.promotionsKey])) throw new Error('The historyPromotions value must be ' + choices(Panels.promotionsModes) + '.');
  for (const key of [Panels.tabsCollapsedKey, ...debugKeys]) {
    if (Object.hasOwn(settings, key) && typeof settings[key] !== 'boolean') throw new Error('The ' + key + ' value must be true or false.');
  }
  const appearance = settings.appearance || {};
  const isLayoutKey = (key: string) => (layoutKeys as string[]).includes(key);
  const present: Record<SectionId, boolean> = {
    // The home switch travels in every export but is not part of Component style.
    style: Object.keys(appearance).some(key => key !== 'enabled' && !isLayoutKey(key)) || Boolean(settings.componentColors) || Object.hasOwn(settings, Colors.themeKey),
    layout: Object.keys(appearance).some(isLayoutKey) || Boolean(settings.rowLayout || settings.canvasToolbar) || Object.hasOwn(settings, Labels.key),
    panels: Boolean(settings.builderPanels || settings.panelWidths) || [Panels.tabsKey, Panels.tabsCollapsedKey, Panels.promotionsKey, Panels.restoresKey].some(key => Object.hasOwn(settings, key)),
    environments: Boolean(settings.environment) && ['groups', 'blockProduction', 'autoDiscover'].some(key => Object.hasOwn(settings.environment as object, key)),
    launcher: Boolean(settings.floating) || Object.hasOwn(settings.environment || {}, 'badge'),
    debug: Boolean(settings.sseDebuggerWindow) || debugKeys.some(key => Object.hasOwn(settings, key))
  };
  if (present.environments) {
    try { Environment.settings(settings.environment); } catch (error) { throw new Error('Environments: ' + (error as Error).message); }
  }
  const found = (Object.keys(sections) as SectionId[]).filter(id => present[id]);
  if (!found.length) throw new Error('This export contains no settings to import.');
  return {
    sections: found,
    extensionVersion: typeof file.extensionVersion === 'string' ? file.extensionVersion.slice(0, 20) : '',
    exportedAt: typeof file.exportedAt === 'string' && !Number.isNaN(Date.parse(file.exportedAt)) ? new Date(file.exportedAt) : null,
    settings
  };
}

// Builds the storage update for the chosen sections. Keys a section owns are replaced; everything else is kept.
// The environment is returned separately because the background saves it and registers custom-domain badges,
// as are Detach dev overlay and the SSE debugger, which the background turns on only with access to Unqork's
// builders, and the debugger window's preferences, which go to localStorage.
export function apply(parsed: Parsed, chosen: SectionId[], stored: Stored) {
  const settings = parsed.settings;
  const selected = (id: SectionId) => chosen.includes(id) && parsed.sections.includes(id);
  const update: Record<string, unknown> = {};
  const current = appearanceSettings(stored.appearance);
  const incoming = appearanceSettings(settings.appearance);
  // As with Reset style, the home switch stays as it is: a file shared by a teammate with styling off does
  // not turn it off here.
  if (selected('style') || selected('layout')) {
    update.appearance = {
      ...current,
      ...(selected('style') ? pick(incoming, styleKeys) : {}),
      ...(selected('layout') ? pick(incoming, layoutKeys) : {})
    };
  }
  // A style import replaces the colors and theme too; a file without them restores the defaults.
  if (selected('style')) {
    update.componentColors = Colors.settings(settings.componentColors);
    update[Colors.themeKey] = Colors.theme(settings[Colors.themeKey]);
  }
  if (selected('layout')) {
    update.rowLayout = RowLayout.settings(settings.rowLayout);
    update.canvasToolbar = Toolbar.settings(settings.canvasToolbar);
    update[Labels.key] = Labels.mode(settings[Labels.key]);
  }
  if (selected('panels')) {
    update.builderPanels = Panels.settings(settings.builderPanels);
    for (const id of Panels.panelIds) update[Panels.rememberedKey(id)] = Panels.width(settings.panelWidths?.[id]);
    update[Panels.tabsKey] = Panels.tabsMode(settings[Panels.tabsKey]);
    update[Panels.tabsCollapsedKey] = Panels.tabsCollapsed(settings[Panels.tabsCollapsedKey]);
    update[Panels.promotionsKey] = Panels.promotionsMode(settings[Panels.promotionsKey]);
    update[Panels.restoresKey] = Panels.restoresMode(settings[Panels.restoresKey]);
  }
  let overlay: { detach: boolean; debugger: boolean } | null = null;
  let debuggerWindow: SseDebugger.WindowPrefs | null = null;
  if (selected('debug')) {
    update[SseDebugger.replaceKey] = SseDebugger.enabled(settings[SseDebugger.replaceKey]);
    update[SseDebugger.keepRunsKey] = SseDebugger.enabled(settings[SseDebugger.keepRunsKey]);
    overlay = { detach:DevOverlay.enabled(settings[DevOverlay.key]), debugger:SseDebugger.enabled(settings[SseDebugger.key]) };
    debuggerWindow = SseDebugger.windowPrefs(settings.sseDebuggerWindow);
  }
  if (selected('launcher') && settings.floating) update.floating = Environment.floatingSettings(settings.floating);
  let environment: Environment.EnvironmentSettings | null = null;
  if (selected('environments') || (selected('launcher') && Object.hasOwn(settings.environment || {}, 'badge'))) {
    environment = Environment.settings(stored.environment);
    if (selected('environments')) {
      const imported = Environment.settings(settings.environment);
      environment = { ...environment, blockProduction:imported.blockProduction, autoDiscover:imported.autoDiscover, groups:imported.groups };
    }
    if (selected('launcher') && Object.hasOwn(settings.environment || {}, 'badge')) environment.badge = settings.environment.badge === true;
    environment = Environment.settings(environment);
  }
  return { update, environment, overlay, debuggerWindow };
}

export function fileName(now = new Date()) {
  return 'unqlock-settings-' + now.toISOString().slice(0, 10) + '.json';
}
