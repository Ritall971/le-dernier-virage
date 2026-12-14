// Calendrier de la saison : présentations des livrées, puis les courses avec le vainqueur de chacune.
import * as api from '../api.js';
import { esc, fmtDay } from '../fmt.js';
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
