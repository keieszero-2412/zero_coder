import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import 'katex/dist/katex.min.css'
import { initPdfCacheLifecycle } from './utils/pdfCacheLifecycle.js'
import App from './App.jsx'

initPdfCacheLifecycle()

// After a new deploy, an open tab may still reference old hashed chunks that no longer exist.
// Reload once to pick up the new index.html instead of showing "Failed to fetch dynamically imported module".
const CHUNK_RELOAD_KEY = 'zc_chunk_reload_at'
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0)
  if (Date.now() - last < 60_000) return
  event.preventDefault()
  sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
