import { expect, it, vi } from 'vitest'

it('uses the api2 session for exactly one call request even when delivery is uncertain', async () => {
  vi.stubEnv('ONLINEPBX_DOMAIN', 'example.onpbx.ru')
  vi.stubEnv('ONLINEPBX_API_KEY', 'test-key')
  const transport = vi.fn()
    .mockResolvedValueOnce(Response.json({status:'1',data:{key_id:'id',key:'test-session'}}))
    .mockRejectedValueOnce(new Error('timeout'))
  vi.stubGlobal('fetch', transport)
  try {
    const { onlinePbxCall } = await import('../lib/onlinepbx')
    await expect(onlinePbxCall('0000000000', '101')).rejects.toMatchObject({name:'PbxDeliveryUnknown'})
    expect(transport).toHaveBeenCalledTimes(2)
    expect(transport.mock.calls[0][0]).toBe('https://api2.onlinepbx.ru/example.onpbx.ru/auth.json')
    const [url, options] = transport.mock.calls[1]
    expect(url).toBe('https://api2.onlinepbx.ru/example.onpbx.ru/call/now.json')
    expect(options.headers['x-pbx-authentication']).toBe('id:test-session')
    expect(options.body.get('from')).toBe('101')
  } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals() }
})
