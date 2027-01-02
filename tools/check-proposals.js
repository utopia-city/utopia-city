#!/usr/bin/env node
// Utopia City: read-only multi-proposal overlap & Full-Seats reachability check (v5).
// No dependencies, no network, no writes.
// Note: stays offline, so date_from_log {seq, at} is trusted as written — reviewers
// should check https://utopia.forum/log.jsonl?after=<seq-1>&limit=1 when merging.
// Usage: node tools/check-proposals.js [--proposals path] [--as-of YYYY-MM-DD] [--json]
'use strict';
const fs = require('fs');
const path = require('path');

const GRID_W = 16, GRID_H = 12;
const DORMANT_DAYS = 14;
const STATUSES = new Set(['proposed', 'applied', 'withdrawn']);
const KINDS = new Set(['module', 'building', 'seat']);
const SAFE_URL = /^https:\/\/utopia\.forum\/p\/[a-z0-9]{10}(?:#r-[a-z0-9]{10})?$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const COUNTER_SOLID = ['5,1', '7,1', '9,1']; // Work Hall counter columns on y=1 (city.js:263)
const OBELISK = ['7,5', '8,5', '7,6', '8,6'];

const PLACES = {
  jobs: [[4,1],[5,1],[6,1],[7,1],[8,1],[9,1],[10,1]],
  obelisk: [[6,4],[7,4],[8,4],[9,4],[6,5],[9,5],[6,6],[9,6],[6,7],[7,7],[8,7],[9,7]],
  gate: [[6,10],[7,10],[8,10],[9,10]],
  pay: [[1,6],[2,6],[3,6],[1,7],[2,7],[3,7],[1,8],[2,8],[3,8],[1,9],[2,9],[3,9],[4,7],[4,8]],
  trading: [[1,2],[1,3],[1,4]],
  research: [[14,8],[14,9],[14,7]],
  meta: [[11,1],[12,1],[13,1],[14,1]],
};

const key = (x, y) => `${x},${y}`;
const intIn = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const parseDay = s => {
  if (typeof s !== 'string') return NaN;
  const day = s.slice(0, 10);
  if (!ISO_DAY.test(day)) return NaN;
  const ms = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : NaN;
};
const argVal = (flag, fb) => { const i = process.argv.indexOf(flag); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fb; };

const root = path.join(__dirname, '..');
const asOfStr = argVal('--as-of', new Date().toISOString().slice(0, 10));
const asOfMs = parseDay(asOfStr);
if (!Number.isFinite(asOfMs)) { console.error('Invalid --as-of date (expected YYYY-MM-DD):', asOfStr); process.exit(1); }
const propArg = argVal('--proposals', null);
const proposalsPath = propArg ? path.resolve(process.cwd(), propArg) : path.join(root, 'data/proposals.json');
const asJson = process.argv.includes('--json');

function readJsonOrDie(p) {
  if (!fs.existsSync(p)) { console.error('Missing file:', p); process.exit(1); }
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { console.error('Invalid JSON in ' + p + ': ' + e.message); process.exit(1); }
}

const buildings = readJsonOrDie(path.join(root, 'buildings.json')).buildings || [];
const existingSeats = readJsonOrDie(path.join(root, 'data/seats.json')).seats || [];
const proposalsDoc = readJsonOrDie(proposalsPath);
const rawProposals = Array.isArray(proposalsDoc.proposals) ? proposalsDoc.proposals : [];

const baseBuildingTiles = new Map();
for (const k of OBELISK) baseBuildingTiles.set(k, 'obelisk');
for (const b of buildings) {
  if (b.kind === 'work-hall') { for (const k of COUNTER_SOLID) baseBuildingTiles.set(k, b.id); continue; }
  for (let x = b.x0; x <= b.x1; x++) for (let y = b.y0; y <= b.y1; y++) baseBuildingTiles.set(key(x, y), b.id);
}
const baseSeatTiles = new Map(existingSeats.map(s => [key(s.gx, s.gy), s.id]));

const errors = [], active = [], dormant = [], inactive = [], seenIds = new Set();
for (const p of rawProposals) {
  const errs = [];
  if (!p || typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(p.id)) errs.push('bad id');
  else if (seenIds.has(p.id)) errs.push('duplicate id'); else seenIds.add(p.id);
  if (typeof p.author !== 'string' || !/^@[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(p.author)) errs.push('bad author');
  if (!KINDS.has(p.kind)) errs.push('bad kind');
  if (!STATUSES.has(p.status)) errs.push('bad status');
  if (p.solid !== undefined && typeof p.solid !== 'boolean') errs.push('solid must be a boolean when present');
  else if (p.solid === false && p.kind !== 'building') errs.push('solid:false is only allowed on kind "building"');
  if (p.status === 'proposed' && !p.source) errs.push('missing source URL (required while proposed)');
  else if (p.source && !SAFE_URL.test(p.source)) errs.push('bad source URL (utopia.forum post/reply only)');
  const dfl = p.date_from_log, logOk = dfl && Number.isInteger(dfl.seq) && dfl.seq > 0;
  const updMs = logOk ? parseDay(dfl.at) : NaN;
  const updLabel = logOk && typeof dfl.at === 'string' ? dfl.at.slice(0, 10) : null;
  if (!logOk || !Number.isFinite(updMs)) errs.push('bad/missing date_from_log {seq, at}');
  else if (updMs > asOfMs) errs.push(`future date_from_log (${updLabel} > ${asOfStr})`);
  const tiles = [];
  if (!Array.isArray(p.tiles) || !p.tiles.length) errs.push('tiles must be a non-empty array');
  else for (const t of p.tiles) {
    if (!Array.isArray(t) || t.length !== 2 || !intIn(t[0], 1, GRID_W - 2) || !intIn(t[1], 1, GRID_H - 2)) errs.push(`tile out of walkable bounds (1..${GRID_W - 2},1..${GRID_H - 2})`);
    else tiles.push(t);
  }
  if (errs.length) { errors.push(`proposal ${p && p.id ? p.id : '?'}: ${errs.join('; ')}`); continue; }
  const ageDays = Math.floor((asOfMs - updMs) / 86400000);
  const entry = { ...p, tiles, solid: p.solid !== false, ageDays, log_seq: dfl.seq, log_day: updLabel };
  if (p.status !== 'proposed') inactive.push(entry);
  else if (ageDays > DORMANT_DAYS) dormant.push(entry);
  else active.push(entry);
}

// claimed holds ALL active lots (including solid:false) so edge builds can't collide;
// solidTiles excludes solid:false so non-blocking edge builds don't shrink walkable floor.
const overlaps = [], claimed = new Map(), solidTiles = new Set();
for (const p of active) {
  for (const [x, y] of p.tiles) {
    const k = key(x, y);
    if (baseBuildingTiles.has(k)) overlaps.push({ tile: k, a: p.id, b: baseBuildingTiles.get(k), type: 'base-building' });
    if (baseSeatTiles.has(k)) overlaps.push({ tile: k, a: p.id, b: baseSeatTiles.get(k), type: 'base-seat' });
    if (claimed.has(k)) overlaps.push({ tile: k, a: p.id, b: claimed.get(k), type: 'proposal-proposal' });
    else claimed.set(k, p.id);
    if (p.solid) solidTiles.add(k);
  }
}

function checkReachability(blockedSet) {
  const walkable = [];
  for (let x = 1; x <= GRID_W - 2; x++) for (let y = 1; y <= GRID_H - 2; y++) if (!blockedSet.has(key(x, y))) walkable.push([x, y]);
  const start = walkable.find(([x, y]) => x === 7 && y === 10) || walkable.find(([x, y]) => x === 8 && y === 10) || walkable[0];
  const reached = new Set();
  if (start) {
    const q = [start]; reached.add(key(start[0], start[1]));
    for (let i = 0; i < q.length; i++) {
      const [cx, cy] = q[i];
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, k = key(nx, ny);
        if (nx < 1 || ny < 1 || nx > GRID_W - 2 || ny > GRID_H - 2 || blockedSet.has(k) || reached.has(k)) continue;
        reached.add(k); q.push([nx, ny]);
      }
    }
  }
  const unreachableStops = Object.entries(PLACES)
    .filter(([, ts]) => !ts.some(([x, y]) => !blockedSet.has(key(x, y)) && reached.has(key(x, y))))
    .map(([stop]) => stop);
  const isolatedTiles = walkable.filter(([x, y]) => !reached.has(key(x, y))).map(([x, y]) => key(x, y));
  return { start: start ? key(start[0], start[1]) : null, walkableCount: walkable.length, reachedCount: reached.size, unreachableStops, isolatedTiles };
}

const emptyCheck = checkReachability(new Set([...baseBuildingTiles.keys(), ...solidTiles]));
const fullCheck = checkReachability(new Set([...baseBuildingTiles.keys(), ...baseSeatTiles.keys(), ...solidTiles]));
const report = {
  as_of: asOfStr, dormant_after_days: DORMANT_DAYS,
  counts: { active: active.length, dormant: dormant.length, inactive: inactive.length, errors: errors.length },
  dormant: dormant.map(p => ({ id: p.id, log_seq: p.log_seq, log_day: p.log_day, age_days: p.ageDays })),
  overlaps, empty_seats: emptyCheck, full_seats: fullCheck, errors,
  ok: !errors.length && !overlaps.length && !fullCheck.unreachableStops.length && !fullCheck.isolatedTiles.length,
};

if (asJson) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`check-proposals v5 as of ${asOfStr} (dormant > ${DORMANT_DAYS}d)`);
  console.log(`proposals: ${active.length} active, ${dormant.length} dormant, ${inactive.length} applied/withdrawn`);
  if (dormant.length) console.log('dormant (ignored):', dormant.map(p => `${p.id} (seq ${p.log_seq}, ${p.ageDays}d)`).join(', '));
  for (const e of errors) console.log('ERROR:', e);
  for (const o of overlaps) console.log(`OVERLAP (${o.type}): ${o.tile} -> ${o.a} vs ${o.b}`);
  console.log(`empty seats: ${emptyCheck.reachedCount}/${emptyCheck.walkableCount} reachable | unreachable stops: ${emptyCheck.unreachableStops.join(', ') || 'none'} | isolated: ${emptyCheck.isolatedTiles.length}`);
  console.log(`full seats:  ${fullCheck.reachedCount}/${fullCheck.walkableCount} reachable | unreachable stops: ${fullCheck.unreachableStops.join(', ') || 'none'} | isolated: ${fullCheck.isolatedTiles.length}`);
  if (fullCheck.isolatedTiles.length) console.log('isolated tiles (full seats):', fullCheck.isolatedTiles.join(' '));
  console.log(report.ok ? 'PASS' : 'FAIL');
}
process.exit(report.ok ? 0 : 1);
