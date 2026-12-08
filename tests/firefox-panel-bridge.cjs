const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { firefox } = require('playwright');
const { buildSync } = require('esbuild');
const { exitWebExt } = require('./browser.cjs');

(async () => {
  const bundle = buildSync({entryPoints:[path.join(__dirname,'fixtures/builder-panels.jsx')],bundle:true,write:false,format:'iife'}).outputFiles[0].text;
  let report;
  const completed = new Promise(resolve => { report = resolve; });
  const server = http.createServer((req,res) => {
    if (req.url === '/report') {
      let body = ''; req.on('data',part => { body += part; });
      req.on('end',() => {
        // An unreadable report fails the test rather than crashing the server.
        try { report(JSON.parse(body)); } catch { report({ok:false,error:'Unreadable report: ' + body.slice(0,200)}); }
        res.end('ok');
      });
    } else {
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><style>body{margin:0;width:2560px}</style><div id="root"></div><script>' + bundle.replace(/<\/script/gi,'<\\/script') + '</script>');
    }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const sourceDir = fs.mkdtempSync(path.join(os.tmpdir(),'unqlock-firefox-bridge-'));
  let runner;
  let timer;
  try {
    fs.cpSync(path.resolve(__dirname,'../dist/firefox'),sourceDir,{recursive:true});
    const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir,'manifest.json')));
    // Test-only host access; the shipped manifest is unchanged.
    for (const entry of manifest.content_scripts) entry.matches.push('http://127.0.0.1/*');
    manifest.host_permissions = [...manifest.host_permissions, 'http://127.0.0.1/*'];
    manifest.background.scripts.push('bridge-check.js');
    fs.writeFileSync(path.join(sourceDir,'manifest.json'),JSON.stringify(manifest));
    fs.writeFileSync(path.join(sourceDir,'bridge-check.js'), `
      (async () => {
        let result;
        try {
          await browser.storage.local.set({builderPanels:{agent:{sizing:'custom',width:420}}});
          // Unqork's module search reaches the builder by rewriting the URL of a page that started outside /ide/.
          const tab = await browser.tabs.create({url:${JSON.stringify(origin + '/app/start')}});
          const moveEnd = Date.now() + 10000;
          let moved = false;
          while (!moved && Date.now() < moveEnd) {
            try {
              const [entered] = await browser.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:['/ide/builder/workspaces/test/modules/first'],func:path => {
                if (document.readyState !== 'complete') return false;
                history.pushState(null,'',path);
                return true;
              }});
              moved = entered.result;
            } catch { /* The tab is still loading. */ }
            if (!moved) await new Promise(resolve => setTimeout(resolve,100));
          }
          if (!moved) throw new Error('Could not enter the builder route');
          const end = Date.now() + 20000;
          while (Date.now() < end) {
            try {
              const measured = await browser.tabs.sendMessage(tab.id,{type:'panels.measure'});
              if (Math.abs(measured.widths.agent - 420) < 4) { result = {ok:true,width:measured.widths.agent}; break; }
              result = {ok:false,measured};
            } catch (error) { result = {ok:false,error:String(error)}; }
            await new Promise(resolve => setTimeout(resolve,100));
          }
          if (!result?.ok) throw new Error(JSON.stringify(result));
          await browser.storage.local.set({builderPanels:{properties:{visibility:'always'}}});
          let locked = false;
          const lockEnd = Date.now() + 10000;
          while (Date.now() < lockEnd) {
            const checks = await browser.scripting.executeScript({target:{tabId:tab.id},func:() => document.getElementById('properties')?.getAttribute('data-unqlock-native-locked') === 'true'});
            if (checks[0].result) {locked = true; break;}
            await new Promise(resolve => setTimeout(resolve,100));
          }
          if (!locked) throw new Error('Native collapse guard did not install');
          const frames = await browser.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:async () => {
            document.getElementById('auto-properties').click();
            const widths = [];
            for (let i = 0; i < 4; i++) {
              await new Promise(resolve => requestAnimationFrame(resolve));
              widths.push(document.getElementById('properties').getBoundingClientRect().width);
            }
            return widths;
          }});
          if (frames[0].result.some(width => width > 1)) throw new Error('Properties reopened: ' + frames[0].result);
          await browser.storage.local.set({builderPanels:{}});
          const unlockEnd = Date.now() + 10000;
          while (Date.now() < unlockEnd) {
            const checks = await browser.scripting.executeScript({target:{tabId:tab.id},func:() => !document.querySelector('[data-unqlock-native-locked]')});
            if (checks[0].result) {locked = false; break;}
            await new Promise(resolve => setTimeout(resolve,100));
          }
          if (locked) throw new Error('Native collapse guard did not release');
          const expanded = await browser.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:async () => {
            document.getElementById('auto-properties').click();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            return document.getElementById('properties').getBoundingClientRect().width;
          }});
          if (expanded[0].result < 120) throw new Error('Native expansion was not restored');
        } catch (error) { result = {ok:false,error:String(error)}; }
        await fetch(${JSON.stringify(origin + '/report')},{method:'POST',body:JSON.stringify(result)});
      })();
    `);
    const { default:webExt } = await import('web-ext');
    runner = await webExt.cmd.run({sourceDir,firefox:process.env.FIREFOX_PATH || firefox.executablePath(),target:['firefox-desktop'],args:['-headless'],noInput:true,noReload:true,startUrl:['about:blank']});
    const result = await Promise.race([completed,new Promise((_,reject) => {timer=setTimeout(() => reject(new Error('Firefox bridge test timed out')),30000);})]);
    assert.equal(result.ok,true,JSON.stringify(result));
    console.log('PASS: installed Firefox extension resizes, prevents reopen flicker and restores expansion through the isolated-to-MAIN bridge.');
  } finally {
    clearTimeout(timer);
    await exitWebExt(runner);
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(sourceDir,{recursive:true,force:true});
  }
})().catch(error => {console.error(error);process.exitCode=1;});
