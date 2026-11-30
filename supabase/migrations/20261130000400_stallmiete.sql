-- Stallmiete: wer hat für welchen Monat bezahlt (pflegt der Admin)
begin;
create table public.rent_payments (
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  marked_by uuid references public.profiles(id) on delete set null default auth.uid(),
  paid_at timestamptz not null default now(),
  primary key (month, user_id)
);
alter table public.rent_payments enable row level security;
create policy "rp_select" on public.rent_payments for select using (user_id = auth.uid() or public.is_admin());
create policy "rp_admin" on public.rent_payments for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, delete on public.rent_payments to authenticated;
revoke all on public.rent_payments from anon;
commit;
