import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { send } from '@/lib/messages';
import { originLabel, type AccessKind, type AfterGrant } from '@/lib/access';

interface Copy { title: (host?: string) => string; lead: string; uses: string[]; done: string }

const copy: Record<AccessKind, Copy> = {
  unqork: {
    title:() => 'Allow Unqlock on Unqork sites?',
    lead:'Unqlock asks for this when you install it, and your browser is holding it back now. It covers Unqork’s own sites only.',
    uses:['Style components and arrange the builder', 'Show the environment badge and floating launcher', 'Run Debug tools, Detach dev overlay and the SSE debugger when you use them'],
    done:'Unqlock works on Unqork sites again.'
  },
  page: {
    title:host => 'Allow Unqlock on ' + (host || 'this site') + '?',
    lead:'Unqlock needs this site’s permission to work from the floating launcher here.',
    uses:['Log submission and cache data to the page’s DevTools Console', 'Edit in-memory properties and run components, after you confirm each one'],
    done:'Unqlock is ready in the menu on that page.'
  },
  domains: {
    title:() => 'Allow automatic badges on your domains?',
    lead:'Your saved custom domains need site access before Unqlock can show its environment badge on them.',
    uses:['Show the environment badge and floating launcher on these domains'],
    done:'Automatic badges are on. Open tabs on these domains show the badge now.'
  }
};

type Phase = 'loading' | 'ask' | 'pending' | 'granted' | 'denied' | 'error';

// Once access is allowed there is nothing left to do here, so the window closes itself after a short count;
// Done and Escape still close it at once.
function ClosingIn({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) { window.close(); return; }
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return <p id="prompt-closing" className="prompt-fine" aria-hidden="true">Closing in {left}…</p>;
}

export function AccessRequest({ kind, tab, then, onBusy }: { kind: AccessKind; tab?: string; then?: AfterGrant; onBusy: (busy: boolean) => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [origins, setOrigins] = useState<string[]>([]);
  const [host, setHost] = useState<string | undefined>();
  const [error, setError] = useState('');
  const focus = useRef<HTMLButtonElement>(null);
  const text = copy[kind];

  // Tells the background, which finishes the request, such as turning on the option it was asked for; every
  // open Unqlock page hears of the new access from the background itself.
  async function finish() {
    await send({ type:'prompt.granted', kind, tab, ...(then ? { then } : {}) }, 'Could not finish the request.');
    setPhase('granted');
  }

  useEffect(() => {
    send({ type:'prompt.describe', kind, tab }, 'Could not read the request.').then(async result => {
      setOrigins(result.origins);
      setHost(result.host);
      // Nothing left to ask for, such as badges granted in the meantime.
      if (!result.origins.length) await finish();
      else setPhase('ask');
    }).catch((reason: Error) => { setError(reason.message); setPhase('error'); });
  }, [kind, tab]);

  useEffect(() => {
    if (phase !== 'loading' && phase !== 'pending') focus.current?.focus();
  }, [phase]);

  async function allow() {
    setPhase('pending');
    onBusy(true);
    try {
      // The browser's prompt, called before any await so it still counts as this click.
      if (!await api.permissions.request({ origins })) { setPhase('denied'); return; }
      await finish();
    } catch (reason) { setError((reason as Error).message || 'Could not request site access.'); setPhase('error'); }
    finally { onBusy(false); }
  }

  if (phase === 'loading') return <p className="prompt-lead" role="status">Checking the request…</p>;
  if (phase === 'error') return (
    <section className="prompt-result" data-state="error" aria-labelledby="prompt-title">
      <span className="prompt-mark" aria-hidden="true">!</span>
      <h1 id="prompt-title">Access was not changed</h1>
      <p role="alert">{error} Close this window and try again from Unqlock.</p>
      <div className="prompt-actions"><button ref={focus} id="prompt-close" type="button" onClick={() => window.close()}>Close</button></div>
    </section>
  );
  if (phase === 'granted') return (
    <section className="prompt-result" data-state="success" aria-labelledby="prompt-title">
      <span className="prompt-mark" aria-hidden="true">✓</span>
      <h1 id="prompt-title">Access allowed</h1>
      <p role="status">{text.done}</p>
      <ClosingIn seconds={5} />
      <div className="prompt-actions"><button ref={focus} id="prompt-close" className="primary" type="button" onClick={() => window.close()}>Done</button></div>
    </section>
  );
  return (
    <section className="prompt-request" aria-labelledby="prompt-title" aria-busy={phase === 'pending'}>
      <h1 id="prompt-title">{text.title(host)}</h1>
      <p className="prompt-lead">{text.lead}</p>
      <div className="prompt-card">
        <h2>{origins.length === 1 ? 'Site' : 'Sites'}</h2>
        <ul className="prompt-sites">{origins.map(origin => <li key={origin} title={origin}>{originLabel(origin)}</li>)}</ul>
        <h2>Unqlock will</h2>
        <ul className="prompt-uses">{text.uses.map(use => <li key={use}>{use}</li>)}</ul>
      </div>
      <p className="prompt-fine">Unqlock never sends page data anywhere. You can remove this access at any time in your browser’s extension settings.</p>
      {phase === 'denied' && <p className="prompt-notice" role="alert">Access was not granted. Nothing changed.</p>}
      <div className="prompt-actions">
        <button id="prompt-cancel" type="button" disabled={phase === 'pending'} onClick={() => window.close()}>Not now</button>
        <button ref={focus} id="prompt-allow" className="primary" type="button" disabled={phase === 'pending'} onClick={allow}>{phase === 'denied' ? 'Try again' : 'Allow access'}</button>
      </div>
    </section>
  );
}
