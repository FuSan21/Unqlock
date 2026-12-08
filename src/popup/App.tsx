import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { api } from '@/lib/api';
import { send } from '@/lib/messages';
import { AccessProvider } from './access';
import { DebugProvider } from './debug';
import { EnvironmentProvider } from './environment';
import { PagesProvider, usePages } from './pages';
import { embedded, params } from './runtime';
import { SettingsProvider } from './settings';
import { BuilderPanels } from './views/BuilderPanels';
import { CanvasLayout } from './views/CanvasLayout';
import { ComponentStyle } from './views/ComponentStyle';
import { DebugTools } from './views/DebugTools';
import { Environments } from './views/Environments';
import { FloatingLauncher } from './views/FloatingLauncher';
import { Home } from './views/Home';
import { SiteAccess } from './views/SiteAccess';
import { ImportExport } from './views/ImportExport';
import { WhatsNew } from './views/WhatsNew';
import { WhatsNewProvider } from './whats-new';

// Opens What's new from beside the version; it stays in the header, so focus returns to it.
function WhatsNewLink() {
  const { open } = usePages();
  return <button id="open-whats-new" className="link-button whats-new-link" type="button" data-page="whats-new-page" aria-controls="whats-new-page" onClick={event => open('whats-new-page', event.currentTarget)}>What's new</button>;
}

// Opens the page a URL asks for and sets the starting focus.
function Startup({ main }: { main: RefObject<HTMLElement | null> }) {
  const { open } = usePages();
  useEffect(() => {
    if (embedded()) {
      if (params().get('input') === 'keyboard') document.getElementById('environment-manage')?.focus();
      // Keep keyboard input inside the popup without selecting a menu item.
      else main.current?.focus();
    }
    document.body.classList.add('ready');
  }, [open, main]);
  return null;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; closeOrigin: string | null };

export function App() {
  const [state, setState] = useState<State>({ status:'loading' });
  const main = useRef<HTMLElement>(null);
  const version = api.runtime?.getManifest?.().version;

  useEffect(() => {
    if (!embedded()) { setState({ status:'ready', closeOrigin:null }); return; }
    // Resolve the containing tab through the browser, never a page-supplied ID.
    send({ type:'floating.target' }, 'This page is not configured for Unqlock.').then(result => {
      document.body.classList.add('embedded');
      setState({ status:'ready', closeOrigin:new URL(result.tab.url).origin });
    }).catch(() => setState({ status:'error' }));
  }, []);

  const closeOrigin = state.status === 'ready' ? state.closeOrigin : null;
  // Stable, since the pages' Escape listener resubscribes whenever it changes.
  const close = useMemo(() => closeOrigin ? () => parent.postMessage({ type:'unqlock.close' }, closeOrigin) : undefined, [closeOrigin]);
  return (
    <>
      <button id="floating-close" type="button" aria-label="Close Unqlock menu" hidden={!close} onClick={close}>×</button>
      <PagesProvider onEscapeHome={close}>
        <header>
          <img src="/icons/icon-48.png" width="40" height="40" alt="" />
          <div>
            <div className="title-row"><h1>Unqlock <span id="version" className="version">{version ? 'v' + version : ''}</span></h1>{state.status === 'ready' && <WhatsNewLink />}</div>
            <p>Your Unqork toolkit.</p>
          </div>
        </header>
        <main ref={main} tabIndex={embedded() && params().get('input') !== 'keyboard' ? -1 : undefined} className={embedded() && params().get('input') !== 'keyboard' ? 'initial-focus' : undefined}>
          {state.status === 'error' && 'Could not open Unqlock on this page. Reload the page and try again.'}
          {state.status === 'ready' && (
            <SettingsProvider>
              <EnvironmentProvider>
                <AccessProvider>
                <DebugProvider>
                  <WhatsNewProvider>
                    <Home />
                    <ComponentStyle />
                    <CanvasLayout />
                    <BuilderPanels />
                    <DebugTools />
                    <Environments />
                    <FloatingLauncher />
                    <ImportExport />
                    <SiteAccess />
                    <WhatsNew />
                    <Startup main={main} />
                  </WhatsNewProvider>
                </DebugProvider>
                </AccessProvider>
              </EnvironmentProvider>
            </SettingsProvider>
          )}
        </main>
      </PagesProvider>
    </>
  );
}
