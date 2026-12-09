-- Б4: платёжка клиента становится данными, а не только файлом (маршрут бухгалтерии).
-- Клиент вписывает номер, дату и сумму рядом с файлом в кабинете. Это ЗАЯВЛЕНИЕ клиента:
-- факт оплаты по-прежнему ставит выписка банка, а эти поля помогают бухгалтеру найти платёж
-- и видеть «клиент говорит, что заплатил вот этим». В печатный УПД они не попадают.
alter table public.invoices
  add column if not exists payment_doc_no text,
  add column if not exists payment_doc_date date,
  add column if not exists payment_doc_amount numeric(14,2);

comment on column public.invoices.payment_doc_no is 'Номер платёжного поручения со слов клиента (кабинет). Факт — только выписка банка.';
comment on column public.invoices.payment_doc_date is 'Дата платёжного поручения со слов клиента.';
comment on column public.invoices.payment_doc_amount is 'Сумма платёжного поручения со слов клиента.';
