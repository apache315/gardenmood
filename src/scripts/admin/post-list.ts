// The last 20 posts with open / pin / delete. Rows are built with
// createElement + textContent only: every value comes from the database.

import { SessionExpiredError, deletePost, listRecentPosts, setPinned } from '../../lib/admin-api';
import { formatPostDate } from '../../lib/dates';
import type { Post } from '../../lib/types';
import { runAction, type ConsoleContext } from './context';
import { must } from './dom';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXCERPT = 60;

const smallButton =
  'inline-flex min-h-11 items-center rounded-full border border-border px-3.5 font-mono text-[11px] tracking-wider uppercase';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function label(post: Post): string {
  if (post.title) return post.title;
  const note = post.note.replace(/\s+/g, ' ').trim();
  return note.length > EXCERPT ? `${note.slice(0, EXCERPT)}…` : note;
}

/** Visible verb plus the post name for screen readers ("Elimina “La Haine”"). */
function actionButton(verb: string, name: string, className: string): HTMLButtonElement {
  const button = el('button', className, verb);
  button.type = 'button';
  button.append(el('span', 'sr-only', ` “${name}”`));
  return button;
}

export function initPostList(ctx: ConsoleContext): () => Promise<void> {
  const list = must<HTMLUListElement>('[data-post-list]');
  const status = must<HTMLElement>('[data-list-status]');
  let loadId = 0;

  function row(post: Post): HTMLLIElement {
    const name = label(post);
    const li = el('li', 'rounded-xl border border-border bg-card p-3 sm:p-4');

    const head = el('div', 'mb-2 min-w-0');
    head.append(el('p', 'truncate font-semibold text-white', name));
    const meta = [post.category, formatPostDate(post.createdAt, new Date())].filter(Boolean).join(' · ');
    const metaLine = el('p', 'font-mono text-[11px] text-neutral-400', meta);
    if (post.pinned) metaLine.append(el('span', 'ml-2 text-accent', '● In evidenza'));
    head.append(metaLine);

    const actions = el('div', 'flex flex-wrap gap-2');
    if (SLUG_RE.test(post.slug)) {
      const open = el('a', `${smallButton} text-neutral-200 hover:text-white`, 'Apri');
      open.href = `/p/${post.slug}`;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      actions.append(open);
    }

    const pin = actionButton(
      post.pinned ? 'Togli da in evidenza' : 'Fissa',
      name,
      `${smallButton} text-neutral-200 hover:text-white`,
    );
    pin.addEventListener('click', () => {
      void runAction(
        ctx,
        pin,
        () => setPinned(ctx.db, post.id, !post.pinned),
        post.pinned ? 'Tolto da in evidenza' : 'Fissato in alto',
        'Non riesco a salvare, riprova',
      );
    });

    const remove = actionButton('Elimina', name, `${smallButton} text-red-300 hover:border-red-400`);
    remove.addEventListener('click', () => {
      // confirm() renders plain text: the title cannot inject markup here.
      if (!window.confirm(`Eliminare "${name}"? Non si può annullare.`)) return;
      void runAction(ctx, remove, () => deletePost(ctx.db, post), 'Eliminato', 'Non riesco a eliminare, riprova');
    });

    actions.append(pin, remove);
    li.append(head, actions);
    return li;
  }

  return async function refresh(): Promise<void> {
    const id = ++loadId;
    status.textContent = 'Carico i post…';
    try {
      const posts = await listRecentPosts(ctx.db);
      if (id !== loadId) return;
      list.replaceChildren(...posts.map(row));
      status.textContent = posts.length ? '' : 'Nessun post, per ora.';
    } catch (error) {
      if (id !== loadId) return;
      if (error instanceof SessionExpiredError) {
        status.textContent = '';
        ctx.expireSession();
      } else {
        status.textContent = 'Non riesco a caricare i post.';
      }
    }
  };
}
