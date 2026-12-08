// Import steps shared by Import & export and the prompt window's file import.
import { api } from '@/lib/api';
import * as Environment from '@/lib/environment';
import { send } from '@/lib/messages';
import * as SseDebugger from '@/lib/sse-debugger';
import { clearRuns } from '@/lib/sse-history';
import * as Transfer from '@/lib/settings-transfer';

export const { storedKeys } = Transfer;

// What an export holds: storage, and the debugger window's preferences from this page's localStorage, which every
// extension page shares.
export async function exportText(version: string) {
  const stored = await api.storage.local.get(storedKeys);
  return Transfer.stringify(stored, { version, debuggerWindow:SseDebugger.readWindowPrefs(localStorage) });
}

const overlayNames = { detach:'Detach dev overlay', debugger:'Unqlock SSE debugger' } as const;

// A chosen file's text, refusing anything an export could not be.
export async function readFile(file: File) {
  if (file.size > Transfer.maxSize) throw new Error(Transfer.tooLarge);
  try { return await file.text(); }
  catch { throw new Error('Could not read ' + file.name + '. Try again.'); }
}

// "Unqlock 1.6.0 · exported … · team.json", for the review.
export function origin(parsed: Transfer.Parsed, source: string) {
  return [parsed.extensionVersion && 'Unqlock ' + parsed.extensionVersion, parsed.exportedAt && 'exported ' + parsed.exportedAt.toLocaleString(), source].filter(Boolean).join(' · ');
}

// The sections chosen in a review, in the file's order, or an error when none are.
export function chosenSections(parsed: Transfer.Parsed, chosen: Transfer.SectionId[]) {
  const sections = parsed.sections.filter(id => chosen.includes(id));
  if (!sections.length) throw new Error('Choose at least one setting to import.');
  return sections;
}

// Writes the chosen sections. The background owns environment storage and registers badges for custom
// domains, so environments go to it; the rest is written here.
export async function importSections(parsed: Transfer.Parsed, chosen: Transfer.SectionId[], saveEnvironment: (replace: Environment.EnvironmentSettings) => Promise<{ missingOrigins: string[] }>) {
  const stored = await api.storage.local.get(storedKeys);
  const { update, environment, overlay, debuggerWindow } = Transfer.apply(parsed, chosen, stored);
  const saved = environment ? await saveEnvironment(environment) : null;
  if (Object.keys(update).length) await api.storage.local.set(update);
  // Turning Keep past runs off deletes the runs it kept, as its switch does; open debugger windows follow.
  if (update[SseDebugger.keepRunsKey] === false) clearRuns(localStorage);
  if (debuggerWindow) SseDebugger.writeWindowPrefs(localStorage, debuggerWindow);
  // The background turns these two on only while the browser grants Unqork sites, which it may withhold. An option
  // the file turns on without that access is named, to turn on in Debug tools once it is allowed.
  const needsAccess: string[] = [];
  if (overlay) {
    for (const option of ['detach', 'debugger'] as const) {
      const result = await send({ type:'devOverlay.set', on:overlay[option], ...(option === 'debugger' ? { option } : {}) }, 'Could not save ' + overlayNames[option] + '.');
      if (result.needsAccess) needsAccess.push(overlayNames[option]);
    }
  }
  return { update, names:chosen.map(id => Transfer.sections[id]).join(', '), missingOrigins:saved?.missingOrigins ?? null, needsAccess };
}

// The note after an import that left an option off because the browser withholds Unqork sites.
export function accessNote(needsAccess: string[]) {
  if (!needsAccess.length) return '';
  return ' ' + needsAccess.join(' and ') + ' stayed off: allow Unqork sites in Site access, then turn ' + (needsAccess.length > 1 ? 'them' : 'it') + ' on in Debug tools.';
}
