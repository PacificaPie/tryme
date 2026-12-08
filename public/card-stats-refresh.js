import {t,registerMessages} from './i18n.js';
registerMessages({
  '刷新数字':'Refresh counts',
  '页面打开时每分钟自动更新，也可手动刷新。':'Updates every minute while this page is visible. You can also refresh now.',
  '正在更新数字…':'Updating counts…',
  '数字已更新。':'Counts updated.',
  '数字暂不可用。':'Counts are temporarily unavailable.',
  '数字更新失败，当前显示上次读取的结果。':'Counts could not be updated. Showing the last result.',
  '{works} 件作品 · {viewers} 人看过 · {plays} 次试玩':'{works} works · {viewers} viewers · {plays} plays',
});
export function cardStatsMarkup(){return `<section class="card-stats-refresh" data-card-stats><p class="tiny muted" data-card-stats-summary></p><button type="button" class="button small quiet" data-refresh-card-stats>${t('刷新数字')}</button><p class="tiny muted">${t('页面打开时每分钟自动更新，也可手动刷新。')}</p><p class="tiny muted" data-card-stats-status role="status" aria-live="polite"></p></section>`;}

// One in-flight read, at most one automatic read per minute, only while visible.
// Each route owns its controller; a late reply cannot repaint a different card/account.
export function mountCardStats(root,{read,initialStats,onStats,isCurrent=()=>true,events=window,visibility=document,timers=globalThis,now=Date.now,interval=60000,timeout=15000}){
  const button=root.querySelector('[data-refresh-card-stats]'),summary=root.querySelector('[data-card-stats-summary]'),status=root.querySelector('[data-card-stats-status]');
  let stats=initialStats??null,lastRead=now(),disposed=false,pending=false,controller=null,timer,deadline;
  const alive=()=>!disposed&&root.isConnected&&isCurrent();
  // A number the server did not send (an older deployment answering a newer page) reads as 0, not as a blank.
  const whole=value=>Number.isFinite(Number(value))&&Number(value)>0?Math.floor(Number(value)):0;
  const describe=()=>{summary.textContent=stats?t('{works} 件作品 · {viewers} 人看过 · {plays} 次试玩',{works:whole(stats.works),viewers:whole(stats.viewers),plays:whole(stats.plays)}):t('数字暂不可用。');};
  function schedule(){timers.clearTimeout(timer);if(alive()&&!visibility.hidden)timer=timers.setTimeout(()=>{if(!visibility.hidden)void refresh();},Math.max(0,interval-(now()-lastRead)));}
  async function refresh(){
    if(!alive()||pending)return;
    timers.clearTimeout(timer);pending=true;button.disabled=true;status.textContent=t('正在更新数字…');
    const task=controller=new AbortController();deadline=timers.setTimeout(()=>task.abort(),timeout);
    try{
      const next=(await read(task.signal))??null;
      if(!alive())return;if(task.signal.aborted)throw new Error('Timed out');
      const changed=JSON.stringify(stats)!==JSON.stringify(next);stats=next;describe();
      if(changed)onStats(stats);
      status.textContent=t(stats?'数字已更新。':'数字暂不可用。');
    }catch{if(alive())status.textContent=t('数字更新失败，当前显示上次读取的结果。');}
    finally{timers.clearTimeout(deadline);pending=false;lastRead=now();if(alive()){button.disabled=false;schedule();}}
  }
  const wake=()=>{timers.clearTimeout(timer);if(!alive()||visibility.hidden)return;if(now()-lastRead>=interval)void refresh();else schedule();};
  const manual=()=>void refresh();
  button.addEventListener('click',manual);events.addEventListener('focus',wake);visibility.addEventListener('visibilitychange',wake);
  describe();schedule();
  return {dispose(){disposed=true;controller?.abort();timers.clearTimeout(timer);timers.clearTimeout(deadline);button.removeEventListener('click',manual);events.removeEventListener('focus',wake);visibility.removeEventListener('visibilitychange',wake);}};
}
