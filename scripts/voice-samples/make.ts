// Аудиопримеры голосового Ивана: один и тот же звонок клиента с Авито, ответы двух
// моделей (Opus 4.8 — «≈8 ₽/мин», Sonnet 5.5 — «≈3–5 ₽/мин»), озвучка Яндекс SpeechKit.
// Варианты 5 и 3 ₽ отличаются только тем, чего клиент не слышит, поэтому запись у них одна.
//
//   npx tsx --tsconfig tsconfig.json scripts/voice-samples/make.ts
//
// Нужно в .env.local: ANTHROPIC_API_KEY, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// YANDEX_SPEECHKIT_API_KEY (+ YANDEX_FOLDER_ID, если ключ не сервисного аккаунта).
// Результат: scripts/voice-samples/out/*.wav и transcript.md (папка в .gitignore).
// Номер телефона в диалоге выдуманный.

import { mkdirSync, writeFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from '../evals/ivan/env'

const env = loadEnv()
const OUT = 'scripts/voice-samples/out'
const RATE = 22050

const GREETING = 'Здравствуйте! Это Иван, виртуальный помощник M-Glass. Разговор записывается. Чем могу помочь?'
const CLIENT = [
  'Алло, здравствуйте. Я по объявлению на Авито. Мне нужно зеркало в ванную с подсветкой. Сколько стоит?',
  'Ну примерно метр двадцать на восемьдесят.',
  'Ремонт ещё идёт, плитку уже положили.',
  'А можно как-то подешевле? Мне в другом месте дешевле предлагали.',
  'Хорошо. А замер когда можете сделать?',
  'Давайте. Записывайте: восемь, девятьсот шестнадцать, сто двадцать три, сорок пять, шестьдесят семь.',
]

const VOICE_RULES = `ГОЛОСОВОЙ РЕЖИМ. Сейчас ты говоришь с клиентом по телефону, а не пишешь в чат.
- Одна-две короткие фразы за ход, до 15 секунд речи, один вопрос максимум.
- Разговорный русский, без списков, ссылок, смайликов, скобок и сокращений. Числа пиши словами, как произносишь.
- Цену не называешь никогда: точный расчёт после размеров пришлёт менеджер в WhatsApp в течение 15 минут.
- Замер не подтверждаешь: собираешь удобные дни и адрес, время подтверждает менеджер.
- Размеры и телефон повтори клиенту для проверки.
- Когда портрет собран (изделие, размеры, готовность чистовой, телефон) — скажи, что передаёшь менеджеру, и попрощайся.
Ответь только текстом реплики, которую произнесёшь.`

type Variant = { file: string; title: string; model: string; extra: Record<string, unknown> }
const VARIANTS: Variant[] = [
  { file: 'ivan-opus-4-8_8rub', title: 'Opus 4.8 (≈8 ₽/мин)', model: 'claude-opus-4-8', extra: {} },
  { file: 'ivan-sonnet-5-5_3-5rub', title: 'Sonnet 5.5 (≈3–5 ₽/мин)', model: 'claude-sonnet-5-5',
    extra: { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } } },
]

async function tts(text: string, voice: string): Promise<Buffer> {
  const body = new URLSearchParams({ text, lang: 'ru-RU', voice, format: 'lpcm', sampleRateHertz: String(RATE) })
  if (env.YANDEX_FOLDER_ID) body.set('folderId', env.YANDEX_FOLDER_ID)
  const res = await fetch('https://tts.api.cloud.yandex.net/speech/v1/tts:synthesize', {
    method: 'POST', headers: { Authorization: `Api-Key ${env.YANDEX_SPEECHKIT_API_KEY}` }, body,
  })
  if (!res.ok) throw new Error(`SpeechKit ${res.status}: ${await res.text()}`)
  return Buffer.from(await res.arrayBuffer())
}

function wav(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}
const pause = (sec: number) => Buffer.alloc(Math.round(RATE * sec) * 2)

async function main() {
  for (const k of ['ANTHROPIC_API_KEY', 'YANDEX_SPEECHKIT_API_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
    if (!env[k]) throw new Error(`Нет ${k} в .env.local`)
  }
  const { PERSONA } = await import('@/lib/ai-tools/avitoManagerRuntime')
  const { loadBotKnowledge } = await import('@/lib/knowledge/aiKnowledge')
  const knowledge = await loadBotKnowledge(createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY))
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const system: Anthropic.TextBlockParam[] = [
    { type: 'text', text: PERSONA },
    { type: 'text', text: `БАЗА ЗНАНИЙ M-GLASS:\n${knowledge}`, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: VOICE_RULES },
  ]
  mkdirSync(OUT, { recursive: true })
  let md = '# Голосовой Иван: один звонок, две модели\n\nНомер телефона в диалоге выдуманный.\n'

  for (const v of VARIANTS) {
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: '(звонок принят)' }, { role: 'assistant', content: GREETING }]
    const lines: { who: 'Иван' | 'Клиент'; text: string; ms?: number }[] = [{ who: 'Иван', text: GREETING }]
    for (const c of CLIENT) {
      messages.push({ role: 'user', content: c })
      lines.push({ who: 'Клиент', text: c })
      const t0 = Date.now()
      const res = await anthropic.messages.create({ model: v.model, max_tokens: 400, system, messages, ...v.extra } as Anthropic.MessageCreateParamsNonStreaming)
      const reply = res.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join(' ').trim()
      messages.push({ role: 'assistant', content: reply })
      lines.push({ who: 'Иван', text: reply, ms: Date.now() - t0 })
    }
    const parts: Buffer[] = []
    for (const l of lines) parts.push(await tts(l.text, l.who === 'Иван' ? 'filipp' : 'alena'), pause(0.6))
    writeFileSync(`${OUT}/${v.file}.wav`, wav(Buffer.concat(parts)))
    md += `\n## ${v.title}\n\n` + lines.map(l => `- **${l.who}:** ${l.text}${l.ms ? ` _(ответ модели ${(l.ms / 1000).toFixed(1)} с)_` : ''}`).join('\n') + '\n'
    console.log(`✓ ${v.file}.wav`)
  }
  writeFileSync(`${OUT}/transcript.md`, md)
  console.log(`Готово: ${OUT}`)
}

main().catch(e => { console.error(e); process.exit(1) })
