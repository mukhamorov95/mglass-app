-- Вложения Wazzup: дозаполнить attachments_json из сырого payload.
--
-- Обработчик читал `msg.attachments` — массива с таким именем Wazzup не присылает: файл
-- приходит как `contentUri` на самом сообщении. Поэтому колонка была пуста у ВСЕХ входящих
-- сообщений, в том числе у 281 файла и 1 139 фото (замер 03.12.2026). Адрес не потерян —
-- он лежит в raw_payload_json, откуда строки и дозаполняются.
--
-- Форма записи повторяет lib/wazzup/attachments.ts (kind/uri/name): читатель один, значит
-- и форма одна. Вид берём из type сообщения, как это делает модуль; имя — из пути адреса.
-- Пишем только там, где колонка пуста: строки, разобранные новым кодом, не трогаем.

update public.avito_messages_raw m
set attachments_json = jsonb_build_array(
  jsonb_strip_nulls(jsonb_build_object(
    'kind', case lower(coalesce(m.raw_payload_json->>'type', ''))
              when 'image'    then 'photo'
              when 'photo'    then 'photo'
              when 'picture'  then 'photo'
              when 'sticker'  then 'photo'
              when 'audio'    then 'audio'
              when 'voice'    then 'audio'
              when 'ptt'      then 'audio'
              when 'video'    then 'video'
              when 'document' then 'file'
              when 'file'     then 'file'
              else 'file'
            end,
    'uri', m.raw_payload_json->>'contentUri',
    -- Имя только когда в хвосте пути действительно есть расширение: иначе выдумывать
    -- имя файла значит врать читателю о том, что это за вложение.
    'name', nullif(
      (regexp_match(split_part(split_part(m.raw_payload_json->>'contentUri', '?', 1), '#', 1),
                    '([^/]+\.[A-Za-z0-9]{2,5})$'))[1], '')
  ))
)
where m.attachments_json is null
  and nullif(trim(coalesce(m.raw_payload_json->>'contentUri', '')), '') is not null;
