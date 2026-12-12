import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/vlad/pin/route'
import { encodePin, matches, ticket, validTicket } from '@/lib/vlad/pin'

const m = vi.hoisted(() => ({
  user: vi.fn(), sign: vi.fn(), save: vi.fn(), read: vi.fn(), reserve: vi.fn(), logout: vi.fn(),
}))
vi.mock('@/lib/supabase-server', () => ({createClient: () => ({auth:{getUser:m.user}})}))
vi.mock('@/lib/vlad/vladClient', () => ({
  vladDb: () => ({from: () => ({upsert:m.save})}), VLAD_PIN_COOKIE:'test-pin',
}))
vi.mock('@/lib/vlad/pin', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vlad/pin')>(), reserveAttempt:m.reserve, currentPin:m.read,
}))
vi.mock('@supabase/supabase-js', () => ({createClient: () => ({auth:{
  signInWithPassword:m.sign, signOut:m.logout,
  mfa:{getAuthenticatorAssuranceLevel:async () => ({data:{nextLevel:'aal1', currentLevel:'aal1'}})},
}})}))
const owner = {id:'owner',email:'admin@mglass.ru'}
const reset = {action:'reset',password:'fake-password',pin:'053862'}
const post = (body:object) => POST(new NextRequest('https://example.test/api/vlad/pin',{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),
}))
beforeEach(() => {
  vi.stubEnv('VLAD_SUPABASE_SERVICE_KEY','test-only')
  vi.stubEnv('VLAD_PIN','1000')
  m.user.mockResolvedValue({data:{user:owner}})
  m.read.mockResolvedValue(null)
  m.reserve.mockResolvedValue(true)
  m.save.mockResolvedValue({error:null})
  m.sign.mockResolvedValue({data:{user:owner,session:{}},error:null})
})
afterEach(() => {vi.unstubAllEnvs();vi.clearAllMocks()})

describe('Vlad PIN', () => {
  it('requires owner and password', async () => {
    expect((await post({...reset,password:''})).status).toBe(400)
    m.user.mockResolvedValue({data:{user:null}})
    expect((await post(reset)).status).toBe(403)
    expect(m.sign).not.toHaveBeenCalled()
  })
  it('rejects invalid proof and throttles attempts', async () => {
    m.sign.mockResolvedValue({error:{status:400}})
    expect((await post(reset)).status).toBe(401)
    m.reserve.mockResolvedValue(false)
    expect((await post(reset)).status).toBe(429)
    expect(m.save).not.toHaveBeenCalled()
  })
  it('rotates PIN and tickets while preserving the CRM session', async () => {
    const old = ticket(owner.id,null)
    const result = await post(reset)
    expect(result.status).toBe(200)
    const stored = m.save.mock.calls[0][0].value
    expect(stored).not.toBe(reset.pin)
    expect(await matches(reset.pin,stored)).toBe(true)
    expect(await matches('1000',stored)).toBe(false)
    expect(validTicket(old,owner.id,stored)).toBe(false)
    expect(validTicket(result.cookies.get('test-pin')!.value,owner.id,stored)).toBe(true)
    expect(m.logout).toHaveBeenCalledWith({scope:'local'})
  })
  it('keeps current PIN until changed and rejects expired or invalid sessions', async () => {
    expect((await post({pin:'1000'})).status).toBe(200)
    expect(validTicket('1',owner.id,null)).toBe(false)
    expect(validTicket(ticket(owner.id,null,1),owner.id,null)).toBe(false)
    expect(validTicket(ticket(owner.id,null),'other',null)).toBe(false)
    expect(await encodePin('1000')).not.toBe(await encodePin('1000'))
  })
  it('does not open when saving fails', async () => {
    m.save.mockResolvedValue({error:{}})
    const res = await post(reset)
    expect(res.status).toBe(503)
    expect(res.cookies.get('test-pin')).toBeUndefined()
  })
})
