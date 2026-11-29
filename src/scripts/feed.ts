// Progressive enhancement for the home feed: reveals the search box and
// hides already-rendered cards that do not match. Without JS the server
// HTML is complete and the search box simply stays hidden.

const box = document.querySelector<HTMLElement>('[data-search]');
const input = box?.querySelector<HTMLInputElement>('input');
const cards = Array.from(document.querySelectorAll<HTMLElement>('article[data-search-text]'));
const featured = document.querySelector<HTMLElement>('[data-featured]');
const empty = document.querySelector<HTMLElement>('[data-search-empty]');

function applySearch(raw: string): void {
  const query = raw.trim().toLowerCase();
  let visible = 0;
  for (const card of cards) {
    const match = !query || (card.dataset.searchText ?? '').includes(query);
    card.hidden = !match;
    if (match) visible++;
  }
  if (featured) featured.hidden = Boolean(featured.querySelector('article')?.hidden);
  if (empty) empty.hidden = visible > 0;
}

if (box && input && cards.length > 0) {
  box.hidden = false;
  input.addEventListener('input', () => applySearch(input.value));
  // Browsers may restore a previous query on back navigation.
  if (input.value) applySearch(input.value);
}
