// The Press: the Use side (play a round, the ledger, Home with your page and the courses). Loaded by index.html, which hands over its helpers (UseApp.init).
// The golf rules live in golf.js (window.Golf); the database checks everything again, so nothing here is trusted on its own.
// Everything a member typed is escaped (esc) before it goes into the page.
(function () {
  'use strict';
  let B, sb, esc, icon, toast, toastFail, go, $, G;
  const U = { members: null, courses: null, cur: null, hole: {}, draft: null, live: null, liveId: null, poll: 0, flushing: false, scanning: false, missing: false };
  const QKEY = 'press.scoreq'; // scores waiting for signal (index.html carries over the old 'bdg.scoreq' before this runs)

  // ---------------------------------------------------------------- small helpers
  const fmtIndex = (x) => (x === null || x === undefined || x === '' ? '–' : Number(x) < 0 ? '+' + Math.abs(Number(x)).toFixed(1) : Number(x).toFixed(1));
  const fmtCH = (n) => (n === null || n === undefined ? '–' : n < 0 ? '+' + Math.abs(n) : String(n));
  const money = (x) => { const v = Math.abs(Number(x) || 0); return '$' + (Number.isInteger(v) ? String(v) : v.toFixed(2)); };
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const dateText = (s) => { try { return new Date(s + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); } catch (_) { return s; } };
  const nameOf = (id) => (U.members || []).find((m) => m.id === id)?.name || 'Someone';
  const first = (id) => nameOf(id).split(/\s+/)[0];
  const me = () => B.uid();
  const isMissing = (e) => !!e && (/42P01|PGRST20[05]/.test(e.code || '') || /does not exist|Could not find the (table|function)/i.test(e.message || ''));
  const ok = (r) => { if (r.error) throw r.error; return r.data; };
  const rpc = async (fn, args) => ok(await sb.rpc(fn, args));
  const holesOf = (course, round) => { const hs = G.holesInPlay(course.holes || [], round ? round.holes_played : course.holes.length, round ? round.start_hole : 1); return round ? G.roundHoles(hs, round) : hs; };
  // Read every row of a query, 1000 at a time (the server sends at most 1000 per request).
  async function all(make) {
    const out = [];
    for (let i = 0; i < 20; i++) { const rows = ok(await make().range(i * 1000, i * 1000 + 999)); out.push(...rows); if (rows.length < 1000) break; }
    return out;
  }

  async function loadMembers(force) {
    if (U.members && !force) return U.members;
    U.members = ok(await sb.from('members').select('*').order('name')).filter((m) => !m.merged_into); // merged accounts are hidden
    return U.members;
  }
  async function loadCourses(force) {
    if (U.courses && !force) return U.courses;
    U.courses = ok(await sb.from('courses').select('*, tees(*), holes(*)').order('name'));
    U.courses.forEach((c) => { c.holes.sort((a, b) => a.number - b.number); c.tees.sort((a, b) => b.slope - a.slope); });
    return U.courses;
  }

  // ---------------------------------------------------------------- layout
  // The bottom bar: Feed and Book (not open yet: they say coming soon), Play, Home (your page). The ledger page still opens at its address. Courses live inside Home.
  const TABS = [['feed', 'Feed', 'fox'], ['play', 'Play', 'flag'], ['cup', 'Cup', 'clubs'], ['home', 'Home', 'house']];
  const SOON = {}; // Primary navigation is about golf and the championship, not the ledger.
  const TAB_OF = { feed: 'feed', cup: 'cup', start: 'play', round: 'play', play: 'play', ledger: 'home', tab: 'home', home: 'home', clubhouse: 'home', me: 'home', courses: 'home' };
  const HOME = ['home', 'clubhouse', 'me']; // #/use/clubhouse and #/use/me are older addresses for Home
  // The bottom bar's pictures: Paul's own drawings, each on its own with no badge around it (white backgrounds cut away).
  const LOGO = { fox: 'fox-cut.png', flag: 'flag-cut.png', clubs: 'scallop-cut.png', house: 'lighthouse-cut.png' };
  const emblem = (name) => `<img class="emb" src="icons/${LOGO[name]}" alt="" aria-hidden="true">`;
  function nav(tab) {
    const t = TAB_OF[tab] || 'play';
    return `<nav class="tabs">${TABS.map(([k, label, ic]) => SOON[k]
      ? `<button class="soon" data-u="soon:${k}" aria-disabled="true" aria-label="${label}, coming soon">${emblem(ic)}${label}</button>`
      : `<button data-go="#/use${k === 'play' ? '' : '/' + k}" class="${t === k ? 'on' : ''}" ${t === k ? 'aria-current="page"' : ''}>${emblem(ic)}${label}</button>`).join('')}</nav>`;
  }
  function page(r, tab, inner, back) {
    B.shell(r, `<div id="uv">${inner}</div>`, back ? { back } : {});
    document.body.className = 'tabs';
    document.querySelector('nav.tabs')?.remove();
    document.getElementById('app').insertAdjacentHTML('beforeend', nav(tab));
  }
  const loading = () => `<div class="card"><div class="sk" style="height:18px;width:50%;margin-bottom:10px"></div><div class="sk" style="height:14px;width:80%"></div></div>`.repeat(3);
  function failHTML(e) {
    if (isMissing(e)) return `<div class="use"><div class="flag">${icon('flag', 34)}</div><h2>Scoring is almost ready</h2><p class="muted">Paul is switching it on. Check back soon.</p></div>`;
    return `<div class="card"><p class="err">${esc(e?.message || 'Something went wrong.')}</p><button class="btn ghost" data-u="reload">Try again</button></div>`;
  }

  // ---------------------------------------------------------------- the router for the Use side
  async function render(r) {
    const p = r.u || [];
    if (!(p[0] === 'round' && p[1] === U.liveId)) stopLive();
    if (!(p[0] === 'round' && p[1])) { document.getElementById('notesfab')?.remove(); document.getElementById('notesundo')?.classList.remove('show'); U.notesUndo = null; }
    try {
      if (p[0] === 'feed') return await clubFeedView(r);
      if (p[0] === 'cup') return cupView(r);
      if (p[0] === 'start') return await startView(r);
      if (p[0] === 'round' && p[1]) return await roundView(r, p[1], p[2] || '');
      if (p[0] === 'courses' && p[1] === 'new') return await courseEditView(r, null);
      if (p[0] === 'courses' && p[1] && p[2] === 'edit') return await courseEditView(r, p[1]);
      if (p[0] === 'courses' && p[1]) return await courseView(r, p[1]);
      if (p[0] === 'courses') return await coursesView(r);
      if (p[0] === 'ledger' || p[0] === 'tab') return await tabView(r); // #/use/tab is the old address
      if (HOME.includes(p[0]) && p[1] === 'coach') return await coachView(r);
      if (HOME.includes(p[0]) && p[1] === 'rounds' && p[2] === 'import') return await importView(r);
      if (HOME.includes(p[0]) && p[1] === 'rounds') return await roundsView(r);
      if (HOME.includes(p[0]) && p[1] === 'accounts') return await accountsView(r);
      if (HOME.includes(p[0])) return await meView(r);
      return await playView(r);
    } catch (e) {
      console.error(e);
      const tab = TAB_OF[p[0]] || 'play';
      page(r, tab, failHTML(e));
    }
  }

  // Championship remains an explicitly labeled local lab until secure shared scoring is enabled.
  function cupView(r) {
    // This flag is intentionally absent from the production configuration until the identity and storage release gates are approved.
    if (typeof CONFIG !== 'undefined' && CONFIG.PRESS_SHARED_CUP === true && window.PressCupShared) {
      page(r, 'cup', loading());
      const owner=me();
      window.PressCupShared.mount($('#uv'), {loadCourses,loadMembers,isCurrent:()=>B.route().mode==='use'&&B.route().u?.[0]==='cup'&&me()===owner,
        invoke:async body=>{const {data,error}=await sb.functions.invoke('championship',{body});if(error){let message;try{message=(await error.context.json()).error}catch{}throw Error(message||'Shared Cup unavailable. Refresh or try later.')}if(!data||data.error)throw Error(data?.error||'Invalid championship response.');return data;}});
      return;
    }
    page(r, 'cup', `<div class="card hero" style="text-align:center"><img src="icons/scallop-cut.png" alt="" width="82" height="82"><p class="kicker">The annual championship</p><h2>The Press Cup</h2><p>Any course. Any weekend. One champion.</p></div>
      <div class="card"><h3>Season bracket</h3><p>Seed the field, set stage deadlines, pair scorecards and play a cross-course chase.</p><p class="muted sm">Development lab only: data is saved on this device. Do not enter official competitive rounds.</p><a class="btn big" href="championship.html" style="display:block;text-align:center;text-decoration:none">Open championship lab</a></div>
      <div class="card"><h3>The match engine</h3><p>Same-par pairings where possible, independent handicaps, optional journal details and progressive score reveals.</p><p class="muted sm">Shared accounts and secure score concealment are not yet enabled.</p></div>`);
  }
  async function clubFeedView(r) {
    page(r, 'feed', loading());
    const [rounds] = await Promise.all([
      sb.from('rounds').select('id,played_on,holes_played,course:courses(name),round_players(member_id,position)').eq('status','complete').order('played_on',{ascending:false}).order('created_at',{ascending:false}).limit(20).then(ok),
      loadMembers(true)
    ]);
    if (B.route().mode !== 'use' || B.route().u?.[0] !== 'feed') return;
    const cards = rounds.map(x => {
      const names = [...x.round_players].sort((a,b)=>a.position-b.position).map(p=>first(p.member_id)).join(', ');
      return `<button class="rcard" data-go="#/use/round/${esc(x.id)}"><div class="rc-main"><span class="muted sm">${esc(dateText(x.played_on))} · ${x.holes_played === 9 ? '9' : '18'} holes</span><b>${esc(x.course?.name || 'Course')}</b><span class="sm">${esc(names)}</span></div>${icon('right',20)}</button>`;
    }).join('');
    $('#uv').innerHTML = `<div class="card"><span class="kicker">The club's official record</span><h2>The latest edition</h2><p class="muted sm">Recent completed club rounds.</p><button class="btn ghost" data-go="#/use/cup">The Press Championship</button></div><h3 class="sec">From the course</h3>${cards || '<p class="muted empty-s">No completed rounds yet.</p>'}`;
  }

  // ---------------------------------------------------------------- Play: rounds in progress and recent rounds
  async function playView(r) {
    page(r, 'play', loading());
    const [rounds] = await Promise.all([
      sb.from('rounds').select('*, course:courses(name), tee:tees(name), round_players(member_id,position)').order('played_on', { ascending: false }).order('created_at', { ascending: false }).limit(40).then(ok),
      loadMembers(true),
    ]);
    if (B.route().mode !== 'use' || ![undefined, 'play'].includes((B.route().u || [])[0]) || (B.route().u || []).length > 1) return;
    const live = rounds.filter((x) => x.status === 'in_progress'), done = rounds.filter((x) => x.status === 'complete');
    const mineFirst = (a, b) => (b.round_players.some((p) => p.member_id === me()) ? 1 : 0) - (a.round_players.some((p) => p.member_id === me()) ? 1 : 0);
    live.sort(mineFirst);
    const card = (x) => {
      const ps = [...x.round_players].sort((a, b) => a.position - b.position).map((p) => first(p.member_id));
      return `<button class="rcard" data-go="#/use/round/${x.id}"><div class="rc-main"><b>${esc(x.course?.name || 'Course')}</b>
        <span class="muted sm">${esc(dateText(x.played_on))} · ${x.holes_played === 9 ? (x.start_hole === 10 ? 'Back 9' : 'Front 9') : '18 holes'} · ${esc(x.tee?.name || '')} tees</span>
        <span class="sm">${esc(ps.join(', '))}</span></div>${icon('right', 20)}</button>`;
    };
    $('#uv').innerHTML = `<a class="rcard" href="championship.html" style="text-decoration:none;color:inherit"><img src="icons/scallop-cut.png" width="40" height="44" alt="" style="object-fit:contain"><div class="rc-main"><b>The Press Championship</b><span class="muted sm">Season bracket · Cross-course matches · Local development lab</span></div>${icon('right', 20)}</a><button class="btn big" data-go="#/use/start">${icon('plus', 20)}Start a round</button>
      ${live.length ? `<h3 class="sec">Playing now</h3>${live.map(card).join('')}` : ''}
      <h3 class="sec">Recent rounds</h3>${done.length ? done.map(card).join('') : `<p class="muted empty-s">No finished rounds yet.</p>`}`;
  }

  // ---------------------------------------------------------------- Start a round: four steps (course, players, games, review)
  // #/use/start/1..4. Nothing is saved until Tee off: then the round is started and each chosen game is added to it.
  const GAME_ORDER = ['skins', 'wolf', 'nassau', 'match'];
  const freshGames = () => ({
    skins: { on: false, pct: 100, value: 0, carryover: true },
    wolf: { on: false, ...G.WOLF_DEFAULTS },
    nassau: { on: false, pct: 100, value: 0, a: null, b: null },
    match: { on: false, pct: 100, value: 0, a: null, b: null },
  });
  const ST = { course: null, tee: null, holes: 18, start: 1, date: null, players: [], games: null, search: '', pars: {} };
  const STEP_NAMES = ['Course', 'Players', 'Games', 'Review'];
  const stCourse = () => (U.courses || []).find((x) => x.id === ST.course);
  const stTee = () => stCourse()?.tees.find((t) => t.id === ST.tee);
  const stLayout = () => { const c = stCourse(), t = stTee(); return t ? G.roundLayout(t, c.holes, ST.pars) : null; };
  const stCH = (m) => { const c = stCourse(), l = stLayout(); return l ? G.courseHandicap(m.handicap_index, l, { holesPlayed: ST.holes, courseHoles: c.holes.length }) : null; };
  const slashHoles = (c) => (c?.holes || []).filter((h) => h.alt_par);
  // a course with 4/5 holes: ask for each one when it is picked (Don't know: asked again at the hole)
  function askSlash(list, i = 0) {
    const h = list[i]; if (!h) return drawStart();
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Skip</button><h2>Hole ${h.number}</h2><span style="width:48px"></span></div>
      <p class="ps-q">Hole ${h.number} can play as a ${h.par} or a ${h.alt_par}. Will it be a ${h.par} or a ${h.alt_par} today?</p>
      <div class="segs" style="--n:3"><button data-p="${h.par}">Par ${h.par}</button><button data-p="${h.alt_par}">Par ${h.alt_par}</button><button data-p="">Don't know</button></div>
      <p class="muted sm">Don't know: it shows as ${h.par}/${h.alt_par} and asks again when you get to the hole.</p>`);
    const done = (v) => { if (v === '') delete ST.pars[h.number]; else ST.pars[h.number] = Number(v); sh.close(); setTimeout(() => askSlash(list, i + 1), 250); };
    sh.el.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => done(b.dataset.p); });
    $('[data-x]', sh.el).onclick = () => done('');
  }
  const stPlayers = () => ST.players.map((id) => U.members.find((m) => m.id === id)).filter(Boolean);
  function gameFits(kind) {
    const n = ST.players.length, m = G.GAMES[kind];
    if (kind === 'nassau' && ST.holes !== 18) return 'Nassau needs 18 holes.';
    if (kind === 'nassau' || kind === 'match') return n >= 2 ? '' : 'Needs two players.';
    return n >= m.min && n <= m.max ? '' : `Needs ${m.min === m.max ? m.min : m.min + ' to ' + m.max} players.`;
  }
  // the players each chosen game uses: everyone for skins and wolf, the chosen pair for nassau and match
  function gamePlayers(kind) {
    const g = ST.games[kind];
    if (kind === 'nassau' || kind === 'match') return [g.a, g.b].filter((x) => x && ST.players.includes(x));
    return [...ST.players];
  }
  async function startView(r) {
    const step = Math.min(4, Math.max(1, +((r.u || [])[1] || 1)));
    page(r, 'play', loading(), { hash: step > 1 ? '#/use/start/' + (step - 1) : '#/use', label: step > 1 ? STEP_NAMES[step - 2] : 'Play' });
    await Promise.all([loadCourses(), loadMembers(true)]);
    if (!ST.date) ST.date = today();
    if (!ST.players.length) ST.players = [me()];
    if (!ST.games) ST.games = freshGames();
    // a later step needs the earlier ones: go back to the first one that is missing
    const need = !stTee() ? 1 : !ST.players.length ? 2 : step;
    ST.step = Math.min(step, need);
    if (ST.step !== step) history.replaceState(null, '', '#/use/start/' + ST.step);
    drawStart();
  }
  function wizHead(step) {
    return `<div class="wiz-head"><div class="grow"><h2 class="ttl">${['New round', "Who's playing", 'What are we playing?', 'On the tee'][step - 1]}</h2>
      <span class="kicker">Step ${step} of 4 · ${STEP_NAMES[step - 1]}</span></div>
      <div class="steps" aria-hidden="true">${[1, 2, 3, 4].map((i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }
  const nextBtn = (label, to, ok = true) => `<button class="btn big" data-st="goto:${to}" ${ok ? '' : 'disabled'}>${label} ${icon('right', 18)}</button>`;
  function drawStart() {
    const el = $('#uv'); if (!el) return;
    el.innerHTML = wizHead(ST.step) + [null, step1, step2, step3, step4][ST.step]();
    if (ST.step === 1 && ST.focusSearch) { const s = $('#stsearch'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); ST.focusSearch = false; }
  }
  function step1() {
    const c = stCourse(), q = ST.search.trim().toLowerCase();
    const list = U.courses.filter((x) => !q || `${x.name} ${x.location || ''}`.toLowerCase().includes(q));
    const holesChoice = !c || c.holes.length === 18 ? [['18-1', '18 holes'], ['9-1', 'Front 9'], ['9-10', 'Back 9']] : [['9-1', '9 holes']];
    return `<label class="underline">${icon('search', 18)}<input id="stsearch" type="search" placeholder="Search courses" aria-label="Search courses" value="${esc(ST.search)}" autocomplete="off"></label>
      <div class="clist">${list.map((x) => `<button class="crow ${x.id === ST.course ? 'sel' : ''}" data-st="course:${x.id}"><span class="grow"><b>${esc(x.name)}</b>
        <span class="muted sm">${x.location ? esc(x.location) + ' · ' : ''}${x.holes.length} holes · par ${x.holes.reduce((a, h) => a + h.par, 0)}${x.verified ? ' · verified' : ''}</span></span>${x.id === ST.course ? icon('check', 22) : ''}</button>`).join('')
        || `<p class="muted">${q ? 'No course matches.' : 'No courses yet.'}</p>`}
        <a class="lk caps" href="#/use/courses/new">+ Add a course · scan the card</a></div>
      ${c ? `<div class="field-l">Tees</div><div class="segs" style="--n:${Math.min(4, c.tees.length)}">${c.tees.map((t) => `<button class="${t.id === ST.tee ? 'on' : ''}" data-st="tee:${t.id}"><b>${esc(t.name)}</b><small>${G.roundLayout(t, c.holes, ST.pars).course_rating.toFixed(1)} / ${G.roundLayout(t, c.holes, ST.pars).slope}</small></button>`).join('')}</div>
        <div class="field-l">Holes</div><div class="segs" style="--n:${holesChoice.length}">${holesChoice.map(([v, l]) => `<button class="${v === ST.holes + '-' + ST.start ? 'on' : ''}" data-st="holes:${v}">${l}</button>`).join('')}</div>
        ${slashHoles(c).map((h) => `<div class="field-l">Hole ${h.number} today</div><div class="segs" style="--n:3">${[[h.par, 'Par ' + h.par], [h.alt_par, 'Par ' + h.alt_par], ['', "Don't know"]].map(([v, l]) => `<button class="${String(ST.pars[h.number] ?? '') === String(v) ? 'on' : ''}" data-st="spar:${h.number}:${v}">${l}</button>`).join('')}</div>`).join('')}` : ''}
      <label class="daterow"><span class="field-l">Date</span><input type="date" data-st="date" value="${esc(ST.date)}" max="${today()}"></label>
      ${nextBtn('Next · Players', 2, !!(c && stTee()))}`;
  }
  function step2() {
    const order = stPlayers(), rest = U.members.filter((m) => !ST.players.includes(m.id));
    return `<div class="rowhead"><span class="field-l">In tee order</span><span class="muted sm">Index → plays off</span></div>
      <div class="ruled">${order.map((m, i) => `<div class="prow"><span class="pos">${i + 1}</span><div class="grow"><b class="nm">${esc(m.name)}</b></div>
          <div class="hc"><span class="muted sm">${fmtIndex(m.handicap_index)} →</span><b>${fmtCH(stCH(m))}</b></div>
          ${i > 0 ? `<button class="icb" data-st="up:${m.id}" aria-label="Move ${esc(m.name)} up">${icon('up', 18)}</button>` : '<span class="icb"></span>'}
          <button class="icb" data-st="rm:${m.id}" aria-label="Remove ${esc(m.name)}">${icon('x', 18)}</button></div>`).join('') || '<p class="muted">Add at least one player.</p>'}</div>
      <p class="muted sm">The tee order also sets who is Wolf on each hole. No index means playing off scratch until it is added on Home.</p>
      ${rest.length && order.length < 8 ? `<div class="field-l">Add from the group</div><div class="addp">${rest.map((m) => `<button class="pill" data-st="add:${m.id}">+ ${esc(m.name)} <small>${fmtIndex(m.handicap_index)}</small></button>`).join('')}</div>` : ''}
      ${nextBtn('Next · Games', 3, order.length > 0)}`;
  }
  const KIND_BLURB = { skins: 'Low net wins the hole', wolf: 'Rotating Wolf, in tee order', nassau: 'Front, back and overall', match: 'Head to head, hole by hole' };
  const VALUE_WORD = { skins: 'Per skin', wolf: 'Per point', nassau: 'Per bet', match: 'The match' };
  function step3() {
    const people = stPlayers();
    const pairSel = (kind, k) => `<select data-st="pair:${kind}:${k}" aria-label="${k === 'a' ? 'First' : 'Second'} player">${people.map((m) => `<option value="${m.id}" ${ST.games[kind][k] === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`;
    const num = (kind, f, label, step, suffix = '') => `<label class="setrow"><span>${label}</span><span class="numin">${suffix === '$' ? '<i>$</i>' : ''}<input type="number" inputmode="decimal" step="${step}" min="0" data-st="set:${kind}:${f}" value="${esc(ST.games[kind][f])}">${suffix && suffix !== '$' ? `<i>${suffix}</i>` : ''}</span></label>`;
    return GAME_ORDER.map((kind) => {
      const g = ST.games[kind], why = gameFits(kind), on = g.on && !why;
      if (g.on && why) g.on = false;
      if ((kind === 'nassau' || kind === 'match') && people.length >= 2) { if (!g.a || !ST.players.includes(g.a)) g.a = people[0].id; if (!g.b || !ST.players.includes(g.b) || g.b === g.a) g.b = people.find((p) => p.id !== g.a).id; }
      const who = kind === 'nassau' || kind === 'match' ? (people.length >= 2 ? `${esc(first(g.a))} v ${esc(first(g.b))}` : '') : people.map((m) => esc(first(m.id))).join(', ');
      return `<div class="gtog"><button class="gtog-h" data-st="game:${kind}" aria-pressed="${on}" ${why ? 'disabled' : ''}>
          <span class="grow"><b class="nm">${G.GAMES[kind].name}</b><span class="muted sm">${why ? esc(why) : KIND_BLURB[kind] + (who ? ' · ' + who : '')}</span></span>
          <span class="sw ${on ? 'on' : ''}"><i></i></span></button>
        ${on ? `<div class="gset">
          ${kind === 'nassau' || kind === 'match' ? `<label class="setrow"><span>Players</span><span class="pair">${pairSel(kind, 'a')}<i>v</i>${pairSel(kind, 'b')}</span></label>` : ''}
          ${num(kind, 'pct', 'Handicap', 10, '%')}<details ${Number(g.value) ? 'open' : ''}><summary class="muted sm">Optional stakes</summary>${num(kind, 'value', VALUE_WORD[kind], 0.5, '$')}</details>
          ${kind === 'skins' ? `<label class="setrow"><span>Ties carry over</span><input type="checkbox" data-st="carry" ${g.carryover !== false ? 'checked' : ''}></label>` : ''}
          ${kind === 'wolf' ? `<details><summary class="sm">Points: partners ${g.teamWin} each · Lone ${g.loneWin} · Blind ${g.blindWin}</summary>${WOLF_FIELDS.map(([f, l]) => num('wolf', f, l, 1)).join('')}</details>` : ''}
          </div>` : ''}</div>`;
    }).join('') + `<p class="muted sm">Games can also be added or changed during the round, under Standings.</p>` + nextBtn('Next · Review', 4, true);
  }
  function step4() {
    const c = stCourse(), t = stTee(), people = stPlayers();
    const chosen = GAME_ORDER.filter((k) => ST.games[k].on && !gameFits(k));
    // strokes each player gets in each game, the same way the games work them out (golf.js)
    const strokes = {};
    for (const k of chosen) {
      const ids = gamePlayers(k), holes = G.holesInPlay(c.holes, ST.holes, ST.start);
      strokes[k] = G.gameStrokes(ids.map((id) => ({ id, ch: stCH(U.members.find((m) => m.id === id)) })), ST.games[k].pct, holes).total;
    }
    const label = { skins: 'Skins', wolf: 'Wolf', nassau: 'Nassau', match: 'Match' };
    const desc = (k) => { const g = ST.games[k]; return [k === 'nassau' || k === 'match' ? `${first(g.a)} v ${first(g.b)}` : '', `${g.pct}%`, Number(g.value) ? `$${g.value} ${VALUE_WORD[k].toLowerCase().replace('per ', 'a ')}` : '', k === 'skins' ? (g.carryover !== false ? 'ties carry' : 'no carry') : '', k === 'wolf' ? `${first(ST.players[0])}'s Wolf first` : ''].filter(Boolean).join(' · '); };
    return `<div class="sheet-card"><div class="kicker">The Press · Starter's sheet</div><div class="sheet-title">${esc(c.name)}</div>
        <div class="sm">${esc(t.name)} tees · ${stLayout().course_rating.toFixed(1)} / ${stLayout().slope}${stLayout().estimated ? ' (estimated)' : ''} · ${ST.holes === 18 ? '18 holes' : ST.start === 10 ? 'Back 9' : 'Front 9'} · ${esc(dateText(ST.date))}</div>
        ${slashHoles(c).map((h) => `<div class="sm">Hole ${h.number}: ${ST.pars[h.number] ? 'par ' + ST.pars[h.number] : `${h.par}/${h.alt_par}, asked at the hole`}</div>`).join('')}
        <table class="ptab"><thead><tr><th>Tee</th><th class="l">Player</th><th>Plays</th>${chosen.map((k) => `<th>${label[k]}</th>`).join('')}</tr></thead>
        <tbody>${people.map((m, i) => `<tr><td class="pos">${i + 1}</td><td class="l nm">${esc(m.name)}</td><td><b>${fmtCH(stCH(m))}</b></td>${chosen.map((k) => `<td>${strokes[k][m.id] ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody></table>
        ${chosen.length ? '<p class="muted sm">Game columns: the strokes each player gets in that game, on the hardest holes first.</p>' : ''}</div>
      <div class="field-l">Games</div><div class="ruled">${chosen.map((k) => `<div class="lrow"><b class="nm">${label[k]}</b><span class="sm">${esc(desc(k))}</span></div>`).join('') || '<p class="muted">No games, just the scores.</p>'}</div>
      <p class="err" id="sterr"></p>
      <button class="btn big teeoff" data-u="start-go">Tee off</button>`;
  }
  function startAct(v, el) {
    const [k, id, f] = v.split(':');
    if (k === 'goto') { go('#/use/start/' + id); return; }
    if (k === 'course') { const was = ST.course; ST.course = id; ST.tee = stCourse()?.tees[0]?.id || null; if (stCourse()?.holes.length === 9) { ST.holes = 9; ST.start = 1; } if (was !== id) { ST.pars = {}; if (slashHoles(stCourse()).length) { drawStart(); return askSlash(slashHoles(stCourse())); } } }
    else if (k === 'spar') { if (f === '') delete ST.pars[id]; else ST.pars[id] = Number(f); }
    else if (k === 'tee') ST.tee = id;
    else if (k === 'holes') { const [h, s] = id.split('-'); ST.holes = +h; ST.start = +s; }
    else if (k === 'date') { ST.date = el.value || today(); return; }
    else if (k === 'add') { if (ST.players.length < 8) ST.players.push(id); }
    else if (k === 'rm') ST.players = ST.players.filter((x) => x !== id);
    else if (k === 'up') { const i = ST.players.indexOf(id); if (i > 0) [ST.players[i - 1], ST.players[i]] = [ST.players[i], ST.players[i - 1]]; }
    else if (k === 'game') { ST.games[id].on = !ST.games[id].on; }
    else if (k === 'carry') { ST.games.skins.carryover = el.checked; return; }
    else if (k === 'set') { const n = Number(el.value); ST.games[id][f] = Number.isFinite(n) ? n : 0; if (f.startsWith('team') || f.startsWith('lone') || f.startsWith('blind')) drawStart(); return; }
    else if (k === 'pair') { ST.games[id][f] = el.value; }
    drawStart();
  }
  async function startGo(btn) {
    const err = $('#sterr');
    btn.disabled = true; btn.dataset.busy = '1';
    // putts, fairways and greens are tracked for you, never for the other players (Paul's call, 0.10.3)
    let id = null;
    try {
      const args = { p_course: ST.course, p_tee: ST.tee, p_holes: ST.holes, p_start_hole: ST.start, p_played_on: ST.date,
        p_players: ST.players.map((m) => ({ member_id: m, tracks_stats: m === me() })) };
      const pars = Object.fromEntries(Object.entries(ST.pars || {}).filter(([n]) => slashHoles(stCourse()).some((h) => h.number === +n)));
      try { id = await rpc('start_round', { ...args, p_pars: pars }); }
      catch (e) { if (!/p_pars|schema cache|function/i.test(e.message || '')) throw e; id = await rpc('start_round', args); } // the database has not been updated yet
    } catch (e) { err.textContent = e.message; btn.disabled = false; delete btn.dataset.busy; return; }
    // the round exists now; add the games (a game that fails can be added again under Standings)
    const failed = [];
    for (const k of GAME_ORDER.filter((x) => ST.games[x].on && !gameFits(x))) {
      const g = ST.games[k], set = { pct: Math.max(0, Math.min(100, Math.round(g.pct))), value: Math.max(0, Number(g.value) || 0) };
      if (k === 'skins') set.carryover = g.carryover !== false;
      if (k === 'wolf') WOLF_FIELDS.forEach(([f]) => { set[f] = Math.max(0, Math.min(10, Math.round(g[f]))); });
      try { await rpc('add_game', { p_round: id, p_kind: k, p_players: gamePlayers(k), p_settings: set }); }
      catch (e) { failed.push(`${G.GAMES[k].name}: ${e.message}`); }
    }
    Object.assign(ST, { course: null, tee: null, holes: 18, start: 1, date: null, players: [], games: null, search: '', pars: {} });
    if (failed.length) toast('Round started. Not added: ' + failed.join('; '));
    go('#/use/round/' + id);
  }

  // ---------------------------------------------------------------- a round: loading, the offline queue, live updates
  async function loadRound(id) {
    const round = ok(await sb.from('rounds').select('*, round_players(*)').eq('id', id).maybeSingle());
    if (!round) throw new Error('That round was not found.');
    const [course, yards, scores, games] = await Promise.all([
      sb.from('courses').select('*, tees(*), holes(*)').eq('id', round.course_id).single().then(ok),
      sb.from('hole_yards').select('number,yards').eq('tee_id', round.tee_id).then(ok),
      all(() => sb.from('hole_scores').select('*').eq('round_id', id)),
      sb.from('round_games').select('*').eq('round_id', id).order('created_at').then(ok),
      loadMembers(),
    ]);
    const wolf = games.some((g) => g.kind === 'wolf') ? ok(await sb.from('wolf_holes').select('*').in('game_id', games.filter((g) => g.kind === 'wolf').map((g) => g.id))) : [];
    course.holes.sort((a, b) => a.number - b.number);
    const players = [...round.round_players].sort((a, b) => a.position - b.position);
    const S = {}; players.forEach((p) => { S[p.member_id] = {}; });
    scores.forEach((s) => { (S[s.member_id] = S[s.member_id] || {})[s.hole_number] = s; });
    U.cur = { round, course, tee: course.tees.find((t) => t.id === round.tee_id), holes: holesOf(course, round), yards: Object.fromEntries(yards.map((y) => [y.number, y.yards])), players, scores: S, games, wolf };
    overlayQueue();
    return U.cur;
  }
  const qLoad = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch (_) { return []; } };
  const qSave = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (_) {} };
  const qKey = (row) => `${row.round_id}|${row.member_id}|${row.hole_number}`;
  // Scores not yet sent (no signal on the course) are shown as entered and sent when the phone is back online.
  function overlayQueue() {
    const c = U.cur; if (!c) return;
    for (const op of qLoad()) {
      if (op.row.round_id !== c.round.id) continue;
      const m = (c.scores[op.row.member_id] = c.scores[op.row.member_id] || {});
      if (op.del) delete m[op.row.hole_number]; else m[op.row.hole_number] = op.row;
    }
  }
  function enqueue(op) { op.at = op.at || Date.now(); const q = qLoad().filter((x) => qKey(x.row) !== qKey(op.row)); q.push(op); qSave(q); flush(); notesMarker(); }
  const offlineErr = (e) => !navigator.onLine || /fetch|network|load failed|timed? ?out/i.test(e?.message || '') || e?.name === 'TypeError';
  async function flush() {
    if (U.flushing) return; U.flushing = true;
    try {
      let q = qLoad();
      while (q.length) {
        const op = q[0]; let res;
        try {
          res = op.del
            ? await sb.from('hole_scores').delete().eq('round_id', op.row.round_id).eq('member_id', op.row.member_id).eq('hole_number', op.row.hole_number)
            : await sb.from('hole_scores').upsert(op.row, { onConflict: 'round_id,member_id,hole_number' });
        } catch (e) { res = { error: e }; }
        if (res.error && offlineErr(res.error)) break; // try again later
        if (res.error) toast(`A score could not be saved: ${res.error.message}`);
        q = qLoad().filter((x) => !(qKey(x.row) === qKey(op.row) && JSON.stringify(x) === JSON.stringify(op)));
        qSave(q);
      }
    } finally { U.flushing = false; notesMarker(); }
  }
  window.addEventListener('online', () => { flush(); notesFlush(); });
  setInterval(() => { if (qLoad().length && navigator.onLine) flush(); if (cqLoad().length && navigator.onLine) notesFlush(); }, 20000);
  setInterval(notesMarker, 3000);

  // Live: other phones' scores appear as they are entered (realtime, with a slow poll as a fallback).
  function startLive(id) {
    if (U.liveId === id) return;
    stopLive(); U.liveId = id;
    let t = 0;
    const refresh = () => { clearTimeout(t); t = setTimeout(async () => {
      if (U.liveId !== id || document.hidden) return;
      try { await loadRound(id); redraw(); } catch (_) { /* keep what is on screen */ }
    }, 400); };
    try {
      U.live = sb.channel('round-' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'hole_scores', filter: 'round_id=eq.' + id }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'wolf_holes' }, refresh)
        .subscribe();
    } catch (_) { U.live = null; }
    U.poll = setInterval(refresh, 15000);
  }
  function stopLive() {
    if (U.live) { try { sb.removeChannel(U.live); } catch (_) {} }
    U.live = null; U.liveId = null; clearInterval(U.poll);
  }

  // ---------------------------------------------------------------- a round: the screens (Hole, Card, Standings)
  async function roundView(r, id, sub) {
    // older links (#/.../games, #/.../summary) open Standings, where games and finishing now live
    let view = sub === 'card' ? 'card' : sub === 'notes' ? 'notes' : ['standings', 'games', 'summary'].includes(sub) ? 'standings' : 'hole';
    page(r, 'play', loading(), { hash: '#/use', label: 'Play' });
    await loadRound(id);
    if (B.route().u?.[1] !== id) return;
    startLive(id);
    if (view === 'hole' && !sub && U.cur.round.status === 'complete') { history.replaceState(null, '', '#/use/round/' + id + '/standings'); view = 'standings'; }
    U.view = view;
    if (U.hole[id] === undefined) {
      // open on the first hole someone still has to score
      const c = U.cur, open = c.holes.findIndex((h) => c.players.some((p) => !c.scores[p.member_id]?.[h.number]));
      U.hole[id] = c.round.status === 'complete' ? 0 : Math.max(0, open);
    }
    redraw();
    notesApplyPending(id);
    notesReload(id);
  }
  function redraw() {
    const c = U.cur, el = $('#uv'); if (!c || !el) return;
    const i = Math.min(U.hole[c.round.id] || 0, c.holes.length - 1);
    const inRound = c.players.some((p) => p.member_id === me());
    const tab = (v, label) => `<button class="${U.view === v ? 'on' : ''}" data-go="#/use/round/${c.round.id}${v === 'hole' ? '' : '/' + v}">${label}</button>`;
    const head = `<div class="ghead"><span class="nm">${esc(c.course.name)} · ${esc(c.tee?.name || '')}</span>
        <span class="kicker">${c.round.status === 'complete' ? 'Finished' : U.view === 'hole' ? `Hole ${c.holes[i].number} of ${c.round.holes_played}` : esc(dateText(c.round.played_on))}</span></div>
      <div class="segs tabs3${inRound ? ' four' : ''}" style="--n:${inRound ? 4 : 3}">${tab('hole', 'Hole')}${tab('card', 'Card')}${tab('standings', 'Standings')}${inRound ? tab('notes', 'Journal') : ''}</div>`;
    if (U.view === 'notes' && document.getElementById('nttext')) { const l = document.getElementById('ntlist'); if (l) l.innerHTML = notesListHTML(c); return; } // keep what is being typed
    const body = U.view === 'card' ? cardHTML(c) : U.view === 'standings' ? standingsHTML(c) : U.view === 'notes' ? notesTabHTML(c) : holeHTML(c);
    el.innerHTML = head + body;
    if (U.view === 'notes') notesTabWire();
    notesFab();
    parAskIfOpen();
  }

  // One player's score so far: to par and through how many holes.
  function soFar(c, mid) {
    let gross = 0, par = 0, n = 0;
    let pg = 0; for (const h of c.holes) { const s = c.scores[mid]?.[h.number]; if (s?.strokes) { gross += s.strokes; n++; if (!h.unresolved) { par += h.par; pg += s.strokes; } } }
    return { gross, toPar: pg - par, n };
  }
  const strokesOn = (c, p, n) => (p.course_handicap_at_round > 0 ? G.allocateStrokes(p.course_handicap_at_round, c.holes)[n] || 0 : 0);

  function holeHTML(c) {
    const i = Math.min(U.hole[c.round.id] || 0, c.holes.length - 1), h = c.holes[i];
    const strip = c.holes.map((x, k) => {
      const done = c.players.every((p) => c.scores[p.member_id]?.[x.number]?.strokes);
      return `<button class="hp ${k === i ? 'on' : ''} ${done ? 'done' : ''}" data-u="hole:${k}" aria-label="Hole ${x.number}">${x.number}</button>`;
    }).join('');
    const rows = c.players.map((p) => {
      const mid = p.member_id, s = c.scores[mid]?.[h.number], so = soFar(c, mid), dots = strokesOn(c, p, h.number);
      const stats = p.tracks_stats ? statsHTML(c, mid, h, s) : '';
      return `<div class="pl"><div class="pl-row"><div class="grow"><b class="nm">${esc(nameOf(mid))}${dots ? ` <span class="dots" title="Handicap strokes on this hole">${'•'.repeat(dots)}</span>` : ''}</b>
          <span class="muted sm">${so.n ? `${G.toParText(so.toPar)} thru ${so.n}` : 'no scores yet'}</span></div>
        <button class="rb" data-u="dec:${mid}" aria-label="One less for ${esc(nameOf(mid))}">${icon('minus', 20)}</button>
        <button class="num ${s?.strokes ? holeClass(s.strokes, h) : 'unset'}" data-u="par:${mid}" aria-label="${esc(nameOf(mid))}: score">${s?.strokes || h.par}</button>
        <button class="rb" data-u="inc:${mid}" aria-label="One more for ${esc(nameOf(mid))}">${icon('plus', 20)}</button>
        ${s ? `<button class="clr" data-u="clr:${mid}" aria-label="Clear ${esc(nameOf(mid))}'s score">${icon('x', 15)}</button>` : '<span class="clr"></span>'}</div>${stats}</div>`;
    }).join('');
    const yds = c.yards[h.number];
    const last = i === c.holes.length - 1;
    return `<div class="hole-strip">${strip}</div>
      <div class="bighole"><button class="rb" data-u="hole:${i - 1}" ${i === 0 ? 'disabled' : ''} aria-label="Previous hole">${icon('back', 20)}</button>
        <div class="bh"><span class="bn">${h.number}</span><span class="bm"><b class="parhold${h.changed ? ' chg' : ''}" data-hold="par:${h.number}">Par ${G.parText(h)}</b><span>SI ${h.stroke_index}${h.stroke_index === 1 ? ' · hardest' : ''}</span>${yds ? `<span>${yds} yds</span>` : ''}</span></div>
        <button class="rb" data-u="hole:${i + 1}" ${last ? 'disabled' : ''} aria-label="Next hole">${icon('right', 20)}</button></div>
      ${c.round.status === 'in_progress' && c.players.some(p => p.member_id === me()) ? `<div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn ghost" data-u="notes-open:current">${icon('mic', 18)} Describe hole ${h.number}</button>${i > 0 ? `<button class="btn ghost" data-u="notes-open:previous">Describe hole ${c.holes[i-1].number}</button>` : ''}</div>` : ''}
      <div class="plist">${rows}</div>
      ${gamesPanelHTML(c, h, i)}
      <p class="hint">Tap a score for par, then − and +. Dots are handicap strokes on this hole. Anyone in the round can fix anyone's score.</p>
      ${last && c.round.status !== 'complete' ? `<button class="btn big" data-go="#/use/round/${c.round.id}/standings">Finish the round</button>` : `<button class="btn big ghost" data-u="hole:${i + 1}" ${last ? 'disabled' : ''}>Next hole</button>`}`;
  }
  const holeClass = (s, h) => (h.unresolved ? 'open' : scoreClass(s, h.par)); // a 4/5 not picked yet: no colour
  const scoreClass = (s, par) => (s <= par - 2 ? 'eagle' : s === par - 1 ? 'birdie' : s === par ? 'par' : s === par + 1 ? 'bogey' : 'double');

  function statsHTML(c, mid, h, s) {
    const step = (f, v, lo, hi, label) => `<div class="mini"><span>${label}</span><button data-u="st:${mid}:${f}:-1" ${v === null || v === undefined || v <= lo ? 'disabled' : ''} aria-label="Less ${label.toLowerCase()}">−</button><b>${v ?? '–'}</b><button data-u="st:${mid}:${f}:1" ${v >= hi ? 'disabled' : ''} aria-label="More ${label.toLowerCase()}">+</button></div>`;
    const tr = s?.tee_result;
    const gir = s ? G.gir(s, h.par) : null, auto = s && (s.gir_override === null || s.gir_override === undefined);
    return `<div class="stats">${step('putts', s?.putts, 0, 10, 'Putts')}
      ${h.par > 3 ? `<div class="mini fw"><span>Tee shot</span>${[['left', 'Left'], ['fairway', 'Fairway'], ['right', 'Right']].map(([k, l]) => `<button class="${tr === k ? 'on' : ''}" data-u="fw:${mid}:${k}">${l}</button>`).join('')}</div>` : ''}
      <div class="mini"><span>Green in regulation</span><button class="gir ${gir === true ? 'on' : ''}" data-u="gir:${mid}">${gir === null ? '–' : gir ? 'Yes' : 'No'}${s && !auto ? ' (set)' : ''}</button></div>
      ${step('penalties', s?.penalties ?? 0, 0, 10, 'Penalties')}</div>`;
  }

  // What each game says about this hole: skins riding on it, the Wolf and the calls, how the matches stand.
  function gamesPanelHTML(c, h, i) {
    if (!c.games.length) return `<div class="gbox"><span class="muted sm">No games in this round. Add one under Standings.</span></div>`;
    const lines = c.games.map((g) => {
      let res; try { res = runGame(c, g); } catch (_) { return ''; }
      const name = `<b class="nm">${G.GAMES[g.kind].name}</b>`;
      if (g.kind === 'skins') {
        let text;
        if (i < res.rows.length) { const row = res.rows[i]; text = row.winner ? `${esc(first(row.winner))} won ${row.skins} skin${row.skins > 1 ? 's' : ''}` : (g.settings?.carryover !== false ? 'Tied · the skin carries on' : 'Tied · no skin'); }
        else if (i === res.rows.length) { const prev = res.rows[i - 1]; const pot = prev && !prev.winner && g.settings?.carryover !== false ? prev.carried + 1 : 1; text = `<b>${pot} skin${pot > 1 ? 's' : ''}</b> on this hole${pot > 1 ? ` · ${pot - 1} carried over` : ''}`; }
        else text = 'Waiting for scores on earlier holes';
        return `<div class="gline">${name}<span class="sm">${text}</span></div>`;
      }
      if (g.kind === 'wolf') return wolfRowHTML(c, h, i, g, name);
      if (g.kind === 'match') {
        const t = res.result ? `${res.leader ? esc(first(res.leader)) + ' won ' : ''}${esc(res.result)}` : res.played ? `${res.leader ? esc(first(res.leader)) + ' ' : ''}${esc(res.status)} after ${res.played}` : 'Not started';
        return `<div class="gline">${name}<span class="sm">${esc(first(g.players[0]))} v ${esc(first(g.players[1]))} · ${t}</span></div>`;
      }
      const bet = (b, l) => `${l} ${b.leader ? esc(first(b.leader)) + ' ' : ''}${esc(b.status)}`;
      return `<div class="gline">${name}<span class="sm">${bet(res.front, 'Front')} · ${bet(res.back, 'Back')} · ${bet(res.overall, 'All')}</span></div>`;
    }).join('');
    return `<div class="gbox">${lines}</div>`;
  }
  function wolfRowHTML(c, h, i, g, name) {
    const ctx = gameCtx(c, g), pick = wolfPicks(c, g)[h.number] || {}, wolf = pick.wolf || G.wolfFor(ctx, i);
    const others = g.players.filter((x) => x !== wolf);
    const btn = (v, label, on) => `<button class="pill ${on ? 'on' : ''}" data-u="wolf:${g.id}:${h.number}:${wolf}:${v}" aria-pressed="${on}">${label}</button>`;
    const call = pick.choice === 'partner' ? `with ${esc(first(pick.partner))}` : pick.choice === 'lone' ? 'going alone' : pick.choice === 'blind' ? 'blind' : 'waiting for the call';
    return `<div class="gline wolf">${name}<span class="sm"><b>${esc(nameOf(wolf))}</b> is the Wolf · ${call}</span></div>
      ${g.settled_at ? '' : `<div class="pills">${others.map((o) => btn('partner-' + o, 'With ' + esc(first(o)), pick.choice === 'partner' && pick.partner === o)).join('')}
      ${btn('lone', 'Lone Wolf', pick.choice === 'lone')}${btn('blind', 'Blind Wolf', pick.choice === 'blind')}${pick.choice ? btn('clear', 'Clear', false) : ''}</div>`}`;
  }

  function setScore(mid, n, patch) {
    const c = U.cur, h = c.holes.find((x) => x.number === n), cur = c.scores[mid]?.[n];
    const row = { round_id: c.round.id, member_id: mid, hole_number: n, strokes: cur?.strokes ?? h.par, putts: cur?.putts ?? null, tee_result: cur?.tee_result ?? null,
      strokes_to_green: cur?.strokes_to_green ?? null, penalties: cur?.penalties ?? null, gir_override: cur?.gir_override ?? null, ...patch };
    row.strokes = Math.max(1, Math.min(20, row.strokes));
    if (!cur && mid === me()) { // stats from a note that came before this hole had a score
      const st = stashTake(c.round.id, n);
      if (st) {
        for (const k of ['putts', 'tee_result', 'penalties']) if (st[k] != null && !(k in patch)) row[k] = st[k];
        if (st.gir != null && !('gir_override' in patch)) row.gir_override = G.gir({ strokes: row.strokes, putts: row.putts }, h.par) === st.gir ? null : st.gir;
      }
    }
    (c.scores[mid] = c.scores[mid] || {})[n] = row;
    B.haptic(); enqueue({ row }); redraw();
  }
  function clearScore(mid, n) {
    const c = U.cur; delete c.scores[mid]?.[n];
    enqueue({ del: true, row: { round_id: c.round.id, member_id: mid, hole_number: n } }); redraw();
  }
  function holeAct(v) {
    const c = U.cur, [k, mid, f, d] = v.split(':');
    if (k === 'hole') { const i = +mid; if (i >= 0 && i < c.holes.length) { U.hole[c.round.id] = i; redraw(); window.scrollTo({ top: 0 }); } return; }
    const h = c.holes[U.hole[c.round.id] || 0], s = c.scores[mid]?.[h.number];
    if (k === 'par') return setScore(mid, h.number, { strokes: s?.strokes || h.par });
    if (k === 'inc') return setScore(mid, h.number, { strokes: (s?.strokes || h.par) + 1 });
    if (k === 'dec') return setScore(mid, h.number, { strokes: (s?.strokes || h.par) - 1 });
    if (k === 'clr') return clearScore(mid, h.number);
    if (k === 'st') { const now = s?.[f] ?? (f === 'penalties' ? 0 : f === 'putts' ? 2 - (+d > 0 ? 1 : 0) : 0); return setScore(mid, h.number, { [f]: Math.max(0, now + +d) }); }
    if (k === 'fw') return setScore(mid, h.number, { tee_result: s?.tee_result === f ? null : f });
    if (k === 'gir') { // automatic, then Yes, then No, then back to automatic
      const o = s?.gir_override; return setScore(mid, h.number, { gir_override: o === null || o === undefined ? true : o === true ? false : null });
    }
  }

  // ---------------------------------------------------------------- Notes
  // A pencil button at the bottom right of every round screen opens a note sheet and starts listening (or you tap the keyboard's
  // microphone). Save sends the note to the assistant, which reads it as golf, and the facts it finds (score, putts, tee shot, green,
  // penalties) go onto YOUR card for that hole with an Undo line. Notes are for the hole on screen unless the golfer says otherwise.
  const CQKEY = 'press.notesq', CSKEY = 'press.notesstash', CAKEY = 'press.notesapply', STUCK_MS = 15000;
  const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || d); } catch (_) { return JSON.parse(d); } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const cqLoad = () => jget(CQKEY, '[]'), cqSave = (q) => jset(CQKEY, q);
  const stashPut = (rid, n, st) => { const all = jget(CSKEY, '{}'); (all[rid] = all[rid] || {})[n] = { ...(all[rid][n] || {}), ...st }; jset(CSKEY, all); };
  const stashTake = (rid, n) => { const all = jget(CSKEY, '{}'); const st = all[rid]?.[n]; if (!st) return null; delete all[rid][n]; jset(CSKEY, all); return st; };
  const scoreWord = (score, par) => { const d = score - par; return score === 1 ? 'hole in one' : d <= -3 ? 'albatross' : d === -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double bogey' : `+${d}`; };

  const onRound = (id) => B.route().u?.[0] === 'round' && B.route().u?.[1] === id && U.cur?.round.id === id; // that round's screen is showing
  function notesFab() {
    const c = U.cur, el = document.getElementById('notesfab');
    const show = c && B.route().u?.[0] === 'round' && c.round.status === 'in_progress' && U.view !== 'notes' && c.players.some((p) => p.member_id === me());
    document.body.classList.toggle('notes-on', !!show); // leaves room at the bottom of the page so the pencil never covers the last row
    if (!show) { el?.remove(); return; }
    if (!el) document.body.insertAdjacentHTML('beforeend', `<button id="notesfab" class="notes-fab" data-u="notes-open" aria-label="Notes">${icon('edit', 24)}<i class="dot"></i></button>`);
    notesMarker();
  }
  // A tiny dot on the pencil when scores or notes have been waiting for signal for a while. No message, nothing moves.
  function notesMarker() {
    const el = document.getElementById('notesfab'); if (!el) return;
    const ops = [...qLoad(), ...cqLoad()], oldest = ops.reduce((a, x) => Math.min(a, x.at || 0), Infinity);
    const stuck = ops.length > 0 && Date.now() - oldest >= STUCK_MS;
    el.classList.toggle('stuck', stuck);
    el.setAttribute('aria-label', stuck ? 'Notes. Some scores or notes have not been sent yet; they are saved on this phone.' : 'Notes');
  }

  // Dictation into a text box: the phone's own speech recognition if it has one (else the keyboard's microphone does the job).
  function listenTo(ta, mic, hint) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    const listening = (on) => { mic?.classList.toggle('on', on); mic?.setAttribute('aria-pressed', on); mic?.setAttribute('aria-label', on ? 'Stop talking' : 'Start talking'); hint.textContent = on ? 'Listening... tap the microphone when you are done.' : (SR && !mic?.classList.contains('hidden') ? '' : 'Tap the microphone on your keyboard to talk.'); };
    const stop = () => { try { rec?.stop(); } catch (_) {} rec = null; listening(false); };
    const start = () => {
      if (!SR) return false;
      try {
        rec = new SR(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
        const base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : '';
        rec.onresult = (e) => { let t = ''; for (let k = 0; k < e.results.length; k++) t += e.results[k][0].transcript; ta.value = (base + t).slice(0, 2000); };
        rec.onerror = (e) => { if (/not-allowed|service-not-allowed|audio-capture|language-not-supported/.test(e.error || '')) mic?.classList.add('hidden'); rec = null; listening(false); ta.focus(); };
        rec.onend = () => { rec = null; listening(false); };
        rec.start(); listening(true); return true;
      } catch (_) { rec = null; listening(false); return false; }
    };
    return { start, stop, active: () => !!rec };
  }

  function notesOpen(which = '') {
    const c = U.cur; if (!c || c.round.status !== 'in_progress' || !c.players.some(p => p.member_id === me())) return;
    const i = Math.min(U.hole[c.round.id] || 0, c.holes.length - 1), current = c.holes[i].number, previous = i > 0 ? c.holes[i-1].number : null;
    const draft = U.notesDraft?.round === c.round.id ? U.notesDraft : null;
    const initial = draft?.hole ?? (which === 'previous' && previous !== null ? previous : current);
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Cancel</button><h2>Round journal</h2><button class="btn" id="cnsave">Save</button></div>
      <label class="notes-for" for="cnhole">Which hole?</label><select id="cnhole" style="width:100%;margin-bottom:10px">${c.holes.map(h => `<option value="${h.number}" ${h.number === initial ? 'selected' : ''}>Hole ${h.number}${h.number === current ? ' · Current' : h.number === previous ? ' · Previous' : ''}</option>`).join('')}</select><p class="notes-for">Tell us what happened, shot by shot or in one recap. You can add more notes later. Your transcript and analysis stay private.</p>
      <div class="notes-box"><textarea id="cntext" rows="6" maxlength="2000" aria-label="Your note" placeholder="Driver into the right rough, seven iron from 155 into the bunker, splashed out to six feet, one putt for par."></textarea>
        ${SR ? `<button class="mic" id="cnmic" type="button" aria-pressed="false" aria-label="Start talking">${icon('mic', 22)}</button>` : ''}</div>
      <p class="muted sm" id="cnhint">${SR ? '' : 'Tap the microphone on your keyboard to talk.'}</p>`);
    const ta = $('#cntext', sh.el), mic = $('#cnmic', sh.el), hint = $('#cnhint', sh.el);
    if (draft) ta.value = draft.text;
    const holeSelect = $('#cnhole', sh.el);
    const selectedHole = () => Number(holeSelect.value);
    let saved = false;
    const { start, stop, active } = listenTo(ta, mic, hint);
    if (!start()) ta.focus(); // no listening here: the keyboard opens, and its microphone does the same job
    if (mic) mic.onclick = () => (active() ? stop() : start());
    $('[data-x]', sh.el).onclick = () => { saved = true; U.notesDraft = null; stop(); sh.close(); };
    $('#cnsave', sh.el).onclick = () => {
      const text = ta.value.trim(), hole = selectedHole(); saved = true; U.notesDraft = null; stop(); sh.close();
      if (text) notesQueue({ round_id: c.round.id, hole, text });
    };
    // closed by tapping outside or swiping down: keep what was said for the next time
    const watch = setInterval(() => { if (document.body.contains(sh.el)) return; clearInterval(watch); stop(); if (!saved && ta.value.trim()) U.notesDraft = { round: c.round.id, hole: selectedHole(), text: ta.value }; }, 400);
  }

  // ---- the Notes tab: everything I have said about this round, newest first, and a box to say more
  U.nlist = {};
  async function notesReload(id) {
    try {
      const rows = ok(await sb.from('round_notes').select('id,hole_number,body,created_at,result').eq('round_id', id).eq('member_id', me()).order('created_at', { ascending: false }));
      U.nlist[id] = rows;
      if (onRound(id) && U.view === 'notes') redraw();
    } catch (_) { /* the list stays as it was */ }
  }
  // Explicit, local-only handoff: one selected, structured description per hole.
  // Never export raw transcripts, summaries, identities or free-text shot results.
  function journalReplaySheet() {
    const c = U.cur; if (!c || !c.players.some(p => p.member_id === me())) return;
    const rows = U.nlist[c.round.id] || [];
    const options = {};
    const cleanShot = s => {
      if (!s || !['tee','approach','recovery','putting'].includes(s.stage)) return null;
      const o = { stage: s.stage };
      if (['tee','fairway','rough','bunker','fringe','green','other'].includes(s.lie)) o.lie=s.lie;
      if (['fairway','rough','bunker','fringe','green','water','out_of_bounds','holed','other'].includes(s.finish)) o.finish=s.finish;
      if (typeof s.club==='string' && /^(driver|putter|[2-9] iron|[2-9] wood|[2-9] hybrid|pitching wedge|gap wedge|sand wedge|lob wedge|[4-6][0-9] degree wedge)$/i.test(s.club.trim())) o.club=s.club.trim().toLowerCase();
      for (const k of ['target_yards','actual_yards']) if (Number.isInteger(s[k]) && s[k]>=(k==='target_yards'?1:0) && s[k]<=700) o[k]=s[k];
      return Object.keys(o).length>1?o:null;
    };
    for (const row of rows) for (const f of Array.isArray(row.result?.facts)?row.result.facts:[]) {
      if (!c.holes.some(h=>h.number===f.hole)) continue;
      const shots=(Array.isArray(f.shots)?f.shots:[]).map(cleanShot).filter(Boolean).slice(0,20);
      if (!shots.length) continue;
      (options[f.hole] ||= []).push({hole:f.hole,shots,date:row.created_at});
    }
    const nums=Object.keys(options).map(Number).sort((a,b)=>a-b);
    if(!nums.length){toast('No structured shot descriptions yet. Describe some shots first.');return;}
    const sh=B.sheet(`<div class="sh-head"><button class="cancel" data-x>Close</button><h2>Review replay</h2></div><p>Choose one recorded description per hole. Only structured shot facts are included. Your private transcripts and coaching comments are excluded.</p><p class="muted sm">Use this export in the local Cup lab; it is not an official tournament submission.</p><div id="jrchoices">${nums.map(n=>`<div class="card"><b>Hole ${n}</b><select id="jr-${n}" style="width:100%;margin:8px 0"><option value="-1">Skip this hole</option>${options[n].map((f,i)=>`<option value="${i}" ${i===0?'selected':''}>${f.shots.length} shot(s) · ${esc(new Date(f.date).toLocaleString())}</option>`).join('')}</select><p class="muted sm" id="jrpreview-${n}"></p></div>`).join('')}</div><textarea id="jrjson" readonly rows="6" style="width:100%;font-size:12px" aria-label="Reviewed replay JSON"></textarea><button class="btn big" id="jrcopy">Copy reviewed facts</button><p id="jrstatus" class="muted sm" role="status"></p>`);
    const update=()=>{const payload=[];for(const n of nums){const f=options[n][Number($('#jr-'+n,sh.el).value)];$('#jrpreview-'+n,sh.el).textContent=f?f.shots.map(s=>[s.stage,s.club,s.finish].filter(Boolean).join(' · ')).join(' / '):'Not included';if(f)payload.push({hole:f.hole,shots:f.shots})}$('#jrjson',sh.el).value=JSON.stringify(payload)};
    for(const n of nums)$('#jr-'+n,sh.el).onchange=update;
    $('#jrcopy',sh.el).onclick=async()=>{update();const t=$('#jrjson',sh.el);try{await navigator.clipboard.writeText(t.value);$('#jrstatus',sh.el).textContent='Copied. Paste into the Cup scorecard’s Round Journal section.'}catch{t.focus();t.select();$('#jrstatus',sh.el).textContent='Select and copy the JSON above.'}};
    update();
  }
  function notesListHTML(c) {
    const id = c.round.id, waiting = cqLoad().filter((x) => x.round_id === id).reverse();
    const fmt = (t) => { try { return new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };
    const factHTML = (f) => {
      const bits = [f.score != null ? 'Score ' + f.score : '', f.tee_result ? 'Tee: ' + f.tee_result : '', f.putts != null ? f.putts + ' putt(s)' : '', f.gir != null ? (f.gir ? 'GIR' : 'Missed GIR') : '', f.penalties != null ? f.penalties + ' penalty stroke(s)' : '', f.sand != null ? f.sand + ' bunker shot(s)' : ''].filter(Boolean);
      const shots = Array.isArray(f.shots) ? f.shots : [];
      return `<div class="card"><b>Hole ${esc(f.hole)} · Extracted description</b>${f.summary ? `<p>${esc(f.summary)}</p>` : ''}${bits.length ? `<p class="muted sm">${esc(bits.join(' · '))}</p>` : ''}${shots.length ? `<ol style="padding-left:22px">${shots.map(s => `<li>${esc([s.stage, s.club, s.lie ? 'from ' + s.lie : '', s.finish ? 'to ' + s.finish : '', s.target_yards != null ? s.target_yards + ' yds to target' : '', s.actual_yards != null ? s.actual_yards + ' yds hit' : '', s.result].filter(Boolean).join(' · '))}</li>`).join('')}</ol>` : ''}</div>`;
    };
    const row = (hole, body, when, wait, result) => `<div class="ntrow"><div class="ntmeta"><b>Hole ${hole}</b><span class="muted sm">${wait ? 'Waiting to send' : esc(fmt(when))}</span></div><p>${esc(body)}</p>${Array.isArray(result?.facts) ? result.facts.map(factHTML).join('') : wait ? '' : '<p class="muted sm">Transcript kept; no extracted facts available.</p>'}</div>`;
    const stored = U.nlist[id] || [];
    const rows = c.holes.map(h => {
      const items = waiting.filter(x=>x.hole===h.number).map(x=>row(x.hole,x.text,x.at,true,null)).concat(stored.filter(x=>x.hole_number===h.number).map(x=>row(x.hole_number,x.body,x.created_at,false,x.result)));
      return items.length ? `<details class="card" open><summary><b>Hole ${h.number}</b> · ${items.length} description(s)</summary>${items.join('')}</details>` : '';
    }).join('');
    return rows || '<p class="muted ntempty">Nothing here yet. Describe a shot or an entire hole. Your journal stays private to you.</p>';
  }
  function notesTabHTML(c) {
    const live = c.round.status === 'in_progress', hole = c.holes[Math.min(U.hole[c.round.id] || 0, c.holes.length - 1)].number;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const box = live ? `<p class="notes-for">Unless you say otherwise, these notes are for <b>hole ${hole}</b>. To talk about another hole, say so: "on hole 3 I actually three-putted".</p>
      <div class="notes-box"><textarea id="nttext" rows="5" maxlength="2000" aria-label="Your note" placeholder="Say anything you want. Talk or type."></textarea>
        ${SR ? `<button class="mic" id="ntmic" type="button" aria-pressed="false" aria-label="Start talking" data-u="notes-mic">${icon('mic', 22)}</button>` : ''}</div>
      <p class="muted sm" id="nthint">${SR ? '' : 'Tap the microphone on your keyboard to talk.'}</p>
      <button class="btn big" data-u="notes-add">Save note</button>` : '';
    return `${box}<h3 class="nthead">Your round journal</h3>${c.players.some(p=>p.member_id===me())?'<button class="btn ghost" data-u="journal-replay">Review & copy replay facts</button>':''}<div id="ntlist">${notesListHTML(c)}</div>`;
  }
  function notesTabWire() {
    const ta = document.getElementById('nttext'); U.nt = null; if (!ta) return;
    U.nt = listenTo(ta, document.getElementById('ntmic'), document.getElementById('nthint'));
  }
  function notesAdd() {
    const c = U.cur, ta = document.getElementById('nttext'); if (!c || !ta) return;
    const text = ta.value.trim(); if (!text) { ta.focus(); return; }
    U.nt?.stop(); ta.value = '';
    notesQueue({ round_id: c.round.id, hole: c.holes[Math.min(U.hole[c.round.id] || 0, c.holes.length - 1)].number, text });
  }

  function notesQueue(n) {
    const q = cqLoad(); q.push({ id: crypto.randomUUID(), at: Date.now(), ...n }); cqSave(q);
    toast('Note saved'); notesFlush(); notesMarker(); if (onRound(n.round_id) && U.view === 'notes') redraw();
  }
  let cFlushing = false;
  async function notesFlush() {
    if (cFlushing) return; cFlushing = true;
    try {
      let q = cqLoad();
      while (q.length) {
        const op = q[0]; let data = null, error = null;
        try { ({ data, error } = await sb.functions.invoke('ai-assist', { body: { action: 'round_note', round_id: op.round_id, hole: op.hole, text: op.text } })); } catch (e) { error = e; }
        if (error) {
          const status = error?.context?.status; let msg = ''; try { msg = (await error.context.json()).error; } catch (_) {}
          if (![400, 403, 404].includes(status)) break; // no signal, too soon, or a hiccup: the note stays on the phone and goes later
          toast(msg || 'A note could not be sent.'); // this note can never be read (for example its round is gone): let it go
        } else if (data?.ok) notesApply(op, data);
        q = cqLoad().filter((x) => x.id !== op.id); cqSave(q);
        notesReload(op.round_id);
      }
    } finally { cFlushing = false; notesMarker(); }
  }

  // The facts from a note go onto my card for that hole (when its round is on screen; otherwise when it is next opened).
  function notesApply(op, data) {
    const facts = (data.facts || []).filter((f) => f && f.hole >= 1 && f.hole <= 18);
    if (!facts.length) { toast(data.read === false ? 'Note saved. It could not be read just now.' : 'Note saved'); return; }
    if (onRound(op.round_id)) notesApplyNow(op.round_id, facts);
    else { const all = jget(CAKEY, '[]'); all.push({ round_id: op.round_id, facts }); jset(CAKEY, all); }
  }
  function notesApplyPending(id) {
    const all = jget(CAKEY, '[]'), mine = all.filter((x) => x.round_id === id);
    if (!mine.length) return;
    jset(CAKEY, all.filter((x) => x.round_id !== id));
    notesApplyNow(id, mine.flatMap((x) => x.facts));
  }
  function notesApplyNow(roundId, facts) {
    const c = U.cur, mid = me(), lines = [], undo = [];
    for (const f of facts) {
      const h = c.holes.find((x) => x.number === f.hole); if (!h) continue;
      const cur = c.scores[mid]?.[f.hole], before = cur ? { ...cur } : null;
      const stats = {};
      if (f.putts != null) stats.putts = f.putts;
      if (f.tee_result && h.par > 3) stats.tee_result = f.tee_result;
      if (f.penalties != null) stats.penalties = f.penalties;
      const scored = f.score != null || !!cur;
      if (scored) {
        const patch = { ...stats };
        if (f.score != null) patch.strokes = f.score;
        if (f.gir != null) { // the green in regulation is worked out from the score and putts; only set it by hand when the note says something different
          const auto = G.gir({ strokes: f.score ?? cur.strokes, putts: stats.putts ?? cur?.putts ?? null }, h.par);
          patch.gir_override = auto === f.gir ? null : f.gir;
        }
        setScore(mid, f.hole, patch);
      } else stashPut(roundId, f.hole, { ...stats, gir: f.gir ?? null });
      const bits = [f.score != null ? `${scoreWord(f.score, h.par)} (${f.score})` : '', f.putts != null ? `${f.putts} putt${f.putts === 1 ? '' : 's'}` : '',
        f.tee_result ? `tee shot ${f.tee_result === 'fairway' ? 'in the fairway' : 'missed ' + f.tee_result}` : '', f.gir != null ? (f.gir ? 'green in regulation' : 'missed the green') : '',
        f.penalties ? `${f.penalties} penalt${f.penalties === 1 ? 'y' : 'ies'}` : ''].filter(Boolean);
      if (!bits.length) continue;
      lines.push(`<b>Hole ${f.hole}</b> ${esc(bits.join(' · '))}${scored ? '' : ' <span class="muted">(no score yet: these go on the card when you score it)</span>'}`);
      undo.push({ hole: f.hole, before, stashed: !scored });
    }
    if (!lines.length) { toast('Note saved'); return; }
    U.notesUndo = { roundId, undo };
    let el = document.getElementById('notesundo');
    if (!el) { document.body.insertAdjacentHTML('beforeend', '<div id="notesundo" class="notes-undo" role="status"></div>'); el = document.getElementById('notesundo'); }
    el.innerHTML = `<div class="cu-lines">${lines.join('<br>')}</div><button class="lk" data-u="notes-undo">Undo</button>`;
    el.classList.add('show'); clearTimeout(U.notesUndoTimer); U.notesUndoTimer = setTimeout(() => { el.classList.remove('show'); U.notesUndo = null; }, 12000);
  }
  function notesUndo() {
    const u = U.notesUndo, c = U.cur, mid = me(); if (!u || !c || !onRound(u.roundId)) return;
    for (const x of [...u.undo].reverse()) {
      if (x.stashed) { stashTake(u.roundId, x.hole); continue; }
      if (!x.before) { clearScore(mid, x.hole); continue; }
      const b = x.before;
      setScore(mid, x.hole, { strokes: b.strokes, putts: b.putts ?? null, tee_result: b.tee_result ?? null, strokes_to_green: b.strokes_to_green ?? null, penalties: b.penalties ?? null, gir_override: b.gir_override ?? null });
    }
    U.notesUndo = null; document.getElementById('notesundo')?.classList.remove('show'); toast('Note undone');
  }

  // ---- a hole playing differently today (this round only): press and hold the par on the Hole screen. A 4/5 hole nobody
  // has picked yet also asks by itself when it comes up. The course never changes; the database works out the handicaps again.
  function parSheet(n, auto) {
    const c = U.cur; if (!c || !onRound(c.round.id) || c.round.status !== 'in_progress' || !c.players.some((p) => p.member_id === me())) return;
    const r = c.round, all = G.roundHoles(c.course.holes, r), h = all.find((x) => x.number === n); if (!h) return;
    const slash = !!h.alt_par, opts = slash ? [h.base_par, h.alt_par] : [3, 4, 5, 6];
    const sis = all.map((x) => x.stroke_index).sort((a, b) => a - b);
    let par = h.unresolved ? null : h.par, siOn = false, si = h.stroke_index;
    const ask = slash ? `Hole ${n} can play as a ${h.base_par} or a ${h.alt_par}. Which is it today?` : `Is hole ${n} playing to a different par today?`;
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>${auto ? 'Later' : 'Cancel'}</button><h2>Hole ${n}</h2><button class="btn" id="pssave">Save</button></div>
      <p class="ps-q">${esc(ask)}</p><div class="segs" id="pspar" style="--n:${opts.length + (slash ? 1 : 0)}"></div>
      ${slash ? '' : `<p class="muted sm">For this round only. The card says par ${h.base_par}.</p>`}
      <label class="setrow"><span>Change this hole's handicap ranking</span><input type="checkbox" id="psion"></label>
      <div id="psirow" class="hidden"><label class="setrow"><span>Ranking (1 is the hardest)</span><select id="psi">${sis.map((v) => `<option value="${v}" ${v === h.stroke_index ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <p class="muted sm">The holes in between move up or down one.</p></div>
      <p class="ps-prev sm" id="psprev"></p>`);
    const el = sh.el;
    const newPars = () => { const o = { ...(r.hole_pars || {}) }; delete o[n]; delete o[String(n)]; if (par !== null && (slash || par !== h.base_par)) o[n] = par; return o; };
    const draw = () => {
      $('#pspar', el).innerHTML = opts.map((v) => `<button class="${par === v ? 'on' : ''}" data-p="${v}">Par ${v}</button>`).join('') + (slash ? `<button class="${par === null ? 'on' : ''}" data-p="">Don't know</button>` : '');
      $('#psirow', el).classList.toggle('hidden', !siOn);
      const lay = G.roundLayout(c.tee, c.course.holes, newPars());
      const changes = c.players.map((p) => ({ p, to: p.handicap_index_at_round === null ? null : G.courseHandicap(p.handicap_index_at_round, lay, { holesPlayed: r.holes_played, courseHoles: c.course.holes.length }) }))
        .filter((x) => x.to !== null && x.to !== x.p.course_handicap_at_round);
      $('#psprev', el).innerHTML = `${lay.estimated ? `Estimated for today: rating ${lay.course_rating.toFixed(1)}, slope ${lay.slope}, par ${lay.par_total}.` : `Rating ${lay.course_rating.toFixed(1)}, slope ${lay.slope}, par ${lay.par_total}${lay.long_layout ? ' (the card\'s numbers for this layout)' : ''}.`}
        ${changes.length ? ' Course handicaps: ' + changes.map((x) => `${esc(first(x.p.member_id))} ${fmtCH(x.p.course_handicap_at_round)} → ${fmtCH(x.to)}`).join(', ') + '.' : ' Course handicaps stay the same.'}`;
    };
    draw();
    $('#pspar', el).onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; par = b.dataset.p === '' ? null : Number(b.dataset.p); draw(); };
    $('#psion', el).onchange = (e) => { siOn = e.target.checked; draw(); };
    $('#psi', el).onchange = (e) => { si = Number(e.target.value); };
    $('[data-x]', el).onclick = () => sh.close();
    $('#pssave', el).onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        await rpc('set_round_hole', { p_round: r.id, p_hole: n, p_par: par, p_si: siOn ? si : null });
        sh.close(); await loadRound(r.id); redraw(); toast(`Hole ${n}: ${par === null ? 'par not known yet' : 'par ' + par} for this round`);
      } catch (err) { btn.disabled = false; toast(err.message || 'That did not save. Try again.'); }
    };
  }
  // a 4/5 that has not been picked: ask once when it comes up on the Hole screen
  function parAskIfOpen() {
    const c = U.cur; if (!c || U.view !== 'hole' || c.round.status !== 'in_progress' || !c.players.some((p) => p.member_id === me())) return;
    const h = c.holes[Math.min(U.hole[c.round.id] || 0, c.holes.length - 1)], key = c.round.id + ':' + h.number;
    if (!h.unresolved || U.parAsked?.[key] || document.querySelector('.sheet')) return;
    (U.parAsked = U.parAsked || {})[key] = 1;
    setTimeout(() => { if (onRound(c.round.id) && U.view === 'hole') parSheet(h.number, true); }, 350);
  }
  // press and hold (about half a second) on an element with data-hold
  let holdT = 0, holdXY = null;
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest?.('[data-hold]'); if (!t) return;
    holdXY = [e.clientX, e.clientY]; clearTimeout(holdT);
    holdT = setTimeout(() => { holdXY = null; const [k, v] = t.dataset.hold.split(':'); if (k === 'par') parSheet(Number(v)); }, 550);
  });
  const holdOff = () => { clearTimeout(holdT); holdXY = null; };
  document.addEventListener('pointerup', holdOff); document.addEventListener('pointercancel', holdOff);
  document.addEventListener('pointermove', (e) => { if (holdXY && Math.hypot(e.clientX - holdXY[0], e.clientY - holdXY[1]) > 10) holdOff(); });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-hold]')) e.preventDefault(); });

  // par for a group of holes; with a 4/5 nobody has picked yet both totals show (35/36)
  const parSumText = (hs) => { const lo = hs.reduce((a, h) => a + h.par, 0), hi = hs.reduce((a, h) => a + (h.unresolved && h.alt_par ? h.alt_par : h.par), 0); return lo === hi ? String(lo) : `${lo}/${hi}`; };
  // The whole card: every player, every hole, out, in and total.
  function cardHTML(c) {
    const H = c.holes, nine = H.length === 18;
    const groups = nine ? [H.slice(0, 9), H.slice(9)] : [H];
    const cell = (s, h) => (s?.strokes ? `<td><span class="sc ${holeClass(s.strokes, h)}">${s.strokes}</span></td>` : '<td class="muted">·</td>');
    const sum = (mid, hs) => hs.reduce((a, h) => a + (c.scores[mid]?.[h.number]?.strokes || 0), 0);
    const head = `<tr><th>Hole</th>${groups.map((g, gi) => g.map((h) => `<th>${h.number}</th>`).join('') + `<th class="t">${nine ? (gi ? 'In' : 'Out') : 'Tot'}</th>`).join('')}${nine ? '<th class="t">Tot</th>' : ''}<th class="t">Net</th></tr>
      <tr class="par"><th>Par</th>${groups.map((g) => g.map((h) => `<td>${G.parText(h)}</td>`).join('') + `<td class="t">${parSumText(g)}</td>`).join('')}${nine ? `<td class="t">${parSumText(H)}</td>` : ''}<td class="t"></td></tr>
      <tr class="si"><th>SI</th>${groups.map((g) => g.map((h) => `<td>${h.stroke_index}</td>`).join('') + '<td class="t"></td>').join('')}${nine ? '<td class="t"></td>' : ''}<td class="t"></td></tr>`;
    const rows = c.players.map((p) => {
      const mid = p.member_id, tot = sum(mid, H), ch = p.course_handicap_at_round;
      return `<tr><th>${esc(first(mid))}${ch !== null ? ` <small>${fmtCH(ch)}</small>` : ''}</th>${groups.map((g) => g.map((h) => cell(c.scores[mid]?.[h.number], h)).join('') + `<td class="t">${sum(mid, g) || ''}</td>`).join('')}${nine ? `<td class="t">${tot || ''}</td>` : ''}<td class="t">${tot && soFar(c, mid).n === H.length ? tot - (ch || 0) : ''}</td></tr>`;
    }).join('');
    return `<div class="scroll-x"><table class="sctab">${head}${rows}</table></div>
      <p class="hint"><span class="sc birdie">3</span> under par · <span class="sc bogey">5</span> over par. Small number by a name: course handicap.</p>`;
  }

  // ---------------------------------------------------------------- Standings: the leaderboard, the games, and finishing
  function standingsHTML(c) {
    const H = c.holes, complete = c.round.status === 'complete';
    const missing = c.players.map((p) => ({ p, left: H.filter((h) => !c.scores[p.member_id]?.[h.number]?.strokes).length })).filter((x) => x.left);
    const anyScores = c.players.some((p) => Object.keys(c.scores[p.member_id] || {}).length);
    // net to par over the holes each player has scored, using their strokes on those holes
    const rows = c.players.map((p) => {
      const mid = p.member_id, sc = c.scores[mid] || {}, alloc = p.course_handicap_at_round > 0 ? G.allocateStrokes(p.course_handicap_at_round, H) : {};
      let gross = 0, par = 0, got = 0, n = 0;
      let pg = 0, pgot = 0;
      for (const h of H) { const s = sc[h.number]; if (!s?.strokes) continue; gross += s.strokes; got += alloc[h.number] || 0; n++; if (!h.unresolved) { par += h.par; pg += s.strokes; pgot += alloc[h.number] || 0; } }
      if (p.course_handicap_at_round < 0 && n === H.length) got = p.course_handicap_at_round; // plus handicap: gives strokes back over the full round
      const sm = G.playerSummary(sc, H);
      const stats = p.tracks_stats ? [sm.puttHoles ? `${sm.putts} putts` : '', sm.fairwayHoles ? `fairways ${sm.fairways}/${sm.fairwayHoles}` : '', sm.girHoles ? `greens ${sm.gir}/${sm.girHoles}` : '', sm.penalties ? `${sm.penalties} penalt${sm.penalties > 1 ? 'ies' : 'y'}` : ''].filter(Boolean).join(' · ') : '';
      return { mid, gross, n, net: gross - got, netToPar: n ? pg - (n === H.length && p.course_handicap_at_round < 0 ? got : pgot) - par : null, ch: p.course_handicap_at_round, stats };
    }).sort((a, b) => (a.netToPar ?? 999) - (b.netToPar ?? 999) || a.gross - b.gross);
    let rank = 0; rows.forEach((r, k) => { r.rank = k && r.netToPar === rows[k - 1].netToPar ? '' : (rank = k + 1, String(rank)); });
    // what would change hands if the round ended now (unsettled games)
    const totals = {}; let anyMoney = false;
    for (const g of c.games) { if (g.settled_at || !Number(g.settings?.value)) continue; let res; try { res = runGame(c, g); } catch (_) { continue; } anyMoney = true; for (const id in res.money) totals[id] = G.cents((totals[id] || 0) + res.money[id]); }
    const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(v);
    return `${!complete && missing.length && anyScores ? `<div class="card warn sm">${missing.map((x) => `${esc(first(x.p.member_id))}: ${x.left} hole${x.left > 1 ? 's' : ''} to score`).join(' · ')}</div>` : ''}
      <div class="rowhead"><span class="sec" style="margin:0">The leaderboard</span><span class="kicker">Net to par</span></div>
      <div class="ruled">${rows.map((r) => `<div class="srow"><span class="pos">${r.rank}</span><div class="grow"><b class="nm">${esc(nameOf(r.mid))}</b>
          <span class="muted sm">${r.n ? `gross ${r.gross}${r.n < H.length ? ` thru ${r.n}` : ` · net ${r.net}`}` : 'no scores yet'} · plays ${fmtCH(r.ch)}${r.stats ? '<br>' + esc(r.stats) : ''}</span></div>
          <b class="big-n ${r.netToPar < 0 ? 'pos' : r.netToPar > 0 ? 'neg' : ''}">${r.netToPar === null ? '–' : G.toParText(r.netToPar)}</b></div>`).join('')}</div>
      ${anyMoney ? `<div class="rowhead"><span class="sec" style="margin:0">If it ended now</span><span class="kicker">All games</span></div>
        <div class="ruled">${c.players.filter((p) => totals[p.member_id] !== undefined).sort((a, b) => totals[b.member_id] - totals[a.member_id]).map((p) => `<div class="lrow"><b class="nm">${esc(nameOf(p.member_id))}</b><b class="${totals[p.member_id] > 0 ? 'pos' : totals[p.member_id] < 0 ? 'neg' : ''}">${sign(totals[p.member_id])}</b></div>`).join('')}</div>` : ''}
      <div class="rowhead"><span class="sec" style="margin:0">Games</span></div>
      ${gamesHTML(c)}
      <div class="finish">${complete ? `<button class="btn big ghost" data-u="status:in_progress">Reopen to fix a score</button>`
        : `<button class="btn big" data-u="status:complete">Finish the round</button>`}
      ${!anyScores ? `<button class="lk danger" data-u="delete-round">Delete this round</button>` : ''}</div>
      <p class="hint">Net is gross less the strokes each player gets on the holes played. Money only goes on the ledger: pay each other outside the app.</p>`;
  }
  async function roundStatus(st, btn) {
    const c = U.cur;
    if (st === 'complete') {
      const left = c.players.some((p) => c.holes.some((h) => !c.scores[p.member_id]?.[h.number]?.strokes));
      if (left && !confirm('Some holes have no score. Finish anyway?')) return;
      if (qLoad().some((x) => x.row.round_id === c.round.id)) return toast('Some scores are still waiting for signal. Finish once they are sent.');
    }
    btn.disabled = true;
    try { await rpc('set_round_status', { p_round: c.round.id, p_status: st }); await loadRound(c.round.id); redraw(); toast(st === 'complete' ? 'Round finished' : 'Round reopened'); }
    catch (e) { toastFail(e); btn.disabled = false; }
  }

  // ---------------------------------------------------------------- games
  const KIND_HELP = {
    skins: 'Lowest net score on a hole wins a skin; ties carry over. Each skin is paid by every other player.',
    nassau: 'Three bets between two players: front nine, back nine and the whole round. A tied bet is a push.',
    match: 'Two players, hole by hole: lower net score wins the hole. The match ends when one is more up than holes left.',
    wolf: '3 or 4 players. The Wolf rotates in tee order and picks a partner, goes Lone Wolf, or calls Blind Wolf before anyone tees off.',
  };
  const WOLF_FIELDS = [['teamWin', 'Partners win: each winner gets'], ['loneWin', 'Lone Wolf wins: the Wolf gets'], ['loneLoss', 'Lone Wolf loses: each other player gets'], ['blindWin', 'Blind Wolf wins: the Wolf gets'], ['blindLoss', 'Blind Wolf loses: each other player gets'], ['tie', 'Tied hole: everyone gets']];
  function gameCtx(c, g) {
    const players = c.players.filter((p) => g.players.includes(p.member_id)).map((p) => ({ id: p.member_id, ch: p.course_handicap_at_round }));
    const scores = {}; players.forEach((p) => { scores[p.id] = {}; for (const h of c.holes) { const s = c.scores[p.id]?.[h.number]; if (s?.strokes) scores[p.id][h.number] = s.strokes; } });
    return { holes: c.holes, players, scores };
  }
  function wolfPicks(c, g) { const out = {}; c.wolf.filter((w) => w.game_id === g.id).forEach((w) => { out[w.hole_number] = { wolf: w.wolf, choice: w.choice, partner: w.partner }; }); return out; }
  function runGame(c, g) { return G.GAMES[g.kind].run(gameCtx(c, g), g.settings || {}, wolfPicks(c, g)); }
  function gameTitle(g) {
    const s = g.settings || {}, parts = [G.GAMES[g.kind].name, `${s.pct ?? 100}% handicap`];
    if (Number(s.value)) parts.push(`${money(s.value)} ${g.kind === 'skins' ? 'a skin' : g.kind === 'wolf' ? 'a point' : g.kind === 'nassau' ? 'a bet' : 'the match'}`);
    return parts.join(' · ');
  }
  function gamesHTML(c) {
    const can = c.players.some((p) => p.member_id === me());
    const list = c.games.map((g) => {
      let res; try { res = runGame(c, g); } catch (e) { res = null; }
      const ids = c.players.map((p) => p.member_id).filter((id) => g.players.includes(id));
      const status = !res ? '' : g.kind === 'match' ? (res.result ? `${esc(res.leader ? first(res.leader) : '')} ${esc(res.result)}` : `${res.leader ? esc(first(res.leader)) + ' ' : ''}${esc(res.status)} after ${res.played}`)
        : g.kind === 'nassau' ? ['front', 'back', 'overall'].map((k) => `${k === 'overall' ? 'Overall' : k === 'front' ? 'Front' : 'Back'}: ${res[k].leader ? esc(first(res[k].leader)) + ' ' : ''}${esc(res[k].status)}`).join(' · ')
        : g.kind === 'skins' ? `Through hole ${res.through || 0}${res.unclaimed ? ` · ${res.unclaimed} skin${res.unclaimed > 1 ? 's' : ''} not won` : ''}`
        : `${res.rows.filter((x) => x.result).length} of ${res.rows.length} holes played`;
      const table = res ? `<table class="gtab"><tr><th></th><th>${g.kind === 'skins' ? 'Skins' : g.kind === 'wolf' ? 'Points' : g.kind === 'nassau' ? 'Bets won' : 'Won'}</th><th>Strokes</th>${Number(g.settings?.value) ? '<th>Money</th>' : ''}</tr>
        ${ids.map((id) => `<tr><td>${esc(nameOf(id))}</td><td>${res.points[id] ?? 0}</td><td>${res.strokes?.[id] ?? 0}</td>${Number(g.settings?.value) ? `<td class="${res.money[id] > 0 ? 'pos' : res.money[id] < 0 ? 'neg' : ''}">${res.money[id] > 0 ? '+' : res.money[id] < 0 ? '−' : ''}${money(res.money[id])}</td>` : ''}</tr>`).join('')}</table>` : '';
      return `<div class="card game"><div class="g-head"><b>${esc(gameTitle(g))}</b>${g.settled_at ? '<span class="chip built">Settled</span>' : ''}</div>
        <p class="muted sm">${status}</p>${table}
        ${g.kind === 'wolf' ? '<p class="muted sm">Wolf calls are made on each hole under Holes.</p>' : ''}
        ${can && !g.settled_at ? `<div class="g-actions"><button class="lk" data-u="game-edit:${g.id}">Settings</button><button class="lk muted" data-u="game-rm:${g.id}">Remove</button>
          ${c.round.status === 'complete' ? `<button class="btn" data-u="game-settle:${g.id}">Settle up</button>` : ''}</div>` : ''}</div>`;
    }).join('');
    return `${list || `<p class="muted empty-s">No games yet. Add Skins, a Nassau, a match or Wolf. They all use the same scores, so add them any time, even after the round.</p>`}
      ${can ? `<button class="btn big ghost" data-u="game-add">${icon('plus', 18)}Add a game</button>` : ''}
      <p class="hint">Strokes: each player's course handicap times the game's percentage, given by the lowest player to the others on the hardest holes first.</p>`;
  }
  function gameSheet(g) {
    const c = U.cur, editing = !!g;
    const s = { pct: 100, value: 0, carryover: true, ...G.WOLF_DEFAULTS, ...(g?.settings || {}) };
    let kind = g?.kind || 'skins';
    let chosen = g ? [...g.players] : c.players.map((p) => p.member_id);
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Cancel</button><h2>${editing ? 'Game settings' : 'Add a game'}</h2><button class="btn" id="gsave">${editing ? 'Save' : 'Add'}</button></div><div id="gform"></div><p class="err" id="gerr"></p>`);
    const draw = () => {
      const meta = G.GAMES[kind];
      $('#gform', sh.el).innerHTML = `${editing ? '' : `<div class="pills">${Object.entries(G.GAMES).map(([k, m]) => `<button class="pill ${k === kind ? 'on' : ''}" data-k="${k}" ${c.players.length < m.min || (m.eighteen && c.holes.length !== 18) ? 'disabled' : ''}>${m.name}</button>`).join('')}</div>`}
        <p class="muted sm">${KIND_HELP[kind]}</p>
        ${editing ? '' : `<label class="lbl">Who is playing (${meta.min === meta.max ? meta.min : meta.min + ' to ' + meta.max})</label><div class="pills">${c.players.map((p) => `<button class="pill ${chosen.includes(p.member_id) ? 'on' : ''}" data-p="${p.member_id}">${esc(nameOf(p.member_id))}</button>`).join('')}</div>`}
        <label class="lbl">Handicap allowance</label><div class="row"><input class="opt-in" type="number" inputmode="numeric" id="gpct" min="0" max="100" value="${s.pct}"> <span class="muted">% (0 = straight up)</span></div>
        <details ${Number(s.value) ? 'open' : ''}><summary class="muted sm">Optional stakes</summary><div class="row"><span>$</span><input class="opt-in" type="number" inputmode="decimal" id="gval" min="0" max="1000" step="0.5" value="${Number(s.value) || 0}"><span class="muted">${kind === 'skins' ? 'a skin' : kind === 'wolf' ? 'a point' : kind === 'nassau' ? 'a segment' : 'the match'}</span></div></details>
        ${kind === 'skins' ? `<label class="spin-check"><input type="checkbox" id="gcarry" ${s.carryover !== false ? 'checked' : ''}> Tied holes carry over</label>` : ''}
        ${kind === 'wolf' ? `<label class="lbl">Points</label>${WOLF_FIELDS.map(([f, l]) => `<div class="row wrow"><span class="grow sm">${l}</span><input class="opt-in" type="number" inputmode="numeric" min="0" max="10" data-w="${f}" value="${s[f]}"></div>`).join('')}` : ''}`;
    };
    draw();
    sh.el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-k],[data-p],[data-x]'); if (!t) return;
      if ('x' in t.dataset) return sh.close();
      if (t.dataset.k) { kind = t.dataset.k; const m = G.GAMES[kind]; if (chosen.length > m.max) chosen = chosen.slice(0, m.max); }
      if (t.dataset.p) chosen = chosen.includes(t.dataset.p) ? chosen.filter((x) => x !== t.dataset.p) : [...chosen, t.dataset.p];
      draw();
    });
    $('#gsave', sh.el).onclick = async (e) => {
      const btn = e.target, err = $('#gerr', sh.el); err.textContent = '';
      const set = { pct: Number($('#gpct', sh.el).value), value: Number($('#gval', sh.el).value) || 0 };
      if (kind === 'skins') set.carryover = $('#gcarry', sh.el).checked;
      if (kind === 'wolf') sh.el.querySelectorAll('[data-w]').forEach((i) => { set[i.dataset.w] = Number(i.value) || 0; });
      const m = G.GAMES[kind];
      if (!editing && (chosen.length < m.min || chosen.length > m.max)) { err.textContent = `${m.name} needs ${m.min === m.max ? m.min : m.min + ' to ' + m.max} players.`; return; }
      btn.disabled = true;
      try {
        if (editing) await rpc('update_game_settings', { p_game: g.id, p_settings: set });
        else await rpc('add_game', { p_round: c.round.id, p_kind: kind, p_players: c.players.map((p) => p.member_id).filter((id) => chosen.includes(id)), p_settings: set });
        sh.close(); await loadRound(c.round.id); redraw();
      } catch (x) { err.textContent = x.message; btn.disabled = false; }
    };
  }
  async function gameAct(v, btn) {
    const c = U.cur, [k, id] = v.split(':'), g = c.games.find((x) => x.id === id);
    if (k === 'game-add') return gameSheet(null);
    if (k === 'game-edit') return gameSheet(g);
    if (k === 'game-rm') { if (!confirm('Remove this game? The scores stay.')) return; try { await rpc('remove_game', { p_game: id }); await loadRound(c.round.id); redraw(); } catch (e) { toastFail(e); } return; }
    if (k === 'game-settle') {
      const res = runGame(c, g);
      let pays; try { pays = G.settle(res.money); } catch (e) { return toast('The amounts do not add up. Check the game settings.'); }
      const text = pays.length ? pays.map((p) => `${first(p.from)} pays ${first(p.to)} ${money(p.amount)}`).join('\n') : 'Nobody owes anything.';
      if (!res.done && !confirm('This game is not finished (some holes have no result). Settle anyway?')) return;
      if (!confirm(`${text}\n\nAdd this to the ledger?`)) return;
      btn.disabled = true;
      try { await rpc('settle_game', { p_game: id, p_entries: pays }); await loadRound(c.round.id); redraw(); toast(pays.length ? 'Added to the ledger' : 'Settled'); }
      catch (e) { toastFail(e); btn.disabled = false; }
    }
  }
  async function wolfAct(v) {
    const [, gid, hole, wolf, choice] = v.split(':');
    const [ch, partner] = choice.startsWith('partner-') ? ['partner', choice.slice(8)] : [choice === 'clear' ? null : choice, null];
    const c = U.cur;
    c.wolf = c.wolf.filter((w) => !(w.game_id === gid && w.hole_number === +hole));
    if (ch) c.wolf.push({ game_id: gid, hole_number: +hole, wolf, choice: ch, partner });
    redraw();
    try { await rpc('set_wolf_hole', { p_game: gid, p_hole: +hole, p_wolf: wolf, p_choice: ch, p_partner: partner }); }
    catch (e) { toastFail(e); await loadRound(c.round.id).catch(() => {}); redraw(); }
  }

  // ---------------------------------------------------------------- courses
  async function coursesView(r) {
    page(r, 'courses', loading());
    await loadCourses(true);
    if (B.route().u?.[0] !== 'courses' || B.route().u[1]) return;
    $('#uv').innerHTML = `<div class="searchbar">${icon('search', 18)}<input id="csearch" type="search" placeholder="Search courses" autocomplete="off" value="${esc(U.csearch || '')}"></div>
      <div id="clist"></div><button class="btn big" data-go="#/use/courses/new">${icon('plus', 20)}Add a course</button>`;
    drawCourseList();
  }
  function drawCourseList() {
    const q = (U.csearch || '').trim().toLowerCase();
    const list = U.courses.filter((c) => !q || `${c.name} ${c.location || ''}`.toLowerCase().includes(q));
    const el = $('#clist'); if (!el) return;
    el.innerHTML = list.length ? list.map((c) => `<button class="rcard" data-go="#/use/courses/${c.id}"><div class="rc-main"><b>${esc(c.name)} ${c.verified ? `<span class="chip built">Verified</span>` : ''}</b>
      <span class="muted sm">${c.location ? esc(c.location) + ' · ' : ''}${c.holes.length} holes · par ${c.holes.reduce((a, h) => a + h.par, 0)} · ${c.tees.map((t) => esc(t.name)).join(', ')}</span></div>${icon('right', 20)}</button>`).join('')
      : `<p class="muted empty-s">${q ? 'No course matches. Add it below.' : 'No courses yet. Add the first one: scan the scorecard or type it in.'}</p>`;
  }
  async function courseView(r, id) {
    page(r, 'courses', loading(), { hash: '#/use/courses', label: 'Courses' });
    await loadMembers();
    const [c, edits, played, yards] = await Promise.all([
      sb.from('courses').select('*, tees(*), holes(*)').eq('id', id).maybeSingle().then(ok),
      sb.from('course_edits').select('*').eq('course_id', id).order('created_at', { ascending: false }).limit(30).then(ok),
      sb.from('rounds').select('id', { count: 'exact', head: true }).eq('course_id', id),
      null,
    ]);
    if (!c) throw new Error('That course was not found.');
    c.holes.sort((a, b) => a.number - b.number);
    const yq = c.tees.length ? ok(await sb.from('hole_yards').select('*').in('tee_id', c.tees.map((t) => t.id))) : [];
    const yd = (t, n) => yq.find((y) => y.tee_id === t.id && y.number === n)?.yards ?? '';
    const groups = c.holes.length === 18 ? [c.holes.slice(0, 9), c.holes.slice(9)] : [c.holes];
    // Each nine is its own outlined box with a heading and its par (front 9 and back 9 stand apart).
    const nineHead = (g, gi, n) => (n > 1 ? `<div class="nine-h"><b>${gi ? 'Back 9' : 'Front 9'}</b><span class="muted sm">par ${g.reduce((a, h) => a + h.par, 0)}</span></div>` : '');
    const tbl = groups.map((g, gi) => `<div class="card scroll-x nine">${nineHead(g, gi, groups.length)}<table class="sctab small"><tr><th>Hole</th>${g.map((h) => `<th>${h.number}</th>`).join('')}</tr>
      <tr class="par"><th>Par</th>${g.map((h) => `<td>${h.alt_par ? h.par + '/' + h.alt_par : h.par}</td>`).join('')}</tr><tr class="si"><th>SI</th>${g.map((h) => `<td>${h.stroke_index}</td>`).join('')}</tr>
      ${c.tees.map((t) => `<tr><th>${esc(t.name)}</th>${g.map((h) => `<td>${yd(t, h.number)}</td>`).join('')}</tr>`).join('')}</table></div>`).join('');
    const ACTION = { created: 'added it', edited: 'edited it', verified: 'marked it verified', corrected: 'made a correction' };
    $('#uv').innerHTML = `<h2 class="ttl">${esc(c.name)} ${c.verified ? `<span class="chip built">Verified</span>` : ''}</h2>
      <p class="muted" style="margin:-6px 4px 10px">${c.location ? esc(c.location) + ' · ' : ''}${c.holes.length} holes · par ${c.holes.reduce((a, h) => a + h.par, 0)}${played.count ? ` · played ${played.count} time${played.count > 1 ? 's' : ''}` : ''}</p>
      <div class="card">${c.tees.map((t) => `<div class="tee-row"><b>${esc(t.name)}</b><span class="muted">Rating ${t.course_rating} · Slope ${t.slope} · Par ${t.par_total}${t.alt_slope ? ` · at par ${t.par_total + c.holes.reduce((a, h) => a + (h.alt_par ? h.alt_par - h.par : 0), 0)}: ${Number(t.alt_course_rating).toFixed(1)} / ${t.alt_slope}` : ''}</span></div>`).join('')}</div>
      ${tbl}
      ${c.verified ? '' : `<div class="card warn">Not verified yet. Check it against the card at the course, then <button class="lk" data-u="verify:${c.id}">mark it verified</button>.</div>`}
      <button class="btn big ghost" data-go="#/use/courses/${c.id}/edit">${played.count ? 'Report a correction' : 'Edit this course'}</button>
      <button class="btn big" data-u="play-here:${c.id}">Start a round here</button>
      <h3 class="sec">History</h3><div class="card">${edits.map((e) => `<div class="hist"><span>${esc(nameOf(e.member_id))} ${ACTION[e.action] || esc(e.action)}${e.flagged ? ' <span class="chip ready">Correction</span>' : ''}${e.reason ? `: ${esc(e.reason)}` : ''}</span><span class="muted sm">${esc(B.ago(e.created_at))}</span></div>`).join('') || '<p class="muted">Nothing yet.</p>'}</div>`;
  }

  // The course editor: typing a card in, checking a scanned one, or correcting a course. Nothing is saved until Save,
  // and the same checks as the database are shown as you type.
  function blankDraft(n = 18) {
    return { id: null, name: '', location: '', holes: n, hole_list: Array.from({ length: n }, (_, i) => ({ number: i + 1, par: '', stroke_index: '' })), tees: [{ id: null, name: '', course_rating: '', slope: '', yards: {} }], source: 'manual', notes: [], played: 0, reason: '', confirmedNew: false };
  }
  async function courseEditView(r, id) {
    page(r, 'courses', loading(), { hash: id ? '#/use/courses/' + id : '#/use/courses', label: id ? 'Course' : 'Courses' });
    await loadCourses();
    if (id && U.draft?.id !== id) {
      const c = ok(await sb.from('courses').select('*, tees(*), holes(*)').eq('id', id).single());
      const yq = c.tees.length ? ok(await sb.from('hole_yards').select('*').in('tee_id', c.tees.map((t) => t.id))) : [];
      const played = (await sb.from('rounds').select('id', { count: 'exact', head: true }).eq('course_id', id)).count || 0;
      U.draft = { id, name: c.name, location: c.location || '', holes: c.holes.length, source: 'manual', notes: [], played, reason: '', confirmedNew: true,
        hole_list: c.holes.sort((a, b) => a.number - b.number).map((h) => ({ number: h.number, par: h.par, alt_par: h.alt_par || null, stroke_index: h.stroke_index })),
        tees: c.tees.map((t) => ({ id: t.id, name: t.name, course_rating: t.course_rating, slope: t.slope, alt_course_rating: t.alt_course_rating ?? '', alt_slope: t.alt_slope ?? '', yards: Object.fromEntries(yq.filter((y) => y.tee_id === t.id).map((y) => [y.number, y.yards])) })) };
    }
    if (!id && (!U.draft || U.draft.id)) U.draft = null;
    if (!U.draft) return drawAddChoice();
    drawEditor();
  }
  function drawAddChoice() {
    $('#uv').innerHTML = `<h2 class="ttl">Add a course</h2>
      <div class="card choice"><button class="ch" data-u="scan">${icon('camera', 28)}<b>Scan the scorecard</b><span class="muted sm">Take a photo of a blank card, or choose one you already have (front and back if needed). You check every number before it is saved.</span></button></div>
      <div class="card choice"><button class="ch" data-u="type-in">${icon('edit', 28)}<b>Type it in</b><span class="muted sm">Pars, stroke indexes, and the rating and slope for each set of tees.</span></button></div>
      <input type="file" id="scanfile" accept="image/*" multiple class="hidden">
      <p class="err" id="scanerr"></p>`;
  }
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  function draftCard(d) {
    const parSum = d.hole_list.reduce((a, h) => a + (num(h.par) || 0), 0);
    return { name: d.name, holeCount: d.holes,
      holes: d.hole_list.map((h) => ({ number: h.number, par: num(h.par), stroke_index: num(h.stroke_index), ...(h.alt_par ? { alt_par: num(h.alt_par) } : {}) })),
      tees: d.tees.map((t) => ({ name: t.name, course_rating: num(t.course_rating), slope: num(t.slope), par_total: parSum, yards: t.yards,
        alt_course_rating: d.hole_list.some((h) => h.alt_par) && t.alt_course_rating !== '' && t.alt_course_rating != null ? num(t.alt_course_rating) : null,
        alt_slope: d.hole_list.some((h) => h.alt_par) && t.alt_slope !== '' && t.alt_slope != null ? num(t.alt_slope) : null })) };
  }
  function drawEditor() {
    const d = U.draft, n = d.holes;
    const groups = n === 18 ? [d.hole_list.slice(0, 9), d.hole_list.slice(9)] : [d.hole_list];
    const inp = (f, i, v, cls = '') => `<input class="ci ${cls}" inputmode="numeric" data-f="${f}:${i}" value="${esc(v ?? '')}">`;
    // par: 3 to 6, or a hole that plays two ways (3/4, 4/5, 5/6)
    const parSel = (h) => { const cur = h.alt_par ? `${h.par}/${h.alt_par}` : String(h.par ?? ''); return `<select class="ci psel" data-f="par:${h.number - 1}" aria-label="Par for hole ${h.number}"><option value=""></option>${['3', '4', '5', '6', '3/4', '4/5', '5/6'].map((v) => `<option ${v === cur ? 'selected' : ''}>${v}</option>`).join('')}</select>`; };
    const slashN = d.hole_list.filter((h) => h.alt_par).length, longPar = d.hole_list.reduce((a, h) => a + (num(h.alt_par || h.par) || 0), 0), shortPar = d.hole_list.reduce((a, h) => a + (num(h.par) || 0), 0);
    $('#uv').innerHTML = `<h2 class="ttl">${d.id ? (d.played ? 'Correct this course' : 'Edit course') : 'New course'}</h2>
      ${d.source === 'scan' ? `<div class="card ai-card"><b>Read from your photo.</b> Check every number against the card. Nothing is saved until you tap Save.${d.notes.length ? `<ul>${d.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${d.played ? `<div class="card warn">Rounds have been played here, so this change is marked as a correction and needs a reason. Finished rounds keep their own handicaps.</div>` : ''}
      <div class="card form"><label>Course name</label><input data-f="name" value="${esc(d.name)}" maxlength="80" autocomplete="off">
        <label>Town or area (optional)</label><input data-f="location" value="${esc(d.location)}" maxlength="80">
        ${d.id ? '' : `<label>Holes</label><div class="pills"><button class="pill ${n === 18 ? 'on' : ''}" data-u="holes:18">18</button><button class="pill ${n === 9 ? 'on' : ''}" data-u="holes:9">9</button></div>`}</div>
      ${groups.map((g, gi) => `<div class="card scroll-x nine">${groups.length > 1 ? `<div class="nine-h"><b>${gi ? 'Back 9' : 'Front 9'}</b></div>` : ''}<table class="sctab edit"><tr><th>Hole</th>${g.map((h) => `<th>${h.number}</th>`).join('')}</tr>
        <tr><th>Par</th>${g.map((h) => `<td>${parSel(h)}</td>`).join('')}</tr>
        <tr><th>SI</th>${g.map((h) => `<td>${inp('si', h.number - 1, h.stroke_index)}</td>`).join('')}</tr></table></div>`).join('')}
      <p class="muted sm" style="margin:0 4px 10px">SI is the stroke index (the "Handicap" or "HCP" row): 1 is the hardest hole. A hole that plays two ways (the tee is sometimes moved): pick 3/4, 4/5 or 5/6.</p>
      <h3 class="sec">Tees</h3>
      ${d.tees.map((t, i) => `<div class="card form tee-ed"><div class="row"><input data-f="tname:${i}" value="${esc(t.name)}" placeholder="Name (e.g. Blue)" maxlength="30">
          ${d.tees.length > 1 ? `<button class="icb" data-u="tee-rm:${i}" aria-label="Remove these tees">${icon('trash', 18)}</button>` : ''}</div>
        <div class="row"><label class="grow">Rating<input data-f="rating:${i}" inputmode="decimal" value="${esc(t.course_rating)}" placeholder="${n === 18 ? '71.2' : '35.6'}"></label>
          <label class="grow">Slope<input data-f="slope:${i}" inputmode="numeric" value="${esc(t.slope)}" placeholder="130"></label></div>
        ${slashN ? `<p class="muted sm alt-l">${slashN === 1 ? 'With that hole' : 'With those holes'} at the longer par (par ${longPar}; above is par ${shortPar}). Leave empty if not known: it is estimated.</p>
        <div class="row"><label class="grow">Rating<input data-f="arating:${i}" inputmode="decimal" value="${esc(t.alt_course_rating ?? '')}"></label>
          <label class="grow">Slope<input data-f="aslope:${i}" inputmode="numeric" value="${esc(t.alt_slope ?? '')}"></label></div>` : ''}
        <details ${Object.keys(t.yards || {}).length ? 'open' : ''}><summary class="sm">Yardages (optional)</summary><div class="scroll-x">${groups.map((g) => `<table class="sctab edit"><tr>${g.map((h) => `<th>${h.number}</th>`).join('')}</tr><tr>${g.map((h) => `<td><input class="ci w" inputmode="numeric" data-f="yd:${i}:${h.number}" value="${esc(t.yards?.[h.number] ?? '')}"></td>`).join('')}</tr></table>`).join('')}</div></details></div>`).join('')}
      ${d.tees.length < 8 ? `<button class="lk" data-u="tee-add">${icon('plus', 16)} Add another set of tees</button>` : ''}
      ${d.played ? `<div class="card form"><label>What was wrong? (needed)</label><input data-f="reason" value="${esc(d.reason)}" maxlength="300" placeholder="e.g. Hole 7 stroke index is 17, not 7"></div>` : ''}
      <div class="card problems" id="cprob"></div>
      <div id="csimilar"></div>
      <button class="btn big" data-u="course-save">Save course</button>
      <button class="lk muted" data-u="course-cancel">Cancel</button>`;
    checkDraft();
  }
  function checkDraft() {
    const d = U.draft, card = draftCard(d), probs = G.checkCard(card), box = $('#cprob');
    card.tees.forEach((t, i) => {
      const r = t.alt_course_rating, sl = t.alt_slope;
      if ((r === null) !== (sl === null) || (r !== null && !(r >= 27 && r <= 80)) || (sl !== null && !(sl >= 55 && sl <= 155))) probs.push({ where: 'alt', row: i, message: `${t.name || 'Tees'}: for the longer layout give a rating and a slope (55 to 155), or leave both empty.` });
    });
    if (!box) return probs;
    document.querySelectorAll('#uv .bad').forEach((x) => x.classList.remove('bad'));
    for (const p of probs) {
      if (p.where === 'par' && p.row) $(`[data-f="par:${p.row - 1}"]`)?.classList.add('bad');
      if (p.where === 'stroke_index' && p.row) $(`[data-f="si:${p.row - 1}"]`)?.classList.add('bad');
      if (p.where === 'tees' && p.row !== undefined) ['tname', 'rating', 'slope'].forEach((f) => $(`[data-f="${f}:${p.row}"]`)?.classList.add('bad'));
      if (p.where === 'name') $('[data-f="name"]')?.classList.add('bad');
      if (p.where === 'alt') ['arating', 'aslope'].forEach((f) => $(`[data-f="${f}:${p.row}"]`)?.classList.add('bad'));
    }
    const uniq = [...new Set(probs.map((p) => p.message))];
    box.innerHTML = uniq.length ? `<b>To fix before saving</b><ul>${uniq.slice(0, 8).map((m) => `<li>${esc(m)}</li>`).join('')}</ul>${uniq.length > 8 ? `<p class="muted sm">and ${uniq.length - 8} more</p>` : ''}` : `<b class="okc">${icon('check', 16)} Everything checks out</b>`;
    box.classList.toggle('bad-box', !!uniq.length);
    return probs;
  }
  function draftInput(el) {
    const d = U.draft, [f, i, n] = el.dataset.f.split(':');
    if (f === 'name' || f === 'location' || f === 'reason') d[f] = el.value;
    else if (f === 'par') { const [p, a] = el.value.trim().split('/'); const had = d.hole_list.some((h) => h.alt_par); d.hole_list[+i].par = p || ''; d.hole_list[+i].alt_par = a || null; if (had !== d.hole_list.some((h) => h.alt_par)) { drawEditor(); return; } }
    else if (f === 'arating') d.tees[+i].alt_course_rating = el.value.trim();
    else if (f === 'aslope') d.tees[+i].alt_slope = el.value.trim();
    else if (f === 'si') d.hole_list[+i].stroke_index = el.value.trim();
    else if (f === 'tname') d.tees[+i].name = el.value;
    else if (f === 'rating') d.tees[+i].course_rating = el.value.trim();
    else if (f === 'slope') d.tees[+i].slope = el.value.trim();
    else if (f === 'yd') { const v = el.value.trim(); if (v) d.tees[+i].yards[n] = v; else delete d.tees[+i].yards[n]; }
    if (f === 'name') { d.confirmedNew = false; $('#csimilar').innerHTML = ''; }
    checkDraft();
  }
  async function saveCourse(btn) {
    const d = U.draft;
    if (checkDraft().length) { $('#cprob')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return toast('Fix the highlighted items first.'); }
    if (d.played && !d.reason.trim()) { $('[data-f="reason"]')?.classList.add('bad'); return toast('Say what was wrong, so the group knows.'); }
    if (!d.id && !d.confirmedNew) {
      const sim = G.similarCourses(d.name, U.courses || []);
      if (sim.length) {
        $('#csimilar').innerHTML = `<div class="card warn"><b>Is this ${esc(sim[0].name)}${sim[0].location ? ' (' + esc(sim[0].location) + ')' : ''}?</b>
          <p class="sm">${sim.length > 1 ? `Also similar: ${sim.slice(1, 4).map((x) => esc(x.name)).join(', ')}.` : ''} It may already be in the app.</p>
          <div class="row"><button class="btn ghost" data-go="#/use/courses/${sim[0].id}">Yes, use it</button><button class="btn" data-u="confirm-new">No, it's a different course</button></div></div>`;
        $('#csimilar').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    const card = draftCard(d);
    const payload = { id: d.id, name: d.name.trim(), location: d.location.trim(), holes: d.holes, source: d.source, reason: d.reason.trim() || null,
      hole_list: card.holes, tees: d.tees.map((t, i) => ({ id: t.id, name: t.name.trim(), course_rating: card.tees[i].course_rating, slope: card.tees[i].slope, par_total: card.tees[i].par_total,
        alt_course_rating: card.tees[i].alt_course_rating, alt_slope: card.tees[i].alt_slope, yards: Object.fromEntries(Object.entries(t.yards || {}).map(([k, v]) => [k, Number(v)])) })) };
    btn.disabled = true; btn.dataset.busy = '1';
    try {
      const id = await rpc('save_course', { p: payload });
      U.draft = null; U.courses = null; toast(d.id ? 'Course updated' : 'Course added');
      go('#/use/courses/' + id);
    } catch (e) { toastFail(e); btn.disabled = false; delete btn.dataset.busy; }
  }

  // Scan: shrink the photo (big enough to read), upload it to your own folder, ask the assistant to read it, then delete it.
  async function shrinkFor(file, max = 2000) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.88));
  }
  async function scanFiles(files) {
    const err = $('#scanerr'); if (err) err.textContent = '';
    files = [...files].slice(0, 2); if (!files.length) return;
    U.scanning = true;
    $('#uv').insertAdjacentHTML('afterbegin', `<div class="card ai-card" id="scanning"><span class="reading">${icon('sparkle', 18)} Reading the card<span class="dots"><i></i><i></i><i></i></span></span><p class="muted sm">This takes about half a minute.</p></div>`);
    document.querySelectorAll('.choice').forEach((x) => x.classList.add('hidden'));
    const paths = [];
    try {
      for (const f of files) {
        const blob = await shrinkFor(f), path = `${me()}/${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        paths.push(path);
      }
      const { data, error } = await sb.functions.invoke('ai-assist', { body: { action: 'scan_card', paths } });
      if (error) { let m = ''; try { m = (await error.context.json()).error; } catch (_) {} throw new Error(m || 'The card could not be read right now.'); }
      if (!data?.ok) throw new Error(data?.unreadable ? `The photo could not be read (${data.unreadable}). Try again in good light, or type it in.` : 'The card could not be read.');
      const dr = data.draft, n = dr.holes || 18, base = blankDraft(n);
      U.draft = { ...base, name: dr.name || '', location: dr.location || '', source: 'scan', notes: dr.notes || [],
        hole_list: base.hole_list.map((h) => { const x = (dr.hole_list || []).find((y) => y.number === h.number) || {}; return { number: h.number, par: x.par ?? '', stroke_index: x.stroke_index ?? '' }; }),
        tees: (dr.tees || []).length ? dr.tees.map((t) => ({ id: null, name: t.name || '', course_rating: t.course_rating ?? '', slope: t.slope ?? '', yards: t.yards || {} })) : base.tees };
      if (B.route().u?.[1] === 'new') drawEditor();
    } catch (e) {
      $('#scanning')?.remove(); document.querySelectorAll('.choice').forEach((x) => x.classList.remove('hidden'));
      const el = $('#scanerr'); if (el) el.textContent = e.message; else toastFail(e);
    } finally {
      U.scanning = false;
      if (paths.length) sb.storage.from('photos').remove(paths).catch(() => {}); // the photo was only needed for reading
    }
  }

  // ---------------------------------------------------------------- the ledger (who owes whom)
  async function tabView(r) {
    page(r, 'ledger', loading());
    await loadMembers(true);
    const entries = await all(() => sb.from('ledger_entries').select('*').order('created_at', { ascending: false }));
    if (!['ledger', 'tab'].includes(B.route().u?.[0])) return;
    U.entries = entries;
    drawTab();
  }
  function drawTab() {
    const open = U.entries.filter((e) => !e.voided && !e.settled);
    const { net, payments } = G.balances(open.map((e) => ({ from: e.from_member, to: e.to_member, amount: e.amount })));
    const mine = {}; // what each person and I owe each other, from my side (+ they owe me)
    open.forEach((e) => { if (e.to_member === me()) mine[e.from_member] = (mine[e.from_member] || 0) + Number(e.amount); if (e.from_member === me()) mine[e.to_member] = (mine[e.to_member] || 0) - Number(e.amount); });
    const myNet = net[me()] || 0;
    const pairs = Object.entries(mine).map(([id, v]) => [id, G.cents(v)]).filter(([, v]) => v);
    const row = (e) => `<div class="lrow ${e.voided ? 'void' : ''}"><div class="grow"><b>${esc(first(e.from_member))} owes ${esc(first(e.to_member))} ${money(e.amount)}</b>
      <span class="muted sm">${e.note ? esc(e.note) + ' · ' : ''}${esc(B.ago(e.created_at))}${e.settled ? ' · paid' : ''}${e.voided ? ' · voided' : ''}</span></div>
      ${!e.voided && (e.from_member === me() || e.to_member === me() || B.S.me.is_admin) ? `<button class="lk sm" data-u="paid:${e.id}:${e.settled ? 0 : 1}">${e.settled ? 'Not paid' : 'Paid'}</button>` : ''}
      ${!e.voided && !e.settled && (e.from_member === me() || e.to_member === me() || e.created_by === me() || B.S.me.is_admin) ? `<button class="icb" data-u="void:${e.id}" aria-label="Void">${icon('trash', 16)}</button>` : ''}</div>`;
    $('#uv').innerHTML = `<div class="card hero"><span class="muted sm">Your balance</span><div class="big-n ${myNet > 0 ? 'pos' : myNet < 0 ? 'neg' : ''}">${myNet > 0 ? '+' : myNet < 0 ? '−' : ''}${money(myNet)}</div>
        <span class="sm">${myNet > 0 ? 'You are owed money' : myNet < 0 ? 'You owe money' : 'All square'}</span></div>
      ${pairs.length ? `<div class="card">${pairs.map(([id, v]) => `<div class="lrow"><div class="grow">${v > 0 ? `<b>${esc(nameOf(id))}</b> owes you ${money(v)}` : `You owe <b>${esc(nameOf(id))}</b> ${money(v)}`}</div><button class="btn ghost" data-u="settle-with:${id}">Settle up</button></div>`).join('')}</div>` : ''}
      ${payments.length ? `<h3 class="sec">Simplest way to square the group</h3><div class="card">${payments.map((p) => `<div class="lrow"><span>${esc(nameOf(p.from))} pays ${esc(nameOf(p.to))}</span><b>${money(p.amount)}</b></div>`).join('')}</div>` : ''}
      <button class="btn big ghost" data-u="tab-add">${icon('plus', 18)}Add something to the ledger</button>
      <h3 class="sec">Not paid yet</h3><div class="card">${open.map(row).join('') || '<p class="muted">Nothing owed.</p>'}</div>
      <details class="card"><summary>Paid and voided</summary>${U.entries.filter((e) => e.voided || e.settled).slice(0, 60).map(row).join('') || '<p class="muted">Nothing yet.</p>'}</details>
      <p class="hint">The ledger only keeps count. Pay each other however you like, then mark it paid. Games add to it when they are settled.</p>`;
  }
  async function tabAct(v, btn) {
    const [k, id, on] = v.split(':');
    try {
      if (k === 'paid') await rpc('set_ledger_settled', { p_entry: id, p_settled: on === '1' });
      if (k === 'void') { if (!confirm('Void this entry? It stays in the history, crossed out.')) return; await rpc('void_ledger_entry', { p_entry: id }); }
      if (k === 'settle-with') {
        const list = U.entries.filter((e) => !e.voided && !e.settled && ((e.from_member === id && e.to_member === me()) || (e.from_member === me() && e.to_member === id)));
        if (!confirm(`Mark everything between you and ${nameOf(id)} as paid?`)) return;
        btn.disabled = true;
        for (const e of list) await rpc('set_ledger_settled', { p_entry: e.id, p_settled: true });
      }
      U.entries = await all(() => sb.from('ledger_entries').select('*').order('created_at', { ascending: false }));
      drawTab();
    } catch (e) { toastFail(e); }
  }
  function tabAddSheet() {
    const others = U.members.filter((m) => m.id !== me());
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Cancel</button><h2>Add to the ledger</h2><button class="btn" id="tsave">Add</button></div>
      <div class="pills"><button class="pill on" data-dir="owe">I owe</button><button class="pill" data-dir="owed">Owes me</button></div>
      <select class="opt-in" id="twho"><option value="">Who?</option>${others.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
      <div class="row"><span>$</span><input class="opt-in" id="tamt" type="number" inputmode="decimal" min="0.01" max="10000" step="0.01" placeholder="Amount"></div>
      <input class="opt-in" id="tnote" maxlength="140" placeholder="What for? (optional)"><p class="err" id="terr"></p>`);
    let dir = 'owe';
    sh.el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-dir],[data-x]'); if (!t) return;
      if ('x' in t.dataset) return sh.close();
      dir = t.dataset.dir; sh.el.querySelectorAll('[data-dir]').forEach((b) => b.classList.toggle('on', b === t));
    });
    $('#tsave', sh.el).onclick = async (e) => {
      const who = $('#twho', sh.el).value, amt = Number($('#tamt', sh.el).value), note = $('#tnote', sh.el).value.trim();
      if (!who || !(amt > 0)) { $('#terr', sh.el).textContent = 'Choose who and an amount.'; return; }
      e.target.disabled = true;
      try {
        await rpc('add_ledger_entry', { p_from: dir === 'owe' ? me() : who, p_to: dir === 'owe' ? who : me(), p_amount: Math.round(amt * 100) / 100, p_note: note || null });
        sh.close(); U.entries = await all(() => sb.from('ledger_entries').select('*').order('created_at', { ascending: false })); drawTab();
      } catch (x) { $('#terr', sh.el).textContent = x.message; e.target.disabled = false; }
    };
  }

  // ---------------------------------------------------------------- me: handicap and stats
  // My finished rounds played in the app, newest first, each with its summary.
  async function myAppRounds() {
    const mine = ok(await sb.from('round_players').select('round_id, course_handicap_at_round, tracks_stats, round:rounds(*,course:courses(name),tee:tees(name))').eq('member_id', me()));
    const done = mine.filter((x) => x.round?.status === 'complete').sort((a, b) => (b.round.played_on > a.round.played_on ? 1 : -1));
    const ids = done.map((x) => x.round_id);
    const scores = ids.length ? await all(() => sb.from('hole_scores').select('*').eq('member_id', me()).in('round_id', ids)) : [];
    const cids = [...new Set(done.map((x) => x.round.course_id))];
    const holes = cids.length ? await all(() => sb.from('holes').select('*').in('course_id', cids)) : [];
    return done.map((x) => {
      const hs = G.roundHoles(G.holesInPlay(holes.filter((h) => h.course_id === x.round.course_id), x.round.holes_played, x.round.start_hole), x.round);
      const sc = {}; scores.filter((s) => s.round_id === x.round_id).forEach((s) => { sc[s.hole_number] = s; });
      return { x, sm: G.playerSummary(sc, hs) };
    });
  }
  // Rounds from before the app (GHIN and the like). Empty until the past_rounds table exists.
  const myPastRounds = () => sb.from('past_rounds').select('*').eq('member_id', me()).order('played_on', { ascending: false }).then(ok)
    .catch((e) => { if (isMissing(e)) return []; throw e; });
  // The index shown under the name: the one the member typed, or else the one on their latest imported round.
  const shownIndex = (m, past) => (m.handicap_index !== null && m.handicap_index !== undefined ? m.handicap_index : past[0]?.index_before ?? null);

  // Private journal data is fetched under the existing member's access policy.
  async function coachView(r) {
    page(r,'home',loading(),{hash:'#/use/home',label:'Home'});
    const owner=me();
    const notes=ok(await sb.from('round_notes').select('id,round_id,hole_number,created_at,body,result,round:rounds(course_id,played_on,status,course:courses(name))').eq('member_id',owner).order('created_at',{ascending:false}).limit(500));
    if (!HOME.includes(B.route().u?.[0])||B.route().u?.[1]!=='coach'||me()!==owner) return;
    const rows=notes.filter(n=>n.round?.status==='complete');
    const engine=window.PressCoach;
    if(!engine)throw Error('Coach module unavailable. Refresh the app.');
    const choices=new Map(rows.filter(n=>n.round?.course_id).map(n=>[n.round.course_id,n.round.course?.name||'Course']));
    const pct=x=>x.n?Math.round(100*x.value/x.n)+'%':'–';
    const avg=x=>x.n?x.value.toFixed(2):'–';
    const draw=(courseId='')=>{
      const a=engine.analyze(rows,courseId||null), tips=engine.observations(a);
      $('#uv').innerHTML=`<div class="club-head"><span class="kicker">Your private notebook</span><h2 class="club-name">Coach</h2><p class="club-sub">Understand your golf, one hole at a time.</p></div>
        <div class="card"><label for="coach-course">Course</label><select id="coach-course" style="width:100%"><option value="">All courses</option>${[...choices].map(([id,n])=>`<option value="${esc(id)}" ${courseId===id?'selected':''}>${esc(n)}</option>`).join('')}</select><p class="muted sm">${a.notes} descriptions · ${a.rounds} rounds · ${a.holes} holes with extracted facts. Based on up to 500 recent journal entries, not every scorecard.</p></div>
        <div class="statgrid"><div><b>${a.tee.n?Math.round(a.tee.hit/a.tee.n*100)+'%':'–'}</b><span>fairways · ${a.tee.n} recorded</span></div><div><b>${pct(a.gir)}</b><span>GIR · ${a.gir.n} recorded</span></div><div><b>${avg(a.putts)}</b><span>putts / noted hole</span></div><div><b>${avg(a.penalties)}</b><span>penalties / noted hole</span></div><div><b>${avg(a.sand)}</b><span>bunker shots / noted hole</span></div><div><b>${a.tee.right} / ${a.tee.left}</b><span>right / left tee misses</span></div></div>
        <h3 class="sec">Practice ideas</h3>${tips.map(t=>`<div class="card"><b>${esc(t.title)}</b><p>${esc(t.body)}</p></div>`).join('')||'<p class="muted">Keep describing your rounds. More observations will appear as the sample grows.</p>'}
        <h3 class="sec">Club notebook</h3>${a.clubs.map(x=>`<div class="card"><div class="row"><b>${esc(x.club)}</b><span class="muted sm">${x.n} described shots</span></div><p>${x.distanceN?Math.round(x.distanceSum/x.distanceN)+' yd mean recorded distance ('+x.distanceN+' shots)':'No actual distances recorded'}</p><p class="muted sm">${esc(Object.entries(x.finish).map(([k,v])=>k.replaceAll('_',' ')+': '+v).join(' · '))}</p></div>`).join('')||'<p class="muted">Mention the clubs you use and the actual distances when you know them.</p>'}
        <h3 class="sec">Course memories</h3>${rows.filter(n=>!courseId||n.round.course_id===courseId).slice(0,40).map(n=>`<details class="card"><summary><b>${esc(n.round.course?.name||'Course')}</b> · Hole ${esc(n.hole_number)} · ${esc(dateText(n.round.played_on))}</summary><p style="white-space:pre-wrap">${esc(n.body)}</p><button class="btn ghost" data-go="#/use/round/${esc(n.round_id)}/notes">Open journal</button></details>`).join('')||'<p class="muted">No completed-round notes yet.</p>'}
        <p class="muted sm">Private, descriptive analytics, not a swing diagnosis. Overlapping descriptions are not summed; the most detailed single shot list is used for each hole. Missing stats are unknown.</p>`;
      $('#coach-course').onchange=e=>draw(e.target.value);
    };
    draw();
  }
  async function meView(r) {
    page(r, 'home', loading());
    await loadMembers(true);
    const [rows, past] = await Promise.all([myAppRounds(), myPastRounds()]);
    if (!HOME.includes(B.route().u?.[0]) || B.route().u?.[1]) return;
    const items = roundItems(rows, past), st = roundStats(items);
    const m = U.members.find((x) => x.id === me()) || B.S.me;
    // The page break: the marksman fires a golf ball. It streaks from his muzzle (a tapered trail with speed lines) to the
    // right edge; no target (Paul's call, 0.8.4).
    $('#uv').innerHTML = `<div class="club-head"><span class="kicker">Home</span><h2 class="club-name">${esc(m.name)}</h2>
        <button class="club-hcp" data-u="hcp-edit" aria-label="Your handicap index. Tap to update it">${shownIndex(m, past) === null ? 'Add your handicap' : fmtIndex(shownIndex(m, past))}</button></div>
      <div class="markbreak" aria-hidden="true"><img src="icons/marksman-cut.png" alt="" width="250" height="120">
        <svg class="mb-trail" viewBox="0 0 100 12" preserveAspectRatio="none"><defs><linearGradient id="mb-streak" x1="0" x2="1"><stop offset="0" stop-color="#C49A4E" stop-opacity="0"/><stop offset=".55" stop-color="#C49A4E" stop-opacity=".55"/><stop offset="1" stop-color="#8A6A2A" stop-opacity=".95"/></linearGradient></defs>
          <path d="M0 6.1C34 5.9 66 5.2 100 3.6V8.4C66 6.9 34 6.3 0 6.3Z" fill="url(#mb-streak)"/>
          <path d="M42 3.4C60 2.9 76 2.3 92 1.4M52 9C66 9.4 80 9.9 92 10.6" fill="none" stroke="#8A6A2A" stroke-width=".5" stroke-linecap="round" stroke-opacity=".55" vector-effect="non-scaling-stroke"/></svg>
        <svg class="mb-ball" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5.2" fill="#FBFAF4" stroke="#6E6A5E" stroke-width=".7"/><g fill="#CDC5B1"><circle cx="4.6" cy="4.6" r=".75"/><circle cx="7.2" cy="4.2" r=".75"/><circle cx="6" cy="6.6" r=".75"/><circle cx="8.3" cy="6.9" r=".65"/><circle cx="3.8" cy="7.2" r=".65"/></g><path d="M2.4 3.2C3.4 2 4.8 1.4 6.2 1.4" fill="none" stroke="#fff" stroke-width=".7" stroke-linecap="round"/></svg></div>
      <button class="rcard" data-go="#/use/home/coach"><div class="rc-main"><b>Coach</b><span class="muted sm">Your private journal, tendencies and course memories</span></div>${icon('right',20)}</button>
      <details class="card" style="margin-top:12px"><summary class="muted sm">Club utilities</summary><button class="rcard" data-go="#/use/ledger"><div class="rc-main"><b>Club ledger</b><span class="muted sm">Optional balances and settlements</span></div>${icon('right',20)}</button></details>
      <button class="rcard" data-go="#/use/courses"><div class="rc-main"><b>Courses</b><span class="muted sm">Find a course, add one, or scan a scorecard</span></div>${icon('right', 20)}</button>
      ${accountCard()}
      <h3 class="sec">Your numbers</h3>
      <div class="statgrid"><div><b>${items.length}</b><span>rounds</span></div><div><b>${st.s18.avg}</b><span>average (18)</span></div><div><b>${st.s18.best}</b><span>best (18)</span></div>
        <div><b>${st.fairways}</b><span>fairways</span></div><div><b>${st.greens}</b><span>greens</span></div><div><b>${st.putts18}</b><span>putts per 18</span></div></div>
      <p class="muted sm" style="margin:4px">Every round you have, from GHIN and from the app. Fairways, greens and putts count only holes where they were recorded.</p>
      <h3 class="sec sec-link">Your rounds <a href="#/use/home/rounds" data-go="#/use/home/rounds">All rounds ›</a></h3>${items.slice(0, 5).map(roundRow).join('') || '<p class="muted empty-s">No rounds yet.</p>'}
      ${B.S.me?.is_admin ? '<p class="admin-link"><a href="#/use/home/accounts" data-go="#/use/home/accounts">Accounts (admin)</a></p>' : ''}
      <p class="help-build"><a href="#/create/ideas" data-go="#/create/ideas">Help build this app</a></p>`;
  }
  // ---------------------------------------------------------------- Rounds: every round I have, from GHIN and from the app
  const longDate = (s) => { try { return new Date(s + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); } catch (_) { return s; } };
  const sideText = (side, holes, played) => (played < holes ? `${played} of ${holes} holes` : side === 'front' ? 'Front 9' : side === 'back' ? 'Back 9' : '18 holes');
  function pastCardHTML(p, sm) {
    if (!p.scores) return '<p class="muted sm">Total only: no hole-by-hole scores were posted for this round.</p>';
    const H = sm.holes, groups = H.length === 18 ? [H.slice(0, 9), H.slice(9)] : [H];
    const has = (k) => H.some((h) => h[k] !== null);
    const mark = (v) => (v === null ? '' : v ? '✓' : '·');
    const sum = (g, k) => g.reduce((a, h) => a + (h[k] || 0), 0);
    const tbl = groups.map((g) => `<table class="sctab small"><tr><th>Hole</th>${g.map((h) => `<th>${h.number}</th>`).join('')}<th class="t">${groups.length > 1 ? (g[0].number === 1 ? 'Out' : 'In') : 'Tot'}</th></tr>
      ${has('par') ? `<tr class="par"><th>Par</th>${g.map((h) => `<td>${h.par ?? ''}</td>`).join('')}<td class="t">${sum(g, 'par')}</td></tr>` : ''}
      <tr><th>Score</th>${g.map((h) => (h.score === null ? '<td class="muted">–</td>' : `<td><span class="sc ${h.par ? scoreClass(h.score, h.par) : ''}">${h.score}</span></td>`)).join('')}<td class="t">${sum(g, 'score')}</td></tr>
      ${has('putts') ? `<tr><th>Putts</th>${g.map((h) => `<td>${h.putts ?? ''}</td>`).join('')}<td class="t">${sum(g, 'putts') || ''}</td></tr>` : ''}
      ${has('fairway') ? `<tr><th>Fairway</th>${g.map((h) => `<td>${h.par === 3 ? '' : mark(h.fairway)}</td>`).join('')}<td class="t"></td></tr>` : ''}
      ${has('gir') ? `<tr><th>Green</th>${g.map((h) => `<td>${mark(h.gir)}</td>`).join('')}<td class="t"></td></tr>` : ''}</table>`).join('');
    const bits = [sm.puttHoles ? `${sm.putts} putts${sm.puttHoles < H.length ? ` on ${sm.puttHoles} holes` : ''}` : '', sm.fairwayHoles ? `fairways ${sm.fairways} of ${sm.fairwayHoles}` : '', sm.girHoles ? `greens ${sm.gir} of ${sm.girHoles}` : ''].filter(Boolean);
    return `<div class="scroll-x">${tbl}</div>${bits.length ? `<p class="sm" style="margin:4px 2px 0">${esc(bits.join(' · '))}</p>` : ''}`;
  }
  // Every round, app and imported, newest first; numbers across them.
  function roundItems(app, past) {
    return [
      ...past.map((p) => ({ date: p.played_on, p, sm: G.pastSummary(p), holes: p.holes, done: p.holes_played === p.holes })),
      ...app.map(({ x, sm }) => ({ date: x.round.played_on, x, sm, holes: x.round.holes_played, done: sm.complete })),
    ].sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  }
  function roundStats(items) {
    const stat = (n) => { const g = items.filter((i) => i.done && i.holes === n).map((i) => i.sm.gross); return g.length ? { avg: (g.reduce((a, b) => a + b, 0) / g.length).toFixed(1), best: Math.min(...g) } : { avg: '–', best: '–' }; };
    const diffs = items.filter((i) => i.p && i.p.differential !== null && i.done).map((i) => Number(i.p.differential)); // part rounds carry odd GHIN figures
    const t = items.reduce((a, i) => { for (const k of ['putts', 'puttHoles', 'fairways', 'fairwayHoles', 'gir', 'girHoles']) a[k] += i.sm[k]; return a; }, { putts: 0, puttHoles: 0, fairways: 0, fairwayHoles: 0, gir: 0, girHoles: 0 });
    return { s18: stat(18), s9: stat(9), bestDiff: diffs.length ? Math.min(...diffs).toFixed(1) : '–',
      fairways: t.fairwayHoles ? G.pct(t.fairways, t.fairwayHoles) + '%' : '–', greens: t.girHoles ? G.pct(t.gir, t.girHoles) + '%' : '–',
      putts18: t.puttHoles ? (t.putts / t.puttHoles * 18).toFixed(1) : '–' };
  }
  const roundRight = (sm) => `<div class="big-n sm-n">${sm.gross || '–'}<small>${sm.toPar !== null && sm.toPar !== undefined && (sm.complete ?? true) ? G.toParText(sm.toPar) : ''}</small></div>`;
  const roundRow = (i) => i.p
    ? `<details class="pround"><summary class="rcard"><div class="rc-main"><b>${esc(i.p.course_name)}</b>
        <span class="muted sm">${esc(longDate(i.p.played_on))} · ${sideText(i.p.side, i.p.holes, i.p.holes_played)}${i.p.tee_name ? ` · ${esc(i.p.tee_name)} tees` : ''}</span>
        <span class="muted sm">${i.p.differential !== null ? `Differential ${esc(String(Number(i.p.differential).toFixed(1)))}` : ''}${i.p.source === 'ghin' ? `${i.p.differential !== null ? ' · ' : ''}from GHIN` : ''}</span></div>${roundRight(i.sm)}</summary>
        <div class="pround-body">${pastCardHTML(i.p, i.sm)}
        <p class="muted sm" style="margin:6px 2px 0">${[i.p.course_rating ? `Rating ${i.p.course_rating}` : '', i.p.slope ? `slope ${i.p.slope}` : '', i.p.index_before !== null ? `index going in ${fmtIndex(i.p.index_before)}` : '', i.p.source === 'manual' ? 'typed in' : i.p.source === 'scan' ? 'from a scorecard photo' : ''].filter(Boolean).join(' · ')}</p>
        ${i.p.member_id === me() && (i.p.source === 'manual' || i.p.source === 'scan') ? `<button class="lk sm" data-u="rm-round:${i.p.id}">Remove this round</button>` : ''}</div></details>`
    : `<button class="rcard" data-go="#/use/round/${i.x.round_id}/standings"><div class="rc-main"><b>${esc(i.x.round.course?.name || 'Course')}</b>
        <span class="muted sm">${esc(longDate(i.x.round.played_on))} · ${i.x.round.holes_played === 9 ? (i.x.round.start_hole === 10 ? 'Back 9' : 'Front 9') : '18 holes'}${i.x.round.tee?.name ? ` · ${esc(i.x.round.tee.name)} tees` : ''}</span>
        <span class="muted sm">Played in The Press</span></div>${roundRight(i.sm)}</button>`;
  async function roundsView(r) {
    page(r, 'home', loading(), { hash: '#/use/home', label: 'Home' });
    await loadMembers(true);
    const [app, past] = await Promise.all([myAppRounds(), myPastRounds()]);
    if (!HOME.includes(B.route().u?.[0]) || B.route().u?.[1] !== 'rounds') return;
    const m = U.members.find((x) => x.id === me()) || B.S.me, idx = shownIndex(m, past);
    const items = roundItems(app, past), st = roundStats(items);
    $('#uv').innerHTML = `<div class="club-head"><span class="kicker">Home</span><h2 class="club-name">Rounds</h2>
        <p class="club-sub">${idx === null ? 'No handicap index yet' : `Handicap index <b>${fmtIndex(idx)}</b>`}</p></div>
      <div class="statgrid"><div><b>${items.length}</b><span>rounds</span></div><div><b>${st.s18.avg}</b><span>average (18)</span></div><div><b>${st.s18.best}</b><span>best (18)</span></div>
        <div><b>${st.s9.avg}</b><span>average (9)</span></div><div><b>${st.s9.best}</b><span>best (9)</span></div><div><b>${st.putts18}</b><span>putts per 18</span></div>
        <div><b>${st.fairways}</b><span>fairways</span></div><div><b>${st.greens}</b><span>greens</span></div>
        <div><b>${st.bestDiff}</b><span>best differential</span></div></div>
      <p class="muted sm" style="margin:4px">Averages and the best differential count rounds where every hole was played. Fairways, greens and putts count only holes where they were recorded.${past.some((p) => p.source === 'ghin') ? ' GHIN scores are adjusted gross, as posted.' : ''}</p>
      <button class="btn big" data-go="#/use/home/rounds/import">${icon('plus', 20)}Import a round</button>
      <h3 class="sec">Every round</h3>${items.map(roundRow).join('') || '<p class="muted empty-s">No rounds yet.</p>'}`;
  }

  // ---------------------------------------------------------------- your account: save an email so any phone can sign in
  const myEmail = () => (B.S.user && B.S.user.email) || '';
  function accountCard() {
    if (!B.EMAIL_SIGNIN) return ''; // switched off with EMAIL_SIGNIN in index.html
    const em = myEmail();
    return em
      ? `<div class="card acct"><div><b>Signed in as</b><span class="muted sm">${esc(em)}. Type it to sign in on any phone.</span></div><button class="lk" data-u="acct-signout">Sign out</button></div>`
      : `<div class="card acct warn-soft"><div><b>Save your account</b><span class="muted sm">Add your email, then type it to sign in on any phone and keep one account. No password.</span></div><button class="btn" data-u="acct-email">Add email</button></div>`;
  }
  function emailSaveSheet() {
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Cancel</button><h2>Save your account</h2><button class="btn" id="esave">Save</button></div>
      <div class="form hcp-form"><label for="semail">Your email</label><input class="opt-in" id="semail" type="email" autocomplete="email" autocapitalize="off" placeholder="name@example.com">
        <p class="muted sm">After this, typing this email on any phone signs you in to this same account. Nothing is sent to it.</p><p class="err" id="serr"></p></div>`);
    $('[data-x]', sh.el).onclick = sh.close;
    const em = $('#semail', sh.el), err = $('#serr', sh.el), btn = $('#esave', sh.el);
    const act = async () => {
      err.textContent = ''; btn.disabled = true;
      try {
        const email = em.value.trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Write your email like name@example.com.');
        const { error } = await sb.functions.invoke('account', { body: { action: 'save_email', email } });
        if (error) { let m = ''; try { m = (await error.context.json()).error; } catch (_) {} throw new Error(m || 'Could not save it. Try again.'); }
        const { data } = await sb.auth.refreshSession(); // picks up the saved email
        B.S.user = data?.user || { ...B.S.user, email };
        if (!B.S.user.email) B.S.user = { ...B.S.user, email };
        sh.close(); toast('Saved. Type this email to sign in on any phone.'); B.render(); return;
      } catch (e) { err.textContent = e.message; }
      btn.disabled = false;
    };
    btn.onclick = act;
    em.addEventListener('keydown', (e) => { if (e.key === 'Enter') act(); });
    setTimeout(() => em.focus(), 280);
  }
  async function signOut() {
    if (!confirm('Sign out on this phone? Sign back in with your email.')) return;
    await sb.auth.signOut(); location.hash = ''; location.reload();
  }

  // ---------------------------------------------------------------- Accounts (admin only): every member account, and merging duplicates
  async function accountsView(r) {
    page(r, 'home', loading(), { hash: '#/use/home', label: 'Home' });
    const rows = await rpc('admin_accounts', {});
    if (!HOME.includes(B.route().u?.[0]) || B.route().u?.[1] !== 'accounts') return;
    const byId = Object.fromEntries(rows.map((a) => [a.id, a]));
    const when = (t) => (t ? longDate(String(t).slice(0, 10)) : 'never');
    // Only accounts with this phone's name (first word, any case) can be merged here, so another member is never folded in by mistake.
    const first = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase(), mine = first(byId[me()]?.name || B.S.me?.name);
    const sameName = (n) => first(n) === mine || String(n || '').toLowerCase().split(/\s+/).includes(mine);
    $('#uv').innerHTML = `<div class="club-head"><span class="kicker">Home</span><h2 class="club-name">Accounts</h2>
        <p class="club-sub">Every account that has joined. People who joined on more than one phone have more than one.</p></div>
      ${rows.map((a) => `<div class="card acct-row${a.merged_into ? ' merged' : ''}">
        <div class="acct-top"><b>${esc(a.name)}</b>${a.is_admin ? ' <span class="chip">admin</span>' : ''}${a.id === me() ? ' <span class="chip built">this phone</span>' : ''}</div>
        <span class="muted sm">Joined ${esc(when(a.joined_at))} · last seen ${esc(when(a.last_seen))} · ${a.has_email ? 'email saved' : 'no email'}</span>
        <span class="muted sm">${a.app_rounds} rounds in the app · ${a.past_rounds} GHIN rounds · ${a.posts} posts</span>
        ${a.merged_into ? '' : `<button class="lk sm adm-tog" data-u="admin:${a.id}:${a.is_admin ? 0 : 1}">${a.is_admin ? 'Remove admin' : 'Make admin'}</button>`}
        ${a.merged_into ? `<span class="sm">Merged into ${esc(byId[a.merged_into]?.name || 'another account')}</span>`
          : a.id === me() || !sameName(a.name) ? '' : `<button class="btn ghost sm-btn" data-u="merge:${a.id}">Merge into this phone's account</button>`}
      </div>`).join('')}
      <p class="muted sm" style="margin:4px">Merging moves everything the old account owns to the account on this phone: posts, likes, ledger entries, GHIN rounds and handicap history. Nothing is deleted. Only accounts with your name can be merged, and an account that has played rounds in the app is not merged here.</p>`;
  }
  async function mergeAccount(id, btn) {
    const a = (await rpc('admin_accounts', {})).find((x) => x.id === id); if (!a) return;
    if (!confirm(`Merge "${a.name}" (joined ${String(a.joined_at).slice(0, 10)}) into the account on this phone? Its posts, ledger entries, GHIN rounds and handicap history move here. This cannot be undone from the app.`)) return;
    btn.disabled = true;
    try { const res = await rpc('admin_merge_accounts', { p_from: id, p_into: me() }); toast(`Merged: ${res.moved} things moved${res.skipped ? `, ${res.skipped} already here` : ''}`); await loadMembers(true); B.render(); }
    catch (e) { toastFail(e); btn.disabled = false; }
  }

  async function setAdmin(id, on, btn) {
    const a = U.members.find((x) => x.id === id);
    if (!confirm(on ? `Make ${a?.name || 'this account'} an admin? Admins can see Accounts, merge accounts and choose admins.` : `Take admin away from ${a?.name || 'this account'}?`)) return;
    btn.disabled = true;
    try { await rpc('admin_set_admin', { p_member: id, p_admin: on }); if (id === me()) B.S.me.is_admin = on; toast(on ? 'Now an admin' : 'No longer an admin'); B.render(); }
    catch (e) { toastFail(e); btn.disabled = false; }
  }

  // ---------------------------------------------------------------- Import a round: typed in, or read from a photo of the card
  // A draft lives in U.imp until Save. The database (add_past_round) works out the gross from the hole scores and the differential.
  const impBlank = () => ({ step: 'choose', source: 'manual', played_on: todayISO(), course_name: '', tee_name: '', course_rating: '', slope: '',
    side: 'all', detail: 'holes', pars: Array(18).fill(''), si: Array(18).fill(''), scores: Array(18).fill(''), putts: Array(18).fill(''), fw: Array(18).fill(null), gross: '', notes: [], players: null, player: 0, scan: null });
  const impHoles = (d) => (d.side === 'all' ? [...Array(18).keys()] : d.side === 'back' ? [9, 10, 11, 12, 13, 14, 15, 16, 17] : [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const numOrNull = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  function impSummary(d) {
    const idx = impHoles(d);
    if (d.detail === 'total') { const g = numOrNull(d.gross); return { gross: g, played: idx.length, par: null }; }
    const sc = idx.map((i) => numOrNull(d.scores[i])).filter((x) => x !== null);
    const pars = idx.map((i) => numOrNull(d.pars[i]));
    return { gross: sc.length ? sc.reduce((a, b) => a + b, 0) : null, played: sc.length, par: pars.every((x) => x !== null) ? pars.reduce((a, b) => a + b, 0) : null };
  }
  async function importView(r) {
    page(r, 'home', loading(), { hash: '#/use/home/rounds', label: 'Rounds' });
    if (!U.imp) U.imp = impBlank();
    if (!U.libCourses) U.libCourses = await sb.from('courses').select('id,name,holes').order('name').then((x) => x.data || []).catch(() => []);
    if (B.route().u?.[2] !== 'import') return;
    drawImport();
  }
  function drawImport() {
    const d = U.imp, el = $('#uv'); if (!el) return;
    if (d.step === 'choose') {
      el.innerHTML = `<div class="club-head"><span class="kicker">Rounds</span><h2 class="club-name">Import a round</h2><p class="club-sub">A round you played somewhere else, for your history and numbers.</p></div>
        <div class="card choice"><button class="ch" data-u="imp-scan">${icon('camera', 28)}<b>Photo of the scorecard</b><span class="muted sm">Take a photo of your filled-in card, or choose one you already have (front and back if needed). The assistant reads it; you check every number before it is saved.</span></button></div>
        <div class="card choice"><button class="ch" data-u="imp-type">${icon('edit', 28)}<b>Type it in</b><span class="muted sm">Hole by hole, or just the total.</span></button></div>
        <input type="file" id="impfile" accept="image/*" multiple class="hidden"><p class="err" id="imperr"></p>`;
      return;
    }
    const idx = impHoles(d), sm = impSummary(d), groups = idx.length === 18 ? [idx.slice(0, 9), idx.slice(9)] : [idx];
    const diff = sm.played === idx.length ? G.differential(sm.gross, numOrNull(d.course_rating), numOrNull(d.slope)) : null;
    const box = (k, i, w = 'ci') => `<input class="${w}" inputmode="numeric" data-i="${k}:${i}" value="${esc(d[k][i])}" aria-label="${k} hole ${i + 1}">`;
    const seg = (k, opts) => `<div class="pills">${opts.map(([v, l]) => `<button class="pill${d[k] === v ? ' on' : ''}" data-u="imp-set:${k}:${v}">${l}</button>`).join('')}</div>`;
    el.innerHTML = `<div class="club-head"><span class="kicker">Rounds</span><h2 class="club-name">Import a round</h2></div>
      ${d.scan ? `<div class="card ai-card">${icon('sparkle', 16)} Read from your photo. Check every number before saving.${d.notes.length ? `<ul class="sm">${d.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${d.players && d.players.length > 1 ? `<div class="card form"><label>Whose scores?</label><div class="pills">${d.players.map((p, i) => `<button class="pill${d.player === i ? ' on' : ''}" data-u="imp-player:${i}">${esc(p.name)}</button>`).join('')}</div></div>` : ''}
      <div class="card form hcp-form">
        <label for="ipdate">Date played</label><input class="opt-in" id="ipdate" type="date" data-i="played_on" value="${esc(d.played_on)}" max="${todayISO()}">
        <label for="ipcourse">Course</label><input class="opt-in" id="ipcourse" data-i="course_name" list="ipcourses" value="${esc(d.course_name)}" placeholder="e.g. Brookline Golf Course" autocomplete="off">
        <datalist id="ipcourses">${(U.libCourses || []).map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
        <label for="iptee">Tees</label><input class="opt-in" id="iptee" data-i="tee_name" value="${esc(d.tee_name)}" placeholder="e.g. Blue (optional)" autocomplete="off">
        <div class="row2"><div><label for="iprating">Course rating</label><input class="opt-in" id="iprating" inputmode="decimal" data-i="course_rating" value="${esc(d.course_rating)}" placeholder="${d.side === 'all' ? '71.2' : '35.6'}"></div>
          <div><label for="ipslope">Slope</label><input class="opt-in" id="ipslope" inputmode="numeric" data-i="slope" value="${esc(d.slope)}" placeholder="130"></div></div>
        <p class="muted sm">Rating and slope are optional; with both, the differential is worked out.${d.side === 'all' ? '' : ' For 9 holes, use the 9-hole rating.'}</p>
        <label>Holes</label>${seg('side', [['all', '18 holes'], ['front', 'Front 9'], ['back', 'Back 9']])}
        <label>Scores</label>${seg('detail', [['holes', 'Hole by hole'], ['total', 'Just the total']])}
      </div>
      ${d.detail === 'total'
        ? `<div class="card form hcp-form"><label for="ipgross">Total score</label><input class="opt-in" id="ipgross" inputmode="numeric" data-i="gross" value="${esc(d.gross)}" placeholder="${d.side === 'all' ? '92' : '45'}"></div>`
        : `<div class="card scroll-x imp-grid">${groups.map((g) => `<table class="sctab edit"><tr><th>Hole</th>${g.map((i) => `<th>${i + 1}</th>`).join('')}</tr>
          <tr><th>Par</th>${g.map((i) => `<td>${box('pars', i)}</td>`).join('')}</tr>
          <tr><th>Score</th>${g.map((i) => `<td>${box('scores', i)}</td>`).join('')}</tr>
          <tr><th>Putts</th>${g.map((i) => `<td>${box('putts', i)}</td>`).join('')}</tr>
          <tr><th>Fairway</th>${g.map((i) => `<td>${String(d.pars[i]) === '3' ? '' : `<button class="ci fwb" data-u="imp-fw:${i}" aria-label="Fairway hole ${i + 1}">${fwMark(d.fw[i])}</button>`}</td>`).join('')}</tr></table>`).join('')}
          <p class="muted sm">Leave a score empty for a hole you did not play. Putts and fairways are optional: tap a fairway box for hit ✓, missed ✗, or blank.</p></div>`}
      <div class="card imp-sum" id="impsum">${impSumHTML(d)}</div>
      <p class="err" id="imperr"></p>
      <button class="btn big" data-u="imp-save">Save round</button>
      <p style="text-align:center"><button class="lk" data-u="imp-cancel">Start again</button></p>`;
  }
  const fwMark = (v) => (v === true ? '✓' : v === false ? '✗' : '');
  function impSumHTML(d) {
    const idx = impHoles(d), sm = impSummary(d);
    const diff = sm.played === idx.length ? G.differential(sm.gross, numOrNull(d.course_rating), numOrNull(d.slope)) : null;
    const fw = d.detail === 'holes' ? idx.filter((i) => String(d.pars[i]) !== '3' && d.fw[i] !== null) : [];
    const fwText = fw.length ? ` · fairways ${fw.filter((i) => d.fw[i]).length} of ${fw.length}` : '';
    return `<b>${sm.gross ?? '–'}</b><span class="muted sm">${sm.gross === null ? 'No score yet' : `${sm.played < idx.length ? `${sm.played} of ${idx.length} holes` : `${idx.length} holes`}${sm.par !== null && sm.played === idx.length ? ` · ${G.toParText(sm.gross - sm.par)}` : ''}${diff !== null ? ` · differential ${diff.toFixed(1)}` : ''}${fwText}`}</span>`;
  }
  function impSet(k, v) {
    const d = U.imp; d[k] = v;
    if (k === 'detail' || k === 'side') drawImport();
  }
  async function impLibrary(name) {
    // A course from the library: fill in its pars and stroke indexes, and the rating and slope if the tees match.
    const c = (U.libCourses || []).find((x) => x.name.toLowerCase() === name.trim().toLowerCase()); if (!c) return;
    const [holes, tees] = await Promise.all([sb.from('holes').select('number,par,stroke_index').eq('course_id', c.id).then((x) => x.data || []), sb.from('tees').select('name,course_rating,slope').eq('course_id', c.id).then((x) => x.data || [])]);
    const d = U.imp;
    holes.forEach((h) => { if (h.number >= 1 && h.number <= 18 && d.pars[h.number - 1] === '') { d.pars[h.number - 1] = h.par; d.si[h.number - 1] = h.stroke_index; } });
    if (c.holes === 9 && d.side === 'all') d.side = 'front';
    const t = tees.find((x) => x.name.toLowerCase() === d.tee_name.trim().toLowerCase()) || (tees.length === 1 ? tees[0] : null);
    if (t && d.side === 'all' && c.holes === 18 && d.course_rating === '' && d.slope === '') { d.course_rating = t.course_rating; d.slope = t.slope; if (!d.tee_name) d.tee_name = t.name; }
    drawImport();
  }
  async function impScanFiles(files) {
    files = [...files].slice(0, 2); if (!files.length) return;
    const err = $('#imperr'); if (err) err.textContent = '';
    $('#uv').insertAdjacentHTML('afterbegin', `<div class="card ai-card" id="scanning"><span class="reading">${icon('sparkle', 18)} Reading your card<span class="dots"><i></i><i></i><i></i></span></span><p class="muted sm">This takes about half a minute.</p></div>`);
    document.querySelectorAll('.choice').forEach((x) => x.classList.add('hidden'));
    const paths = [];
    try {
      for (const f of files) {
        const blob = await shrinkFor(f), path = `${me()}/${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        paths.push(path);
      }
      const { data, error } = await sb.functions.invoke('ai-assist', { body: { action: 'scan_round', paths } });
      if (error) { let m = ''; try { m = (await error.context.json()).error; } catch (_) {} throw new Error(m || 'The card could not be read right now. Try again, or type it in.'); }
      if (!data?.ok) throw new Error(data?.unreadable ? `The photo could not be read (${data.unreadable}). Try again in good light, or type it in.` : 'The card could not be read.');
      impFromScan(data.round);
    } catch (e) {
      $('#scanning')?.remove(); document.querySelectorAll('.choice').forEach((x) => x.classList.remove('hidden'));
      const el = $('#imperr'); if (el) el.textContent = e.message; else toastFail(e);
    } finally {
      if (paths.length) sb.storage.from('photos').remove(paths).catch(() => {}); // the photo was only needed for reading
    }
  }
  // The draft read from the photo: pick the player row that looks like me, and which holes were played.
  function impFromScan(rd) {
    const d = impBlank(); d.step = 'edit'; d.source = 'scan'; d.scan = true;
    d.course_name = rd.course_name || ''; d.tee_name = rd.tee_name || ''; d.played_on = rd.date && rd.date <= todayISO() ? rd.date : todayISO();
    d.course_rating = rd.course_rating ?? ''; d.slope = rd.slope ?? ''; d.notes = rd.notes || [];
    (rd.holes || []).forEach((h) => { d.pars[h.number - 1] = h.par ?? ''; d.si[h.number - 1] = h.stroke_index ?? ''; });
    d.players = rd.players || [];
    const myName = String(B.S.me?.name || '').toLowerCase(), initials = myName.split(/\s+/).map((w) => w[0]).join('');
    const pick = d.players.findIndex((p) => { const n = p.name.toLowerCase(); return n === myName || n === initials || myName.startsWith(n) || n.startsWith(myName.split(/\s+/)[0]); });
    impUsePlayer(d, pick >= 0 ? pick : 0);
    U.imp = d; drawImport(); window.scrollTo({ top: 0 });
  }
  function impUsePlayer(d, i) {
    d.player = i; d.scores = Array(18).fill(''); d.fw = Array(18).fill(null);
    const sc = d.players?.[i]?.scores || {};
    Object.entries(sc).forEach(([h, v]) => { d.scores[Number(h) - 1] = v; });
    Object.entries(d.players?.[i]?.fairways || {}).forEach(([h, v]) => { d.fw[Number(h) - 1] = v; });
    const nums = Object.keys(sc).map(Number), cardHoles = Math.max(0, ...d.pars.map((p, k) => (p !== '' ? k + 1 : 0)), ...nums);
    d.side = cardHoles <= 9 ? 'front' : nums.length && nums.every((n) => n <= 9) ? 'front' : nums.length && nums.every((n) => n >= 10) ? 'back' : 'all';
  }
  async function impSave(btn) {
    const d = U.imp, idx = impHoles(d), err = $('#imperr'); err.textContent = '';
    const pick = (arr) => idx.map((i) => numOrNull(arr[i]));
    const body = { source: d.source, played_on: d.played_on, course_name: d.course_name.trim(), tee_name: d.tee_name.trim() || null, side: d.side,
      course_rating: numOrNull(d.course_rating), slope: numOrNull(d.slope) };
    if (!body.course_name) { err.textContent = 'Give the course name.'; return; }
    if (d.detail === 'total') { body.gross = numOrNull(d.gross); if (!body.gross) { err.textContent = 'Give the total score.'; return; } }
    else {
      body.scores = pick(d.scores); if (!body.scores.some((x) => x !== null)) { err.textContent = 'Give at least one hole score, or choose Just the total.'; return; }
      const pars = pick(d.pars), si = pick(d.si), putts = pick(d.putts);
      if (pars.some((x) => x !== null)) body.pars = pars;
      if (si.some((x) => x !== null)) body.stroke_index = si;
      if (putts.some((x) => x !== null)) body.putts = putts;
      const fw = idx.map((i) => (String(d.pars[i]) === '3' ? null : d.fw[i]));
      if (fw.some((x) => x !== null)) body.fairways = fw;
    }
    btn.disabled = true;
    try { await rpc('add_past_round', { p: body }); U.imp = null; toast('Round saved'); go('#/use/home/rounds'); }
    catch (e) { err.textContent = e.message || 'Could not save it.'; btn.disabled = false; }
  }
  async function removeRound(id, btn) {
    if (!confirm('Remove this round from your history? It cannot be brought back.')) return;
    btn.disabled = true;
    try { await rpc('remove_past_round', { p_id: id }); toast('Round removed'); B.render(); } catch (e) { toastFail(e); btn.disabled = false; }
  }

  // The small window to update your handicap: the new index and the date it applies from (today unless changed).
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  function handicapSheet() {
    const m = U.members.find((x) => x.id === me()) || B.S.me, cur = m.handicap_index, today = todayISO();
    const sh = B.sheet(`<div class="sh-head"><button class="cancel" data-x>Cancel</button><h2>Update your handicap</h2><button class="btn" id="hsave">Save</button></div>
      <div class="form hcp-form"><label for="hnew">New handicap index</label>
        <input class="opt-in" id="hnew" inputmode="decimal" autocomplete="off" placeholder="e.g. 14.2" value="${cur === null || cur === undefined ? '' : esc(fmtIndex(cur))}">
        <label for="hdate">As of</label><input class="opt-in" id="hdate" type="date" value="${today}" max="${today}">
        <p class="muted sm">From GHIN or your club. A plus handicap is written with a plus sign, like +1.5. Rounds keep the index you had on the day.</p>
        <p class="err" id="herr"></p></div>`);
    $('[data-x]', sh.el).onclick = sh.close;
    const inp = $('#hnew', sh.el); setTimeout(() => { inp.focus(); inp.select(); }, 280);
    const save = async () => {
      const raw = inp.value.trim().replace(',', '.'), date = $('#hdate', sh.el).value || today;
      let v = null;
      if (raw) {
        const r = /^(\+)?(\d{1,2}(\.\d)?)$/.exec(raw);
        if (!r || Number(r[2]) > (r[1] ? 10 : 54)) { $('#herr', sh.el).textContent = 'Write it like 14.2, or +1.5 for a plus handicap.'; return; }
        v = (r[1] ? -1 : 1) * Number(r[2]);
      }
      if (date > today) { $('#herr', sh.el).textContent = 'The date cannot be in the future.'; return; }
      const btn = $('#hsave', sh.el); btn.disabled = true;
      try {
        try { await rpc('set_my_handicap', { p_index: v, p_as_of: date }); }
        catch (e) { if (!isMissing(e)) throw e; await rpc('set_my_handicap', { p_index: v }); } // before the database has the date
        B.S.me.handicap_index = v; await loadMembers(true); sh.close(); toast('Handicap updated'); B.render();
      } catch (e) { $('#herr', sh.el).textContent = e.message || 'Could not save.'; btn.disabled = false; }
    };
    $('#hsave', sh.el).onclick = save;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  }


  // ---------------------------------------------------------------- taps and typing on the Use side
  document.addEventListener('click', (e) => {
    if (B?.route().mode !== 'use') return;
    const a = e.target.closest('[data-u],[data-st]'); if (!a) return;
    if (a.dataset.st) { if (a.tagName === 'SELECT' || a.tagName === 'INPUT') return; return startAct(a.dataset.st, a); }
    const v = a.dataset.u, k = v.split(':')[0];
    if (k === 'reload') return B.render();
    if (k === 'feed-soon' || k === 'soon') return toast(SOON[v.split(':')[1]] || SOON.feed);
    if (k === 'start-go') return startGo(a);
    if (['hole', 'par', 'inc', 'dec', 'clr', 'st', 'fw', 'gir'].includes(k)) return holeAct(v);
    if (k === 'wolf') return wolfAct(v);
    if (k === 'status') return roundStatus(v.split(':')[1], a);
    if (k === 'delete-round') {
      if (!confirm('Delete this round? It has no scores.')) return;
      return rpc('delete_empty_round', { p_round: U.cur.round.id }).then(() => go('#/use'), toastFail);
    }
    if (k.startsWith('game-')) return gameAct(v, a);
    if (k === 'verify') return rpc('verify_course', { p_course: v.split(':')[1] }).then(() => { U.courses = null; toast('Marked verified'); B.render(); }, toastFail);
    if (k === 'play-here') { ST.course = v.split(':')[1]; ST.tee = null; ST.pars = {}; loadCourses().then(() => { ST.tee = stCourse()?.tees[0]?.id || null; go('#/use/start/1'); const sl = slashHoles(stCourse()); if (sl.length) setTimeout(() => askSlash(sl), 400); }); return; }
    if (k === 'scan') return $('#scanfile')?.click();
    if (k === 'type-in') { U.draft = blankDraft(18); return drawEditor(); }
    if (k === 'holes') { const keep = U.draft; U.draft = { ...blankDraft(+v.split(':')[1]), name: keep.name, location: keep.location, tees: keep.tees.map((t) => ({ ...t, yards: {} })) }; return drawEditor(); }
    if (k === 'tee-add') { U.draft.tees.push({ id: null, name: '', course_rating: '', slope: '', yards: {} }); return drawEditor(); }
    if (k === 'tee-rm') { U.draft.tees.splice(+v.split(':')[1], 1); return drawEditor(); }
    if (k === 'confirm-new') { U.draft.confirmedNew = true; $('#csimilar').innerHTML = ''; return saveCourse($('[data-u="course-save"]')); }
    if (k === 'course-save') return saveCourse(a);
    if (k === 'course-cancel') { const id = U.draft?.id; U.draft = null; return go(id ? '#/use/courses/' + id : '#/use/courses'); }
    if (['paid', 'void', 'settle-with'].includes(k)) return tabAct(v, a);
    if (k === 'tab-add') return tabAddSheet();
    if (k === 'hcp-edit') return handicapSheet();
    if (k === 'notes-open') return notesOpen(v.split(':')[1] || '');
    if (k === 'notes-add') return notesAdd();
    if (k === 'journal-replay') return journalReplaySheet();
    if (k === 'notes-mic') return U.nt && (U.nt.active() ? U.nt.stop() : U.nt.start());
    if (k === 'notes-undo') return notesUndo();
    if (k === 'imp-scan') return $('#impfile')?.click();
    if (k === 'imp-type') { U.imp = { ...impBlank(), step: 'edit' }; return drawImport(); }
    if (k === 'imp-cancel') { U.imp = impBlank(); return drawImport(); }
    if (k === 'imp-set') { const [, f, val] = v.split(':'); return impSet(f, val); }
    if (k === 'imp-player') { impUsePlayer(U.imp, +v.split(':')[1]); return drawImport(); }
    if (k === 'imp-save') return impSave(a);
    if (k === 'imp-fw') { const i = +v.split(':')[1], f = U.imp.fw; f[i] = f[i] === null ? true : f[i] === true ? false : null; a.textContent = fwMark(f[i]); const sum = $('#impsum'); if (sum) sum.innerHTML = impSumHTML(U.imp); return; }
    if (k === 'rm-round') return removeRound(v.split(':')[1], a);
    if (k === 'acct-email') return emailSaveSheet();
    if (k === 'acct-signout') return signOut();
    if (k === 'merge') return mergeAccount(v.split(':')[1], a);
    if (k === 'admin') return setAdmin(v.split(':')[1], v.split(':')[2] === '1', a);
  });
  document.addEventListener('change', (e) => {
    if (B?.route().mode !== 'use') return;
    if (e.target.id === 'scanfile') { const f = e.target.files; scanFiles(f); e.target.value = ''; return; }
    if (e.target.id === 'impfile') { const f = e.target.files; impScanFiles(f); e.target.value = ''; return; }
    if (e.target.dataset.i === 'course_name' && U.imp) { U.imp.course_name = e.target.value; impLibrary(e.target.value); return; }
    if (e.target.dataset.st) startAct(e.target.dataset.st, e.target);
  });
  document.addEventListener('input', (e) => {
    if (B?.route().mode !== 'use') return;
    if (e.target.dataset.i && U.imp) { // the import form: keep the draft and the running total up to date, without redrawing
      const [k, i] = e.target.dataset.i.split(':');
      if (i !== undefined) U.imp[k][+i] = e.target.value.replace(/[^0-9]/g, '').slice(0, 2); else U.imp[k] = e.target.value;
      if (i !== undefined && e.target.value !== U.imp[k][+i]) e.target.value = U.imp[k][+i];
      const sum = $('#impsum'); if (sum) sum.innerHTML = impSumHTML(U.imp);
      return;
    }
    if (e.target.dataset.f && U.draft) draftInput(e.target);
    if (e.target.id === 'csearch') { U.csearch = e.target.value; drawCourseList(); }
    if (e.target.id === 'stsearch') { ST.search = e.target.value; ST.focusSearch = true; drawStart(); }
  });

  window.UseApp = {
    init(b) { B = b; sb = b.sb; esc = b.esc; icon = b.icon; toast = b.toast; toastFail = b.toastFail; go = b.go; $ = b.$; G = window.Golf; flush(); },
    render,
    busy: () => U.scanning || !!(U.draft && (U.draft.name || U.draft.source === 'scan')) && B.route().u?.[0] === 'courses',
  };
})();
