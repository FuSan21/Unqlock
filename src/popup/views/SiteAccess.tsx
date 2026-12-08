import { useState } from 'react';
import { originLabel, unqork } from '@/lib/access';
import { send } from '@/lib/messages';
import { useAccess } from '../access';
import { Button, Note, Page, Status } from '../components/layout';
import { usePages } from '../pages';

// Everything Unqlock can work on, in one list: Unqork's own sites, which it asks for when installed, and each
// custom domain saved in Environments, each asked for on its own. The browser can withhold any of them, so each
// row says what the browser allows now and offers to ask, or, for a custom domain, to give it back.
export function SiteAccess() {
  const access = useAccess();
  const { open } = usePages();
  const [status, setStatus] = useState('');
  const [removing, setRemoving] = useState('');
  const { state } = access;

  async function remove(origin: string) {
    setRemoving(origin);
    try {
      await send({ type:'access.remove', origin }, 'Could not remove access.');
      setStatus('Removed access to ' + originLabel(origin) + '. Its badge stops on the next page load.');
      await access.refresh();
    } catch (error) { setStatus((error as Error).message); }
    finally { setRemoving(''); }
  }

  return (
    <Page id="access-page">
      <p className="access-note">Unqlock works only where your browser allows it. Nothing here reaches beyond Unqork’s sites and the custom domains you save.</p>
      <ul className="access-list" aria-label="Sites">
        <li className="access-row" data-origin={unqork}>
          <strong>Unqork sites</strong>
          <p><span className="access-state" data-granted={String(state.unqork)}>{state.unqork ? 'Allowed' : 'Not allowed'}</span> · Everything Unqlock does in the builder and your applications on *.unqork.io.</p>
          <span className="access-actions">
            {!state.unqork && <Button id="access-unqork" variant="primary" disabled={access.pending} onClick={() => { access.request('unqork'); }}>Allow</Button>}
          </span>
        </li>
        {state.domains.map(({ origin, granted }) => (
          <li key={origin} className="access-row" data-origin={origin}>
            <strong>{originLabel(origin)}</strong>
            <p><span className="access-state" data-granted={String(granted)}>{granted ? 'Allowed' : 'Not allowed'}</span> · The environment badge and floating launcher on this custom domain.</p>
            <span className="access-actions">
              {granted
                ? <Button aria-label={'Remove access to ' + originLabel(origin)} disabled={removing === origin} onClick={() => remove(origin)}>Remove</Button>
                : <Button aria-label={'Allow access to ' + originLabel(origin)} variant="primary" disabled={access.pending} onClick={() => { access.request('domains', undefined, [origin]); }}>Allow</Button>}
            </span>
          </li>
        ))}
      </ul>
      {!state.domains.length && <Note>No custom domains saved. Add them in <button type="button" className="link-button" onClick={event => open('environment-page', event.currentTarget)}>Environments</button>.</Note>}
      <Status id="access-status">{access.message || status}</Status>
      <Note>Your browser’s extension settings show the same access and can change it. Unqlock follows any change at once.</Note>
    </Page>
  );
}
