-- Gastzugänge (z. B. Pflegebeteiligung): höchstens 2 je Pferd, fest an ein Pferd gebunden.
-- Gäste sehen nur ihr Pferd, Hilfe-Anfragen zu ihrem Pferd und ihre Pferde-Team-Chats.
-- Sie dürfen Training eintragen und den Tagesstatus setzen.
begin;

-- ---------- Rolle "guest" ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','member','guest'));
alter table public.profiles add column if not exists guest_horse_id uuid references public.horses(id) on delete set null;
grant select (guest_horse_id) on public.profiles to authenticated;

-- Mitglieder sind nur noch Admin und Mitglied; Gäste haben eigene Prüfungen
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role in ('admin','member'))
$$;
create or replace function public.is_guest() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'guest')
$$;
create or replace function public.guest_horse() returns uuid
language sql stable security definer set search_path = '' as $$
  select guest_horse_id from public.profiles where id = auth.uid() and active and role = 'guest'
$$;
grant execute on function public.is_guest(), public.guest_horse() to authenticated;

-- Schutz: Rolle, Status, Pferd nur durch Admin oder Serverfunktion (ohne angemeldete Person).
-- Vorher wurde auch die Rolle beim Anlegen eines Admin-Kontos durch die Serverfunktion zurückgesetzt.
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role; new.active := old.active; new.email := old.email;
    new.calendar_token := old.calendar_token; new.guest_horse_id := old.guest_horse_id;
  end if;
  return new;
end $$;

-- ---------- Lesen für Gäste ----------
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select using (
  public.is_member() or id = auth.uid() or (public.is_guest() and (
    role = 'admin' or guest_horse_id = public.guest_horse()
    or id = (select owner_id from public.horses where id = public.guest_horse()))));

drop policy if exists "horses_select" on public.horses;
create policy "horses_select" on public.horses for select using (public.is_member() or id = public.guest_horse());

drop policy if exists "tp_select" on public.training_plan;
create policy "tp_select" on public.training_plan for select using (public.is_member() or horse_id = public.guest_horse());
drop policy if exists "tl_select" on public.training_log;
create policy "tl_select" on public.training_log for select using (public.is_member() or horse_id = public.guest_horse());
create policy "tl_guest_insert" on public.training_log for insert with check (horse_id = public.guest_horse() and author_id = auth.uid());
create policy "tl_guest_delete" on public.training_log for delete using (horse_id = public.guest_horse() and author_id = auth.uid());
drop policy if exists "hh_select" on public.horse_health;
create policy "hh_select" on public.horse_health for select using (public.is_member() or horse_id = public.guest_horse());
drop policy if exists "hc_select" on public.horse_contacts;
create policy "hc_select" on public.horse_contacts for select using (public.is_member() or horse_id = public.guest_horse());
drop policy if exists "care_select" on public.horse_care;
create policy "care_select" on public.horse_care for select using (public.is_member() or horse_id = public.guest_horse());
drop policy if exists "cc_select" on public.horse_care_changes;
create policy "cc_select" on public.horse_care_changes for select using (public.is_member() or horse_id = public.guest_horse());
drop policy if exists "hr_select" on public.help_requests;
create policy "hr_select" on public.help_requests for select using (public.is_member() or (horse_id is not null and horse_id = public.guest_horse()));

drop policy if exists "pferde_read" on storage.objects;
create policy "pferde_read" on storage.objects for select using (bucket_id = 'pferde' and (public.is_member() or (storage.foldername(name))[1] = public.guest_horse()::text));
drop policy if exists "avatare_read" on storage.objects;
create policy "avatare_read" on storage.objects for select using (bucket_id = 'avatare' and (public.is_member() or public.is_guest()));

-- ---------- Aktionen für Gäste ----------
create or replace function public.set_horse_status(h uuid, tags text[], note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_member() or public.guest_horse() = h) then raise exception 'nicht erlaubt'; end if;
  update public.horses set status_tags = coalesce(tags, '{}'), status_note = nullif(trim(note), ''),
    status_by = auth.uid(), status_at = now() where id = h;
end $$;

create or replace function public.take_help_request(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_member() or exists (select 1 from public.help_requests where id = rid and horse_id = public.guest_horse())) then
    raise exception 'nicht erlaubt'; end if;
  update public.help_requests set status = 'übernommen', taken_by = auth.uid(), taken_at = now()
   where id = rid and status = 'offen';
  if not found then raise exception 'Diese Anfrage ist schon vergeben.'; end if;
end $$;

-- ---------- Pferde-Team-Chat: Absender + Besitzerin + Gäste des Pferdes ----------
alter table public.conversations drop constraint if exists conversations_kind_check;
alter table public.conversations add constraint conversations_kind_check check (kind in ('group','direct','horse'));
alter table public.conversations add column if not exists horse_id uuid references public.horses(id) on delete cascade;
alter table public.conversations add column if not exists created_by uuid references public.profiles(id) on delete set null;

create or replace function public.can_see_conversation(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x where x.id = c and (
      (public.is_member() and x.kind = 'group')
      or ((public.is_member() or public.is_guest())
          and exists (select 1 from public.conversation_members m where m.conversation_id = c and m.user_id = auth.uid()))))
$$;

create or replace function public.open_horse_chat(h uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid; own uuid;
begin
  if not (public.is_member() or public.guest_horse() = h) then raise exception 'nicht erlaubt'; end if;
  select owner_id into own from public.horses where id = h;
  select id into cid from public.conversations where kind = 'horse' and horse_id = h and created_by = auth.uid() limit 1;
  if cid is null then
    insert into public.conversations (kind, horse_id, created_by) values ('horse', h, auth.uid()) returning id into cid;
  end if;
  -- Mitglieder aktuell halten (z. B. neuer Gast)
  insert into public.conversation_members (conversation_id, user_id)
    select cid, u from (
      select auth.uid() as u union select own
      union select id from public.profiles where role = 'guest' and active and guest_horse_id = h) x
    where u is not null
  on conflict do nothing;
  return cid;
end $$;
grant execute on function public.open_horse_chat(uuid) to authenticated;
revoke execute on function public.open_horse_chat(uuid) from anon, public;

commit;
