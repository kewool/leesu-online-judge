export default defineNuxtPlugin((nuxtApp) => {
  const measurementId = useRuntimeConfig().public.gaMeasurementId
  if (!measurementId) {
    return
  }

  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() {
    window.dataLayer.push(arguments)
  }

  window.gtag('js', new Date())
  window.gtag('config', measurementId, { send_page_view: false })

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
  document.head.appendChild(script)

  let lastPageViewKey = ''
  const sendPageView = () => {
    const pagePath = window.location.pathname + window.location.search
    if (pagePath === lastPageViewKey) {
      return
    }
    lastPageViewKey = pagePath

    window.gtag?.('event', 'page_view', {
      page_location: window.location.href,
      page_path: pagePath,
      page_title: document.title,
    })
  }

  nuxtApp.hook('app:mounted', () => {
    sendPageView()
  })

  nuxtApp.hook('page:finish', () => {
    sendPageView()
  })
})
