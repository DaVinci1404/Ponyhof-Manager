-- Nicht öffentlicher Speicher für Hof-Medien (z. B. das Weihnachtsvideo). Lesen dürfen nur angemeldete Einsteller und Gäste.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hof', 'hof', false, 52428800, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;
drop policy if exists "hof_read" on storage.objects;
create policy "hof_read" on storage.objects for select to authenticated
  using (bucket_id = 'hof' and (public.is_member() or public.is_guest()));
