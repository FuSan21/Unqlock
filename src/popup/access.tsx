// Site access in the popup: what the background reports Unqlock holds, kept current as the browser changes it, and
// one way to ask for more. Every page reads it through useAccess, so they all show and ask the same way.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import * as Access from '@/lib/access';
import { send } from '@/lib/messages';
import { useEnvironment } from './environment';
import { usePages } from './pages';
import { embedded, firefox } from './runtime';

// The browser's own prompt where this page can show it. A frame without permissions.request asks in the prompt
// window, and so does Firefox's floating menu, whose frame lives inside the page. Firefox's toolbar popup asks
// directly: it closes when the prompt opens, so it tells the background first what the grant is for.
export const promptWindow = () => !api.permissions?.request || (firefox() && embedded());

export type Outcome = 'granted' | 'denied' | 'window';

interface AccessValue {
  state: Access.AccessState;
  // Whether the page the popup acts on needs access it does not have, and to what.
  pageMissing: boolean;
  missingDomains: string[];
  // The tooltip on a control that needs the page's access, or '' when it has it.
  reason: string;
  pending: boolean;
  // What a request ended in, to say beside the control that asked.
  message: string;
  refresh: () => Promise<Access.AccessState>;
  // `origins` narrows a custom-domain request to some of the missing domains, where the browser's prompt is used.
  request: (kind: Access.AccessKind, then?: Access.AfterGrant, origins?: string[]) => Promise<Outcome>;
}

const AccessContext = createContext<AccessValue | null>(null);

export function useAccess() {
  const access = useContext(AccessContext);
  if (!access) throw new Error('useAccess needs an AccessProvider');
  return access;
}

// Calls back whenever access may have changed: the background's broadcast, which reaches frames without a
// permissions API, the permissions events where there are some, and the page coming back into view.
export function useAccessChanged(callback: () => void) {
  const latest = useRef(callback);
  latest.current = callback;
  useEffect(() => {
    const changed = () => latest.current();
    const message = (incoming: { type?: string }) => { if (incoming?.type === 'access.changed') changed(); };
    const visible = () => { if (document.visibilityState === 'visible') changed(); };
    api.runtime.onMessage?.addListener(message);
    api.permissions?.onAdded?.addListener(changed);
    api.permissions?.onRemoved?.addListener(changed);
    document.addEventListener('visibilitychange', visible);
    return () => {
      api.runtime.onMessage?.removeListener(message);
      api.permissions?.onAdded?.removeListener(changed);
      api.permissions?.onRemoved?.removeListener(changed);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
}

// Asks for `origins`: the browser's prompt, called before any await so it still counts as the click, or the prompt
// window, which the background opens and finishes.
export async function requestAccess(kind: Access.AccessKind, origins: string[], then?: Access.AfterGrant): Promise<Outcome> {
  if (!promptWindow() && origins.length) {
    if (then) send({ type:'access.intent', then }, '').catch(() => {});
    return await api.permissions.request({ origins }) ? 'granted' : 'denied';
  }
  const result = await send({ type:'prompt.open', kind, ...(then ? { then } : {}) }, 'Could not open the Unqlock window.');
  return result.granted ? 'granted' : 'window';
}

export function AccessProvider({ children }: { children: ReactNode }) {
  const { target } = useEnvironment();
  const { visit } = usePages();
  const [state, setState] = useState<Access.AccessState>(Access.noAccess);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const url = target?.url;
  const reads = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reads.current;
    const reply = await send({ type:'access.state', ...(url ? { url } : {}) }, 'Could not check site access.');
    // Read field by field, so an answer missing one, as from an older background mid-update, shows access as held.
    const next: Access.AccessState = {
      unqork:reply.unqork !== false,
      domains:Array.isArray(reply.domains) ? reply.domains : [],
      page:reply.page && typeof reply.page.origin === 'string' ? reply.page : null
    };
    // Only the latest read applies, so a slow one cannot undo a newer answer.
    if (id === reads.current) setState(next);
    return next;
  }, [url]);
  useEffect(() => { refresh().catch(() => {}); }, [refresh, visit]);
  useAccessChanged(() => { refresh().then(next => { if (!next.page || next.page.granted) setMessage(''); }).catch(() => {}); });

  const missingDomains = useMemo(() => state.domains.filter(domain => !domain.granted).map(domain => domain.origin), [state]);
  const pageMissing = Boolean(state.page && !state.page.granted);

  const request = useCallback(async (kind: Access.AccessKind, then?: Access.AfterGrant, only?: string[]) => {
    // Worked out before any await, so the browser's prompt still counts as the click.
    const origins = kind === 'unqork' ? [Access.unqork] : kind === 'page' ? (state.page ? [state.page.origin] : []) : only ?? missingDomains;
    // The toolbar popup asks for the page itself; only a floating menu has the background resolve it.
    const asked = requestAccess(kind === 'page' && !embedded() ? (origins[0] === Access.unqork ? 'unqork' : 'domains') : kind, origins, then);
    setPending(true);
    setMessage('');
    try {
      const outcome = await asked;
      setMessage(outcome === 'window' ? 'Allow access in the Unqlock window.' : outcome === 'denied' ? 'Access was not allowed, so nothing changed.' : '');
      await refresh().catch(() => {});
      return outcome;
    } catch (error) {
      setMessage('Could not ask for access: ' + ((error as Error).message || 'try again.'));
      return 'denied';
    } finally { setPending(false); }
  }, [state, missingDomains, refresh]);

  const value = useMemo<AccessValue>(() => ({
    state, pageMissing, missingDomains, pending, message, refresh, request,
    reason:pageMissing ? Access.needs(state.page!.origin) : ''
  }), [state, pageMissing, missingDomains, pending, message, refresh, request]);
  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}
