// Enregistre les résultats Jolpica d'une saison dans data/<année>.json, lu en priorité par js/api.js.
// Lancé par .github/workflows/donnees.yml. Usage : node scripts/snapshot.mjs [année ...]
// Sans année : la saison en cours, plus les 4 précédentes si leur fichier manque.
import fs from 'node:fs';

const BASE = 'https://api.jolpi.ca/ergast/f1';
const OUT = new URL('../data/', import.meta.url);
const HEADERS = { 'User-Agent': 'le-dernier-virage (+https://github.com/Ritall971/le-dernier-virage)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${BASE}/${path}`, { headers: HEADERS });
    if (res.status === 429) { await sleep(5000 * (i + 1)); continue; }
    if (!res.ok) throw new Error(`${res.status} ${path}`);
    await sleep(400); // Jolpica : environ 4 requêtes par seconde au plus
    return (await res.json()).MRData;
  }
  throw new Error(`429 ${path}`);
}

async function paged(path, key) {
  const byRound = {};
  for (let off = 0, total = 1; off < total; off += 100) {
    const d = await get(`${path}?limit=100&offset=${off}`);
    total = Number(d.total);
    for (const r of d.RaceTable.Races) (byRound[r.round] ??= []).push(...r[key]);
  }
  return byRound;
}

// Résultats sans les objets pilote / écurie répétés : le navigateur les reconstruit (hydrate dans js/api.js).
const slim = (m) => Object.fromEntries(Object.entries(m).map(([k, rows]) => [k, rows.map(({ Driver, Constructor, ...rest }) => ({ ...rest, d: Driver.driverId, c: Constructor.constructorId }))]));
// Les liens Wikipédia sont gardés, les autres champs url ne servent pas.
const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'url' && typeof v === 'string' && !v.includes('wikipedia') ? undefined : v)));

async function season(y) {
  const sched = await get(`${y}.json?limit=100`);
  const ds = await get(`${y}/driverstandings.json?limit=100`);
  const cs = await get(`${y}/constructorstandings.json?limit=100`);
  const results = await paged(`${y}/results.json`, 'Results');
  const quali = await paged(`${y}/qualifying.json`, 'QualifyingResults');
  const sprint = await paged(`${y}/sprint.json`, 'SprintResults');
  const drivers = await get(`${y}/drivers.json?limit=100`);
  const constructors = await get(`${y}/constructors.json?limit=100`);
  return clean({
    season: String(y),
    races: sched.RaceTable.Races,
    ds: ds.StandingsTable.StandingsLists[0] || null,
    cs: cs.StandingsTable.StandingsLists[0] || null,
    results: slim(results), quali: slim(quali), sprint: slim(sprint),
    drivers: drivers.DriverTable.Drivers,
    constructors: constructors.ConstructorTable.Constructors,
  });
}

let years = process.argv.slice(2);
if (!years.length) {
  const cur = Number((await get('current.json')).RaceTable.season);
  years = [String(cur)];
  for (let y = cur - 1; y > cur - 5; y--) if (!fs.existsSync(new URL(`${y}.json`, OUT))) years.push(String(y));
}

for (const y of years) {
  const file = new URL(`${y}.json`, OUT);
  const data = await season(y);
  if (!data.races.length) { console.log(`${y} : pas encore de calendrier, rien à écrire`); continue; }
  // On ne réécrit le fichier que si les données ont changé (pas de commit inutile).
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (old) delete old.snapshot;
  if (JSON.stringify(old) === JSON.stringify(data)) { console.log(`${y} : inchangé`); continue; }
  fs.writeFileSync(file, JSON.stringify({ ...data, snapshot: new Date().toISOString().slice(0, 10) }));
  console.log(`${y} : ${data.races.length} courses, ${Object.keys(data.results).length} avec résultats, ${(fs.statSync(file).size / 1024).toFixed(0)} Ko`);
}
