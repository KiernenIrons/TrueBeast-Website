import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import App from './App'
import { AuthProvider } from './contexts/AuthContext'
import { CartProvider } from './contexts/CartContext'
import './styles/globals.css'
import { initAnalytics } from './lib/analytics'
import { reloadForNewVersion } from './lib/lazyPage'
import { startTranslation } from './lib/locale'

initAnalytics()
// Language picked in the flag menu: turn on the translator before React mounts (not on OBS overlays).
if (!/^\/(overlay|rec)(\/|$)/.test(location.pathname)) startTranslation()

// Vite fires this when a page's code or styles fail to preload, usually because a deploy replaced the files
window.addEventListener('vite:preloadError', (e) => { if (reloadForNewVersion()) e.preventDefault() })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <AuthProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </AuthProvider>
      </BrowserRouter>
    </HelmetProvider>
  </StrictMode>,
)
