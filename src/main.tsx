import { StrictMode, ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import GameScreen from './game/GameScreen.tsx'
import Controller from './game/Controller.tsx'
import Terms from './game/Terms.tsx'

const path = window.location.pathname
let Page: ComponentType

if (path === '/game') {
  Page = GameScreen
} else if (path === '/controller') {
  Page = Controller
} else if (path === '/cgu') {
  Page = Terms
} else {
  Page = GameScreen
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
