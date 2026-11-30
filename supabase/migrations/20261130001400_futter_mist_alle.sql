-- Futterbestellung und Mistabholung dürfen alle Mitglieder eintragen.
-- Löschen/ändern: wer eingetragen hat, oder Admin. "Sonstiges" und Stallmiete bleiben beim Admin.
begin;
drop policy if exists "h_admin" on public.hof_log;
create policy "h_insert" on public.hof_log for insert
  with check (public.is_admin() or (public.is_member() and kind in ('futter','mist') and created_by = auth.uid()));
create policy "h_change" on public.hof_log for update using (public.is_admin() or created_by = auth.uid());
create policy "h_delete" on public.hof_log for delete using (public.is_admin() or created_by = auth.uid());
commit;
