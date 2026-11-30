import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The Flask API runs on :5000 during local development; Vite proxies /api to it.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const productionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || env.VITE_SITE_URL || env.VITE_VERCEL_PROJECT_PRODUCTION_URL
  let socialTags = ''
  if (productionUrl) {
    try {
      const siteUrl = new URL(productionUrl.includes('://') ? productionUrl : `https://${productionUrl}`)
      if (siteUrl.protocol === 'https:') {
        const imageUrl = new URL('/og-image.png', siteUrl.origin).href
        socialTags = [
          `<link rel="canonical" href="${siteUrl.origin}/" />`,
          `<meta property="og:url" content="${siteUrl.origin}/" />`,
          `<meta property="og:image" content="${imageUrl}" />`,
          `<meta property="og:image:secure_url" content="${imageUrl}" />`,
          `<meta name="twitter:image" content="${imageUrl}" />`,
        ].join('\n    ')
      }
    } catch {
      socialTags = ''
    }
  }
  return {
    plugins: [react(), {
      name: 'production-social-metadata',
      transformIndexHtml(html) {
        return html.replace('<!-- production-social-url -->', socialTags)
      },
    }],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
      },
    },
    build: { outDir: 'dist', sourcemap: false },
  }
})
