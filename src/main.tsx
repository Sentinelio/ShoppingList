import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans/wght.css'
import './index.css'
import App from './App'
import { AuthProvider } from './hooks/useAuth'
import { initThemes } from './lib/themeStore'
import { loadRemoteConfig } from './lib/appConfigStore'
import { startLiveConfig } from './lib/liveConfig'
import { startOutbox } from './lib/outbox'
import { loadUiPacks } from './data/uiPacks'
import { IS_DEMO, onReconnect } from './lib/pocketbase'
import { catchShared } from './lib/sharedRecipe'
import { redeemTransferFromUrl } from './lib/sessionTransfer'
import TransferFailed from './components/setup/TransferFailed'
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill'
import flagFontUrl from 'country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2?url'

// Windows has no flag emojis (🇪🇸 shows as "ES"): there, load a font with
// just the flags (Twemoji, CC-BY 4.0), bundled with the app instead of a CDN.
polyfillCountryFlagEmojis('Twemoji Country Flags', flagFontUrl)

// Opens the app without a connection (scripts/sw.template.js). Only this
// app's: the address is shared with others.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err) => console.warn('[sw]', err))
  })
}

// Apply the admin's configuration (app_config) BEFORE the first render, so a
// reload is always enough to see a change (it used to load after rendering,
// which needed a second reload). Capped at 2 s so a slow or unreachable
// server doesn't block the app: it starts with the cached copy instead.
const remoteConfig = Promise.race([
  loadRemoteConfig(),
  new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000)),
])

// Arriving from Share → BabelCart in another app.
catchShared()

// Arriving from "Open on the server" (#transfer=CODE): take this device's
// session over before signing in, so no second account gets created.
const transfer = redeemTransferFromUrl()

// The texts in the other languages, waited for no longer than that either.
const texts = Promise.race([loadUiPacks(), new Promise<void>((resolve) => setTimeout(resolve, 2000))])

Promise.all([remoteConfig.catch(() => false), transfer, texts]).then(([, transferResult]) => {
  // Inject per-view theme CSS variables onto <html> before first render so
  // the initial paint already uses the admin's chosen themes.
  initThemes()
  const root = createRoot(document.getElementById('root')!)
  const startApp = () => root.render(
    <StrictMode>
      <AuthProvider>
        <App />
      </AuthProvider>
    </StrictMode>,
  )
  if (transferResult === 'failed') root.render(<TransferFailed onContinue={startApp} />)
  else startApp()
  // From here on, admin changes arrive by realtime / when the tab returns.
  startLiveConfig()
  if (!IS_DEMO) startOutbox(onReconnect)
})
