-- "Ja" bei einem freien Dienst bedeutet ab jetzt "übernehmen".
-- Bestehende Ja-Stimmen für kommende, noch freie Dienste werden einmalig zu festen Diensten (wer zuerst Ja gesagt hat).
insert into public.duty_assignments (slot_id, date, user_id, assigned_by)
select distinct on (v.slot_id, v.date) v.slot_id, v.date, v.user_id, v.user_id
  from public.duty_votes v
 where v.answer = 'ja' and v.date >= current_date
   and not exists (select 1 from public.duty_assignments a where a.slot_id = v.slot_id and a.date = v.date)
 order by v.slot_id, v.date, v.updated_at
returning (select label from public.duty_slots s where s.id = slot_id) as dienst, date, (select display_name from public.profiles p where p.id = user_id) as person;
