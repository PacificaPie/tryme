// The QR printed on the creator card at the end of the opening film lives in
// public/opening/card/qr.js as plain rows, because the film is a classic script
// with no module loader. This regenerates that file when the site address changes:
//
//   node scripts/opening-qr.mjs https://trymecard.com
//
// Level Q gives a short site address the 29-module grid the card was laid out for.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import qrcode from 'qrcode-generator';

export const OPENING_QR_FILE = 'public/opening/card/qr.js';

export function openingQR(address) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password || !/^[\x21-\x7e]+$/.test(address)) throw new Error('The opening QR needs a plain https address.');
  const qr = qrcode(0, 'Q');
  qr.addData(address, 'Byte'); qr.make();
  const n = qr.getModuleCount();
  return { url: address, n, rows: Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => qr.isDark(y, x) ? '1' : '0').join('')) };
}

export function openingQRSource({ url, n, rows }) {
  return `/* 名片上的二维码：扫出来是这个网址。由 scripts/opening-qr.mjs 生成，换网址就重新生成 */
(function(){var LC=window.LC=window.LC||{};
LC.QR={url:'${url}',n:${n},rows:[
${rows.map(row => `'${row}',`).join('\n')}
]};})();
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const address = process.argv[2];
  if (!address) { console.error('Usage: node scripts/opening-qr.mjs https://trymecard.com'); process.exit(1); }
  const qr = openingQR(address);
  await writeFile(OPENING_QR_FILE, openingQRSource(qr));
  console.log(`Wrote ${OPENING_QR_FILE}: ${qr.n}×${qr.n} modules for ${qr.url}`);
}
