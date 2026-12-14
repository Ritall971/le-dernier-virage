// Accès aux données. Jolpica pour la saison, OpenF1 pour le direct et les photos.
import { CONFIG } from './config.js';
import { teamName } from './teams.js';

// Saison affichée : choisie dans l'en-tête, gardée d'une visite à l'autre.
// Les cinq dernières années ; la plus récente suit le calendrier (2027 dès janvier 2027).
const THIS_YEAR = new Date().getFullYear();
export const SEASONS = Array.from({ length: 5 }, (_, i) => String(THIS_YEAR - i));
const SEASON_KEY = 'ldv-season';
let season = (() => {
  try { const v = localStorage.getItem(SEASON_KEY); if (SEASONS.includes(v)) return v; } catch { /* stockage bloqué */ }
  return SEASONS[0];
})();
export const getSeason = () => season;
export const isLatest = () => season === SEASONS[0];
export function setSeason(v) {
  if (!SEASONS.includes(v) || v === season) return;
  season = v;
  try { localStorage.setItem(SEASON_KEY, v); } catch { /* sans importance */ }
  window.dispatchEvent(new Event('season-change'));
}

let demoMode = false;
let demoModule = null;
export const isDemo = () => demoMode;

function cacheGet(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (Date.now() - t > CONFIG.cacheMinutes * 60_000) return null;
    return v;
  } catch { return null; }
}
function cacheSet(key, v) {
  try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* stockage plein ou bloqué */ }
}

const inflight = new Map();

// Jolpica accepte environ 4 requêtes par seconde : on les espace. Au-delà, sa réponse n'a pas
// d'en-tête CORS et ressemble à une coupure réseau, d'où un second essai avant le mode démo.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;
let jolpicaOk = false;
async function jolpicaFetch(path) {
  for (let attempt = 0; ; attempt++) {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + 300;
    if (wait) await sleep(wait);
    try {
      const res = await fetch(`${CONFIG.jolpica}/${path}`);
      if (res.ok) jolpicaOk = true;
      return res;
    } catch (e) {
      if (!jolpicaOk || attempt >= 2) throw e;
      await sleep(1500 * (attempt + 1));
    }
  }
}

async function jolpica(path) {
  const key = `j:${path}`;
  const cached = cacheGet(key);
  if (cached) return renameTeams(cached, seasonOfPath(path));
  if (inflight.has(key)) return inflight.get(key);

  const p = (async () => {
    if (!demoMode) {
      try {
        const res = await jolpicaFetch(path);
        if (res.status === 429) throw new ApiError('La source de données limite les requêtes. Réessaie dans une minute.');
        if (!res.ok) throw new ApiError(`La source de données a répondu ${res.status}.`);
        const json = await res.json();
        cacheSet(key, json.MRData);
        return renameTeams(json.MRData, seasonOfPath(path));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        // Jolpica a déjà répondu : c'est une limite de débit passagère, pas une coupure.
        if (jolpicaOk) throw new ApiError('La source de données limite les requêtes. Réessaie dans une minute.');
        // Réseau injoignable (hors ligne, ou aperçu sans accès Internet) : données d'exemple.
        demoMode = true;
        window.dispatchEvent(new Event('demo-mode'));
      }
    }
    const demoPath = path.replace(/^([0-9]{4}|current)(?=[./])/, (y) => (y === 'current' || y === SEASONS[0] ? 'current' : 'x'));
    if (demoPath.startsWith('x')) throw new ApiError('Hors ligne : seule la saison en cours est disponible en aperçu.');
    demoModule ??= await import('./demo.js');
    return demoModule.demo(demoPath);
  })();
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}

export class ApiError extends Error {}

// Noms d'écuries courts partout (« Alpine » plutôt que « Alpine F1 Team ») : appliqué une fois, à l'arrivée des données.
const seasonOfPath = (path) => yearOf(path.match(/^([0-9]{4}|current)/)?.[1] || 'current');
function renameTeams(o, y) {
  if (Array.isArray(o)) { for (const v of o) renameTeams(v, y); return o; }
  if (o && typeof o === 'object') {
    if (typeof o.constructorId === 'string' && typeof o.name === 'string') o.name = teamName(o.name, y);
    for (const v of Object.values(o)) if (v && typeof v === 'object') renameTeams(v, y);
  }
  return o;
}

// ---------- Saison ----------
// Chaque fonction prend la saison affichée, sauf si on en précise une ('current' pour les pronostics et le direct).
// Les résultats sont d'abord lus dans data/<année>.json, rafraîchi par GitHub Actions (voir scripts/snapshot.mjs).
// Jolpica n'est appelé que si le fichier manque ou s'il lui manque une course déjà terminée.
const yearOf = (s) => (s === 'current' ? SEASONS[0] : String(s));
const doneAt = (date, time) => new Date(`${date}T${time || '12:00:00Z'}`).getTime() + 3 * 3600_000;

// Le fichier est à jour si chaque course (et chaque sprint) terminée depuis plus de 3 h y a ses résultats.
function upToDate(d) {
  const now = Date.now();
  return d.races.every((r) => (doneAt(r.date, r.time) > now || d.results[r.round]?.length)
    && (!r.Sprint || doneAt(r.Sprint.date, r.Sprint.time) > now || d.sprint[r.round]?.length));
}

// Les résultats sont stockés avec les seuls identifiants pilote / écurie : on remet les objets complets.
function hydrate(d) {
  const drv = Object.fromEntries(d.drivers.map((x) => [x.driverId, x]));
  const con = Object.fromEntries(d.constructors.map((x) => [x.constructorId, x]));
  for (const s of d.ds?.DriverStandings || []) {
    drv[s.Driver.driverId] ??= s.Driver;
    for (const c of s.Constructors) con[c.constructorId] ??= c;
  }
  const fix = (m) => Object.fromEntries(Object.entries(m || {}).map(([round, rows]) => [round, rows.map(({ d: di, c: ci, ...r }) => ({
    ...r, Driver: drv[di] || { driverId: di, familyName: di, givenName: '' }, Constructor: con[ci] || { constructorId: ci, name: ci },
  }))]));
  const byRound = Object.fromEntries(d.races.map((r) => [r.round, r]));
  return { ...d, results: fix(d.results), quali: fix(d.quali), sprint: fix(d.sprint), byRound, drv, con };
}

const snaps = new Map();
function snapshot(s) {
  const y = yearOf(s);
  if (!snaps.has(y)) {
    snaps.set(y, fetch(`data/${y}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.races && upToDate(d) ? hydrate(renameTeams(d, y)) : null))
      .catch(() => null));
  }
  return snaps.get(y);
}

const raceWith = (d, round, key, rows) => (rows?.length ? { ...d.byRound[round], [key]: rows } : null);
const doneRounds = (d) => d.races.filter((r) => d.results[r.round]?.length);

export async function schedule(s = season) {
  const f = await snapshot(s);
  if (f) return f.races;
  const d = await jolpica(`${s}.json`);
  return d.RaceTable.Races;
}
async function driverList(s) {
  const f = await snapshot(s);
  if (f) return f.ds;
  const d = await jolpica(`${s}/driverstandings.json`);
  return d.StandingsTable.StandingsLists[0] || null;
}
async function constructorList(s) {
  const f = await snapshot(s);
  if (f) return f.cs;
  const d = await jolpica(`${s}/constructorstandings.json`);
  return d.StandingsTable.StandingsLists[0] || null;
}
export async function driverStandings(s = season) {
  const list = await driverList(s);
  return { round: Number(list?.round || 0), rows: list?.DriverStandings || [] };
}
export async function constructorStandings(s = season) {
  const list = await constructorList(s);
  return { round: Number(list?.round || 0), rows: list?.ConstructorStandings || [] };
}
export async function raceResults(round, s = season) {
  const f = await snapshot(s);
  if (f) return raceWith(f, String(round), 'Results', f.results[round]);
  const d = await jolpica(`${s}/${round}/results.json`);
  return d.RaceTable.Races[0] || null;
}
export async function qualifying(round, s = season) {
  const f = await snapshot(s);
  if (f) return raceWith(f, String(round), 'QualifyingResults', f.quali[round]);
  const d = await jolpica(`${s}/${round}/qualifying.json`);
  return d.RaceTable.Races[0] || null;
}
export async function sprint(round, s = season) {
  const f = await snapshot(s);
  if (f) return raceWith(f, String(round), 'SprintResults', f.sprint[round]);
  const d = await jolpica(`${s}/${round}/sprint.json`);
  return d.RaceTable.Races[0] || null;
}
export async function lastRace(s = season) {
  const f = await snapshot(s);
  if (f) {
    const r = doneRounds(f).at(-1);
    return r ? raceWith(f, r.round, 'Results', f.results[r.round]) : null;
  }
  const d = await jolpica(`${s}/last/results.json`);
  return d.RaceTable.Races[0] || null;
}
// Le vainqueur de chaque course déjà disputée.
export async function winners(s = season) {
  const f = await snapshot(s);
  if (f) return doneRounds(f).map((r) => ({ ...r, Results: f.results[r.round].slice(0, 1) }));
  const d = await jolpica(`${s}/results/1.json?limit=100`);
  return d.RaceTable.Races;
}
export async function drivers(s = season) {
  const f = await snapshot(s);
  if (f) return f.drivers;
  const d = await jolpica(`${s}/drivers.json?limit=100`);
  return d.DriverTable.Drivers;
}
export async function constructors(s = season) {
  const f = await snapshot(s);
  if (f) return f.constructors;
  const d = await jolpica(`${s}/constructors.json?limit=100`);
  return d.ConstructorTable.Constructors;
}
export async function circuits(s = season) {
  const f = await snapshot(s);
  if (f) return f.races.map((r) => r.Circuit);
  const d = await jolpica(`${s}/circuits.json?limit=100`);
  return d.CircuitTable.Circuits;
}
export async function driverResults(id, s = season) {
  const f = await snapshot(s);
  if (f) return doneRounds(f).map((r) => ({ ...r, Results: f.results[r.round].filter((x) => x.Driver.driverId === id) })).filter((r) => r.Results.length);
  const d = await jolpica(`${s}/drivers/${encodeURIComponent(id)}/results.json?limit=100`);
  return d.RaceTable.Races;
}
export async function constructorResults(id, s = season) {
  const f = await snapshot(s);
  if (f) return doneRounds(f).map((r) => ({ ...r, Results: f.results[r.round].filter((x) => x.Constructor.constructorId === id) })).filter((r) => r.Results.length);
  const d = await jolpica(`${s}/constructors/${encodeURIComponent(id)}/results.json?limit=100`);
  return d.RaceTable.Races;
}

// Tous les résultats d'une saison, regroupés par manche (page Statistiques).
// Sans fichier à jour, on lit Jolpica page par page (100 lignes au plus par requête).
async function allRows(s, kind, key) {
  const byRound = {};
  for (let offset = 0, total = 1; offset < total; offset += 100) {
    const d = await jolpica(`${s}/${kind}.json?limit=100&offset=${offset}`);
    total = Number(d.total || 0);
    for (const r of d.RaceTable.Races) (byRound[r.round] ??= []).push(...r[key]);
  }
  return byRound;
}
// En aperçu hors ligne, les données d'exemple ne se lisent que manche par manche.
async function perRound(s, races, fn, key) {
  const out = {};
  for (const r of races) {
    const x = await fn(r.round, s).catch(() => null);
    if (x?.[key]?.length) out[r.round] = x[key];
  }
  return out;
}

const seasons = new Map();
export function seasonData(s = season) {
  if (!seasons.has(s)) {
    const p = (async () => {
      const f = await snapshot(s);
      if (f) return f;
      const races = await schedule(s);
      const ds = await driverList(s);
      const cs = await constructorList(s);
      let results, quali, sprints;
      if (demoMode) {
        results = await perRound(s, races, raceResults, 'Results');
        quali = await perRound(s, races, qualifying, 'QualifyingResults');
        sprints = await perRound(s, races, sprint, 'SprintResults');
      } else {
        results = await allRows(s, 'results', 'Results');
        quali = await allRows(s, 'qualifying', 'QualifyingResults');
        sprints = await allRows(s, 'sprint', 'SprintResults');
      }
      const drv = {}, con = {};
      for (const rows of [...Object.values(results), ...Object.values(quali)]) {
        for (const x of rows) { drv[x.Driver.driverId] ??= x.Driver; con[x.Constructor.constructorId] ??= x.Constructor; }
      }
      return { season: s, races, ds, cs, results, quali, sprint: sprints, drv, con };
    })();
    seasons.set(s, p);
    p.catch(() => seasons.delete(s));
  }
  return seasons.get(s);
}

// Fichiers JSON du site (actualités, présentations des livrées).
const files = new Map();
export function siteFile(name) {
  if (!files.has(name)) files.set(name, fetch(`data/${name}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return files.get(name);
}

// ---------- Direct (OpenF1) ----------
export class LiveLockedError extends Error {}

export async function openf1(path) {
  if (demoMode) throw new ApiError('Le direct n\'est pas disponible dans cet aperçu.');
  let res;
  try {
    res = await fetch(`${CONFIG.openf1}/${path}`);
  } catch {
    throw new ApiError('OpenF1 est injoignable pour le moment.');
  }
  if (res.status === 401 || res.status === 403) throw new LiveLockedError();
  if (res.status === 429) throw new ApiError('Trop de requêtes vers OpenF1, nouvel essai au prochain rafraîchissement.');
  if (res.status === 404) return [];
  if (!res.ok) throw new ApiError(`OpenF1 a répondu ${res.status}.`);
  return res.json();
}

// OpenF1 renvoie des miniatures : on demande au serveur d'images de Formula1.com une version plus grande.
export function hiRes(url) {
  if (!url) return url;
  return url
    .replace(/\.transform\/\d+col(?:-retina)?\//, '.transform/4col-retina/')
    .replace(/([,/])w_\d+/, '$1w_960')
    .replace(/([,/])h_\d+/, '$1h_960');
}

// Portraits officiels des pilotes (OpenF1), rangés par identifiant de pilote Jolpica. Facultatif : en cas d'échec on s'en passe.
// Pas par numéro : Jolpica donne à chaque pilote son numéro actuel pour toutes les saisons, et un numéro peut changer
// de pilote d'une année à l'autre (le n°1 de Verstappen en 2023 est celui de Norris en 2026).
const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const photosBySeason = new Map();

export function driverPhotos(s = season) {
  if (demoMode) return Promise.resolve({});
  const key = `o:photos3:${s}`;
  const cached = cacheGet(key);
  if (cached) return Promise.resolve(cached);
  if (!photosBySeason.has(s)) {
    photosBySeason.set(s, buildPhotos(s)
      .then((map) => { cacheSet(key, map); return map; })
      .catch(() => { photosBySeason.delete(s); return {}; }));
  }
  return photosBySeason.get(s);
}

// Pilotes d'une saison vus par OpenF1 (qui commence en 2023) : ceux de la dernière course de l'année,
// ou de la dernière séance pour la saison en cours.
async function openf1Drivers(year) {
  if (year === SEASONS[0]) return openf1('drivers?session_key=latest');
  if (Number(year) < 2023) return [];
  const races = await openf1(`sessions?year=${year}&session_name=Race`);
  const last = races.at(-1);
  return last ? openf1(`drivers?session_key=${last.session_key}`) : [];
}

// Index des portraits par nom complet, et par nom de famille quand il n'y a pas d'homonyme.
function photoIndex(list) {
  const full = new Map();
  const last = new Map();
  const twice = new Set();
  for (const d of list || []) {
    if (!d.headshot_url) continue;
    full.set(normName(`${d.first_name}${d.last_name}`), d);
    const l = normName(d.last_name);
    if (last.has(l)) twice.add(l);
    last.set(l, d);
  }
  for (const l of twice) last.delete(l);
  return { full, last };
}

async function buildPhotos(s) {
  // Portrait de la saison demandée d'abord (bonne combinaison d'écurie), sinon le plus récent.
  const [list, ofSeason, ofLatest] = await Promise.all([
    drivers(s),
    openf1Drivers(s).catch(() => []),
    s === SEASONS[0] ? [] : openf1Drivers(SEASONS[0]).catch(() => []),
  ]);
  const indexes = [photoIndex(ofSeason), photoIndex(ofLatest)];
  const map = {};
  for (const drv of list) {
    for (const { full, last } of indexes) {
      const d = full.get(normName(`${drv.givenName}${drv.familyName}`)) || last.get(normName(drv.familyName));
      if (!d) continue;
      map[drv.driverId] = { photo: hiRes(d.headshot_url), photoSmall: d.headshot_url, colour: d.team_colour, acronym: d.name_acronym };
      break;
    }
  }
  return map;
}
