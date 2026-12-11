create table public.crm_dictation_words (
  user_id uuid not null references auth.users(id) on delete cascade,
  word_key text not null check (length(word_key) between 1 and 120),
  spelling text not null check (length(spelling) between 1 and 120),
  primary key (user_id, word_key)
);
alter table public.crm_dictation_words enable row level security;
revoke all on public.crm_dictation_words from public, anon, authenticated;
grant select,insert,update on public.crm_dictation_words to authenticated;
create policy own_words on public.crm_dictation_words for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
