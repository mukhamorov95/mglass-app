// Вложения входящего сообщения Wazzup.
//
// Э2 маршрута docs/intake/INTAKE_ROUTE.md требует, чтобы «заявка с чертежом появилась в
// очереди сама». Прежде чем это строить, оказалось, что чертежей в базе нет вовсе:
// обработчик читал `msg.attachments` — массива с таким именем Wazzup не присылает.
// Файл приходит как `contentUri` на самом сообщении, а вид — в `type`. Поэтому колонка
// `attachments_json` была пуста у ВСЕХ 16 796 входящих сообщений, в том числе у 281
// файла и 1 139 фото (замер 03.12.2026). Сам адрес не потерян — он лежит в
// `raw_payload_json`, откуда строки и дозаполняются.
//
// Массив `attachments` всё равно разбираем: у части каналов он встречается, и терять
// его из-за того, что сегодня приходит другая форма, незачем.

export type WazzupAttachment = {
  /** Вид вложения, уже нормализованный: photo | audio | video | file. */
  kind: 'photo' | 'audio' | 'video' | 'file'
  /** Адрес файла у Wazzup. Ссылка живёт ограниченное время — качать надо сразу. */
  uri: string
  /** Имя файла, если канал его дал: по нему видно, чертёж это или фото объекта. */
  name?: string
}

const KIND_BY_TYPE: Record<string, WazzupAttachment['kind']> = {
  image: 'photo', photo: 'photo', picture: 'photo', sticker: 'photo',
  audio: 'audio', voice: 'audio', ptt: 'audio',
  video: 'video',
  document: 'file', file: 'file',
}

export function attachmentKind(type: unknown): WazzupAttachment['kind'] | null {
  const t = String(type ?? '').toLowerCase()
  if (!t) return null
  return KIND_BY_TYPE[t] ?? null
}

const str = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s : null
}

// Имя файла из адреса: Wazzup отдаёт его в пути, иногда с query-хвостом.
function nameFromUri(uri: string): string | undefined {
  try {
    const path = uri.split('?')[0].split('#')[0]
    const last = path.split('/').filter(Boolean).pop()
    return last && /\.[a-z0-9]{2,5}$/i.test(last) ? decodeURIComponent(last) : undefined
  } catch { return undefined }
}

/**
 * Вложения сообщения. Пустой массив — вложений действительно нет; `null` не возвращаем,
 * чтобы «не разобрали» и «не было» не выглядели одинаково у читателя.
 */
export function extractAttachments(msg: Record<string, unknown> | null | undefined): WazzupAttachment[] {
  if (!msg) return []
  const out: WazzupAttachment[] = []
  const seen = new Set<string>()

  const push = (kind: WazzupAttachment['kind'], uri: string, name?: string) => {
    if (seen.has(uri)) return
    seen.add(uri)
    out.push({ kind, uri, ...(name ? { name } : {}) })
  }

  // Форма, которая приходит на самом деле: contentUri + type на сообщении.
  const uri = str(msg.contentUri) ?? str(msg.contentUrl)
  if (uri) {
    // Тип сообщения — единственный признак вида; текстовое сообщение с файлом
    // бывает («вот чертёж» + вложение), поэтому 'text' трактуем как файл.
    push(attachmentKind(msg.type) ?? 'file', uri, str(msg.fileName) ?? nameFromUri(uri))
  }

  // Форма из документации: массив attachments.
  const arr = Array.isArray(msg.attachments) ? msg.attachments : []
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue
    const a = raw as Record<string, unknown>
    const u = str(a.contentUri) ?? str(a.contentUrl) ?? str(a.url) ?? str(a.uri)
    if (!u) continue
    push(attachmentKind(a.type) ?? 'file', u, str(a.name) ?? str(a.fileName) ?? nameFromUri(u))
  }
  return out
}

/** Вид сообщения по его типу и вложениям — для колонки message_type. */
export function messageType(msg: Record<string, unknown> | null | undefined): string {
  if (!msg) return 'unknown'
  const declared = attachmentKind(msg.type)
  if (declared) return declared
  const att = extractAttachments(msg)
  if (att.length > 0) return att[0].kind
  if (str(msg.text)) return 'text'
  return 'unknown'
}

/**
 * Есть ли вложение, которое стоит отдать разборщику (Э3): фото или файл.
 *
 * По расширению отобрать нельзя: адреса Wazzup приходят без него (на проде 03.12.2026
 * имя не выводится ни у одной из 2 082 строк с файлом). Поэтому файл неизвестного вида —
 * кандидат, а не отказ: что это за файл, видно только после скачивания, и решает это
 * разборщик. Голос и видео отсекаем — чертежей там не бывает.
 */
export function hasDrawingLikeAttachment(att: WazzupAttachment[]): boolean {
  return att.some(a => a.kind === 'photo' || a.kind === 'file')
}
