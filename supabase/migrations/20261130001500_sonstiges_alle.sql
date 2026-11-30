-- Auch "Sonstiges" im Hof-Verlauf dürfen alle Mitglieder eintragen. Stallmiete bleibt beim Admin.
begin;
drop policy if exists "h_insert" on public.hof_log;
create policy "h_insert" on public.hof_log for insert
  with check (public.is_admin() or (public.is_member() and created_by = auth.uid()));
commit;
