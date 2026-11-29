import type { Post } from './types';

export type Embed =
  | { kind: 'spotify'; src: string; height: number }
  | { kind: 'youtube'; src: string; height: number };

// Post fields come from the database, so they are untrusted text. An iframe
// is only ever built from a value that matches one of these exact shapes;
// anything else yields no embed at all (never a "best effort" iframe).
const SPOTIFY_EMBED =
  /^https:\/\/open\.spotify\.com\/embed\/(track|album|playlist|episode)\/[A-Za-z0-9]+(\?[A-Za-z0-9_=&%.-]*)?$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}$/;

const SPOTIFY_TALL = 352;
const SPOTIFY_COMPACT = 152;
const YOUTUBE_HEIGHT = 315;

/** True only for an iframe URL of the exact shape `embedFor` produces for that kind. */
export function isAllowedEmbedSrc(kind: Embed['kind'], src: string): boolean {
  return (kind === 'spotify' ? SPOTIFY_EMBED : YOUTUBE_EMBED).test(src);
}

/** Heights come from markup on the client: only known values are accepted. */
export function clampEmbedHeight(kind: Embed['kind'], height: number): number {
  if (kind === 'youtube') return YOUTUBE_HEIGHT;
  return height === SPOTIFY_TALL ? SPOTIFY_TALL : SPOTIFY_COMPACT;
}

export function embedFor(post: Pick<Post, 'spotifyEmbedUrl' | 'youtubeId'>): Embed | null {
  const spotify = post.spotifyEmbedUrl ? SPOTIFY_EMBED.exec(post.spotifyEmbedUrl) : null;
  if (spotify && post.spotifyEmbedUrl) {
    const tall = spotify[1] === 'album' || spotify[1] === 'playlist';
    return { kind: 'spotify', src: post.spotifyEmbedUrl, height: tall ? SPOTIFY_TALL : SPOTIFY_COMPACT };
  }
  if (post.youtubeId && YOUTUBE_ID.test(post.youtubeId)) {
    // Privacy-enhanced host: no cookies until the person plays.
    return { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${post.youtubeId}`, height: YOUTUBE_HEIGHT };
  }
  return null;
}

/** The iframe URL to load; YouTube may autoplay (never on touch devices). */
export function playerSrc(embed: Embed, autoplay: boolean): string {
  return embed.kind === 'youtube' && autoplay ? `${embed.src}?autoplay=1` : embed.src;
}
