// "Pensiero" tab: a short text published as a `pensieri` post.

import { createPost } from '../../lib/admin-api';
import { runAction, type ConsoleContext } from './context';
import { must } from './dom';
import { showToast } from './toast';

export function initThoughtComposer(ctx: ConsoleContext): void {
  const panel = must<HTMLElement>('#panel-thought');
  const body = must<HTMLTextAreaElement>('#thought-body', panel);
  const tag = must<HTMLInputElement>('#thought-tag', panel);
  const pin = must<HTMLInputElement>('[data-pin]', panel);
  const publish = must<HTMLButtonElement>('[data-publish]', panel);

  publish.addEventListener('click', () => {
    const note = body.value.trim();
    if (!note) {
      showToast('Scrivi qualcosa prima di pubblicare');
      body.focus();
      return;
    }
    void runAction(
      ctx,
      publish,
      async () => {
        await createPost(
          ctx.db,
          {
            category: 'pensieri',
            title: '',
            subtitle: tag.value.trim() || '#pensiero',
            extra: '',
            note,
            url: null,
            spotifyEmbedUrl: null,
            youtubeId: null,
            domain: null,
            imageUrl: null,
            pinned: pin.checked,
          },
          new Date(),
        );
        body.value = '';
        tag.value = '';
        pin.checked = false;
      },
      'Pubblicato',
      'Non riesco a pubblicare, riprova',
    );
  });
}
