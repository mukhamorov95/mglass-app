import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'

const derive = promisify(scrypt)
export const lifetime = 12 * 60 * 60
export const pinKey = 'owner_pin_v1'

function mac(value: string) {
  const key = process.env.VLAD_SUPABASE_SERVICE_KEY
  if (!key) throw Error('Missing signing key')
  return createHmac('sha256', key).update(value).digest('hex')
}

const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(mac('check:' + a)), Buffer.from(mac('check:' + b)))

export async function encodePin(pin: string, salt = randomBytes(16).toString('hex')) {
  const hash = await derive(mac('pin:' + pin), salt, 32) as Buffer
  return salt + '.' + hash.toString('hex')
}

export async function currentPin(db: SupabaseClient): Promise<string | null> {
  const { data, error } = await db.from('vlad_settings').select('value').eq('key', pinKey).maybeSingle()
  if (error) throw Error('PIN unavailable')
  if (!data) return null
  if (typeof data.value !== 'string' || !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(data.value)) throw Error('Invalid PIN record')
  return data.value
}

export async function matches(pin: string, stored: string | null) {
  if (!pin || pin.length > 64) return false
  if (stored === null) return !!process.env.VLAD_PIN && equal(pin, process.env.VLAD_PIN)
  return equal(await encodePin(pin, stored.split('.')[0]), stored)
}

export function ticket(id: string, stored: string | null, expires = Date.now() + lifetime * 1000) {
  return expires + '.' + mac(JSON.stringify(['vlad', id, stored ?? process.env.VLAD_PIN, expires]))
}

export function validTicket(value: string, id: string, stored: string | null) {
  const expires = Number(value.split('.')[0])
  return expires > Date.now() && equal(value, ticket(id, stored, expires))
}

// Reserve before checking credentials. Compare-and-swap prevents concurrent retries.
export async function reserveAttempt(db: SupabaseClient, reset: boolean) {
  const key = reset ? 'pin_reset_attempts' : 'pin_login_attempts'
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db.from('vlad_settings').select('value').eq('key', key).maybeSingle()
    if (error) throw Error('Counter unavailable')
    const now = Date.now()
    const times = ((data?.value?.times ?? []) as number[]).filter(t => t > now - 300000)
    if (times.length >= 5) return false
    const value = { times: [...times, now], revision: randomBytes(16).toString('hex') }
    if (!data) {
      const insert = await db.from('vlad_settings').insert({ key, value })
      if (insert.error?.code === '23505') continue
      if (insert.error) throw Error('Counter unavailable')
    } else {
      const update = await db.from('vlad_settings').update({ value }).eq('key', key)
        .eq('value->>revision', data.value.revision).select('key')
      if (update.error) throw Error('Counter unavailable')
      if (!update.data?.length) continue
    }
    return true
  }
  return false
}
