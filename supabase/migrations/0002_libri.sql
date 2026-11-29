-- Aggiunge la categoria "libri" ai post gia' esistenti.
-- Da eseguire una volta nell'editor SQL di Supabase (nessun UUID da sostituire).
-- E' sicuro rilanciarla: toglie il vecchio controllo e rimette quello nuovo.

alter table public.posts drop constraint if exists posts_category_check;

alter table public.posts
  add constraint posts_category_check
  check (category in ('musica','film','arte','articoli','pensieri','libri'));
