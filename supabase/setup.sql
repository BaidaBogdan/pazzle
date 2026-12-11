-- Family cloud for Pazzle. Run once in Supabase → SQL Editor → New query → Run.
--
-- Rows are visible only to requests that send the same family code in the x-family header.
-- Files live in a public bucket under <family code>/<photo id>/…: they can be read only by
-- someone who knows the (unguessable) path, and nobody can list them.

create table if not exists public.photos (
  family  text   not null check (length(family) between 20 and 64),
  id      text   not null,
  created bigint not null,
  w       int    not null,
  h       int    not null,
  lines   text,
  primary key (family, id)
);

alter table public.photos enable row level security;

drop policy if exists "own family" on public.photos;
create policy "own family" on public.photos
  for all to anon
  using      (family = current_setting('request.headers', true)::json ->> 'x-family')
  with check (family = current_setting('request.headers', true)::json ->> 'x-family');

grant select, insert, update, delete on public.photos to anon;

-- Storage: public bucket, pictures only, at most 8 MB a file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pazzle', 'pazzle', true, 8388608, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Uploads only (no listing, no overwriting), and only into a folder named like a family code.
drop policy if exists "pazzle upload" on storage.objects;
create policy "pazzle upload" on storage.objects
  for insert to anon
  with check (bucket_id = 'pazzle' and length((storage.foldername(name))[1]) between 20 and 64);
