import { StrictMode, Suspense, lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { createRoot } from 'react-dom/client'

// Each page is its own chunk: the back office never downloads Three.js, and the
// TV / phone pages never download the admin.
const GameScreen = lazy(() => import('./game/GameScreen.tsx'))
const Controller = lazy(() => import('./game/Controller.tsx'))
const Terms = lazy(() => import('./game/Terms.tsx'))
const Admin = lazy(() => import('./admin/Admin.tsx'))

const path = window.location.pathname.replace(/\/+$/, '') || '/'
let Page: LazyExoticComponent<ComponentType>

if (path === '/admin' || path.startsWith('/admin/')) {
  Page = Admin
} else if (path === '/game' || path.startsWith('/game/')) {
  Page = GameScreen
} else if (path === '/controller' || path.startsWith('/play/')) {
  Page = Controller
} else if (path === '/cgu') {
  Page = Terms
} else {
  Page = GameScreen
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  </StrictMode>,
)
