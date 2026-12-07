-- Kostenübersicht je Pferd: nur für die Besitzerin sichtbar und änderbar
begin;
create or replace function public.owns_horse(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses where id = h and owner_id = auth.uid())
$$;
grant execute on function public.owns_horse(uuid) to authenticated;

create table public.horse_costs (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  date date not null default current_date,
  category text not null check (category in ('kraftfutter','heu','einstreu','tierarzt','hufschmied','ausruestung','versicherung','stallmiete','training','sonstiges')),
  amount numeric(10,2) not null check (amount > 0),
  note text,
  rec_id uuid,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.horse_costs (horse_id, date desc);
create unique index horse_costs_rec_month on public.horse_costs (rec_id, date) where rec_id is not null;

-- Feste monatliche Kosten (z. B. Stallmiete, Versicherung)
create table public.horse_cost_rec (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  category text not null,
  amount numeric(10,2) not null check (amount > 0),
  note text,
  day smallint not null default 1 check (day between 1 and 28),
  start_date date not null default current_date,
  stop_date date,
  created_at timestamptz not null default now()
);

alter table public.horse_costs enable row level security;
alter table public.horse_cost_rec enable row level security;
create policy "costs_owner" on public.horse_costs for all using (public.owns_horse(horse_id)) with check (public.owns_horse(horse_id));
create policy "costrec_owner" on public.horse_cost_rec for all using (public.owns_horse(horse_id)) with check (public.owns_horse(horse_id));
grant select, insert, update, delete on public.horse_costs, public.horse_cost_rec to authenticated;
revoke all on public.horse_costs, public.horse_cost_rec from anon;
commit;
