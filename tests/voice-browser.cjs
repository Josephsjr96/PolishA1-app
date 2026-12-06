/* Run with Playwright installed; optionally set PLAYWRIGHT_MODULE to its path. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
(async () => {
 const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try {
 const context = await browser.newContext({serviceWorkers:'block',permissions:['microphone']});
 const uploads=[]; let failNext=false;
 await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.pathname === '/voice') {
   const req=route.request();
   const form=await new Response(req.postDataBuffer(),{headers:{'Content-Type':req.headers()['content-type']}}).formData();
   const audio=form.get('audio');
   uploads.push({audio:new Uint8Array(await audio.arrayBuffer()),type:audio.type,language:form.get('language'),messages:JSON.parse(form.get('messages'))});
   if(failNext){failNext=false;return route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:'Test failure. Please retry.'})});}
   return route.fulfill({contentType:'application/json',body:JSON.stringify({transcript:'Dzień dobry',reply:'**Cześć** (cheshch) = hello.'})});
  }
  if(url.hostname!=='localhost')return route.abort();
  const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
  try {await route.fulfill({body:await fs.readFile(path.join(root,file)),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});}
  catch {await route.fulfill({status:404,body:''});}
 });
 const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});
 await page.goto('http://localhost:8779/');await page.locator('#ag-fab').click();
 const tutor=page.locator('#ag-panel');
 const mic=host=>host.getByRole('button',{name:'Record voice message',exact:true});
 async function hold(host) {
  await mic(host).hover();await page.mouse.down();
  await host.locator('.pl-v-time').waitFor({state:'visible'});await page.waitForTimeout(650);
 }
 async function sent(count) {
  await page.waitForFunction(()=>!document.querySelector('#ag-panel .pl-v-mic').disabled);
  assert.equal(uploads.length,count);
 }
 // Empty composer shows only a microphone; typed messages show only text Send.
 assert.equal(await page.locator('#ag-send').isVisible(),false);
 assert.equal(await tutor.locator('select').count(),1);
 assert.equal(await tutor.getByLabel('Voice message preview').count(),0);
 await page.locator('#ag-in').fill('Typed message');
 assert.equal(await mic(tutor).isVisible(),false);assert.equal(await page.locator('#ag-send').isVisible(),true);
 await page.locator('#ag-in').fill('');
 // Hold/release sends actual audio immediately, with no review or second Send.
 await hold(tutor);assert.equal(uploads.length,0);await page.mouse.up();await sent(1);
 assert.equal(uploads[0].type.split(';')[0],'audio/wav');
 assert.deepEqual(Array.from(uploads[0].audio.slice(0,4)),[0x52,0x49,0x46,0x46]);
 assert.equal(uploads[0].language,'pl');
 assert.equal(await tutor.getByLabel('Sent voice message').count(),1);
 assert.match(await page.locator('#ag-body').textContent(),/Dzień dobry/);
 // Sliding left cancels and never uploads.
 await hold(tutor);let pos=await mic(tutor).boundingBox();
 await page.mouse.move(pos.x-100,pos.y+20);await page.mouse.up();
 assert.equal(uploads.length,1);assert.equal(await page.locator('#ag-in').getAttribute('readonly'),null);
 await tutor.getByLabel('Voice language',{exact:true}).selectOption('en');
 // Slide up locks recording; release does not send, tap the same button to send.
 await hold(tutor);pos=await mic(tutor).boundingBox();
 await page.mouse.move(pos.x+20,pos.y-80);await page.mouse.up();
 assert.equal(uploads.length,1);
 await tutor.getByRole('button',{name:'Send voice message',exact:true}).click();await sent(2);assert.equal(uploads[1].language,'en');
 // A click/keyboard activation records hands-free; Escape cancels it.
 await mic(tutor).focus();await page.keyboard.press('Space');
 await tutor.getByRole('button',{name:'Send voice message',exact:true}).waitFor();await page.keyboard.press('Escape');
 assert.equal(uploads.length,2);await page.locator('#ag-fab').click();
 // Failed sends retain the same audio for a single Retry action.
 failNext=true;await hold(tutor);await page.mouse.up();
 await tutor.getByRole('status').filter({hasText:'Test failure'}).waitFor();
 await tutor.getByRole('button',{name:'Retry',exact:true}).click();await sent(4);
 assert.deepEqual(uploads[2].audio,uploads[3].audio);
 // Closing a recording cancels instead of sending without a release gesture.
 await mic(tutor).focus();await page.keyboard.press('Space');await page.waitForTimeout(350);
 await tutor.getByRole('button',{name:'Close',exact:true}).click();await page.locator('#ag-fab').click();
 assert.equal(uploads.length,4);assert.equal(await mic(tutor).isEnabled(),true);
 // My Polish uses the same immediate send mechanism.
 await tutor.getByRole('button',{name:'Close',exact:true}).click();await page.evaluate(()=>switchTabById('user'));
 const helper=page.locator('.ai-box');
 await helper.evaluate(el=>{const fold=el.closest('details');if(fold)fold.open=true;});
 await hold(helper);await page.mouse.up();
 await helper.getByLabel('Sent voice message').waitFor();
 assert.equal(uploads.length,5);assert.match(await page.locator('#ai-log').textContent(),/Dzień dobry/);
 // Both native voice paths send the native policy, without prior learner history.
 await page.evaluate(()=>PLProfile.set('native'));
 await hold(helper);await page.mouse.up();
 await page.waitForFunction(()=>!document.querySelector('.ai-box .pl-v-mic').disabled);
 assert.equal(uploads.length,6);assert.equal(uploads[5].language,'pl');
 assert.match(uploads[5].messages[0].content,/native Polish mode/);
 assert.ok(uploads[5].messages[0].content.length<=2500);
 assert.equal(uploads[5].messages.length,1);
 await page.locator('#ag-fab').click();await hold(tutor);await page.mouse.up();await sent(7);
 assert.match(uploads[6].messages[0].content,/native Polish mode/);assert.equal(uploads[6].language,'pl');
 assert.ok(uploads[6].messages[0].content.length<=2500);
 assert.equal(uploads[6].messages.length,1);
 await tutor.getByRole('button',{name:'Close',exact:true}).click();
 // Phone layout: compact recording controls fit and keep the cancel target visible.
 await page.setViewportSize({width:375,height:812});await page.locator('#ag-fab').click();await hold(tutor);
 await tutor.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
 const bounds=await tutor.boundingBox(); assert.ok(bounds.x>=0&&bounds.x+bounds.width<=375);
 assert.equal(await tutor.getByRole('button',{name:'Cancel recording'}).isVisible(),true);
 await page.screenshot({path:process.env.VOICE_SCREENSHOT || '/tmp/polish-voice-check/simple-voice-mobile.png'});
 await page.mouse.move(10,10);await page.mouse.up();
 assert.deepEqual(errors,[]);
 // Permission denial and a late permission grant after cancellation restore typed chat.
 const denied=await context.newPage();
 await denied.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError');};});
 await denied.goto('http://localhost:8779/');await denied.locator('#ag-fab').click();
 await denied.locator('#ag-panel').getByRole('button',{name:'Record voice message'}).focus();await denied.keyboard.press('Space');
 await denied.locator('#ag-panel').getByRole('status').filter({hasText:'Microphone access denied'}).waitFor();
 await denied.locator('#ag-in').fill('Typed fallback');assert.equal(await denied.locator('#ag-send').isEnabled(),true);
 const pending=await context.newPage();
 await pending.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{window.grant=()=>resolve({getTracks:()=>[{stop(){window.trackStopped=true;}}]});});});
 await pending.goto('http://localhost:8779/');await pending.locator('#ag-fab').click();
 await pending.locator('#ag-panel').getByRole('button',{name:'Record voice message'}).focus();await pending.keyboard.press('Space');
 await pending.locator('#ag-panel').getByRole('button',{name:'Cancel recording'}).click();await pending.evaluate(()=>grant());
 assert.equal(await pending.evaluate(()=>window.trackStopped),true);
 console.log('PASS: native recording, one-step hold/release upload, slide-left cancellation, swipe-up lock/send, keyboard and Escape, failed upload retry, close cleanup, both chats, native-mode voice policy and isolated history, text/mic composer toggle, permission races and compact mobile layout. AI responses mocked.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
