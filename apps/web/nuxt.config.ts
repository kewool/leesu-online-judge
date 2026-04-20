import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['~/assets/styles/main.css'],
  routeRules: {
    '/': { ssr: false },
    '/problems': { ssr: false },
    '/problems/**': { ssr: false },
    '/categories': { ssr: false },
    '/categories/**': { ssr: false },
    '/ranking': { ssr: false },
    '/ranking/**': { ssr: false },
    '/board': { ssr: false },
    '/board/**': { ssr: false },
    '/workbooks': { ssr: false },
    '/workbooks/**': { ssr: false },
    '/profile/**': { ssr: false },
    '/login': { ssr: false },
    '/register': { ssr: false },
    '/settings': { ssr: false },
    '/admin/**': { ssr: false },
    '/duels': { ssr: false },
    '/duels/**': { ssr: false },
    '/submissions': { ssr: false },
    '/submissions/**': { ssr: false },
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

            if (id.includes('marked') || id.includes('dompurify')) {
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
    },
  },
})
