const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const { tempDir } = require('./browser.cjs');
const assert = require('node:assert/strict');
// A stalled step reports where it stopped instead of running into the runner's timeout silently.
let step = 'start';
// Each step is printed as it starts, so CI logs show progress while the test runs.
const mark = name => { step = name; console.log('  · ' + name); };
const watchdog = setTimeout(() => { console.error('Stalled at step: ' + step); process.exit(1); }, 4 * 60 * 1000);
watchdog.unref();
(async () => {
  // Removed when the run ends; the profile inside it lasts across the restart below.
  const fixture = tempDir('environment');
  const extension = path.join(fixture, 'extension');
  fs.cpSync(path.resolve(__dirname, '../dist/chrome'), extension, { recursive:true });
  const manifestPath = path.join(extension, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  // Fixture supplies the grant; the real browser permission prompt is user-controlled.
  manifest.host_permissions = [...manifest.host_permissions, '*://badge-fixture.test/*'];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const options = {
    ...(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : { channel:'chromium' }),
    headless:true, args:[`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  };
  let context;
  let extensionId;
  async function launch() {
    context = await chromium.launchPersistentContext(path.join(fixture, 'profile'), options);
    await context.route('https://badge-fixture.test/**', route => route.fulfill({ contentType:'text/html', body:'<h1>Custom domain fixture</h1>' }));
    await context.route('https://observed-*.unqork.io/**', route => route.fulfill({ contentType:'text/html', body:'<h1>Observed domain fixture</h1>' }));
    const management = await context.newPage();
    await management.goto('chrome://extensions');
    const extensions = await management.evaluate(() => new Promise(resolve => chrome.developerPrivate.getExtensionsInfo({}, resolve)));
    extensionId = extensions.find(item => item.name === 'Unqlock').id;
    await management.close();
  }
  try {
    mark('launch');
    await launch();
    mark('save custom group');
    let popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const response = await popup.evaluate(() => chrome.runtime.sendMessage({ type:'environment.save', preferences:{badge:true}, group:{ id:'custom', name:'Custom fixture', domains:[{ hostname:'badge-fixture.test', environment:'production' }, { hostname:'fixture-qa.unqork.io', environment:'qa' }] } }));
    assert.equal(response.ok, true);
    assert.equal(response.missingOrigins.length, 0);
    mark('custom-domain badge');
    let custom = await context.newPage();
    await custom.goto('https://badge-fixture.test/app?x=1#/dashboard');
    await custom.waitForSelector('#unqlock-environment');
    assert.equal(await custom.locator('#unqlock-environment span').innerText(), '● PRODUCTION');
    await custom.reload();
    await custom.waitForSelector('#unqlock-environment');
    mark('launcher corners');
    await popup.locator('#open-launcher').click();
    for (const position of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
      await popup.getByLabel('Corner', {exact:true}).selectOption(position);
      await custom.waitForFunction(position => document.querySelector('#unqlock-environment').dataset.corner === position, position);
      const box = await custom.locator('#unqlock-environment').boundingBox();
      const viewport = custom.viewportSize();
      assert.equal(Math.round(position.endsWith('left') ? box.x : viewport.width - box.x - box.width), 16);
      assert.equal(Math.round(position.startsWith('top') ? box.y : viewport.height - box.y - box.height), 16);
    }
    await popup.getByLabel('Show floating launcher', {exact:true}).uncheck();
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment'));
    await popup.getByLabel('Show floating launcher', {exact:true}).check();
    await custom.waitForSelector('#unqlock-environment');
    mark('open menu by mouse');
    // The menu stays in the original page, including after SPA navigation.
    await custom.evaluate(() => history.pushState({}, '', '/app?changed=1#/another'));
    await custom.bringToFront();
    const pageCount = context.pages().length;
    await custom.getByRole('button', {name:'Open Unqlock menu'}).click();
    const frameElement = await custom.locator('#unqlock-environment iframe').elementHandle();
    let menu = await frameElement.contentFrame();
    await menu.waitForSelector('body.ready');
    assert.equal(await menu.evaluate(() => document.activeElement.tagName), 'MAIN', 'Mouse opening focuses the container');
    assert.equal(await menu.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
    await custom.keyboard.press('Tab');
    assert.equal(await menu.evaluate(() => document.activeElement.id), 'environment-manage');
    assert.equal(await menu.locator('#environment-manage').evaluate(element => element.matches(':focus-visible')), true);
    // Escape removes the menu frame mid-keypress; a real keypress into a detaching frame can hang,
    // so dispatch it from the frame after evaluate returns.
    mark('close menu with Escape');
    await menu.evaluate(() => setTimeout(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }))));
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe'));
    mark('open menu by keyboard');
    assert.equal(await custom.locator('#unqlock-environment').evaluate(host => host.shadowRoot.activeElement === host.shadowRoot.querySelector('button')), true, 'Escape returns focus to the launcher');
    await custom.keyboard.press('Enter');
    const keyboardFrame = await custom.locator('#unqlock-environment iframe').elementHandle();
    menu = await keyboardFrame.contentFrame();
    await menu.waitForSelector('body.ready');
    assert.equal(await menu.evaluate(() => document.activeElement.id), 'environment-manage', 'Keyboard opening focuses the first home control');
    assert.equal(await menu.locator('#environment-manage').evaluate(element => element.matches(':focus-visible')), true);
    assert.equal(context.pages().length, pageCount, 'No new tab or window');
    const badgeBox = await custom.locator('#unqlock-environment').boundingBox();
    const menuBox = await custom.locator('#unqlock-environment iframe').boundingBox();
    assert(menuBox.y + menuBox.height <= badgeBox.y, 'Bottom badge opens above');
    mark('home strip and screenshots');
    // Home shows the current environment and switch links for the rest of its group.
    await menu.waitForFunction(() => document.getElementById('environment-summary').textContent === 'PRODUCTION · badge-fixture.test');
    const switchLink = menu.getByRole('link', {name:'Open in QA ↗', exact:true});
    assert.equal(await switchLink.getAttribute('href'), 'https://fixture-qa.unqork.io/app?changed=1#/another');
    await custom.screenshot({ path:path.resolve(__dirname, '../artifacts/floating-menu.png') });
    for (const scheme of ['light', 'dark']) {
      await custom.emulateMedia({colorScheme:scheme});
      await (await menu.frameElement()).screenshot({ path:path.resolve(__dirname, `../artifacts/floating-home-${scheme}.png`) });
      for (const id of ['style', 'layout', 'panels', 'quick', 'environment', 'launcher']) {
        await menu.locator('#open-' + id).click();
        await (await menu.frameElement()).screenshot({ path:path.resolve(__dirname, `../artifacts/floating-${id}-${scheme}.png`) });
        await menu.locator('#' + id + '-page .page-back').click();
        assert.equal(await menu.evaluate(id => document.activeElement.id, id), 'open-' + id);
      }
    }
    await custom.emulateMedia({colorScheme:'light'});
    await menu.getByRole('button', {name:'Manage', exact:true}).click();
    await menu.waitForFunction(() => document.getElementById('environment-current').textContent.includes('badge-fixture.test'));
    await custom.screenshot({ path:path.resolve(__dirname, '../artifacts/floating-launcher.png') });
    mark('debug data from the menu');
    await custom.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<div class="unqorkio-form"></div>');
      window.fixtureSubmission = { data:{} };
      window.angular = { element:() => ({ scope:() => ({ submission:window.fixtureSubmission }) }) };
    });
    await menu.locator('#environment-page .page-back').click();
    assert.equal(await menu.evaluate(() => document.activeElement.id), 'environment-manage');
    await menu.locator('#open-quick').click();
    await menu.waitForFunction(() => !document.getElementById('quick-controls').disabled);
    assert.equal(await menu.locator('#quick-access').isHidden(), true, 'Granted site needs no request');
    await menu.getByRole('tab', {name:'Data',exact:true}).click();
    await menu.getByLabel('Property name (exact key)').fill('fixture');
    await menu.getByLabel('Value', {exact:true}).fill('original page');
    await menu.getByRole('button', {name:'Update property',exact:true}).click();
    await menu.getByRole('button', {name:'Change anyway',exact:true}).click();
    await custom.waitForFunction(() => window.fixtureSubmission.data.fixture === 'original page');
    await menu.getByRole('button', {name:'Close Unqlock menu'}).click();
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe'));
    mark('top corner menu');
    await popup.getByLabel('Corner', {exact:true}).selectOption('top-right');
    await custom.waitForFunction(() => document.querySelector('#unqlock-environment').dataset.corner === 'top-right');
    await custom.getByRole('button', {name:'Open Unqlock menu'}).click();
    const topBadge = await custom.locator('#unqlock-environment').boundingBox();
    const topMenu = await custom.locator('#unqlock-environment iframe').boundingBox();
    assert(topMenu.y >= topBadge.y + topBadge.height, 'Top badge opens below');
    await custom.locator('h1').click();
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe'));
    await custom.getByRole('button', {name:'Open Unqlock menu'}).click();
    const reopened = await (await custom.locator('#unqlock-environment iframe').elementHandle()).contentFrame();
    await reopened.waitForSelector('body.ready');
    // Escape detaches the frame, and a real keypress into a detaching frame can hang, so dispatch it after evaluate returns.
    await reopened.locator('#open-style').focus();
    await reopened.evaluate(() => setTimeout(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }))));
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe'));
    mark('drag the launcher');
    // While Fixed, a drag is an ordinary press and the launcher stays in its corner.
    const launcher = () => custom.locator('#unqlock-environment').boundingBox();
    const viewport = custom.viewportSize();
    async function dragTo(x, y) {
      const box = await launcher();
      await custom.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await custom.mouse.down();
      await custom.mouse.move(x, y, { steps:8 });
      await custom.mouse.up();
    }
    const menuOpen = () => custom.evaluate(() => Boolean(document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe')));
    const closeMenu = async () => { await custom.locator('h1').click(); await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').shadowRoot.querySelector('iframe')); };
    // The menu opens toward the side with more room and stays inside the window.
    async function menuInWindow() {
      await custom.getByRole('button', {name:'Open Unqlock menu'}).click();
      const badge = await launcher();
      const frame = await custom.locator('#unqlock-environment iframe').boundingBox();
      const { width, height } = custom.viewportSize();
      assert(frame.x >= 16 && frame.x + frame.width <= width - 16, 'Menu fits across: ' + JSON.stringify(frame));
      assert(frame.y >= 16 && frame.y + frame.height <= height - 16, 'Menu fits down: ' + JSON.stringify(frame));
      return { badge, frame };
    }
    await dragTo(300, 400);
    let box = await launcher();
    assert.equal(Math.round(viewport.width - box.x - box.width), 16);
    assert.equal(Math.round(box.y), 16);
    await closeMenu();
    await popup.getByLabel('Position: Draggable', {exact:true}).check();
    await custom.waitForFunction(() => document.querySelector('#unqlock-environment').hasAttribute('data-draggable'));
    // Dropped in the lower-left quarter, it anchors there and the drop does not open the menu.
    await dragTo(300, viewport.height - 150);
    box = await launcher();
    assert.equal(Math.round(box.x + box.width / 2), 300);
    assert.equal(Math.round(box.y + box.height / 2), viewport.height - 150);
    assert.equal(await menuOpen(), false, 'Dropping does not open the menu');
    assert.deepEqual(await custom.evaluate(() => { const { corner, x, y } = JSON.parse(sessionStorage.getItem('unqlock.launcherSpot')); return { corner, x, y }; }), { corner:'top-right', x:'left', y:'bottom' });
    let placed = await menuInWindow();
    assert(placed.frame.y + placed.frame.height <= placed.badge.y, 'Opens above a launcher low on the screen');
    await closeMenu();
    // A reload in the same tab keeps the spot.
    await custom.reload();
    await custom.waitForSelector('#unqlock-environment');
    await custom.waitForFunction(() => document.querySelector('#unqlock-environment').style.left !== '');
    assert.deepEqual(await launcher(), box);
    // High on the right, the menu opens below, lined up with the launcher's right edge.
    await dragTo(viewport.width - 120, 140);
    placed = await menuInWindow();
    assert(placed.frame.y >= placed.badge.y + placed.badge.height, 'Opens below a launcher high on the screen');
    assert.equal(Math.round(placed.frame.x + placed.frame.width), Math.round(placed.badge.x + placed.badge.width), 'Lined up with the right edge');
    await closeMenu();
    // A smaller window keeps the launcher on screen, and the menu shrinks to fit beside it.
    await custom.setViewportSize({ width:600, height:400 });
    box = await launcher();
    assert(box.x + box.width <= 600 - 8 && box.y + box.height <= 400 - 8, 'Launcher stays on screen: ' + JSON.stringify(box));
    await menuInWindow();
    await closeMenu();
    await custom.setViewportSize(viewport);
    // Only Fixed places the launcher by its corner; going back to it drops the dragged spot.
    assert(await popup.getByLabel('Corner', {exact:true}).isDisabled(), 'Corner is unavailable while Draggable');
    await popup.getByLabel('Position: Fixed', {exact:true}).check();
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment').hasAttribute('data-draggable') && !sessionStorage.getItem('unqlock.launcherSpot'));
    box = await launcher();
    assert.equal(Math.round(viewport.width - box.x - box.width), 16, 'Fixed returns to the corner');
    assert.equal(Math.round(box.y), 16);
    // The form is disabled while it saves, then Corner is available again.
    await popup.waitForFunction(() => !document.getElementById('floating-corner').matches(':disabled'));
    await popup.getByLabel('Corner', {exact:true}).selectOption('bottom-right');

    mark('observed unqork.io host');
    const observed = await context.newPage();
    await observed.goto('https://observed-stagingx.unqork.io/app');
    await observed.waitForSelector('#unqlock-environment');
    await observed.goto('https://observed-uatx.unqork.io/app');
    await observed.waitForSelector('#unqlock-environment');
    await popup.waitForFunction(async () => {
      const { environment } = await chrome.storage.local.get('environment');
      return environment.groups.some(group => group.autoKey === 'observed:express' && group.domains.length === 2);
    });
    // The floating menu learns its page from the badge, not the tab's URL.
    await observed.bringToFront();
    await observed.getByRole('button', {name:'Open Unqlock menu'}).click();
    const observedMenu = await (await observed.locator('#unqlock-environment iframe').elementHandle()).contentFrame();
    await observedMenu.waitForSelector('body.ready');
    await observedMenu.waitForFunction(() => document.getElementById('environment-summary').textContent === 'UAT · observed-uatx.unqork.io');
    await observedMenu.locator('#open-environment').click();
    await observedMenu.waitForFunction(() => document.getElementById('environment-current').textContent.includes('observed-uatx.unqork.io'));
    await observedMenu.locator('#environment-page .page-back').click();
    // Unqork sites are held from install, so the menu logs from home at once.
    assert.equal(await observedMenu.locator('#access-notice').count(), 0);
    await observedMenu.getByRole('button', {name:'Log page data', exact:true}).click();
    await observedMenu.waitForFunction(() => document.getElementById('home-log-status').textContent !== '' && document.getElementById('home-log-status').textContent !== 'Checking active tab…');
    assert.equal(await observedMenu.evaluate(() => document.getElementById('quick-page').hidden), true);
    // Withheld in Chrome's settings, the open menu says so at once and Log page data asks instead; allowed again,
    // both recover without reopening.
    mark('site access withheld');
    const settings = await context.newPage();
    await settings.goto('chrome://extensions');
    const hostAccess = value => settings.evaluate(([id, hostAccess]) => new Promise(resolve => chrome.developerPrivate.updateExtensionConfiguration({ extensionId:id, hostAccess }, resolve)), [extensionId, value]);
    await hostAccess('ON_CLICK');
    await observedMenu.waitForFunction(() => document.getElementById('access-summary')?.textContent === 'Unqlock needs access to Unqork sites to work on this page.');
    await observedMenu.waitForFunction(() => document.getElementById('home-log').closest('.has-reason') !== null);
    assert.equal(await observedMenu.locator('#home-log').evaluate(button => button.closest('.has-reason').querySelector('[role="tooltip"]').textContent), 'Needs access to Unqork sites. Click to allow.');
    await hostAccess('ON_ALL_SITES');
    await observedMenu.waitForFunction(() => !document.getElementById('access-notice') && !document.getElementById('home-log').closest('.has-reason'));
    await settings.close();
    mark('browser restart');
    await context.close();
    await launch();
    custom = await context.newPage();
    await custom.goto('https://badge-fixture.test/app');
    await custom.waitForSelector('#unqlock-environment');
    assert.equal(await custom.locator('#unqlock-environment span').innerText(), '● PRODUCTION');
    assert.equal(await custom.locator('#unqlock-environment').getAttribute('data-corner'), 'bottom-right');
    mark('delete group');
    popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.evaluate(() => chrome.runtime.sendMessage({ type:'environment.save', deleteId:'custom' }));
    await custom.waitForFunction(() => !document.querySelector('#unqlock-environment'));
    const scripts = await popup.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    assert.equal(scripts.length, 0);
    await custom.reload();
    assert.equal(await custom.locator('#unqlock-environment').count(), 0);
    console.log('PASS: actual custom-domain badge injection, reload and browser-restart persistence with fixture-granted site access, automatic grouping and unregister-on-delete.');
  } finally { mark('close browser'); await context?.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
