import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Tokens and reset first: every component stylesheet reads these variables.
import './app/global.css'
import { App } from './app/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
