export type Category = 'musica' | 'film' | 'arte' | 'articoli' | 'pensieri' | 'libri';

export interface Post {
  id: string;
  slug: string;
  category: Category;
  title: string;
  subtitle: string;
  extra: string;
  note: string;
  url: string | null;
  spotifyEmbedUrl: string | null;
  youtubeId: string | null;
  domain: string | null;
  imageUrl: string | null;
  pinned: boolean;
  createdAt: string;
}

export interface UnfurlResult {
  kind: 'spotify' | 'youtube' | 'article';
  suggestedCategory: Category;
  title: string;
  subtitle: string;
  extra: string;
  imageUrl: string | null;
  spotifyEmbedUrl: string | null;
  youtubeId: string | null;
  domain: string;
}

/** What the admin composer sends: the server-side fields are filled by `createPost`. */
export type NewPostInput = Omit<Post, 'id' | 'slug' | 'createdAt' | 'pinned'> & { pinned?: boolean };
