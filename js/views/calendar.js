// Calendrier de la saison : présentations des livrées, puis les courses avec le vainqueur de chacune.
import * as api from '../api.js';
import { esc, fmtDay, raceName } from '../fmt.js';
import { teamColor } from '../teams.js';
import { pageHead, raceItem, sectionHead } from '../ui.js';
import { currentSession, nextRace, isDone } from '../season.js';

export const title = () => `Calendrier ${api.getSeason()}`;

const day = (s) => new Date(`${s}T12:00:00`);

function reveal(r) {
  const past = day(r.end || r.date) < new Date();
  const c = r.team === 'all' || r.team === 'test' ? '#ff2a3c' : teamColor(r.team);
  const inner = `
    <div class="reveal__date">${esc(fmtDay(day(r.date)))}${r.end ? ` – ${esc(fmtDay(day(r.end)))}` : ''}</div>
    <div class="reveal__body">
      <b>${esc(r.label)}${r.car ? ` <span>${esc(r.car)}</span>` : ''}</b>
      <small>${esc(r.place)}${r.note ? ` · ${esc(r.note)}` : ''}</small>
    </div>
    <span class="chip ${past ? '' : 'chip--next'}">${past ? 'Dévoilée' : 'À venir'}</span>`;
  const team = !['all', 'test'].includes(r.team);
  return team
    ? `<a class="reveal" href="#/ecuries/${esc(r.team)}" style="--c:${c}">${inner}</a>`
    : `<div class="reveal" style="--c:${c}">${inner}</div>`;
}

function reveals(list, heading) {
  if (!list?.length) return '';
  return `<section class="section">
    ${sectionHead(heading)}
    <div class="reveals">${list.map(reveal).join('')}</div>
  </section>`;
}

// Avancement de la saison : un segment par manche, rempli quand la course est disputée.
// Un clic sur un segment (ou sur « Prochaine course ») amène à la course dans la liste.
function seasonBar(races, done, next) {
  if (!races.length) return '';
  return `<div class="season-bar">
    <div class="season-bar__track">
      ${races.map((r, i) => `<button type="button" class="sb-seg${isDone(r) ? ' is-done' : ''}${r === next ? ' is-next' : ''}" style="--k:${i}" data-goto="${esc(r.round)}" aria-label="Manche ${esc(r.round)} : ${esc(raceName(r.raceName))}" title="Manche ${esc(r.round)} · ${esc(raceName(r.raceName))}"></button>`).join('')}
    </div>
    <div class="season-bar__legend">
      <span><b>${done}</b> / ${races.length} manches disputées</span>
      ${next ? `<button type="button" class="link-more" data-goto="${esc(next.round)}">Prochaine course : ${esc(raceName(next.raceName))} ↓</button>` : `<span>${done === races.length ? 'Saison terminée' : ''}</span>`}
    </div>
  </div>`;
}

// Défilement doux jusqu'à la course choisie, qui s'illumine brièvement.
export function mount(el) {
  const onClick = (e) => {
    const btn = e.target.closest('[data-goto]');
    if (!btn) return;
    const row = el.querySelector(`.race[href="#/course/${CSS.escape(btn.dataset.goto)}"]`);
    if (!row) return;
    const smooth = document.documentElement.classList.contains('motion');
    row.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    row.classList.remove('is-target');
    void row.offsetWidth; // relance l'illumination si on clique deux fois
    row.classList.add('is-target');
    row.addEventListener('animationend', () => row.classList.remove('is-target'), { once: true });
  };
  el.addEventListener('click', onClick);
  return () => el.removeEventListener('click', onClick);
}

export async function render() {
  const [races, wins, rv] = await Promise.all([api.schedule(), api.winners().catch(() => []), api.siteFile('reveals.json')]);
  const byRound = Object.fromEntries(wins.map((r) => [r.round, r]));
  const live = currentSession(races);
  const next = nextRace(races);
  const season = races[0]?.season || api.getSeason();
  const done = races.filter((r) => isDone(r)).length;
  const upcoming = String(Number(season) + 1);

  return `${pageHead(`Saison ${season}`, `${races.length} courses au programme, ${done} déjà disputée${done > 1 ? 's' : ''}. Horaires à l'heure de ton appareil.`)}
    <div class="wrap">
      ${seasonBar(races, done, next)}
      ${api.isLatest() ? reveals(rv?.[upcoming], `À venir : présentations ${upcoming}`) : ''}
      ${reveals(rv?.[season], `Présentations des livrées ${season}`)}
      ${!rv?.[season] ? '<p class="note" style="margin-top:20px">Les dates de présentation des livrées ne sont pas enregistrées pour cette saison.</p>' : ''}
      <section class="section">
        ${sectionHead('Les Grands Prix')}
        <div class="race-list">
          ${races.map((r) => raceItem(r, {
            state: isDone(r) ? 'done' : r === next ? 'next' : '',
            winner: byRound[r.round],
            live: live?.race.round === r.round,
          })).join('')}
        </div>
      </section>
    </div>`;
}
