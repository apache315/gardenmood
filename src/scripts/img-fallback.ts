// External covers (Spotify, Letterboxd, Goodreads...) can disappear. When one
// fails, show the generated cover instead of a broken-image box. Images carry
// data-fallback="<data URI>", or "hide" to drop the image and its frame.

function fallBack(img: HTMLImageElement): void {
  const fallback = img.dataset.fallback;
  if (!fallback) return;
  img.removeAttribute('data-fallback'); // only once: never loop if the fallback fails too
  if (fallback === 'hide') {
    (img.closest<HTMLElement>('[data-image-frame]') ?? img).hidden = true;
    return;
  }
  img.src = fallback;
}

// 'error' does not bubble: listen in the capture phase.
document.addEventListener(
  'error',
  (event) => {
    if (event.target instanceof HTMLImageElement) fallBack(event.target);
  },
  true,
);

// Images that already failed before this script ran.
for (const img of Array.from(document.images)) {
  if (img.complete && img.naturalWidth === 0) fallBack(img);
}
