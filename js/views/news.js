// Actualités : transferts, écuries, règlement, calendrier, courses. Chaque carte ouvre l'article sur le site d'origine.
import * as api from '../api.js';
import { esc, fmtFull } from '../fmt.js';
import { pageHead, empty } from '../ui.js';

export const title = () => 'Actualités';

const day = (s) => new Date(`${s}T12:00:00`);
const plural = (n) => `${n} actualité${n > 1 ? 's' : ''}`;

// Pas de couleur par thème : sur ce site, une couleur désigne toujours une écurie.
// Le lien du titre couvre toute la carte : un clic n'importe où ouvre l'article dans un nouvel onglet.
export function newsCard(n) {
  return `<article class="news" data-cat="${esc(n.cat)}">
    <div class="news__meta"><span class="chip">${esc(n.cat)}</span><time datetime="${esc(n.date)}">${esc(n.approx || fmtFull(day(n.date)))}</time></div>
    <h3><a class="news__link" href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}<span class="sr-only"> (${esc(n.source)}, nouvel onglet)</span></a></h3>
    <p>${esc(n.text)}</p>
    <span class="news__src" aria-hidden="true">Lire sur ${esc(n.source)} <span class="news__arrow">↗</span></span>
  </article>`;
}

export async function render() {
  const data = await api.siteFile('news.json');
  const items = (data?.items || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const cats = [...new Set(items.map((n) => n.cat))];
  const count = (c) => items.filter((n) => n.cat === c).length;
  return `${pageHead('Actualités', data ? `Transferts, écuries, règlement et calendrier. Mis à jour le ${fmtFull(day(data.updated))}.` : '')}
  <div class="wrap section">
    <div class="news-bar">
      <div class="tabs" role="toolbar" aria-label="Filtrer par thème">
        <button data-cat="" aria-selected="true"><span>Tout <small>${items.length}</small></span></button>
        ${cats.map((c) => `<button data-cat="${esc(c)}" aria-selected="false"><span>${esc(c)} <small>${count(c)}</small></span></button>`).join('')}
      </div>
      <p class="news-count" aria-live="polite">${plural(items.length)}</p>
    </div>
    <div class="news-list">${items.map(newsCard).join('') || empty('Aucune actualité pour le moment.')}</div>
    <p class="note">Les actualités sont rassemblées automatiquement plusieurs fois par jour à partir de Motorsport.com et d'autres sites spécialisés. Cliquez sur une actualité pour lire l'article complet sur le site d'origine.</p>
  </div>`;
}

// Filtre par thème : les cartes affichées s'effacent, puis les nouvelles arrivent en cascade.
export function mount(el) {
  const list = el.querySelector('.news-list');
  const counter = el.querySelector('.news-count');
  let timer = 0;

  const apply = (cat) => {
    let i = 0;
    for (const a of el.querySelectorAll('.news')) {
      a.hidden = Boolean(cat) && a.dataset.cat !== cat;
      a.classList.remove('news--enter');
      if (a.hidden) continue;
      a.style.setProperty('--i', String(Math.min(i++, 11)));
    }
    counter.textContent = plural(i);
    if (!document.documentElement.classList.contains('motion')) return;
    void list.offsetWidth; // relance l'animation d'entrée
    for (const a of list.querySelectorAll('.news:not([hidden])')) a.classList.add('news--enter');
  };

  const onClick = (e) => {
    const btn = e.target.closest('button[data-cat]');
    if (!btn || btn.getAttribute('aria-selected') === 'true') return;
    for (const b of el.querySelectorAll('button[data-cat]')) b.setAttribute('aria-selected', String(b === btn));
    clearTimeout(timer);
    if (!document.documentElement.classList.contains('motion')) { apply(btn.dataset.cat); return; }
    list.classList.add('is-leaving');
    timer = setTimeout(() => { list.classList.remove('is-leaving'); apply(btn.dataset.cat); }, 160);
  };
  el.addEventListener('click', onClick);
  return () => { clearTimeout(timer); el.removeEventListener('click', onClick); };
}
