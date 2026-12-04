import {normalizeSave} from './game-save-rules.js';

// Only unacknowledged saves live here. Account/work namespacing prevents a
// later sign-in from replaying somebody else's progress. Bounded to 20 works.
export function createSaveOutbox(ownerId, workId, storage = globalThis.localStorage) {
  const prefix='funtrack.save-outbox:',key=prefix+JSON.stringify([ownerId,workId]);
  return {
    read() { try { const value=JSON.parse(storage.getItem(key)); return value&&normalizeSave(value.data).ok&&(value.base===null||normalizeSave(value.base).ok)?value:null; } catch { return null; } },
    put(data,base) {
      try {
        if (!storage.getItem(key)) { let count=0; for(let i=0;i<storage.length;i++)if(storage.key(i)?.startsWith(prefix))count++; if(count>=20)return false; }
        storage.setItem(key,JSON.stringify({data,base}));return true;
      } catch { return false; }
    },
    clear(data) { try { const current=this.read(); if(current&&JSON.stringify(current.data)===JSON.stringify(data))storage.removeItem(key); } catch { /* Saving to the server is still available. */ } },
    reset() { try { storage.removeItem(key); } catch { /* Denied storage. */ } },
  };
}
