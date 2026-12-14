// Actualités : transferts, écuries, règlement, calendrier, courses. Sources liées sous chaque article.
import * as api from '../api.js';
import { esc, fmtFull } from '../fmt.js';
import { pageHead, empty } from '../ui.js';

export const title = () => 'Actualités';

const CAT_COLOR = { Transferts: '#ffc400', Écuries: '#27f4d2', Règlement: '#b04cff', Calendrier: '#64c4ff', Course: '#ff2a3c', Paddock: '#a19c95' };
const day = (s) => new Date(`${s}T12:00:00`);

export function newsCard(n) {
  return `<article class="news" data-cat="${esc(n.cat)}" style="--c:${CAT_COLOR[n.cat] || '#a19c95'}">
    <div class="news__meta"><span class="chip chip--team">${esc(n.cat)}</span><time datetime="${esc(n.date)}">${esc(n.approx || fmtFull(day(n.date)))}</time></div>
    <h3>${esc(n.title)}</h3>
    <p>${esc(n.text)}</p>
    <a class="news__src" href="${esc(n.url)}" target="_blank" rel="noopener">Source : ${esc(n.source)} ↗</a>
  </article>`;
}

export async function render() {
  const data = await api.siteFile('news.json');
  const items = (data?.items || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const cats = [...new Set(items.map((n) => n.cat))];
  return `${pageHead('Actualités', data ? `Transferts, écuries, règlement et calendrier. Mis à jour le ${fmtFull(day(data.updated))}.` : '')}
  <div class="wrap section">
    <div class="tabs" role="toolbar" aria-label="Filtrer par thème">
      <button data-cat="" aria-selected="true"><span>Tout</span></button>
      ${cats.map((c) => `<button data-cat="${esc(c)}" aria-selected="false"><span>${esc(c)}</span></button>`).join('')}
    </div>
    <div class="news-list">${items.map(newsCard).join('') || empty('Aucune actualité pour le moment.')}</div>
    <p class="note">Les actualités sont rassemblées automatiquement plusieurs fois par jour à partir de Motorsport.com. Chaque titre renvoie à l'article complet sur le site d'origine.</p>
  </div>`;
}

export function mount(el) {
  const onClick = (e) => {
    const btn = e.target.closest('button[data-cat]');
    if (!btn) return;
    for (const b of el.querySelectorAll('button[data-cat]')) b.setAttribute('aria-selected', String(b === btn));
    for (const a of el.querySelectorAll('.news')) a.hidden = Boolean(btn.dataset.cat) && a.dataset.cat !== btn.dataset.cat;
  };
  el.addEventListener('click', onClick);
  return () => el.removeEventListener('click', onClick);
}
