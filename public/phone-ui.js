import {enableInstall, installButton, notePlayExit} from './phone-install.js';
import {mountPhoneGameTools} from './phone-game-tools.js';
import {library} from './pc-gallery.js';
import {phoneViewport} from './phone-viewport.js';
// Phone chrome is scoped to the current viewport, never inferred from the user agent.
export function mountPhone({ mountSaved, refreshReadOnly }) {
    const screen = phoneViewport();
    let dispose;
    function reset() {
        dispose?.();
        dispose = screen.matches ? installPhone(mountSaved) : null;
    }
    screen.addEventListener('change', () => {
        const rebuild = document.querySelector('.creator-home-hero, #notification-page');
        reset();
        if (rebuild)
            refreshReadOnly();
    });
    window.addEventListener('funtrack:localechange', reset);
    reset();
}
function installPhone(mountSaved) {
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    function listen(target, event, handler, capture = false) {
        target.addEventListener(event, handler, { capture, signal });
    }
    const routes = new Map();
    const tracked = new WeakSet();
    let restoreDetail, restoreGame;
    const $ = s => document.querySelector(s), html = document.documentElement;
    html.dataset.phone = '';
    enableInstall(signal);
    const icon = d => '<svg width="23" height="23" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
    const home = icon('M3 10 12 3l9 7v10H3z M9 20v-7h6v7'), studio = icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z');
    const en = html.lang.startsWith('en'), label = (a, b) => en ? b : a;
    document.body.insertAdjacentHTML('beforeend', `<button id="phone-find" aria-label="${label('搜索', 'Search')}">${icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6')}</button>
<nav id="dock"><a href="#/feed" aria-current="page">${home}${label('推荐', 'Home')}</a><a href="#${library}">${studio}${label('游戏库', 'Games')}</a><button aria-label="${label('新建', 'Create')}" class="phone-plus">${icon('M5 12h14M12 5v14')}</button><a href="#/notifications">${icon("M21 11a9 8 0 0 1-9 8H9l-5 2 1-5a9 8 0 1 1 16-5M8 11h.1M12 11h.1M16 11h.1")}${label("消息", "Inbox")}</a><button class="phone-me">${icon('M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0')}${label('我的', 'Me')}</button></nav>
<dialog id="phone-sheet" aria-label="${label('操作菜单','Actions')}"><button class="phone-handle" aria-label="${label('关闭', 'Close')}"></button><section></section></dialog>`);
    const shortcuts = document.createElement('nav');
    shortcuts.id = 'phone-shortcuts';
    shortcuts.setAttribute('aria-label',label('我的游戏','My games'));
    shortcuts.innerHTML = `<a href="#/feed?view=recent" aria-label="${label('最近玩过','Recently played')}">${icon('M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2')}</a>
      <a href="#/favorites" aria-label="${label('收藏','Saved')}">${icon('M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z')}</a>`;
    document.body.append(shortcuts);
    const sheet = $('#phone-sheet'), find = $('#phone-find');
    function show(sel) {
        const source = $(sel);
        if (!source) {
            $('#identity a')?.click();
            return;
        }
        const body = sheet.querySelector('section');
        body.replaceChildren(...Array.from(source.children, x => x.cloneNode(true)));
        body.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
        if (sel === '.account-options') {
            body.querySelectorAll('.account-group-label,.account-identity span:not(.account-avatar),[href="#/following"]').forEach(x => x.remove());
            body.querySelectorAll('.account-group').forEach(x => x.removeAttribute('aria-labelledby'));
            const icons = [home, icon('M12 3l3 6 6 1-4.5 5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z'), studio];
            body.querySelectorAll('.account-group a').forEach((a, i) => a.insertAdjacentHTML('afterbegin', icons[i] || ''));
        }
        sheet.showModal();
    }
    $('.phone-plus').onclick = () => show('.creation-options');
    sheet.onclick = e => { if (e.target === sheet || e.target.closest('a,button'))
        sheet.close(); };
    function search(open) {
        html.classList.toggle('finding', open);
        find.setAttribute('aria-expanded', String(open));
        if (open) $('#work-search').focus();
        else $('#work-search').blur();
    }
    find.setAttribute('aria-controls','work-search');
    const cancel = document.createElement('button');
    cancel.id = 'phone-cancel';
    cancel.textContent = label('取消','Cancel');
    document.body.append(cancel);
    find.onclick = () => {
        returnFromSearch = location.hash.startsWith('#/feed') ? location.hash : '#/feed';
        search(true);
    };
    cancel.onclick = () => {
        const input = $('#work-search');
        input.value = '';
        search(false);
        if (new URLSearchParams(location.hash.split('?')[1]).has('q')) location.replace(returnFromSearch);
        find.focus({preventScroll:true});
    };
    listen(document, 'keydown', e => { if (e.key === 'Escape' && html.classList.contains('finding')) {
        cancel.click();
    } });
    listen(window, 'hashchange', () => {
        if (!location.hash.startsWith('#/feed')) search(false);
        sheet.close();
    });
    let handleStart;
    listen(document, 'pointerdown', e => {
        handleStart = e.isPrimary && e.button === 0 && sheet.open && e.target.closest('.phone-handle') ? e.clientY : null;
    });
    listen(document, 'pointercancel', () => handleStart = null);
    listen(document, 'pointerup', e => {
        if (handleStart != null && e.clientY - handleStart > 36)
            sheet.close();
        handleStart = null;
    });
    function personalize() {
        const face = $('.account-trigger .account-avatar')?.cloneNode(true);
        if (face)
            face.classList.add('tiny');
        if (face)
            meButton.replaceChildren(face, label('我的', 'Me'));
        else
            meButton.innerHTML = icon('M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0') + label('我的', 'Me');
    }
    const identityWatcher = new MutationObserver(personalize);
    identityWatcher.observe($('#identity'), { childList: true, subtree: true });
    let returnFromSearch = '#/feed';
    const dock = $('#dock'), meButton = $('.phone-me'), homeLink = dock.querySelector('a'), gamesLink = dock.children[1];
    const selfLink = () => $('.account-options a[href^="#/author/"]')?.hash;
    let savedPanel, savedRoot, lastPersonalTab = 0, account;
    dock.setAttribute('aria-label', label('主导航', 'Main navigation'));
    let section = 'feed';
    personalize();
    function syncDock() {
        const [path, q] = location.hash.split('?'), params = new URLSearchParams(q);
        const key = (path === '' || path === '#/discover') ? 'feed' : path === selfLink() ? 'mine' : path === '#/following' ? 'following' : path === '#/notifications' && !params.has('work') && !params.has('from') ? 'notifications' : path === '#/feed' || path === '#/' ? 'feed' : '';
        const historyLink = shortcuts.firstElementChild;
        if (params.get('view') === 'recent' && !params.get('q')) historyLink.setAttribute('aria-current','page');
        else historyLink.removeAttribute('aria-current');
        if (key)
            section = key;
        else if (/^#\/(studio|cards|publish|published|favorites|welcome)(\/|$)/.test(path))
            section = 'mine';
        html.dataset.inner = key ? 'no' : 'yes';
        if (html.dataset.primary !== key)
            html.dataset.primary = key;
        for (const item of dock.children) {
            const browsing = section === 'feed' && !params.get('q') && params.get('view') !== 'recent';
            const libraryOpen = params.get('category') === 'game' || params.get('view') === 'all';
            const selected = item === meButton ? ['mine','following'].includes(section)
                : item === gamesLink ? browsing && libraryOpen
                : item === homeLink ? browsing && !libraryOpen : item.hash === '#/' + section;
            if (selected)
                item.setAttribute('aria-current', 'page');
            else
                item.removeAttribute('aria-current');
        }
    }
    dock.addEventListener('click', e => {
        if (e.target.closest('a,button') && !e.target.closest('.phone-plus'))
            search(false);
    });
    dock.addEventListener('click', e => {
        const active = e.target.closest('[aria-current]');
        if (active && html.dataset.inner === "no" && !(active === gamesLink && location.hash !== gamesLink.hash)) {
            e.preventDefault();
            if (active.hash === "#/notifications" && document.querySelector(".group-back"))
                document.querySelector(".group-back").click();
            else
                scrollTo(0, 0);
        }
    });
    function syncMine() {
        if (savedRoot && !savedRoot.isConnected) {
            savedPanel.dispose();
            savedRoot = savedPanel = null;
        }
        if (account !== selfLink()) {
            account = selfLink();
            lastPersonalTab = 0;
        }
        const hero = $('.creator-home-hero');
        const mine = !!hero?.querySelector('[data-edit-profile]') && location.hash.split('?')[0] === selfLink();
        html.classList.toggle('mine-mobile', mine);
        if (mine) {
            if (!hero.querySelector('.my-tools')) {
                const nav = document.createElement('nav');
                nav.className = 'my-tools';
                nav.innerHTML = '<a href="#/favorites">' + icon('M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z') + label('收藏', 'Saved') + '</a><a href="#/studio/works">' + studio + label('创作中心', 'Studio') + '</a><button aria-label="' + label('更多账号操作', 'More account options') + '">' + icon('M5 12h.1M12 12h.1M19 12h.1') + '</button>';
                nav.querySelector('button').onclick = () => { show('.account-options'); sheet.querySelectorAll('.account-group a:is([href^="#/author/"],[href="#/favorites"],[href="#/studio/works"])').forEach(a => a.remove()); };
                nav.firstElementChild.remove();
                const actions = hero.querySelector('.creator-home-actions');
                const entry = nav.querySelector('a');
                entry.className = 'studio-entry';
                entry.innerHTML = icon('M3 15V5h14M7 9h14v11H7zM11 13h6m-3 0v7') + label('创作中心', 'Studio');
                const edit = actions.querySelector('[data-edit-profile]');
                const stats = hero.querySelector('.creator-home-counts');
                edit.ariaLabel = edit.textContent;
                edit.textContent = label('编辑资料', 'Edit profile');
                stats.append(edit);
                actions.prepend(entry);
                const dust = document.createElement('span');
                dust.className = 'studio-dust';
                dust.ariaHidden = true;
                let dots = '';
                for (let x = 0; x < 34; x++)
                    for (let y = 0; y < 11; y++) {
                        const crest = 5 + 2.7 * Math.sin(x * .22) + .7 * Math.sin(x * .43);
                        const weight = Math.sin(x / 34 * Math.PI) * Math.exp(-Math.abs(y - crest) * .52);
                        if (weight > .055)
                            dots += '<circle cx="' + (x * 4 + 2) + '" cy="' + (y * 4 + 2) + '" r="' + (.45 + weight * .8) + '" opacity="' + (.09 + .7 * weight) + '"/>';
                    }
                dust.innerHTML = '<svg width="136" height="44" viewBox="0 0 136 44" fill="currentColor">' + dots + '</svg>';
                entry.append(dust);
                const install = installButton(label);
                install.className = 'install-home';
                install.insertAdjacentHTML('afterbegin', icon('M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'));
                nav.append(install);
                const share = actions.querySelector('[data-share-url]');
                const card = hero.querySelector('.creator-home-card-actions [data-share-url]');
                if (share) {
                    const url = location.origin + '/site' + selfLink();
                    const open = document.createElement('button');
                    open.type = 'button';
                    open.className = 'share-open';
                    open.innerHTML = icon('M4 18c2-6 6-9 12-9V4l6 7-6 7v-5c-5 0-9 2-12 5Z') + label('分享', 'Share');
                    open.setAttribute('aria-haspopup', 'dialog');
                    nav.append(open);
                    share.remove();
                    const modal = document.createElement('dialog');
                    modal.className = 'quick-send';
                    modal.ariaLabel = label('分享', 'Share');
                    hero.append(modal);
                    const user = hero.querySelector('h1').textContent;
                    function menu() {
                        modal.innerHTML = '<header><strong>' + label('分享', 'Share') + '</strong><button type="button" aria-label="' + label('关闭', 'Close') + '">' + icon('M6 6l12 12M6 18 18 6') + '</button></header>';
                        modal.querySelector('header button').onclick = () => modal.close();
                        for (const isCard of (card ? [true, false] : [false])) {
                            const dest = isCard ? card.dataset.shareUrl : url;
                            const title = isCard ? card.dataset.shareTitle : user;
                            const row = document.createElement('div');
                            row.className = 'share-row';
                            const name = isCard ? label('分享名片', 'Share card') : label('分享个人主页', 'Share profile');
                            const send = document.createElement('button');
                            send.type = 'button';
                            send.className = isCard ? 'send-card' : 'send-page';
                            send.innerHTML = icon(isCard ? 'M2 5h20v14H2zM11 11a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 16q3-4 6 0M15 10h4m-4 4h3' : 'M17 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0M3 21a9 7 0 0 1 18 0') + name;
                            const more = document.createElement('button');
                            more.type = 'button';
                            more.className = 'extras';
                            more.ariaLabel = name + label('，更多分享方式', ', more sharing options');
                            more.textContent = label('更多', 'More');
                            const options = async () => {
                                if (isCard) {
                                    modal.close();
                                    card.click();
                                    return;
                                }
                                modal.innerHTML = '<header><button aria-label="' + label('返回', 'Back') + '">' + icon('M15 5l-7 7 7 7') + '</button><strong>' + name + '</strong></header><div class="page-qr"></div><button class="copy-page">' + label('复制主页链接', 'Copy profile link') + '</button>';
                                modal.querySelector('header button').onclick = () => { menu(); modal.querySelector('.send-page').focus(); };
                                const copy = modal.querySelector('.copy-page');
                                copy.focus();
                                copy.onclick = async () => {
                                    try {
                                        await navigator.clipboard.writeText(dest);
                                        copy.textContent = label('链接已复制', 'Copied');
                                    }
                                    catch {
                                        const field = document.createElement('input');
                                        field.readOnly = true;
                                        field.value = dest;
                                        field.ariaLabel = name;
                                        copy.replaceWith(field);
                                        field.select();
                                    }
                                };
                                const box = modal.querySelector('.page-qr');
                                try {
                                    const { qrMatrix, drawQR } = await import('/card-export.js');
                                    const canvas = document.createElement('canvas');
                                    canvas.width = canvas.height = 240;
                                    canvas.ariaLabel = label('扫码查看主页', 'Scan to open profile');
                                    drawQR(canvas.getContext('2d'), qrMatrix(dest), 0, 0, 240);
                                    box.append(canvas);
                                }
                                catch {
                                    box.remove();
                                }
                            };
                            more.onclick = options;
                            send.onclick = async () => {
                                if (!navigator.share)
                                    return options();
                                try {
                                    await navigator.share({ title, url: dest });
                                    modal.close();
                                }
                                catch (e) {
                                    if (e.name !== 'AbortError')
                                        options();
                                }
                            };
                            row.append(send);
                            if (navigator.share)
                                row.append(more);
                            modal.append(row);
                        }
                    }
                    open.onclick = () => { menu(); modal.showModal(); };
                    modal.onclick = e => { if (e.target === modal && e.clientY < modal.getBoundingClientRect().top)
                        modal.close(); };
                }
                hero.prepend(nav);
                const tabs = document.createElement('div');
                tabs.className = 'mine-tabs';
                tabs.innerHTML = '<button aria-pressed="true">' + label('游戏', 'Games') + '</button><button aria-pressed="false">' + label('收藏', 'Saved') + '</button>';
                const saved = document.createElement('section');
                saved.className = 'mine-saved';
                saved.hidden = true;
                if (hero.querySelector('.creator-home-card'))
                    tabs.insertAdjacentHTML('beforeend', '<button aria-pressed="false">' + label('名片', 'Card') + '</button>');
                hero.querySelector('.creator-home-identity').after(tabs);
                hero.after(saved);
                tabs.onclick = e => {
                    if (!e.target.matches('button'))
                        return;
                    lastPersonalTab = [...tabs.children].indexOf(e.target);
                    const on = e.target === tabs.children[1];
                    hero.parentNode.classList.toggle('card-only', e.target === tabs.children[2]);
                    for (const b of tabs.children)
                        b.ariaPressed = String(b === e.target);
                    hero.parentNode.classList.toggle('saved-only', on);
                    saved.hidden = !on;
                    if (on && savedRoot !== saved) {
                        savedPanel = mountSaved(saved);
                        savedRoot = saved;
                    }
                    window.dispatchEvent(new Event('resize'));
                };
                if (lastPersonalTab)
                    tabs.children[lastPersonalTab]?.click();
            }
        }
        syncDock();
    }
    meButton.onclick = () => {
        if (html.classList.contains('mine-mobile'))
            scrollTo(0, 0);
        else
            ($('.account-options a[href^="#/author/"]') || $('#identity a'))?.click();
    };
    function particles(key) {
        const shape = new Path2D({
            like: 'M30 45C25 41 9 30 9 19A11 11 0 0 1 30 14A11 11 0 0 1 51 19C51 30 36 41 30 45Z',
            follow: 'M34 16a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 43a17 14 0 0 1 34 0ZM45 11h5v6h6v5h-6v6h-5v-6h-6v-5h6Z',
            comment: 'M8 18Q8 9 17 9H43Q52 9 52 18V31Q52 39 43 39H29L16 46V39Q8 39 8 31Z M17 19h26v4H17Z M17 28h17v4H17Z'
        }[key]);
        const canvas = document.createElement('canvas');
        canvas.width = 180;
        canvas.height = 156;
        canvas.ariaHidden = true;
        const ctx = canvas.getContext('2d'), points = [];
        if (!ctx)
            return canvas;
        for (let y = 1; y < 52; y += 2.6)
            for (let x = 1; x < 60; x += 2.6) {
                const inside = ctx.isPointInPath(shape, x, y, 'evenodd');
                const phase = Math.sin(x * 173 + y * 92) * 17;
                if (inside || phase > 16.7)
                    points.push([x, y, inside, phase]);
            }
        ctx.scale(3, 3);
        const still = matchMedia('(prefers-reduced-motion: reduce)');
        let last = -100;
        function draw(time) {
            if (time - last >= 60) {
                last = time;
                ctx.clearRect(0, 0, 60, 52);
                for (const [x, y, inside, p] of points) {
                    const wave = Math.sin(time / 820 + x * .13 - y * .08);
                    ctx.fillStyle = inside ? '#f5f3ed' : '#d9d5ca';
                    ctx.globalAlpha = inside ? .81 + .15 * wave + .04 * Math.sin(p) : .25 + .2 * wave;
                    ctx.beginPath();
                    ctx.arc(x + (inside ? 0 : Math.sin(p + time / 800) * 2), y + (inside ? .45 : 2) * wave, inside ? 1 + .16 * wave : .73, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            if (!still.matches && canvas.isConnected)
                requestAnimationFrame(draw);
        }
        requestAnimationFrame(draw);
        return canvas;
    }
    const icons = { like: ['收到的赞', 'Likes'], follow: ['新增粉丝', 'Followers'], comment: ['评论和回复', 'Comments'] };
    const svg = p => '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65" fill="none"><path d="' + p + '"/></svg>';
    let last;
    function inbox() {
        const root = document.querySelector('[data-primary=notifications] #notification-page');
        const filters = root?.querySelector('.notification-filters');
        if (!filters || filters.dataset.ready)
            return;
        filters.dataset.ready = '1';
        const t = (a, b) => document.documentElement.lang.startsWith('en') ? b : a;
        const kind = filters.querySelector('[aria-pressed=true]')?.dataset.notificationFilter;
        const head = root.querySelector('h1');
        const refresh = filters.querySelector('[data-notification-refresh]');
        if (!refresh || !head)
            return;
        refresh.innerHTML = svg('M20 10a8 8 0 1 0 0 5M20 4v6h-6');
        root.dataset.group = kind;
        if (Object.hasOwn(icons, kind)) {
            head.textContent = t(...icons[kind]);
            root.querySelector('.notification-mark')?.remove();
            const back = document.createElement('a');
            back.className = 'group-back';
            back.href = '#/notifications';
            back.ariaLabel = t('返回消息', 'Back to messages');
            back.innerHTML = svg('M15 5l-7 7 7 7');
            back.onclick = e => { e.preventDefault(); if (last === location.hash)
                history.back();
            else
                location.replace('#/notifications'); last = null; };
            head.before(back);
            head.after(refresh);
            filters.remove();
        }
        else {
            head.textContent = t('消息', 'Messages');
            const links = [];
            for (const [key, [cn, eng, path]] of Object.entries(icons)) {
                const dot = filters.querySelector('[data-notification-filter=' + key + '] .notification-tab-dot');
                const link = document.createElement('a');
                link.href = '#/notifications?filter=' + key;
                link.dataset.kind = key;
                const glyph = document.createElement('span');
                glyph.className = 'dust-symbol';
                glyph.append(particles(key));
                link.append(glyph, t(cn, eng));
                if (dot) {
                    link.firstChild.append(dot);
                    link.ariaLabel = t(cn + '，有未读', eng + ', unread');
                }
                link.onclick = () => { last = link.hash; };
                links.push(link);
            }
            const tools = document.createElement('div');
            tools.className = 'inbox-tools';
            tools.textContent = t('最近互动', 'Activity');
            tools.append(refresh);
            filters.replaceChildren(...links, tools);
        }
        for (const el of root.querySelectorAll('time')) {
            const d = new Date(el.dateTime);
            if (!Number.isFinite(+d))
                continue;
            el.title = el.textContent;
            el.textContent = new Intl.DateTimeFormat(document.documentElement.lang, d.toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { month: 'numeric', day: 'numeric' }).format(d);
        }
    }
    const decorate = () => {
        const img = document.querySelector('.work-page .work-media:is([data-work-category=game],[data-work-category=website]) .detail-cover img');
        if (img && img.getAttribute('src') && !img.dataset.phone) {
            const src = new URL(img.src, location.href);
            const original = src.href;
            img.dataset.original = original;
            img.dataset.phone = '1';
            src.searchParams.set('aspect', 'portrait');
            const frame = img.parentElement;
            function adapt() {
                if (!img.isConnected || !img.naturalWidth)
                    return;
                const wide = img.naturalWidth > img.naturalHeight;
                frame.classList.toggle('wide-source', wide);
                frame.style.setProperty('--ratio',img.naturalWidth + '/' + img.naturalHeight);
                frame.style.setProperty('--art', 'url(' + JSON.stringify(img.src) + ')');
            }
            img.onload = adapt;
            img.onerror = () => { img.onerror = null; img.src = original; };
            img.src = src.href;
            if (img.complete)
                adapt();
        }
        const stats = document.querySelector('.card-view>.account-counts');
        if (stats) {
            const group = document.createElement('details');
            group.className = 'phone-stats';
            const label = document.createElement('summary');
            label.textContent = stats.querySelector('h2').textContent;
            stats.before(group);
            group.append(label, stats);
        }
    };
    const lang = (zh, en) => document.documentElement.lang.startsWith('en') ? en : zh;
    const playLabel = page => page.querySelector('.desktop-hint') ? lang('仍要试玩','Try anyway') : lang('立即试玩','Play');
    function mobileWork() {
        const path = location.hash.split('?')[0];
        const page = document.querySelector('.work-page');
        const q = new URLSearchParams(location.hash.split('?')[1]);
        const management = ['#/studio', '#/studio/works', '#/studio/data', '#/cards'].includes(path) && !!document.querySelector('.creator-workspace-header') && !q.has('work');
        const principal = management || !path || path === '#/discover' || ['#/feed', '#/', '#/following'].includes(path) || (path === '#/notifications' && !q.has('work') && !q.has('from') && !q.has('filter')) || (path === document.querySelector('.account-options a[href^="#/author/"]')?.hash);
        document.documentElement.dataset.dockMode = principal ? 'primary' : 'deep';
        document.documentElement.classList.toggle('phone-publish', path === '#/publish' || path.startsWith('#/published/'));
        const title = page?.querySelector('.share-dialog #share-title');
        if (page && title && !title.dataset.personal) {
            title.dataset.personal = '1';
            title.textContent = lang('分享给朋友', 'Share with friends');
        }
        const bar = page?.querySelector('.detail-social');
        if (!bar || bar.dataset.mobile || !page.querySelector('#discussion') || !bar.querySelector('.discussion-jump'))
            return;
        restoreDetail?.();
        // Reverse moves without replacing the live player, comment editor or their handlers.
        const undo = [];
        restoreDetail = () => { while (undo.length)
            undo.pop()(); };
        function remember(node) {
            if (!node)
                return;
            const place = document.createComment('desktop');
            node.before(place);
            undo.push(() => place.replaceWith(node));
        }
        undo.push(() => { delete bar.dataset.mobile; });
        bar.dataset.mobile = '1';
        const share = bar.querySelector('[data-share-url]');
        remember(share);
        if (share)
            bar.append(share);
        const jump = bar.querySelector('.discussion-jump');
        const type = document.createElement('button');
        type.className = 'quick-comment';
        type.textContent = lang('说点什么…', 'Add a comment…');
        bar.prepend(type);
        undo.push(() => type.remove());
        const launch = page.querySelector('.work-launch .play-launch');
        const media = page.querySelector('.work-media[data-work-category="game"]');
        if (launch && media && !launch.closest('.work-launch[hidden]')) {
            const stage = document.createElement('div');
            stage.className = 'phone-stage';
            const launchBox = launch.closest('.work-launch'), originalLabel = [...launch.childNodes];
            remember(launchBox);
            media.before(stage);
            // Moving a live iframe via append restarts the game. Older engines leave it in place until exit.
            if (stage.isConnected && stage.moveBefore)
                stage.moveBefore(media, null);
            else if (!media.querySelector('iframe'))
                stage.append(media);
            const heading = page.querySelector('.work-summary h1');
            const titleRow = document.createElement('div');
            titleRow.className = 'phone-game-title';
            heading.before(titleRow);
            titleRow.append(heading,launchBox);
            undo.push(() => titleRow.replaceWith(heading));
            undo.push(() => {
                if (stage.contains(media)) {
                    if (stage.isConnected && stage.parentNode?.moveBefore)
                        stage.parentNode.moveBefore(media, stage);
                    else if (stage.isConnected && media.querySelector('iframe')) {
                        stage.style.display = 'contents';
                        const afterGame = new MutationObserver(() => {
                            if (media.querySelector('iframe'))
                                return;
                            afterGame.disconnect();
                            stage.replaceWith(media);
                        });
                        afterGame.observe(media, { childList: true, subtree: true });
                    }
                    else
                        stage.replaceWith(media);
                }
                if (!stage.contains(media))
                    stage.remove();
                launch.classList.remove('phone-start');
                if (!launch.disabled) launch.replaceChildren(...originalLabel);
            });
            launch.classList.add('phone-start');
            if (!['both','mobile'].includes(media.dataset.devices)) {
                const hint = document.createElement('span');
                hint.className = 'desktop-hint';
                hint.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/></svg>' + (media.dataset.devices === 'desktop' ? lang('仅适配电脑', 'Desktop only') : lang('未标注手机支持', 'Mobile support unknown'));
                stage.append(hint);
            }
            if (!launch.disabled) launch.textContent = playLabel(page);
            const rememberCover = () => {
                // A landscape poster fits above the interaction bar. Restore its back button too.
                page.dataset.playScroll = String(innerWidth > innerHeight ? 0 : scrollY);
                const cover = media.querySelector('.detail-cover img');
                if (cover?.naturalWidth && !matchMedia('(prefers-reduced-motion: reduce)').matches)
                    page.launchCover = { src: cover.currentSrc, bounds: cover.getBoundingClientRect() };
            };
            launch.addEventListener('click', rememberCover, true);
            undo.push(() => launch.removeEventListener('click', rememberCover, true));
        }
        const summary = page.querySelector('.work-summary'), meta = summary.querySelector('.work-metadata');
        if (meta) {
            const [kind, version, date] = meta.querySelectorAll('dd');
            const author = summary.querySelector('.detail-author');
            const line = document.createElement('div');
            line.className = 'author-line';
            const desc = summary.querySelector('.work-description');
            (desc || summary.querySelector('.phone-game-title,h1')).after(line);
            remember(author);
            if (author)
                line.append(author);
            if (date) {
                const stamp = document.createElement('span');
                stamp.textContent = date.textContent;
                line.append(stamp);
            }
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'about-work';
            more.ariaLabel = lang(media ? '游戏信息' : '更多选项', 'More options');
            more.setAttribute('aria-haspopup', 'dialog');
            more.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
            line.append(more);
            const panel = document.createElement('dialog');
            panel.className = 'note-options';
            panel.ariaLabel = more.ariaLabel;
            const heading = document.createElement('strong');
            heading.textContent = summary.querySelector('h1').textContent;
            const details = document.createElement('p');
            details.textContent = [kind, version, date].filter(Boolean).map(n => n.textContent).join(' · ');
            panel.append(heading, details);
            for (const item of meta.querySelectorAll('.work-origin,.owner-work-actions')) {
                remember(item);
                panel.append(item);
            }
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.textContent = lang('关闭', 'Close');
            panel.append(cancel);
            panel.onclick = e => { if (e.target.closest('a,button') || e.target === panel && e.clientY < panel.getBoundingClientRect().top)
                panel.close(); };
            more.onclick = () => panel.showModal();
            meta.replaceWith(panel);
            undo.push(() => { panel.replaceWith(meta); line.remove(); });
        }
        const d = document.createElement('dialog');
        d.className = 'chat-drawer';
        d.ariaLabel = lang('评论', 'Comments');
        d.innerHTML = '<button class="close-chat" type="button" aria-label="' + lang('关闭', 'Close') + '">×</button>';
        page.append(d);
        const discussion = page.querySelector('#discussion');
        const anchor = document.createComment('discussion');
        discussion.before(anchor);
        const open = focus => {
            if (!d.open) {
                d.append(discussion);
                d.showModal();
            }
            if (focus)
                discussion.querySelector('textarea')?.focus();
        };
        d.querySelector('button').onclick = () => d.close();
        d.addEventListener('close', () => { if (anchor.isConnected)
            anchor.after(discussion); });
        d.onclick = e => { if (e.target === d && e.clientY < d.getBoundingClientRect().top)
            d.close(); };
        type.onclick = () => open(true);
        const intercept = e => { e.stopImmediatePropagation(); open(false); };
        jump.addEventListener('click', intercept, true);
        undo.push(() => { jump.removeEventListener('click', intercept, true); anchor.replaceWith(discussion); d.remove(); });
        const total = discussion.querySelector('#discussion-count');
        if (total) {
            const update = () => jump.querySelector('span').textContent = total.textContent || '0';
            const count = jump.querySelector('span'), text = count.textContent;
            update();
            const counts = new MutationObserver(update);
            counts.observe(total, { childList: true });
            undo.push(() => { counts.disconnect(); count.textContent = text; });
        }
    }
    listen(document, 'click', e => {
        const shell = e.target.closest('#exit-game')?.closest('.play-immersive');
        if (shell?.dataset.gameStatus === 'ready') notePlayExit(label, shell.closest('.work-page'), signal);
        if (e.target.closest('.phone-start')) document.querySelector('.install-note')?.remove();
    }, true);
    let current;
    const prepare = () => {
        const shell = document.querySelector('.work-page .game-shell:has(#exit-game)');
        if (current === shell)
            return;
        const prev = current;
        current = shell;
        restoreGame?.();
        restoreGame = null;
        if (!shell) {
            if (prev) {
                const launch = document.querySelector('.work-page .phone-start');
                if (launch && !launch.disabled) launch.textContent = playLabel(launch.closest('.work-page'));
            }
            if (prev)
                requestAnimationFrame(() => {
                    const p = document.querySelector('.work-page[data-play-scroll]');
                    if (p) {
                        scrollTo({ top: innerWidth > innerHeight ? 0 : +p.dataset.playScroll, behavior: 'instant' });
                        p.querySelector('.phone-start')?.focus({ preventScroll: true });
                        delete p.dataset.playScroll;
                    }
                });
            return;
        }
        const page = shell.closest('.work-page'), snapshot = page.launchCover;
        delete page.launchCover;
        if (snapshot) {
            const veil = new Image();
            veil.alt = '';
            veil.className = 'launch-veil';
            veil.src = snapshot.src;
            shell.append(veil);
            const r = veil.getBoundingClientRect(), b = snapshot.bounds;
            veil.animate([{ transform: 'translate(' + (b.left - r.left) + 'px,' + (b.top - r.top) + 'px) scale(' + b.width / r.width + ',' + b.height / r.height + ')' }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
            const watch = new MutationObserver(finish);
            function finish() {
                if (shell.isConnected && shell.dataset.gameStatus === 'loading')
                    return;
                watch.disconnect();
                clearTimeout(limit);
                if (shell.dataset.gameStatus === 'ready')
                    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' }).onfinish = () => veil.remove();
                else
                    veil.remove();
            }
            const limit = setTimeout(() => { watch.disconnect(); veil.remove(); }, 650);
            watch.observe(shell, { attributes: true, attributeFilter: ['data-game-status'] });
            finish();
        }
        restoreGame = mountPhoneGameTools(shell, lang);
    };
    function setOrigin() {
        const path = location.hash, origin = routes.get(path);
        if (!origin)
            return;
        const a = path === '#/publish' ? document.querySelector('.creator-workspace-body .back[href="#/studio/works"]') : document.querySelector('.card-view-top .back[href="#/cards"]');
        if (a) {
            a.href = origin;
            a.setAttribute('aria-label', document.documentElement.lang.startsWith('en') ? 'Back' : '返回上一页');
        }
    }
    listen(document, 'click', e => {
        const link = e.target.closest('a');
        if (!link?.hash || e.ctrlKey || e.metaKey || e.shiftKey)
            return;
        if (link.matches('#phone-sheet a[href="#/publish"],.creator-card-stage') && link.hash && location.hash.startsWith('#/'))
            routes.set(link.hash, location.hash);
        else if (link.hash === '#/publish' || link.closest('.creator-workspace') && link.hash.startsWith('#/card/'))
            routes.delete(link.hash);
    }, true);
    function updateWall() {
        for (const t of document.querySelectorAll('.creator-home-works .feed-grid .work-tile,.favorites-grid .work-tile')) {
            if (tracked.has(t))
                continue;
            tracked.add(t);
            const frame = t.querySelector('.cover'), img = frame?.querySelector('img');
            if (img) {
                const ratio = () => { if (img.naturalWidth)
                    frame.style.aspectRatio = img.naturalWidth + '/' + img.naturalHeight; };
                if (img.complete)
                    ratio();
                else
                    img.addEventListener('load', ratio, { once: true });
            }
            if (frame && t.dataset.kind === 'game' && !['both','mobile'].includes(t.dataset.screen) && !frame.querySelector('.pc-mark')) {
                const label = t.dataset.screen === 'desktop' ? lang('仅支持电脑','Desktop only') : lang('未标注手机支持','Mobile support unknown');
                const tag = document.createElement('span');
                tag.className = 'pc-mark';
                tag.title = label;
                tag.ariaHidden = true;
                tag.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v4m-5 0h10"/></svg>';
                frame.append(tag);
                const a = t.querySelector('.work-entry');
                if (!a) continue;
                a.dataset.originalLabel = a.ariaLabel;
                a.ariaLabel += ' · ' + label;
            }
        }
    }
    // Route changes and async fragments (notifications, game player) replace their own DOM.
    function update() {
        syncMine();
        inbox();
        decorate();
        mobileWork();
        prepare();
        setOrigin();
        updateWall();
    }
    const observer = new MutationObserver(update);
    observer.observe($('#main'), { childList: true, subtree: true });
    listen(window, 'hashchange', update);
    update();
    return () => {
        lifecycle.abort();
        document.querySelector('.install-guide')?.remove();
        document.querySelector('.install-home')?.remove();
        observer.disconnect();
        identityWatcher.disconnect();
        savedPanel?.dispose();
        restoreDetail?.();
        restoreGame?.();
        const cover = document.querySelector('.detail-cover img[data-original]');
        if (cover) {
            cover.parentElement.classList.remove('wide-source');
            cover.parentElement.style.removeProperty('--art');
            cover.parentElement.style.removeProperty('--ratio');
            cover.onload = cover.onerror = null;
            cover.src = cover.dataset.original;
            delete cover.dataset.phone;
            delete cover.dataset.original;
        }
        for (const el of document.querySelectorAll('.phone-stats'))
            el.replaceWith(...el.querySelectorAll('.account-counts'));
        for (const el of document.querySelectorAll('.pc-mark')) {
            const a = el.closest('a');
            if (a)
                a.ariaLabel = a.dataset.originalLabel;
            el.remove();
        }
        for (const el of [dock, find, sheet, shortcuts, cancel])
            el.remove();
        html.classList.remove('finding', 'mine-mobile', 'phone-publish');
        for (const key of ['phone', 'dockMode', 'primary', 'inner'])
            delete html.dataset[key];
    };
}
