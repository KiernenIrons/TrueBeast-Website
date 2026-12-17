import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import fs from 'fs'
import { allPages, writeOgHtml, buildVersion, sitemapXml } from './scripts/og-routes.mjs'

/**
 * Link previews: GitHub Pages only serves real files, and crawlers (Discord,
 * X, iMessage) don't run JS, so a route without its own file shows nothing.
 * This writes dist/<route>/index.html copies of the built page with that
 * route's og: tags for EVERY page: all fixed routes in src/App.tsx plus every
 * merch product (see scripts/og-routes.mjs; og-pages.json = overrides only).
 * The copy still boots the full app. The images are screenshots of the pages,
 * taken by scripts/og-screenshots.mjs after the build (see
 * .github/workflows/static.yml, also run daily); the ?v= build id makes
 * Discord etc. fetch the new picture after each deploy.
 */
function ogPages() {
  return {
    name: 'og-pages',
    apply: 'build' as const,
    async closeBundle() {
      const out = path.resolve(__dirname, 'dist')
      const base = fs.readFileSync(path.join(out, 'index.html'), 'utf8')
      const pages = await allPages(__dirname)
      const version = buildVersion()
      for (const p of pages) writeOgHtml(out, base, p, version)
      // For Google Search Console / Bing (public/robots.txt points here).
      fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemapXml(pages))
      // Handed to the screenshot step so both use the same list and version.
      fs.writeFileSync(path.join(__dirname, '.og-build.json'), JSON.stringify({ version, base, pages }))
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
