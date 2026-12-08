import { expect, test } from 'vitest';
import { apiNames, byId, click, query, renderPopup, settle } from './harness';

type Listener = () => void;

// A browser holding some of Unqlock's access, with permissions events, and a background that answers
// access.state from it the way the real one does.
function accessDouble({ url = 'https://org.unqork.io/app', unqork = true, domains = {} as Record<string, boolean>, firefox = false } = {}) {
  const held = { unqork, domains:{ ...domains } };
  const added: Listener[] = [];
  const removedListeners: Listener[] = [];
  const requests: string[][] = [];
  const messages: { type: string; [key: string]: unknown }[] = [];
  let answer = true;
  const pageOrigin = () => {
    const host = new URL(url).hostname;
    if (/\.unqork\.io$/.test(host)) return { origin:'https://*.unqork.io/*', host, granted:held.unqork };
    const origin = '*://' + host + '/*';
    return origin in held.domains ? { origin, host, granted:held.domains[origin] } : null;
  };
  const api = {
    storage:{ local:{ get:async () => ({}), set:async () => {} } },
    tabs:{ query:async () => [{ id:7, url }] },
    permissions:{
      request:async ({ origins }: { origins: string[] }) => {
        requests.push(origins);
        if (answer) for (const origin of origins) {
          if (origin === 'https://*.unqork.io/*') held.unqork = true; else held.domains[origin] = true;
        }
        if (answer) for (const listener of added) listener();
        return answer;
      },
      onAdded:{ addListener:(fn: Listener) => { added.push(fn); }, removeListener:() => {} },
      onRemoved:{ addListener:(fn: Listener) => { removedListeners.push(fn); }, removeListener:() => {} }
    },
    runtime:{
      getManifest:() => ({ version:'1.0.0' }),
      ...(firefox ? { getBrowserInfo:async () => ({ name:'Firefox' }) } : {}),
      sendMessage:async (message: { type: string; origin?: string }) => {
        messages.push(message);
        if (message.type === 'access.state') {
          return { ok:true, unqork:held.unqork, domains:Object.entries(held.domains).map(([origin, granted]) => ({ origin, granted })), page:pageOrigin() };
        }
        if (message.type === 'access.remove') { held.domains[message.origin!] = false; return { ok:true }; }
        return { ok:true, config:{}, missingOrigins:[] };
      }
    },
    scripting:{ executeScript:async () => [{ result:true }] }
  };
  return {
    api, held, requests, messages,
    decline:() => { answer = false; },
    // The browser's own settings take access away.
    revoke:async (origin: string) => {
      if (origin === 'https://*.unqork.io/*') held.unqork = false; else held.domains[origin] = false;
      for (const listener of removedListeners) listener();
      await settle();
    }
  };
}

test.each(apiNames)('the home notice asks for Unqork sites in the browser prompt (%s)', async apiName => {
  const browser = accessDouble({ unqork:false });
  await renderPopup(apiName, browser.api);
  expect(byId('access-summary').textContent).toBe('Unqlock needs access to Unqork sites to work on this page.');

  browser.decline();
  click('access-allow'); await settle();
  expect(browser.requests).toEqual([['https://*.unqork.io/*']]);
  expect(query('#access-notice [role="status"]').textContent).toBe('Access was not allowed, so nothing changed.');
  // The toolbar popup never needs the prompt window for this.
  expect(browser.messages.some(message => message.type === 'prompt.open')).toBe(false);
});

test.each(apiNames)('allowing Unqork sites clears the notice, and taking it away in the browser brings it back (%s)', async apiName => {
  const browser = accessDouble({ unqork:false });
  await renderPopup(apiName, browser.api);
  click('access-allow'); await settle();
  expect(browser.held.unqork).toBe(true);
  expect(document.getElementById('access-notice')).toBeNull();

  // Taking it away in the browser's settings shows at once, without reopening.
  await browser.revoke('https://*.unqork.io/*');
  expect(byId('access-summary').textContent).toMatch(/Unqork sites/);
});

test('Firefox’s toolbar popup asks in the browser prompt too, rather than the prompt window', async () => {
  const browser = accessDouble({ url:'https://apps.example.com/x', domains:{ '*://apps.example.com/*':false }, firefox:true });
  await renderPopup('browser', browser.api);
  expect(byId('access-summary').textContent).toBe('Unqlock needs access to apps.example.com to work on this page.');
  click('access-allow'); await settle();
  expect(browser.requests).toEqual([['*://apps.example.com/*']]);
  expect(browser.messages.some(message => message.type === 'prompt.open')).toBe(false);
  expect(document.getElementById('access-notice')).toBeNull();
});

test('pages that only store preferences stay editable, with a chip and a note while access is missing', async () => {
  const browser = accessDouble({ unqork:false });
  await renderPopup('chrome', browser.api);
  click(query('[aria-controls="layout-page"]')); await settle();
  expect(query('#layout-page .access-chip').textContent).toBe('No access to Unqork sites');
  expect(query('#layout-page .access-chip').title).toBe('Needs access to Unqork sites. Click to allow.');
  expect(query('#layout-page .access-note').textContent).toBe('These settings are saved now and apply once Unqlock has access to Unqork sites.');
  expect(document.querySelector('#layout-page input:disabled')).toBeNull();

  click(query('#layout-page .access-chip')); await settle();
  expect(browser.requests).toEqual([['https://*.unqork.io/*']]);
  expect(document.querySelector('#layout-page .access-chip')).toBeNull();
  expect(document.querySelector('#layout-page .access-note')).toBeNull();
});

test('a page Unqlock does not work on shows no notice', async () => {
  const browser = accessDouble({ url:'https://example.test/' });
  await renderPopup('chrome', browser.api);
  expect(document.getElementById('access-notice')).toBeNull();
});

test.each(apiNames)('Site access lists Unqork sites and each custom domain, and asks for or removes each (%s)', async apiName => {
  const browser = accessDouble({ unqork:false, domains:{ '*://apps.example.com/*':true, '*://forms.example.org/*':false } });
  await renderPopup(apiName, browser.api);
  click(query('[aria-controls="access-page"]')); await settle();
  expect(byId('access-title').textContent).toBe('Site access');
  const rows = [...document.querySelectorAll<HTMLElement>('#access-page .access-row')];
  expect(rows.map(row => [row.dataset.origin, row.querySelector('.access-state')!.textContent])).toEqual([
    ['https://*.unqork.io/*', 'Not allowed'],
    ['*://apps.example.com/*', 'Allowed'],
    ['*://forms.example.org/*', 'Not allowed']
  ]);

  click('access-unqork'); await settle();
  click(query('[aria-label="Allow access to forms.example.org"]')); await settle();
  expect(browser.requests).toEqual([['https://*.unqork.io/*'], ['*://forms.example.org/*']]);
  click(query('[aria-label="Remove access to apps.example.com"]')); await settle();
  expect(browser.messages.filter(message => message.type === 'access.remove')).toEqual([{ type:'access.remove', origin:'*://apps.example.com/*' }]);
  expect(byId('access-status').textContent).toBe('Removed access to apps.example.com. Its badge stops on the next page load.');
  expect([...document.querySelectorAll('#access-page .access-state')].map(state => state.textContent)).toEqual(['Allowed', 'Not allowed', 'Allowed']);
  // Unqork sites, which the manifest holds, has nothing to remove.
  expect(query('#access-page [data-origin="https://*.unqork.io/*"] .access-actions').textContent).toBe('');
});

test('Site access points to Environments when no custom domain is saved', async () => {
  const browser = accessDouble();
  await renderPopup('chrome', browser.api);
  click(query('[aria-controls="access-page"]')); await settle();
  expect(query('#access-page .access-row .access-state').textContent).toBe('Allowed');
  click(query('#access-page .note button')); await settle();
  expect(byId('environment-page').hidden).toBe(false);
});
