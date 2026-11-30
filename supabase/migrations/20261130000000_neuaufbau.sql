begin;
-- Ponyhof-Manager: Neuaufbau der Datenbank
-- Die alten Tabellen waren leer; Pferde (horses) und Profile (profiles) bleiben erhalten.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- Aufräumen (alle leer) ----------
drop table if exists public.task_comments cascade;
drop table if exists public.tasks cascade;
drop table if exists public.messages cascade;
drop table if exists public.conversation_members cascade;
drop table if exists public.conversations cascade;
drop table if exists public.feeding_duties cascade;
drop table if exists public.absences cascade;
drop table if exists public.activity_log cascade;
drop trigger if exists protect_profile_changes on public.profiles;
drop function if exists public.protect_task_update() cascade;
drop function if exists public.protect_profile() cascade;

-- ---------- Profile ----------
alter table public.profiles drop column if exists horse_id;
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists calendar_token uuid not null default gen_random_uuid();
alter table public.profiles alter column role set default 'member';
update public.profiles set role = 'member' where role is null or role not in ('admin','member');
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','member'));
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;
update public.profiles set display_name = 'Aileen' where display_name = 'aileen.hennecke';

create or replace function public.create_user_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, email, must_change_password)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)),
          new.email,
          coalesce((new.raw_user_meta_data->>'must_change_password')::boolean, false))
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin')
$$;

-- Mitglieder dürfen Rolle, Status und Kalender-Token nicht selbst ändern
create or replace function public.protect_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    new.role := old.role; new.active := old.active; new.email := old.email;
    new.calendar_token := old.calendar_token;
  end if;
  return new;
end $$;
create trigger protect_profile_changes before update on public.profiles
  for each row execute function public.protect_profile();

drop policy if exists "Profiles visible to team" on public.profiles;
drop policy if exists "Own profile or admin update" on public.profiles;
create policy "profiles_select" on public.profiles for select using (public.is_member());
create policy "profiles_update" on public.profiles for update using (id = auth.uid() or public.is_admin());

-- Den eigenen Kalender-Token darf nur man selbst sehen: Spalte für andere ausblenden
revoke select, update on public.profiles from anon, authenticated;
grant select (id, display_name, role, active, phone, email, must_change_password, created_at) on public.profiles to authenticated;
grant update (display_name, phone, must_change_password, role, active) on public.profiles to authenticated;
create or replace function public.my_calendar_token() returns uuid
language sql stable security definer set search_path = '' as $$
  select calendar_token from public.profiles where id = auth.uid()
$$;
create or replace function public.renew_calendar_token() returns uuid
language sql security definer set search_path = '' as $$
  update public.profiles set calendar_token = gen_random_uuid() where id = auth.uid() returning calendar_token
$$;

-- ---------- Pferde ----------
alter table public.horses add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.horses add column if not exists kind text not null default 'Pferd';
alter table public.horses add column if not exists breed text;
alter table public.horses add column if not exists birth_year int;
alter table public.horses add column if not exists photo_path text;
alter table public.horses add column if not exists hay_morning numeric;
alter table public.horses add column if not exists hay_noon numeric;
alter table public.horses add column if not exists hay_evening numeric;
alter table public.horses add column if not exists feed text;
alter table public.horses add column if not exists notes text;
alter table public.horses add column if not exists updated_at timestamptz not null default now();
update public.horses set owner_id = '3b2a166c-8efc-47ef-97f1-5e72d27f47fe', kind = 'Pony' where name = 'Vinci' and owner_id is null;
update public.horses set kind = 'Pony' where name = 'Fabius';

drop policy if exists "Team reads horses" on public.horses;
drop policy if exists "Admin manages horses" on public.horses;
create policy "horses_select" on public.horses for select using (public.is_member());
create policy "horses_insert" on public.horses for insert with check (public.is_admin());
create policy "horses_update" on public.horses for update using (public.is_admin() or owner_id = auth.uid());
create policy "horses_delete" on public.horses for delete using (public.is_admin());

create or replace function public.protect_horse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then new.owner_id := old.owner_id; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger protect_horse_changes before update on public.horses
  for each row execute function public.protect_horse();

create or replace function public.can_edit_horse(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (select 1 from public.horses where id = h and owner_id = auth.uid())
$$;

create table public.training_plan (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  activity text not null,
  duration_min int,
  notes text,
  created_at timestamptz not null default now()
);
create table public.training_log (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  date date not null default current_date,
  activity text not null,
  duration_min int,
  notes text,
  author_id uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- Wochenend-Dienste ----------
create table public.duty_slots (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  sort int not null default 0,
  active boolean not null default true
);
insert into public.duty_slots (label, weekday, start_time, sort) values
  ('Freitagabend', 5, '18:00', 1),
  ('Samstagmorgen', 6, '08:00', 2),
  ('Samstagabend', 6, '18:00', 3),
  ('Sonntagmorgen', 7, '08:00', 4),
  ('Sonntagabend', 7, '18:00', 5);

create table public.duty_votes (
  slot_id uuid not null references public.duty_slots(id) on delete cascade,
  date date not null,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  answer text not null check (answer in ('ja','vielleicht','nein')),
  updated_at timestamptz not null default now(),
  primary key (slot_id, date, user_id)
);
create table public.duty_assignments (
  slot_id uuid not null references public.duty_slots(id) on delete cascade,
  date date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (slot_id, date)
);

-- ---------- Hilfe-Anfragen ----------
create table public.help_requests (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  horse_id uuid references public.horses(id) on delete set null,
  date date not null default current_date,
  what text not null,
  status text not null default 'offen' check (status in ('offen','übernommen','zurückgezogen')),
  taken_by uuid references public.profiles(id) on delete set null,
  taken_at timestamptz,
  created_at timestamptz not null default now()
);
create or replace function public.take_help_request(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  update public.help_requests set status = 'übernommen', taken_by = auth.uid(), taken_at = now()
   where id = rid and status = 'offen';
  if not found then raise exception 'Diese Anfrage ist schon vergeben.'; end if;
end $$;

-- ---------- Chat ----------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('group','direct')),
  title text,
  created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  content text not null check (length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at desc);
insert into public.conversations (kind, title) values ('group', 'Stallchat');

create or replace function public.can_see_conversation(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member() and exists (
    select 1 from public.conversations x where x.id = c and
      (x.kind = 'group' or exists (select 1 from public.conversation_members m where m.conversation_id = c and m.user_id = auth.uid())))
$$;
-- Direktchat mit einer Person öffnen oder anlegen
create or replace function public.open_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if not public.is_member() or other = auth.uid() then raise exception 'nicht erlaubt'; end if;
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
create table public.chat_reads (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- ---------- Aufgaben ----------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null default 'stall' check (category in ('stall','hof','pferd')),
  horse_id uuid references public.horses(id) on delete set null,
  due_date date,
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekly','biweekly','monthly')),
  people_needed int not null default 1 check (people_needed between 1 and 20),
  self_signup boolean not null default true,
  status text not null default 'offen' check (status in ('offen','erledigt')),
  done_by uuid references public.profiles(id) on delete set null,
  done_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.task_assignees (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (task_id, user_id)
);

create or replace function public.task_signup(tid uuid, join_task boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
  select * into t from public.tasks where id = tid;
  if join_task then
    if not t.self_signup and not public.is_admin() then raise exception 'Für diese Aufgabe teilt der Admin ein.'; end if;
    if (select count(*) from public.task_assignees where task_id = tid) >= t.people_needed then
      raise exception 'Es sind schon genug Leute eingetragen.'; end if;
    insert into public.task_assignees values (tid, auth.uid()) on conflict do nothing;
  else
    delete from public.task_assignees where task_id = tid and user_id = auth.uid();
  end if;
end $$;

create or replace function public.task_set_done(tid uuid, done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; nid uuid; nd date;
begin
  if not public.is_member() then raise exception 'nicht erlaubt'; end if;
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
      if not t.self_signup then
        insert into public.task_assignees select nid, user_id from public.task_assignees where task_id = tid;
      end if;
    end if;
  else
    update public.tasks set status = 'offen', done_by = null, done_at = null where id = tid;
  end if;
end $$;

-- ---------- Kalender ----------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type text not null default 'stall' check (type in ('hufschmied','tierarzt','stall','training','sonstiges')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  horse_id uuid references public.horses(id) on delete set null,
  location text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.absences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  start_date date not null,
  end_date date not null,
  note text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- ---------- Hof (Admin) und Wünsche ----------
create table public.hof_log (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('futter','mist','sonstiges')),
  date date not null default current_date,
  title text not null,
  amount text,
  supplier text,
  cost numeric,
  notes text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  notes text,
  priority text not null default 'normal' check (priority in ('dringend','normal','irgendwann')),
  status text not null default 'offen' check (status in ('offen','erledigt')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- Push ----------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ---------- Rechte (Row Level Security) ----------
do $$ declare t text; begin
  foreach t in array array['training_plan','training_log','duty_slots','duty_votes','duty_assignments','help_requests',
    'conversations','conversation_members','messages','chat_reads','tasks','task_assignees','events','absences',
    'hof_log','wishes','push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy "tp_select" on public.training_plan for select using (public.is_member());
create policy "tp_write" on public.training_plan for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));
create policy "tl_select" on public.training_log for select using (public.is_member());
create policy "tl_write" on public.training_log for all using (public.can_edit_horse(horse_id)) with check (public.can_edit_horse(horse_id));

create policy "ds_select" on public.duty_slots for select using (public.is_member());
create policy "ds_admin" on public.duty_slots for all using (public.is_admin()) with check (public.is_admin());
create policy "dv_select" on public.duty_votes for select using (public.is_member());
create policy "dv_own" on public.duty_votes for all using (user_id = auth.uid() and public.is_member()) with check (user_id = auth.uid() and public.is_member());
create policy "da_select" on public.duty_assignments for select using (public.is_member());
create policy "da_insert" on public.duty_assignments for insert with check (public.is_admin() or (public.is_member() and user_id = auth.uid()));
create policy "da_update" on public.duty_assignments for update using (public.is_admin());
create policy "da_delete" on public.duty_assignments for delete using (public.is_admin() or user_id = auth.uid());

create policy "hr_select" on public.help_requests for select using (public.is_member());
create policy "hr_insert" on public.help_requests for insert with check (public.is_member() and created_by = auth.uid());
create policy "hr_update" on public.help_requests for update using (created_by = auth.uid() or public.is_admin());
create policy "hr_delete" on public.help_requests for delete using (created_by = auth.uid() or public.is_admin());

create policy "c_select" on public.conversations for select using (public.can_see_conversation(id));
create policy "cm_select" on public.conversation_members for select using (public.can_see_conversation(conversation_id));
create policy "m_select" on public.messages for select using (public.can_see_conversation(conversation_id));
create policy "m_insert" on public.messages for insert with check (sender_id = auth.uid() and public.can_see_conversation(conversation_id));
create policy "m_delete" on public.messages for delete using (sender_id = auth.uid() or public.is_admin());
create policy "cr_own" on public.chat_reads for all using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_see_conversation(conversation_id));

create policy "t_select" on public.tasks for select using (public.is_member());
create policy "t_insert" on public.tasks for insert with check (public.is_member() and (category <> 'hof' or public.is_admin()));
create policy "t_update" on public.tasks for update using (public.is_admin() or created_by = auth.uid());
create policy "t_delete" on public.tasks for delete using (public.is_admin() or created_by = auth.uid());
create policy "ta_select" on public.task_assignees for select using (public.is_member());
create policy "ta_manage" on public.task_assignees for all
  using (public.is_admin() or exists (select 1 from public.tasks t where t.id = task_id and t.created_by = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.tasks t where t.id = task_id and t.created_by = auth.uid()));

create policy "e_select" on public.events for select using (public.is_member());
create policy "e_insert" on public.events for insert with check (public.is_member());
create policy "e_change" on public.events for update using (public.is_admin() or created_by = auth.uid());
create policy "e_delete" on public.events for delete using (public.is_admin() or created_by = auth.uid());
create policy "a_select" on public.absences for select using (public.is_member());
create policy "a_own" on public.absences for all using (user_id = auth.uid() or public.is_admin()) with check (public.is_member() and (user_id = auth.uid() or public.is_admin()));

create policy "h_select" on public.hof_log for select using (public.is_member());
create policy "h_admin" on public.hof_log for all using (public.is_admin()) with check (public.is_admin());
create policy "w_select" on public.wishes for select using (public.is_member());
create policy "w_insert" on public.wishes for insert with check (public.is_member());
create policy "w_change" on public.wishes for update using (public.is_admin() or created_by = auth.uid());
create policy "w_delete" on public.wishes for delete using (public.is_admin() or created_by = auth.uid());

create policy "ps_own" on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Echtzeit für Chat und Hilfe-Anfragen ----------
alter publication supabase_realtime add table public.messages, public.help_requests, public.duty_assignments, public.duty_votes;

-- ---------- Pferdefotos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pferde', 'pferde', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "pferde_read" on storage.objects for select using (bucket_id = 'pferde' and public.is_member());
create policy "pferde_write" on storage.objects for insert with check (bucket_id = 'pferde' and public.can_edit_horse(((storage.foldername(name))[1])::uuid));
create policy "pferde_update" on storage.objects for update using (bucket_id = 'pferde' and public.can_edit_horse(((storage.foldername(name))[1])::uuid));
create policy "pferde_delete" on storage.objects for delete using (bucket_id = 'pferde' and public.can_edit_horse(((storage.foldername(name))[1])::uuid));

commit;
