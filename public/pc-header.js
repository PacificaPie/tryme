// DOM-only so the same controls can be mounted by either desktop shell.
// Labels, destinations and authorized account actions come from the host.
const glyphs = {
  down: 'm5 9 7 7 7-7', right: 'm9 5 7 7-7 7', plus: 'M5 12h14M12 5v14',
  people: 'M3 9a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0M1 20a7 7 0 0 1 13 0M15 5a4.5 4.5 0 0 1 0 8.5M17 15a7 7 0 0 1 6 5',
  bookmark: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z',
  pen: 'm3 21 3-12 8-3 4 4-3 8Zm0 0 7-7M13 5l3-3 6 6-3 3ZM10 13a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M12 6Q6 3 2 5v14q4-2 10 1 6-3 10-1V5q-4-2-10 1v14',
  phone: 'M7 2h10q1 0 1 1v18q0 1-1 1H7q-1 0-1-1V3q0-1 1-1M11 19h2',
  exit: 'M11 3H4v18h7M9 12h12m-5-5 5 5-5 5',
  external: 'M6 18 18 6M6 6h12v12'
};
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('viewBox','0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',glyphs[key]);
  svg.append(path);
  return svg;
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function pcNavigation(nav, items, onCurrent) {
  nav.classList.add('pc-nav');
  nav.replaceChildren(...items.map(({label,href,current}) => {
    const link = element('a',current ? 'current' : '',label);
    link.href = href;
    if (current) {
      link.setAttribute('aria-current','page');
      if (onCurrent) link.addEventListener('click',onCurrent);
    }
    return link;
  }));
}

export function pcPublish(link, href, label) {
  link.classList.add('publish','pc-publish');
  link.href = href;
  link.setAttribute('aria-label',label);
  link.replaceChildren(icon('plus'),label);
}

// The caller supplies existing anchors, including their targets and sign-out URL.
// Never infer access to operations, onboarding or account settings from profile data.
let sequence = 0;
export function accountActions({following,saved,studio,operations,welcome,phone}) {
  return [
    {link:following,glyph:'people'},
    {link:saved,glyph:'bookmark'},
    {link:studio,glyph:'pen'},
    {link:operations,glyph:'grid'},
    {link:welcome,glyph:'book'},
    {link:phone,glyph:'phone'}
  ].filter(action => action.link);
}

export function mountPcAccount(root, {name, label, portrait, profile, links, exit, art, triggerButton, onShow}) {
  root.classList.add('account','pc-account');
  const button = triggerButton || element('button','avatar');
  button.type = 'button';
  button.setAttribute('aria-label',label);
  button.setAttribute('aria-expanded','false');
  const nickname = element('span','pc-nickname',name);
  nickname.dir = 'auto';
  portrait.classList.add('pc-portrait');
  portrait.setAttribute('aria-hidden','true');
  button.replaceChildren(portrait,nickname,icon('down'));
  root.replaceChildren(button);

  const panel = element('div','accountLinks');
  panel.id = 'pc-account-' + ++sequence;
  profile.className = 'accountIdentity';
  profile.setAttribute('aria-label',profile.textContent);
  const caption = element('small','',profile.textContent);
  caption.append(icon('right'));
  const title = element('strong','',name);
  title.dir = 'auto';
  const identity = element('div','accountName');
  identity.append(title,caption);
  const photo = portrait.cloneNode(true);
  photo.className = 'identityPhoto';
  profile.replaceChildren(art || element('div','accountArt'),photo,identity);
  const group = element('div','accountGroup');
  for (const {link, glyph} of accountActions(links)) {
    if (glyph === 'bookmark') link.classList.add('accountSaved');
    link.prepend(icon(glyph));
    if (link.target === '_blank') {
      const mark = icon('external');
      mark.classList.add('externalLink');
      link.append(mark);
    }
    group.append(link);
  }
  panel.append(profile,group);
  if (exit) {
    const last = element('div','accountGroup accountExit');
    exit.prepend(icon('exit'));
    last.append(exit);
    panel.append(last);
  }

  let listeners;
  function close() {
    listeners?.abort();
    listeners = null;
    button.setAttribute('aria-expanded','false');
    button.removeAttribute('aria-controls');
    panel.remove();
  }
  function open() {
    if (listeners) return;
    listeners = new AbortController();
    const {signal} = listeners;
    root.append(panel);
    onShow?.(profile.firstElementChild,signal);
    button.setAttribute('aria-expanded','true');
    button.setAttribute('aria-controls',panel.id);
    const outside = event => { if (!root.contains(event.target)) close(); };
    document.addEventListener('pointerdown',outside,{capture:true,signal});
    document.addEventListener('focusin',outside,{capture:true,signal});
    window.addEventListener('blur',() => {
      if (document.activeElement?.tagName === 'IFRAME') close();
    },{signal});
  }
  function keyboard(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && listeners) {
      event.preventDefault();
      close();
      button.focus({preventScroll:true});
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    open();
    const links = [...panel.querySelectorAll('a')].filter(a => a.getClientRects().length);
    const i = links.indexOf(document.activeElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    links[i < 0 ? (delta > 0 ? 0 : links.length - 1) : (i + delta + links.length) % links.length]?.focus();
  }
  root.addEventListener('keydown',keyboard);
  function toggle(event) {
    if (!event.detail) button.focus({preventScroll:true});
    if (listeners) close();
    else open();
  }
  button.addEventListener('click',toggle);
  panel.addEventListener('click',event => { if (event.target.closest('a')) close(); });
  return () => {
    close();
    root.removeEventListener('keydown',keyboard);
    button.removeEventListener('click',toggle);
    root.classList.remove('account','pc-account');
    button.remove();
  };
}

// Retain the native account's URL encoding, permissions, avatar validation
// and session actions. Keep a stable focus target when the same account refreshes.
export function enhancePcAccount(root, name, previousTrigger, onShow) {
  const trigger = root.querySelector('.account-trigger');
  const find = selector => root.querySelector(selector);
  const id = trigger.dataset.accountId;
  const triggerButton = previousTrigger?.tagName === 'BUTTON' && previousTrigger.dataset.accountId === id
    ? previousTrigger : element('button','avatar account-trigger');
  triggerButton.dataset.accountId = id;
  return mountPcAccount(root, {
    triggerButton, onShow, label:trigger.getAttribute('aria-label'), name,
    portrait:trigger.querySelector('.account-avatar').firstElementChild,
    profile:find('a[href^="#/author/"]'),
    links:{
      following:find('a[href="#/following"]'),
      saved:find('a[href="#/favorites"]'),
      studio:find('a[href="#/studio/works"]'),
      operations:find('a[href="/operations.html"]'),
      welcome:find('a[href="#/welcome"]'),
      phone:find('a[href^="/auth/sign-in.html?method=bind"]')
    },
    exit:find('.account-session:last-child a')
  });
}
