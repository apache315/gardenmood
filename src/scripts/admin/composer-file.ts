// "Carica File" tab: pick, drop or paste an image; it is compressed in the
// browser, uploaded to the bucket, then published. If the post cannot be
// saved, the uploaded object is removed so no orphan stays behind.

import { createPost, removeUploadedImage, uploadImage } from '../../lib/admin-api';
import { compressImage, isSupportedImageFile } from '../../lib/image';
import { latestOnly } from '../../lib/latest';
import type { Category } from '../../lib/types';
import { runAction, userMessage, type ConsoleContext } from './context';
import { must } from './dom';
import { selectTab } from './tabs';
import { showToast } from './toast';

export function initFileComposer(ctx: ConsoleContext): void {
  const panel = must<HTMLElement>('#panel-file');
  const dropzone = must<HTMLElement>('[data-dropzone]', panel);
  const fileInput = must<HTMLInputElement>('#file-input', panel);
  const pick = must<HTMLButtonElement>('[data-file-pick]', panel);
  const preview = must<HTMLImageElement>('[data-file-preview]', panel);
  const status = must<HTMLElement>('[data-file-status]', panel);
  const title = must<HTMLInputElement>('#file-title', panel);
  const category = must<HTMLSelectElement>('#file-category', panel);
  const subtitle = must<HTMLInputElement>('#file-subtitle', panel);
  const extra = must<HTMLInputElement>('#file-extra', panel);
  const note = must<HTMLTextAreaElement>('#file-note', panel);
  const pin = must<HTMLInputElement>('[data-pin]', panel);
  const publish = must<HTMLButtonElement>('[data-publish]', panel);
  const consoleView = must<HTMLElement>('[data-view="console"]');

  // A slow earlier image must not replace one chosen after it.
  const latest = latestOnly();
  let image: Blob | null = null;
  let previewUrl: string | null = null;

  function setImage(blob: Blob | null): void {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    image = blob;
    previewUrl = blob ? URL.createObjectURL(blob) : null;
    if (previewUrl) preview.src = previewUrl;
    else preview.removeAttribute('src');
    preview.hidden = !previewUrl;
  }

  async function handleFile(file: File): Promise<void> {
    const ticket = latest.next();
    status.textContent = 'Preparo l’immagine…';
    try {
      const blob = await compressImage(file);
      if (!latest.isCurrent(ticket)) return;
      setImage(blob);
      status.textContent = 'Immagine pronta';
    } catch (error) {
      if (!latest.isCurrent(ticket)) return;
      setImage(null);
      status.textContent = '';
      showToast(userMessage(error, 'Formato non supportato'));
    }
  }

  function firstImage(files: FileList | null | undefined): File | null {
    return Array.from(files ?? []).find(isSupportedImageFile) ?? null;
  }

  pick.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void handleFile(file);
    fileInput.value = '';
  });

  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.setAttribute('data-over', '');
  });
  dropzone.addEventListener('dragleave', () => dropzone.removeAttribute('data-over'));
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.removeAttribute('data-over');
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });

  // Cmd/Ctrl+V of an image anywhere while the console is shown. Text pastes
  // (e.g. into the link field) are left alone.
  document.addEventListener('paste', (event) => {
    if (consoleView.hidden) return;
    const file = firstImage(event.clipboardData?.files);
    if (!file) return;
    event.preventDefault();
    selectTab('file');
    void handleFile(file);
  });

  publish.addEventListener('click', () => {
    const blob = image;
    if (!blob) {
      showToast('Scegli prima un’immagine');
      return;
    }
    if (!title.value.trim() && !note.value.trim()) {
      showToast('Titolo o testo richiesto');
      title.focus();
      return;
    }
    void runAction(
      ctx,
      publish,
      async () => {
        const imageUrl = await uploadImage(ctx.db, blob, new Date());
        try {
          await createPost(
            ctx.db,
            {
              category: category.value as Category,
              title: title.value,
              subtitle: subtitle.value,
              extra: extra.value,
              note: note.value,
              url: null,
              spotifyEmbedUrl: null,
              youtubeId: null,
              domain: null,
              imageUrl,
              pinned: pin.checked,
            },
            new Date(),
          );
        } catch (error) {
          await removeUploadedImage(ctx.db, imageUrl);
          throw error;
        }
        for (const el of [title, subtitle, extra, note]) el.value = '';
        category.value = 'arte';
        pin.checked = false;
        status.textContent = '';
        latest.invalidate();
        setImage(null);
      },
      'Pubblicato',
      'Non riesco a pubblicare, riprova',
    );
  });
}
