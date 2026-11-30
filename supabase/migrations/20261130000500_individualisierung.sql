-- Individualisierung: Gesundheitspass, Tagesstatus, Geburtstag, Trainingsziel, "Das solltest du wissen",
-- Profilbild und Lieblingsfarbe
begin;

-- ---------- Pferde: neue Felder ----------
alter table public.horses add column if not exists birthday date;
alter table public.horses add column if not exists training_goal int check (training_goal between 1 and 14);
alter table public.horses add column if not exists treats text;      -- Leckerli
alter table public.horses add column if not exists quirks text;      -- Macken / Eigenheiten
alter table public.horses add column if not exists fears text;       -- Angstmacher
alter table public.horses add column if not exists emergency text;   -- Notfallkontakte (Tierarzt usw.)
alter table public.horses add column if not exists status_tags text[] not null default '{}';
alter table public.horses add column if not exists status_note text;
alter table public.horses add column if not exists status_by uuid references public.profiles(id) on delete set null;
alter table public.horses add column if not exists status_at timestamptz;

-- Tagesstatus darf jedes Mitglied setzen (z. B. wer gerade füttert)
create or replace function public.set_horse_status(h uuid, tags text[], note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  update public.horses set status_tags = coalesce(tags, '{}'), status_note = nullif(trim(note), ''),
    status_by = auth.uid(), status_at = now() where id = h;
end $$;
grant execute on function public.set_horse_status(uuid, text[], text) to authenticated;
revoke execute on function public.set_horse_status(uuid, text[], text) from anon, public;

-- Der Schutz-Trigger soll Status-Felder nicht anfassen; Besitzer bleibt nur für Admins änderbar (unverändert)

-- ---------- Gesundheitspass ----------
create table public.horse_health (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  kind text not null check (kind in ('impfung','wurmkur','zahnarzt','hufschmied','physio','sonstiges')),
  title text not null,
  date date not null default current_date,      -- wann gemacht
  interval_weeks int check (interval_weeks between 1 and 260),
  next_due date,                                 -- nächster Termin (berechnet oder manuell)
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.horse_health (horse_id, date desc);
alter table public.horse_health enable row level security;
create policy "hh_select" on public.horse_health for select using (public.is_member());
create policy "hh_write" on public.horse_health for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));
grant select, insert, update, delete on public.horse_health to authenticated;
revoke all on public.horse_health from anon;

-- ---------- Profil: Farbe und Bild ----------
alter table public.profiles add column if not exists color text check (color ~ '^#[0-9a-fA-F]{6}$');
alter table public.profiles add column if not exists avatar_path text;       -- eigenes Bild (Bucket avatare)
alter table public.profiles add column if not exists avatar_horse_id uuid references public.horses(id) on delete set null;
grant select (color, avatar_path, avatar_horse_id) on public.profiles to authenticated;
grant update (color, avatar_path, avatar_horse_id) on public.profiles to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatare', 'avatare', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "avatare_read" on storage.objects for select using (bucket_id = 'avatare' and public.is_member());
create policy "avatare_write" on storage.objects for insert with check (bucket_id = 'avatare' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatare_update" on storage.objects for update using (bucket_id = 'avatare' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatare_delete" on storage.objects for delete using (bucket_id = 'avatare' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
