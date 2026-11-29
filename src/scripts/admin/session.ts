// Login / logout and switching between the login view and the console.
// Draft fields live inside the console view and are only hidden, never
// cleared, when the session ends. Never log or display tokens or passwords.

import type { createBrowserClient } from '../../lib/supabase';
import { must } from './dom';
import { showToast } from './toast';

type Client = ReturnType<typeof createBrowserClient>;

const CONFIG_MISSING = 'Configurazione mancante: imposta le variabili Supabase';

export interface Session {
  getAccessToken(): Promise<string | null>;
  expire(): void;
}

function views() {
  return {
    loading: must<HTMLElement>('[data-view="loading"]'),
    login: must<HTMLElement>('[data-view="login"]'),
    console: must<HTMLElement>('[data-view="console"]'),
    logout: must<HTMLButtonElement>('[data-logout]'),
  };
}

function showLogin(focus: boolean): void {
  const v = views();
  v.loading.hidden = true;
  v.console.hidden = true;
  v.logout.hidden = true;
  v.login.hidden = false;
  if (focus) must<HTMLInputElement>('#login-email').focus();
}

/** Shows the console; true if it was not already showing. */
function showConsole(): boolean {
  const v = views();
  const wasHidden = v.console.hidden !== false;
  v.loading.hidden = true;
  v.login.hidden = true;
  v.console.hidden = false;
  v.logout.hidden = false;
  return wasHidden;
}

function setLoginError(text: string): void {
  must<HTMLElement>('[data-login-error]').textContent = text;
}

/** For a broken build/config: login stays visible and explains why it cannot work. */
export function initMissingConfig(): void {
  showLogin(false);
  setLoginError(CONFIG_MISSING);
  must<HTMLFormElement>('[data-login-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    setLoginError(CONFIG_MISSING);
  });
}

export function initSession(client: Client, onConsoleShown: () => void): Session {
  const form = must<HTMLFormElement>('[data-login-form]');
  const email = must<HTMLInputElement>('#login-email');
  const password = must<HTMLInputElement>('#login-password');
  const submit = must<HTMLButtonElement>('button[type="submit"]', form);
  const logout = must<HTMLButtonElement>('[data-logout]');

  function apply(hasSession: boolean): void {
    if (hasSession) {
      if (showConsole()) onConsoleShown();
    } else {
      showLogin(false);
    }
  }

  // Covers the initial session, sign-in, refresh, expiry and sign-out.
  // Deferred: supabase-js must not be called back from inside this callback.
  client.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => apply(Boolean(session)), 0);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    setLoginError('');
    try {
      const { error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
      if (error) {
        // Offline / unreachable is not a credentials problem; otherwise never say which field was wrong.
        setLoginError(error.name === 'AuthRetryableFetchError' ? 'Connessione non riuscita, riprova' : 'Credenziali non valide');
        return;
      }
      password.value = '';
      apply(true);
      must<HTMLElement>('#composer-title').focus();
    } catch {
      setLoginError('Connessione non riuscita, riprova');
    } finally {
      submit.disabled = false;
    }
  });

  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      const { error } = await client.auth.signOut();
      // If the server could not be reached, still forget the session on this device.
      if (error) await client.auth.signOut({ scope: 'local' });
    } catch {
      /* the local session is removed before the network call */
    } finally {
      logout.disabled = false;
      showLogin(true);
    }
  });

  return {
    async getAccessToken() {
      const { data } = await client.auth.getSession();
      return data.session?.access_token ?? null;
    },
    expire() {
      showToast('Accesso scaduto, rientra');
      showLogin(true);
      void client.auth.signOut({ scope: 'local' }).catch(() => {});
    },
  };
}
