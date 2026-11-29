-- =============================================================================
-- GardenMood - migration 0001: tabella posts, RLS owner-only, bucket immagini
-- =============================================================================
--
-- !!! ATTENZIONE: PLACEHOLDER DA SOSTITUIRE PRIMA DI ESEGUIRE !!!
--
-- Questo file contiene il placeholder letterale  <OWNER_UUID>  in ogni punto
-- in cui serve l'id del proprietario. Prima di eseguirlo va sostituito OVUNQUE
-- con l'UUID reale del proprietario (colonna auth.users.id).
-- Se lo lasci cosi' com'e', le istruzioni falliscono con un errore di uuid
-- non valido: e' voluto, cosi' non si applica mai una policy sbagliata.
--
-- Passi manuali per chi applica la migration:
--   1. Supabase -> Authentication: DISATTIVA "Allow new users to sign up"
--      (nessuno deve potersi registrare).
--   2. Crea l'utente proprietario (email + password) con una password NUOVA e
--      robusta, non riutilizzata altrove.
--   3. Copia l'UUID di quell'utente, sostituisci ogni <OWNER_UUID> in questo
--      file con tale UUID, poi esegui la migration nel SQL editor di Supabase.
--
-- Esegui una COPIA sostituita del file (per esempio incollata nel SQL editor),
-- NON committare mai il file con l'UUID reale al posto del placeholder:
-- il test unitario richiede il placeholder letterale <OWNER_UUID>.
--
-- Modello di sicurezza: lettura pubblica (anon + authenticated), scrittura
-- solo per l'utente proprietario. Le policy confrontano auth.uid() con l'UUID
-- scritto qui sotto; il confronto e' avvolto in (select auth.uid()) cosi' viene
-- valutato una volta sola per query e non per ogni riga.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Tabella posts
-- -----------------------------------------------------------------------------
create table if not exists public.posts (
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
  constraint has_content check (title <> '' or note <> ''),
  -- Difesa in profondita': impediscono a valori pericolosi di arrivare
  -- in attributi href/src anche se il codice applicativo sbagliasse.
  constraint slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint url_http check (url is null or url ~* '^https?://'),
  constraint image_url_https check (image_url is null or image_url ~* '^https://'),
  constraint spotify_embed_url_format check (
    spotify_embed_url is null
    or spotify_embed_url ~ '^https://open\.spotify\.com/embed/(track|album|playlist|episode)/[A-Za-z0-9]+(\?[A-Za-z0-9_=&%.-]*)?$'
  ),
  constraint youtube_id_format check (youtube_id is null or youtube_id ~ '^[A-Za-z0-9_-]{11}$')
);

create index if not exists posts_feed_idx on public.posts (pinned desc, created_at desc);


-- -----------------------------------------------------------------------------
-- Row Level Security su posts
-- -----------------------------------------------------------------------------
alter table public.posts enable row level security;

drop policy if exists "public read" on public.posts;
create policy "public read" on public.posts
  for select to anon, authenticated using (true);

-- Policy separate per insert/update/delete (niente policy unica per tutte le
-- operazioni: si sovrapporrebbe alla lettura pubblica).
drop policy if exists "owner insert" on public.posts;
create policy "owner insert" on public.posts
  for insert to authenticated
  with check ((select auth.uid()) = '<OWNER_UUID>'::uuid);

drop policy if exists "owner update" on public.posts;
create policy "owner update" on public.posts
  for update to authenticated
  using ((select auth.uid()) = '<OWNER_UUID>'::uuid)
  with check ((select auth.uid()) = '<OWNER_UUID>'::uuid);

drop policy if exists "owner delete" on public.posts;
create policy "owner delete" on public.posts
  for delete to authenticated
  using ((select auth.uid()) = '<OWNER_UUID>'::uuid);


-- -----------------------------------------------------------------------------
-- Storage: bucket pubblico post-images (max 5 MB, solo webp/jpeg/png)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;

-- Policy select su storage.objects riservata al proprietario: serve perche'
-- remove() esegue un DELETE ... WHERE ... RETURNING e Postgres applica anche la
-- policy select, altrimenti la cancellazione salta le righe senza errore.
-- Resta chiusa per anon e per qualunque altro utente: nessun elenco pubblico;
-- gli URL pubblici del bucket funzionano senza passare dalle policy.
drop policy if exists "owner select" on storage.objects;
create policy "owner select" on storage.objects
  for select to authenticated
  using (bucket_id = 'post-images' and (select auth.uid()) = '<OWNER_UUID>'::uuid);

drop policy if exists "owner upload" on storage.objects;
create policy "owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'post-images' and (select auth.uid()) = '<OWNER_UUID>'::uuid);

drop policy if exists "owner delete" on storage.objects;
create policy "owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-images' and (select auth.uid()) = '<OWNER_UUID>'::uuid);
