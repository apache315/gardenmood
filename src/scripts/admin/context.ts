import { SessionExpiredError, type AdminClient } from '../../lib/admin-api';
import { showToast } from './toast';

/** What every part of the console needs, wired once in admin.ts. */
export interface ConsoleContext {
  db: AdminClient;
  getAccessToken(): Promise<string | null>;
  /** Back to the login view; draft fields stay in the DOM untouched. */
  expireSession(): void;
  refreshList(): Promise<void>;
}

// Messages from our own validation are already Italian and safe to show.
// Anything else (network, database) gets a generic line, never the raw text.
const USER_MESSAGES = new Set([
  'Titolo o testo richiesto',
  'Formato non supportato',
  'Immagine troppo grande',
  'Categoria non valida',
  'Operazione non riuscita: accesso non valido o non permesso',
]);

export function userMessage(error: unknown, fallback: string): string {
  return error instanceof Error && USER_MESSAGES.has(error.message) ? error.message : fallback;
}

/**
 * Runs a write with its button disabled (no double submit), then announces
 * the result. An expired session sends the owner back to login.
 * Returns true on success.
 */
export async function runAction(
  ctx: ConsoleContext,
  button: HTMLButtonElement,
  task: () => Promise<void>,
  success: string,
  failure: string,
): Promise<boolean> {
  if (button.disabled) return false;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    await task();
    showToast(success);
    void ctx.refreshList();
    return true;
  } catch (error) {
    if (error instanceof SessionExpiredError) ctx.expireSession();
    else showToast(userMessage(error, failure));
    return false;
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}
