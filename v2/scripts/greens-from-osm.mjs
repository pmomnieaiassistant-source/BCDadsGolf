// Green front / middle / back for each hole of the club's courses, from OpenStreetMap (© OpenStreetMap contributors,
// ODbL 1.0). For each numbered hole path (golf=hole, ref=N) the green is the mapped green (golf=green) at the path's end;
// the middle is the green outline's centre, and front and back are the outline's nearest and farthest points along the
// final approach. A hole is left out (never guessed) when its path is missing or duplicated, no green is at its end, two
// holes end on the same green, or the path's length is far from the scorecard's yardage.
// Tee boxes (golf=tee) carry no hole number or colour on the map, so each is matched by measurement: a box near the
// start of a hole's path belongs to that hole, and each of the card's tees takes the box whose playing length (along
// the hole path to the green's middle) is closest to that tee's yardage, within 15 yards or 5%. A tee with no box
// that close is left out.
// These are approximations from a public map: not surveyed, and not today's pin or today's tee markers.
//
//   node v2/scripts/greens-from-osm.mjs fetch <cache dir>              downloads each course's map data (network)
//   node v2/scripts/greens-from-osm.mjs build <cache dir> > out.json   builds data/course-geometry from the cache
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const R = 6_371_008.8, rad = Math.PI / 180;
const round6 = (x) => Math.round(x * 1e6) / 1e6;

/** Local flat metres around an origin (fine across one golf hole). */
export function project(origin) {
  const kx = R * rad * Math.cos(origin.lat * rad), ky = R * rad;
  return {
    to: (p) => ({ x: (p.lng - origin.lng) * kx, y: (p.lat - origin.lat) * ky }),
    from: (q) => ({ lat: round6(origin.lat + q.y / ky), lng: round6(origin.lng + q.x / kx) }),
  };
}

/** Area centre of a closed outline (points in metres). Falls back to the vertex mean for a degenerate outline. */
export function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], c = p.x * q.y - q.x * p.y;
    a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  }
  if (Math.abs(a) < 1e-9) return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function edgeDist(pt, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)));
  }
  return best;
}
/** Path length in metres. */
export function pathLength(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; }

/** Where a point meets a path: how far along it (metres from the start) and how far off it. */
export function along(pt, path) {
  let best = { at: 0, off: Infinity }, run = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    const t = l2 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2)) : 0;
    const off = Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
    if (off < best.off) best = { at: run + t * l, off };
    run += l;
  }
  return best;
}

/**
 * Tee boxes for one hole. `path` runs tee to green (metres), `middle` is the green's middle, `boxes` are tee-box
 * centres near the start of this hole, `card` maps each tee name to its yardage on this hole. Each tee takes the box
 * whose playing length is nearest its yardage (within 15 yd or 5%), so two tees can share one box, but only tees within
 * 20 yd of each other on the card: otherwise the box keeps the tee it fits best, and none if two far-apart tees fit it
 * about equally (within 5 yd). Returns
 * { name: point } and, for checking, each match's difference in yards.
 */
export function teesForPath(path, middle, boxes, card) {
  const total = pathLength(path) + dist(path[path.length - 1], middle);
  // Playing length from a box: to the point where it meets the path, then along the path to the green's middle.
  const lengths = boxes.map((b) => { const a = along(b, path); return (a.off + total - a.at) / 0.9144; });
  const tees = {}, diffs = {}, at = {};
  for (const [name, yards] of Object.entries(card)) {
    if (!(yards > 0)) continue;
    let bi = -1, bd = Infinity;
    lengths.forEach((L, i) => { const d = Math.abs(L - yards); if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0 && bd <= Math.max(15, yards * 0.05)) { tees[name] = boxes[bi]; diffs[name] = Math.round(lengths[bi] - yards); at[name] = bi; }
  }
  // Tees more than 20 yards apart on the card cannot share one box: keep only the closest match(es) and drop the rest.
  for (const bi of new Set(Object.values(at))) {
    const names = Object.keys(at).filter((n) => at[n] === bi), ys = names.map((n) => card[n]);
    if (names.length < 2 || Math.max(...ys) - Math.min(...ys) <= 20) continue;
    const best = Math.min(...names.map((n) => Math.abs(diffs[n])));
    const keep = names.filter((n) => Math.abs(diffs[n]) <= best + 5), ky = keep.map((n) => card[n]);
    const clear = Math.max(...ky) - Math.min(...ky) <= 20; // two far-apart tees fit equally well: the box cannot tell them apart
    for (const n of names) if (!clear || !keep.includes(n)) { delete tees[n]; delete diffs[n]; }
  }
  return { tees, diffs };
}

/**
 * One hole: the path (points in metres, tee to green) and the greens near it. Returns the green's index and its
 * front / middle / back in metres, or a reason it was left out.
 */
export function greenForPath(path, greens, maxGapM = 40) {
  const end = path[path.length - 1];
  let gi = -1, gd = Infinity;
  greens.forEach((g, i) => { const d = inside(end, g) ? 0 : edgeDist(end, g); if (d < gd) { gd = d; gi = i; } });
  if (gi < 0 || gd > maxGapM) return { reason: 'no green at the end of the hole path' };
  const g = greens[gi], c = centroid(g);
  // Final approach: from the path point about 60 m short of the end (or the start of the path), toward the green middle.
  let from = path[0];
  for (let i = path.length - 2; i >= 0; i--) { from = path[i]; if (dist(path[i], end) >= 60) break; }
  const dx = c.x - from.x, dy = c.y - from.y, l = Math.hypot(dx, dy);
  if (l < 1) return { reason: 'the hole path does not lead to the green' };
  const u = { x: dx / l, y: dy / l };
  const along = g.map((p) => (p.x - c.x) * u.x + (p.y - c.y) * u.y);
  const lo = Math.min(...along), hi = Math.max(...along);
  return { green: gi, center: c, front: { x: c.x + lo * u.x, y: c.y + lo * u.y }, back: { x: c.x + hi * u.x, y: c.y + hi * u.y } };
}

// ------------------------------------------------------------------ network (fetch)

const UA = 'press-golf-greens/1.0 (club app; one request per course)';
const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Where the map names a course differently from the scorecard. */
const MAP_NAMES = { 'Ocean Edge Golf Club': 'Ocean Edge golf Brewster' };

async function locate(name, place) {
  for (const q of [MAP_NAMES[name], `${name}, ${place}`, name].filter(Boolean)) {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA } });
    const hits = (await res.json()).filter((h) => h.class === 'leisure' && h.type === 'golf_course');
    await sleep(1200); // the public geocoder asks for at most one request a second
    if (hits.length) return hits[0];
  }
  return null;
}

async function overpass(bbox) {
  const [s, n, w, e] = bbox;
  return overpassQuery(`[out:json][timeout:60];(way["golf"="hole"](${s},${w},${n},${e});way["golf"="green"](${s},${w},${n},${e});relation["golf"="green"](${s},${w},${n},${e});nwr["golf"="tee"](${s},${w},${n},${e}););out geom;`);
}

async function overpassQuery(q) {
  for (let round = 0; round < 5; round++) for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) { const j = JSON.parse(text); if (!j.remark) return j; process.stderr.write(`  ${new URL(url).host}: ${j.remark.slice(0, 80)}\n`); }
      else process.stderr.write(`  ${new URL(url).host}: HTTP ${res.status}\n`);
    } catch (e) { process.stderr.write(`  ${new URL(url).host}: ${e.cause?.code ?? e.message}\n`); }
    await sleep(5000 * (round + 1)); // the public servers are shared: back off and try again
  }
  throw new Error('No map server answered.');
}

async function fetchAll(dir, courses) {
  mkdirSync(dir, { recursive: true });
  for (const c of courses) {
    const file = join(dir, slug(c.name) + '.json');
    if (existsSync(file)) {
      // The course's own boundary, so a neighbouring course's holes are never used.
      const cached = JSON.parse(readFileSync(file, 'utf8'));
      if (!cached.tees) {
        // Tee boxes were added after the first download: fetch them for the same box.
        const pad = 0.004, [s, n, w, e] = cached.bbox.map(Number);
        cached.tees = await overpassQuery(`[out:json][timeout:60];(nwr["golf"="tee"](${s - pad},${w - pad},${n + pad},${e + pad}););out geom;`);
        writeFileSync(file, JSON.stringify(cached));
        process.stderr.write(`${c.name}: ${cached.tees.elements.length} tee boxes saved\n`);
        await sleep(3000);
      }
      if (!cached.outline && cached.osm) {
        const [type, id] = cached.osm.split('/');
        cached.outline = await overpassQuery(`[out:json][timeout:60];${type}(${id});out geom;`);
        writeFileSync(file, JSON.stringify(cached));
        process.stderr.write(`${c.name}: boundary saved\n`);
        await sleep(3000);
      }
      continue;
    }
    const hit = await locate(c.name, c.place);
    if (!hit) { process.stderr.write(`${c.name}: not found on the map\n`); continue; }
    const pad = 0.004, [s, n, w, e] = hit.boundingbox.map(Number);
    const data = await overpass([s - pad, n + pad, w - pad, e + pad]);
    writeFileSync(file, JSON.stringify({ name: c.name, osm: `${hit.osm_type}/${hit.osm_id}`, bbox: hit.boundingbox, data }));
    process.stderr.write(`${c.name}: ${data.elements.length} map features\n`);
    await sleep(3000);
  }
}

// ------------------------------------------------------------------ build

const ringOf = (el) => {
  if (el.type === 'way') return el.geometry?.map((p) => ({ lat: p.lat, lng: p.lon })) ?? [];
  const outer = (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry).sort((a, b) => b.geometry.length - a.geometry.length)[0];
  return outer ? outer.geometry.map((p) => ({ lat: p.lat, lng: p.lon })) : [];
};

/** The scorecard's yardages for a hole, across its tees. */
const yardsRange = (course, n) => {
  const ys = course.tees.map((t) => t.yards[n - 1]).filter((y) => typeof y === 'number' && y > 0);
  return ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
};

export function buildCourse(course, cached) {
  const n = course.par.length, els = cached.data.elements;
  const [s, nn, w, e] = cached.bbox.map(Number);
  const origin = { lat: (s + nn) / 2, lng: (w + e) / 2 };
  const P = project(origin);
  const insideBox = (p) => p.lat >= s - 0.001 && p.lat <= nn + 0.001 && p.lng >= w - 0.001 && p.lng <= e + 0.001;
  const greens = els.filter((x) => x.tags?.golf === 'green').map(ringOf).filter((r) => r.length >= 3).map((r) => r.map(P.to));
  // The course's own boundary (all its outer rings), when the map has one: holes must end inside it (or within 30 m).
  const bounds = (cached.outline?.elements ?? []).flatMap((el) => el.type === 'way' ? [ringOf(el)] : (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry.map((p) => ({ lat: p.lat, lng: p.lon })))).filter((r) => r.length >= 3).map((r) => r.map(P.to));
  const ours = (pt) => !bounds.length || bounds.some((b) => inside(pt, b) || edgeDist(pt, b) <= 30);
  const teeEls = [...(cached.tees?.elements ?? []), ...els.filter((x) => x.tags?.golf === 'tee')];
  const seen = new Set();
  const boxes = teeEls.filter((x) => !seen.has(x.type + x.id) && seen.add(x.type + x.id)).map((x) => {
    if (x.type === 'node') return P.to({ lat: x.lat, lng: x.lon });
    const r = ringOf(x).map(P.to); return r.length >= 3 ? centroid(r) : r.length ? r[0] : null;
  }).filter((b) => b && ours(b));
  const routes = new Map();
  for (const x of els.filter((x) => x.type === 'way' && x.tags?.golf === 'hole')) {
    const ref = Number(String(x.tags.ref ?? '').trim());
    const pts = ringOf(x);
    if (!Number.isInteger(ref) || ref < 1 || ref > n || pts.length < 2 || !insideBox(pts[pts.length - 1])) continue;
    const m = pts.map(P.to);
    if (!ours(m[m.length - 1]) || !ours(m[0])) continue;
    m.tags = x.tags;
    routes.set(ref, [...(routes.get(ref) ?? []), m]);
  }
  // The club's main loop: the mapped loop name ("golf:links") with the most numbered holes, when one clearly leads.
  const loops = new Map();
  for (const [ref, rs] of routes) for (const r of rs) { const l = r.tags?.['golf:links']; if (l) loops.set(l, (loops.get(l) ?? new Set()).add(ref)); }
  const ranked = [...loops].map(([l, refs]) => [l, refs.size]).sort((a, b) => b[1] - a[1]);
  const main = ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : null;
  const holes = [], skipped = [], used = new Map();
  for (let h = 1; h <= n; h++) {
    const yr = yardsRange(course, h);
    const fits = (r) => { const len = pathLength(r) / 0.9144; return !yr || (len >= yr[0] * 0.8 && len <= yr[1] * 1.2); };
    let rs = routes.get(h) ?? [];
    // Two paths with this number (a second loop inside the club): narrow by the card's length, the club's main loop,
    // the card's par, then the path clearly nearest the longest tee. Still two: left out.
    const parOk = (r) => r.tags?.par == null || Number(r.tags.par) === course.par[h - 1];
    const mainLoop = (r) => !!main && r.tags?.['golf:links'] === main;
    for (const keep of [fits, mainLoop, parOk]) if (rs.length > 1 && rs.filter(keep).length >= 1) rs = rs.filter(keep);
    if (rs.length > 1 && yr) {
      const off = rs.map((r) => Math.abs(pathLength(r) / 0.9144 - yr[1])).sort((a, b) => a - b);
      if (off[1] - off[0] >= 25) rs = rs.filter((r) => Math.abs(pathLength(r) / 0.9144 - yr[1]) === off[0]);
    }
    if (rs.length !== 1) { skipped.push({ hole: h, reason: rs.length ? 'two mapped paths share this number' : 'no mapped hole path' }); continue; }
    const len = pathLength(rs[0]) / 0.9144;
    if (!fits(rs[0])) { skipped.push({ hole: h, reason: `mapped path ${Math.round(len)} yd, card ${yr[0]}–${yr[1]} yd` }); continue; }
    const got = greenForPath(rs[0], greens);
    if (!got.center) { skipped.push({ hole: h, reason: got.reason }); continue; }
    if (used.has(got.green)) { skipped.push({ hole: h, reason: `ends on the same green as hole ${used.get(got.green)}` }); continue; }
    used.set(got.green, h);
    holes.push({ hole: h, path: rs[0], middle: got.center, body: { hole: h, tees: {}, green: { front: P.from(got.front), center: P.from(got.center), back: P.from(got.back), outline: null }, fairway: null, hazards: [] } });
  }
  // Tee boxes: a box belongs to the hole whose path start is nearest (within 150 m, and within 60 m of that path's line).
  const starts = holes.map((x) => x.path[0]);
  const teeChecks = [];
  for (const x of holes) {
    const mine = boxes.filter((b) => {
      const d = starts.map((st) => dist(b, st)), i = holes.indexOf(x);
      return d[i] <= 150 && d[i] === Math.min(...d) && along(b, x.path).off <= 60;
    });
    const card = Object.fromEntries(course.tees.map((t) => [t.tee, t.yards[x.hole - 1]]));
    const got = teesForPath(x.path, x.middle, mine, card);
    for (const [name, pt] of Object.entries(got.tees)) x.body.tees[name] = P.from(pt);
    teeChecks.push({ hole: x.hole, boxes: mine.length, matched: Object.keys(got.tees).length, of: Object.values(card).filter((y) => y > 0).length, diffs: got.diffs });
    delete x.path; delete x.middle;
  }
  // A green two holes both claimed is dropped from both: neither can be trusted.
  const shared = new Set(skipped.filter((x) => x.reason.startsWith('ends on the same green')).map((x) => Number(x.reason.match(/hole (\d+)/)[1])));
  return { name: course.name, teeChecks, holes: holes.filter((x) => !shared.has(x.hole)), skipped: [...skipped, ...[...shared].map((h) => ({ hole: h, reason: 'another hole ends on the same green' }))].sort((a, b) => a.hole - b.hole) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, dir] = process.argv.slice(2);
  const courses = JSON.parse(readFileSync(new URL('../../data/courses/courses.json', import.meta.url), 'utf8'));
  if (mode === 'fetch') await fetchAll(dir, courses);
  else if (mode === 'build') {
    const out = [];
    for (const c of courses) {
      const file = join(dir, slug(c.name) + '.json');
      if (!existsSync(file)) { process.stderr.write(`${c.name}: no map data\n`); continue; }
      const b = buildCourse(c, JSON.parse(readFileSync(file, 'utf8')));
      const tm = b.teeChecks.reduce((a, t) => a + t.matched, 0), tt = b.teeChecks.reduce((a, t) => a + t.of, 0);
      process.stderr.write(`${c.name}: tees ${tm}/${tt}; ${b.holes.length}/${c.par.length} holes${b.skipped.length ? '; left out: ' + b.skipped.map((x) => `${x.hole} (${x.reason})`).join(', ') : ''}\n`);
      out.push(b);
    }
    process.stdout.write(JSON.stringify({
      source: '© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright',
      retrieved: new Date().toISOString().slice(0, 10),
      method: 'Each numbered hole path (golf=hole) ends on a mapped green (golf=green); middle = the green outline\'s area centre; front/back = the outline\'s nearest and farthest points along the final approach. Holes left out when the path is missing, duplicated, far from the card\'s yardage, or shares a green. Tees: each mapped tee box (golf=tee) near the start of a hole path is measured along the path to the green\'s middle, and each card tee takes the box nearest its yardage (within 15 yd or 5%); unmatched tees are left out. Not surveyed; not today\'s pin or tee markers.',
      courses: out.map(({ name, holes, skipped }) => ({ name, holes, skipped })),
    }, null, 1) + '\n');
  } else { process.stderr.write('Usage: fetch <dir> | build <dir>\n'); process.exit(1); }
}
