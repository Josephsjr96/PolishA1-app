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
 const tutor=page.locator('#ag-panel'), mic=tutor.getByRole('button',{name:'Record voice message'});
 async function record(host) {
  const button=host.getByRole('button',{name:'Record voice message'});
  await button.focus();await page.keyboard.press('Space');
  await host.getByRole('status').filter({hasText:'Recording…'}).waitFor();
  await page.waitForTimeout(650);
  await host.getByRole('button',{name:'Stop',exact:true}).click();
  await host.getByLabel('Voice message preview').waitFor({state:'visible'});
 }
 await page.locator('#ag-in').fill('Keep my typed draft');
 // Hold-to-record with actual MediaRecorder output; release produces preview.
 await mic.hover();await page.mouse.down();
 await tutor.getByRole('status').filter({hasText:'Recording…'}).waitFor();
 await page.waitForTimeout(700);await page.mouse.up();
 await tutor.getByLabel('Voice message preview').waitFor({state:'visible'});
 assert.equal(uploads.length,0); // Nothing leaves the browser before explicit Send.
 assert.equal(await page.locator('#ag-in').inputValue(),'Keep my typed draft');
 await tutor.getByRole('button',{name:'Send voice'}).click();
 await page.waitForFunction(()=>document.querySelector('#ag-body').textContent.includes('Dzień dobry'));
 assert.equal(uploads[0].type.split(';')[0],'audio/webm');
 assert.deepEqual(Array.from(uploads[0].audio.slice(0,4)),[0x1a,0x45,0xdf,0xa3]);
 assert.equal(uploads[0].language,'auto');
 assert.equal(await tutor.getByLabel('Sent voice message').count(),1);
 assert.equal(await page.locator('#ag-in').inputValue(),'Keep my typed draft');
 // Delete and cancel do not upload; keyboard controls work too.
 await record(tutor);await tutor.getByRole('button',{name:'Delete',exact:true}).click();
 assert.equal(uploads.length,1);
 await mic.focus();await page.keyboard.press('Space');
 await tutor.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.equal(await page.evaluate(()=>document.querySelector('#ag-in').readOnly),false);
 // Failed uploads preserve playable recording for a retry.
 await tutor.getByLabel('Voice input language').selectOption('pl');await record(tutor);failNext=true;
 await tutor.getByRole('button',{name:'Send voice'}).click();
 await tutor.getByRole('status').filter({hasText:'Test failure'}).waitFor();
 assert.equal(await tutor.getByLabel('Voice message preview').isVisible(),true);
 await tutor.getByRole('button',{name:'Send voice'}).click();
 await tutor.getByRole('status').filter({hasText:'Voice message sent'}).waitFor();
 assert.equal(uploads[2].language,'pl');assert.deepEqual(uploads[1].audio,uploads[2].audio);
 assert.equal(uploads[2].messages.at(-1).role,'assistant');
 // Closing stops the microphone and preserves the note as an unsent preview.
 await mic.focus();await page.keyboard.press('Space');
 await tutor.getByRole('status').filter({hasText:'Recording…'}).waitFor();await page.waitForTimeout(350);
 await tutor.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#ag-fab').click();await tutor.getByLabel('Voice message preview').waitFor({state:'visible'});
 await tutor.getByRole('button',{name:'Delete',exact:true}).click();
 // Other chat surface records, uploads and displays transcript and AI reply.
 await tutor.getByRole('button',{name:'Close',exact:true}).click();await page.evaluate(()=>switchTabById('user'));
 const helper=page.locator('.ai-box');
 await helper.evaluate(el=>{const fold=el.closest('details');if(fold)fold.open=true;});
 await record(helper);await helper.getByRole('button',{name:'Send voice'}).click();
 await helper.getByRole('status').filter({hasText:'Voice message sent'}).waitFor();
 assert.match(await page.locator('#ai-log').textContent(),/Dzień dobry/);
 assert.equal(await helper.getByLabel('Sent voice message').count(),1);
 // Phone layout stays within the viewport with a voice-note preview.
 await page.setViewportSize({width:375,height:812});await page.locator('#ag-fab').click();await record(tutor);
 await tutor.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
 const bounds=await tutor.boundingBox(); assert.ok(bounds.x>=0&&bounds.x+bounds.width<=375);
 assert.equal(await tutor.getByRole('button',{name:'Send voice'}).isVisible(),true);
 await page.screenshot({path:process.env.VOICE_SCREENSHOT || '/tmp/polish-voice-check/audio-mobile.png'});
 assert.deepEqual(errors,[]);
 const denied=await context.newPage();
 await denied.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError');};});
 await denied.goto('http://localhost:8779/');await denied.locator('#ag-fab').click();
 await denied.locator('#ag-panel').getByRole('button',{name:'Record voice message'}).focus();await denied.keyboard.press('Space');
 await denied.locator('#ag-panel').getByRole('status').filter({hasText:'Microphone access denied'}).waitFor();
 assert.equal(await denied.locator('#ag-send').isEnabled(),true);
 console.log('PASS: native recording without SpeechRecognition, hold/release, audio preview, no upload before Send, binary multipart upload, transcript and AI reply in both chats, retained drafts, keyboard controls, delete/cancel, failed upload retry, close cleanup, permission denial and mobile layout. AI responses mocked.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
