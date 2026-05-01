import tailwindcss from '@tailwindcss/vite'

const noStoreHeaders = { 'cache-control': 'no-store' }
const immutableAssetHeaders = { 'cache-control': 'public, max-age=31536000, immutable' }

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['katex/dist/katex.min.css', '~/assets/styles/main.css'],
  routeRules: {
    '/_nuxt/**': { headers: immutableAssetHeaders },
    '/': { ssr: false, headers: noStoreHeaders },
    '/problems': { ssr: false, headers: noStoreHeaders },
    '/problems/**': { ssr: false, headers: noStoreHeaders },
    '/categories': { ssr: false, headers: noStoreHeaders },
    '/categories/**': { ssr: false, headers: noStoreHeaders },
    '/ranking': { ssr: false, headers: noStoreHeaders },
    '/ranking/**': { ssr: false, headers: noStoreHeaders },
    '/board': { ssr: false, headers: noStoreHeaders },
    '/board/**': { ssr: false, headers: noStoreHeaders },
    '/workbooks': { ssr: false, headers: noStoreHeaders },
    '/workbooks/**': { ssr: false, headers: noStoreHeaders },
    '/groups': { ssr: false, headers: noStoreHeaders },
    '/groups/**': { ssr: false, headers: noStoreHeaders },
    '/profile/**': { ssr: false, headers: noStoreHeaders },
    '/login': { ssr: false, headers: noStoreHeaders },
    '/register': { ssr: false, headers: noStoreHeaders },
    '/settings': { ssr: false, headers: noStoreHeaders },
    '/admin/**': { ssr: false, headers: noStoreHeaders },
    '/duels': { ssr: false, headers: noStoreHeaders },
    '/duels/**': { ssr: false, headers: noStoreHeaders },
    '/submissions': { ssr: false, headers: noStoreHeaders },
    '/submissions/**': { ssr: false, headers: noStoreHeaders },
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) {
              return
            }

            if (
              id.includes('codemirror') ||
              id.includes('@codemirror') ||
              id.includes('@lezer') ||
              id.includes('/crelt/') ||
              id.includes('/style-mod/') ||
              id.includes('/w3c-keyname/')
            ) {
              return 'editor'
            }

            if (id.includes('marked') || id.includes('dompurify') || id.includes('katex')) {
              return 'markdown'
            }

            if (
              id.includes('socket.io-client') ||
              id.includes('engine.io-client') ||
              id.includes('socket.io-parser')
            ) {
              return 'realtime'
            }

            if (id.includes('lucide-vue-next')) {
              return 'icons'
            }
          },
        },
      },
    },
  },
  runtimeConfig: {
    apiInternalBaseUrl:
      process.env.NUXT_API_INTERNAL_BASE_URL ??
      process.env.API_BASE_URL ??
      'http://localhost:4000',
    public: {
      apiBaseUrl: process.env.NUXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000',
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL ?? '',
      gaMeasurementId: process.env.NUXT_PUBLIC_GA_MEASUREMENT_ID ?? '',
    },
  },
})
