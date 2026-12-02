// Progressive enhancement for the home feed: reveals the search box and
// hides already-rendered cards that do not match, and drives the mini-player.
// Without JS the server HTML is complete; search and play stay hidden.

import { buildIframe, readEmbed } from './embed-iframe';

const box = document.querySelector<HTMLElement>('[data-search]');
const input = box?.querySelector<HTMLInputElement>('input');
const cards = Array.from(document.querySelectorAll<HTMLElement>('article[data-search-text]'));
const featured = document.querySelector<HTMLElement>('[data-featured]');
const empty = document.querySelector<HTMLElement>('[data-search-empty]');
const more = document.querySelector<HTMLElement>('[data-more-posts]');
// Cards past the first screenful stay hidden until "Mostra altri" or a search.
let expanded = false;

function applySearch(raw: string): void {
  const query = raw.trim().toLowerCase();
  let visible = 0;
  for (const card of cards) {
    const match = !query || (card.dataset.searchText ?? '').includes(query);
    const later = card.hasAttribute('data-extra') && !expanded && !query;
    card.hidden = !match || later;
    if (!card.hidden) visible++;
  }
  if (more) more.parentElement!.hidden = expanded || Boolean(query);
  if (featured) featured.hidden = Boolean(featured.querySelector('article')?.hidden);
  if (empty) empty.hidden = visible > 0;
}

more?.addEventListener('click', (event) => {
  event.preventDefault();
  expanded = true;
  applySearch(input?.value ?? '');
});

if (box && input && cards.length > 0) {
  box.hidden = false;
  input.addEventListener('input', () => applySearch(input.value));
  // Browsers may restore a previous query on back navigation.
  if (input.value) applySearch(input.value);
}

// --- Mini-player -------------------------------------------------------------
// Play buttons are rendered hidden: with JS off they would do nothing. They
// live next to the card's title link (never inside it), so a press cannot
// navigate to the post page.

const BAR_MAX_HEIGHT = 152;
const bar = document.querySelector<HTMLElement>('[data-mini-player]');
const slot = bar?.querySelector<HTMLElement>('[data-player-slot]');
const closeButton = bar?.querySelector<HTMLButtonElement>('[data-player-close]');
const playButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-play]'));
let playing: HTMLButtonElement | null = null;

const barObserver = new ResizeObserver(() => padBody());

// Keeps the last card from hiding behind the bar while it is open.
function padBody(): void {
  document.body.style.paddingBottom = bar ? `${bar.offsetHeight}px` : '';
}

function setPlaying(button: HTMLButtonElement | null): void {
  if (playing) {
    playing.setAttribute('aria-pressed', 'false');
    playing.closest('article')?.classList.remove('ring-2', 'ring-accent/60');
  }
  playing = button;
  if (button) {
    button.setAttribute('aria-pressed', 'true');
    button.closest('article')?.classList.add('ring-2', 'ring-accent/60');
  }
}

function openPlayer(button: HTMLButtonElement): void {
  const embed = readEmbed(button);
  if (!bar || !slot || !embed) return;

  const title = button.dataset.postTitle ?? '';
  const iframe = buildIframe(embed, title, Math.min(embed.height, BAR_MAX_HEIGHT));
  if (embed.kind === 'youtube') {
    // Keep 16:9 at the bar height; never wider than the bar.
    iframe.removeAttribute('width');
    iframe.style.width = `${Math.round((BAR_MAX_HEIGHT * 16) / 9)}px`;
    iframe.style.maxWidth = '100%';
  }
  slot.replaceChildren(iframe);

  setPlaying(button);
  bar.removeAttribute('inert');
  bar.setAttribute('aria-hidden', 'false');
  bar.setAttribute('data-open', '');
  barObserver.observe(bar);
  padBody();
  // The bar is the last thing in the DOM: bring keyboard focus to it. The close
  // button, not the iframe: Esc keydowns do not leave a cross-origin iframe, so
  // from here Esc still works and Tab goes straight to the player.
  closeButton?.focus();
}

// Where focus goes when the bar closes: the card that opened it, or, if that
// card is hidden (e.g. filtered out by the search), the search box, else <main>.
function focusAfterClose(opener: HTMLButtonElement | null): void {
  if (opener && opener.offsetParent !== null) return opener.focus();
  if (input && box && !box.hidden) return input.focus();
  const main = document.querySelector<HTMLElement>('main');
  if (main) {
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
  }
}

function closePlayer(): void {
  if (!bar || !slot || !bar.hasAttribute('data-open')) return;
  const opener = playing;
  // Do not leave focus inside a bar that is about to become inert.
  const refocus = bar.contains(document.activeElement);
  slot.replaceChildren();
  barObserver.disconnect();
  bar.removeAttribute('data-open');
  bar.setAttribute('aria-hidden', 'true');
  bar.setAttribute('inert', '');
  document.body.style.paddingBottom = '';
  setPlaying(null);
  if (refocus) focusAfterClose(opener);
}

if (bar && slot && closeButton && playButtons.length > 0) {
  for (const button of playButtons) button.hidden = false;

  document.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-play]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (button === playing) closePlayer();
    else openPlayer(button);
  });
  closeButton.addEventListener('click', closePlayer);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePlayer();
  });
}
