// Ajoute les dernières actualités F1 à data/news.json à partir de flux RSS publics.
// Lancé par .github/workflows/donnees.yml. On ne garde que le titre, un court extrait et le lien vers l'article.
// Les actualités écrites à la main (sans champ "auto") restent dans le fichier jusqu'à ce qu'elles soient trop anciennes.
import fs from 'node:fs';

const FEEDS = [
  { source: 'Motorsport.com', url: 'https://fr.motorsport.com/rss/f1/news/' },
];
const FILE = new URL('../data/news.json', import.meta.url);
const KEEP_DAYS = 45; // au-delà, une actualité disparaît
const MAX_ITEMS = 60;
const HEADERS = { 'User-Agent': 'le-dernier-virage (+https://github.com/Ritall971/le-dernier-virage)' };

// Thème deviné à partir du titre et de l'extrait. Le premier qui correspond gagne.
const THEMES = [
  ['Écuries', /démission|team principal|directeur (d'équipe|technique|général)|patron|nommé|nomination|PDG|rachat|actionnaire/i],
  ['Transferts', /transfert|contrat|prolong|signe|rejoint|recrut|baquet|titulaire|remplaçant|pilote de réserve|rookie|débuts en F1/i],
  ['Règlement', /FIA|règlement|réglementation|pénalité|sanction|commissaires|Conseil mondial|appel|moteurs? V8|budget plafonné|technique 20\d\d/i],
  ['Calendrier', /calendrier|présentation|livrée|lancement|essais (hivernaux|de pré-saison)|nouveau Grand Prix|accueillera|date/i],
  ['Course', /victoire|vainqueur|pole|qualif|podium|course|sprint|remporte|abandon|crash|accident/i],
];
const theme = (s) => THEMES.find(([, re]) => re.test(s))?.[0] || 'Paddock';

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? m[1] : ''; };

// Mentions ajoutées par le flux en tête de certains articles : elles ne disent rien du sujet.
const BOILERPLATE = [
  /Cet article est issu du contenu réservé aux abonnés[^.]*\.\s*/i,
  /Pour accéder à davantage d'analyses[^.]*\.\s*/i,
  /Magazine, analyses, opinion[^.]*\.\s*/i,
];

// Extrait court : des phrases entières jusqu'à 80 caractères au moins, 220 au plus.
// Une première phrase trop courte (« L'heure est au bilan. ») ne suffit pas à dire de quoi parle l'article.
function teaser(text) {
  let t = text.replace(/Continuez de lire.*$/i, '').replace(/\s*(\.\.\.|…)\s*$/, '').trim();
  for (const re of BOILERPLATE) t = t.replace(re, '');
  t = t.trim();
  const sentences = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [];
  let out = '';
  for (const s of sentences) {
    if ((out + s).trim().length > 220) break;
    out += s;
    if (out.trim().length >= 80) break;
  }
  out = out.trim();
  if (out.length >= 40) return out;
  return t.length > 220 ? `${t.slice(0, 217).replace(/\s+\S*$/, '')}…` : t;
}

const cleanUrl = (u) => { try { const x = new URL(u); x.search = ''; x.hash = ''; return x.toString(); } catch { return u; } };

async function read(feed) {
  const res = await fetch(feed.url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${feed.source} : ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([item]) => {
    const title = decode(tag(item, 'title'));
    const text = teaser(decode(tag(item, 'description')));
    const when = new Date(decode(tag(item, 'pubDate')));
    const url = cleanUrl(decode(tag(item, 'link')));
    if (!title || !url) return null;
    return {
      date: (Number.isNaN(when.getTime()) ? new Date() : when).toISOString().slice(0, 10),
      cat: theme(`${title} ${text}`),
      title, text, source: feed.source, url, auto: true,
    };
  }).filter(Boolean);
}

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
// « exclus » : liens retirés à la main (doublons, hors sujet) que le flux ne doit pas réajouter.
const known = new Set([...data.items.map((n) => cleanUrl(n.url)), ...(data.exclus || []).map(cleanUrl)]);
let added = 0;
for (const feed of FEEDS) {
  try {
    for (const n of await read(feed)) {
      if (known.has(n.url)) continue;
      known.add(n.url);
      data.items.push(n);
      added++;
    }
  } catch (e) {
    console.error(`Flux ignoré : ${e.message}`);
  }
}

const limit = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
const before = data.items.length;
data.items = data.items
  .filter((n) => n.date >= limit)
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, MAX_ITEMS);
const removed = before - data.items.length;

if (added || removed) {
  data.updated = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(FILE, `${JSON.stringify(data, null, 2)}\n`);
}
console.log(`${added} actualité(s) ajoutée(s), ${removed} retirée(s), ${data.items.length} au total.`);
