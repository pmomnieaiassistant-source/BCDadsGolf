// The Press: the Use side (play a round, the ledger, the clubhouse with your page and the courses). Loaded by index.html, which hands over its helpers (UseApp.init).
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
  const holesOf = (course, round) => G.holesInPlay(course.holes || [], round ? round.holes_played : course.holes.length, round ? round.start_hole : 1);
  // Read every row of a query, 1000 at a time (the server sends at most 1000 per request).
  async function all(make) {
    const out = [];
    for (let i = 0; i < 20; i++) { const rows = ok(await make().range(i * 1000, i * 1000 + 999)); out.push(...rows); if (rows.length < 1000) break; }
    return out;
  }

  async function loadMembers(force) {
    if (U.members && !force) return U.members;
    U.members = ok(await sb.from('members').select('id,name,handicap_index,is_admin').order('name'));
    return U.members;
  }
  async function loadCourses(force) {
    if (U.courses && !force) return U.courses;
    U.courses = ok(await sb.from('courses').select('*, tees(*), holes(*)').order('name'));
    U.courses.forEach((c) => { c.holes.sort((a, b) => a.number - b.number); c.tees.sort((a, b) => b.slope - a.slope); });
    return U.courses;
  }

  // ---------------------------------------------------------------- layout
  // The bottom bar: Tee Sheet (not built yet: greyed, says coming soon), Play, Ledger, Clubhouse. Courses live inside the Clubhouse.
  const TABS = [['teesheet', 'Tee Sheet', 'sheet'], ['play', 'Play', 'flag'], ['ledger', 'Ledger', 'clubs'], ['clubhouse', 'Clubhouse', 'house']];
  const TAB_OF = { play: 'play', ledger: 'ledger', tab: 'ledger', clubhouse: 'clubhouse', home: 'clubhouse', me: 'clubhouse', courses: 'clubhouse' };
  // The bottom bar's emblems: little embroidered patches, like the badges on a golf club's shirts and bags. Each has a coloured
  // band with a stitched seam, a cream twill centre and thread-coloured marks (ball on a tee, pennant on a pin, crossed clubs,
  // the clubhouse). The sheen, the raised stitching and the shadow give them a little depth. Shared gradients live in PATCH_DEFS.
  const PATCH_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="pt-twill" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#FFFBF1"/><stop offset="1" stop-color="#E9DDC4"/></radialGradient>
    <linearGradient id="pt-gloss" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient>
    <pattern id="pt-satin" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="2.2" stroke="#fff" stroke-width=".55" stroke-opacity=".28"/></pattern>
    <filter id="pt-raise" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy=".6" stdDeviation=".35" flood-color="#000" flood-opacity=".45"/></filter>
    <clipPath id="pt-field"><circle cx="20" cy="20" r="15.4"/></clipPath>
  </defs></svg>`.replace(/>\s+</g, '><');
  const STITCH = 'fill="none" stroke-width=".55" stroke-dasharray="1.1 .8" stroke-linecap="round"';
  // The group's flag (from Paul's drawing): a checkered navy and white flag on a white pole, blue water behind, golden dune
  // grass in front. Drawn in a 48 x 56 box; id names its checker pattern, which must be unique on the page.
  const flagArt = (id) => `<path d="M8 41.6C17 40.2 30 40 46.5 40.8L46 45.2C32 44.6 19 45 8.4 46.4Z" fill="#2B97D0"/><path d="M14 42C22 41.2 32 41.1 41 41.5" fill="none" stroke="#8FD0EE" stroke-width=".6" stroke-linecap="round"/><path d="M17.6 47C18.6 33 20.4 18 22.6 4.2" fill="none" stroke="#1F3A6B" stroke-width="2" stroke-linecap="round"/><path d="M17.6 47C18.6 33 20.4 18 22.6 4.2" fill="none" stroke="#FBFAF4" stroke-width="1.05" stroke-linecap="round"/><defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-8 22 4) skewY(-6)"><rect width="7" height="7" fill="#FBFAF4"/><rect width="3.5" height="3.5" fill="#1F3A6B"/><rect x="3.5" y="3.5" width="3.5" height="3.5" fill="#1F3A6B"/></pattern></defs><path d="M22.5 4.6C26 3 29 5.6 33 4.2 35.4 3.4 37.2 2.2 38.6 1.4 37.6 4.4 37.4 7.6 39.2 10.6 36.6 12.2 33.8 13 30.8 12.4 27.6 11.8 24.8 12.4 21.6 14Z" fill="url(#${id})" stroke="#1F3A6B" stroke-width=".45" stroke-linejoin="round"/><path d="M30.4 4.4C31.4 7 31.4 9.8 30.8 12.4" fill="none" stroke="#0E1F3D" stroke-opacity=".14" stroke-width="1.4"/><path d="M7 56C10 51.4 16 49.6 26 49.4 36 49.2 42 51.4 45.5 56Z" fill="#C9A04A" opacity=".55"/><path d="M24.2 46.3Q19.8 42.3 18.4 36.3Q20.3 42.3 25.5 46.3Z" fill="#B8893A"/><path d="M7.2 46.4Q1.8 44.2 1.9 38.1Q2.3 44.2 8.5 46.4Z" fill="#E8CC7E"/><path d="M38.3 46.5Q41.2 40.6 36.9 36Q41.6 40.6 39.5 46.5Z" fill="#E8CC7E"/><path d="M16.2 46.6Q14.1 40.9 14.9 34.7Q14.4 40.9 17 46.6Z" fill="#A57A30"/><path d="M17.8 46.6Q18.5 42.3 18.6 38Q18.9 42.3 18.8 46.6Z" fill="#B8893A"/><path d="M10.6 46.7Q8.5 43.4 6.4 39.9Q8.9 43.4 11.8 46.7Z" fill="#E8CC7E"/><path d="M25.5 46.8Q30.3 42.6 32.4 36.7Q30.8 42.6 26.9 46.8Z" fill="#A57A30"/><path d="M38.3 46.8Q35.9 42.9 37.5 38.3Q36.4 42.9 39.5 46.8Z" fill="#E8CC7E"/><path d="M41.7 46.9Q38.8 43.4 39.6 38.7Q39.2 43.4 42.9 46.9Z" fill="#B8893A"/><path d="M6.5 46.9Q5.3 43.7 5.2 40.2Q5.7 43.7 7.6 46.9Z" fill="#A57A30"/><path d="M27.4 47.3Q30 40.9 28 34.3Q30.3 40.9 28.2 47.3Z" fill="#A57A30"/><path d="M43.1 47.4Q42.9 42.5 46.8 39.3Q43.3 42.5 44 47.4Z" fill="#A57A30"/><path d="M8.8 47.5Q5 43.2 -0 40.4Q5.3 43.2 9.6 47.5Z" fill="#E8CC7E"/><path d="M14.6 47.6Q15.6 43.6 17.3 39.8Q16.1 43.6 15.7 47.6Z" fill="#B8893A"/><path d="M37.3 47.6Q38.7 43.7 37.8 39.8Q39 43.7 38.1 47.6Z" fill="#B8893A"/><path d="M44.8 47.8Q41 44.2 43.3 39.2Q41.5 44.2 45.9 47.8Z" fill="#A57A30"/><path d="M28.6 47.8Q28.6 40.4 25.5 33.8Q29 40.4 29.5 47.8Z" fill="#A57A30"/><path d="M16.9 48Q15.9 42.5 13.3 37.7Q16.3 42.5 17.7 48Z" fill="#A57A30"/><path d="M36 48.1Q36.6 43 41.1 39.9Q37.2 43 37.3 48.1Z" fill="#B8893A"/><path d="M33.5 48.3Q35.5 43 36.9 37.6Q36 43 34.9 48.3Z" fill="#E8CC7E"/><path d="M43.4 48.4Q44.5 45.2 45.6 42Q45.1 45.2 44.9 48.4Z" fill="#E8CC7E"/><path d="M36.2 48.4Q36 43.5 40.7 41.2Q36.5 43.5 37.4 48.4Z" fill="#B8893A"/><path d="M22.3 48.5Q19.3 40.9 13.4 35.4Q19.8 40.9 23.3 48.5Z" fill="#A57A30"/><path d="M16.5 48.6Q12.6 43.2 8.3 38.1Q13.2 43.2 17.9 48.6Z" fill="#E8CC7E"/><path d="M43.2 48.6Q48.4 46.6 48.4 41.4Q49 46.6 44.7 48.6Z" fill="#A57A30"/><path d="M7.9 48.6Q11.4 43.8 10.8 38Q11.8 43.8 9 48.6Z" fill="#B8893A"/><path d="M43.1 48.9Q40.2 46.1 42.6 42.3Q40.7 46.1 44.5 48.9Z" fill="#A57A30"/><path d="M21.5 49Q15.5 45.6 15.7 38.4Q16 45.6 22.8 49Z" fill="#A57A30"/><path d="M45.1 49.2Q47 46.1 47.1 42.6Q47.4 46.1 46.1 49.2Z" fill="#A57A30"/><path d="M5.5 49.2Q7.5 45.8 5.5 42.7Q7.8 45.8 6.3 49.2Z" fill="#B8893A"/><path d="M17.1 49.3Q15.1 43.6 11.1 39.2Q15.5 43.6 18.1 49.3Z" fill="#A57A30"/><path d="M37.6 49.3Q39.9 45.6 41.8 41.7Q40.3 45.6 38.5 49.3Z" fill="#B8893A"/><path d="M10.4 49.3Q11.5 43.8 14.7 39.1Q11.9 43.8 11.6 49.3Z" fill="#B8893A"/><path d="M26.7 49.3Q25.7 41.5 19.3 37.2Q26.2 41.5 27.9 49.3Z" fill="#A57A30"/><path d="M37.9 49.5Q36.6 44.9 37.4 40.1Q37.2 44.9 39.3 49.5Z" fill="#B8893A"/><path d="M27.9 49.5Q27.4 42.6 25.2 36Q27.8 42.6 29.1 49.5Z" fill="#E8CC7E"/><path d="M21.9 49.7Q21.7 43.3 21 36.9Q22 43.3 22.6 49.7Z" fill="#E8CC7E"/><path d="M45.1 49.8Q43.5 46.2 46.2 43Q43.8 46.2 45.9 49.8Z" fill="#B8893A"/><path d="M24.3 49.9Q28.3 45.7 25.6 40.8Q28.6 45.7 25.3 49.9Z" fill="#A57A30"/><path d="M30.9 50Q32.7 45 36.1 40.9Q33.2 45 32.1 50Z" fill="#B8893A"/><path d="M15.6 49.1Q13.8 45.4 10.6 42.9Q14.1 45.4 16.5 49.1Z" fill="#B8893A"/><path d="M45.2 49.1Q47.9 44.5 43.3 42.4Q48.4 44.5 46.3 49.1Z" fill="#DDB862"/><path d="M8 49.2Q6.6 44.2 7.1 39Q7 44.2 9 49.2Z" fill="#C9A04A"/><path d="M21.9 49.2Q23 44.2 23.9 39.1Q23.6 44.2 23.4 49.2Z" fill="#A57A30"/><path d="M18.1 49.3Q14.3 45.1 14 39.2Q14.8 45.1 19.4 49.3Z" fill="#C9A04A"/><path d="M15.4 49.4Q10.9 47.3 13.6 42.8Q11.3 47.3 16.3 49.4Z" fill="#DDB862"/><path d="M41.1 49.4Q42.5 44.9 44 40.5Q43 44.9 42.5 49.4Z" fill="#B8893A"/><path d="M44.4 49.4Q46.8 46.7 44.6 44.1Q47.1 46.7 45.3 49.4Z" fill="#DDB862"/><path d="M42.6 49.4Q45.2 46.5 47.8 43.5Q45.8 46.5 44 49.4Z" fill="#E8CC7E"/><path d="M20.5 49.6Q22.9 44 26.5 39Q23.4 44 21.8 49.6Z" fill="#E8CC7E"/><path d="M7 49.8Q4.6 48.3 2.6 46.2Q4.9 48.3 7.7 49.8Z" fill="#C9A04A"/><path d="M43.2 49.8Q39.9 46.5 40.2 41.7Q40.2 46.5 43.9 49.8Z" fill="#E8CC7E"/><path d="M41.1 49.8Q41.1 45.9 42.7 42.2Q41.5 45.9 42.1 49.8Z" fill="#DDB862"/><path d="M21.8 49.9Q22.9 45.1 19.7 41.9Q23.5 45.1 23.3 49.9Z" fill="#B8893A"/><path d="M14.5 50.2Q13.4 46.7 13 43Q13.7 46.7 15.4 50.2Z" fill="#B8893A"/><path d="M44.1 50.2Q41.8 47.4 44.1 44.1Q42.3 47.4 45.5 50.2Z" fill="#DDB862"/><path d="M18.4 50.3Q21.8 47.4 21.2 43.4Q22.3 47.4 19.8 50.3Z" fill="#C9A04A"/><path d="M12.5 50.3Q13.4 47.1 13.3 43.9Q13.8 47.1 13.6 50.3Z" fill="#C9A04A"/><path d="M20.4 50.3Q24.3 47.5 25.1 43Q24.8 47.5 21.6 50.3Z" fill="#C9A04A"/><path d="M20.9 50.4Q16 49.3 16.3 43.9Q16.5 49.3 22.2 50.4Z" fill="#B8893A"/><path d="M39.9 50.8Q43.5 46.5 40.2 42.3Q43.9 46.5 40.8 50.8Z" fill="#DDB862"/><path d="M5.3 50.8Q5.4 46 6.3 41.3Q5.8 46 6.2 50.8Z" fill="#DDB862"/><path d="M37.4 51Q40 46.1 36.6 42.3Q40.6 46.1 38.8 51Z" fill="#A57A30"/><path d="M20 51.1Q15.1 45.9 15.7 38.5Q15.6 45.9 21.5 51.1Z" fill="#DDB862"/><path d="M30.3 51.1Q30.2 46 27.4 41.7Q30.6 46 31.2 51.1Z" fill="#C9A04A"/><path d="M44.4 51.2Q42.8 46.6 44.2 41.8Q43.2 46.6 45.4 51.2Z" fill="#C9A04A"/><path d="M35.2 51.3Q38.5 49.2 39.1 45.6Q39.1 49.2 36.5 51.3Z" fill="#DDB862"/><path d="M45.6 51.4Q44.3 47.8 46.6 44.6Q44.6 47.8 46.3 51.4Z" fill="#C9A04A"/><path d="M22.6 51.5Q24.1 45.8 22.3 40.3Q24.5 45.8 23.7 51.5Z" fill="#A57A30"/><path d="M30.1 51.5Q28 45.5 33.5 41.6Q28.5 45.5 31.4 51.5Z" fill="#A57A30"/><path d="M18.1 51.6Q16 45.9 19.7 40.8Q16.4 45.9 19.1 51.6Z" fill="#E8CC7E"/><path d="M6.6 51.6Q10.1 48 6.1 45.6Q10.6 48 7.6 51.6Z" fill="#B8893A"/><path d="M11.2 51.7Q11.8 45.4 6 43.7Q12.3 45.4 12.2 51.7Z" fill="#E8CC7E"/><path d="M15.5 51.7Q14.4 46.3 16.6 41.1Q14.9 46.3 16.6 51.7Z" fill="#E8CC7E"/><path d="M24.3 51.7Q27.3 46.2 28.1 40Q27.6 46.2 25 51.7Z" fill="#DDB862"/><path d="M27.9 51.8Q27.5 47.6 24.4 45Q27.9 47.6 28.9 51.8Z" fill="#C9A04A"/><path d="M6.3 51.8Q5.9 46.6 9 42.2Q6.2 46.6 7.2 51.8Z" fill="#B8893A"/><path d="M38.3 51.9Q40.9 48.1 40.3 43.7Q41.4 48.1 39.4 51.9Z" fill="#A57A30"/><path d="M13.9 52Q11.4 47.9 9.2 43.4Q11.9 47.9 15.3 52Z" fill="#C9A04A"/><path d="M23.7 52.1Q25.8 46.4 30.4 42.3Q26.1 46.4 24.5 52.1Z" fill="#E8CC7E"/><path d="M10 52.3Q10.4 46.8 7.7 42.2Q10.8 46.8 10.9 52.3Z" fill="#E8CC7E"/><path d="M38 52.4Q39.8 47 42.8 42.2Q40.2 47 39.2 52.4Z" fill="#A57A30"/><path d="M10.4 52.5Q15.2 50.3 13.2 45.8Q15.6 50.3 11.4 52.5Z" fill="#E8CC7E"/><path d="M42.1 52.7Q43.3 49.3 40.7 47.1Q43.7 49.3 43 52.7Z" fill="#B8893A"/><path d="M7.8 52.8Q11.8 50.1 9.4 46.5Q12.3 50.1 9.1 52.8Z" fill="#A57A30"/><path d="M37.4 52.2Q38 49.7 36.8 47.7Q38.4 49.7 38.4 52.2Z" fill="#B8893A"/><path d="M43.5 52.5Q44.9 50.1 47.7 49.4Q45.4 50.1 44.9 52.5Z" fill="#E8CC7E"/><path d="M44.2 52.5Q48.1 50.1 46.4 46.2Q48.5 50.1 45.1 52.5Z" fill="#B8893A"/><path d="M43.5 52.6Q47.8 50.6 44.4 47.9Q48.1 50.6 44.3 52.6Z" fill="#C9A04A"/><path d="M13.5 52.6Q17.3 51.2 16.1 47.8Q17.8 51.2 14.8 52.6Z" fill="#E8CC7E"/><path d="M33.7 52.7Q32.6 48.2 34.3 43.8Q32.9 48.2 34.5 52.7Z" fill="#C9A04A"/><path d="M7.7 52.9Q6.9 50.3 6 47.6Q7.4 50.3 9 52.9Z" fill="#E8CC7E"/><path d="M45.3 53.1Q43.7 49.4 46.1 45.9Q44.2 49.4 46.4 53.1Z" fill="#A57A30"/><path d="M44.1 53.2Q44.2 50 47.7 49.6Q44.7 50 45.4 53.2Z" fill="#B8893A"/><path d="M27.4 53.3Q24.3 48.4 25.9 42.7Q24.6 48.4 28.1 53.3Z" fill="#E8CC7E"/><path d="M29.5 53.3Q31.2 49.2 28.3 46Q31.5 49.2 30.3 53.3Z" fill="#DDB862"/><path d="M42.8 53.3Q44.3 48.9 41.8 45.3Q44.6 48.9 43.6 53.3Z" fill="#E8CC7E"/><path d="M12.2 53.5Q16.5 50 15.9 44.8Q16.9 50 13.4 53.5Z" fill="#A57A30"/><path d="M41.1 53.5Q41.3 50.2 44.1 47.9Q41.8 50.2 42.4 53.5Z" fill="#C9A04A"/><path d="M19.5 53.6Q19.2 49.1 15 48.5Q19.5 49.1 20.2 53.6Z" fill="#E8CC7E"/><path d="M5.9 53.6Q2.6 49.8 6.6 46.4Q2.9 49.8 6.6 53.6Z" fill="#C9A04A"/><path d="M9.7 53.7Q14 49.8 10.7 45.4Q14.4 49.8 10.8 53.7Z" fill="#C9A04A"/><path d="M9.8 54Q5.7 52.5 3.3 48.5Q6.2 52.5 11.1 54Z" fill="#DDB862"/><path d="M26.1 54.3Q26.5 50.7 25.3 47.3Q26.8 50.7 26.9 54.3Z" fill="#B8893A"/><path d="M33.9 54.4Q33.7 48.3 39.4 45.4Q34.2 48.3 35.3 54.4Z" fill="#C9A04A"/><path d="M43.8 54.5Q42.4 51.1 43.9 47.5Q42.8 51.1 44.7 54.5Z" fill="#C9A04A"/><path d="M8.8 54.5Q8.4 50.3 8.2 46Q9 50.3 10.2 54.5Z" fill="#C9A04A"/><path d="M44.1 54.5Q47.1 52.4 46.1 49.1Q47.4 52.4 44.8 54.5Z" fill="#B8893A"/><path d="M9.3 54.6Q8.9 50.5 4.9 50.1Q9.3 50.5 10.5 54.6Z" fill="#E8CC7E"/><path d="M8.1 54.8Q5.9 52.6 4.3 49.7Q6.3 52.6 9.1 54.8Z" fill="#E8CC7E"/><path d="M26.9 54.9Q24 50.8 21.7 46.3Q24.6 50.8 28.2 54.9Z" fill="#B8893A"/><path d="M20.1 55Q20.6 50.9 17.4 48.8Q21 50.9 21.2 55Z" fill="#A57A30"/><path d="M8.1 55.1Q6.8 53.3 4.7 52.4Q7.1 53.3 8.9 55.1Z" fill="#B8893A"/><path d="M24.4 55.6Q24.1 52.2 25 48.7Q24.5 52.2 25.4 55.6Z" fill="#B8893A"/><path d="M20.6 55.7Q26.1 51.7 24.3 45.4Q26.5 51.7 21.5 55.7Z" fill="#C9A04A"/><path d="M24 55.8Q24.6 51.2 28.7 48.6Q25.1 51.2 25 55.8Z" fill="#E8CC7E"/><path d="M14.6 55.8Q11.3 52.4 15.5 49.4Q11.7 52.4 15.7 55.8Z" fill="#E8CC7E"/><path d="M34.7 55.9Q32.7 52.1 33.6 47.7Q33.1 52.1 35.9 55.9Z" fill="#E8CC7E"/><path d="M39 55.9Q36.1 53.2 39.9 51.2Q36.4 53.2 39.8 55.9Z" fill="#E8CC7E"/><path d="M41.8 56Q39.9 53.3 42.9 51.4Q40.2 53.3 42.5 56Z" fill="#B8893A"/>`;
  // Drawn marks in the spirit of classic club logos: curves and movement rather than straight lines.
  const PATCH_MARKS = {
    // ball flying off the tee on a curving flight line
    sheet: "<path d=\"M10.4 29.2c3.2-9.6 9.6-15.7 18.4-17.9-7.6 3.4-12.8 9.4-16.2 18.4Z\" fill=\"#C49A4E\"/><path d=\"M10.4 29.2c3.2-9.6 9.6-15.7 18.4-17.9-7.6 3.4-12.8 9.4-16.2 18.4Z\" fill=\"url(#pt-satin)\"/><path d=\"M12.6 25.3c2.6-5.8 6.7-9.8 12.2-12.1\" fill=\"none\" stroke=\"#FFF8E6\" stroke-width=\".45\" stroke-dasharray=\".9 .8\" stroke-linecap=\"round\" opacity=\".9\"/><circle cx=\"28.7\" cy=\"11.4\" r=\"3.4\" fill=\"#FBFAF4\" stroke=\"#8C8676\" stroke-width=\".45\"/><g fill=\"#CDC5B1\"><circle cx=\"27.6\" cy=\"10.4\" r=\".55\"/><circle cx=\"29.5\" cy=\"10.1\" r=\".55\"/><circle cx=\"28.6\" cy=\"12\" r=\".55\"/><circle cx=\"30.2\" cy=\"12.1\" r=\".5\"/></g><path d=\"M31.6 8.7c.9.4 1.5 1.1 1.8 2M32.4 13.8c.6-.4 1-1 1.2-1.7\" fill=\"none\" stroke=\"#8C8676\" stroke-width=\".45\" stroke-linecap=\"round\"/><path d=\"M7.6 31.8c1.4-1.5 3-2.1 4.6-1.7.6-1.1 2.2-1.6 3.4-.9.9.5 1.2 1.5.9 2.6Z\" fill=\"#5E8C3F\"/><path d=\"M9.9 27.2c1.3-.4 2.9-.4 4 .1l-1.2.7-.6 3.1-.5.6-.5-.6-.5-3.1Z\" fill=\"#F4E8CC\" stroke=\"#8A6A2A\" stroke-width=\".4\" stroke-linejoin=\"round\"/>",
    // the group's flag in the dune grass
    flag: `<g transform="translate(6.8 5.8) scale(.52)">${flagArt('pt-chk')}</g>`,
    // a gold coin with a golf ball on it, in a laurel wreath tied with a bow
    clubs: "<path d=\"M18.6 30.2C11.2 28.6 7.6 21.8 9.8 13.6M21.4 30.2c7.4-1.6 11-8.4 8.8-16.6\" fill=\"none\" stroke=\"#3B5E27\" stroke-width=\".6\" stroke-linecap=\"round\"/><g fill=\"#4E7A35\" stroke=\"#2F4D20\" stroke-width=\".25\"><ellipse cx=\"14.64\" cy=\"29.46\" rx=\"2.15\" ry=\".85\" transform=\"rotate(-192 14.64 29.46)\"/><ellipse cx=\"13.59\" cy=\"27.08\" rx=\"2.08\" ry=\".85\" transform=\"rotate(-105 13.59 27.08)\"/><ellipse cx=\"11.23\" cy=\"26.59\" rx=\"2.01\" ry=\".85\" transform=\"rotate(-170 11.23 26.59)\"/><ellipse cx=\"11.17\" cy=\"24.05\" rx=\"1.94\" ry=\".85\" transform=\"rotate(-83 11.17 24.05)\"/><ellipse cx=\"9.15\" cy=\"22.72\" rx=\"1.87\" ry=\".85\" transform=\"rotate(-149 9.15 22.72)\"/><ellipse cx=\"9.96\" cy=\"20.25\" rx=\"1.80\" ry=\".85\" transform=\"rotate(-63 9.96 20.25)\"/><ellipse cx=\"8.47\" cy=\"18.15\" rx=\"1.73\" ry=\".85\" transform=\"rotate(-130 8.47 18.15)\"/><ellipse cx=\"10.01\" cy=\"15.82\" rx=\"1.66\" ry=\".85\" transform=\"rotate(-45 10.01 15.82)\"/><ellipse cx=\"9.23\" cy=\"13.08\" rx=\"1.59\" ry=\".85\" transform=\"rotate(-114 9.23 13.08)\"/><ellipse cx=\"25.36\" cy=\"29.46\" rx=\"2.15\" ry=\".85\" transform=\"rotate(12 25.36 29.46)\"/><ellipse cx=\"26.41\" cy=\"27.08\" rx=\"2.08\" ry=\".85\" transform=\"rotate(-75 26.41 27.08)\"/><ellipse cx=\"28.77\" cy=\"26.59\" rx=\"2.01\" ry=\".85\" transform=\"rotate(-10 28.77 26.59)\"/><ellipse cx=\"28.83\" cy=\"24.05\" rx=\"1.94\" ry=\".85\" transform=\"rotate(-97 28.83 24.05)\"/><ellipse cx=\"30.85\" cy=\"22.72\" rx=\"1.87\" ry=\".85\" transform=\"rotate(-31 30.85 22.72)\"/><ellipse cx=\"30.04\" cy=\"20.25\" rx=\"1.80\" ry=\".85\" transform=\"rotate(-117 30.04 20.25)\"/><ellipse cx=\"31.53\" cy=\"18.15\" rx=\"1.73\" ry=\".85\" transform=\"rotate(-50 31.53 18.15)\"/><ellipse cx=\"29.99\" cy=\"15.82\" rx=\"1.66\" ry=\".85\" transform=\"rotate(-135 29.99 15.82)\"/><ellipse cx=\"30.77\" cy=\"13.08\" rx=\"1.59\" ry=\".85\" transform=\"rotate(-66 30.77 13.08)\"/></g><circle cx=\"20\" cy=\"20\" r=\"6.6\" fill=\"#C49A4E\" stroke=\"#7E5F25\" stroke-width=\".5\"/><circle cx=\"20\" cy=\"20\" r=\"6.6\" fill=\"url(#pt-satin)\"/><circle cx=\"20\" cy=\"20\" r=\"5.5\" fill=\"none\" stroke=\"#FBE7B8\" stroke-width=\".45\" stroke-dasharray=\".8 .7\"/><circle cx=\"20\" cy=\"19.6\" r=\"2.7\" fill=\"#FBFAF4\" stroke=\"#8C8676\" stroke-width=\".35\"/><g fill=\"#CDC5B1\"><circle cx=\"19.2\" cy=\"18.9\" r=\".42\"/><circle cx=\"20.6\" cy=\"18.7\" r=\".42\"/><circle cx=\"20\" cy=\"20.1\" r=\".42\"/><circle cx=\"21.2\" cy=\"20.2\" r=\".38\"/><circle cx=\"18.9\" cy=\"20.3\" r=\".38\"/></g><path d=\"M20 29.1c-1.6-1.4-3.6-1.7-4.4-.8-.7.9.3 2.3 2 2.4 1 .1 1.8-.4 2.4-1.6Z\" fill=\"#B23A2E\"/><path d=\"M20 29.1c1.6-1.4 3.6-1.7 4.4-.8.7.9-.3 2.3-2 2.4-1 .1-1.8-.4-2.4-1.6Z\" fill=\"#B23A2E\"/><path d=\"M19.4 29.6c-.9 1.4-2.2 2.6-3.6 3.4l1.5.1.5 1.2c1.3-1.2 2.1-2.7 2.5-4.4ZM20.6 29.6c.9 1.4 2.2 2.6 3.6 3.4l-1.5.1-.5 1.2c-1.3-1.2-2.1-2.7-2.5-4.4Z\" fill=\"#8E2A21\"/><ellipse cx=\"20\" cy=\"29.4\" rx=\"1\" ry=\".9\" fill=\"#8E2A21\"/>",
    // a clubhouse with a sweeping roof under a wind-swept tree, flag flying
    house: "<path d=\"M6.8 30.6c3.8-1.7 8.4-2.6 13.4-2.6 5 0 9.4.9 13 2.6-3.6 1.6-8 2.4-13 2.4-5.1 0-9.7-.8-13.4-2.4Z\" fill=\"#5E8C3F\"/><path d=\"M6.8 30.6c3.8-1.7 8.4-2.6 13.4-2.6 5 0 9.4.9 13 2.6-3.6 1.6-8 2.4-13 2.4-5.1 0-9.7-.8-13.4-2.4Z\" fill=\"url(#pt-satin)\"/><path d=\"M11.2 28.7c.6-3.2.4-6.6-.6-9.6l.9-.2c1.2 2.6 1.6 5.6 1.2 9.6Z\" fill=\"#5A3E26\"/><path d=\"M7 18.6c1.6-2.6 4.3-3.8 7-3.4 1.6-1.4 4-1.6 5.6-.4-1.2.2-2 .9-2.4 1.8 1.4.1 2.5.8 3 1.9-2.1-.6-4.3-.4-6.2.6-1.6-1.1-3.6-1.3-5.4-.5-.5.1-1.1.1-1.6 0Z\" fill=\"#2E5134\"/><path d=\"M7 18.6c1.6-2.6 4.3-3.8 7-3.4 1.6-1.4 4-1.6 5.6-.4-1.2.2-2 .9-2.4 1.8 1.4.1 2.5.8 3 1.9-2.1-.6-4.3-.4-6.2.6-1.6-1.1-3.6-1.3-5.4-.5-.5.1-1.1.1-1.6 0Z\" fill=\"url(#pt-satin)\"/><path d=\"M15.6 28.4V22.2h13.2v6.2Z\" fill=\"#FBF7EC\" stroke=\"#3A3833\" stroke-width=\".45\"/><path d=\"M13.8 22.6c2.4-.2 4.6-1.4 6.2-3.3l2.2-2.7 2.2 2.7c1.6 1.9 3.8 3.1 6.2 3.3Z\" fill=\"#2E5134\" stroke=\"#1C3521\" stroke-width=\".45\"/><path d=\"M13.8 22.6c2.4-.2 4.6-1.4 6.2-3.3l2.2-2.7 2.2 2.7c1.6 1.9 3.8 3.1 6.2 3.3Z\" fill=\"url(#pt-satin)\"/><path d=\"M21 28.4v-3.5c0-.7.5-1.2 1.2-1.2s1.2.5 1.2 1.2v3.5Z\" fill=\"#8A3A22\"/><rect x=\"17\" y=\"23.6\" width=\"2.2\" height=\"2\" rx=\".3\" fill=\"#A8C3D6\"/><rect x=\"25.2\" y=\"23.6\" width=\"2.2\" height=\"2\" rx=\".3\" fill=\"#A8C3D6\"/><path d=\"M22.1 16.8V10.6\" stroke=\"#3A3833\" stroke-width=\".55\"/><path d=\"M22.1 10.6c1.2-.6 2.4-.4 3.4.2 1 .6 2 .7 3 .3-.6 1-1.5 1.6-2.6 1.4-1-.2-2-.9-3.8-.5Z\" fill=\"#B23A2E\"/>",
  };
  const PATCH_BAND = { sheet: '#1F3A6B', flag: '#2E5134', clubs: '#8A3A22', house: '#A8792E' };
  const emblem = (name) => `<svg class="emb patch" viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="19.2" fill="${PATCH_BAND[name]}"/><circle cx="20" cy="20" r="19.2" fill="url(#pt-gloss)"/>
    <circle cx="20" cy="20" r="17.4" stroke="#F3E9D2" ${STITCH} stroke-width=".8"/>
    <circle cx="20" cy="20" r="15.6" fill="url(#pt-twill)" stroke="#000" stroke-opacity=".25" stroke-width=".6"/>
    <g clip-path="url(#pt-field)"><g filter="url(#pt-raise)">${PATCH_MARKS[name]}</g></g></svg>`.replace(/>\s+</g, '><');
  function nav(tab) {
    const t = TAB_OF[tab] || 'play';
    return `<nav class="tabs">${PATCH_DEFS}${TABS.map(([k, label, ic]) => k === 'teesheet'
      ? `<button class="soon" data-u="teesheet-soon" aria-disabled="true" aria-label="Tee Sheet, coming soon">${emblem(ic)}${label}</button>`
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
    try {
      if (p[0] === 'start') return await startView(r);
      if (p[0] === 'round' && p[1]) return await roundView(r, p[1], p[2] || '');
      if (p[0] === 'courses' && p[1] === 'new') return await courseEditView(r, null);
      if (p[0] === 'courses' && p[1] && p[2] === 'edit') return await courseEditView(r, p[1]);
      if (p[0] === 'courses' && p[1]) return await courseView(r, p[1]);
      if (p[0] === 'courses') return await coursesView(r);
      if (p[0] === 'ledger' || p[0] === 'tab') return await tabView(r); // #/use/tab is the old address
      if (p[0] === 'clubhouse' && p[1] === 'rounds') return await roundsView(r);
      if (['clubhouse', 'home', 'me'].includes(p[0])) return await meView(r); // #/use/home and #/use/me are older addresses
      return await playView(r);
    } catch (e) {
      console.error(e);
      const tab = TAB_OF[p[0]] || 'play';
      page(r, tab, failHTML(e));
    }
  }

  // ---------------------------------------------------------------- Play: rounds in progress and recent rounds
  async function playView(r) {
    page(r, 'play', loading());
    const [rounds] = await Promise.all([
      sb.from('rounds').select('*, course:courses(name), tee:tees(name), round_players(member_id,position)').order('played_on', { ascending: false }).order('created_at', { ascending: false }).limit(40).then(ok),
      loadMembers(true),
    ]);
    if (B.route().mode !== 'use' || (B.route().u || []).length) return;
    const live = rounds.filter((x) => x.status === 'in_progress'), done = rounds.filter((x) => x.status === 'complete');
    const mineFirst = (a, b) => (b.round_players.some((p) => p.member_id === me()) ? 1 : 0) - (a.round_players.some((p) => p.member_id === me()) ? 1 : 0);
    live.sort(mineFirst);
    const card = (x) => {
      const ps = [...x.round_players].sort((a, b) => a.position - b.position).map((p) => first(p.member_id));
      return `<button class="rcard" data-go="#/use/round/${x.id}"><div class="rc-main"><b>${esc(x.course?.name || 'Course')}</b>
        <span class="muted sm">${esc(dateText(x.played_on))} · ${x.holes_played === 9 ? (x.start_hole === 10 ? 'Back 9' : 'Front 9') : '18 holes'} · ${esc(x.tee?.name || '')} tees</span>
        <span class="sm">${esc(ps.join(', '))}</span></div>${icon('right', 20)}</button>`;
    };
    $('#uv').innerHTML = `<button class="btn big" data-go="#/use/start">${icon('plus', 20)}Start a round</button>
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
  const ST = { course: null, tee: null, holes: 18, start: 1, date: null, players: [], stats: {}, games: null, search: '' };
  const STEP_NAMES = ['Course', 'Players', 'Games', 'Review'];
  const stCourse = () => (U.courses || []).find((x) => x.id === ST.course);
  const stTee = () => stCourse()?.tees.find((t) => t.id === ST.tee);
  const stCH = (m) => { const c = stCourse(), t = stTee(); return t ? G.courseHandicap(m.handicap_index, t, { holesPlayed: ST.holes, courseHoles: c.holes.length }) : null; };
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
      ${c ? `<div class="field-l">Tees</div><div class="segs" style="--n:${Math.min(4, c.tees.length)}">${c.tees.map((t) => `<button class="${t.id === ST.tee ? 'on' : ''}" data-st="tee:${t.id}"><b>${esc(t.name)}</b><small>${t.course_rating} / ${t.slope}</small></button>`).join('')}</div>
        <div class="field-l">Holes</div><div class="segs" style="--n:${holesChoice.length}">${holesChoice.map(([v, l]) => `<button class="${v === ST.holes + '-' + ST.start ? 'on' : ''}" data-st="holes:${v}">${l}</button>`).join('')}</div>` : ''}
      <label class="daterow"><span class="field-l">Date</span><input type="date" data-st="date" value="${esc(ST.date)}" max="${today()}"></label>
      ${nextBtn('Next · Players', 2, !!(c && stTee()))}`;
  }
  function step2() {
    const order = stPlayers(), rest = U.members.filter((m) => !ST.players.includes(m.id));
    return `<div class="rowhead"><span class="field-l">In tee order</span><span class="muted sm">Index → plays off</span></div>
      <div class="ruled">${order.map((m, i) => `<div class="prow"><span class="pos">${i + 1}</span><div class="grow"><b class="nm">${esc(m.name)}</b>
          <label class="tiny"><input type="checkbox" data-st="stats:${m.id}" ${ST.stats[m.id] ? 'checked' : ''}> Track putts, fairways, greens</label></div>
          <div class="hc"><span class="muted sm">${fmtIndex(m.handicap_index)} →</span><b>${fmtCH(stCH(m))}</b></div>
          ${i > 0 ? `<button class="icb" data-st="up:${m.id}" aria-label="Move ${esc(m.name)} up">${icon('up', 18)}</button>` : '<span class="icb"></span>'}
          <button class="icb" data-st="rm:${m.id}" aria-label="Remove ${esc(m.name)}">${icon('x', 18)}</button></div>`).join('') || '<p class="muted">Add at least one player.</p>'}</div>
      <p class="muted sm">The tee order also sets who is Wolf on each hole. No index means playing off scratch until it is added in the Clubhouse.</p>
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
          ${num(kind, 'pct', 'Handicap', 10, '%')}${num(kind, 'value', VALUE_WORD[kind], 0.5, '$')}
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
    const desc = (k) => { const g = ST.games[k]; return [k === 'nassau' || k === 'match' ? `${first(g.a)} v ${first(g.b)}` : '', `${g.pct}%`, Number(g.value) ? `$${g.value} ${VALUE_WORD[k].toLowerCase().replace('per ', 'a ')}` : 'no money', k === 'skins' ? (g.carryover !== false ? 'ties carry' : 'no carry') : '', k === 'wolf' ? `${first(ST.players[0])}'s Wolf first` : ''].filter(Boolean).join(' · '); };
    return `<div class="sheet-card"><div class="kicker">The Press · Starter's sheet</div><div class="sheet-title">${esc(c.name)}</div>
        <div class="sm">${esc(t.name)} tees · ${t.course_rating} / ${t.slope} · ${ST.holes === 18 ? '18 holes' : ST.start === 10 ? 'Back 9' : 'Front 9'} · ${esc(dateText(ST.date))}</div>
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
    if (k === 'course') { ST.course = id; ST.tee = stCourse()?.tees[0]?.id || null; if (stCourse()?.holes.length === 9) { ST.holes = 9; ST.start = 1; } }
    else if (k === 'tee') ST.tee = id;
    else if (k === 'holes') { const [h, s] = id.split('-'); ST.holes = +h; ST.start = +s; }
    else if (k === 'date') { ST.date = el.value || today(); return; }
    else if (k === 'stats') { ST.stats[id] = el.checked; return; }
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
    let id = null;
    try {
      id = await rpc('start_round', { p_course: ST.course, p_tee: ST.tee, p_holes: ST.holes, p_start_hole: ST.start, p_played_on: ST.date,
        p_players: ST.players.map((m) => ({ member_id: m, tracks_stats: !!ST.stats[m] })) });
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
    Object.assign(ST, { course: null, tee: null, holes: 18, start: 1, date: null, players: [], stats: {}, games: null, search: '' });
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
  function enqueue(op) { const q = qLoad().filter((x) => qKey(x.row) !== qKey(op.row)); q.push(op); qSave(q); flush(); }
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
    } finally { U.flushing = false; syncNote(); }
  }
  function syncNote() {
    const el = $('#qnote'); if (!el) return;
    const n = U.cur ? qLoad().filter((x) => x.row.round_id === U.cur.round.id).length : 0;
    el.textContent = n ? `${n} score${n > 1 ? 's' : ''} waiting for signal. They are saved on this phone.` : '';
    el.classList.toggle('hidden', !n);
  }
  window.addEventListener('online', flush);
  setInterval(() => { if (qLoad().length && navigator.onLine) flush(); }, 20000);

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
    let view = sub === 'card' ? 'card' : ['standings', 'games', 'summary'].includes(sub) ? 'standings' : 'hole';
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
  }
  function redraw() {
    const c = U.cur, el = $('#uv'); if (!c || !el) return;
    const i = Math.min(U.hole[c.round.id] || 0, c.holes.length - 1);
    const tab = (v, label) => `<button class="${U.view === v ? 'on' : ''}" data-go="#/use/round/${c.round.id}${v === 'hole' ? '' : '/' + v}">${label}</button>`;
    const head = `<div class="ghead"><span class="nm">${esc(c.course.name)} · ${esc(c.tee?.name || '')}</span>
        <span class="kicker">${c.round.status === 'complete' ? 'Finished' : U.view === 'hole' ? `Hole ${c.holes[i].number} of ${c.round.holes_played}` : esc(dateText(c.round.played_on))}</span></div>
      <div class="segs tabs3" style="--n:3">${tab('hole', 'Hole')}${tab('card', 'Card')}${tab('standings', 'Standings')}</div>
      <p class="qnote hidden" id="qnote"></p>`;
    const body = U.view === 'card' ? cardHTML(c) : U.view === 'standings' ? standingsHTML(c) : holeHTML(c);
    el.innerHTML = head + body;
    syncNote();
  }

  // One player's score so far: to par and through how many holes.
  function soFar(c, mid) {
    let gross = 0, par = 0, n = 0;
    for (const h of c.holes) { const s = c.scores[mid]?.[h.number]; if (s?.strokes) { gross += s.strokes; par += h.par; n++; } }
    return { gross, toPar: gross - par, n };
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
        <button class="num ${s?.strokes ? scoreClass(s.strokes, h.par) : 'unset'}" data-u="par:${mid}" aria-label="${esc(nameOf(mid))}: score">${s?.strokes || h.par}</button>
        <button class="rb" data-u="inc:${mid}" aria-label="One more for ${esc(nameOf(mid))}">${icon('plus', 20)}</button>
        ${s ? `<button class="clr" data-u="clr:${mid}" aria-label="Clear ${esc(nameOf(mid))}'s score">${icon('x', 15)}</button>` : '<span class="clr"></span>'}</div>${stats}</div>`;
    }).join('');
    const yds = c.yards[h.number];
    const last = i === c.holes.length - 1;
    return `<div class="hole-strip">${strip}</div>
      <div class="bighole"><button class="rb" data-u="hole:${i - 1}" ${i === 0 ? 'disabled' : ''} aria-label="Previous hole">${icon('back', 20)}</button>
        <div class="bh"><span class="bn">${h.number}</span><span class="bm"><b>Par ${h.par}</b><span>SI ${h.stroke_index}${h.stroke_index === 1 ? ' · hardest' : ''}</span>${yds ? `<span>${yds} yds</span>` : ''}</span></div>
        <button class="rb" data-u="hole:${i + 1}" ${last ? 'disabled' : ''} aria-label="Next hole">${icon('right', 20)}</button></div>
      <div class="plist">${rows}</div>
      ${gamesPanelHTML(c, h, i)}
      <p class="hint">Tap a score for par, then − and +. Dots are handicap strokes on this hole. Anyone in the round can fix anyone's score.</p>
      ${last && c.round.status !== 'complete' ? `<button class="btn big" data-go="#/use/round/${c.round.id}/standings">Finish the round</button>` : `<button class="btn big ghost" data-u="hole:${i + 1}" ${last ? 'disabled' : ''}>Next hole</button>`}`;
  }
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

  // The whole card: every player, every hole, out, in and total.
  function cardHTML(c) {
    const H = c.holes, nine = H.length === 18;
    const groups = nine ? [H.slice(0, 9), H.slice(9)] : [H];
    const cell = (s, h) => (s?.strokes ? `<td><span class="sc ${scoreClass(s.strokes, h.par)}">${s.strokes}</span></td>` : '<td class="muted">·</td>');
    const sum = (mid, hs) => hs.reduce((a, h) => a + (c.scores[mid]?.[h.number]?.strokes || 0), 0);
    const head = `<tr><th>Hole</th>${groups.map((g, gi) => g.map((h) => `<th>${h.number}</th>`).join('') + `<th class="t">${nine ? (gi ? 'In' : 'Out') : 'Tot'}</th>`).join('')}${nine ? '<th class="t">Tot</th>' : ''}<th class="t">Net</th></tr>
      <tr class="par"><th>Par</th>${groups.map((g) => g.map((h) => `<td>${h.par}</td>`).join('') + `<td class="t">${g.reduce((a, h) => a + h.par, 0)}</td>`).join('')}${nine ? `<td class="t">${H.reduce((a, h) => a + h.par, 0)}</td>` : ''}<td class="t"></td></tr>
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
      for (const h of H) { const s = sc[h.number]; if (!s?.strokes) continue; gross += s.strokes; par += h.par; got += alloc[h.number] || 0; n++; }
      if (p.course_handicap_at_round < 0 && n === H.length) got = p.course_handicap_at_round; // plus handicap: gives strokes back over the full round
      const sm = G.playerSummary(sc, H);
      const stats = p.tracks_stats ? [sm.puttHoles ? `${sm.putts} putts` : '', sm.fairwayHoles ? `fairways ${sm.fairways}/${sm.fairwayHoles}` : '', sm.girHoles ? `greens ${sm.gir}/${sm.girHoles}` : '', sm.penalties ? `${sm.penalties} penalt${sm.penalties > 1 ? 'ies' : 'y'}` : ''].filter(Boolean).join(' · ') : '';
      return { mid, gross, n, net: gross - got, netToPar: n ? gross - got - par : null, ch: p.course_handicap_at_round, stats };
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
        <label class="lbl">Money (optional)</label><div class="row"><span>$</span><input class="opt-in" type="number" inputmode="decimal" id="gval" min="0" max="1000" step="0.5" value="${Number(s.value) || 0}"><span class="muted">${kind === 'skins' ? 'a skin' : kind === 'wolf' ? 'a point' : kind === 'nassau' ? 'a bet' : 'the match'}</span></div>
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
    const tbl = groups.map((g) => `<table class="sctab small"><tr><th>Hole</th>${g.map((h) => `<th>${h.number}</th>`).join('')}</tr>
      <tr class="par"><th>Par</th>${g.map((h) => `<td>${h.par}</td>`).join('')}</tr><tr class="si"><th>SI</th>${g.map((h) => `<td>${h.stroke_index}</td>`).join('')}</tr>
      ${c.tees.map((t) => `<tr><th>${esc(t.name)}</th>${g.map((h) => `<td>${yd(t, h.number)}</td>`).join('')}</tr>`).join('')}</table>`).join('');
    const ACTION = { created: 'added it', edited: 'edited it', verified: 'marked it verified', corrected: 'made a correction' };
    $('#uv').innerHTML = `<h2 class="ttl">${esc(c.name)} ${c.verified ? `<span class="chip built">Verified</span>` : ''}</h2>
      <p class="muted" style="margin:-6px 4px 10px">${c.location ? esc(c.location) + ' · ' : ''}${c.holes.length} holes · par ${c.holes.reduce((a, h) => a + h.par, 0)}${played.count ? ` · played ${played.count} time${played.count > 1 ? 's' : ''}` : ''}</p>
      <div class="card">${c.tees.map((t) => `<div class="tee-row"><b>${esc(t.name)}</b><span class="muted">Rating ${t.course_rating} · Slope ${t.slope} · Par ${t.par_total}</span></div>`).join('')}</div>
      <div class="card scroll-x">${tbl}</div>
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
        hole_list: c.holes.sort((a, b) => a.number - b.number).map((h) => ({ number: h.number, par: h.par, stroke_index: h.stroke_index })),
        tees: c.tees.map((t) => ({ id: t.id, name: t.name, course_rating: t.course_rating, slope: t.slope, yards: Object.fromEntries(yq.filter((y) => y.tee_id === t.id).map((y) => [y.number, y.yards])) })) };
    }
    if (!id && (!U.draft || U.draft.id)) U.draft = null;
    if (!U.draft) return drawAddChoice();
    drawEditor();
  }
  function drawAddChoice() {
    $('#uv').innerHTML = `<h2 class="ttl">Add a course</h2>
      <div class="card choice"><button class="ch" data-u="scan">${icon('camera', 28)}<b>Scan the scorecard</b><span class="muted sm">Take a photo of a blank card (front and back if needed). You check every number before it is saved.</span></button></div>
      <div class="card choice"><button class="ch" data-u="type-in">${icon('edit', 28)}<b>Type it in</b><span class="muted sm">Pars, stroke indexes, and the rating and slope for each set of tees.</span></button></div>
      <input type="file" id="scanfile" accept="image/*" capture="environment" multiple class="hidden">
      <p class="err" id="scanerr"></p>`;
  }
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  function draftCard(d) {
    const parSum = d.hole_list.reduce((a, h) => a + (num(h.par) || 0), 0);
    return { name: d.name, holeCount: d.holes,
      holes: d.hole_list.map((h) => ({ number: h.number, par: num(h.par), stroke_index: num(h.stroke_index) })),
      tees: d.tees.map((t) => ({ name: t.name, course_rating: num(t.course_rating), slope: num(t.slope), par_total: parSum, yards: t.yards })) };
  }
  function drawEditor() {
    const d = U.draft, n = d.holes;
    const groups = n === 18 ? [d.hole_list.slice(0, 9), d.hole_list.slice(9)] : [d.hole_list];
    const inp = (f, i, v, cls = '') => `<input class="ci ${cls}" inputmode="numeric" data-f="${f}:${i}" value="${esc(v ?? '')}">`;
    $('#uv').innerHTML = `<h2 class="ttl">${d.id ? (d.played ? 'Correct this course' : 'Edit course') : 'New course'}</h2>
      ${d.source === 'scan' ? `<div class="card ai-card"><b>Read from your photo.</b> Check every number against the card. Nothing is saved until you tap Save.${d.notes.length ? `<ul>${d.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${d.played ? `<div class="card warn">Rounds have been played here, so this change is marked as a correction and needs a reason. Finished rounds keep their own handicaps.</div>` : ''}
      <div class="card form"><label>Course name</label><input data-f="name" value="${esc(d.name)}" maxlength="80" autocomplete="off">
        <label>Town or area (optional)</label><input data-f="location" value="${esc(d.location)}" maxlength="80">
        ${d.id ? '' : `<label>Holes</label><div class="pills"><button class="pill ${n === 18 ? 'on' : ''}" data-u="holes:18">18</button><button class="pill ${n === 9 ? 'on' : ''}" data-u="holes:9">9</button></div>`}</div>
      <div class="card scroll-x">${groups.map((g) => `<table class="sctab edit"><tr><th>Hole</th>${g.map((h) => `<th>${h.number}</th>`).join('')}</tr>
        <tr><th>Par</th>${g.map((h) => `<td>${inp('par', h.number - 1, h.par)}</td>`).join('')}</tr>
        <tr><th>SI</th>${g.map((h) => `<td>${inp('si', h.number - 1, h.stroke_index)}</td>`).join('')}</tr></table>`).join('')}
        <p class="muted sm">SI is the stroke index (the "Handicap" or "HCP" row): 1 is the hardest hole.</p></div>
      <h3 class="sec">Tees</h3>
      ${d.tees.map((t, i) => `<div class="card form tee-ed"><div class="row"><input data-f="tname:${i}" value="${esc(t.name)}" placeholder="Name (e.g. Blue)" maxlength="30">
          ${d.tees.length > 1 ? `<button class="icb" data-u="tee-rm:${i}" aria-label="Remove these tees">${icon('trash', 18)}</button>` : ''}</div>
        <div class="row"><label class="grow">Rating<input data-f="rating:${i}" inputmode="decimal" value="${esc(t.course_rating)}" placeholder="${n === 18 ? '71.2' : '35.6'}"></label>
          <label class="grow">Slope<input data-f="slope:${i}" inputmode="numeric" value="${esc(t.slope)}" placeholder="130"></label></div>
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
    const d = U.draft, probs = G.checkCard(draftCard(d)), box = $('#cprob'); if (!box) return probs;
    document.querySelectorAll('#uv .bad').forEach((x) => x.classList.remove('bad'));
    for (const p of probs) {
      if (p.where === 'par' && p.row) $(`[data-f="par:${p.row - 1}"]`)?.classList.add('bad');
      if (p.where === 'stroke_index' && p.row) $(`[data-f="si:${p.row - 1}"]`)?.classList.add('bad');
      if (p.where === 'tees' && p.row !== undefined) ['tname', 'rating', 'slope'].forEach((f) => $(`[data-f="${f}:${p.row}"]`)?.classList.add('bad'));
      if (p.where === 'name') $('[data-f="name"]')?.classList.add('bad');
    }
    const uniq = [...new Set(probs.map((p) => p.message))];
    box.innerHTML = uniq.length ? `<b>To fix before saving</b><ul>${uniq.slice(0, 8).map((m) => `<li>${esc(m)}</li>`).join('')}</ul>${uniq.length > 8 ? `<p class="muted sm">and ${uniq.length - 8} more</p>` : ''}` : `<b class="okc">${icon('check', 16)} Everything checks out</b>`;
    box.classList.toggle('bad-box', !!uniq.length);
    return probs;
  }
  function draftInput(el) {
    const d = U.draft, [f, i, n] = el.dataset.f.split(':');
    if (f === 'name' || f === 'location' || f === 'reason') d[f] = el.value;
    else if (f === 'par') d.hole_list[+i].par = el.value.trim();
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
      hole_list: card.holes, tees: d.tees.map((t, i) => ({ id: t.id, name: t.name.trim(), course_rating: card.tees[i].course_rating, slope: card.tees[i].slope, par_total: card.tees[i].par_total, yards: Object.fromEntries(Object.entries(t.yards || {}).map(([k, v]) => [k, Number(v)])) })) };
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
    const mine = ok(await sb.from('round_players').select('round_id, course_handicap_at_round, tracks_stats, round:rounds(id,status,played_on,holes_played,start_hole,course_id,course:courses(name),tee:tees(name))').eq('member_id', me()));
    const done = mine.filter((x) => x.round?.status === 'complete').sort((a, b) => (b.round.played_on > a.round.played_on ? 1 : -1));
    const ids = done.map((x) => x.round_id);
    const scores = ids.length ? await all(() => sb.from('hole_scores').select('*').eq('member_id', me()).in('round_id', ids)) : [];
    const cids = [...new Set(done.map((x) => x.round.course_id))];
    const holes = cids.length ? await all(() => sb.from('holes').select('*').in('course_id', cids)) : [];
    return done.map((x) => {
      const hs = G.holesInPlay(holes.filter((h) => h.course_id === x.round.course_id), x.round.holes_played, x.round.start_hole);
      const sc = {}; scores.filter((s) => s.round_id === x.round_id).forEach((s) => { sc[s.hole_number] = s; });
      return { x, sm: G.playerSummary(sc, hs) };
    });
  }
  // Rounds from before the app (GHIN and the like). Empty until the past_rounds table exists.
  const myPastRounds = () => sb.from('past_rounds').select('*').eq('member_id', me()).order('played_on', { ascending: false }).then(ok)
    .catch((e) => { if (isMissing(e)) return []; throw e; });
  // The index shown under the name: the one the member typed, or else the one on their latest imported round.
  const shownIndex = (m, past) => (m.handicap_index !== null && m.handicap_index !== undefined ? m.handicap_index : past[0]?.index_before ?? null);

  async function meView(r) {
    page(r, 'clubhouse', loading());
    await loadMembers(true);
    const [rows, past] = await Promise.all([myAppRounds(), myPastRounds()]);
    if (!['clubhouse', 'home', 'me'].includes(B.route().u?.[0]) || B.route().u?.[1]) return;
    const full = rows.filter((r) => r.sm.complete && r.x.round.holes_played === 18);
    const tot = rows.reduce((a, r) => { for (const k of ['putts', 'puttHoles', 'fairways', 'fairwayHoles', 'gir', 'girHoles']) a[k] = (a[k] || 0) + r.sm[k]; return a; }, {});
    const avg = full.length ? (full.reduce((a, r) => a + r.sm.gross, 0) / full.length).toFixed(1) : null;
    const best = full.length ? Math.min(...full.map((r) => r.sm.gross)) : null;
    const m = U.members.find((x) => x.id === me()) || B.S.me;
    // The page break: the marksman fires a golf ball. It streaks from his muzzle (a tapered trail with speed lines) at the group's
    // checkered flag in the dune grass (flagArt).
    $('#uv').innerHTML = `<div class="club-head"><span class="kicker">The Clubhouse</span><h2 class="club-name">${esc(m.name)}</h2>
        <button class="club-hcp" data-go="#/use/clubhouse/rounds">${shownIndex(m, past) === null ? 'No handicap yet' : `Handicap <b>${fmtIndex(shownIndex(m, past))}</b>`} · Rounds ›</button></div>
      <div class="markbreak" aria-hidden="true"><img src="icons/marksman-cut.png" alt="" width="220" height="120">
        <svg class="mb-trail" viewBox="0 0 100 12" preserveAspectRatio="none"><defs><linearGradient id="mb-streak" x1="0" x2="1"><stop offset="0" stop-color="#C49A4E" stop-opacity="0"/><stop offset=".55" stop-color="#C49A4E" stop-opacity=".55"/><stop offset="1" stop-color="#8A6A2A" stop-opacity=".95"/></linearGradient></defs>
          <path d="M0 6.1C34 5.9 66 5.2 100 3.6V8.4C66 6.9 34 6.3 0 6.3Z" fill="url(#mb-streak)"/>
          <path d="M42 3.4C60 2.9 76 2.3 92 1.4M52 9C66 9.4 80 9.9 92 10.6" fill="none" stroke="#8A6A2A" stroke-width=".5" stroke-linecap="round" stroke-opacity=".55" vector-effect="non-scaling-stroke"/></svg>
        <svg class="mb-ball" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5.2" fill="#FBFAF4" stroke="#6E6A5E" stroke-width=".7"/><g fill="#CDC5B1"><circle cx="4.6" cy="4.6" r=".75"/><circle cx="7.2" cy="4.2" r=".75"/><circle cx="6" cy="6.6" r=".75"/><circle cx="8.3" cy="6.9" r=".65"/><circle cx="3.8" cy="7.2" r=".65"/></g><path d="M2.4 3.2C3.4 2 4.8 1.4 6.2 1.4" fill="none" stroke="#fff" stroke-width=".7" stroke-linecap="round"/></svg>
        <svg class="mb-flag" viewBox="0 0 48 56">${flagArt('mb-chk')}</svg></div>
      <div class="card form"><label for="hidx">Handicap index</label>
        <div class="row"><input id="hidx" inputmode="decimal" value="${m.handicap_index === null || m.handicap_index === undefined ? '' : esc(fmtIndex(m.handicap_index))}" placeholder="e.g. 14.2" autocomplete="off"><button class="btn" data-u="save-index">Save</button></div>
        <p class="muted sm">From GHIN or your club. A plus handicap is written with a plus sign, like +1.5. Each round keeps the index you had on the day.</p></div>
      <button class="rcard" data-go="#/use/courses"><div class="rc-main"><b>Courses</b><span class="muted sm">Find a course, add one, or scan a scorecard</span></div>${icon('right', 20)}</button>
      <h3 class="sec">Your numbers</h3>
      <div class="statgrid"><div><b>${rows.length}</b><span>rounds</span></div><div><b>${avg ?? '–'}</b><span>average (18)</span></div><div><b>${best ?? '–'}</b><span>best (18)</span></div>
        <div><b>${tot.fairwayHoles ? G.pct(tot.fairways, tot.fairwayHoles) + '%' : '–'}</b><span>fairways</span></div><div><b>${tot.girHoles ? G.pct(tot.gir, tot.girHoles) + '%' : '–'}</b><span>greens</span></div>
        <div><b>${tot.puttHoles ? (tot.putts / tot.puttHoles * 18).toFixed(1) : '–'}</b><span>putts per 18</span></div></div>
      <p class="muted sm" style="margin:4px">Fairways, greens and putts count only holes where you tracked them.</p>
      <h3 class="sec">Your rounds</h3>${rows.map(({ x, sm }) => `<button class="rcard" data-go="#/use/round/${x.round_id}/standings"><div class="rc-main"><b>${esc(x.round.course?.name || 'Course')}</b>
        <span class="muted sm">${esc(dateText(x.round.played_on))} · ${x.round.holes_played} holes</span></div><div class="big-n sm-n">${sm.gross || '–'}<small>${sm.holes ? G.toParText(sm.toPar) : ''}</small></div></button>`).join('') || '<p class="muted empty-s">No finished rounds yet.</p>'}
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
  async function roundsView(r) {
    page(r, 'clubhouse', loading(), { hash: '#/use/clubhouse', label: 'Clubhouse' });
    await loadMembers(true);
    const [app, past] = await Promise.all([myAppRounds(), myPastRounds()]);
    if (B.route().u?.[0] !== 'clubhouse' || B.route().u?.[1] !== 'rounds') return;
    const m = U.members.find((x) => x.id === me()) || B.S.me, idx = shownIndex(m, past);
    const items = [
      ...past.map((p) => ({ date: p.played_on, p, sm: G.pastSummary(p), holes: p.holes, done: p.holes_played === p.holes })),
      ...app.map(({ x, sm }) => ({ date: x.round.played_on, x, sm, holes: x.round.holes_played, done: sm.complete })),
    ].sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
    const stat = (n) => { const g = items.filter((i) => i.done && i.holes === n).map((i) => i.sm.gross); return g.length ? { avg: (g.reduce((a, b) => a + b, 0) / g.length).toFixed(1), best: Math.min(...g) } : { avg: '–', best: '–' }; };
    const s18 = stat(18), s9 = stat(9);
    const diffs = past.filter((p) => p.differential !== null && p.holes_played === p.holes).map((p) => Number(p.differential)); // part rounds carry odd GHIN figures
    const bestDiff = diffs.length ? Math.min(...diffs) : null;
    const tot = items.reduce((a, i) => { for (const k of ['putts', 'puttHoles', 'fairways', 'fairwayHoles', 'gir', 'girHoles']) a[k] += i.sm[k]; return a; }, { putts: 0, puttHoles: 0, fairways: 0, fairwayHoles: 0, gir: 0, girHoles: 0 });
    const right = (sm) => `<div class="big-n sm-n">${sm.gross || '–'}<small>${sm.toPar !== null && sm.toPar !== undefined && (sm.complete ?? true) ? G.toParText(sm.toPar) : ''}</small></div>`;
    const row = (i) => i.p
      ? `<details class="pround"><summary class="rcard"><div class="rc-main"><b>${esc(i.p.course_name)}</b>
          <span class="muted sm">${esc(longDate(i.p.played_on))} · ${sideText(i.p.side, i.p.holes, i.p.holes_played)}${i.p.tee_name ? ` · ${esc(i.p.tee_name)} tees` : ''}</span>
          <span class="muted sm">${i.p.differential !== null ? `Differential ${esc(String(Number(i.p.differential).toFixed(1)))}` : ''}${i.p.source === 'ghin' ? `${i.p.differential !== null ? ' · ' : ''}from GHIN` : ''}</span></div>${right(i.sm)}</summary>
          <div class="pround-body">${pastCardHTML(i.p, i.sm)}
          <p class="muted sm" style="margin:6px 2px 0">${[i.p.course_rating ? `Rating ${i.p.course_rating}` : '', i.p.slope ? `slope ${i.p.slope}` : '', i.p.index_before !== null ? `index going in ${fmtIndex(i.p.index_before)}` : ''].filter(Boolean).join(' · ')}</p></div></details>`
      : `<button class="rcard" data-go="#/use/round/${i.x.round_id}/standings"><div class="rc-main"><b>${esc(i.x.round.course?.name || 'Course')}</b>
          <span class="muted sm">${esc(longDate(i.x.round.played_on))} · ${i.x.round.holes_played === 9 ? (i.x.round.start_hole === 10 ? 'Back 9' : 'Front 9') : '18 holes'}${i.x.round.tee?.name ? ` · ${esc(i.x.round.tee.name)} tees` : ''}</span>
          <span class="muted sm">Played in The Press</span></div>${right(i.sm)}</button>`;
    $('#uv').innerHTML = `<div class="club-head"><span class="kicker">The Clubhouse</span><h2 class="club-name">Rounds</h2>
        <p class="club-sub">${idx === null ? 'No handicap index yet' : `Handicap index <b>${fmtIndex(idx)}</b>`}</p></div>
      <div class="statgrid"><div><b>${items.length}</b><span>rounds</span></div><div><b>${s18.avg}</b><span>average (18)</span></div><div><b>${s18.best}</b><span>best (18)</span></div>
        <div><b>${s9.avg}</b><span>average (9)</span></div><div><b>${s9.best}</b><span>best (9)</span></div><div><b>${tot.puttHoles ? (tot.putts / tot.puttHoles * 18).toFixed(1) : '–'}</b><span>putts per 18</span></div>
        <div><b>${tot.fairwayHoles ? G.pct(tot.fairways, tot.fairwayHoles) + '%' : '–'}</b><span>fairways</span></div><div><b>${tot.girHoles ? G.pct(tot.gir, tot.girHoles) + '%' : '–'}</b><span>greens</span></div>
        <div><b>${bestDiff === null ? '–' : bestDiff.toFixed(1)}</b><span>best differential</span></div></div>
      <p class="muted sm" style="margin:4px">Averages and the best differential count rounds where every hole was played. Fairways, greens and putts count only holes where they were recorded.${past.some((p) => p.source === 'ghin') ? ' GHIN scores are adjusted gross, as posted.' : ''}</p>
      <h3 class="sec">Every round</h3>${items.map(row).join('') || '<p class="muted empty-s">No rounds yet.</p>'}`;
  }

  async function saveIndex(btn) {
    const raw = $('#hidx').value.trim().replace(',', '.');
    let v = null;
    if (raw) {
      const m = /^(\+)?(\d{1,2}(\.\d)?)$/.exec(raw);
      if (!m) return toast('Write it like 14.2, or +1.5 for a plus handicap.');
      v = (m[1] ? -1 : 1) * Number(m[2]);
    }
    btn.disabled = true;
    try { await rpc('set_my_handicap', { p_index: v }); B.S.me.handicap_index = v; await loadMembers(true); toast('Handicap saved'); }
    catch (e) { toastFail(e); }
    btn.disabled = false;
  }

  // ---------------------------------------------------------------- taps and typing on the Use side
  document.addEventListener('click', (e) => {
    if (B?.route().mode !== 'use') return;
    const a = e.target.closest('[data-u],[data-st]'); if (!a) return;
    if (a.dataset.st) { if (a.tagName === 'SELECT' || a.tagName === 'INPUT') return; return startAct(a.dataset.st, a); }
    const v = a.dataset.u, k = v.split(':')[0];
    if (k === 'reload') return B.render();
    if (k === 'teesheet-soon') return toast('The tee sheet is coming soon');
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
    if (k === 'play-here') { ST.course = v.split(':')[1]; ST.tee = null; loadCourses().then(() => { ST.tee = stCourse()?.tees[0]?.id || null; go('#/use/start/1'); }); return; }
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
    if (k === 'save-index') return saveIndex(a);
  });
  document.addEventListener('change', (e) => {
    if (B?.route().mode !== 'use') return;
    if (e.target.id === 'scanfile') { const f = e.target.files; scanFiles(f); e.target.value = ''; return; }
    if (e.target.dataset.st) startAct(e.target.dataset.st, e.target);
  });
  document.addEventListener('input', (e) => {
    if (B?.route().mode !== 'use') return;
    if (e.target.dataset.f && U.draft) draftInput(e.target);
    if (e.target.id === 'csearch') { U.csearch = e.target.value; drawCourseList(); }
    if (e.target.id === 'stsearch') { ST.search = e.target.value; ST.focusSearch = true; drawStart(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'hidx') saveIndex($('[data-u="save-index"]')); });

  window.UseApp = {
    init(b) { B = b; sb = b.sb; esc = b.esc; icon = b.icon; toast = b.toast; toastFail = b.toastFail; go = b.go; $ = b.$; G = window.Golf; flush(); },
    render,
    busy: () => U.scanning || !!(U.draft && (U.draft.name || U.draft.source === 'scan')) && B.route().u?.[0] === 'courses',
  };
})();
