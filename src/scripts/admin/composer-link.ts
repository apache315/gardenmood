// "Incolla Link" tab: paste a URL, get an editable preview from /api/unfurl,
// publish. If the preview fails the fields stay usable and publishing works.
// Unfurl data is external: it only ever goes into input values and img.src.

import { createPost } from '../../lib/admin-api';
import { extractSpotify, extractYouTubeId, isValidUrl } from '../../lib/links';
import type { Category, UnfurlResult } from '../../lib/types';
import { runAction, type ConsoleContext } from './context';
import { latestOnly } from '../../lib/latest';
import { must } from './dom';
import { showToast } from './toast';
import { fetchUnfurl } from './unfurl-client';

const DEBOUNCE_MS = 300;
const LINK_CATEGORIES: readonly Category[] = ['musica', 'film', 'articoli', 'arte', 'libri'];

export function initLinkComposer(ctx: ConsoleContext): void {
  const panel = must<HTMLElement>('#panel-link');
  const urlInput = must<HTMLInputElement>('#link-url', panel);
  const pasteButton = must<HTMLButtonElement>('[data-link-paste]', panel);
  const status = must<HTMLElement>('[data-link-status]', panel);
  const details = must<HTMLElement>('[data-link-details]', panel);
  const thumb = must<HTMLImageElement>('[data-link-thumb]', panel);
  const title = must<HTMLInputElement>('#link-title', panel);
  const category = must<HTMLSelectElement>('#link-category', panel);
  const subtitle = must<HTMLInputElement>('#link-subtitle', panel);
  const extra = must<HTMLInputElement>('#link-extra', panel);
  const note = must<HTMLTextAreaElement>('#link-note', panel);
  const pin = must<HTMLInputElement>('[data-pin]', panel);
  const clear = must<HTMLButtonElement>('[data-link-clear]', panel);
  const publish = must<HTMLButtonElement>('[data-publish]', panel);

  let timer: number | undefined;
  // Each analysis takes a ticket; an answer for an older URL is dropped.
  const latest = latestOnly();
  // Text fields filled from a preview and not edited since: a new link clears
  // them, so an article whose preview fails never inherits the old title.
  const autoText = [title, subtitle, extra];
  const autoFilled = new Set<HTMLInputElement>();
  for (const field of autoText) field.addEventListener('input', () => autoFilled.delete(field));
  let preview: { forUrl: string; result: UnfurlResult } | null = null;

  function setThumb(src: string | null): void {
    if (src && src.startsWith('https://')) {
      thumb.src = src;
      thumb.hidden = false;
    } else {
      thumb.removeAttribute('src');
      thumb.hidden = true;
    }
  }

  function fillText(field: HTMLInputElement, value: string): void {
    // Never overwrite what the owner typed.
    if (!value || (field.value.trim() && !autoFilled.has(field))) return;
    field.value = value;
    autoFilled.add(field);
  }

  function clearAutoFilled(): void {
    for (const field of autoFilled) field.value = '';
    autoFilled.clear();
  }

  function fill(result: UnfurlResult): void {
    fillText(title, result.title);
    fillText(subtitle, result.subtitle);
    fillText(extra, result.extra);
    if (LINK_CATEGORIES.includes(result.suggestedCategory)) category.value = result.suggestedCategory;
    setThumb(result.imageUrl);
  }

  async function analyze(raw: string): Promise<void> {
    const url = raw.trim();
    const id = latest.next();
    if (preview?.forUrl !== url) clearAutoFilled();
    preview = null;
    setThumb(null);
    if (!url) {
      status.textContent = '';
      return;
    }
    if (!isValidUrl(url)) {
      status.textContent = 'Link non valido';
      return;
    }
    status.textContent = 'Leggo il link…';
    const token = await ctx.getAccessToken();
    if (!latest.isCurrent(id)) return;
    if (!token) {
      status.textContent = '';
      ctx.expireSession();
      return;
    }
    const outcome = await fetchUnfurl(url, token);
    if (!latest.isCurrent(id)) return;
    if (outcome.ok) {
      preview = { forUrl: url, result: outcome.result };
      fill(outcome.result);
      status.textContent = 'Anteprima pronta: controlla e pubblica';
    } else if (outcome.reason === 'unauthorized') {
      status.textContent = '';
      ctx.expireSession();
    } else if (outcome.reason === 'invalid') {
      status.textContent = 'Link non valido';
    } else {
      status.textContent = 'Anteprima non disponibile: compila a mano';
    }
  }

  function onUrlChanged(): void {
    details.hidden = urlInput.value.trim() === '';
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void analyze(urlInput.value), DEBOUNCE_MS);
  }

  function reset(): void {
    window.clearTimeout(timer);
    latest.invalidate();
    preview = null;
    autoFilled.clear();
    for (const el of [urlInput, title, subtitle, extra, note]) el.value = '';
    category.value = 'musica';
    pin.checked = false;
    setThumb(null);
    status.textContent = '';
    details.hidden = true;
  }

  urlInput.addEventListener('input', onUrlChanged);

  pasteButton.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error('empty clipboard');
      urlInput.value = text.trim();
      onUrlChanged();
    } catch {
      urlInput.focus();
      showToast('Premi Ctrl+V / Cmd+V nel campo link');
    }
  });

  clear.addEventListener('click', () => {
    reset();
    urlInput.focus();
  });

  publish.addEventListener('click', () => {
    const url = urlInput.value.trim();
    if (!isValidUrl(url)) {
      showToast('Incolla prima un link valido');
      urlInput.focus();
      return;
    }
    // Preview data is used only if it belongs to the URL being published.
    const r = preview?.forUrl === url ? preview.result : null;
    void runAction(
      ctx,
      publish,
      async () => {
        await createPost(
          ctx.db,
          {
            category: category.value as Category,
            title: title.value,
            subtitle: subtitle.value,
            extra: extra.value,
            note: note.value,
            url,
            spotifyEmbedUrl: r?.spotifyEmbedUrl ?? extractSpotify(url)?.embedUrl ?? null,
            youtubeId: r?.youtubeId ?? extractYouTubeId(url),
            domain: r?.domain || null,
            imageUrl: r?.imageUrl ?? null,
            pinned: pin.checked,
          },
          new Date(),
        );
        reset();
      },
      'Pubblicato',
      'Non riesco a pubblicare, riprova',
    );
  });
}
