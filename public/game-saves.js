import { normalizeSave } from './game-save-rules.js';

// Keeps what a hosted work stores with the player's account.
//
// The sandboxed frame reports its localStorage contents whenever they change (see GAME_STORAGE in
// lib/funtrack/rules.mjs). Games can report many times a second, so this side writes rarely: at most once
// per `interval`, only when the contents differ from what the server already has, and once more when the
// work is closed. The work never talks to the server itself and never chooses where its save goes: the
// address is fixed here from the work the player opened.
//
// States, reported through onState: idle (nothing kept), saved, failed (will try again), too-large (cannot be kept).
export function createSaveSync({ api, workId, interval = 2500, setTimer = setTimeout, clearTimer = clearTimeout, onState = () => {}, outbox = null }) {
  const path = '/api/works/' + encodeURIComponent(workId) + '/save';
  let pending = null, stored = null, timer = null, sending = null, closed = false, failures = 0, state = 'idle', base = null, primed = false;
  const recovery=outbox?.read();
  if(recovery){pending=normalizeSave(recovery.data);base=recovery.base;primed=true;}
  const change = next => { if (state !== next) { state = next; try { onState(next); } catch { /* A display problem must not stop saving. */ } } };
  const stop = () => { if (timer !== null) { clearTimer(timer); timer = null; } };
  function schedule(delay = interval) { if (timer === null && !closed) timer = setTimer(() => { timer = null; void write(); }, delay); }

  async function write() {
    if (sending || !pending) return;
    const save = pending; pending = null;
    if (save.json === stored) return;
    // A small save may finish after the page is left; a large one cannot use keepalive at all.
    const body={ data: save.data, ...(primed ? {expectedData:base} : {}) };
    const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),10000);
    sending = Promise.resolve().then(()=>api(path, { method: 'POST', body, signal:controller.signal, keepalive: save.bytes <= 30000 && new TextEncoder().encode(JSON.stringify(body)).byteLength<=60000 }));
    try {
      await sending; stored = save.json; base=save.empty?null:save.data;primed=true;outbox?.clear(save.data);if(pending)outbox?.put(pending.data,base); failures = 0; change(save.empty ? 'idle' : 'saved');
    } catch (error) {
      if(error?.code==='SAVE_CONFLICT'){if(!pending)pending=save;failures=5;change('conflict');}
      else if (error?.code === 'SAVE_TOO_LARGE') change('too-large');
      else { failures++; if (!pending) pending = save; change('failed'); }
    } finally {
      clearTimeout(deadline);sending = null;
      // Keep trying while the work is open, more slowly after repeated failures; a later change also retries.
      if (pending && !closed && failures < 5) schedule(interval * (failures + 1));
    }
  }

  return {
    get state() { return state; },
    // What the server already holds, so reloading a game that re-saves the same data writes nothing.
    prime(data) { if(primed)return; const save=normalizeSave(data||{}); if(save.ok){stored=save.json;base=save.empty?null:save.data;primed=true;if(pending)outbox?.put(pending.data,base);} },
    get hasPending() { return Boolean(pending||sending); },
    suspend() { closed=true;stop(); },
    discardPending() { closed=true;pending=null;stop();outbox?.reset(); },
    async flush() { stop();if(sending){try{await sending;}catch{}}await write();return !pending&&!sending; },
    // `message` is the save field of a frame message: {data:{…}} or {tooLarge:true}.
    receive(message) {
      if (closed || state==='conflict' || !message || typeof message !== 'object') return;
      if (message.tooLarge === true) { pending = null; stop(); change('too-large'); return; }
      const save = normalizeSave(message.data);
      // Too big, too many keys or otherwise not storable: say so once instead of silently keeping nothing.
      if (!save.ok) { pending = null; stop(); change('too-large'); return; }
      if (save.json === stored && !sending) { const previous=pending;pending = null; if(previous)outbox?.clear(previous.data); stop(); return; }
      pending = save; outbox?.put(save.data,base); if (failures >= 5) failures = 4; schedule();
    },
    // The work is being closed: write what is still waiting, then stop.
    async close() {
      if (closed) return; closed = true; stop();
      if (sending) { try { await sending; } catch { /* handled by write */ } }
      await write();
    },
    // Start over: forget what is waiting, remove the stored save, and accept nothing more from this frame.
    async reset() {
      closed = true; pending = null; stop();
      if (sending) { try { await sending; } catch { /* the reset below supersedes it */ } }
      pending = null;
      // If the reset does not go through, the work keeps running and must keep being listened to.
      try { await api(path, { method: 'POST', body: { reset: true } }); } catch (error) { closed = false; throw error; }
      stored = null;outbox?.reset(); change('idle');
    },
  };
}
