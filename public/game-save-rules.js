// What a hosted work may keep with a player's account. Shared by the page and the server.
//
// A save is exactly what a web page would otherwise keep in localStorage: a flat map of strings.
// The whole save is replaced on every write, so one limit on its serialized size bounds storage.
export const SAVE_MAX_BYTES = 48 * 1024;
export const SAVE_MAX_KEYS = 1000;
export const SAVE_MAX_KEY_LENGTH = 256;

const encoder = new TextEncoder();

// Returns {ok:true,data,json,bytes} or {ok:false,reason}. `data` is rebuilt from own string entries only,
// on an object without a prototype, so a key such as "__proto__" is stored as an ordinary key.
export function normalizeSave(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: 'shape' };
  const keys = Object.keys(value);
  if (keys.length > SAVE_MAX_KEYS) return { ok: false, reason: 'keys' };
  const data = Object.create(null);
  for (const key of keys) {
    if (key.length > SAVE_MAX_KEY_LENGTH) return { ok: false, reason: 'key' };
    const item = value[key];
    if (typeof item !== 'string') return { ok: false, reason: 'value' };
    data[key] = item;
  }
  const json = JSON.stringify(data), bytes = encoder.encode(json).length;
  if (bytes > SAVE_MAX_BYTES) return { ok: false, reason: 'size', bytes };
  return { ok: true, data, json, bytes, empty: keys.length === 0 };
}

// The save is written into the game document inside a <script>. JSON alone is not enough there:
// "</script>" or "<!--" inside a value would end or comment out the script.
export function inlineSaveLiteral(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'null';
  const safe = normalizeSave(data);
  if (!safe.ok || safe.empty) return 'null';
  return safe.json.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
