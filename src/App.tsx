import { t } from './data/i18n'
import { useCallback, useEffect, lazy, Suspense, Fragment, useSyncExternalStore } from 'react'
import { useAuth } from './hooks/useAuth'
import { IS_DEMO } from './lib/pocketbase'
import SetupWizard from './components/setup/SetupWizard'
import SessionError from './components/setup/SessionError'
import ListsPage from './pages/ListsPage'
import ListDetailPage from './pages/ListDetailPage'
import ErrorBoundary from './components/ui/ErrorBoundary'
import { getConfigVersion, subscribeConfigVersion } from './lib/liveConfig'
import { go, useRoute } from './lib/router'
import { readJoinHash } from './lib/joinLink'

// AdminPage is only used via #admin hash and imports the whole admin surface
// area (changelog, stats, seed categories). Lazy-load it so the main bundle
// stays lean.
const AdminPage = lazy(() => import('./pages/AdminPage'))

function App() {
  const { user, loading, authError, retryAuth, logout } = useAuth()
  // Bumped when the admin's configuration changes (lib/liveConfig.ts).
  const configVersion = useSyncExternalStore(subscribeConfigVersion, getConfigVersion)
  // Every screen is a URL + history entry (lib/router.ts): the phone's
  // Back goes to the previous screen instead of leaving the app.
  const route = useRoute()

  // For screen readers, and the way prices are written.
  const lang = user?.lang
  useEffect(() => { if (lang) document.documentElement.lang = lang }, [lang])

  const handleResetDebug = () => {
    logout()
  }

  const navigate = useCallback((page: string, params?: Record<string, string>) => {
    if (page === 'admin') window.location.hash = '#admin'
    else if (page === 'list-detail' && params?.listId) go({ page: 'list', listId: params.listId, tab: 'list' })
    else go({ page: 'lists', view: 'home' })
  }, [])

  // The admin panel exists only for administrators: for anyone else that
  // address is the app, without a word about it. (The server enforces it too,
  // on every admin read and write.)
  const noAdmin = route.page === 'admin' && !IS_DEMO && !loading && !user?.is_admin
  useEffect(() => { if (noAdmin) go({ page: 'lists', view: 'home' }, { replace: true }) }, [noAdmin])
  if (route.page === 'admin' && !noAdmin) {
    if (!IS_DEMO && loading) {
      return (
        <div className="flex items-center justify-center h-full bg-bg">
          <div role="status" className="text-text-soft animate-pulse">{t(navigator.language.slice(0, 2), "loading")}</div>
        </div>
      )
    }
    return (
      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-full bg-bg">
              <div className="text-text-soft animate-pulse">Loading admin…</div>
            </div>
          }
        >
          <AdminPage />
        </Suspense>
      </ErrorBoundary>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full bg-bg">
        <div className="text-center">
          <div className="text-4xl mb-4">🛒🌍</div>
          <div role="status" className="text-text-soft animate-pulse">{t(navigator.language.slice(0, 2), "loading")}</div>
        </div>
      </div>
    )
  }

  if (!user && authError) {
    return <SessionError error={authError} onRetry={retryAuth} />
  }

  if (!user) {
    return <SetupWizard onComplete={() => {
      // Arrived with an invite link: leave it in the address, "My lists" opens it.
      if (!readJoinHash()) go({ page: 'lists', view: 'home' }, { replace: true })
    }} />
  }

  // Remount the page when the admin config changes, so everything that reads
  // it while rendering (languages, UI strings, themes, detail lab) refreshes.
  const page = route.page === 'list' ? (
    <ListDetailPage key={route.listId} listId={route.listId} tab={route.tab} itemId={route.itemId ?? null} pane={route.pane ?? null} />
  ) : (
    <>
      <ListsPage view={route.page === 'lists' ? route.view : 'home'} at={route.page === 'lists' ? route.at : undefined} trip={route.page === 'lists' ? route.trip : undefined} onNavigate={navigate} />
      {IS_DEMO && (
        <button
          onClick={handleResetDebug}
          className="fixed top-3 left-3 z-50 px-3 py-1.5 rounded-lg bg-danger text-white text-xs font-medium opacity-70 active:opacity-100 cursor-pointer"
        >
          Reset
        </button>
      )}
    </>
  )

  return <Fragment key={configVersion}>{page}</Fragment>
}

export default App
