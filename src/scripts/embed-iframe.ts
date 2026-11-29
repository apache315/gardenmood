// Builds the player iframe for the click-to-load embed and the mini-player.
// Pages only ship validated URLs (src/lib/embeds.ts); the host check here is
// a second guard in case the markup was altered before the script ran.
import type { Embed } from '../lib/embeds';
import { playerSrc } from '../lib/embeds';

const ALLOWED_PREFIXES = ['https://open.spotify.com/embed/', 'https://www.youtube-nocookie.com/embed/'];

export function readEmbed(el: HTMLElement): Embed | null {
  const { embedKind: kind, embedSrc: src, embedHeight } = el.dataset;
  const height = Number(embedHeight);
  if ((kind !== 'spotify' && kind !== 'youtube') || !src || !Number.isFinite(height) || height <= 0) return null;
  if (!ALLOWED_PREFIXES.some((prefix) => src.startsWith(prefix))) return null;
  return { kind, src, height };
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
