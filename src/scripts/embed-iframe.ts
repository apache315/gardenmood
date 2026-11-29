// Builds the player iframe for the click-to-load embed and the mini-player.
// Pages only ship validated URLs (src/lib/embeds.ts); the same validator runs
// here in case the markup was altered before the script ran.
import type { Embed } from '../lib/embeds';
import { clampEmbedHeight, isAllowedEmbedSrc, playerSrc } from '../lib/embeds';

export function readEmbed(el: HTMLElement): Embed | null {
  const { embedKind: kind, embedSrc: src, embedHeight } = el.dataset;
  if ((kind !== 'spotify' && kind !== 'youtube') || !src || !isAllowedEmbedSrc(kind, src)) return null;
  return { kind, src, height: clampEmbedHeight(kind, Number(embedHeight)) };
}

/** YouTube autoplays only where a tap is not the only way to start media. */
export const canAutoplay = (): boolean => !window.matchMedia('(pointer: coarse)').matches;

export function buildIframe(embed: Embed, title: string, height: number): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.src = playerSrc(embed, canAutoplay());
  iframe.title = title;
  iframe.loading = 'lazy';
  iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allowFullscreen = true;
  iframe.width = '100%';
  iframe.height = String(height);
  iframe.className = 'block rounded-xl border-0';
  return iframe;
}
