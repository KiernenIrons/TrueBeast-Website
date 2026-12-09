import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'fs'

/**
 * Link previews: GitHub Pages only serves real files, and crawlers (Discord,
 * X, iMessage) don't run JS, so every SPA route would show the homepage
 * preview. This writes dist/<route>/index.html copies of the built page with
 * that route's own og: tags (list in og-pages.json). The copy still boots
 * the full app. The images are screenshots of the live pages, taken by
 * scripts/og-screenshots.mjs after the build (see .github/workflows/static.yml);
 * the ?v= build id makes Discord etc. fetch the new picture after each deploy.
 */
interface OgPage { route: string; slug: string; title: string; description: string; image?: string }

const OG_W = 1800
const OG_H = 945

function ogPages() {
  return {
    name: 'og-pages',
    apply: 'build' as const,
    closeBundle() {
      const out = path.resolve(__dirname, 'dist')
      const { pages } = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'og-pages.json'), 'utf8')) as { pages: OgPage[] }
      const base = fs.readFileSync(path.join(out, 'index.html'), 'utf8')
      const version = (process.env.GITHUB_SHA || String(Date.now())).slice(0, 10)
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
      for (const p of pages) {
        const url = `https://truebeast.io/${p.route ? `${p.route}/` : ''}`
        const image = p.image || `https://truebeast.io/og/${p.slug}.jpg?v=${version}`
        const size = p.image ? '' : `\n    <meta property="og:image:width" content="${OG_W}">\n    <meta property="og:image:height" content="${OG_H}">`
        const html = base
          .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(p.title)}">`)
          .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(p.description)}">\n    <meta name="description" content="${esc(p.description)}">`)
          .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}">`)
          .replace(/<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${image}">${size}\n    <meta name="twitter:image" content="${image}">\n    <meta name="theme-color" content="#fb7c37">`)
          .replace(/<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`)
        const dir = path.join(out, p.route)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'index.html'), html)
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ogPages(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})
