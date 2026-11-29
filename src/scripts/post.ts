// Progressive enhancement for the post page: reveals the share button.
// Without JS the button stays hidden and the page is still complete.

const button = document.querySelector<HTMLButtonElement>('[data-share]');
const toast = document.getElementById('toast');
const toastText = toast?.querySelector<HTMLElement>('[data-toast-text]');

const SHOW_MS = 2400;
const FADE_MS = 350;
let hideTimer: number | undefined;
let clearTimer: number | undefined;

// The text is written into the polite live region (announced by screen
// readers), faded in, then faded out and emptied so the same message can be
// announced again next time.
function showToast(text: string): void {
  if (!toast || !toastText) return;
  window.clearTimeout(hideTimer);
  window.clearTimeout(clearTimer);
  toastText.textContent = text;
  toast.setAttribute('data-open', '');
  hideTimer = window.setTimeout(() => {
    toast.removeAttribute('data-open');
    clearTimer = window.setTimeout(() => (toastText.textContent = ''), FADE_MS);
  }, SHOW_MS);
}

async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    showToast('Link copiato');
  } catch {
    showToast('Copia il link dalla barra');
  }
}

// While the native sheet is open a second tap must do nothing: calling
// navigator.share again throws InvalidStateError, which would fall through
// to the copy path and announce "Link copiato" over the open sheet.
let sharing = false;

async function share(title: string, url: string): Promise<void> {
  if (sharing) return;
  if (typeof navigator.share === 'function') {
    sharing = true;
    try {
      await navigator.share({ title, url });
      return;
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === 'AbortError') return;
    } finally {
      sharing = false;
    }
  }
  await copyLink(url);
}

if (button) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const url = button.dataset.shareUrl ?? location.href;
    void share(button.dataset.shareTitle ?? document.title, url);
  });
}
