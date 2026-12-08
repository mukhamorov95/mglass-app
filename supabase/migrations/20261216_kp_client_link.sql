-- КП по ссылке для клиента (розница): клиент открывает КП без логина, крутит конфигуратор
-- душевой на своих размерах и сохраняет свой вариант. Доступ — только по токену,
-- читает и пишет сервер (/api/public/kp/r/[token]) через service role.
alter table public.commercial_proposals
  add column if not exists public_token        text,
  add column if not exists public_opened_at    timestamptz,
  add column if not exists client_variant      jsonb,        -- {config, price, at}: вариант из конфигуратора, цена посчитана сервером
  add column if not exists client_response     jsonb;        -- {action: approve|question, comment, at}

create unique index if not exists commercial_proposals_public_token_uidx
  on public.commercial_proposals (public_token) where public_token is not null;
