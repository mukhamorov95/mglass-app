import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs'

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
  // Прокси Supabase через свой домен: у части сотрудников провайдер блокирует
  // *.supabase.co (ERR_CONNECTION_RESET), а mglass-app.vercel.app доступен всегда.
  // Браузерный клиент бьёт в /supabase/*, Vercel проксирует на реальный Supabase —
  // без VPN. (Realtime-вебсокеты сюда не попадают; критичный REST+auth — да.)
  // Приложение внутреннее: ни одна его страница не должна быть в поиске (09.12.2026 страница
  // входа app.mglass.pro нашлась в Яндексе). Вместе с public/robots.txt «Disallow: /».
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }]
  },
  async rewrites() {
    // Метаданные OAuth коннектора Claude (MCP) — по стандартным адресам .well-known,
    // включая вариант с суффиксом ресурса (/.well-known/oauth-protected-resource/api/mcp).
    const mcp = [
      { source: '/.well-known/oauth-protected-resource', destination: '/api/mcp/meta/protected-resource' },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/mcp/meta/protected-resource' },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/mcp/meta/authorization-server' },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/mcp/meta/authorization-server' },
    ]
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!url) return mcp
    return [...mcp, { source: '/supabase/:path*', destination: `${url}/:path*` }]
  },
}

export default withSentryConfig(nextConfig, {
  org:     process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent:  true,
  disableLogger: true,
  automaticVercelMonitors: false,
})
