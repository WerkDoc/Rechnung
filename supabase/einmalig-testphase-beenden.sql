-- =====================================================================
-- WERKDOC – TESTPHASE BEENDEN (EINMALIG, 02.12.2026)
-- Entfernt alle Testbelege (Rechnungen, Angebote, Kostenvoranschläge) und
-- alle Testaufträge und setzt die Belegzähler zurück. Die nächste Rechnung
-- wird dann RE-001/2026 (bzw. AN-001/…, KV-001/…).
--
-- BLEIBT UNVERÄNDERT: Kunden, Ausgaben (inkl. der importierten Ersatzteil-
-- Belege und ihrer Bilder), Teile, Firmendaten.
--
-- Vorher wird alles Gelöschte in zwei Sicherungstabellen kopiert
-- (wb_sicherung_testphase_records / _nummern). Die kannst du später im
-- Table Editor löschen, wenn alles passt.
--
-- Ausführen: Supabase (WerkDoc-Projekt zalniuqiberpnzgbbufk) → SQL Editor →
-- New query → alles einfügen → Run. NUR EINMAL ausführen – danach gibt es
-- echte Rechnungen, und die dürfen nie gelöscht werden.
-- =====================================================================
begin;

-- nur dein eigenes Konto (das mit der Website-Anbindung)
create temp table _konto on commit drop as
  select distinct user_id from public.wb_website_zugang;
do $$ begin
  if (select count(*) from _konto) <> 1 then
    raise exception 'Abbruch: Konto nicht eindeutig gefunden (wb_website_zugang)';
  end if;
end $$;

-- 1) Sicherung
create table public.wb_sicherung_testphase_records as
  select * from public.wb_records
   where user_id in (select user_id from _konto)
     and coll in ('rechnungen', 'auftraege') and not coalesce(deleted, false);
create table public.wb_sicherung_testphase_nummern as
  select * from public.wb_nummern where user_id in (select user_id from _konto);
alter table public.wb_sicherung_testphase_records enable row level security;
alter table public.wb_sicherung_testphase_nummern enable row level security;

-- 2) Testbelege und Testaufträge als gelöscht markieren.
--    data = null, damit auch die Website-Nummernvergabe sie nicht mehr mitzählt.
--    Neues upd/updated_at → alle Geräte holen die Löschung beim nächsten Abgleich.
alter table public.wb_records disable trigger wb_rechnung_schutz;
update public.wb_records
   set deleted = true, data = null,
       upd = (extract(epoch from clock_timestamp()) * 1000)::bigint, updated_at = now()
 where user_id in (select user_id from _konto)
   and coll in ('rechnungen', 'auftraege') and not coalesce(deleted, false);
alter table public.wb_records enable trigger wb_rechnung_schutz;   -- Schutz sofort wieder an

-- 3) Zähler zurücksetzen (Rechnung, Angebot, KVA – alle Jahre)
delete from public.wb_nummern where user_id in (select user_id from _konto);

-- Kontrolle: was wurde entfernt?
select coll, coalesce(data->>'typ', '-') as typ, count(*) as entfernt
  from public.wb_sicherung_testphase_records group by 1, 2 order by 1, 2;

commit;
