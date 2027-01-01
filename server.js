const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/([a-z0-9-]+\.)*crazygames\.com$/i,
  /^https:\/\/([a-z0-9-]+\.)*crazygames-app\.com$/i,
  /^https:\/\/([a-z0-9-]+\.)*crazygames\.net$/i,
  /^https:\/\/drone-evade(-asia|-eu)?\.onrender\.com$/i,
  /^http:\/\/localhost(:\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/i
];
function isAllowedOrigin(origin) {
  if (!origin) return true;
  return ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin));
}
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
const io = new Server(server, {
  cors: {
    origin(origin, cb) {
      cb(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST'],
    credentials: false
  }
});
// Guarantee CORS headers on /socket.io/socket.io.js & EIO=4 polling requests
server.prependListener('request', (req, res) => {
  const origin = req.headers && req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
});
if (io.engine && typeof io.engine.on === 'function') {
  io.engine.on('headers', (headers, req) => {
    const origin = req && req.headers && req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
    }
  });
}

const PORT = process.env.PORT || 3000;
const WORLD_W = 1920;
const WORLD_H = 1280;
const TICK_HZ = 25;
const DT = 1 / TICK_HZ;

const CHANNEL_PRESETS = {
  'asia-normal': { id: 'asia-normal', name: 'ASIA · NORMAL', cap: 25, speedMult: 1.0, scoreMult: 1.0, blastMult: 1.0, spawnMult: 1.0, scrapMult: 1.0, dashCd: 1.75 },
  'asia-hard':   { id: 'asia-hard',   name: 'ASIA · HARD x1.5', cap: 25, speedMult: 1.18, scoreMult: 1.5, blastMult: 1.15, spawnMult: 0.80, scrapMult: 1.4, dashCd: 1.54 },
  'eu-normal':   { id: 'eu-normal',   name: 'EUROPE · NORMAL', cap: 25, speedMult: 1.0, scoreMult: 1.0, blastMult: 1.0, spawnMult: 1.0, scrapMult: 1.0, dashCd: 1.75 },
  'eu-hard':     { id: 'eu-hard',     name: 'EUROPE · HARD x1.5', cap: 25, speedMult: 1.18, scoreMult: 1.5, blastMult: 1.15, spawnMult: 0.80, scrapMult: 1.4, dashCd: 1.54 },
  'na-normal':   { id: 'na-normal',   name: 'AMERICAS · NORMAL', cap: 25, speedMult: 1.0, scoreMult: 1.0, blastMult: 1.0, spawnMult: 1.0, scrapMult: 1.0, dashCd: 1.75 },
  'na-hard':     { id: 'na-hard',     name: 'AMERICAS · HARD x1.5', cap: 25, speedMult: 1.18, scoreMult: 1.5, blastMult: 1.15, spawnMult: 0.80, scrapMult: 1.4, dashCd: 1.54 }
};

const PILOT_COLORS = ['#38bdf8', '#fbbf24', '#c084fc', '#fb7185', '#34d399', '#60a5fa', '#facc15', '#2dd4bf'];

const VALID_SKINS = new Set(['default', 'arctic', 'desert', 'cyber', 'crimson', 'gold', 'forest', 'navy', 'hazard', 'toxic', 'cobalt', 'inferno', 'phantom', 'plasma', 'obsidian']);
const VALID_TRAILS = new Set(['standard', 'cyan', 'frost', 'sand', 'emerald', 'pulse', 'blade', 'amber', 'toxic_smoke', 'violet', 'sakura', 'matrix', 'starlight', 'glitch', 'gold_dragon']);
const VALID_TITLE_IDS = new Set([
  'rookie', 'first_surv', 'dodge_instinct',
  'drone_hunter', 'blast_architect', 'chain_master', 'boom_mania', 'chain_god', 'hexa_killer',
  'steel_nerve', 'veteran', 'immortal', 'wave_breaker', 'score_maker', 'overkill_ace',
  'emp_master', 'time_stopper', 'iron_wall', 'invincible_shield', 'speed_freak', 'nearmiss_pro',
  'brave_heart', 'overload_lord', 'shadow_agent', 'neon_collector', 'gold_guardian',
  'top_ten', 'podium_hunter', 'weekly_champ', 'legend_pilot',
  'warmup', 'regular_agent', 'channel_keeper', 'surv_30', 'surv_60', 'passion_pilot',
  'novice_hunter', 'drone_slayer', 'chain_rookie', 'armor_breaker', 'hexa_predator',
  'brush_master', 'paper_thin', 'supply_troop', 'jammer_agent', 'cheetah',
  'deco_rookie', 'fashion_leader', 'ace_candidate', 'overload_survivor'
]);
const sanitizeSkin = (v) => (VALID_SKINS.has(v) ? v : 'default');
const sanitizeTrail = (v) => (VALID_TRAILS.has(v) ? v : 'standard');
const sanitizeTitle = (v) => (VALID_TITLE_IDS.has(v) ? v : 'rookie');

// --- KST Daily & Weekly Leaderboard Storage ---
const DATA_DIR = path.join(__dirname, 'data');
const RANK_FILE = path.join(DATA_DIR, 'rankings.json');

function getKstPeriods() {
  // Exact KST (UTC+9) midnight boundaries; weekly resets every Monday 00:00 KST (ISO-8601 week)
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');

  const iso = new Date(Date.UTC(y, kst.getUTCMonth(), kst.getUTCDate()));
  const dayNum = iso.getUTCDay() || 7; // Mon=1 .. Sun=7
  iso.setUTCDate(iso.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(iso.getUTCFullYear(), 0, 1));
  const wk = String(Math.ceil((((iso - yearStart) / 86400000) + 1) / 7)).padStart(2, '0');
  return { dailyKey: `${y}-${m}-${d}`, weeklyKey: `${iso.getUTCFullYear()}-W${wk}` };
}

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = (process.env.SUPABASE_KEY || '').trim();
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

function getSupabaseHeaders(extra = {}) {
  const headers = { apikey: SUPABASE_KEY, ...extra };
  // New sb_secret_ / sb_publishable_ keys are opaque (not JWTs) and go on apikey only
  if (!SUPABASE_KEY.startsWith('sb_')) {
    headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return headers;
}

let rankStore = { weekly: {}, all: { ALL: [] }, daily: {} };
try {
  if (fs.existsSync(RANK_FILE)) {
    rankStore = JSON.parse(fs.readFileSync(RANK_FILE, 'utf8'));
  }
} catch {
  rankStore = { weekly: {}, all: { ALL: [] }, daily: {} };
}

let supabaseHasExtraCols = true;

function dedupeRankList(entries) {
  const sorted = [...entries].sort((a, b) => {
    const scoreDiff = (b.score || 0) - (a.score || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const cidDiff = (b.clientId ? 1 : 0) - (a.clientId ? 1 : 0);
    if (cidDiff !== 0) return cidDiff;
    return (b.bestTime || 0) - (a.bestTime || 0);
  });
  const out = [];
  const byCid = new Map();
  const byNameScore = new Map();
  const byName = new Map();
  const mergeInto = (target, srcEntry) => {
    if ((srcEntry.score || 0) > (target.score || 0)) {
      target.score = Math.floor(srcEntry.score || 0);
      target.name = srcEntry.name || target.name;
    }
    target.wave = Math.max(target.wave || 1, srcEntry.wave || 1);
    target.bestTime = Math.max(target.bestTime || 0, srcEntry.bestTime || 0);
    if (!target.clientId && srcEntry.clientId) target.clientId = srcEntry.clientId;
    if ((!target.title || target.title === 'rookie') && srcEntry.title && srcEntry.title !== 'rookie') {
      target.title = srcEntry.title;
    }
  };
  for (const raw of sorted) {
    const entry = {
      name: String(raw.name || '조종사').trim().slice(0, 10) || '조종사',
      score: Math.floor(Number(raw.score) || 0),
      wave: Number(raw.wave) || 1,
      clientId: raw.clientId || '',
      title: sanitizeTitle(raw.title || 'rookie'),
      bestTime: Number(raw.bestTime) || 0
    };
    const nsKey = `${entry.name.toLowerCase()}|${entry.score}`;
    const nameKey = entry.name.toLowerCase();
    // 1) Same clientId
    if (entry.clientId && byCid.has(entry.clientId)) {
      mergeInto(byCid.get(entry.clientId), entry);
      continue;
    }
    // 2) Same player name + identical score (blocks duplicate rows with missing/mismatched clientId)
    if (byNameScore.has(nsKey)) {
      const target = byNameScore.get(nsKey);
      mergeInto(target, entry);
      if (target.clientId && !byCid.has(target.clientId)) byCid.set(target.clientId, target);
      continue;
    }
    // 3) Same player name merged into a single row (keeps highest score / max wave / max bestTime)
    if (byName.has(nameKey)) {
      const target = byName.get(nameKey);
      mergeInto(target, entry);
      if (target.clientId && !byCid.has(target.clientId)) byCid.set(target.clientId, target);
      byNameScore.set(`${target.name.toLowerCase()}|${target.score}`, target);
      continue;
    }
    out.push(entry);
    if (entry.clientId) byCid.set(entry.clientId, entry);
    byNameScore.set(nsKey, entry);
    if (!byName.has(nameKey)) byName.set(nameKey, entry);
  }
  out.sort((a, b) => (b.score || 0) - (a.score || 0));
  return out;
}

async function loadRanksFromSupabase() {
  if (!USE_SUPABASE) return;
  try {
    const cols = supabaseHasExtraCols
      ? 'bucket,period,name,score,wave,client_id,title,best_time'
      : 'bucket,period,name,score,wave,client_id';
    let res = await fetch(
      `${SUPABASE_URL}/rest/v1/rankings?select=${cols}&order=score.desc&limit=1000`,
      { headers: getSupabaseHeaders() }
    );
    if (!res.ok && supabaseHasExtraCols && res.status === 400) {
      supabaseHasExtraCols = false;
      console.warn('Supabase rankings missing title/best_time columns — falling back to base columns');
      res = await fetch(
        `${SUPABASE_URL}/rest/v1/rankings?select=bucket,period,name,score,wave,client_id&order=score.desc&limit=1000`,
        { headers: getSupabaseHeaders() }
      );
    }
    if (!res.ok) {
      console.error('Supabase load error:', res.status, await res.text());
      return;
    }
    const rows = await res.json();
    const next = { weekly: {}, all: { ALL: [] }, daily: {} };
    const allEntries = [];
    for (const r of rows) {
      if (r.bucket !== 'daily' && r.bucket !== 'weekly' && r.bucket !== 'all') continue;
      const entry = {
        name: String(r.name || '조종사').trim().slice(0, 10) || '조종사',
        score: Math.floor(Number(r.score) || 0),
        wave: Number(r.wave) || 1,
        clientId: r.client_id || '',
        title: sanitizeTitle(r.title || 'rookie'),
        bestTime: Number(r.best_time) || 0
      };
      allEntries.push(entry);
      if (r.bucket !== 'all') {
        if (!next[r.bucket][r.period]) next[r.bucket][r.period] = [];
        next[r.bucket][r.period].push({ ...entry });
      }
    }
    next.all.ALL = dedupeRankList(allEntries).slice(0, 500);
    for (const b of ['daily', 'weekly']) {
      for (const k of Object.keys(next[b])) {
        next[b][k] = dedupeRankList(next[b][k]).slice(0, 500);
      }
    }
    rankStore = next;
    io.emit('rankings', getLeaderboards());
    console.log('Supabase 통합 랭킹 동기화 완료');
  } catch (err) {
    console.error('Supabase load failed:', err.message);
  }
}

async function upsertRankToSupabase(bucket, period, name, score, wave, clientId = '', title = 'rookie', bestTime = 0) {
  if (!USE_SUPABASE) return;
  try {
    const row = { bucket, period, name, score, wave, updated_at: new Date().toISOString() };
    if (clientId) row.client_id = clientId;
    if (supabaseHasExtraCols) {
      row.title = sanitizeTitle(title);
      row.best_time = Number((bestTime || 0).toFixed(1));
    }
    let res = await fetch(`${SUPABASE_URL}/rest/v1/rankings?on_conflict=bucket,period,name`, {
      method: 'POST',
      headers: getSupabaseHeaders({
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      }),
      body: JSON.stringify([row])
    });
    if (!res.ok && supabaseHasExtraCols && res.status === 400) {
      supabaseHasExtraCols = false;
      delete row.title;
      delete row.best_time;
      res = await fetch(`${SUPABASE_URL}/rest/v1/rankings?on_conflict=bucket,period,name`, {
        method: 'POST',
        headers: getSupabaseHeaders({
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        }),
        body: JSON.stringify([row])
      });
    }
    if (!res.ok) {
      console.error('Supabase upsert error:', res.status, await res.text());
    }
  } catch (err) {
    console.error('Supabase upsert failed:', err.message);
  }
}

async function deleteRankFromSupabase(bucket, period, name, clientId) {
  if (!USE_SUPABASE || !clientId) return;
  try {
    const url = `${SUPABASE_URL}/rest/v1/rankings?bucket=eq.${encodeURIComponent(bucket)}&period=eq.${encodeURIComponent(period)}&name=eq.${encodeURIComponent(name)}&client_id=eq.${encodeURIComponent(clientId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: getSupabaseHeaders()
    });
    if (!res.ok) {
      console.error('Supabase delete error:', res.status, await res.text());
    }
  } catch (err) {
    console.error('Supabase delete failed:', err.message);
  }
}

function sanitizeClientId(v) {
  const s = String(v || '').trim();
  return /^[a-zA-Z0-9_-]{8,64}$/.test(s) ? s : '';
}

function renameRanksForClient(clientId, newName) {
  if (!clientId) return false;
  const safeName = String(newName || '조종사').trim().slice(0, 10) || '조종사';
  const { dailyKey, weeklyKey } = getKstPeriods();
  let changed = false;

  for (const [bucket, key] of [['all', 'ALL'], ['weekly', weeklyKey]]) {
    const list = rankStore[bucket][key];
    if (!list || list.length === 0) continue;
    const owned = list.filter(e => e.clientId === clientId && e.name !== safeName);
    if (owned.length === 0) continue;

    let bestScore = 0, bestWave = 1, bestTime = 0, bestTitle = 'rookie';
    const targetExisting = list.find(e => e.name === safeName);
    if (targetExisting && targetExisting.clientId && targetExisting.clientId !== clientId) {
      // Do not overwrite another player's existing nickname
      continue;
    }
    if (targetExisting) {
      bestScore = targetExisting.score;
      bestWave = targetExisting.wave || 1;
      bestTime = targetExisting.bestTime || 0;
      bestTitle = targetExisting.title || 'rookie';
    }
    for (const oldEntry of owned) {
      if (oldEntry.score > bestScore) { bestScore = oldEntry.score; bestWave = oldEntry.wave || 1; }
      else if (oldEntry.score === bestScore) bestWave = Math.max(bestWave, oldEntry.wave || 1);
      if ((oldEntry.bestTime || 0) > bestTime) bestTime = oldEntry.bestTime || 0;
      if (oldEntry.title && oldEntry.title !== 'rookie') bestTitle = oldEntry.title;
      deleteRankFromSupabase(bucket, key, oldEntry.name, clientId);
    }

    const filtered = list.filter(e => e.name !== safeName && !(e.clientId === clientId && e.name !== safeName));
    filtered.push({ name: safeName, score: bestScore, wave: bestWave, clientId, title: sanitizeTitle(bestTitle), bestTime });
    filtered.sort((a, b) => b.score - a.score);
    rankStore[bucket][key] = filtered.slice(0, 500);
    upsertRankToSupabase(bucket, key, safeName, bestScore, bestWave, clientId, sanitizeTitle(bestTitle), bestTime);
    changed = true;
  }

  if (changed) {
    scheduleSaveRanks();
    io.emit('rankings', getLeaderboards());
  }
  return changed;
}

let saveTimer = null;
function scheduleSaveRanks() {
  if (USE_SUPABASE || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(RANK_FILE, JSON.stringify(rankStore, null, 2), 'utf8');
    } catch {}
  }, 1000);
}

function getLeaderboards() {
  const { dailyKey, weeklyKey } = getKstPeriods();
  const shape = (e) => ({
    name: e.name,
    score: e.score,
    wave: e.wave || 1,
    title: sanitizeTitle(e.title || 'rookie'),
    bestTime: Number((e.bestTime || 0).toFixed(1))
  });
  if (!rankStore.all) rankStore.all = { ALL: [] };
  const aList = rankStore.all.ALL || [];
  const wList = rankStore.weekly[weeklyKey] || [];
  const all = [...aList].sort((a, b) => b.score - a.score).slice(0, 100).map(shape);
  const weekly = [...wList].sort((a, b) => b.score - a.score).slice(0, 100).map(shape);
  const allTime = [...aList].filter(e => (e.bestTime || 0) > 0).sort((a, b) => (b.bestTime || 0) - (a.bestTime || 0)).slice(0, 100).map(shape);
  const weeklyTime = [...wList].filter(e => (e.bestTime || 0) > 0).sort((a, b) => (b.bestTime || 0) - (a.bestTime || 0)).slice(0, 100).map(shape);
  return {
    allPeriod: 'ALL',
    dailyPeriod: 'ALL',
    weeklyPeriod: weeklyKey,
    allTotal: aList.length,
    dailyTotal: aList.length,
    weeklyTotal: wList.length,
    all,
    daily: all,
    weekly,
    allTime,
    dailyTime: allTime,
    weeklyTime
  };
}

function getMyRankSummary(clientId, name) {
  const { dailyKey, weeklyKey } = getKstPeriods();
  const safeCid = sanitizeClientId(clientId);
  const safeName = String(name || '').trim().slice(0, 10);
  const findEntry = (arr) => {
    let idx = -1;
    if (safeCid) idx = arr.findIndex(e => e.clientId && e.clientId === safeCid);
    if (idx === -1 && safeName) idx = arr.findIndex(e => !e.clientId && e.name === safeName);
    if (idx === -1) return { rank: null, total: arr.length, entry: null };
    const e = arr[idx];
    return {
      rank: idx + 1,
      total: arr.length,
      entry: {
        name: e.name,
        score: e.score,
        wave: e.wave || 1,
        title: sanitizeTitle(e.title || 'rookie'),
        bestTime: Number((e.bestTime || 0).toFixed(1))
      }
    };
  };
  if (!rankStore.all) rankStore.all = { ALL: [] };
  const aList = rankStore.all.ALL || [];
  const wList = rankStore.weekly[weeklyKey] || [];
  const allObj = findEntry([...aList].sort((a, b) => b.score - a.score));
  const allTimeObj = findEntry([...aList].filter(e => (e.bestTime || 0) > 0).sort((a, b) => (b.bestTime || 0) - (a.bestTime || 0)));
  return {
    all: allObj,
    daily: allObj,
    weekly: findEntry([...wList].sort((a, b) => b.score - a.score)),
    allTime: allTimeObj,
    dailyTime: allTimeObj,
    weeklyTime: findEntry([...wList].filter(e => (e.bestTime || 0) > 0).sort((a, b) => (b.bestTime || 0) - (a.bestTime || 0))),
  };
}

function updateRankTitleForClient(clientId, newTitle) {
  if (!clientId) return;
  const safeTitle = sanitizeTitle(newTitle);
  const { dailyKey, weeklyKey } = getKstPeriods();
  let changed = false;
  for (const [bucket, key] of [['all', 'ALL'], ['weekly', weeklyKey]]) {
    const list = rankStore[bucket][key] || [];
    for (const e of list) {
      if (e.clientId === clientId && e.title !== safeTitle) {
        e.title = safeTitle;
        changed = true;
        upsertRankToSupabase(bucket, key, e.name, e.score, e.wave, e.clientId, e.title, e.bestTime || 0);
      }
    }
  }
  if (changed) {
    scheduleSaveRanks();
    io.emit('rankings', getLeaderboards());
  }
}

// Compute FINAL settled rank counts from closed past KST days/weeks only
// (A player only earns +1 when the full day/week closes with them in that final rank!)
function getSettledRankStats(clientId, name) {
  const { dailyKey, weeklyKey } = getKstPeriods();
  const safeCid = sanitizeClientId(clientId);
  const safeName = String(name || '').trim().slice(0, 10);
  const out = { dailyTop1: 0, dailyTop3: 0, dailyTop10: 0, weeklyTop1: 0, weeklyTop3: 0 };

  const findRank = (list) => {
    if (!Array.isArray(list) || list.length === 0) return -1;
    let idx = -1;
    if (safeCid) idx = list.findIndex(e => e.clientId && e.clientId === safeCid);
    if (idx < 0 && safeName) idx = list.findIndex(e => e.name === safeName);
    return idx;
  };

  for (const [key, list] of Object.entries(rankStore.daily || {})) {
    if (key >= dailyKey) continue; // Not closed yet!
    const idx = findRank(list);
    if (idx === 0) out.dailyTop1 += 1;
    if (idx >= 0 && idx < 3) out.dailyTop3 += 1;
    if (idx >= 0 && idx < 10) out.dailyTop10 += 1;
  }
  for (const [key, list] of Object.entries(rankStore.weekly || {})) {
    if (key >= weeklyKey) continue; // Not closed yet!
    const idx = findRank(list);
    if (idx === 0) out.weeklyTop1 += 1;
    if (idx >= 0 && idx < 3) out.weeklyTop3 += 1;
  }
  return out;
}

function recordScore(name, score, wave, clientId = '', title = 'rookie', elapsed = 0) {
  const finalScore = Math.floor(score);
  const finalTime = Number(Math.max(0, elapsed || 0).toFixed(1));
  if (finalScore < 50 && finalTime < 5) return false;
  const safeName = String(name || '조종사').trim().slice(0, 10) || '조종사';
  const safeTitle = sanitizeTitle(title);
  const { dailyKey, weeklyKey } = getKstPeriods();
  let changed = false;

  for (const [bucket, key] of [['all', 'ALL'], ['weekly', weeklyKey]]) {
    if (!rankStore[bucket][key]) rankStore[bucket][key] = [];
    const list = rankStore[bucket][key];
    // Match by clientId first so renaming never creates duplicate ranking rows
    const existingByCid = clientId ? list.filter(e => e.clientId === clientId) : [];
    const existingByName = list.find(e => String(e.name || '').toLowerCase() === safeName.toLowerCase());
    const existing = existingByCid[0] || existingByName;
    if (existing) {
      let rowDirty = false;
      // Clean up any duplicate/old-name rows owned by this clientId
      if (clientId && existingByCid.length > 0) {
        for (const dup of existingByCid) {
          if (dup !== existing) {
            if (dup.score > existing.score) { existing.score = dup.score; existing.wave = Math.max(existing.wave || 1, dup.wave || 1); }
            if ((dup.bestTime || 0) > (existing.bestTime || 0)) existing.bestTime = dup.bestTime || 0;
            deleteRankFromSupabase(bucket, key, dup.name, clientId);
            const di = list.indexOf(dup);
            if (di !== -1) list.splice(di, 1);
            rowDirty = true;
            changed = true;
          }
        }
      }
      if (clientId && existing.clientId === clientId && existing.name !== safeName) {
        const nameTakenByOther = existingByName && existingByName !== existing && existingByName.clientId && existingByName.clientId !== clientId;
        if (!nameTakenByOther) {
          deleteRankFromSupabase(bucket, key, existing.name, clientId);
          existing.name = safeName;
          rowDirty = true;
          changed = true;
        }
      }
      if (clientId && !existing.clientId) { existing.clientId = clientId; rowDirty = true; }
      if (safeTitle && existing.title !== safeTitle) { existing.title = safeTitle; rowDirty = true; changed = true; }
      if (finalScore > existing.score) {
        existing.score = finalScore;
        existing.wave = Math.max(existing.wave || 1, wave);
        changed = true;
        rowDirty = true;
      }
      if (finalTime > (existing.bestTime || 0)) {
        existing.bestTime = finalTime;
        changed = true;
        rowDirty = true;
      }
      if (rowDirty) {
        upsertRankToSupabase(bucket, key, existing.name, existing.score, existing.wave, existing.clientId || clientId, existing.title || safeTitle, existing.bestTime || 0);
      }
    } else {
      const dupSameName = list.find(e => String(e.name || '').toLowerCase() === safeName.toLowerCase());
      if (!dupSameName) {
        list.push({ name: safeName, score: finalScore, wave, clientId, title: safeTitle, bestTime: finalTime });
        changed = true;
        upsertRankToSupabase(bucket, key, safeName, finalScore, wave, clientId, safeTitle, finalTime);
      }
    }
    rankStore[bucket][key] = dedupeRankList(list).slice(0, 500);
  }

  if (changed) {
    scheduleSaveRanks();
    io.emit('rankings', getLeaderboards());
  }
  return changed;
}

// --- Channel Simulation State ---
const channels = new Map();

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getOrCreateChannel(rawId) {
  const id = String(rawId || 'asia-normal').trim().slice(0, 20) || 'asia-normal';
  if (channels.has(id)) return channels.get(id);
  const preset = CHANNEL_PRESETS[id] || {
    id,
    name: `#${id}`,
    cap: 25,
    speedMult: 1.0,
    scoreMult: 1.0
  };
  const ch = {
    ...preset,
    players: new Map(),
    drones: [],
    items: [],
    events: [],
    chatLog: [],
    nextDroneId: 1,
    nextItemId: 1,
    spawnTimer: 0.5,
    itemSpawnTimer: 8,
    empSlowTimer: 0,
    wave: 1
  };
  channels.set(id, ch);
  return ch;
}

Object.keys(CHANNEL_PRESETS).forEach(id => getOrCreateChannel(id));

// --- AI Bot Auto-Fill / Exit (completely isolated from rankings & real counts) ---
const BOT_MIN_HUMANS = 4;
const BOT_TARGET_MIN = 4;
const BOT_TARGET_MAX = 6;
const BOT_EXIT_HUMANS = 6;
const BOT_NAMES_KO = ['고스트', '매버릭', '바이퍼', '팰컨', '쉐도우', '노바', '제퍼', '타이탄', '스톰', '레이븐', '코브라', '에이스', '루나', '볼트'];
const BOT_NAMES_EN = ['Ghost', 'Maverick', 'Viper', 'Falcon', 'Shadow', 'Nova', 'Zephyr', 'Titan', 'Storm', 'Raven', 'Cobra', 'Ace', 'Luna', 'Volt'];
const BOT_SKINS = ['default','arctic','forest','desert','navy','hazard','cyber','toxic','crimson','obsidian','sakura','cobalt','phantom','aurora','golden'];
const BOT_TRAILS = ['standard','plasma','ember','frost','neon_pink','acid','void','lightning','prism','emerald','magma','sakura_wind','starlight','gold_dragon','cyber_grid'];
let nextBotSeq = 1;

function getHumanCount(ch) {
  let c = 0;
  for (const p of ch.players.values()) if (!p.isBot) c++;
  return c;
}

function getBotList(ch) {
  const arr = [];
  for (const p of ch.players.values()) if (p.isBot) arr.push(p);
  return arr;
}

function spawnBotInChannel(ch) {
  const usedNames = new Set([...ch.players.values()].map(p => p.name));
  const pool = Math.random() < 0.55 ? BOT_NAMES_KO : BOT_NAMES_EN;
  let name = pool[Math.floor(Math.random() * pool.length)];
  if (usedNames.has(name)) name = `${name}${Math.floor(10 + Math.random() * 89)}`;
  const safe = findSafeRespawnPoint(ch);
  const id = `bot_${nextBotSeq++}`;
  const bot = {
    id,
    name,
    isBot: true,
    botRetiring: false,
    botCreatedAt: Date.now(),
    botThinkTimer: 0.05 + Math.random() * 0.15,
    botErrAngle: (Math.random() - 0.5) * 0.55,
    botWanderAngle: Math.random() * Math.PI * 2,
    clientId: '',
    sessionId: '',
    startedAt: Date.now(),
    color: PILOT_COLORS[Math.floor(Math.random() * PILOT_COLORS.length)],
    skin: BOT_SKINS[Math.floor(Math.random() * BOT_SKINS.length)],
    trail: BOT_TRAILS[Math.floor(Math.random() * BOT_TRAILS.length)],
    title: 'rookie',
    x: safe.x,
    y: safe.y,
    vx: 0,
    vy: 0,
    ix: 0,
    iy: 0,
    angle: Math.random() * Math.PI * 2,
    alive: true,
    invulnTime: 2.0,
    shield: 0,
    hasRevivePass: false,
    reviveUsed: true,
    respawnTimer: 0,
    speedBoostTimer: 0,
    dashTime: 0,
    dashCooldown: 0,
    score: 0,
    scoreLedger: { surv: 0, kill: 0, nearMiss: 0, item: 0 },
    combo: 1,
    comboTimer: 0,
    wave: 1,
    kills: 0,
    heavyKills: 0,
    chains3: 0,
    itemsPicked: 0,
    empPicked: 0,
    shieldBlocks: 0,
    speedPicked: 0,
    nearMisses: 0,
    elapsed: 0
  };
  ch.players.set(id, bot);
  return bot;
}

function manageChannelBots(ch) {
  const humans = getHumanCount(ch);
  const bots = getBotList(ch);
  if (humans === 0) {
    for (const b of bots) ch.players.delete(b.id);
    return;
  }
  let desiredBots = 0;
  if (humans >= BOT_EXIT_HUMANS) {
    desiredBots = 0;
  } else if (humans < BOT_MIN_HUMANS) {
    const targetTotal = Math.min(BOT_TARGET_MAX, Math.max(BOT_TARGET_MIN, humans + 3));
    desiredBots = Math.max(0, targetTotal - humans);
  } else {
    // 4 or 5 humans: keep 0~1 bot smoothly until 6+ humans
    desiredBots = Math.max(0, 5 - humans);
  }

  // Mark surplus bots as retiring (removed gracefully after death, never pops out while alive)
  const activeBots = bots.filter(b => !b.botRetiring);
  if (activeBots.length > desiredBots) {
    const surplus = activeBots.length - desiredBots;
    // Prefer retiring already-dead bots first, then oldest
    const sorted = [...activeBots].sort((a, b) => (a.alive === b.alive ? a.botCreatedAt - b.botCreatedAt : (a.alive ? 1 : -1)));
    for (let i = 0; i < surplus; i++) {
      const target = sorted[i];
      target.botRetiring = true;
      if (!target.alive) ch.players.delete(target.id);
    }
  } else if (bots.length < desiredBots) {
    const need = desiredBots - bots.length;
    for (let i = 0; i < need; i++) spawnBotInChannel(ch);
  }
}

function updateBotAI(ch, p) {
  p.botThinkTimer -= DT;
  if (p.botThinkTimer > 0) return;
  p.botThinkTimer = 0.18 + Math.random() * 0.18;
  // Subtle human-like angular error refreshes periodically
  p.botErrAngle = (Math.random() - 0.5) * 0.56;

  let fx = 0, fy = 0;
  let nearestDroneDist = Infinity;
  for (const d of ch.drones) {
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist < nearestDroneDist) nearestDroneDist = dist;
    const threatRange = d.armed ? 290 : 230;
    if (dist < threatRange) {
      const weight = (1 - dist / threatRange) * (d.armed ? 2.4 : 1.35);
      fx += (dx / dist) * weight;
      fy += (dy / dist) * weight;
    }
  }

  // Keep a polite berth from real players so bots don't block spawns
  for (const other of ch.players.values()) {
    if (other.id === p.id || !other.alive || other.isBot) continue;
    const dx = p.x - other.x;
    const dy = p.y - other.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist < 145) {
      const w = (1 - dist / 145) * 0.9;
      fx += (dx / dist) * w;
      fy += (dy / dist) * w;
    }
  }

  // Soft wall avoidance
  const margin = 150;
  if (p.x < margin) fx += (margin - p.x) / margin;
  if (p.x > WORLD_W - margin) fx -= (p.x - (WORLD_W - margin)) / margin;
  if (p.y < margin) fy += (margin - p.y) / margin;
  if (p.y > WORLD_H - margin) fy -= (p.y - (WORLD_H - margin)) / margin;

  if (Math.hypot(fx, fy) < 0.12) {
    p.botWanderAngle += (Math.random() - 0.5) * 1.1;
    fx = Math.cos(p.botWanderAngle);
    fy = Math.sin(p.botWanderAngle);
  }

  const moveAngle = Math.atan2(fy, fx) + p.botErrAngle;
  p.ix = Math.cos(moveAngle);
  p.iy = Math.sin(moveAngle);

  // Occasional dash when a drone gets very close (never perfect)
  if (nearestDroneDist < 115 && p.dashCooldown <= 0 && Math.random() < 0.34) {
    p.angle = moveAngle;
    p.dashTime = 0.18;
    p.dashCooldown = 1.65 + Math.random() * 0.45;
  }
}

function getChannelCounts() {
  const counts = {};
  for (const [id, ch] of channels.entries()) {
    counts[id] = { online: getHumanCount(ch), cap: ch.cap, name: ch.name };
  }
  return counts;
}

function spawnDroneInChannel(ch, typeOverride = null) {
  const alivePlayers = [...ch.players.values()].filter(p => p.alive);
  if (alivePlayers.length === 0) return;

  const target = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
  const MIN_SAFE_DIST = 400;
  let x = 28, y = 28, bestMinDist = -1;
  for (let attempt = 0; attempt < 28; attempt++) {
    let cx, cy;
    if (attempt < 16) {
      const margin = 440 + Math.random() * 200;
      const a = Math.random() * Math.PI * 2;
      cx = target.x + Math.cos(a) * margin;
      cy = target.y + Math.sin(a) * margin;
      // Reject off-arena coordinates instead of clamping right next to a corner player!
      if (cx < 32 || cx > WORLD_W - 32 || cy < 32 || cy > WORLD_H - 32) continue;
    } else {
      cx = 36 + Math.random() * (WORLD_W - 72);
      cy = 36 + Math.random() * (WORLD_H - 72);
    }
    let minD = Infinity;
    for (const p of alivePlayers) {
      const dist = Math.hypot(p.x - cx, p.y - cy);
      if (dist < minD) minD = dist;
    }
    if (minD > bestMinDist) {
      bestMinDist = minD;
      x = cx;
      y = cy;
    }
    if (minD >= MIN_SAFE_DIST) break;
  }

  let type = typeOverride;
  if (!type) {
    const r = Math.random();
    const isHardCh = String(ch.id || '').endsWith('-hard');
    const heavyWave = isHardCh ? 1 : 2;
    const heavyCut = isHardCh ? 0.68 : 0.72;
    if (ch.wave >= heavyWave && r > heavyCut) type = 'heavy';
    else if (r > 0.44) type = 'fast';
    else type = 'std';
  }

  const speedScale = (1 + Math.min(0.72, (ch.wave - 1) * 0.065)) * ch.speedMult;
  const defs = {
    std:   { radius: 12, speed: 168 * speedScale, turnRate: 3.35, armDist: 82, fuseTime: 0.52, blastRadius: 72, scoreVal: 120 },
    fast:  { radius: 9,  speed: 256 * speedScale, turnRate: 1.98, armDist: 62, fuseTime: 0.38, blastRadius: 54, scoreVal: 180 },
    heavy: { radius: 17, speed: 122 * speedScale, turnRate: 2.25, armDist: 108, fuseTime: 0.82, blastRadius: 98, scoreVal: 260 }
  };
  const baseDef = defs[type];
  const blastMult = ch.blastMult || (String(ch.id || '').endsWith('-hard') ? 1.15 : 1.0);
  const d = { ...baseDef, blastRadius: Math.round(baseDef.blastRadius * blastMult) };
  ch.drones.push({
    id: ch.nextDroneId++,
    type,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: Math.atan2(target.y - y, target.x - x),
    radius: d.radius,
    speed: d.speed,
    turnRate: d.turnRate,
    armDist: d.armDist,
    fuseTime: d.fuseTime,
    fuse: 0,
    armed: false,
    spawnGrace: 0.45,
    blastRadius: d.blastRadius,
    scoreVal: d.scoreVal,
    nearMissedBy: new Set(),
    age: 0,
    dead: false
  });
}

// --- 5-Minute Auto-Revive Pass & Rewarded Ad Config ---
const PASS_DURATION_MS = 5 * 60 * 1000;
const PASS_SCRAP_COST = 300;
const PASS_MAX_USES = null; // null = unlimited uses within 5m (e.g., set to 3 to cap)
const AD_MODE = String(process.env.AD_MODE || 'mock').toLowerCase(); // 'mock' | 'disabled' | 'crazygames'
const AD_COOLDOWN_MS = 30 * 1000;
const AD_DAILY_CAP = 20;
const revivePasses = new Map(); // clientId -> { expiresAt, usesLeft, lastGrantedAt, dailyDate, dailyCount, activeNonce, nonceIssuedAt }

// --- Chat & Nickname Profanity / URL Filter ---
const BAD_WORD_PATTERNS = [
  /시[발팔빨]|씨[발팔빨]|ㅅㅂ|ㅆㅂ|병[신씬]|ㅂㅅ|존[나낙]|ㅈㄴ|개[새색]|지[랄롤]|ㅈㄹ|미[친칀]|꺼[져저]|뒤[져저]|느[금금]|닥[쳐처]/gi,
  /\b(fuck|shit|bitch|asshole|nigger|nigga|faggot|retard|cunt|dick|pussy|bastard|whore|slut|kys)\b/gi,
  /(https?:\/\/|www\.|discord\.gg\/|t\.me\/)/gi
];
function filterBadWords(str) {
  let out = String(str || '');
  for (const re of BAD_WORD_PATTERNS) {
    out = out.replace(re, (m) => '*'.repeat(Math.min(6, Math.max(2, m.length))));
  }
  return out;
}

function getKstDateStr() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function getOrCreatePassRecord(clientId) {
  let rec = revivePasses.get(clientId);
  if (!rec) {
    rec = {
      expiresAt: 0,
      usesLeft: PASS_MAX_USES,
      lastGrantedAt: 0,
      dailyDate: getKstDateStr(),
      dailyCount: 0,
      activeNonce: null,
      nonceIssuedAt: 0
    };
    revivePasses.set(clientId, rec);
  }
  const today = getKstDateStr();
  if (rec.dailyDate !== today) {
    rec.dailyDate = today;
    rec.dailyCount = 0;
  }
  return rec;
}

function getPassStatus(clientId) {
  const now = Date.now();
  const safeId = sanitizeClientId(clientId);
  if (!safeId) {
    return { active: false, remainingMs: 0, usesLeft: PASS_MAX_USES, adMode: AD_MODE, serverNow: now, cooldownMs: 0 };
  }
  const rec = getOrCreatePassRecord(safeId);
  const hasTime = rec.expiresAt > now;
  const hasUses = PASS_MAX_USES === null || (rec.usesLeft || 0) > 0;
  const active = hasTime && hasUses;
  const remainingMs = active ? Math.max(0, rec.expiresAt - now) : 0;
  const cooldownMs = Math.max(0, AD_COOLDOWN_MS - (now - (rec.lastGrantedAt || 0)));
  return {
    active,
    remainingMs,
    usesLeft: PASS_MAX_USES === null ? null : Math.max(0, rec.usesLeft || 0),
    adMode: AD_MODE,
    serverNow: now,
    cooldownMs,
    dailyLeft: Math.max(0, AD_DAILY_CAP - (rec.dailyCount || 0))
  };
}

function isPassActiveForClient(clientId) {
  const safeId = sanitizeClientId(clientId);
  if (!safeId) return false;
  const rec = revivePasses.get(safeId);
  if (!rec) return false;
  return rec.expiresAt > Date.now() && (PASS_MAX_USES === null || (rec.usesLeft || 0) > 0);
}

function consumePassUseIfCapped(clientId) {
  if (PASS_MAX_USES === null) return;
  const safeId = sanitizeClientId(clientId);
  if (!safeId) return;
  const rec = revivePasses.get(safeId);
  if (rec && rec.usesLeft > 0) rec.usesLeft -= 1;
}

setInterval(() => {
  const now = Date.now();
  const today = getKstDateStr();
  for (const [cid, rec] of revivePasses.entries()) {
    if (rec.expiresAt < now - 60000 && rec.dailyDate !== today && (!rec.activeNonce || now - rec.nonceIssuedAt > 180000)) {
      revivePasses.delete(cid);
    }
  }
}, 5 * 60 * 1000).unref();

function addPlayerScore(p, category, amount) {
  const val = Number(amount);
  if (!p || !Number.isFinite(val) || val <= 0) return;
  p.score += val;
  if (!p.scoreLedger) {
    p.scoreLedger = { surv: 0, kill: 0, nearMiss: 0, item: 0 };
  }
  p.scoreLedger[category] = (p.scoreLedger[category] || 0) + val;
}

function detonateDrone(ch, drone, byChain = false, creditPlayer = null, depth = 0, chainTracker = null) {
  if (drone.dead) return;
  drone.dead = true;
  const tracker = chainTracker || { count: 0, counted3: false };
  tracker.count += 1;
  ch.events.push({
    kind: 'explode',
    x: drone.x,
    y: drone.y,
    r: drone.blastRadius,
    type: drone.type,
    chain: byChain
  });

  if (creditPlayer && creditPlayer.alive) {
    creditPlayer.kills += 1;
    if (drone.type === 'heavy') creditPlayer.heavyKills = (creditPlayer.heavyKills || 0) + 1;
    if (tracker.count >= 3 && !tracker.counted3) {
      tracker.counted3 = true;
      creditPlayer.chains3 = (creditPlayer.chains3 || 0) + 1;
    }
    const pts = drone.scoreVal * creditPlayer.combo * (byChain ? 1.25 : 1) * ch.scoreMult;
    addPlayerScore(creditPlayer, 'kill', pts);
    if (byChain) {
      creditPlayer.combo = Math.min(4, creditPlayer.combo + 1);
      creditPlayer.comboTimer = 3.0;
    }
  }

  for (const p of ch.players.values()) {
    if (!p.alive || p.invulnTime > 0) continue;
    const dist = Math.hypot(p.x - drone.x, p.y - drone.y);
    if (dist < drone.blastRadius * 0.86 + 7.5) {
      damagePlayer(ch, p);
    }
  }

  if (depth < 3) {
    const chainRange = drone.blastRadius * 0.70;
    for (const other of ch.drones) {
      if (other.dead || other === drone) continue;
      if (Math.hypot(other.x - drone.x, other.y - drone.y) < chainRange) {
        detonateDrone(ch, other, true, creditPlayer, depth + 1, tracker);
      }
    }
  }
}


// --- Anti-Cheat: Server Session Validation, Sanity Caps & Rate Limits ---
const submittedSessions = new Set();
const serverWallets = new Map(); // clientId -> server-verified scrap balance (RAM; prevents free pass exploit)
const walletLocks = new Set();   // clientId currently inside purchase transaction

function getServerScrap(clientId) {
  const safeId = sanitizeClientId(clientId);
  if (!safeId) return 0;
  return Math.max(0, Math.floor(serverWallets.get(safeId) || 0));
}

function creditServerScrap(clientId, amount) {
  const safeId = sanitizeClientId(clientId);
  const val = Math.floor(Number(amount) || 0);
  if (!safeId || val <= 0) return 0;
  const next = getServerScrap(safeId) + val;
  serverWallets.set(safeId, next);
  if (serverWallets.size > 10000) {
    const oldest = serverWallets.keys().next().value;
    serverWallets.delete(oldest);
  }
  return next;
}
const rateLimitBuckets = new Map(); // key -> { lastAt, hits: number[] }

function markSessionSubmitted(sessionId) {
  if (!sessionId) return false;
  if (submittedSessions.has(sessionId)) return false;
  submittedSessions.add(sessionId);
  if (submittedSessions.size > 5000) {
    const oldest = submittedSessions.values().next().value;
    submittedSessions.delete(oldest);
  }
  return true;
}

function checkRateLimit(key, minIntervalMs, maxPerMin) {
  const now = Date.now();
  let b = rateLimitBuckets.get(key);
  if (!b) {
    b = { lastAt: 0, hits: [] };
    rateLimitBuckets.set(key, b);
  }
  if (minIntervalMs > 0 && now - b.lastAt < minIntervalMs) {
    return false;
  }
  b.hits = b.hits.filter(ts => now - ts < 60000);
  if (maxPerMin > 0 && b.hits.length >= maxPerMin) {
    return false;
  }
  b.lastAt = now;
  b.hits.push(now);
  if (rateLimitBuckets.size > 4000) {
    const oldestKey = rateLimitBuckets.keys().next().value;
    rateLimitBuckets.delete(oldestKey);
  }
  return true;
}

function getClientIp(socket) {
  const fwd = socket && socket.handshake && socket.handshake.headers && socket.handshake.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return (socket && socket.handshake && socket.handshake.address) || 'unknown';
}

function validateRunStats(p, ch) {
  const chId = String((ch && ch.id) || '');
  const isHard = chId.endsWith('-hard') || chId === 'hard';
  const isNormal = chId.endsWith('-normal') || chId === 'normal';
  if (!isHard && !isNormal) {
    return { ok: false, reason: `invalid_mode:${chId}` };
  }
  const sessionId = p.sessionId || '';
  if (!sessionId || submittedSessions.has(sessionId)) {
    return { ok: false, reason: `duplicate_or_missing_session:${sessionId}` };
  }
  const startedAt = Number(p.startedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0) {
    return { ok: false, reason: 'invalid_started_at' };
  }
  const serverElapsed = Math.max(0, (Date.now() - startedAt) / 1000);
  const clientElapsed = Number(p.elapsed || 0);
  const rawScore = Number(p.score || 0);
  const wave = Number(p.wave || 1);
  const kills = Number(p.kills || 0);
  const nearMisses = Number(p.nearMisses || 0);
  const itemsPicked = Number(p.itemsPicked || 0);

  for (const [k, v] of [['elapsed', clientElapsed], ['score', rawScore], ['wave', wave], ['kills', kills], ['nearMisses', nearMisses], ['itemsPicked', itemsPicked]]) {
    if (!Number.isFinite(v) || v < 0) return { ok: false, reason: `invalid_number:${k}=${v}` };
  }
  if (clientElapsed > serverElapsed + 2.0) {
    return { ok: false, soft: true, reason: `time_mismatch:client=${clientElapsed.toFixed(2)}>server=${serverElapsed.toFixed(2)}+2` };
  }

  const modeMult = isHard ? 1.5 : 1.0;
  const scrapMult = isHard ? 1.4 : 1.0;
  // Exact server-authoritative ledger check (immune to combo/chain/balance changes)
  const maxWave = Math.max(3, Math.floor(serverElapsed / 4) + 3);
  if (wave > maxWave) return { ok: false, soft: true, reason: `wave_cap:${wave}>${maxWave}` };

  const ledger = p.scoreLedger || { surv: 0, kill: 0, nearMiss: 0, item: 0 };
  const ledgerTotal = Number(ledger.surv || 0) + Number(ledger.kill || 0) + Number(ledger.nearMiss || 0) + Number(ledger.item || 0);
  if (!Number.isFinite(ledgerTotal) || Math.abs(rawScore - ledgerTotal) > 1.0) {
    return { ok: false, soft: true, reason: `ledger_mismatch:score=${rawScore.toFixed(2)}!=ledger=${ledgerTotal.toFixed(2)}` };
  }

  const safeScore = Math.floor(rawScore);
  const safeTime = Number(Math.min(clientElapsed, serverElapsed).toFixed(1));
  const baseScrap = Math.floor(safeScore / 100) + Math.floor(kills) * 2 + Math.floor(itemsPicked) * 5;
  const earnedScrap = Math.max(0, Math.floor(baseScrap * scrapMult));
  return {
    ok: true,
    sessionId,
    serverElapsed,
    safeTime,
    safeScore,
    safeWave: Math.floor(wave),
    safeKills: Math.floor(kills),
    earnedScrap,
    scrapBonusPct: isHard ? 40 : 0
  };
}

function damagePlayer(ch, p) {
  if (!p.alive || p.invulnTime > 0) return;
  if (p.shield > 0) {
    p.shield -= 1;
    p.shieldBlocks = (p.shieldBlocks || 0) + 1;
    p.invulnTime = 1.25;
    ch.events.push({ kind: 'shieldBreak', id: p.id, x: p.x, y: p.y });
    for (const d of ch.drones) {
      const dx = d.x - p.x, dy = d.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 220) {
        d.x = Math.max(24, Math.min(WORLD_W - 24, d.x + (dx / dist) * 115));
        d.y = Math.max(24, Math.min(WORLD_H - 24, d.y + (dy / dist) * 115));
      }
    }
    return;
  }
  if (p.hasRevivePass && !p.reviveUsed) {
    p.alive = false;
    p.reviveUsed = true;
    p.respawnTimer = 1.6;
    p.vx = 0; p.vy = 0; p.ix = 0; p.iy = 0;
    p.dashTime = 0;
    consumePassUseIfCapped(p.clientId);
    ch.events.push({ kind: 'respawnStart', id: p.id, name: p.name, x: p.x, y: p.y, delay: 1.6 });
    return;
  }
  killPlayer(ch, p);
}

function killPlayer(ch, p) {
  if (!p.alive) return;
  p.alive = false;
  if (p.isBot) {
    ch.events.push({
      kind: 'playerDead',
      id: p.id,
      name: p.name,
      isBot: true,
      channelId: ch.id,
      x: p.x,
      y: p.y,
      score: Math.floor(p.score || 0),
      earnedScrap: 0,
      wave: p.wave || 1,
      kills: p.kills || 0,
      time: Number((p.elapsed || 0).toFixed(1))
    });
    if (p.botRetiring || getHumanCount(ch) >= BOT_EXIT_HUMANS) {
      ch.players.delete(p.id);
    } else {
      p.respawnTimer = 2.6 + Math.random() * 1.4;
    }
    return;
  }
  const check = validateRunStats(p, ch);
  let verifiedScrap = 0;
  let finalScore = Math.floor(p.score || 0);
  let finalTime = p.elapsed || 0;
  const chIsHard = String((ch && ch.id) || '').endsWith('-hard') || (ch && ch.id) === 'hard';
  if (!check.ok) {
    if (check.soft) {
      const scrapMult = chIsHard ? 1.4 : 1.0;
      const baseScrap = Math.floor(finalScore / 100) + Math.floor(p.kills || 0) * 2 + Math.floor(p.itemsPicked || 0) * 5;
      verifiedScrap = Math.max(0, Math.floor(baseScrap * scrapMult));
      if (p.sessionId) markSessionSubmitted(p.sessionId);
      console.warn(`[ANTI_CHEAT] rank_held user=${p.name} cid=${p.clientId || 'none'} ch=${ch.id} score=${finalScore} reason=${check.reason}`);
    } else {
      console.warn(`[ANTI_CHEAT] rejected run user=${p.name} cid=${p.clientId || 'none'} ch=${ch.id} reason=${check.reason}`);
      finalScore = 0;
    }
  } else {
    markSessionSubmitted(check.sessionId);
    verifiedScrap = check.earnedScrap;
    finalScore = check.safeScore;
    finalTime = check.safeTime;
    recordScore(p.name, check.safeScore, check.safeWave, p.clientId || '', p.title || 'rookie', check.safeTime);
  }
  const lb = getLeaderboards();
  const safeName = String(p.name || '조종사').trim().slice(0, 10) || '조종사';
  const dIdx = lb.daily.findIndex(e => e.name === safeName);
  const wIdx = lb.weekly.findIndex(e => e.name === safeName);
  ch.events.push({
    kind: 'playerDead',
    id: p.id,
    name: p.name,
    channelId: ch.id,
    x: p.x,
    y: p.y,
    score: finalScore,
    earnedScrap: verifiedScrap,
    serverScrap: verifiedScrap > 0 ? creditServerScrap(p.clientId, verifiedScrap) : getServerScrap(p.clientId),
    scrapBonusPct: (check.ok || check.soft) ? (chIsHard ? 40 : 0) : 0,
    wave: p.wave,
    kills: p.kills,
    heavyKills: p.heavyKills || 0,
    chains3: p.chains3 || 0,
    itemsPicked: p.itemsPicked || 0,
    empPicked: p.empPicked || 0,
    shieldBlocks: p.shieldBlocks || 0,
    speedPicked: p.speedPicked || 0,
    nearMisses: p.nearMisses || 0,
    dailyRank: dIdx >= 0 ? dIdx + 1 : 0,
    weeklyRank: wIdx >= 0 ? wIdx + 1 : 0,
    time: finalTime
  });
}

function findSafeRespawnPoint(ch) {
  let bestX = WORLD_W / 2, bestY = WORLD_H / 2, bestDist = -1;
  for (let i = 0; i < 18; i++) {
    const cx = 150 + Math.random() * (WORLD_W - 300);
    const cy = 150 + Math.random() * (WORLD_H - 300);
    let minD = Infinity;
    for (const d of ch.drones) {
      const dist = Math.hypot(d.x - cx, d.y - cy);
      if (dist < minD) minD = dist;
    }
    if (ch.drones.length === 0) minD = 9999;
    if (minD > bestDist) {
      bestDist = minD;
      bestX = cx;
      bestY = cy;
    }
  }
  return { x: bestX, y: bestY };
}

function stepChannel(ch) {
  manageChannelBots(ch);
  if (getHumanCount(ch) === 0) {
    ch.drones = []; ch.items = []; ch.wave = 1; ch.empSlowTimer = 0;
    return;
  }
  // Tick players waiting to respawn (keeps solo channel alive during death->respawn beat!)
  let anyRespawning = false;
  for (const p of ch.players.values()) {
    if (!p.alive && (p.respawnTimer || 0) > 0) {
      anyRespawning = true;
      p.respawnTimer -= DT;
      if (p.respawnTimer <= 0) {
        p.respawnTimer = 0;
        const safe = findSafeRespawnPoint(ch);
        p.x = safe.x;
        p.y = safe.y;
        p.vx = 0; p.vy = 0; p.ix = 0; p.iy = 0;
        p.alive = true;
        if (p.isBot) {
          p.score = 0; p.scoreLedger = { surv: 0, kill: 0, nearMiss: 0, item: 0 }; p.elapsed = 0; p.wave = 1; p.kills = 0; p.combo = 1; p.invulnTime = 2.0;
        } else {
          p.invulnTime = 3.0;
        }
        ch.events.push({ kind: 'revive', id: p.id, name: p.name, x: p.x, y: p.y });
      }
    }
  }

  const alivePlayers = [...ch.players.values()].filter(p => p.alive);
  if (alivePlayers.length === 0 && !anyRespawning) {
    if (ch.drones.length > 0) ch.drones = [];
    if (ch.items.length > 0) ch.items = [];
    ch.wave = 1;
    ch.empSlowTimer = 0;
    return;
  }
  if (alivePlayers.length === 0) {
    // Channel paused briefly while sole player finishes respawn countdown
    return;
  }

  const maxElapsed = alivePlayers.reduce((mx, p) => Math.max(mx, p.elapsed), 0);
  ch.wave = 1 + Math.floor(maxElapsed / 11);

  if (ch.empSlowTimer > 0) ch.empSlowTimer = Math.max(0, ch.empSlowTimer - DT);

  // Players update
  for (const p of alivePlayers) {
    if (p.isBot) updateBotAI(ch, p);
    p.elapsed += DT;
    const nextWave = 1 + Math.floor(p.elapsed / 11);
    if (nextWave > p.wave) {
      p.wave = nextWave;
      ch.events.push({ kind: 'waveUp', id: p.id, wave: p.wave });
    }

    addPlayerScore(p, 'surv', DT * 18 * p.combo * ch.scoreMult);
    if (p.combo > 1) {
      p.comboTimer -= DT;
      if (p.comboTimer <= 0) p.combo = 1;
    }
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - DT);
    if (p.invulnTime > 0) p.invulnTime = Math.max(0, p.invulnTime - DT);
    if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - DT);

    const mag = Math.hypot(p.ix, p.iy);
    const ix = mag > 1 ? p.ix / mag : p.ix;
    const iy = mag > 1 ? p.iy / mag : p.iy;

    const baseMove = p.speedBoostTimer > 0 ? 295 * 1.38 : 295;
    if (p.dashTime > 0) {
      p.dashTime -= DT;
      p.vx = Math.cos(p.angle) * (p.speedBoostTimer > 0 ? 860 : 760);
      p.vy = Math.sin(p.angle) * (p.speedBoostTimer > 0 ? 860 : 760);
    } else {
      const targetVx = ix * baseMove;
      const targetVy = iy * baseMove;
      const smooth = 1 - Math.exp(-16 * DT);
      p.vx += (targetVx - p.vx) * smooth;
      p.vy += (targetVy - p.vy) * smooth;
      if (mag > 0.08) p.angle = Math.atan2(iy, ix);
    }

    p.x = Math.max(24, Math.min(WORLD_W - 24, p.x + p.vx * DT));
    p.y = Math.max(24, Math.min(WORLD_H - 24, p.y + p.vy * DT));
  }

  // Drone spawning scales smoothly with wave & online players
  ch.spawnTimer -= DT;
  const maxDrones = Math.min(32, 6 + ch.wave * 2 + alivePlayers.length * 2);
  const isHardSpawn = String(ch.id || '').endsWith('-hard');
  const spawnMult = ch.spawnMult || (isHardSpawn ? 0.80 : 1.0);
  const baseInterval = Math.max(0.40, 1.55 - (ch.wave - 1) * 0.10 - Math.min(0.25, alivePlayers.length * 0.04));
  const spawnInterval = Math.max(0.32, baseInterval * spawnMult);
  if (ch.spawnTimer <= 0 && ch.drones.length < maxDrones) {
    spawnDroneInChannel(ch);
    if (ch.wave >= 2 && Math.random() < 0.4 && ch.drones.length < maxDrones) {
      spawnDroneInChannel(ch, Math.random() < 0.65 ? 'fast' : 'std');
    }
    ch.spawnTimer = spawnInterval;
  }

  // Tactical field items: EMP / Shield / Speed Boost
  ch.itemSpawnTimer -= DT;
  if (ch.itemSpawnTimer <= 0 && ch.items.length < 3) {
    const r = Math.random();
    const kind = r < 0.36 ? 'emp' : (r < 0.68 ? 'shield' : 'speed');
    ch.items.push({
      id: ch.nextItemId++,
      kind,
      x: 110 + Math.random() * (WORLD_W - 220),
      y: 110 + Math.random() * (WORLD_H - 220),
      life: 20
    });
    ch.itemSpawnTimer = 7 + Math.random() * 3.5;
  }

  for (let i = ch.items.length - 1; i >= 0; i--) {
    const it = ch.items[i];
    it.life -= DT;
    let picked = false;
    for (const p of alivePlayers) {
      if (Math.hypot(p.x - it.x, p.y - it.y) < 32) {
        p.itemsPicked = (p.itemsPicked || 0) + 1;
        if (it.kind === 'emp') {
          p.empPicked = (p.empPicked || 0) + 1;
          ch.empSlowTimer = 3.2;
          addPlayerScore(p, 'item', 150 * p.combo * ch.scoreMult);
          ch.events.push({ kind: 'emp', x: it.x, y: it.y, name: p.name });
        } else if (it.kind === 'shield') {
          if (p.shield < 1) {
            p.shield = 1;
            ch.events.push({ kind: 'pickup', item: 'shield', id: p.id, x: it.x, y: it.y, name: p.name });
          } else {
            addPlayerScore(p, 'item', 200 * p.combo * ch.scoreMult);
            ch.events.push({ kind: 'pickup', item: 'shieldBonus', id: p.id, x: it.x, y: it.y, name: p.name });
          }
        } else if (it.kind === 'speed') {
          p.speedPicked = (p.speedPicked || 0) + 1;
          p.speedBoostTimer = 4.5;
          addPlayerScore(p, 'item', 100 * p.combo * ch.scoreMult);
          ch.events.push({ kind: 'pickup', item: 'speed', id: p.id, x: it.x, y: it.y, name: p.name });
        }
        picked = true;
        break;
      }
    }
    if (picked || it.life <= 0) ch.items.splice(i, 1);
  }

  // Drones update
  const empFactor = ch.empSlowTimer > 0 ? 0.42 : 1.0;
  for (const d of ch.drones) {
    if (d.dead) continue;
    d.age += DT;

    let nearest = null;
    let minDist = Infinity;
    for (const p of alivePlayers) {
      const dist = Math.hypot(p.x - d.x, p.y - d.y);
      if (dist < minDist) { minDist = dist; nearest = p; }
    }
    if (!nearest) continue;

    if (!d.armed) {
      const targetA = Math.atan2(nearest.y - d.y, nearest.x - d.x);
      const diff = normalizeAngle(targetA - d.angle);
      const maxTurn = d.turnRate * empFactor * DT;
      d.angle += Math.max(-maxTurn, Math.min(maxTurn, diff));
      if ((d.spawnGrace || 0) > 0) d.spawnGrace -= DT;
      if ((d.spawnGrace || 0) <= 0 && minDist < d.armDist) {
        d.armed = true;
        d.fuse = d.fuseTime;
        ch.events.push({ kind: 'arm', x: d.x, y: d.y });
      }
    } else {
      const targetA = Math.atan2(nearest.y - d.y, nearest.x - d.x);
      const diff = normalizeAngle(targetA - d.angle);
      const maxTurn = d.turnRate * 0.28 * empFactor * DT;
      d.angle += Math.max(-maxTurn, Math.min(maxTurn, diff));
      d.fuse -= DT * (ch.empSlowTimer > 0 ? 0.6 : 1);
    }

    const spd = d.speed * empFactor * (d.armed ? 1.12 : 1.0);
    d.vx = Math.cos(d.angle) * spd;
    d.vy = Math.sin(d.angle) * spd;
    d.x += d.vx * DT;
    d.y += d.vy * DT;

    for (const p of alivePlayers) {
      const distP = Math.hypot(p.x - d.x, p.y - d.y);
      if (!d.nearMissedBy.has(p.id) && distP < d.radius + 36 && distP > d.radius + 11) {
        d.nearMissedBy.add(p.id);
        p.nearMisses = (p.nearMisses || 0) + 1;
        p.combo = Math.min(4, p.combo + 1);
        p.comboTimer = 3.0;
        const bonus = Math.floor(80 * p.combo * ch.scoreMult);
        addPlayerScore(p, 'nearMiss', bonus);
        p.dashCooldown = Math.max(0, p.dashCooldown - 0.35);
        ch.events.push({ kind: 'nearmiss', id: p.id, x: p.x, y: p.y, bonus });
      }
      if (p.invulnTime <= 0 && distP < d.radius + 9) {
        detonateDrone(ch, d, false, null);
        damagePlayer(ch, p);
        break;
      }
    }

    if (!d.dead && d.armed && d.fuse <= 0) {
      detonateDrone(ch, d, false, nearest);
    }
  }

  // Drone-to-drone collisions
  for (let i = 0; i < ch.drones.length; i++) {
    const a = ch.drones[i];
    if (a.dead || a.age < 0.35) continue;
    for (let j = i + 1; j < ch.drones.length; j++) {
      const b = ch.drones[j];
      if (b.dead || b.age < 0.35) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + 2) {
        const credit = alivePlayers.reduce((best, p) => {
          const da = Math.hypot(p.x - a.x, p.y - a.y);
          return !best || da < best.d ? { p, d: da } : best;
        }, null);
        detonateDrone(ch, a, true, credit ? credit.p : null);
        detonateDrone(ch, b, true, credit ? credit.p : null);
        break;
      }
    }
  }

  ch.drones = ch.drones.filter(d => !d.dead);
}

// Broadcast loop at 25Hz
setInterval(() => {
  for (const ch of channels.values()) {
    if (ch.players.size === 0) continue;
    stepChannel(ch);

    const snapshot = {
      ch: ch.id,
      name: ch.name,
      cap: ch.cap,
      scoreMult: ch.scoreMult,
      empSlow: ch.empSlowTimer > 0,
      empSlowTime: Number(ch.empSlowTimer.toFixed(2)),
      players: [...ch.players.values()].map(p => ({
        id: p.id,
        name: p.name,
        isBot: !!p.isBot,
        color: p.color,
        skin: p.skin || 'default',
        trail: p.trail || 'standard',
        title: p.title || 'rookie',
        x: Math.round(p.x),
        y: Math.round(p.y),
        angle: Number(p.angle.toFixed(2)),
        alive: p.alive,
        invuln: p.invulnTime > 0,
        shield: p.shield || 0,
        reviveReady: !!(p.hasRevivePass && !p.reviveUsed),
        speedBoost: Number((p.speedBoostTimer || 0).toFixed(2)),
        dash: p.dashTime > 0,
        dashCd: Number(p.dashCooldown.toFixed(2)),
        score: Math.floor(p.score),
        combo: p.combo,
        comboTime: Number((p.comboTimer || 0).toFixed(2)),
        wave: p.wave,
        kills: p.kills,
        elapsed: Number(p.elapsed.toFixed(1))
      })),
      drones: ch.drones.map(d => ({
        id: d.id,
        type: d.type,
        x: Math.round(d.x),
        y: Math.round(d.y),
        angle: Number(d.angle.toFixed(2)),
        radius: d.radius,
        armed: d.armed,
        fuse: Number(Math.max(0, d.fuse).toFixed(2)),
        fuseTime: d.fuseTime,
        blastRadius: d.blastRadius
      })),
      items: ch.items.map(it => ({ id: it.id, kind: it.kind, x: Math.round(it.x), y: Math.round(it.y) })),
      events: ch.events.splice(0, ch.events.length)
    };

    io.to(ch.id).emit('state', snapshot);
  }
}, 1000 / TICK_HZ);

setInterval(() => {
  io.emit('channels', getChannelCounts());
}, 2500);

// --- HTTP Routes ---
const staticDir = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
app.use(express.static(staticDir));
app.get('/api/rankings', (_req, res) => res.json(getLeaderboards()));
app.get('/api/channels', (_req, res) => res.json(getChannelCounts()));

// --- Socket.IO Connection ---
io.on('connection', (socket) => {
  socket.on('pingCheck', (ts, cb) => { if (typeof cb === 'function') cb(ts); });
  let currentChId = null;
  let lastChatAt = 0;

  socket.emit('channels', getChannelCounts());
  socket.emit('rankings', getLeaderboards());

  socket.on('rank:getMine', (payload = {}) => {
    if (!checkRateLimit(`mine:${socket.id}`, 800, 30)) return;
    socket.emit('myRank', getMyRankSummary(payload.clientId, payload.name));
  });

  socket.on('rename', (payload = {}) => {
    const ip = getClientIp(socket);
    if (!checkRateLimit(`rename:${socket.id}`, 2000, 10) || !checkRateLimit(`rename_ip:${ip}`, 0, 20)) {
      console.warn(`[ANTI_CHEAT] rate_limit rename ip=${ip} socket=${socket.id}`);
      return;
    }
    const safeCid = sanitizeClientId(payload.clientId);
    const safeName = filterBadWords(String(payload.name || 'Pilot').trim().slice(0, 10)) || 'Pilot';
    if (!safeCid || !safeName) return;
    renameRanksForClient(safeCid, safeName);
  });

  socket.on('join', (payload = {}) => {
    const ip = getClientIp(socket);
    if (!checkRateLimit(`join:${socket.id}`, 500, 15) || !checkRateLimit(`join_ip:${ip}`, 0, 40)) {
      console.warn(`[ANTI_CHEAT] rate_limit join ip=${ip} socket=${socket.id}`);
      return;
    }
    const ch = getOrCreateChannel(payload.channelId);
    if (getHumanCount(ch) >= ch.cap) {
      socket.emit('joinError', { message: '채널이 가득 찼습니다.' });
      return;
    }

    if (currentChId && channels.has(currentChId)) {
      const prev = channels.get(currentChId);
      prev.players.delete(socket.id);
      socket.leave(currentChId);
    }

    currentChId = ch.id;
    socket.join(ch.id);

    const safeName = filterBadWords(String(payload.name || 'Pilot').trim().slice(0, 10)) || 'Pilot';
    const clientId = sanitizeClientId(payload.clientId);
    if (clientId) renameRanksForClient(clientId, safeName);
    const color = PILOT_COLORS[Math.floor(Math.random() * PILOT_COLORS.length)];
    const x = 180 + Math.random() * (WORLD_W - 360);
    const y = 180 + Math.random() * (WORLD_H - 360);

    ch.players.set(socket.id, {
      id: socket.id,
      name: safeName,
      clientId,
      sessionId: crypto.randomBytes(12).toString('hex'),
      startedAt: Date.now(),
      color,
      skin: sanitizeSkin(payload.skin),
      trail: sanitizeTrail(payload.trail),
      title: sanitizeTitle(payload.title),
      x,
      y,
      vx: 0,
      vy: 0,
      ix: 0,
      iy: 0,
      angle: -Math.PI / 2,
      alive: true,
      invulnTime: 2.2,
      shield: 0,
      hasRevivePass: isPassActiveForClient(clientId),
      reviveUsed: false,
      respawnTimer: 0,
      speedBoostTimer: 0,
      dashTime: 0,
      dashCooldown: 0,
      score: 0,
      scoreLedger: { surv: 0, kill: 0, nearMiss: 0, item: 0 },
      combo: 1,
      comboTimer: 0,
      wave: 1,
      kills: 0,
      heavyKills: 0,
      chains3: 0,
      itemsPicked: 0,
      empPicked: 0,
      shieldBlocks: 0,
      speedPicked: 0,
      nearMisses: 0,
      elapsed: 0
    });

    manageChannelBots(ch);
    if (ch.drones.length < 4) {
      spawnDroneInChannel(ch, 'std');
      spawnDroneInChannel(ch, 'std');
      spawnDroneInChannel(ch, 'fast');
    }

    socket.emit('joined', { id: socket.id, ch: ch.id, name: ch.name });
    socket.emit('chatHistory', ch.chatLog.slice(-20));
    io.emit('channels', getChannelCounts());
  });

  socket.on('input', (vec = {}) => {
    if (!currentChId) return;
    if (!checkRateLimit(`input:${socket.id}`, 18, 2800)) return;
    const ch = channels.get(currentChId);
    if (!ch) return;
    const p = ch.players.get(socket.id);
    if (!p || !p.alive) return;
    p.ix = Math.max(-1, Math.min(1, Number(vec.x) || 0));
    p.iy = Math.max(-1, Math.min(1, Number(vec.y) || 0));
  });

  socket.on('dash', (payload = {}) => {
    if (!currentChId) return;
    if (!checkRateLimit(`dash:${socket.id}`, 120, 60)) return;
    const ch = channels.get(currentChId);
    if (!ch) return;
    const p = ch.players.get(socket.id);
    if (!p || !p.alive || p.dashCooldown > 0) return;
    if (Number.isFinite(payload.x) && Number.isFinite(payload.y) && Math.hypot(payload.x, payload.y) > 0.1) {
      p.angle = Math.atan2(payload.y, payload.x);
    } else if (Number.isFinite(payload.angle)) {
      p.angle = payload.angle;
    } else if (Math.hypot(p.ix, p.iy) > 0.1) {
      p.angle = Math.atan2(p.iy, p.ix);
    }
    p.dashTime = 0.17;
    p.invulnTime = Math.max(p.invulnTime, 0.25);
    p.dashCooldown = ch.dashCd || (String(ch.id || '').endsWith('-hard') ? 1.54 : 1.75);
    ch.events.push({ kind: 'dash', id: p.id, x: p.x, y: p.y, angle: p.angle });
  });

  socket.on('chat', (payload = {}) => {
    if (!currentChId) return;
    const now = Date.now();
    const ip = getClientIp(socket);
    if (now - lastChatAt < 900 || !checkRateLimit(`chat_ip:${ip}`, 0, 25)) {
      if (!checkRateLimit(`chat_warn:${ip}`, 5000, 5)) return;
      console.warn(`[ANTI_CHEAT] rate_limit chat ip=${ip} socket=${socket.id}`);
      return;
    }
    const ch = channels.get(currentChId);
    if (!ch) return;
    const p = ch.players.get(socket.id);
    if (!p) return;
    const text = filterBadWords(String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 60));
    if (!text) return;
    lastChatAt = now;
    const msg = {
      id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: p.name,
      title: p.title || 'rookie',
      color: p.color || '#38bdf8',
      text,
      ts: now
    };
    ch.chatLog.push(msg);
    if (ch.chatLog.length > 25) ch.chatLog.shift();
    io.to(ch.id).emit('chat', msg);
  });

  socket.on('revivePass:buyWithScrap', (payload = {}) => {
    if (!checkRateLimit(`buyScrap:${socket.id}`, 1500, 12)) {
      console.warn(`[ANTI_CHEAT] rate_limit buyWithScrap ip=${getClientIp(socket)} socket=${socket.id}`);
      return;
    }
    const safeId = sanitizeClientId(payload.clientId);
    if (!safeId) {
      socket.emit('revivePass:adError', { message: '사용자 식별자를 확인할 수 없습니다.' });
      return;
    }
    if (walletLocks.has(safeId)) {
      socket.emit('revivePass:adError', { message: '이전 구매를 처리 중입니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    walletLocks.add(safeId);
    try {
      const rec = getOrCreatePassRecord(safeId);
      const now = Date.now();
      if (rec.expiresAt > now) {
        socket.emit('revivePass:status', getPassStatus(safeId));
        return;
      }
      const curScrap = getServerScrap(safeId);
      if (curScrap < PASS_SCRAP_COST) {
        console.warn(`[ANTI_CHEAT] insufficient_scrap user=${safeId} bal=${curScrap} need=${PASS_SCRAP_COST}`);
        socket.emit('revivePass:adError', { message: `서버 검증 스크랩이 부족합니다. (보유: ${curScrap} / 필요: ${PASS_SCRAP_COST})` });
        return;
      }
      serverWallets.set(safeId, curScrap - PASS_SCRAP_COST);
      rec.expiresAt = now + PASS_DURATION_MS;
      rec.usesLeft = PASS_MAX_USES;
      const status = getPassStatus(safeId);
      socket.emit('revivePass:status', { ...status, serverScrap: curScrap - PASS_SCRAP_COST });
      socket.emit('revivePass:granted', { ...status, isScrap: true, scrapCost: PASS_SCRAP_COST, serverScrap: curScrap - PASS_SCRAP_COST });
    } finally {
      walletLocks.delete(safeId);
    }
  });

  socket.on('revivePass:sync', (payload = {}) => {
    socket.emit('revivePass:status', getPassStatus(payload.clientId));
  });

  socket.on('profile:getRankStats', (payload = {}) => {
    socket.emit('profile:rankStats', getSettledRankStats(payload.clientId, payload.name));
  });

  socket.on('revivePass:requestAd', (payload = {}) => {
    const safeId = sanitizeClientId(payload.clientId);
    if (!safeId) {
      socket.emit('revivePass:adError', { message: '사용자 식별자를 확인할 수 없습니다.' });
      return;
    }
    if (AD_MODE === 'disabled' || AD_MODE === 'unavailable') {
      socket.emit('revivePass:adError', { message: '광고 준비 중입니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    const rec = getOrCreatePassRecord(safeId);
    const now = Date.now();
    if (now - (rec.lastGrantedAt || 0) < AD_COOLDOWN_MS) {
      const waitSec = Math.ceil((AD_COOLDOWN_MS - (now - rec.lastGrantedAt)) / 1000);
      socket.emit('revivePass:adError', { message: `${waitSec}초 후에 다시 받을 수 있습니다.` });
      return;
    }
    if (rec.dailyCount >= AD_DAILY_CAP) {
      socket.emit('revivePass:adError', { message: '오늘 부활권 지급 한도를 모두 사용했습니다.' });
      return;
    }
    const nonce = `ad_${now}_${Math.random().toString(36).slice(2, 10)}`;
    rec.activeNonce = nonce;
    rec.nonceIssuedAt = now;
    socket.emit('revivePass:adReady', { nonce, adMode: AD_MODE, expiresInMs: 120000 });
  });

  socket.on('revivePass:claimAd', (payload = {}) => {
    const safeId = sanitizeClientId(payload.clientId);
    const nonce = String(payload.nonce || '');
    if (!safeId || !nonce) {
      socket.emit('revivePass:adError', { message: '잘못된 보상 요청입니다.' });
      return;
    }
    const rec = getOrCreatePassRecord(safeId);
    const now = Date.now();
    if (!rec.activeNonce || rec.activeNonce !== nonce || now - rec.nonceIssuedAt > 120000) {
      socket.emit('revivePass:adError', { message: '유효하지 않거나 이미 사용된 광고 요청입니다.' });
      return;
    }
    if (AD_MODE !== 'mock' && now - rec.nonceIssuedAt < 1500) {
      console.warn(`[ANTI_CHEAT] ad_too_fast cid=${safeId} elapsed=${now - rec.nonceIssuedAt}ms`);
      socket.emit('revivePass:adError', { message: '광고 시청 시간이 너무 짧습니다.' });
      return;
    }
    // Always consume nonce once so duplicate events cannot grant twice
    rec.activeNonce = null;
    rec.nonceIssuedAt = 0;

    if (!payload.completed) {
      socket.emit('revivePass:status', getPassStatus(safeId));
      return;
    }
    if (now - (rec.lastGrantedAt || 0) < AD_COOLDOWN_MS || rec.dailyCount >= AD_DAILY_CAP) {
      socket.emit('revivePass:adError', { message: '재지급 대기 시간이 지나지 않았거나 일일 한도를 초과했습니다.' });
      return;
    }
    rec.expiresAt = now + PASS_DURATION_MS;
    rec.usesLeft = PASS_MAX_USES;
    rec.lastGrantedAt = now;
    rec.dailyCount += 1;
    const status = getPassStatus(safeId);
    socket.emit('revivePass:status', status);
    socket.emit('revivePass:granted', { ...status, isTest: AD_MODE === 'mock' });
  });

  socket.on('setCosmetic', (payload = {}) => {
    if (!currentChId) return;
    if (!checkRateLimit(`cosmetic:${socket.id}`, 400, 30)) return;
    const ch = channels.get(currentChId);
    if (!ch) return;
    const p = ch.players.get(socket.id);
    if (!p) return;
    if (payload.skin) p.skin = sanitizeSkin(payload.skin);
    if (payload.trail) p.trail = sanitizeTrail(payload.trail);
    if (payload.title) { p.title = sanitizeTitle(payload.title); if (p.clientId) updateRankTitleForClient(p.clientId, p.title); }
  });

  socket.on('leave', () => {
    if (!currentChId) return;
    const ch = channels.get(currentChId);
    if (ch) {
      ch.players.delete(socket.id);
      socket.leave(currentChId);
    }
    currentChId = null;
    io.emit('channels', getChannelCounts());
  });

  socket.on('disconnect', () => {
    if (!currentChId) return;
    const ch = channels.get(currentChId);
    if (ch) {
      ch.players.delete(socket.id);
    }
    io.emit('channels', getChannelCounts());
  });
});

server.listen(PORT, () => {
  console.log(`자폭드론 피하기 실시간 서버 실행 중: http://localhost:${PORT} (DB: ${USE_SUPABASE ? 'Supabase' : 'Local JSON'})`);
  loadRanksFromSupabase();
if (USE_SUPABASE) setInterval(() => loadRanksFromSupabase(), 30000);
});
