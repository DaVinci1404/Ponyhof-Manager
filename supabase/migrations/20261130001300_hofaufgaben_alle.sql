-- Alle Mitglieder dürfen Hof-Aufgaben anlegen (vorher nur Admin).
-- Futter, Mist und Stallmiete (hof_log, rent_payments) bleiben beim Admin.
begin;
drop policy if exists "t_insert" on public.tasks;
create policy "t_insert" on public.tasks for insert with check (public.is_member());
commit;
