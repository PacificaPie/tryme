// A new work starts with a name taken from what was chosen: the HTML file's name, the folder's name, the GitHub
// repository's name, or the live page's title (read by the server, /api/imports/title). The name is ordinary text
// the creator can change. Once they have written their own, a later choice never replaces it.
export const NAME_MAX = 80;

// Names a project often has that say nothing about the work. These are left for the creator to name.
const GENERIC = new Set(['index', 'main', 'home', 'default', 'untitled', 'dist', 'build', 'out', 'public', 'www', 'src', '新建文件夹', 'new folder']);
const clean = value => {
  const name = Array.from(String(value || '').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim();
  return GENERIC.has(name.toLowerCase()) ? '' : name;
};

// `铸剑大师.html` → 铸剑大师. Only the extension goes; dashes and underscores are the creator's own.
export function nameFromFile(fileName) {
  const base = String(fileName || '').split(/[\\/]/).pop();
  return clean(base.replace(/\.html?$/i, ''));
}
export function nameFromFolder(folder) { return clean(folder); }

// github.com/owner/sword-master (or a file inside it) → sword-master.
export function nameFromGithub(address) {
  let url; try { url = new URL(String(address || '').trim()); } catch { return ''; }
  if (!['github.com', 'raw.githubusercontent.com'].includes(url.hostname)) return '';
  const repo = url.pathname.split('/').filter(Boolean)[1] || '';
  let name; try { name = decodeURIComponent(repo); } catch { return ''; }
  return clean(name.replace(/\.git$/i, ''));
}

// What the name field should become, or null to leave it. It follows each new choice while it is empty or still
// holds the last name we filled in; once the creator has typed their own, it is theirs.
export function nextName(current, filled, suggestion) {
  const now = String(current || ''), mine = now.trim() && now !== (filled || '');
  if (mine) return null;
  const next = clean(suggestion);
  return next === now ? null : next;
}
