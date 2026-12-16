// Real HTTP router, synthetic accounts and in-memory SQLite. No production reads or writes.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startOperationsPreview} from './operations-preview.mjs';
const browsers=await import(process.env.PLAYWRIGHT_MODULE||'../../.preview/node_modules/playwright/index.mjs');
const engine=process.env.TEST_ENGINE||'chromium';
const output='.preview/homepage/'+engine;
await mkdir(output,{recursive:true});
const browser=await browsers[engine].launch({headless:true,executablePath:process.env.TEST_BROWSER_PATH});
try{
  for(const [width,height] of [[1440,1000],[1024,664],[390,844]]){
    const preview=await startOperationsPreview(8976);
    const page=await browser.newPage({viewport:{width,height},isMobile:width<500,hasTouch:width<500});
    const errors=[];
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    const el=s=>page.locator(s);
    const ready=()=>page.waitForFunction(()=>document.querySelector('.rec-grid:not([aria-busy]) .rec-slot')&&!document.querySelector('#recommendations').inert);
    const snap=async name=>{
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no document overflow');
      await page.screenshot({path:output+'/'+name+'-'+width+'.png'});
    };
    try{
      await page.goto(preview.origin+'/operations.html');
      await el('[data-work-tab=recommendations]').click();await ready();
      assert.equal(await el('.rec-slot').count(),5);
      await page.waitForFunction(()=>document.querySelector('.rec-cover img')?.naturalWidth>0);
      await snap('banner');
      // All five rules are identical. Verify the displayed works, not just the selects.
      const slot=i=>el('[data-slot="'+i+'"]');
      const names=()=>el('.rec-copy strong').allTextContents();
      const initial=await names();
      const originalBanner=(await preview.f.api('/api/public/discover?shelf=featured')).works;
      assert.deepEqual(initial,originalBanner.map(w=>w.name));
      await slot(1).locator('[data-rec=forward]').click();await ready();
      assert.deepEqual(await names(),[0,2,1,3,4].map(i=>initial[i]));
      assert.equal(await el('.rec-tag').count(),1);
      assert(await slot(2).locator('[data-rec=unpin]').isVisible());
      assert(await el('[data-rec=save]').isEnabled());
      await slot(2).locator('[data-rec=back]').click();await ready();
      assert.deepEqual(await names(),initial);
      await slot(1).locator('[data-rec=unpin]').click();await ready();
      assert(await el('[data-rec=save]').isDisabled());
      if(width>500)await slot(3).locator('.rec-cover img').dragTo(slot(4).locator('.rec-cover img'));
      else await slot(3).locator('[data-rec=forward]').click();
      await ready();
      assert.deepEqual(await names(),[0,1,2,4,3].map(i=>initial[i]));
      assert.equal(await el('.rec-tag').count(),1);
      assert(await slot(4).locator('[data-rec=unpin]').isVisible());
      await snap('banner-moved');
      const original='本周精选',custom='周末 <精选> & 好玩';
      await el('[name=title-zh]').fill(custom);
      await el('[name=title-en]').fill('Editor’s <Picks>');
      await el('[data-area=website]').click();
      assert.equal(await el('.rec-slot').count(),8);
      await el('[data-slot="0"] select').selectOption('newest');await ready();
      await el('[data-area=game]').click();
      assert.equal(await el('.rec-slot').count(),8);
      await el('[data-slot="1"] select').selectOption('newest');await ready();
      if(width>500)await el('[data-slot="1"] .rec-number').dragTo(el('[data-slot="0"] .rec-number'));
      else await el('[data-slot="1"] [data-rec=back]').click();
      await ready();assert.equal(await el('[data-slot="0"] select').inputValue(),'newest');
      await slot(0).locator('[data-rec=unpin]').click();await ready();
      assert.equal(await slot(0).locator('select').inputValue(),'newest');
      await el('[data-slot="1"] .rec-buttons [data-rec=choose]').click();
      await el('#rec-query').fill('像素果园');await el('#rec-search button').click();
      await el('#rec-results button').filter({hasText:'像素果园'}).waitFor();
      await page.waitForFunction(()=>document.querySelectorAll('#rec-results button').length===1);
      const choice=await el('#rec-results button').first().getAttribute('data-pick');
      await el('#rec-results button').first().click();
      await el('[data-days="3"]').click();assert(await el('#rec-end').inputValue());
      await snap('picker');
      await el('#rec-apply').click();await ready();
      assert.equal(await el('.rec-tag').count(),1);
      await snap('slots');
      await el('[data-rec=save]').click();await page.waitForFunction(()=>document.querySelector('#rec-state').textContent.includes('草稿已保存'));
      assert.equal((await preview.f.api('/api/public/discover?shelf=featured')).title.zh,original);
      await page.reload();await ready();
      assert.equal(await el('[name=title-zh]').inputValue(),custom);
      assert.equal((await names())[4],initial[3]);
      assert(await slot(4).locator('[data-rec=unpin]').isVisible());
      assert.equal((await preview.f.api('/api/public/discover?shelf=featured')).works[4].id,originalBanner[4].id);
      await el('[data-work-tab=list]').click();
      await el('.work').first().click();await el('#detail .recommend-work').click();
      assert.equal(await el('#rec-position').inputValue(),'auto');
      await el('#rec-position').selectOption('2');
      await el('#rec-apply').click();await ready();
      await el('[data-rec=preview]').click();
      const frame=page.frameLocator('#rec-frame');
      await frame.locator('#feed-hero-title').waitFor();
      assert.equal(await frame.locator('#feed-hero-title').textContent(),custom);
      assert.equal(await frame.locator('.feed-hero-slide').nth(4).getAttribute('data-work-id'),originalBanner[3].id);
      assert.equal(await frame.locator('.feed-shelf--game article').nth(1).getAttribute('data-work-id'),choice);
      await frame.locator('.feed-hero-cover').first().evaluate(img=>img.decode());
      assert.equal(await frame.locator('#shelf-game').textContent(),'游戏');
      assert.equal(await frame.locator('#shelf-website').textContent(),'网站灵感');
      // A real image can overflow even when the avatar wrapper has a size.
      async function checkAvatars(root){
        const tileSize=width<=720?24:28;
        for(const [selector,size] of [
          ['.feed-shelf--website .feed-author-avatar img',tileSize],
          ['.feed-shelf--game .feed-author-avatar img',tileSize],
          ['.feed-hero-avatar img',width<=720?26:30],
        ]){
          const dimensions=await root.locator(selector).first().evaluate(async img=>{
            await img.decode();
            return [img.width,img.height];
          });
          assert.deepEqual(dimensions,[size,size],selector);
        }
      }
      await checkAvatars(frame);
      const scope=el('#rec-scope');
      assert.match(await scope.textContent(),/仅模拟手动指定的生效时段.*展示资格和热度均以当前数据为准.*无法还原历史或预测未来/);
      async function checkLayout(){
        const [frameBox,scopeBox,formBox,buttonBox]=await Promise.all(['#rec-frame','#rec-scope','#rec-publish','#rec-confirm'].map(selector=>el(selector).boundingBox()));
        assert(scopeBox&&scopeBox.y>=0&&scopeBox.y+scopeBox.height<=frameBox.y);
        assert(frameBox.height>=height*0.7,`preview height ${frameBox.height} / ${height}`);
        assert(frameBox.y+frameBox.height<=formBox.y+1);
        assert(buttonBox&&buttonBox.y+buttonBox.height<=height&&buttonBox.x+buttonBox.width<=width);
        assert(await page.evaluate(()=>{const dlg=document.querySelector('#rec-preview');return dlg.scrollWidth<=dlg.clientWidth+1&&dlg.scrollHeight<=dlg.clientHeight+1;}));
        return frameBox.height;
      }
      const initialHeight=await checkLayout();
      if(width===1024)assert(initialHeight>=500,'small desktop window should show the complete hero');
      await el('[data-rec=settings]').click();assert(await el('#rec-settings').isHidden());
      assert(await checkLayout()>=initialHeight);
      await el('[data-rec=settings]').click();
      await snap('preview');
      const previousLocale=await page.evaluate(()=>localStorage.getItem('funtrack.locale'));
      await el('#rec-lang').selectOption('en');
      await frame.locator('#feed-hero-title').waitFor();
      assert.equal(await frame.locator('#feed-hero-title').textContent(),'Editor’s <Picks>');
      assert.equal(await frame.locator('#shelf-game').textContent(),'Games');
      assert.equal(await frame.locator('#shelf-website').textContent(),'Website inspiration');
      assert.equal(await page.evaluate(()=>localStorage.getItem('funtrack.locale')),previousLocale);
      await checkLayout();
      await snap('preview-en');
      await el('#rec-at').fill('2035-03-01T13:00');
      await frame.locator('#feed-hero-title').waitFor();
      assert.notEqual(await frame.locator('.feed-shelf--game article').nth(1).getAttribute('data-work-id'),choice);
      await el('[data-rec=now]').click();
      await frame.locator('#feed-hero-title').waitFor();
      assert.equal(preview.f.count('ft_feed_impressions'),0);
      assert.equal((await preview.f.api('/api/public/discover?shelf=featured')).title.zh,original);
      await el('#rec-publish [name=reason]').fill('本地测试推荐配置');
      if(engine==='chromium'&&width===1440){
        // The server commits but the response is lost. Retrying must not publish twice.
        await page.route('**/api/operations/recommendations/publish',async route=>{
          await route.fetch();await route.abort('failed');
        },{times:1});
        await el('#rec-confirm').click();
        await page.waitForFunction(()=>document.querySelector('#rec-preview-status').textContent.includes('可直接重试'));
        assert.equal(preview.f.count('ft_runtime_config_revisions'),2);
      }
      await el('#rec-confirm').click();await page.waitForFunction(()=>document.querySelector('#rec-state').textContent.includes('已发布'));
      assert.equal((await preview.f.api('/api/public/discover?shelf=game')).works[1].id,choice);
      assert.equal((await preview.f.api('/api/public/discover?shelf=featured')).works[4].id,originalBanner[3].id);
      assert.equal((await preview.f.api('/api/discover?shelf=featured')).works[4].id,originalBanner[3].id);
      assert.equal(preview.f.count('ft_runtime_config_revisions'),2);
      const web=await preview.f.api('/api/discover?shelf=website');
      assert.equal(web.works[0].name,'微光计时器 25');
      await page.goto(preview.origin+'/site.html?actor=guest#/feed');
      await el('#feed-hero-title').waitFor();
      assert.equal(await el('#feed-hero-title').textContent(),custom);
      await el('.feed-shelf--game article').nth(1).waitFor();
      assert.equal(await el('.feed-shelf--game article').nth(1).getAttribute('data-work-id'),choice);
      await checkAvatars(page);
      await snap('feed');
      await page.evaluate(()=>localStorage.setItem('funtrack.locale','en'));
      await page.reload();await el('#feed-hero-title').waitFor();
      assert.equal(await el('#feed-hero-title').textContent(),'Editor’s <Picks>');
      assert.equal(await el('#shelf-game').textContent(),'Games');
      assert.equal(await el('#shelf-website').textContent(),'Website inspiration');
      await page.goto(preview.origin+'/site.html#/feed');
      await el('.feed-shelf--game article [data-like]').first().waitFor();
      assert.equal(await el('.feed-shelf--game article').nth(1).getAttribute('data-work-id'),choice);
      await page.goto(preview.origin+'/operations.html#recommendations');await ready();
      await el('[data-rec=titles]').click();
      assert.equal(await el('[name=title-zh]').inputValue(),original);
      await el('[data-area=game]').click();await el('[data-rec=unpin]').click();await ready();
      assert.equal(await el('.rec-tag').count(),0);
      assert.equal(await el('[data-slot="1"] select').inputValue(),'views');
      await el('[data-rec=save]').click();
      await page.waitForFunction(()=>document.querySelector('#rec-state').textContent.includes('草稿已保存'));
      assert.equal((await preview.f.api('/api/public/discover?shelf=featured')).title.zh,custom);
      assert.deepEqual(errors,[]);
      console.log(engine,width,height,'previewHeight',initialHeight,'passed');
    }catch(e){
      console.error(await page.locator('body').innerText().then(t=>t.slice(0,900)));
      await page.screenshot({path:output+'/failed-'+width+'.png'});throw e;
    }finally{await page.close();await preview.close();}
  }
}finally{await browser.close();}
