// Shared binary limits for initial uploads, version updates and imported HTML.
export const HTML_MAX_BYTES = 16 * 1024 * 1024;
import { COVER_MAX_BYTES } from '../../public/cover-limits.js';
export { COVER_MAX_BYTES };
export { NAME_MAX, DESC_MAX } from '../../public/publication-fields.js';
export const MULTIPART_OVERHEAD_BYTES = 128 * 1024;
export const PUBLICATION_MAX_BYTES = HTML_MAX_BYTES + COVER_MAX_BYTES + MULTIPART_OVERHEAD_BYTES;
