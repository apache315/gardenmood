// Writes into the layout's polite live region (#toast, role="status").

const SHOW_MS = 2600;
const FADE_MS = 350;
let hideTimer: number | undefined;
let clearTimer: number | undefined;

export function showToast(text: string): void {
  const toast = document.getElementById('toast');
  const toastText = toast?.querySelector<HTMLElement>('[data-toast-text]');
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
