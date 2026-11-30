import { useEffect, useState } from 'react'
import { api, onUnauthorized, usingMock } from './api'
import { CSS } from './styles'
import { useRoute, linkProps, paths } from './router'
import { Icon, Loading, ToastProvider, useToast } from './ui'
import Login from './Login'
import CampaignList from './CampaignList'
import CampaignForm from './CampaignForm'
import CampaignDetail from './CampaignDetail'

type Auth = 'checking' | 'in' | 'out'

export default function Admin() {
  const [auth, setAuth] = useState<Auth>('checking')
  const [bootError, setBootError] = useState('')

  useEffect(() => {
    document.title = 'Back-office · Claw Game'
    const off = onUnauthorized(() => setAuth('out'))
    api.me().then(ok => setAuth(ok ? 'in' : 'out')).catch(e => { setBootError(e.message); setAuth('out') })
    return off
  }, [])

  return (
    <div className="adm">
      <style>{CSS}</style>
      <ToastProvider>
        {auth === 'checking' ? <Loading /> :
          auth === 'out' ? <Login initialError={bootError} onDone={() => { setBootError(''); setAuth('in') }} /> :
            <Shell onLogout={() => setAuth('out')} />}
      </ToastProvider>
    </div>
  )
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const route = useRoute()
  const toast = useToast()
  const logout = async () => {
    try { await api.logout() } catch { /* session may already be gone */ }
    toast('Vous êtes déconnecté.')
    onLogout()
  }
  return (
    <>
      <header className="adm-top">
        <a className="adm-brand" {...linkProps(paths.list())}>
          <span className="mark" aria-hidden="true"><i /></span>
          <b>Claw Game</b><span>Back-office</span>
        </a>
        <div className="grow" />
        {usingMock && <span className="adm-mock" title="Données fictives (dev)">Mock</span>}
        <button className="btn ghost sm" onClick={logout}><Icon name="out" />Déconnexion</button>
      </header>
      <main className="adm-main">
        {route.name === 'list' && <CampaignList />}
        {route.name === 'new' && <CampaignForm key="new" />}
        {route.name === 'edit' && <CampaignForm key={route.id} id={route.id} />}
        {route.name === 'detail' && <CampaignDetail key={route.id} id={route.id} tab={route.tab} />}
        {route.name === 'notfound' && (
          <div className="card empty">
            <b>Page introuvable</b>
            <a className="btn" {...linkProps(paths.list())}>Retour aux campagnes</a>
          </div>
        )}
      </main>
    </>
  )
}
