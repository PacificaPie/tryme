import {registerMessages} from './i18n.js';
// Shared by browser validation, AI output fitting and server publication limits.
import {COVER_MAX_BYTES} from './cover-limits.js';
export {COVER_MAX_BYTES};
export const COVER_UPLOAD_HINT='PNG、JPG 或 WebP，最大 4 MiB（4,194,304 字节）。';
export const COVER_SIZE_ERROR='封面不能超过 4 MiB（4,194,304 字节），请重新选择图片。';
registerMessages({
 [COVER_UPLOAD_HINT]:'PNG, JPG or WebP, up to 4 MiB (4,194,304 bytes).',
 [COVER_SIZE_ERROR]:'The cover exceeds 4 MiB (4,194,304 bytes). Choose another image.',
 '请选择 PNG、JPG 或 WebP 图片。':'Choose a PNG, JPG or WebP image.',
 '图片文件为空，请重新选择。':'The image is empty. Choose another image.',
});
export function coverFileError(file){
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type))return '请选择 PNG、JPG 或 WebP 图片。';
 if(!Number.isFinite(file.size)||file.size<=0)return '图片文件为空，请重新选择。';
 return file.size>COVER_MAX_BYTES?COVER_SIZE_ERROR:'';
}
