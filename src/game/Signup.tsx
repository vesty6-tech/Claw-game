import { useState, type FormEvent } from 'react'

export interface Auth { token: string; firstName: string }

const CSS = `
.su { position: fixed; inset: 0; overflow-y: auto; background: #0c0814; color: #fff;
  font-family: 'Inter Tight', system-ui, sans-serif; -webkit-tap-highlight-color: transparent;
  display: flex; align-items: center; justify-content: center;
  padding: max(18px, env(safe-area-inset-top)) 16px max(18px, env(safe-area-inset-bottom)); }
.su * { box-sizing: border-box; }
.su .blob { position: fixed; border-radius: 50%; filter: blur(70px); opacity: .8; animation: drift 16s ease-in-out infinite alternate; pointer-events: none; }
@keyframes drift { to { transform: translate(40px, -50px) scale(1.2) } }
.su-card { position: relative; width: min(420px, 100%); border-radius: 32px; padding: 26px 22px 22px;
  background: linear-gradient(155deg, rgba(255,255,255,.22), rgba(255,255,255,.06) 55%, rgba(255,255,255,.12));
  backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 1px solid rgba(255,255,255,.38);
  box-shadow: 0 40px 90px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.55); }
.su-card::before { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(118deg, transparent 30%, rgba(255,255,255,.12) 38%, transparent 46%); }
.su-top { font-size: 10px; letter-spacing: .28em; font-weight: 700; color: rgba(255,255,255,.55); display: flex; align-items: center; gap: 8px; }
.su h1 { font-size: 30px; line-height: 1.05; letter-spacing: -.03em; margin: 18px 0 6px; font-weight: 800; }
.su p.lead { margin: 0 0 22px; color: rgba(255,255,255,.72); font-size: 15px; }
.su label.field { display: block; margin-bottom: 14px; }
.su .lbl { display: block; font-size: 11px; letter-spacing: .2em; font-weight: 700; color: rgba(255,255,255,.6); margin: 0 0 7px 4px; }
.su input[type=text], .su input[type=email] { width: 100%; height: 52px; border-radius: 16px; padding: 0 16px;
  font: 500 16px/1 'Inter Tight', system-ui, sans-serif; color: #fff;
  background: rgba(10,6,20,.35); border: 1px solid rgba(255,255,255,.28);
  box-shadow: inset 0 2px 10px rgba(0,0,0,.35); outline: none; transition: border-color .15s, box-shadow .15s; }
.su input::placeholder { color: rgba(255,255,255,.4); }
.su input:focus { border-color: rgba(200,170,255,.9); box-shadow: inset 0 2px 10px rgba(0,0,0,.35), 0 0 0 4px rgba(180,140,255,.25); }
.su .check { display: flex; gap: 12px; align-items: flex-start; margin: 14px 2px 0; font-size: 14px; line-height: 1.4; color: rgba(255,255,255,.85); cursor: pointer; }
.su .check input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.su .box { flex: 0 0 24px; height: 24px; border-radius: 8px; margin-top: -1px; display: grid; place-items: center;
  background: rgba(10,6,20,.35); border: 1px solid rgba(255,255,255,.35); transition: background .15s, border-color .15s; }
.su .check input:checked + .box { background: linear-gradient(160deg, #c9a8ff, #8b5cf6); border-color: rgba(255,255,255,.7); }
.su .check input:focus-visible + .box { box-shadow: 0 0 0 4px rgba(180,140,255,.35); }
.su .box svg { opacity: 0; transition: opacity .12s; }
.su .check input:checked + .box svg { opacity: 1; }
.su a { color: #d9c4ff; text-underline-offset: 3px; }
.su .err { margin: 16px 2px 0; padding: 10px 14px; border-radius: 12px; font-size: 14px;
  background: rgba(255,77,77,.16); border: 1px solid rgba(255,120,120,.45); color: #ffd0d0; }
.su button.go { width: 100%; height: 58px; margin-top: 22px; border-radius: 999px; border: 1px solid rgba(255,255,255,.55);
  font: 800 17px/1 'Inter Tight', system-ui, sans-serif; letter-spacing: .14em; color: #fff; cursor: pointer;
  background: radial-gradient(circle at 30% 20%, rgba(255,255,255,.6), #a77bff 45%, #6d3fe0 100%);
  box-shadow: 0 0 34px rgba(167,123,255,.6), 0 14px 28px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.7);
  transition: transform .08s, opacity .2s; }
.su button.go:active { transform: scale(.97); }
.su button.go:disabled { opacity: .5; cursor: default; }
.su .note { margin: 14px 0 0; text-align: center; font-size: 12px; color: rgba(255,255,255,.5); }
`

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2.5 7.5 L5.8 10.5 L11.5 3.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function Signup({ onDone }: { onDone: (auth: Auth) => void }) {
  const [firstName, setFirstName] = useState('')
  const [email, setEmail] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [marketingOptIn, setMarketingOptIn] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!acceptTerms) { setError("Tu dois accepter les conditions d'utilisation pour jouer."); return }
    setError(''); setSending(true)
    try {
      const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName, email, acceptTerms, marketingOptIn }),
      })
      const data = await res.json()
      if (!data.ok) { setError(data.error ?? 'Inscription impossible.'); return }
      onDone({ token: data.token, firstName: data.firstName })
    } catch {
      setError('Connexion impossible. Vérifie ton réseau et réessaie.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="su">
      <style>{CSS}</style>
      <div className="blob" style={{ width: 340, height: 340, left: -110, top: -60, background: '#7b3fe4' }} />
      <div className="blob" style={{ width: 300, height: 300, right: -120, top: '35%', background: '#e04fc8', animationDelay: '-5s' }} />
      <div className="blob" style={{ width: 360, height: 260, left: '10%', bottom: -120, background: '#2fb6ff', opacity: 0.55, animationDelay: '-9s' }} />

      <form className="su-card" onSubmit={submit} noValidate>
        <div className="su-top">
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#b48cff', boxShadow: '0 0 10px #b48cff' }} />
          CLAW
        </div>
        <h1>Prêt à jouer ?</h1>
        <p className="lead">Inscris-toi pour prendre la pince.</p>

        <label className="field">
          <span className="lbl">PRÉNOM</span>
          <input type="text" value={firstName} onChange={e => setFirstName(e.target.value)}
            autoComplete="given-name" maxLength={40} placeholder="Ton prénom" required />
        </label>
        <label className="field">
          <span className="lbl">EMAIL</span>
          <input type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)}
            autoComplete="email" autoCapitalize="off" spellCheck={false} maxLength={254} placeholder="toi@exemple.com" required />
        </label>

        <label className="check">
          <input type="checkbox" checked={acceptTerms} onChange={e => { setAcceptTerms(e.target.checked); setError('') }} />
          <span className="box"><Check /></span>
          <span>
            J'accepte les <a href="/cgu" target="_blank" rel="noopener noreferrer">conditions d'utilisation</a> et
            la politique de confidentialité.
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)} />
          <span className="box"><Check /></span>
          <span>J'accepte de recevoir des offres et actualités par email (facultatif).</span>
        </label>

        {error && <div className="err" role="alert">{error}</div>}

        <button className="go" type="submit" disabled={sending}>{sending ? '…' : 'JOUER'}</button>
        <p className="note">Ton prénom s'affichera sur l'écran du jeu.</p>
      </form>
    </div>
  )
}
