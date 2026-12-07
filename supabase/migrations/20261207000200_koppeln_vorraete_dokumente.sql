-- Koppel- und Weideplan, Vorrats-Schätzung, Dokumente je Pferd
begin;

-- ---------- Koppeln / Weiden ----------
create table public.paddocks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'weide' check (kind in ('weide','paddock','auslauf','sonstiges')),
  status text not null default 'frei' check (status in ('frei','ruhe','gesperrt')),
  status_note text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create table public.paddock_use (
  id uuid primary key default gen_random_uuid(),
  paddock_id uuid not null references public.paddocks(id) on delete cascade,
  horse_id uuid not null references public.horses(id) on delete cascade,
  date_from date not null default current_date,
  date_to date,
  daytime text not null default 'ganztags' check (daytime in ('ganztags','morgens','nachmittags','nachts')),
  note text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (date_to is null or date_to >= date_from)
);
create index on public.paddock_use (horse_id, date_from);
alter table public.paddocks enable row level security;
alter table public.paddock_use enable row level security;
create policy "pd_select" on public.paddocks for select using (public.is_member() or public.is_guest());
create policy "pd_write" on public.paddocks for all using (public.is_member()) with check (public.is_member());
create policy "pu_select" on public.paddock_use for select using (public.is_member() or public.is_guest());
create policy "pu_write" on public.paddock_use for all using (public.is_member()) with check (public.is_member());

-- ---------- Vorräte (Schätzung "reicht bis") ----------
create table public.supplies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lasts_until date,
  remind_days int not null default 7 check (remind_days between 0 and 60),
  note text,
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  sort int not null default 0
);
alter table public.supplies enable row level security;
create policy "su_select" on public.supplies for select using (public.is_member());
create policy "su_write" on public.supplies for all using (public.is_member()) with check (public.is_member());
insert into public.supplies (name, sort) values ('Heu', 1), ('Stroh / Einstreu', 2);

-- ---------- Dokumente je Pferd ----------
create table public.horse_docs (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  title text not null,
  kind text not null default 'sonstiges' check (kind in ('equidenpass','impfpass','versicherung','roentgen','kaufvertrag','befund','sonstiges')),
  path text not null unique,
  mime text,
  size int,
  shared boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.horse_docs enable row level security;
create or replace function public.can_read_doc(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horse_docs d where d.path = p
    and (public.owns_horse(d.horse_id) or public.is_admin() or (d.shared and public.is_member())))
$$;
grant execute on function public.can_read_doc(text) to authenticated;
create policy "doc_select" on public.horse_docs for select using (public.owns_horse(horse_id) or public.is_admin() or (shared and public.is_member()));
create policy "doc_write" on public.horse_docs for all using (public.owns_horse(horse_id) or public.is_admin()) with check (public.owns_horse(horse_id) or public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dokumente', 'dokumente', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
create policy "dok_read" on storage.objects for select using (bucket_id = 'dokumente' and public.can_read_doc(name));
create policy "dok_write" on storage.objects for insert with check (bucket_id = 'dokumente' and (public.is_admin() or public.owns_horse(((storage.foldername(name))[1])::uuid)));
create policy "dok_delete" on storage.objects for delete using (bucket_id = 'dokumente' and (public.is_admin() or public.owns_horse(((storage.foldername(name))[1])::uuid)));

grant select, insert, update, delete on public.paddocks, public.paddock_use, public.supplies, public.horse_docs to authenticated;
revoke all on public.paddocks, public.paddock_use, public.supplies, public.horse_docs from anon;
commit;
