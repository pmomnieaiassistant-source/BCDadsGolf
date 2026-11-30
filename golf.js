// The Press: the golf math. Pure functions only (no screen, no network), so every rule can be tested on its own.
// Used by the app (window.Golf) and by the tests (require). Golf rules have right and wrong answers: change a rule here
// only on purpose, with a test, and never silently.
(function (root) {
  const G = {};

  // ---------------------------------------------------------------- handicaps
  // Course handicap (World Handicap System): index x slope / 113 + (course rating - par), rounded to the nearest whole number
  // (.5 rounds up, the same as the database). A 9-hole course stores 9-hole rating and par, so the index is halved.
  // Nine holes played on an 18-hole tee use half of the 18-hole figure. No index means no handicap (null): that player plays gross.
  G.roundHalfUp = (x) => Math.floor(x + 0.5);
  G.courseHandicap = (index, tee, { holesPlayed = 18, courseHoles = 18 } = {}) => {
    if (index === null || index === undefined || index === '' || !tee) return null;
    const i = Number(index), slope = Number(tee.slope), cr = Number(tee.course_rating), par = Number(tee.par_total);
    if (![i, slope, cr, par].every(Number.isFinite)) return null;
    if (courseHoles === 9) return G.roundHalfUp((i / 2) * (slope / 113) + (cr - par));
    const full = i * (slope / 113) + (cr - par);
    return G.roundHalfUp(holesPlayed === 9 ? full / 2 : full);
  };

  // Strokes on each hole: they land in stroke-index order (hardest first); more strokes than holes wraps round,
  // so some holes get two. holes: [{ number, stroke_index }]. Returns { holeNumber: strokes }.
  G.allocateStrokes = (n, holes) => {
    const out = {}; holes.forEach((h) => { out[h.number] = 0; });
    const count = holes.length;
    if (!count || !(n > 0)) return out;
    const order = [...holes].sort((a, b) => a.stroke_index - b.stroke_index);
    const each = Math.floor(n / count), extra = n % count;
    order.forEach((h, rank) => { out[h.number] = each + (rank < extra ? 1 : 0); });
    return out;
  };

  // Strokes each player receives in a game: course handicaps scaled by the game's percentage (100 = full, 0 = straight up),
  // then measured from the lowest player, who gives strokes to everyone else. players: [{ id, ch }] (ch null counts as 0).
  // Returns { playerId: { holeNumber: strokes } } and the strokes each player gets in total.
  G.gameStrokes = (players, pct, holes) => {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const adj = players.map((x) => ({ id: x.id, n: G.roundHalfUp(((Number(x.ch) || 0) * p) / 100) }));
    const base = adj.length ? Math.min(...adj.map((a) => a.n)) : 0;
    const perHole = {}, total = {};
    adj.forEach((a) => { total[a.id] = a.n - base; perHole[a.id] = G.allocateStrokes(a.n - base, holes); });
    return { perHole, total };
  };

  // ---------------------------------------------------------------- holes and stats
  // The holes in the order they are played. A 9-hole round on an 18-hole course is the front (start 1) or the back (start 10).
  G.holesInPlay = (courseHoles, holesPlayed, startHole = 1) => {
    const all = [...courseHoles].sort((a, b) => a.number - b.number);
    if (holesPlayed === 9 && all.length === 18) return all.filter((h) => (startHole === 10 ? h.number >= 10 : h.number <= 9));
    return all;
  };

  // ---------------------------------------------------------------- dual-par ("slash") holes and changes for one round
  // A slash hole can play one stroke longer (a 4/5 is par 4, alt_par 5). A round keeps its own choices: hole_pars
  // { "18": 5 } (a slash hole with no entry is "don't know" and shows as 4/5) and hole_si { "18": 9, ... } for a moved
  // stroke index. The course itself never changes. The database (round_layout, set_round_hole) gives the same answers.
  G.parText = (h) => (h.unresolved && h.alt_par ? `${h.par}/${h.alt_par}` : String(h.par));
  G.roundHoles = (holes, round) => holes.map((h) => {
    const o = round?.hole_pars?.[h.number] ?? round?.hole_pars?.[String(h.number)];
    const si = round?.hole_si?.[h.number] ?? round?.hole_si?.[String(h.number)];
    return { ...h, base_par: h.par, base_si: h.stroke_index, par: o ?? h.par, stroke_index: si ?? h.stroke_index,
      unresolved: !!h.alt_par && (o === undefined || o === null), changed: o !== undefined && o !== null && o !== h.par && o !== h.alt_par };
  });
  // Move one hole to a new stroke index: the holes between its old and new place shift by one, so every hole keeps its own
  // number. holes: [{ number, stroke_index }] (as played today). Returns { holeNumber: strokeIndex } for every hole.
  G.moveStrokeIndex = (holes, number, newSi) => {
    const byRank = [...holes].sort((a, b) => a.stroke_index - b.stroke_index), vals = byRank.map((h) => h.stroke_index);
    const pos = vals.indexOf(Number(newSi));
    if (pos < 0 || !holes.some((h) => h.number === number)) return null;
    const order = byRank.map((h) => h.number).filter((n) => n !== number);
    order.splice(pos, 0, number);
    return Object.fromEntries(order.map((n, i) => [n, vals[i]]));
  };
  // The rating, slope and par a round is played to. When every slash hole plays long and the tees have the long layout's
  // rating, that is used. Any other difference in par is estimated: 0.2 of rating and 1 of slope per stroke of par.
  G.LAYOUT_RATING_PER_PAR = 0.2; G.LAYOUT_SLOPE_PER_PAR = 1;
  G.roundLayout = (tee, holes, holePars) => {
    const eff = (h) => { const o = holePars?.[h.number] ?? holePars?.[String(h.number)]; return o === undefined || o === null ? h.par : Number(o); };
    const slash = holes.filter((h) => h.alt_par);
    const useAlt = slash.length > 0 && slash.every((h) => eff(h) === h.alt_par) && tee.alt_course_rating != null && tee.alt_slope != null;
    const basePar = (h) => (useAlt && h.alt_par ? h.alt_par : h.par);
    const altPar = Number(tee.par_total) + slash.reduce((a, h) => a + (h.alt_par - h.par), 0);
    const d = holes.reduce((a, h) => a + eff(h) - basePar(h), 0);
    const rating = (useAlt ? Number(tee.alt_course_rating) : Number(tee.course_rating)) + G.LAYOUT_RATING_PER_PAR * d;
    const slope = (useAlt ? Number(tee.alt_slope) : Number(tee.slope)) + G.LAYOUT_SLOPE_PER_PAR * d;
    return { course_rating: Math.round(rating * 10) / 10, slope: Math.max(55, Math.min(155, slope)), par_total: (useAlt ? altPar : Number(tee.par_total)) + d,
      estimated: d !== 0, long_layout: useAlt };
  };

  // Green in regulation: a manual override wins; otherwise strokes to the green known: on in (par - 2) or fewer;
  // otherwise strokes minus putts. Unknown (null) when neither is recorded.
  G.gir = (s, par) => {
    if (!s) return null;
    if (s.gir_override === true || s.gir_override === false) return s.gir_override;
    if (s.strokes_to_green !== null && s.strokes_to_green !== undefined) return s.strokes_to_green <= par - 2;
    if (s.putts !== null && s.putts !== undefined && s.strokes) return s.strokes - s.putts <= par - 2;
    return null;
  };

  // One player's round: gross, holes scored, to par, and the optional stats (only counting holes where they were recorded).
  G.playerSummary = (scores, holes) => {
    const out = { gross: 0, holes: 0, par: 0, parGross: 0, putts: 0, puttHoles: 0, fairways: 0, fairwayHoles: 0, gir: 0, girHoles: 0, penalties: 0 };
    for (const h of holes) {
      const s = scores[h.number]; if (!s || !s.strokes) continue;
      out.gross += s.strokes; out.holes++;
      if (!h.unresolved) { out.par += h.par; out.parGross += s.strokes; } // a 4/5 nobody has picked yet counts for the total, not for par
      if (s.putts !== null && s.putts !== undefined) { out.putts += s.putts; out.puttHoles++; }
      if (h.par > 3 && s.tee_result) { out.fairwayHoles++; if (s.tee_result === 'fairway') out.fairways++; }
      const g = G.gir(s, h.par); if (g !== null) { out.girHoles++; if (g) out.gir++; }
      if (s.penalties) out.penalties += s.penalties;
    }
    out.toPar = out.parGross - out.par;
    out.complete = out.holes === holes.length;
    return out;
  };
  // A past round (public.past_rounds: imported from GHIN and the like). Its lists hold one entry per hole of the side played,
  // in hole order; null means not recorded (or, in scores, not played). To par only when every hole was played and pars are known.
  G.pastSummary = (r) => {
    const first = r.side === 'back' ? 10 : 1, n = r.holes;
    const at = (k, i) => (r[k] && r[k][i] !== undefined ? r[k][i] : null);
    const holes = Array.from({ length: n }, (_, i) => ({ number: first + i, par: at('pars', i), si: at('stroke_index', i), score: at('scores', i),
      putts: at('putts', i), fairway: at('fairways', i), gir: at('greens', i) }));
    const out = { holes, gross: r.gross, complete: r.holes_played === n, par: null, toPar: null,
      putts: 0, puttHoles: 0, fairways: 0, fairwayHoles: 0, gir: 0, girHoles: 0 };
    if (holes.every((h) => h.par)) out.par = holes.reduce((a, h) => a + h.par, 0);
    if (out.complete && out.par !== null) out.toPar = r.gross - out.par;
    for (const h of holes) {
      if (h.score === null) continue;
      if (h.putts !== null) { out.putts += h.putts; out.puttHoles++; }
      if (h.fairway !== null && h.par !== 3) { out.fairwayHoles++; if (h.fairway) out.fairways++; }
      if (h.gir !== null) { out.girHoles++; if (h.gir) out.gir++; }
    }
    return out;
  };
  // Score differential (World Handicap System): (113 / slope) x (adjusted gross - course rating), to one decimal. A 9-hole score
  // uses the 9-hole rating. The database works out the same number when a round is imported (add_past_round).
  G.differential = (gross, rating, slope) => (gross > 0 && rating > 0 && slope > 0 ? Math.round((113 / slope) * (gross - rating) * 10) / 10 : null);
  G.toParText = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
  G.pct = (a, b) => (b ? Math.round((100 * a) / b) : null);

  // ---------------------------------------------------------------- games
  // Every game reads the same hole scores and applies its own rules. ctx: { holes (play order), players: [{ id, ch }],
  // scores: { playerId: { holeNumber: strokes } } }. A hole counts only once every player in the game has a score on it.
  const netOf = (ctx, strokes, pid, n) => ctx.scores[pid][n] - (strokes.perHole[pid][n] || 0);
  const scored = (ctx, n) => ctx.players.every((p) => ctx.scores[p.id] && ctx.scores[p.id][n] > 0);
  const zero = (ctx) => Object.fromEntries(ctx.players.map((p) => [p.id, 0]));
  const money = (ctx, pts, value) => { const total = Object.values(pts).reduce((a, b) => a + b, 0), n = ctx.players.length; const out = {}; for (const p of ctx.players) out[p.id] = G.cents(value * (n * pts[p.id] - total)); return out; };
  G.cents = (x) => Math.round(x * 100) / 100;

  // Skins: on each hole the lowest score wins a skin if nobody ties it. With carry-over, a tied hole's skin carries to the next.
  // Each skin is paid by every other player (value each).
  G.skins = (ctx, s = {}) => {
    const value = Number(s.value) || 0, carry = s.carryover !== false;
    const strokes = G.gameStrokes(ctx.players, s.pct ?? 100, ctx.holes);
    const won = zero(ctx), rows = [];
    let pot = 1, through = 0;
    for (const h of ctx.holes) {
      if (!scored(ctx, h.number)) break; // skins are played in order: stop at the first unfinished hole
      through = h.number;
      const nets = ctx.players.map((p) => ({ id: p.id, net: netOf(ctx, strokes, p.id, h.number) }));
      const best = Math.min(...nets.map((x) => x.net)), lead = nets.filter((x) => x.net === best);
      if (lead.length === 1) { won[lead[0].id] += pot; rows.push({ number: h.number, winner: lead[0].id, skins: pot }); pot = 1; }
      else { rows.push({ number: h.number, winner: null, skins: 0, carried: carry ? pot : 0 }); pot = carry ? pot + 1 : 1; }
    }
    const done = ctx.holes.every((h) => scored(ctx, h.number));
    return { kind: 'skins', rows, points: won, unclaimed: done && pot > 1 ? pot - 1 : 0, through, done, money: money(ctx, won, value), strokes: strokes.total };
  };

  // Match play between two players: the lower net score wins the hole. The match ends once one player is more holes up than
  // there are holes left ("3 and 2"). value goes to the winner; a halved match pays nothing.
  G.matchPlay = (ctx, s = {}) => {
    const [a, b] = ctx.players, value = Number(s.value) || 0;
    const strokes = G.gameStrokes(ctx.players, s.pct ?? 100, ctx.holes);
    let up = 0, played = 0, closed = null; const rows = [];
    for (const h of ctx.holes) {
      if (closed) break;
      if (!scored(ctx, h.number)) continue;
      played++;
      const na = netOf(ctx, strokes, a.id, h.number), nb = netOf(ctx, strokes, b.id, h.number);
      const w = na < nb ? a.id : nb < na ? b.id : null; up += w === a.id ? 1 : w === b.id ? -1 : 0;
      rows.push({ number: h.number, winner: w, up });
      const left = ctx.holes.length - played;
      if (Math.abs(up) > left) closed = { up: Math.abs(up), left };
    }
    const done = !!closed || played === ctx.holes.length;
    const leader = up > 0 ? a.id : up < 0 ? b.id : null;
    const result = !done ? null : leader === null ? 'Halved' : closed && closed.left > 0 ? `${closed.up} and ${closed.left}` : `${Math.abs(up)} up`;
    const pts = zero(ctx); if (done && leader) pts[leader] = 1;
    const m = { [a.id]: 0, [b.id]: 0 }; if (done && leader) { m[leader] = value; m[leader === a.id ? b.id : a.id] = -value; }
    return { kind: 'match', rows, up, leader, status: leader ? `${Math.abs(up)} up` : 'All square', played, done, result, points: pts, money: m, strokes: strokes.total };
  };

  // Nassau: three match-play bets between two players, front nine, back nine and the whole eighteen, each worth value.
  // A tied bet is a push. (No presses yet.)
  G.nassau = (ctx, s = {}) => {
    const value = Number(s.value) || 0, half = Math.floor(ctx.holes.length / 2);
    const strokesAll = G.gameStrokes(ctx.players, s.pct ?? 100, ctx.holes);
    // the same per-hole strokes for every bet: strokes come from the whole round, not re-spread over each nine
    const withStrokes = (holes) => { const r = { ...ctx, holes }; return betOf(r, strokesAll, value); };
    const front = withStrokes(ctx.holes.slice(0, half)), back = withStrokes(ctx.holes.slice(half)), overall = withStrokes(ctx.holes);
    const m = zero(ctx); for (const bet of [front, back, overall]) for (const id in bet.money) m[id] = G.cents(m[id] + bet.money[id]);
    const pts = zero(ctx); for (const bet of [front, back, overall]) if (bet.done && bet.leader) pts[bet.leader] += 1;
    return { kind: 'nassau', front, back, overall, done: overall.done && front.done && back.done, points: pts, money: m, strokes: strokesAll.total };
  };
  // one Nassau bet: holes won and lost, played to the end of its holes (no closing out early, since the overall bet runs on)
  function betOf(ctx, strokes, value) {
    const [a, b] = ctx.players; let up = 0, played = 0;
    for (const h of ctx.holes) {
      if (!scored(ctx, h.number)) continue; played++;
      const na = netOf(ctx, strokes, a.id, h.number), nb = netOf(ctx, strokes, b.id, h.number);
      up += na < nb ? 1 : nb < na ? -1 : 0;
    }
    const done = played === ctx.holes.length, leader = up > 0 ? a.id : up < 0 ? b.id : null;
    const m = { [a.id]: 0, [b.id]: 0 }; if (done && leader) { m[leader] = value; m[leader === a.id ? b.id : a.id] = -value; }
    return { up, leader, played, done, status: leader ? `${Math.abs(up)} up` : 'All square', money: m };
  }

  // Wolf, for 3 or 4 players. The Wolf rotates through the tee order (hole 1: first player, and so on) unless someone changes
  // it. On each hole the Wolf picks a partner, goes Lone Wolf, or declares Blind Wolf before anyone tees off. The side with the
  // lowest best net ball wins the hole. Points (all settings): partner hole won: each winner gets teamWin; Lone Wolf wins: the
  // Wolf gets loneWin; Lone Wolf loses: each opponent gets loneLoss; Blind Wolf the same with blindWin and blindLoss; a tied
  // hole gives tie to everyone. Money: each pair settles the difference in points times value.
  G.WOLF_DEFAULTS = { pct: 100, teamWin: 1, loneWin: 2, loneLoss: 1, blindWin: 4, blindLoss: 2, tie: 0, value: 0 };
  G.wolfFor = (ctx, holeIndex) => ctx.players[holeIndex % ctx.players.length].id;
  G.wolf = (ctx, picks = {}, s = {}) => {
    const c = { ...G.WOLF_DEFAULTS, ...s };
    const strokes = G.gameStrokes(ctx.players, c.pct, ctx.holes);
    const pts = zero(ctx), rows = [];
    ctx.holes.forEach((h, i) => {
      const pick = picks[h.number] || {}, wolf = pick.wolf || G.wolfFor(ctx, i);
      const row = { number: h.number, wolf, choice: pick.choice || null, partner: pick.partner || null, result: null, points: {} };
      rows.push(row);
      if (!row.choice || !scored(ctx, h.number)) return; // waiting for the Wolf's call or for scores
      const ids = ctx.players.map((p) => p.id);
      const side = row.choice === 'partner' && row.partner ? [wolf, row.partner] : [wolf];
      const others = ids.filter((id) => !side.includes(id));
      const best = (grp) => Math.min(...grp.map((id) => netOf(ctx, strokes, id, h.number)));
      const a = best(side), b = best(others);
      const add = (id, n) => { if (!n) return; pts[id] += n; row.points[id] = (row.points[id] || 0) + n; };
      if (a === b) { row.result = 'tie'; ids.forEach((id) => add(id, c.tie)); return; }
      const wolfWon = a < b;
      if (row.choice === 'partner') { row.result = wolfWon ? 'wolf side' : 'others'; (wolfWon ? side : others).forEach((id) => add(id, c.teamWin)); }
      else {
        const blind = row.choice === 'blind'; row.result = wolfWon ? 'wolf' : 'others';
        if (wolfWon) add(wolf, blind ? c.blindWin : c.loneWin); else others.forEach((id) => add(id, blind ? c.blindLoss : c.loneLoss));
      }
    });
    const done = rows.every((r) => r.result !== null);
    return { kind: 'wolf', rows, points: pts, done, money: money(ctx, pts, Number(c.value) || 0), strokes: strokes.total, settings: c };
  };

  G.GAMES = {
    skins: { name: 'Skins', min: 2, max: 8, run: (ctx, s) => G.skins(ctx, s) },
    nassau: { name: 'Nassau', min: 2, max: 2, eighteen: true, run: (ctx, s) => G.nassau(ctx, s) },
    match: { name: 'Match play', min: 2, max: 2, run: (ctx, s) => G.matchPlay(ctx, s) },
    wolf: { name: 'Wolf', min: 3, max: 4, run: (ctx, s, picks) => G.wolf(ctx, picks, s) },
  };

  // Who pays whom: the fewest payments that settle everyone's net amount (positive = is owed money). Whole cents only.
  G.settle = (net) => {
    const cents = Object.entries(net).map(([id, v]) => ({ id, c: Math.round(Number(v) * 100) })).filter((x) => x.c !== 0);
    const sum = cents.reduce((a, x) => a + x.c, 0);
    if (sum !== 0) throw new Error('amounts do not add up to zero');
    const owed = cents.filter((x) => x.c > 0).sort((a, b) => b.c - a.c), owes = cents.filter((x) => x.c < 0).map((x) => ({ id: x.id, c: -x.c })).sort((a, b) => b.c - a.c);
    const out = []; let i = 0, j = 0;
    while (i < owes.length && j < owed.length) {
      const pay = Math.min(owes[i].c, owed[j].c);
      out.push({ from: owes[i].id, to: owed[j].id, amount: pay / 100 });
      owes[i].c -= pay; owed[j].c -= pay;
      if (!owes[i].c) i++; if (!owed[j].c) j++;
    }
    return out;
  };

  // Balances from a list of entries ({ from, to, amount }): net per person, then the simplest way to settle.
  G.balances = (entries) => {
    const net = {};
    for (const e of entries) { net[e.from] = G.cents((net[e.from] || 0) - Number(e.amount)); net[e.to] = G.cents((net[e.to] || 0) + Number(e.amount)); }
    return { net, payments: G.settle(net) };
  };

  // ---------------------------------------------------------------- scorecards and courses
  // Checks on a scorecard before it is saved (the scan, or typing it in). Returns problems: [{ where, row?, message }].
  // card: { name, holeCount (9 or 18), holes: [{ number, par, stroke_index }], tees: [{ name, course_rating, slope, par_total, yards? }] }
  G.checkCard = (card) => {
    const problems = [], n = card.holeCount;
    const add = (where, message, row) => problems.push(row === undefined ? { where, message } : { where, row, message });
    if (!card.name || String(card.name).trim().length < 2) add('name', 'Give the course a name.');
    if (n !== 9 && n !== 18) { add('holes', 'A course has 9 or 18 holes.'); return problems; }
    const holes = card.holes || [];
    if (holes.length !== n) add('holes', `Expected ${n} holes, found ${holes.length}.`);
    const nums = holes.map((h) => Number(h.number));
    for (let k = 1; k <= n; k++) if (!nums.includes(k)) add('holes', `Hole ${k} is missing.`);
    holes.forEach((h) => {
      if (!Number.isInteger(Number(h.par)) || h.par < 3 || h.par > 6) add('par', 'Par must be 3, 4, 5 or 6.', h.number);
      if (!Number.isInteger(Number(h.stroke_index)) || h.stroke_index < 1 || h.stroke_index > 18) add('stroke_index', 'Stroke index must be 1 to 18.', h.number);
    });
    const si = holes.map((h) => Number(h.stroke_index)), uniq = new Set(si);
    if (uniq.size !== si.length) {
      const dup = si.filter((x, i) => si.indexOf(x) !== i);
      holes.filter((h) => dup.includes(Number(h.stroke_index))).forEach((h) => add('stroke_index', `Stroke index ${h.stroke_index} is used twice.`, h.number));
    } else if (n === 18 && !(si.length === 18 && si.every((x) => x >= 1 && x <= 18))) add('stroke_index', 'Stroke indexes must be 1 to 18, each once.');
    else if (n === 9 && si.length === 9) {
      const ok = si.every((x) => x >= 1 && x <= 9) || si.every((x) => x % 2 === 1) || si.every((x) => x % 2 === 0);
      if (!ok) add('stroke_index', 'On a 9-hole card the stroke indexes must be 1 to 9, or all odd, or all even.');
    }
    const parSum = holes.reduce((a, h) => a + (Number(h.par) || 0), 0);
    const [lo, hi] = n === 18 ? [60, 74] : [27, 37];
    if (parSum < lo || parSum > hi) add('par', `The pars add up to ${parSum}, which is not a usual par for ${n} holes (${lo} to ${hi}).`);
    const tees = card.tees || [];
    if (!tees.length) add('tees', 'Add at least one set of tees.');
    const [rlo, rhi] = n === 18 ? [55, 80] : [27, 40];
    tees.forEach((t, i) => {
      const label = t.name ? `${t.name} tees` : `Tee set ${i + 1}`;
      if (!t.name || !String(t.name).trim()) add('tees', `${label}: give them a name.`, i);
      if (!(Number(t.slope) >= 55 && Number(t.slope) <= 155)) add('tees', `${label}: slope must be 55 to 155.`, i);
      if (!(Number(t.course_rating) >= rlo && Number(t.course_rating) <= rhi)) add('tees', `${label}: course rating must be ${rlo} to ${rhi}.`, i);
      if (Number(t.par_total) !== parSum) add('tees', `${label}: par ${t.par_total} does not match the holes (${parSum}).`, i);
      for (const [num, y] of Object.entries(t.yards || {})) if (y !== null && y !== '' && !(Number(y) >= 30 && Number(y) <= 800)) add('yards', `${label}, hole ${num}: yardage looks wrong.`, Number(num));
    });
    const names = tees.map((t) => String(t.name || '').trim().toLowerCase()).filter(Boolean);
    if (new Set(names).size !== names.length) add('tees', 'Two sets of tees have the same name.');
    return problems;
  };

  // "Is this Granite Links?": existing courses whose names look like the one being added.
  const STOP = new Set(['the', 'golf', 'club', 'course', 'country', 'cc', 'gc', 'links', 'of', 'and', 'at', 'gcc', 'resort']);
  const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
  G.similarCourses = (name, courses) => {
    const a = new Set(words(name)); if (!a.size) return [];
    return courses.filter((c) => {
      const b = new Set(words(c.name)); if (!b.size) return false;
      let both = 0; for (const w of a) if (b.has(w)) both++;
      return both / Math.min(a.size, b.size) >= 0.6 || both / (a.size + b.size - both) >= 0.5;
    });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = G;
  else root.Golf = G;
})(typeof window !== 'undefined' ? window : globalThis);
