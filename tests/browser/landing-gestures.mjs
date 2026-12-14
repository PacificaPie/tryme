// Exercise the actual WebGL card using mouse and native Chromium touch events.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
const origin='http://127.0.0.1:'+(process.env.PORT||4947);
const out=process.env.LANDING_EVIDENCE||'.preview/landing';
await mkdir(out,{recursive:true});
const errors=[];
async function guest(mobile){
  const p=await browser.newPage({viewport:mobile?{width:390,height:785}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('tryme.opening.seen.v1','1'));
  await p.goto(origin+'/');
  await p.locator('.lp-ready').waitFor();
  await p.waitForTimeout(1200);
  return p;
}
try{
  for(const mobile of [true,false]){
    const p=await guest(mobile),device=mobile?'touch':'mouse';
    const cdp=mobile?await p.context().newCDPSession(p):null;
    const box=await p.locator('.lp-object').boundingBox();
    const x=box.x+box.width*.5,y=box.y+box.height*.51;
    const open=async()=>await p.locator('.lp-open').count()===1;
    const shot=async name=>p.screenshot({path:out+'/'+device+'-'+name+'.png'});
    const touch=(type,a,b)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x:a,y:b,id:1}]});
    const down=async()=>{if(mobile)await touch('touchStart',x,y);else{await p.mouse.move(x,y);await p.mouse.down();}};
    const move=async(dx,dy=0)=>{if(mobile)await touch('touchMove',x+dx,y+dy);else await p.mouse.move(x+dx,y+dy,{steps:5});};
    const up=async()=>mobile?touch('touchEnd'):p.mouse.up();
    assert.equal(await p.locator('.lp-tools,.lp-guide,[data-flip],[data-auto]').count(),0);
    assert.ok(await p.locator('.lp-scroll').isVisible());
    await down();await move(24);await p.waitForTimeout(180);await up();await p.waitForTimeout(400);
    assert.equal(await open(),false,'short pull must not turn into a click');
    const distance=mobile?120:187;
    await down();await move(-distance*.58);await p.waitForTimeout(180);
    await shot('turn');await move(-distance);await up();await p.waitForTimeout(1100);
    assert.equal(await open(),true);assert.equal(await p.locator('dialog[open]').count(),0);
    assert.equal(await p.locator('.lp-tools,.lp-guide,[data-flip],[data-auto]').count(),0);
    await shot('city');
    await down();await move(distance*.6);await p.waitForTimeout(150);
    await shot('return');await move(distance);await up();await p.waitForTimeout(1050);
    assert.equal(await open(),false);assert.equal(await p.locator('dialog[open]').count(),0);
    if(mobile){
      await down();await move(-distance);await touch('touchCancel');await p.waitForTimeout(950);
      assert.equal(await open(),false);
      await down();await move(3,-60);await move(3,-107);await move(3,-145);await up();
      await p.waitForTimeout(450);
      assert.ok(await p.evaluate(()=>scrollY)>40,'vertical movement scrolls the page');
      assert.equal(await open(),false);
    }
    console.log('OK',device,'turn both ways, short pull and click suppression',mobile?'cancel and vertical scroll':'');
    await p.close();
  }
  const page=await guest(false);
  await page.locator('.lp-open').waitFor({timeout:8000});
  await page.locator('.lp-open').waitFor({state:'detached',timeout:12500});
  await page.locator('.lp-object').press('Enter');
  await page.locator('.lp-open').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.lp-open').count(),0);
  await page.waitForTimeout(4600);
  assert.equal(await page.locator('.lp-open').count(),0,'manual flip stops the idle cycle');
  await page.locator('.lp-scroll').click();
  await page.locator('.lp-studio').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('.lp-studio').getBoundingClientRect().top<innerHeight/2);
  console.log('OK idle cycle, keyboard takeover and scroll to studio');
  assert.deepEqual(errors,[]);
}finally{console.log('Page errors',errors);await browser.close();}
