// Accueil : le direct s'il y a une session en cours, sinon « la une » du championnat.
// Haut de page : le leader (ou le champion) en grand, avec ses chiffres.
// Dessous, en deux colonnes : le classement des pilotes à gauche ; prochaine course, dernière course
// et constructeurs à droite. Les actualités ferment la page.
import * as api from '../api.js';
import { esc, countdown, fmtLong, fmtTime, fmtRange, toDate, raceName, country } from '../fmt.js';
import { teamColor } from '../teams.js';
import { currentSession, nextRace, nextSession, sessionsOf } from '../season.js';
import { kerb, driverCard, driverRow, teamRow, sectionHead, empty, photoImg } from '../ui.js';
import * as live from './live.js';
import { newsCard } from './news.js';

let liveMode = false;

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

export async function render() {
  const races = await api.schedule();
  liveMode = Boolean(currentSession(races));
  if (liveMode) return live.render();

  const [ds, cs, last, photos, news, nextSeason] = await Promise.all([
    api.driverStandings(), api.constructorStandings(), api.lastRace().catch(() => null), api.driverPhotos(),
    api.isLatest() ? api.siteFile('news.json') : null,
    api.isLatest() && !nextRace(races) ? api.siteFile('next-season.json') : null,
  ]);
  const season = api.getSeason();
  const next = nextRace(races);
  const rows = ds.rows;
  const photo = (d) => photos[d.driverId];
  const latestNews = (news?.items || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  // Saison finie : plus de course à venir et toutes les manches courues.
  const over = !next && rows.length > 0 && ds.round >= races.length;

  return `
  ${une(rows, ds.round, races.length, season, over, photo)}

  <div class="wrap">
    <div class="une-grid">
      <section class="section" aria-label="Classement des pilotes">
        ${sectionHead('Classement pilotes', '#/classements/pilotes', rows.length > 10 ? `Les ${rows.length} pilotes` : 'Classement complet')}
        <div class="podium podium--compact">
          ${rows.slice(0, 3).map((s) => driverCard({ driver: s.Driver, team: s.Constructors.at(-1), pos: s.position, stat: s.points, photo: photo(s.Driver) })).join('') || empty('Aucun point attribué pour le moment.')}
        </div>
        <div class="rows">${rows.slice(3, 10).map(driverRow).join('')}</div>
      </section>

      <aside class="une-side" aria-label="Courses et constructeurs">
        ${next ? nextRaceBlock(next) : api.isLatest() && over ? offseasonBlock(String(Number(season) + 1), nextSeason) : ''}
        ${last ? lastRaceBlock(last, photo) : ''}
        <section class="section">
          ${sectionHead('Constructeurs', '#/classements/ecuries', 'Classement')}
          <div class="rows rows--compact">${cs.rows.slice(0, 5).map(teamRow).join('') || empty('Pas encore de classement.')}</div>
        </section>
      </aside>
    </div>

    ${latestNews.length ? `<section class="section">
      ${sectionHead('Actualités', '#/actualites', 'Toutes les actualités')}
      <div class="news-list news-list--row">${latestNews.map(newsCard).join('')}</div>
    </section>` : ''}
  </div>`;
}

// La une : titre, chiffres clés et portrait du leader, sur un fond à la couleur de son écurie.
function une(rows, round, total, season, over, photo) {
  const [leader, second] = rows;
  if (!leader) {
    return `<section class="une">
      <div class="wrap une__inner"><div class="une__text">
        <div class="eyebrow">Championnat pilotes ${esc(season)}</div>
        <h1>La saison va commencer</h1>
      </div></div>
      ${kerb()}
    </section>`;
  }
  const name = esc(leader.Driver.familyName);
  const gap = Number(leader.points) - Number(second?.points || 0);
  const wins = Number(leader.wins) || 0;
  const headline = over
    ? `<em>${name}</em> champion du monde ${esc(season)}`
    : gap > 0 ? `<em>${name}</em> mène de ${plural(gap, 'point')}` : `<em>${name}</em> et ${esc(second.Driver.familyName)} à égalité`;
  const stats = [
    [leader.points, 'Points'],
    [wins, wins > 1 ? 'Victoires' : 'Victoire'],
    [`+${gap}`, 'Pts d\'avance'],
    over ? [round, 'Manches'] : [Math.max(0, total - round), 'Manches restantes'],
  ];
  const p = photo(leader.Driver);
  return `<section class="une" style="--c:${teamColor(leader.Constructors.at(-1)?.constructorId)}">
    <div class="wrap une__inner">
      <div class="une__text">
        <div class="eyebrow">Championnat pilotes ${esc(season)} · ${round ? `après ${plural(round, 'manche')}` : 'saison en cours'}</div>
        <h1>${headline}</h1>
        <div class="une__stats">${stats.map(([v, l]) => `<div class="une__stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
      </div>
      <div class="une__visual" aria-hidden="true">
        <span class="une__badge">${over ? 'Champion du monde' : 'Leader du championnat'}</span>
        <span class="une__num">1</span>
        ${p?.photo ? photoImg(p, 'une__photo', '') : ''}
      </div>
    </div>
    ${kerb()}
  </section>`;
}

function nextRaceBlock(race) {
  const loc = race.Circuit.Location;
  const ns = nextSession(race);
  return `<section class="section">
    ${sectionHead('Prochaine course', `#/course/${race.round}`, 'Programme')}
    <a class="card next-card" href="#/course/${esc(race.round)}" style="--c:#ff2a3c">
      <div class="card__pos">Manche ${esc(race.round)} · ${esc(loc.locality)}, ${esc(country(loc.country))}</div>
      <div class="card__name">${esc(raceName(race.raceName))}</div>
      ${ns ? `<div class="next-card__count">
        <small>${esc(ns.label)} dans</small>
        <div class="countdown" data-countdown="${ns.start.toISOString()}">${countdown(ns.start)}</div>
      </div>` : ''}
      <div class="sessions sessions--compact">
        ${sessionsOf(race).map((s) => `<div class="session"><b>${esc(s.label)}</b><span>${esc(fmtLong(s.start))} · ${esc(fmtTime(s.start))}</span></div>`).join('')}
      </div>
    </a>
  </section>`;
}

// Intersaison : la prochaine course est la première de la saison suivante. Ses dates viennent du calendrier
// officiel (data/next-season.json) tant que Jolpica ne l'a pas encore.
function offseasonBlock(year, info) {
  const race = info?.year === year ? info.race : null;
  if (!race) {
    return `<section class="section">
    ${sectionHead('Prochaine course', '#/calendrier', 'Calendrier')}
    <div class="card next-card" style="--c:#ff2a3c">
      <div class="card__pos">Intersaison</div>
      <div class="card__name">Manche 1<small>Saison ${esc(year)}</small></div>
      <p class="next-card__note">Le calendrier ${esc(year)} n'est pas encore disponible.</p>
    </div>
  </section>`;
  }
  const start = toDate(race.start);
  const end = toDate(race.end);
  const days = Math.max(0, Math.ceil((start - Date.now()) / 86_400_000));
  const test = info.testing;
  return `<section class="section">
    ${sectionHead('Prochaine course', info.source, 'Calendrier ' + year)}
    <div class="card next-card" style="--c:#ff2a3c">
      <div class="card__pos">Manche 1 · Saison ${esc(year)}</div>
      <div class="card__name">${esc(race.name)}<small>${esc(fmtRange(start, end))} ${esc(year)}${race.sprint ? ' · avec sprint' : ''}</small></div>
      <div class="next-card__count">
        <small>Début du week-end dans</small>
        <div class="countdown">${days} jour${days > 1 ? 's' : ''}</div>
      </div>
      ${test ? `<p class="next-card__note">Essais de pré-saison : ${esc(fmtRange(toDate(test.start), toDate(test.end)))} ${esc(year)}, ${esc(test.place)}.</p>` : ''}
    </div>
  </section>`;
}

function lastRaceBlock(race, photo) {
  const [win, ...rest] = race.Results.slice(0, 3);
  const p = photo(win.Driver);
  return `<section class="section">
    ${sectionHead(`Dernière course : ${raceName(race.raceName)}`, `#/course/${race.round}`, 'Résultat')}
    <a class="card win-card" href="#/pilotes/${esc(win.Driver.driverId)}" style="--c:${teamColor(win.Constructor.constructorId)}">
      ${p?.photo ? photoImg(p, 'card__photo', '') : ''}
      <div class="card__pos">Vainqueur</div>
      <div class="card__name">${esc(win.Driver.familyName)}</div>
      <div class="card__team">${esc(win.Constructor.name)} · ${esc(win.Time?.time || win.status)}</div>
    </a>
    <div class="rows rows--compact">
      ${rest.map((r) => `<a class="row" href="#/pilotes/${esc(r.Driver.driverId)}" style="--c:${teamColor(r.Constructor.constructorId)}">
        <div class="row__pos">${esc(r.position)}</div>
        <div class="row__name">${esc(r.Driver.familyName)}<span>${esc(r.Constructor.name)}</span></div>
        <div class="row__extra">${esc(r.Time?.time || r.status)}</div>
        <div class="row__pts">+${esc(r.points)}</div>
      </a>`).join('')}
    </div>
  </section>`;
}

export function mount(el) {
  if (liveMode) return live.mount(el);
  const timer = setInterval(() => {
    for (const n of el.querySelectorAll('[data-countdown]')) {
      const text = countdown(new Date(n.dataset.countdown));
      if (text === n.textContent) continue;
      n.textContent = text;
      // Petit rebond du chiffre qui change, rejoué à chaque mise à jour.
      n.classList.remove('tick');
      void n.offsetWidth;
      n.classList.add('tick');
    }
  }, 30_000);

  // Parallaxe légère du portrait de la une : il glisse un peu moins vite que la page.
  const photo = el.querySelector('.une__photo');
  const motion = document.documentElement.classList.contains('motion');
  let frame = 0;
  const onScroll = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const y = Math.min(window.scrollY, 600);
      photo.style.translate = `0 ${(y * 0.18).toFixed(1)}px`;
    });
  };
  if (photo && motion) window.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    clearInterval(timer);
    if (photo && motion) window.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(frame);
  };
}
