import { Suspense, lazy, useEffect, useState } from 'react'
import { slugFromPath, type GameType } from './campaign'

// Resolve the game before downloading its screen. In particular, an Éclats TV never loads Three.js.
const ClawScreen = lazy(() => import('./GameScreen'))
const SliceScreen = lazy(() => import('./slice/SliceScreen'))
type Load = { status: 'loading' | 'missing' | 'error' } | { status: 'ready'; gameType: GameType }

export default function GameEntry() {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const ac = new AbortController()
    const slug = slugFromPath('game')
    const query = slug ? `?campaign=${encodeURIComponent(slug)}` : ''
    fetch(`/api/game-type${query}`, { signal: ac.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 404) return setLoad({ status: 'missing' })
        if (!response.ok) return setLoad({ status: 'error' })
        const data = await response.json() as { gameType?: GameType }
        setLoad(data.gameType === 'slice' || data.gameType === 'claw'
          ? { status: 'ready', gameType: data.gameType } : { status: 'error' })
      })
      .catch(() => { if (!ac.signal.aborted) setLoad({ status: 'error' }) })
    return () => ac.abort()
  }, [retry])

  if (load.status === 'ready') return <Suspense fallback={<EntryCard status="loading" />}>
    {load.gameType === 'slice' ? <SliceScreen /> : <ClawScreen />}
  </Suspense>
  return <EntryCard status={load.status} retry={() => { setLoad({ status: 'loading' }); setRetry(n => n + 1) }} />
}

function EntryCard({ status, retry }: { status: 'loading' | 'missing' | 'error'; retry?: () => void }) {
  return <div className="luxe" style={{ position: 'fixed', inset: 0, background: 'radial-gradient(circle at 50% 35%, #FFFDF8, #EAE0CF)', display: 'grid', placeItems: 'center', color: '#1C1A17', fontFamily: "'Inter Tight', system-ui, sans-serif" }}>
    <div role="status" style={{ position: 'relative', minWidth: 300, maxWidth: 'min(420px, 90vw)', padding: '42px 44px', background: '#FBF8F2', textAlign: 'center', boxShadow: '0 18px 48px rgba(60,45,25,.16)', border: '1px solid #B08D57' }}>
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.24em', textTransform: 'uppercase', color: '#7A5C30' }}>{status === 'loading' ? 'Un instant' : 'Éclats · Pince'}</div>
      <div style={{ font: "italic 500 38px/1.05 'Cormorant Garamond', Georgia, serif", margin: '16px 0 10px' }}>{status === 'loading' ? 'Le jeu se prépare…' : status === 'missing' ? 'Jeu introuvable' : 'Connexion impossible'}</div>
      <p style={{ fontSize: 14, lineHeight: 1.45, color: '#6B6052' }}>{status === 'missing' ? 'Vérifiez le lien ou scannez à nouveau le QR code.' : status === 'error' ? 'Réessayez dans quelques instants.' : 'Chargement de la scène'}</p>
      {status === 'error' && <button type="button" onClick={retry} style={{ marginTop: 22, background: '#1C1A17', color: '#FBF8F2', border: 0, borderRadius: 999, padding: '12px 24px', font: '600 12px/1 system-ui', letterSpacing: '.12em', cursor: 'pointer' }}>Réessayer</button>}
    </div>
  </div>
}
