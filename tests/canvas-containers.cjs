const assert = require('node:assert/strict');
const path = require('node:path');
const { builtScript, close, extensionId: readExtensionId, frames: nextFrames, installStorageDouble, launchChrome, launchFirefox, storage } = require('./browser.cjs');
const { buildSync } = require('esbuild');
// The Firefox branch injects the built content script into the fixture page.
const source = name => builtScript('firefox', name);
const bundle = buildSync({ entryPoints:[path.join(__dirname, 'fixtures/canvas-search.jsx')], bundle:true, write:false, format:'iife', define:{ 'process.env.NODE_ENV':'"production"' } }).outputFiles[0].text;
const html = '<!doctype html><div id="root"></div><script>' + bundle.replace(/<\/script/gi, '<\\/script') + '</script>';
const fixtureUrl = 'https://containers-fixture.unqork.io/ide/builder/workspaces/test/modules/first';
async function run(firefoxMode) {
  const context = firefoxMode ? await launchFirefox() : await launchChrome('containers');
  try {
    const errors = [];
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await context.route('https://containers-fixture.unqork.io/**', route => route.fulfill({ contentType:'text/html', body:html }));
    let popup;
    if (!firefoxMode) {
      popup = await context.newPage();
      await popup.goto(`chrome-extension://${await readExtensionId(popup)}/popup.html`);
    } else {
      await installStorageDouble(page);
    }
    const { set, storedWhen } = storage(popup || page);
    const frames = async (count = 1) => { for (let i = 0; i < count; i++) await nextFrames(page); };
    async function load(url = fixtureUrl) {
      await page.goto(url);
      await page.locator('#canvas [data-component-key]').first().waitFor();
      if (firefoxMode) {
        await page.addStyleTag({ content:source('canvas-toolbar.css') });
        await page.addScriptTag({ content:source('canvas-toolbar.js') });
      }
      await frames(2);
    }
    const button = page.locator('[role="toolbar"] [data-unqlock-containers]');
    // Every rendered container as key=expanded, in canvas order.
    const state = () => page.locator('[data-component-key][data-slot="collapsible-trigger"]').evaluateAll(rows => rows.map(row => row.getAttribute('data-component-key') + '=' + row.getAttribute('aria-expanded')).join(' '));
    const stateWhen = async expected => {
      const until = Date.now() + 5000;
      while (Date.now() < until && await state() !== expected) await frames();
      assert.equal(await state(), expected);
    };
    const labelWhen = async expected => {
      const until = Date.now() + 5000;
      while (Date.now() < until && await button.getAttribute('aria-label') !== expected) await frames();
      assert.equal(await button.getAttribute('aria-label'), expected);
    };
    const chevron = key => page.locator(`[data-component-key="${key}"] svg.lucide-chevron-down`);

    // On by default, just before the search field, with Unqork's containers left as they opened.
    await load();
    await labelWhen('Collapse all containers');
    assert.equal(await button.evaluate(element => element.nextElementSibling.getAttribute('data-slot')), 'input-group', 'The button sits before the search');
    assert.equal(await button.textContent(), 'Collapse all', 'The button names what it does');
    await stateWhen('panelInfo=true panelRequest=false');

    // Collapse all closes every rendered container, innermost first, without selecting any.
    await chevron('panelRequest').click();
    await stateWhen('panelInfo=true panelRequest=true fgOwners=false colsLayout=true');
    await button.click();
    await stateWhen('panelInfo=false panelRequest=false');
    await labelWhen('Expand all containers');
    assert.equal(await button.textContent(), 'Expand all');
    // Containers inside stay collapsed when their parent opens again.
    await chevron('panelRequest').click();
    await stateWhen('panelInfo=false panelRequest=true fgOwners=false colsLayout=false');
    assert.equal(await page.locator('#selected').textContent(), '', 'The chevrons do not select a component');

    // With one open, the button collapses again; with none open, Expand all opens them level by level.
    await labelWhen('Collapse all containers');
    await button.click();
    await stateWhen('panelInfo=false panelRequest=false');
    await button.click();
    await stateWhen('panelInfo=true panelRequest=true fgOwners=true colsLayout=true');
    await labelWhen('Collapse all containers');
    assert(await page.locator('[data-component-key="ownerAddress"]').count(), 'The innermost children mount');

    // Turned off, the button goes.
    await set({ canvasToolbar:{ containers:'native' } });
    await frames(2);
    assert.equal(await button.count(), 0);

    // Collapsed on opening: on a page load and on a module opened in place, but a settings change leaves the open
    // module alone.
    await set({ canvasToolbar:{ opened:'collapsed' } });
    await frames(5);
    await stateWhen('panelInfo=true panelRequest=true fgOwners=true colsLayout=true');
    await load();
    await stateWhen('panelInfo=false panelRequest=false');
    await page.locator('#open-module').click();
    await page.waitForURL(/modules\/module1$/);
    await stateWhen('panelInfo=false panelRequest=false');
    // Opening one in the moments after is the builder being used, and is left open.
    await chevron('panelInfo').click();
    await page.waitForTimeout(600);
    await stateWhen('panelInfo=true panelRequest=false');

    // Expanded on opening opens every level.
    await set({ canvasToolbar:{ opened:'expanded' } });
    await load();
    await stateWhen('panelInfo=true panelRequest=true fgOwners=true colsLayout=true');

    // Outside the builder nothing runs.
    await set({ canvasToolbar:{ opened:'collapsed' } });
    await load('https://containers-fixture.unqork.io/ide/settings');
    await frames(5);
    assert.equal(await button.count(), 0);
    await stateWhen('panelInfo=true panelRequest=false');

    if (popup) {
      await set({ canvasToolbar:{} });
      await load();
      await popup.reload();
      await popup.locator('#open-layout').click();
      await popup.locator('#layout-fields:not([disabled])').waitFor();
      assert(await popup.getByLabel('Collapse all: Button', { exact:true }).isChecked(), 'On by default');
      assert(await popup.getByLabel('Containers when a module opens: Default', { exact:true }).isChecked(), 'Default on opening');
      await popup.getByLabel('Containers when a module opens: All collapsed', { exact:true }).check();
      await storedWhen(values => values.canvasToolbar?.opened === 'collapsed');
      await popup.getByLabel('Collapse all: Default', { exact:true }).check();
      await storedWhen(values => values.canvasToolbar?.containers === 'native' && values.canvasToolbar?.opened === 'collapsed');
      await frames(2);
      assert.equal(await button.count(), 0);
      await popup.getByRole('button', { name:'Reset layout', exact:true }).click();
      await storedWhen(values => values.canvasToolbar?.containers === 'always' && values.canvasToolbar?.opened === 'native');
      await labelWhen('Collapse all containers');
    }
    assert.deepEqual(errors, []);
    console.log('PASS: canvas containers collapse innermost first and expand level by level from the toolbar button, collapse or expand on opening a module, stop once the builder is used, off, scope and popup settings (' + (firefoxMode ? 'Firefox' : 'Chrome extension') + ').');
  } finally { await close(context); }
}
run(process.argv.includes('--firefox')).catch(error => { console.error(error); process.exitCode = 1; });
