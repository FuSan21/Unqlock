const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { builtScript, close, extensionId: readExtensionId, frames: nextFrames, launchChrome, launchFirefox } = require('./browser.cjs');
// The Firefox branch injects the built content scripts into every fixture page, the popup included.
const source = name => builtScript('firefox', name);
const html = fs.readFileSync(path.join(__dirname, 'fixtures/dev-overlay.html'), 'utf8');
const origin = 'https://overlay-fixture.unqork.io';
const route = '/ide/builder/workspaces/test/modules/first';
async function run(firefoxMode) {
  let context;
  if (firefoxMode) {
    context = await launchFirefox();
    // The background registers both scripts while the option is on; here the MAIN-world guard runs
    // before the page's scripts, and the isolated script, with a storage double, once it is parsed.
    await context.addInitScript({ content:source('dev-overlay-guard.js') });
    await context.addInitScript(() => {
      const listeners = [];
      // Both options are on here: Detach, and the Unqlock SSE debugger, whose button sends sse.open.
      window.sent = [];
      window.browser = {
        runtime:{ id:'fixture', onMessage:{ addListener() {} }, sendMessage:async message => { window.sent.push(message); return window.nextReply || { ok:true }; } },
        storage:{ local:{ get:async () => ({ devOverlayDetach:true, sseDebugger:true }) }, onChanged:{ addListener:fn => listeners.push(fn), removeListener:fn => listeners.splice(listeners.indexOf(fn), 1) } }
      };
      window.setOption = (key, value) => listeners.forEach(fn => fn({ [key]:{ newValue:value } }, 'local'));
      window.turnOff = () => listeners.forEach(fn => fn({ devOverlayDetach:{ oldValue:true, newValue:false } }, 'local'));
    });
    await context.addInitScript({ content:`document.addEventListener('DOMContentLoaded', () => window.injectOverlay())` });
    await context.addInitScript({ content:`window.injectOverlay = () => {
      if (document.querySelector('script[data-overlay-test]')) return;
      const style = document.createElement('style'); style.textContent = ${JSON.stringify(source('dev-overlay.css'))}; document.head.append(style);
      const script = document.createElement('script'); script.setAttribute('data-overlay-test', ''); script.textContent = ${JSON.stringify(source('dev-overlay.js'))}; document.head.append(script);
    };` });
  } else {
    // The shipped manifest holds Unqork sites, so the option turns on without a prompt.
    context = await launchChrome('overlay');
  }
  try {
    const errors = [];
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    await context.route(origin + '/**', request => request.fulfill({ contentType:'text/html', body:html }));
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const frames = () => nextFrames(page);
    let extension;
    if (!firefoxMode) {
      extension = await context.newPage();
      const extensionId = await readExtensionId(extension);
      await extension.goto(`chrome-extension://${extensionId}/popup.html`);
      await extension.locator('[aria-controls="quick-page"]').click();
    }
    // The Debug tools switch, which saves only once site access is granted.
    const option = () => extension.getByLabel('Detach dev overlay', { exact:true });
    async function setOption(value) {
      // The switch changes once access is granted and the choice saved, not on the click itself.
      if (await option().isChecked() !== value) await option().click();
      await extension.waitForFunction(value => chrome.storage.local.get('devOverlayDetach').then(result => result.devOverlayDetach === value), value, { timeout:5000 });
      await extension.waitForFunction(value => document.querySelector('input[name="dev-overlay-detach"]').checked === value, value, { timeout:5000 });
    }
    await page.goto(origin + route);
    if (!firefoxMode) {
      // Off by default: nothing is injected into Unqork pages.
      await frames(); await frames();
      assert.equal(await option().isChecked(), false);
      assert.equal(await page.locator('[data-unqlock-detach]').count(), 0);
      assert(!await page.evaluate(() => document.documentElement.hasAttribute('data-unqlock-dev-overlay')));
      // Turning it on adds the button to the open tab, and registers the scripts for the next load.
      await setOption(true);
      await page.locator('[data-unqlock-detach]').waitFor({ timeout:5000 });
      await page.reload();
    }
    const stored = (target, key) => target.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), key);
    // Playwright runs a Firefox popup's init scripts in its first about:blank document, whose window the
    // page then takes over: the guard's patch carries over, but the isolated script is injected here.
    const opened = popup => firefoxMode && popup.evaluate(() => window.injectOverlay());
    const hidden = (target, value) => target.waitForFunction(value => document.querySelector('[data-testid="dev-overlay"]').getAttribute('aria-hidden') === value, value, { timeout:5000 });

    // Detach sits beside Minimize on the right of the header row, and returns after a re-render.
    const detach = page.locator('[data-unqlock-detach]');
    await detach.waitFor();
    assert.equal(await detach.evaluate(button => button.nextElementSibling?.getAttribute('aria-label')), 'Minimize dev overlay');
    assert(await detach.evaluate(button => button.getBoundingClientRect().left > innerWidth / 2), 'Detach is on the right');
    assert.equal(await detach.getAttribute('class'), 'minimize', 'Detach takes the classes of Minimize');
    await page.evaluate(() => window.rerenderHeader());
    await detach.waitFor();
    if (firefoxMode) {
      // With the SSE debugger on too, its button comes first, right beside Detach, and asks the background
      // to open its window sized to the screen.
      const openDebugger = page.locator('[data-unqlock-debugger]');
      await openDebugger.waitFor({ timeout:5000 });
      assert.equal(await openDebugger.evaluate(button => button.nextElementSibling?.hasAttribute('data-unqlock-detach')), true);
      assert.equal(await openDebugger.getAttribute('aria-label'), 'Open in Unqlock debugger');
      assert.equal(await openDebugger.getAttribute('class'), 'minimize');
      const gap = await openDebugger.evaluate(button => button.nextElementSibling.getBoundingClientRect().left - button.getBoundingClientRect().right);
      assert(gap < 8, 'The two buttons sit together, not spread apart: ' + gap);
      await openDebugger.click();
      const sent = await page.evaluate(() => window.sent);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].type, 'sse.open');
      assert(sent[0].width > 0 && sent[0].height > 0);
      assert.equal(await page.locator('[data-unqlock-notice]').count(), 0, 'An opened window needs no notice');
      // A window the browser would not open says why on the page, rather than leaving a click that did nothing.
      await page.evaluate(() => { window.nextReply = { ok:false, error:'The browser would not open the Unqlock SSE debugger window: Window creation failed.' }; });
      await openDebugger.click();
      const shown = page.locator('[data-unqlock-notice][role="alert"]');
      await shown.waitFor({ timeout:5000 });
      assert.match(await shown.textContent(), /would not open the Unqlock SSE debugger window/);
      await shown.click();
      await shown.waitFor({ state:'detached', timeout:5000 });
      await page.evaluate(() => { window.nextReply = undefined; window.sent.length = 1; });
      // Use instead of Unqork's debugger hides the overlay, and Server-Side Execute asks for Unqlock's window
      // without reaching Unqork's own handler; turning it off hands the button back.
      await page.evaluate(() => window.setOption('sseDebuggerReplace', true));
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-unqlock-sse-replace'), null, { timeout:5000 });
      assert(await page.locator('[data-testid="dev-overlay"]').isHidden());
      assert(await page.locator('[data-testid="dev-overlay-toolbar"]').isHidden());
      await page.locator('#server-side-execute').click();
      assert.deepEqual(await page.evaluate(() => [window.sent.length, window.sent[1].type, window.nativeExecutes]), [2, 'sse.open', 0]);
      await page.evaluate(() => window.setOption('sseDebuggerReplace', false));
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-unqlock-sse-replace'), null, { timeout:5000 });
      assert(await page.locator('[data-testid="dev-overlay"]').isVisible());
      await page.locator('#server-side-execute').click();
      assert.deepEqual(await page.evaluate(() => [window.sent.length, window.nativeExecutes]), [2, 1]);
    }

    if (firefoxMode) {
      // A popup the browser blocks says so on the page rather than leaving a click that did nothing.
      await page.evaluate(() => { window.realOpen = window.open; window.open = () => null; });
      await detach.click();
      const blocked = page.locator('[data-unqlock-notice][role="alert"]');
      await blocked.waitFor({ timeout:5000 });
      assert.match(await blocked.textContent(), /blocked the detached dev overlay window/);
      await blocked.click();
      await page.evaluate(() => { window.open = window.realOpen; });
      await hidden(page, 'false');
    }

    // Detaching opens the same module in a named popup and minimizes the drawer here.
    let [popup] = await Promise.all([context.waitForEvent('page'), detach.click()]);
    await popup.waitForLoadState('domcontentloaded');
    await opened(popup);
    assert.equal(new URL(popup.url()).pathname, route);
    assert.equal(await popup.evaluate(() => window.name), 'unqlock-dev-overlay');
    // It covers the screen's work area rather than taking the drawer's size; a window that runs past it, as
    // Firefox's does, fits itself once loaded.
    const covers = () => Math.abs(outerWidth - screen.availWidth) <= 16 && Math.abs(outerHeight - screen.availHeight) <= 16;
    await popup.waitForFunction(covers, null, { timeout:5000 }).catch(() => {});
    const size = await popup.evaluate(() => [outerWidth, outerHeight, screen.availWidth, screen.availHeight]);
    assert(await popup.evaluate(covers), 'The detached window covers the screen: ' + size);
    // Once loaded, it asks the background to place its window as the debugger's is; the stand-in places
    // nothing, so the window fitted itself above.
    if (firefoxMode) await popup.waitForFunction(() => window.sent.some(message => message.type === 'devOverlay.detached' && message.width > 0), null, { timeout:5000 });
    await hidden(page, 'true');
    assert.equal((await stored(page, 'ide-dev-overlay')).open, false);

    // The popup opens its minimized drawer and fills the window with it, with Reattach in place of
    // Minimize and none of the drawer's own controls.
    await popup.waitForFunction(() => document.documentElement.getAttribute('data-unqlock-dev-overlay') === 'detached', null, { timeout:5000 });
    await hidden(popup, 'false');
    const box = await popup.evaluate(() => {
      const rect = document.querySelector('[data-testid="dev-overlay"]').getBoundingClientRect();
      return [rect.top, Math.round(rect.bottom) === innerHeight];
    });
    assert.deepEqual(box, [0, true], 'The drawer fills the popup');
    for (const selector of ['[data-testid="dev-overlay-toolbar"]', '[data-testid="dev-overlay-drag-handle"]', 'button[aria-label="Minimize dev overlay"]']) {
      assert(await popup.locator(selector).isHidden(), selector + ' is hidden in the popup');
    }
    assert(await popup.locator('[data-unqlock-reattach]').isVisible());
    assert.equal(await popup.locator('[data-unqlock-detach]').count(), 0);
    await popup.waitForFunction(() => document.title.startsWith('Dev overlay · '), null, { timeout:5000 });
    if (!firefoxMode) {
      // The builder scripts stand down in the popup.
      assert(await page.evaluate(() => document.documentElement.hasAttribute('data-unqlock-navigation-tabs')));
      assert(!await popup.evaluate(() => document.documentElement.hasAttribute('data-unqlock-navigation-tabs')));
    }

    // The popup saves neither the drawer nor the workspace tabs, but other keys as usual, and a menu
    // portaled to <body> still opens and takes clicks above the drawer.
    assert.equal((await stored(popup, 'ide-dev-overlay')).open, false, 'The popup does not save its open drawer');
    await page.evaluate(() => window.saveTabs(['main']));
    await popup.evaluate(() => window.saveTabs(['stale']));
    assert.deepEqual((await stored(page, 'ide-workspace-store')).tabs, ['main']);
    await popup.locator('#run-as').click();
    await popup.getByRole('option', { name:'Viewer' }).click();
    assert.equal(await popup.locator('#run-as').textContent(), 'Viewer');
    assert.equal((await stored(page, 'ide-sse-debugger-identity')).state.designerAssumeRole, 'Viewer');

    // Reattach closes the popup, without saving its stale tabs, and the drawer returns here.
    await Promise.all([popup.waitForEvent('close'), popup.locator('[data-unqlock-reattach]').click()]);
    await hidden(page, 'false');
    assert.deepEqual((await stored(page, 'ide-workspace-store')).tabs, ['main']);

    // Closing the popup any other way reattaches too.
    [popup] = await Promise.all([context.waitForEvent('page'), detach.click()]);
    await popup.waitForLoadState('domcontentloaded');
    await opened(popup);
    await hidden(page, 'true');
    await popup.close();
    await hidden(page, 'false');

    // Turning the option off removes the button from open tabs, and reloaded pages no longer get it.
    if (firefoxMode) await page.evaluate(() => window.turnOff());
    else await setOption(false);
    await page.locator('[data-unqlock-detach]').waitFor({ state:'detached', timeout:5000 });
    if (!firefoxMode) {
      await page.reload();
      await frames(); await frames();
      assert.equal(await page.locator('[data-unqlock-detach]').count(), 0);
      await setOption(true);
      // The switch shows the saved state when Debug tools opens again.
      await extension.reload();
      await extension.locator('[aria-controls="quick-page"]').click();
      await extension.waitForFunction(() => document.querySelector('input[name="dev-overlay-detach"]')?.checked, null, { timeout:5000 });
    } else await page.reload();

    // Outside /ide/ nothing is added.
    await page.goto(origin + '/login');
    await frames();
    assert.equal(await page.locator('[data-unqlock-detach]').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: dev overlay option off by default, injection when turned on, removal when off, Detach and Reattach, the full-window popup, its storage guard, portaled menus and scope (' + (firefoxMode ? 'Firefox' : 'Chrome extension') + ').');
  } finally { await close(context); }
}
run(process.argv.includes('--firefox')).catch(error => { console.error(error); process.exitCode = 1; });
