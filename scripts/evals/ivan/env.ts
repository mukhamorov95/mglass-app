// .env.local для прогонов — тем же способом, что и остальные скрипты (scripts/lib/envLocal.mjs).
import { loadEnvLocal } from '../../lib/envLocal.mjs'

export function loadEnv(): Record<string, string> {
  const env = { ...(loadEnvLocal() as Record<string, string>), ...process.env } as Record<string, string>
  for (const k of ['ANTHROPIC_API_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
    if (env[k] && !process.env[k]) process.env[k] = env[k]
  }
  return env
}
