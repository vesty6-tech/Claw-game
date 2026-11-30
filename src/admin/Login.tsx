import { useState, type FormEvent } from 'react'
import { api, ApiError } from './api'
import { Icon } from './ui'

export default function Login({ onDone, initialError = '' }: { onDone: () => void; initialError?: string }) {
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState(initialError)
  const [kind, setKind] = useState<'err' | 'warn'>('err')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password) { setKind('err'); setError('Saisissez le mot de passe.'); return }
    setBusy(true); setError('')
    try {
      await api.login(password)
      onDone()
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0
      setKind(status === 429 || status === 503 ? 'warn' : 'err')
      if (status === 401) setError('Mot de passe incorrect.')
      else if (status === 429) setError((err as Error).message || 'Trop de tentatives. Réessayez dans quelques minutes.')
      else setError((err as Error).message)
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <form onSubmit={submit} noValidate>
        <div className="eyebrow">Claw Game · Back-office</div>
        <h1>Bon <em>retour</em></h1>
        <p>Accès réservé à l'administrateur.</p>
        <div className="field">
          <label className="lbl" htmlFor="pw">Mot de passe</label>
          <div className="pw">
            <input id="pw" className="inp" type={show ? 'text' : 'password'} value={password} autoFocus
              autoComplete="current-password" onChange={e => { setPassword(e.target.value); if (kind === 'err') setError('') }}
              aria-invalid={error && kind === 'err' ? true : undefined} aria-describedby={error ? 'pw-err' : undefined} />
            <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show}>
              <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
            </button>
          </div>
        </div>
        {error && <div id="pw-err" className={`alert ${kind}`} role="alert">{error}</div>}
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
      </form>
    </div>
  )
}
