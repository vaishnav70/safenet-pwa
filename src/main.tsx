import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Service-worker registration + update detection live in App
// (src/lib/pwaUpdate.ts) so a waiting update can show the in-app
// "SafeNet update available — Update now" banner.
