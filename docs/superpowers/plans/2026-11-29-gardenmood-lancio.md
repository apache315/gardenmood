# GardenMood — Piano di lancio su Instagram

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trasformare il prototipo `my_feed_archive.html` (dati in localStorage, login finto) in un digital garden online su Vercel: post condivisi con tutti, pubblicazione dal telefono con login vero, link per ogni singolo post con anteprima corretta su Instagram/WhatsApp.

**Architecture:** Sito Astro con rendering lato server su Vercel. I visitatori ricevono HTML già pronto, quindi funziona anche nel browser interno di Instagram e senza JS. I post e le immagini stanno su Supabase (Postgres + Storage), letti con la chiave pubblica e protetti da RLS. Solo il proprietario autenticato può scrivere. La console admin è una pagina `/admin` separata e non linkata, che riusa il composer a 3 tab del prototipo.

**Tech Stack:** Astro (ultima stabile, adapter `@astrojs/vercel`, `output: 'server'`), Tailwind CSS v4 via `@tailwindcss/vite`, `@supabase/supabase-js` v2, TypeScript, Vitest (unit), Playwright (e2e), Vercel Web Analytics.

**Spec:** l'audit di questa sessione (riassunto nei Global Constraints). Riferimento visivo e logico: `legacy/my_feed_archive.html` (il file attuale, spostato nel Task 0).

## Global Constraints

- Lingua dell'interfaccia: italiano. Identificatori nel codice: inglese.
- Fuso orario per tutte le date mostrate: `Europe/Rome`.
- Nessun segreto nel repo: nel client va solo la anon key Supabase. La `service_role` key non entra mai nel progetto. `.env` va in `.gitignore`; esiste `.env.example`.
- Variabili d'ambiente: `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, `PUBLIC_SITE_URL`, `POSTS_SOURCE` (`supabase` | `fixture`, default `supabase`).
- Region Supabase: `eu-central-1` (Francoforte).
- Le pagine pubbliche (`/`, `/p/[slug]`) devono mostrare tutti i contenuti con JavaScript disattivato.
- Mobile first: a 375px nessuno scroll orizzontale, target tocco ≥ 44×44px.
- Immagini caricate: lato lungo max 1100px, WebP qualità 0.85 (come nel prototipo). Formati accettati: JPEG, PNG, WebP, HEIC (se il browser lo decodifica).
- Categorie, esattamente: `musica`, `film`, `arte`, `articoli`, `pensieri`.
- Gli iframe di terze parti (Spotify, YouTube) si caricano solo dopo un clic dell'utente.
- `/admin` ha `<meta name="robots" content="noindex">` ed è escluso in `robots.txt`. Nessun link ad admin nelle pagine pubbliche.
- Nessuna password mostrata nell'interfaccia o scritta nel codice.

## Review Focus

1. **Visitatore dal browser interno di Instagram** (storage e cookie di terze parti limitati): home e pagina post si vedono complete solo dall'HTML server. Test: e2e con `javaScriptEnabled: false` (Task 4 e 5).
2. **Post senza immagine o senza titolo** (i "pensieri"): la card si vede bene e l'anteprima social ha titolo dai primi 60 caratteri della nota + immagine di default. Test: `postOgMeta` (Task 3).
3. **Anteprima automatica che fallisce** (Spotify/YouTube/sito lento o che blocca): dopo 5s il composer permette comunque di compilare a mano e pubblicare. Test: `unfurl` con fetch in timeout (Task 6).
4. **Foto enorme dal telefono** (12MB, HEIC): o viene compressa sotto i 1100px, o compare un errore chiaro. Mai una pubblicazione con immagine rotta. Test: `compressImage` rifiuta tipi non immagine (Task 7).
5. **Sessione scaduta o qualcuno che non è il proprietario prova a scrivere**: RLS rifiuta e la UI mostra "Accesso scaduto, rientra" tenendo la bozza. Test: verifica `curl` con anon key (Task 2) + gestione errore nel composer (Task 7).

---

## File Structure

```
GardenMood/
  legacy/my_feed_archive.html      prototipo originale, solo riferimento
  astro.config.mjs                 output server, adapter vercel, tailwind vite plugin
  vercel.json                      cron giornaliero su /api/health
  .env.example
  supabase/migrations/0001_posts.sql
  public/favicon.svg, public/og-default.png (1200×630), public/robots.txt
  src/
    lib/types.ts                   Category, Post, NewPostInput, UnfurlResult
    lib/site.ts                    SITE: nome, manifesto, handle IG (testi tuoi)
    lib/links.ts                   extractSpotify, extractYouTubeId, isValidUrl, isPublicHostname
    lib/slug.ts                    slugify, makeSlug
    lib/dates.ts                   formatPostDate
    lib/og.ts                      parseOgTags, postOgMeta
    lib/supabase.ts                createServerClient, createBrowserClient
    lib/posts.ts                   rowToPost, PostsSource, getPostsSource
    lib/posts.fixture.ts           6 post di esempio per i test
    lib/admin-api.ts               createPost, deletePost, uploadImage (browser)
    lib/image.ts                   compressImage (browser)
    styles/global.css              tailwind + token colore
    layouts/Base.astro             <head> con meta OG/Twitter, favicon, analytics
    components/Header.astro, Intro.astro, FilterBar.astro, PostCard.astro,
               EmbedLoader.astro, MiniPlayer.astro, Toast.astro
    pages/index.astro
    pages/p/[slug].astro
    pages/404.astro
    pages/admin.astro
    pages/api/unfurl.ts
    pages/api/health.ts
    scripts/feed.ts                filtri/ricerca client, mini-player
    scripts/admin.ts               login, composer, eliminazione
  tests/unit/*.test.ts
  tests/e2e/public.spec.ts
```

---

### Task 0: Fondamenta del progetto

**Files:**
- Move: `my_feed_archive.html` → `legacy/my_feed_archive.html`
- Create: progetto Astro nella root, `astro.config.mjs`, `src/styles/global.css`, `.env.example`, `.gitignore`, `vitest.config.ts`, `playwright.config.ts`

**Interfaces:**
- Produces: `npm run dev`, `npm run build`, `npm test` (vitest), `npm run test:e2e` (playwright, avvia `astro preview` con `POSTS_SOURCE=fixture`)

- [ ] **Step 1:** `git init`, poi crea il progetto Astro (template minimal, TypeScript strict) nella root e sposta il file prototipo in `legacy/`.
- [ ] **Step 2:** Aggiungi `@astrojs/vercel`, `tailwindcss` + `@tailwindcss/vite`, `@supabase/supabase-js`, `vitest`, `@playwright/test`. In `astro.config.mjs`: `output: 'server'`, `adapter: vercel({ webAnalytics: { enabled: true } })`, `site: process.env.PUBLIC_SITE_URL`.
- [ ] **Step 3:** In `global.css` importa Tailwind e definisci i token del prototipo (`--color-bg-main: #090909`, `--color-card: #141414`, `--color-card-hover: #1E1E1E`, `--color-border: #262626`) + `--color-accent: #D4FF3A` (accento proprio, sostituisce il verde Spotify sull'interfaccia; si cambia solo qui). Font: Space Grotesk, Plus Jakarta Sans, JetBrains Mono (Google Fonts, `display=swap`).
- [ ] **Step 4:** Verifica: `npm run build` → exit 0; `npm test` → "no test files" senza errori.
- [ ] **Step 5:** Commit `chore: scaffold Astro + Tailwind + test tooling`

---

### Task 1: Utility pure (link, slug, date)

**Files:**
- Create: `src/lib/types.ts`, `src/lib/links.ts`, `src/lib/slug.ts`, `src/lib/dates.ts`
- Test: `tests/unit/links.test.ts`, `tests/unit/slug.test.ts`, `tests/unit/dates.test.ts`

**Interfaces:**
- Produces:
  - `type Category = 'musica'|'film'|'arte'|'articoli'|'pensieri'`
  - `extractSpotify(url: string): { type: 'track'|'album'|'playlist'|'episode'; id: string; cleanUrl: string; embedUrl: string } | null`
  - `extractYouTubeId(url: string): string | null`
  - `isValidUrl(s: string): boolean`: solo `http:`/`https:`
  - `isPublicHostname(host: string): boolean`: false per `localhost`, `*.local`, IP privati/loopback/link-local
  - `slugify(text: string): string`; `makeSlug(text: string, now: Date): string`
  - `formatPostDate(iso: string, now: Date): string`

- [ ] **Step 1: Test che falliscono**

```ts
// links.test.ts
expect(extractSpotify('https://open.spotify.com/intl-it/track/7eqoqGkKwgOaWNNHx90uEZ?si=abc')).toEqual({
  type: 'track', id: '7eqoqGkKwgOaWNNHx90uEZ',
  cleanUrl: 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ',
  embedUrl: 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0',
});
expect(extractSpotify('https://example.com/track/abc')).toBeNull();
expect(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=10')).toBe('dQw4w9WgXcQ');
expect(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe('dQw4w9WgXcQ');
expect(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ'); // il prototipo falliva qui
expect(isValidUrl('javascript:alert(1)')).toBe(false);
expect(isPublicHostname('127.0.0.1')).toBe(false);
expect(isPublicHostname('192.168.1.10')).toBe(false);
expect(isPublicHostname('nssmag.com')).toBe(true);

// slug.test.ts
expect(slugify('La Haine (L’odio)')).toBe('la-haine-lodio');
expect(slugify('Àccènti è perché')).toBe('accenti-e-perche');
expect(slugify('   ')).toBe('post');
expect(slugify('x'.repeat(200)).length).toBeLessThanOrEqual(60);
expect(makeSlug('Nights', new Date('2026-11-29T10:00:00Z'))).toMatch(/^nights-[a-z0-9]{4}$/);

// dates.test.ts  (now = 29 nov 2026 21:00 ora di Roma)
const now = new Date('2026-11-29T20:00:00Z');
expect(formatPostDate('2026-11-29T17:40:00Z', now)).toBe('Oggi · 18:40');
expect(formatPostDate('2026-11-28T22:15:00Z', now)).toBe('Ieri · 23:15');
expect(formatPostDate('2026-11-26T10:00:00Z', now)).toBe('26 nov');
expect(formatPostDate('2025-11-26T10:00:00Z', now)).toBe('26 nov 2025');
```

- [ ] **Step 2:** `npm test` → FAIL (moduli mancanti).
- [ ] **Step 3:** Implementa. `extractSpotify`/`isValidUrl` partono dal prototipo (`legacy/…:861-884`). La regex YouTube va estesa a `/shorts/`. `slugify` usa NFD, rimuove i diacritici e gli apostrofi, poi trasforma i non-alfanumerici in `-` e taglia a 60. `makeSlug` = `${slugify(text)}-${now.getTime().toString(36).slice(-4)}`. Le date usano `Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome' })`, mesi abbreviati minuscoli senza punto.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: port link parsing, add slug and date utils`

---

### Task 2: Database Supabase con sicurezza vera

**Files:**
- Create: `supabase/migrations/0001_posts.sql`

**Interfaces:**
- Produces: tabella `public.posts`, bucket pubblico `post-images`, un utente proprietario; nessuna registrazione aperta.

- [ ] **Step 1 (👤 tu):** Crea un account Supabase (piano Free) e un progetto `gardenmood` in `eu-central-1`. Copia URL e anon key nel tuo `.env` locale.
- [ ] **Step 2 (👤 tu):** In Supabase → Authentication: **disattiva "Allow new users to sign up"**, crea il tuo utente email+password (una password nuova, non `drop2026`) e copia il suo UUID.
- [ ] **Step 3:** Scrivi la migration sostituendo `<OWNER_UUID>` con quell'UUID, poi applicala:

```sql
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  category text not null check (category in ('musica','film','arte','articoli','pensieri')),
  title text not null default '',
  subtitle text not null default '',
  extra text not null default '',
  note text not null default '',
  url text,
  spotify_embed_url text,
  youtube_id text,
  domain text,
  image_url text,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  constraint has_content check (title <> '' or note <> '')
);
create index posts_feed_idx on public.posts (pinned desc, created_at desc);

alter table public.posts enable row level security;
create policy "public read"  on public.posts for select to anon, authenticated using (true);
create policy "owner write"  on public.posts for all to authenticated
  using (auth.uid() = '<OWNER_UUID>'::uuid) with check (auth.uid() = '<OWNER_UUID>'::uuid);

insert into storage.buckets (id, name, public) values ('post-images', 'post-images', true);
create policy "owner upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and auth.uid() = '<OWNER_UUID>'::uuid);
create policy "owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and auth.uid() = '<OWNER_UUID>'::uuid);
```

- [ ] **Step 4: Verifica sicurezza.**
  `curl -s -o /dev/null -w "%{http_code}" -X POST "$PUBLIC_SUPABASE_URL/rest/v1/posts" -H "apikey: $PUBLIC_SUPABASE_ANON_KEY" -H "Content-Type: application/json" -d '{"slug":"x","category":"pensieri","note":"hack"}'` → `401` o `403`.
  `curl … GET /rest/v1/posts?select=id` → `200`.
  Supabase Advisors (security) → nessun avviso su `posts`.
- [ ] **Step 5:** Commit `feat: posts schema with owner-only RLS and image bucket`

---

### Task 3: Livello dati e anteprima social

**Files:**
- Create: `src/lib/supabase.ts`, `src/lib/posts.ts`, `src/lib/posts.fixture.ts`, `src/lib/og.ts`
- Modify: `src/lib/types.ts` (aggiunge `Post`)
- Test: `tests/unit/posts.test.ts`, `tests/unit/og.test.ts`

**Interfaces:**
- Consumes: `Category` (Task 1), tabella `posts` (Task 2)
- Produces:
  - `interface Post { id: string; slug: string; category: Category; title: string; subtitle: string; extra: string; note: string; url: string|null; spotifyEmbedUrl: string|null; youtubeId: string|null; domain: string|null; imageUrl: string|null; pinned: boolean; createdAt: string }`
  - `rowToPost(row: Record<string, unknown>): Post`
  - `interface PostsSource { listPosts(): Promise<Post[]>; getPostBySlug(slug: string): Promise<Post|null> }`, ordinate `pinned desc, createdAt desc`
  - `getPostsSource(): PostsSource`: fixture se `POSTS_SOURCE === 'fixture'`
  - `postOgMeta(post: Post, siteUrl: string): { title: string; description: string; image: string; url: string }`
  - `parseOgTags(html: string): { title?: string; description?: string; image?: string; siteName?: string }`

- [ ] **Step 1: Test che falliscono**

```ts
expect(rowToPost({ id:'1', slug:'nights-ab12', category:'musica', title:'Nights', subtitle:'', extra:'', note:'',
  url:null, spotify_embed_url:'https://open.spotify.com/embed/track/x', youtube_id:null, domain:null,
  image_url:null, pinned:false, created_at:'2026-11-24T10:00:00Z' }).spotifyEmbedUrl)
  .toBe('https://open.spotify.com/embed/track/x');

const thought = { ...base, category:'pensieri', title:'', imageUrl:null,
  note:'Il gusto personale non è accumulare roba a caso: è saper tagliare il 95% del rumore di fondo.' };
const og = postOgMeta(thought, 'https://garden.example');
expect(og.title).toBe('Il gusto personale non è accumulare roba a caso: è saper ta…');
expect(og.image).toBe('https://garden.example/og-default.png');
expect(og.url).toBe('https://garden.example/p/' + thought.slug);
expect(og.description.length).toBeLessThanOrEqual(155);

expect(parseOgTags('<meta property="og:title" content="Ciao &amp; addio"><meta content="https://x/i.jpg" property="og:image">'))
  .toEqual({ title: 'Ciao & addio', image: 'https://x/i.jpg' });
```

- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementa. `og.title` = titolo, altrimenti i primi 60 caratteri della nota (59 + `…` se più lunga). `og.image` = `imageUrl` se inizia con `https://`, altrimenti `${siteUrl}/og-default.png`. `parseOgTags` accetta gli attributi in qualsiasi ordine e decodifica le entità base. La fixture contiene 6 post (uno per categoria + un `pinned`), senza ID Spotify inventati: solo `7eqoqGkKwgOaWNNHx90uEZ` (Nights).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: posts data layer, fixture source, OG meta`

---

### Task 4: Home pubblica (pronta per il traffico da IG)

**Files:**
- Create: `src/lib/site.ts`, `src/layouts/Base.astro`, `src/components/{Header,Intro,FilterBar,PostCard,Toast}.astro`, `src/pages/index.astro`, `src/pages/404.astro`, `src/scripts/feed.ts`, `public/favicon.svg`, `public/og-default.png`, `public/robots.txt`
- Test: `tests/e2e/public.spec.ts`

**Interfaces:**
- Consumes: `getPostsSource`, `postOgMeta`, `formatPostDate`
- Produces: `Base.astro` props `{ title: string; description: string; image: string; url: string; noindex?: boolean }`; `PostCard.astro` prop `{ post: Post; featured?: boolean }`, che rende un `<a href="/p/{slug}">` (sostituisce il modale e rende le card navigabili da tastiera)

- [ ] **Step 1: Test e2e che falliscono** (`POSTS_SOURCE=fixture`, contesto `javaScriptEnabled: false`)
  - `GET /` → 6 `article`, ciascuno contiene un `a[href^="/p/"]`
  - `head` contiene `meta[property="og:image"]` con URL assoluto e `meta[name="description"]`
  - `GET /?c=film` → solo card film; la pillola "Film" ha `aria-current="true"`
  - viewport 375×812: `document.documentElement.scrollWidth === 375`
  - nessuna stringa `drop2026` né `ADMIN` nell'HTML
- [ ] **Step 2:** `npm run test:e2e` → FAIL.
- [ ] **Step 3:** Implementa, portando lo stile delle card dal prototipo (`legacy/…:1181-1363`), con queste modifiche di design:
  - `Intro`: sotto il titolo una riga di manifesto + handle IG (testi in un oggetto `SITE` in `src/lib/site.ts`, li scrivi tu).
  - Accento `--color-accent` su UI/filtri. Verde Spotify e arancio SoundCloud solo nei badge della piattaforma.
  - Il post `pinned` è `featured`: occupa tutta la riga sopra la griglia.
  - Card musica sotto 640px: copertina 96px a sinistra, testo a destra (non più quadrata a tutta larghezza).
  - Filtri come link `?c=` (funzionano senza JS); la ricerca è un miglioramento in `feed.ts` che nasconde le card lato client.
  - Stato vuoto pubblico: "Niente qui, per ora." (senza riferimenti al composer).
  - Footer: "CURATED ARCHIVE · NO ALGORITHM" + handle; niente lucchetto admin, niente scorciatoia.
  - Contrasto: nessun testo sotto `neutral-500` su fondo `#090909`.
  - Header `Cache-Control: public, s-maxage=60, stale-while-revalidate=600`.
  - `robots.txt`: `Disallow: /admin`.
- [ ] **Step 4:** `npm run test:e2e` → PASS; controlla a mano a 375px e 1280px.
- [ ] **Step 5:** Commit `feat: server-rendered public feed with filters and OG`

---

### Task 5: Pagina del singolo post + player con clic

**Files:**
- Create: `src/pages/p/[slug].astro`, `src/components/EmbedLoader.astro`, `src/components/MiniPlayer.astro`
- Modify: `src/scripts/feed.ts`, `tests/e2e/public.spec.ts`

**Interfaces:**
- Consumes: `getPostBySlug`, `postOgMeta`, `Base.astro`
- Produces: `EmbedLoader.astro` prop `{ kind: 'spotify'|'youtube'; src: string; cover: string|null; height: number }`, che mostra copertina + pulsante "Carica player" e inietta l'iframe solo al clic

- [ ] **Step 1: Test e2e che falliscono**
  - `GET /p/<slug-fixture-nights>` con JS disattivato → `h1` "Nights", `og:title` = "Nights", `og:url` termina con lo slug, **nessun** `iframe` nell'HTML
  - con JS: clic su "Carica player" → compare `iframe[src*="open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ"]`
  - `GET /p/non-esiste` → status 404, pagina 404 con link alla home
  - home con JS: clic sul play di una card musica → mini-player visibile con iframe; "Chiudi" lo svuota
- [ ] **Step 2:** `npm run test:e2e` → FAIL.
- [ ] **Step 3:** Implementa. La pagina post mostra media, titolo, sottotitolo, extra, nota, data, "Apri fonte originale ↗" e un pulsante "Condividi" (`navigator.share`, fallback copia link + toast). Il mini-player riprende il prototipo (`legacy/…:1065-1121`), ma l'iframe YouTube parte senza `autoplay` sul mobile e il `body` riceve padding inferiore quando il player è aperto, così non copre l'ultima card.
- [ ] **Step 4:** `npm run test:e2e` → PASS.
- [ ] **Step 5:** Commit `feat: post permalinks with click-to-load embeds`

---

### Task 6: Anteprima automatica dei link lato server

**Files:**
- Create: `src/pages/api/unfurl.ts`, `src/lib/unfurl.ts`
- Test: `tests/unit/unfurl.test.ts`

**Interfaces:**
- Consumes: `extractSpotify`, `extractYouTubeId`, `isValidUrl`, `isPublicHostname`, `parseOgTags`
- Produces:
  - `type UnfurlResult = { kind: 'spotify'|'youtube'|'article'; suggestedCategory: Category; title: string; subtitle: string; extra: string; imageUrl: string|null; spotifyEmbedUrl: string|null; youtubeId: string|null; domain: string }`
  - `unfurl(url: string, fetchFn: typeof fetch, timeoutMs = 5000): Promise<UnfurlResult>`
  - `GET /api/unfurl?url=…` con header `Authorization: Bearer <supabase access token>` → `200 UnfurlResult` | `400` url non valida o host privato | `401` token mancante/non valido (verifica con `supabase.auth.getUser(token)`)

- [ ] **Step 1: Test che falliscono** (fetch finto)
  - Spotify con oEmbed ok → `kind 'spotify'`, `title` dall'oEmbed, `spotifyEmbedUrl` valorizzato, `suggestedCategory 'musica'`
  - YouTube con URL contenente `trailer` → `suggestedCategory 'film'`, `imageUrl` = `https://img.youtube.com/vi/<id>/hqdefault.jpg`
  - articolo con HTML che ha `og:title`/`og:image` → valori presi da lì, `domain` senza `www.`
  - fetch che non risponde entro `timeoutMs` → risolve comunque (non va in errore) con `title: ''` e `domain` corretto
  - `http://192.168.1.1/x` → l'endpoint risponde 400
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementa con `AbortSignal.timeout(timeoutMs)`. Le pagine HTML vengono lette al massimo fino a 512KB, con user-agent generico. Microlink e le favicon Google vengono eliminati.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: authenticated server-side link unfurl`

---

### Task 7: Console admin (pubblica dal telefono)

**Files:**
- Create: `src/pages/admin.astro`, `src/scripts/admin.ts`, `src/lib/admin-api.ts`, `src/lib/image.ts`
- Test: `tests/unit/image.test.ts`, `tests/unit/admin-api.test.ts`

**Interfaces:**
- Consumes: `createBrowserClient`, `makeSlug`, `UnfurlResult`, `/api/unfurl`
- Produces:
  - `compressImage(file: File, maxDim = 1100, quality = 0.85): Promise<Blob>`: rifiuta con `Error('Formato non supportato')` se `file.type` non è `image/*` o se il decode fallisce
  - `uploadImage(client, blob: Blob, now: Date): Promise<string>`: path `YYYY/<uuid>.webp` nel bucket `post-images`, ritorna l'URL pubblico
  - `createPost(client, input: NewPostInput, now: Date): Promise<Post>`; `NewPostInput = Omit<Post, 'id'|'slug'|'createdAt'|'pinned'> & { pinned?: boolean }`
  - `deletePost(client, post: Post): Promise<void>`: cancella anche l'immagine se è nel bucket
  - Errori di RLS/sessione → `class SessionExpiredError extends Error`

- [ ] **Step 1: Test che falliscono**
  - `compressImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }))` → rejects `'Formato non supportato'`
  - `createPost` con client finto che risponde `{ error: { code: '42501' } }` → rejects `SessionExpiredError`
  - `createPost` con `title: ''`, `note: 'ciao mondo'` → lo slug inviato inizia con `ciao-mondo-`
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementa `admin.astro` (`noindex`, nessun dato server):
  - senza sessione: form email + password → `signInWithPassword`; errore "Credenziali non valide";
  - con sessione: composer a 3 tab portato dal prototipo (`legacy/…:582-827`, `1477-1638`), con l'unfurl che chiama `/api/unfurl`; checkbox "Fissa in alto"; lista ultimi 20 post con "Elimina" che chiede conferma (`confirm('Eliminare "<titolo>"? Non si può annullare.')`); "Esci".
  - su `SessionExpiredError`: toast "Accesso scaduto, rientra", la bozza resta nei campi, ricompare il login.
  - incolla immagine (Cmd/Ctrl+V) e drag & drop restano; niente "Reset", niente cambio password in pagina (si fa da Supabase).
  - campi e pulsanti ≥ 44px di altezza su mobile; `inputmode="url"` sul campo link.
- [ ] **Step 4:** `npm test` → PASS. Prova manuale in `npm run dev`: login, pubblica un link Spotify, una foto dal telefono (stessa rete, `astro dev --host`) e un pensiero; tutti e tre compaiono nella home in una finestra in incognito; eliminane uno.
- [ ] **Step 5:** Commit `feat: owner admin console backed by Supabase`

---

### Task 8: Messa online su Vercel

**Files:**
- Create: `vercel.json`, `src/pages/api/health.ts`

**Interfaces:**
- Produces: `GET /api/health` → `200 { ok: true, posts: number }` (una `select count`); cron Vercel giornaliero alle 06:00 UTC che lo chiama, così il progetto Supabase Free non va in pausa dopo 7 giorni di inattività.

- [ ] **Step 1 (👤 tu):** Crea un account Vercel, collega il repo (GitHub) e imposta le env var `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, `PUBLIC_SITE_URL`. Opzionale ma consigliato: compra un dominio e collegalo.
- [ ] **Step 2:** Aggiungi `vercel.json` con `"crons": [{ "path": "/api/health", "schedule": "0 6 * * *" }]` e l'endpoint health.
- [ ] **Step 3:** Deploy. Verifica:
  - `curl -s https://<dominio>/api/health` → `{"ok":true,…}`
  - [Facebook Sharing Debugger](https://developers.facebook.com/tools/debug/) su `/` e su un `/p/…` → titolo, descrizione e immagine corretti (è lo stesso scraper usato da Instagram e WhatsApp)
  - PageSpeed Insights mobile su `/` → LCP < 2.5s, CLS < 0.1
  - Apri il link dentro Instagram (DM a te stesso) → pagina completa, filtri funzionanti, player che si carica al clic
- [ ] **Step 4:** Commit `chore: vercel deploy config and keep-alive cron`

---

### Checklist di lancio (👤 tu, dopo il Task 8)

- [ ] Testi di `src/lib/site.ts`: nome del garden (non "MY FEED // ARCHIVE"), manifesto di una riga, handle IG.
- [ ] `og-default.png` 1200×630 con nome + manifesto, nel tuo stile.
- [ ] 12–15 post veri pubblicati dalla console, almeno 1 per categoria, 1 fissato in alto.
- [ ] Copertine: usa quelle che arrivano da Spotify/YouTube/OG o foto tue; non ricaricare poster o copertine scaricate da altri.
- [ ] Riga privacy nel footer: "Nessun cookie. Gli embed Spotify/YouTube si caricano solo se premi play."
- [ ] Link in bio IG + prima Story con link diretto a un post specifico, non alla home.

## Fuori da questo piano (prossimo giro)

Tag e collegamenti tra post, stati germoglio/maturo, RSS, card 4:5 per le Story generate dai post, newsletter. Lo schema del Task 2 non li blocca: si aggiungono con nuove colonne/tabelle.
