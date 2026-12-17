-- Gäste dürfen allen schreiben (Einsteller und andere Gäste) und sich für Aufgaben eintragen.
-- Neue Aufgaben anlegen und den Stallchat (Gruppe) bleiben Mitgliedern vorbehalten.
begin;

-- Alle aktiven Personen sind für Gäste sichtbar (Name, Bild), damit sie ihnen schreiben können
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select using (
  public.is_member() or id = auth.uid() or (public.is_guest() and (
    active or role = 'admin' or guest_horse_id = public.guest_horse()
    or exists (select 1 from public.horses h where h.owner_id = profiles.id)
    or exists (select 1 from public.horse_contacts c where c.user_id = profiles.id))));

-- Einzelchat: Mitglieder und Gäste, mit jeder aktiven Person
create or replace function public.open_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if not (public.is_member() or public.is_guest()) or other = auth.uid()
     or not exists (select 1 from public.profiles where id = other and active) then
    raise exception 'nicht erlaubt'; end if;
  select c.id into cid from public.conversations c
   where c.kind = 'direct'
     and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = auth.uid())
     and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = other)
   limit 1;
  if cid is null then
    insert into public.conversations (kind) values ('direct') returning id into cid;
    insert into public.conversation_members (conversation_id, user_id) values (cid, auth.uid()), (cid, other);
  end if;
  return cid;
end $$;

-- Aufgaben: Gäste sehen alle Aufgaben und wer eingetragen ist
drop policy if exists "t_select" on public.tasks;
create policy "t_select" on public.tasks for select using (public.is_member() or public.is_guest());
drop policy if exists "ta_select" on public.task_assignees;
create policy "ta_select" on public.task_assignees for select using (public.is_member() or public.is_guest());

create or replace function public.task_signup(tid uuid, join_task boolean, perm boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  if not (public.is_member() or public.is_guest()) then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid;
  if join_task then
    if not t.self_signup and not public.is_admin() then raise exception 'Für diese Aufgabe teilt der Admin ein.'; end if;
    if (select count(*) from public.task_assignees where task_id = tid) >= t.people_needed then
      raise exception 'Es sind schon genug Leute eingetragen.'; end if;
    insert into public.task_assignees (task_id, user_id, permanent) values (tid, auth.uid(), coalesce(perm, false)) on conflict do nothing;
  else
    delete from public.task_assignees where task_id = tid and user_id = auth.uid();
  end if;
end $$;

create or replace function public.task_set_permanent(tid uuid, perm boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_member() or public.is_guest()) then raise exception 'nicht erlaubt'; end if;
  update public.task_assignees set permanent = perm where task_id = tid and user_id = auth.uid();
  if not found then raise exception 'Du bist bei dieser Aufgabe nicht eingetragen.'; end if;
end $$;

-- Abhaken: Mitglieder wie bisher, Gäste nur Aufgaben, für die sie eingetragen sind
create or replace function public.task_set_done(tid uuid, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nid uuid; nd date;
begin
  if not (public.is_member()
          or (public.is_guest() and exists (select 1 from public.task_assignees where task_id = tid and user_id = auth.uid()))) then
    raise exception 'Gäste können nur Aufgaben abhaken, für die sie eingetragen sind.'; end if;
  select * into t from public.tasks where id = tid for update;
  if done then
    if t.status = 'erledigt' then return; end if;
    update public.tasks set status = 'erledigt', done_by = auth.uid(), done_at = now() where id = tid;
    if t.recurrence <> 'none' then
      nd := coalesce(t.due_date, current_date) + case t.recurrence
        when 'daily' then interval '1 day' when 'weekly' then interval '7 days'
        when 'biweekly' then interval '14 days' else interval '1 month' end;
      insert into public.tasks (title, description, category, horse_id, due_date, recurrence, people_needed, self_signup, created_by)
        values (t.title, t.description, t.category, t.horse_id, nd, t.recurrence, t.people_needed, t.self_signup, t.created_by)
        returning id into nid;
      -- fest eingeteilt: alle bleiben; selbst eingetragen: nur wer "dauerhaft" gewählt hat
      insert into public.task_assignees (task_id, user_id, permanent)
        select nid, user_id, permanent from public.task_assignees
         where task_id = tid and (not t.self_signup or permanent);
    end if;
  else
    update public.tasks set status = 'offen', done_by = null, done_at = null where id = tid;
  end if;
end $$;

-- Danke-Herzen: Gäste können sich bedanken und sehen Dank an sich
drop policy if exists "th_select" on public.thanks;
create policy "th_select" on public.thanks for select using (public.is_member() or to_user = auth.uid() or from_user = auth.uid());
drop policy if exists "th_insert" on public.thanks;
create policy "th_insert" on public.thanks for insert with check ((public.is_member() or public.is_guest()) and from_user = auth.uid() and to_user <> auth.uid());

commit;
