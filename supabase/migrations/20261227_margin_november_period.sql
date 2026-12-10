-- Correct only rows of the historically misspelled tab. Normal sync refreshes sale_id.
update public.margin_book_rows old
set ledger_month = '2026-11', external_key = 'marja:2026-11:' || old.row_no
where old.ledger_month = '2626-11' and trim(old.tab) = 'Ноябрь 2626'
  and old.external_key = 'marja:2626-11:' || old.row_no
  and not exists (select 1 from public.margin_book_rows current_row
    where current_row.external_key = 'marja:2026-11:' || old.row_no);

-- A sync may already have imported the corrected period. Keep that copy authoritative.
update public.margin_book_rows old set voided = true
where old.ledger_month = '2626-11' and trim(old.tab) = 'Ноябрь 2626'
  and old.external_key = 'marja:2626-11:' || old.row_no and not old.voided
  and exists (select 1 from public.margin_book_rows current_row
    where current_row.external_key = 'marja:2026-11:' || old.row_no);
