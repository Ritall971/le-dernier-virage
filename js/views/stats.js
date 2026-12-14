// Statistiques de la saison choisie : victoires, poles, podiums, meilleurs tours, abandons,
// évolution du championnat, duels entre coéquipiers en qualifications, places gagnées.
import * as api from '../api.js';
import { esc, raceName } from '../fmt.js';
import { teamColor } from '../teams.js';
import { pageHead, sectionHead, empty } from '../ui.js';

export const title = () => `Statistiques ${api.getSeason()}`;

const classified = (r) => /^\d+$/.test(r.positionText);

function count(list, keyFn) {
  const m = new Map();
  for (const x of list) {
    const k = keyFn(x);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}

// Barres horizontales en HTML (une ligne par pilote ou écurie).
// Au plus 8 lignes : les blocs voisins gardent des hauteurs proches dans la grille.
function bars(all) {
  if (!all.length) return empty('Rien à afficher pour cette saison.');
  const rows = all.slice(0, 8);
  const top = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return `<div class="bars">${rows.map((r) => `
    <a class="bar" href="${r.href}" style="--c:${r.color}">
      <span class="bar__name">${esc(r.name)}</span>
      <span class="bar__track"><i style="width:${Math.max(2, (Math.abs(r.value) / top) * 100).toFixed(1)}%"></i></span>
      <b>${esc(r.label ?? r.value)}</b>
    </a>`).join('')}</div>`;
}

export async function render() {
  const season = api.getSeason();
  const d = await api.seasonData(season);
  const done = d.races.filter((r) => d.results[r.round]?.length);
  if (!done.length) return `${pageHead(`Statistiques ${season}`)}<div class="wrap section">${empty('Aucune course disputée pour le moment.')}</div>`;

  const all = done.flatMap((r) => d.results[r.round]);
  // Écurie de référence d'un pilote = celle de sa dernière course.
  const teamOf = {};
  for (const r of all) teamOf[r.Driver.driverId] = r.Constructor;
  const drvName = (id) => d.drv[id]?.familyName || id;
  const drvRow = ([id, value]) => ({ name: drvName(id), value, href: `#/pilotes/${id}`, color: teamColor(teamOf[id]?.constructorId) });
  const conRow = ([id, value]) => ({ name: d.con[id]?.name || id, value, href: `#/ecuries/${id}`, color: teamColor(id) });

  const wins = count(all.filter((r) => r.position === '1'), (r) => r.Driver.driverId);
  const podiums = count(all.filter((r) => Number(r.position) <= 3), (r) => r.Driver.driverId);
  const poles = count(done.map((r) => d.quali[r.round]?.[0]).filter(Boolean), (r) => r.Driver.driverId);
  const fastest = count(all.filter((r) => r.FastestLap?.rank === '1'), (r) => r.Driver.driverId);
  const dnfs = count(all.filter((r) => !classified(r)), (r) => r.Constructor.constructorId);
  const teamWins = count(all.filter((r) => r.position === '1'), (r) => r.Constructor.constructorId);

  // Places gagnées en moyenne entre la grille et l'arrivée (pilotes classés, partis de la grille).
  const gains = new Map();
  for (const r of all) {
    if (!classified(r) || r.grid === '0') continue;
    const g = gains.get(r.Driver.driverId) || { sum: 0, n: 0 };
    g.sum += Number(r.grid) - Number(r.position); g.n += 1;
    gains.set(r.Driver.driverId, g);
  }
  const avgGain = [...gains].filter(([, g]) => g.n >= Math.min(5, done.length)).map(([id, g]) => [id, g.sum / g.n]).sort((a, b) => b[1] - a[1]);

  // Duels en qualifications : qui part devant son coéquipier.
  const duels = new Map();
  for (const r of done) {
    const byTeam = {};
    for (const x of d.quali[r.round] || []) (byTeam[x.Constructor.constructorId] ??= []).push(x);
    for (const [team, pair] of Object.entries(byTeam)) {
      if (pair.length !== 2) continue;
      const [a, b] = [...pair].sort((x, y) => Number(x.position) - Number(y.position));
      const key = `${team}|${[a.Driver.driverId, b.Driver.driverId].sort().join('|')}`;
      const duel = duels.get(key) || { team, score: {} };
      duel.score[a.Driver.driverId] = (duel.score[a.Driver.driverId] || 0) + 1;
      duel.score[b.Driver.driverId] ??= 0;
      duels.set(key, duel);
    }
  }
  const order = (d.cs?.ConstructorStandings || []).map((s) => s.Constructor.constructorId);
  const duelList = [...duels.values()]
    .filter((x) => Object.values(x.score).reduce((n, v) => n + v, 0) >= 3)
    .sort((a, b) => order.indexOf(a.team) - order.indexOf(b.team));

  // Évolution du championnat : points cumulés (course + sprint) des 6 premiers.
  const top = (d.ds?.DriverStandings || []).slice(0, 6).map((s) => s.Driver.driverId);
  const seen = new Set();
  const series = top.map((id) => {
    const col = teamColor(teamOf[id]?.constructorId);
    const dash = seen.has(col); seen.add(col);
    let sum = 0;
    return { id, dash, name: drvName(id), color: col, values: done.map((r) => {
      for (const x of [...(d.results[r.round] || []), ...(d.sprint[r.round] || [])]) if (x.Driver.driverId === id) sum += Number(x.points);
      return sum;
    }) };
  });

  const totalDnf = all.filter((r) => !classified(r)).length;
  const sprints = done.filter((r) => d.sprint[r.round]?.length).length;
  const champ = d.ds?.DriverStandings?.[0];

  return `${pageHead(`Statistiques ${season}`, `Calculées sur ${done.length} Grand${done.length > 1 ? 's' : ''} Prix${sprints ? ` et ${sprints} sprint${sprints > 1 ? 's' : ''}` : ''}.`)}
  <div class="wrap">
    <section class="section">
      <div class="stats">
        <div class="stat" style="--c:${teamColor(champ?.Constructors.at(-1)?.constructorId)}"><b>${esc(champ ? champ.Driver.familyName : '–')}</b><span>En tête du championnat, ${esc(champ?.points || 0)} pts</span></div>
        <div class="stat"><b>${wins.length}</b><span>Vainqueurs différents</span></div>
        <div class="stat"><b>${poles.length}</b><span>Poleman différents</span></div>
        <div class="stat"><b>${teamWins.length}</b><span>Écuries victorieuses</span></div>
        <div class="stat"><b>${totalDnf}</b><span>Abandons et non classés</span></div>
      </div>
    </section>

    <section class="section">
      ${sectionHead('Évolution du championnat')}
      <div class="chart">${lineChart(series, done)}<div class="lc-tip" aria-hidden="true"></div></div>
      <p class="note">Points cumulés après chaque manche, sprints compris. Survolez ou touchez le graphique (ou utilisez les flèches du clavier) pour lire le classement à chaque manche.</p>
    </section>

    <div class="stat-grid">
      <section class="section">${sectionHead('Victoires')}${bars(wins.map(drvRow))}</section>
      <section class="section">${sectionHead('Pole positions')}${bars(poles.map(drvRow))}</section>
      <section class="section">${sectionHead('Podiums')}${bars(podiums.slice(0, 12).map(drvRow))}</section>
      <section class="section">${sectionHead('Meilleurs tours en course')}${bars(fastest.map(drvRow))}</section>
      <section class="section">${sectionHead('Victoires par écurie')}${bars(teamWins.map(conRow))}</section>
      <section class="section">${sectionHead('Abandons par écurie')}${bars(dnfs.map(conRow))}</section>
      <section class="section">
        ${sectionHead('Places gagnées par course')}
        ${bars(avgGain.slice(0, 10).map(([id, v]) => ({ ...drvRow([id, v]), label: `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}` })))}
        <p class="note">Moyenne entre la place sur la grille et l'arrivée, courses terminées seulement.</p>
      </section>
      <section class="section">
        ${sectionHead('Duels en qualifications')}
        ${duelList.length ? `<div class="duels">${duelList.map((x) => {
          const [a, b] = Object.entries(x.score).sort((p, q) => q[1] - p[1]);
          const tot = a[1] + b[1];
          return `<div class="duel" style="--c:${teamColor(x.team)}">
            <div class="duel__names"><a href="#/pilotes/${esc(a[0])}">${esc(drvName(a[0]))}</a><span>${esc(d.con[x.team]?.name || x.team)}</span><a href="#/pilotes/${esc(b[0])}">${esc(drvName(b[0]))}</a></div>
            <div class="duel__bar"><i style="width:${(a[1] / tot * 100).toFixed(1)}%;--s:${(tot / 2 / Math.max(a[1], 1)).toFixed(3)}"></i></div>
            <div class="duel__score"><b>${a[1]}</b><b>${b[1]}</b></div>
          </div>`;
        }).join('')}</div>` : empty('Pas assez de qualifications.')}
        <p class="note">Nombre de qualifications où chaque pilote a devancé son coéquipier.</p>
      </section>
    </div>
  </div>`;
}

// Courbes de points cumulés, une par pilote, étiquetées en bout de ligne.
// Les courbes se dessinent de gauche à droite à l'apparition (masque qui s'élargit, compatible pointillés).
// Les positions de chaque point sont gardées dans data-lc pour le curseur de lecture (voir mount).
function lineChart(series, races) {
  const W = 760, H = 300, padL = 36, padR = 120, padT = 14, padB = 26;
  const max = Math.max(10, ...series.flatMap((s) => s.values));
  const top = Math.ceil(max / 50) * 50;
  const x = (i) => padL + (races.length > 1 ? i / (races.length - 1) : 0) * (W - padL - padR);
  const y = (v) => H - padB - (v / top) * (H - padB - padT);
  const ticks = [0, top / 2, top];
  // Étiquettes de fin écartées pour ne pas se chevaucher.
  const ends = series.map((s, i) => ({ s, i, y: y(s.values.at(-1)) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
  const step = Math.ceil(races.length / 12);
  const pts = (s) => s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const data = {
    w: W,
    x: races.map((_, i) => +x(i).toFixed(1)),
    y: series.map((s) => s.values.map((v) => +y(v).toFixed(1))),
    v: series.map((s) => s.values),
    n: series.map((s) => s.name),
    c: series.map((s) => s.color),
    r: races.map((r) => `Manche ${r.round} · ${raceName(r.raceName)}`),
  };
  return `<svg class="lc" viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="Évolution des points au championnat" data-lc="${esc(JSON.stringify(data))}">
    <defs><clipPath id="lc-clip"><rect class="lc-clip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
    ${ticks.map((t) => `<line x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}" stroke="#ffffff1a"/><text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('')}
    ${races.map((r, i) => (i % step === 0 || i === races.length - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(r.round)}</text>` : '')).join('')}
    <line class="lc-cur" x1="0" x2="0" y1="${padT}" y2="${H - padB}"/>
    <g clip-path="url(#lc-clip)">
      ${series.map((s, i) => `<polyline class="lc-line" data-i="${i}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="7 5"' : ''} points="${pts(s)}"/>`).join('')}
    </g>
    ${series.map((s, i) => `<circle class="lc-dot" data-i="${i}" r="4.5" cx="0" cy="0" fill="${s.color}"/>`).join('')}
    ${series.map((s, i) => `<polyline class="lc-hit" data-i="${i}" points="${pts(s)}"><title>${esc(s.name)}</title></polyline>`).join('')}
    ${ends.map(({ s, i, y: ly }) => `<text class="lbl lc-lbl" data-i="${i}" x="${W - padR + 8}" y="${ly + 4}" style="fill:${s.color}">${esc(s.name)} ${s.values.at(-1)}</text>`).join('')}
  </svg>`;
}

// Curseur de lecture (souris, doigt ou flèches du clavier) et mise en avant d'un pilote au survol.
export function mount(main) {
  const svg = main.querySelector('.lc');
  if (!svg) return;
  const chart = svg.closest('.chart');
  const tip = chart.querySelector('.lc-tip');
  const cur = svg.querySelector('.lc-cur');
  const dots = [...svg.querySelectorAll('.lc-dot')];
  const marked = [...svg.querySelectorAll('[data-i]')];
  const D = JSON.parse(svg.dataset.lc);
  let at = -1;
  let focus = null;

  const setFocus = (i) => {
    if (i === focus) return;
    focus = i;
    svg.classList.toggle('lc--focus', i != null);
    for (const el of marked) el.classList.toggle('on', el.dataset.i === i);
    for (const row of tip.querySelectorAll('[data-i]')) row.classList.toggle('on', row.dataset.i === i);
  };

  const show = (i) => {
    i = Math.max(0, Math.min(D.x.length - 1, i));
    if (i === at) return;
    at = i;
    chart.classList.add('lc-on');
    cur.style.transform = `translateX(${D.x[i]}px)`;
    dots.forEach((d, k) => { d.style.transform = `translate(${D.x[i]}px, ${D.y[k][i]}px)`; });
    const rows = D.n.map((n, k) => ({ k, n, v: D.v[k][i], g: D.v[k][i] - (i ? D.v[k][i - 1] : 0) })).sort((a, b) => b.v - a.v);
    tip.innerHTML = `<b>${esc(D.r[i])}</b>${rows.map((r) => `<div class="lc-tip__row${String(r.k) === focus ? ' on' : ''}" data-i="${r.k}" style="--c:${D.c[r.k]}"><i></i><span>${esc(r.n)}</span><em>${r.g ? `+${r.g}` : ''}</em><b>${r.v}</b></div>`).join('')}`;
    // La fiche suit le curseur et passe à gauche dans la seconde moitié du graphique.
    const box = svg.getBoundingClientRect();
    const host = chart.getBoundingClientRect();
    const px = box.left - host.left + (D.x[i] / D.w) * box.width;
    const left = px > host.width * 0.55;
    const tx = left ? px - tip.offsetWidth - 14 : px + 14;
    tip.style.transform = `translateX(${Math.max(4, Math.min(host.width - tip.offsetWidth - 4, tx))}px)`;
  };

  const hide = () => { at = -1; chart.classList.remove('lc-on'); };

  const nearest = (e) => {
    const box = svg.getBoundingClientRect();
    const ux = ((e.clientX - box.left) / box.width) * D.w;
    let best = 0;
    for (let i = 1; i < D.x.length; i++) if (Math.abs(D.x[i] - ux) < Math.abs(D.x[best] - ux)) best = i;
    return best;
  };

  const onMove = (e) => show(nearest(e));
  const onLeave = (e) => { if (e.pointerType === 'mouse') { hide(); setFocus(null); } };
  const onOver = (e) => setFocus(e.target.closest?.('.lc-hit, .lc-lbl')?.dataset.i ?? null);
  const onKey = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      show(at < 0 ? D.x.length - 1 : at + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === 'Escape') hide();
  };
  const onFocus = () => show(D.x.length - 1);
  // Au doigt, la fiche reste affichée jusqu'à un appui en dehors du graphique.
  const onDocDown = (e) => { if (!svg.contains(e.target)) { hide(); setFocus(null); } };

  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerdown', onMove);
  svg.addEventListener('pointerleave', onLeave);
  svg.addEventListener('pointerover', onOver);
  svg.addEventListener('keydown', onKey);
  svg.addEventListener('focus', onFocus);
  svg.addEventListener('blur', hide);
  document.addEventListener('pointerdown', onDocDown);
  return () => document.removeEventListener('pointerdown', onDocDown);
}
