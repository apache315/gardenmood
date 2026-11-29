// The owner's posts, newest first, with open / edit / pin / delete. Rows are
// built with createElement + textContent/value only: every value comes from
// the database.

import { SessionExpiredError, deletePost, listRecentPosts, setPinned, updatePost } from '../../lib/admin-api';
import { formatPostDate } from '../../lib/dates';
import type { Category, Post } from '../../lib/types';
import { runAction, type ConsoleContext } from './context';
import { must } from './dom';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EXCERPT = 60;
const PAGE = 20;

const CATEGORY_OPTIONS: ReadonlyArray<readonly [Category, string]> = [
  ['musica', 'Musica'],
  ['film', 'Film'],
  ['arte', 'Arte'],
  ['articoli', 'Articoli'],
  ['pensieri', 'Pensieri'],
  ['libri', 'Libri'],
];

const labelClass = 'mb-1.5 block font-mono text-[11px] font-semibold tracking-wider text-neutral-300 uppercase';
const fieldClass =
  'min-h-11 w-full rounded-xl border border-border bg-bg-main px-3.5 py-2 text-base text-white placeholder:text-neutral-500 focus:border-accent focus:outline-none';
const primaryClass =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-6 font-display text-sm font-bold tracking-wide text-black transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50';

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

function fieldGroup(post: Post, name: string, text: string, control: HTMLElement): HTMLDivElement {
  const id = `edit-${post.id.replace(/[^A-Za-z0-9_-]/g, '')}-${name}`;
  control.id = id;
  const wrap = el('div', '');
  const lab = el('label', labelClass, text);
  lab.htmlFor = id;
  wrap.append(lab, control);
  return wrap;
}

export function initPostList(ctx: ConsoleContext): () => Promise<void> {
  const list = must<HTMLUListElement>('[data-post-list]');
  const status = must<HTMLElement>('[data-list-status]');
  const more = must<HTMLButtonElement>('[data-list-more]');
  let loadId = 0;
  let limit = PAGE;

  /** The edit form replaces the row's content; Annulla restores the row. */
  function editForm(post: Post, li: HTMLLIElement): HTMLFormElement {
    const form = el('form', 'space-y-3');
    form.noValidate = true;

    const category = el('select', `${fieldClass} font-mono text-sm uppercase`);
    for (const [value, text] of CATEGORY_OPTIONS) {
      const option = el('option', '', text);
      option.value = value;
      category.append(option);
    }
    category.value = post.category;

    const title = el('input', fieldClass);
    title.type = 'text';
    title.autocomplete = 'off';
    title.value = post.title;
    const subtitle = el('input', fieldClass);
    subtitle.type = 'text';
    subtitle.autocomplete = 'off';
    subtitle.value = post.subtitle;
    const extra = el('input', fieldClass);
    extra.type = 'text';
    extra.autocomplete = 'off';
    extra.value = post.extra;
    const note = el('textarea', `${fieldClass} resize-y`);
    note.rows = 4;
    note.value = post.note;

    const save = el('button', primaryClass, 'Salva');
    save.type = 'submit';
    const cancel = el('button', `${smallButton} text-neutral-200 hover:text-white`, 'Annulla');
    cancel.type = 'button';
    const buttons = el('div', 'flex flex-wrap items-center gap-2');
    buttons.append(save, cancel);

    form.append(
      fieldGroup(post, 'category', 'Categoria', category),
      fieldGroup(post, 'title', 'Titolo', title),
      fieldGroup(post, 'subtitle', 'Sottotitolo (autore, artista, regista)', subtitle),
      fieldGroup(post, 'extra', 'Dettaglio (voto, anno, tag)', extra),
      fieldGroup(post, 'note', 'La tua nota', note),
      buttons,
    );

    cancel.addEventListener('click', () => {
      const fresh = row(post);
      li.replaceWith(fresh);
      fresh.querySelector<HTMLButtonElement>('[data-edit]')?.focus();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void runAction(
        ctx,
        save,
        async () => {
          await updatePost(ctx.db, post.id, {
            category: category.value as Category,
            title: title.value,
            subtitle: subtitle.value,
            extra: extra.value,
            note: note.value,
          });
        },
        'Salvato',
        'Non riesco a salvare, riprova',
      );
    });
    return form;
  }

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

    const edit = actionButton('Modifica', name, `${smallButton} text-neutral-200 hover:text-white`);
    edit.dataset.edit = '';
    edit.addEventListener('click', () => {
      const form = editForm(post, li);
      li.replaceChildren(form);
      form.querySelector<HTMLInputElement>('input')?.focus();
    });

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

    actions.append(edit, pin, remove);
    li.append(head, actions);
    return li;
  }

  async function refresh(): Promise<void> {
    const id = ++loadId;
    status.textContent = 'Carico i post…';
    more.disabled = true;
    try {
      const posts = await listRecentPosts(ctx.db, limit);
      if (id !== loadId) return;
      list.replaceChildren(...posts.map(row));
      status.textContent = posts.length ? '' : 'Nessun post, per ora.';
      more.hidden = posts.length < limit;
      more.disabled = false;
    } catch (error) {
      if (id !== loadId) return;
      if (error instanceof SessionExpiredError) {
        status.textContent = '';
        ctx.expireSession();
      } else {
        status.textContent = 'Non riesco a caricare i post.';
        more.disabled = false;
      }
    }
  }

  more.addEventListener('click', () => {
    limit += PAGE;
    void refresh();
  });

  return refresh;
}
