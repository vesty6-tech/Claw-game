import { useState, type FormEvent } from 'react'
import { closedCopy, deviceId, type CampaignInfo, type PublicCampaign } from './campaign'
import { Countdown } from './Countdown'

export interface Auth { token: string; firstName: string }

// Sponsor signature: the logo is drawn for dark grounds (white lettering), so it sits on a
// small ink plate with a brass hairline. Shared with the controller.
export const PLATE_CSS = `
.plate { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; border-radius: 3px;
  background: var(--ink); box-shadow: inset 0 0 0 1px rgba(217,192,140,.45), 0 6px 16px -10px rgba(28,26,23,.6); }
.plate img { display: block; height: 100%; width: auto; }
.plate .plate-txt { font: 600 10px/1 var(--font-ui); letter-spacing: .24em; text-indent: .24em; text-transform: uppercase;
  color: #E9DFCC; white-space: nowrap; max-width: 46vw; overflow: hidden; text-overflow: ellipsis; }
`

const CSS = PLATE_CSS + `
.su { position: fixed; inset: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;
  background: var(--paper); color: var(--ink);
  font-family: var(--font-ui); -webkit-tap-highlight-color: transparent;
  display: flex; flex-direction: column;
  padding: max(20px, env(safe-area-inset-top)) 16px max(20px, env(safe-area-inset-bottom)); }
.su * { box-sizing: border-box; }
.su-wrap { margin: auto; width: min(420px, 100%); display: flex; flex-direction: column; align-items: center; gap: 22px;
  animation: su-rise .6s cubic-bezier(.2,.7,.2,1) both; }
@keyframes su-rise { from { opacity: 0; transform: translateY(10px) } }

.su-card { position: relative; width: 100%; padding: 34px 26px 26px; border-radius: 6px;
  background: var(--porcelain); border: 1px solid var(--hairline); box-shadow: var(--shadow-soft); }
.su-card::before { content: ''; position: absolute; inset: 7px; border: 1px solid rgba(176,141,87,.38);
  border-radius: 3px; pointer-events: none; }

.eyebrow { display: flex; align-items: center; justify-content: center; gap: 12px;
  font: 600 10.5px/1 var(--font-ui); letter-spacing: .28em; text-transform: uppercase; color: var(--gold-ink); }
.eyebrow::before, .eyebrow::after { content: ''; width: 26px; height: 1px; background: var(--gold); opacity: .7; }

.su h1 { margin: 18px 0 8px; text-align: center; font: 500 44px/1 var(--font-display); letter-spacing: -.01em; color: var(--ink); text-wrap: balance; }
.su h1 em { font-style: italic; color: var(--gold-ink); }
.su p.lead { margin: 0 0 26px; text-align: center; color: var(--muted-ink); font-size: 15px; line-height: 1.45; }

.su label.field { display: block; margin-bottom: 16px; }
.su .lbl { display: block; font: 600 10.5px/1 var(--font-ui); letter-spacing: .24em; text-transform: uppercase;
  color: var(--gold-ink); margin: 0 0 8px 1px; }
.su input[type=text], .su input[type=email] { width: 100%; height: 52px; border-radius: 3px; padding: 0 15px;
  font: 500 16px/1 var(--font-ui); color: var(--ink); caret-color: var(--gold-deep);
  background: #FFFEFB; border: 1px solid rgba(28,26,23,.18);
  outline: none; transition: border-color .2s ease-out, box-shadow .2s ease-out; }
.su input::placeholder { color: #A1968A; }
.su input:focus { border-color: var(--gold); box-shadow: 0 0 0 3px rgba(176,141,87,.24); }

.su .check { position: relative; display: flex; gap: 12px; align-items: flex-start; margin: 16px 0 0; padding: 2px 0;
  font-size: 14px; line-height: 1.45; color: #3A352E; cursor: pointer; }
.su .check input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.su .box { flex: 0 0 20px; height: 20px; margin-top: 0; border-radius: 2px; display: grid; place-items: center;
  background: #FFFEFB; border: 1px solid var(--gold); transition: background .2s ease-out, border-color .2s ease-out; }
.su .check input:checked + .box { background: var(--gold-sheen); border-color: var(--gold-deep); }
.su .check input:focus-visible + .box { box-shadow: 0 0 0 3px rgba(176,141,87,.35); }
.su .box svg { opacity: 0; transform: scale(.7); transition: opacity .18s ease-out, transform .18s ease-out; }
.su .check input:checked + .box svg { opacity: 1; transform: none; }
.su a { color: var(--gold-ink); text-decoration: underline; text-decoration-color: rgba(138,106,58,.45);
  text-underline-offset: 3px; text-decoration-thickness: 1px; }
.su a:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; border-radius: 2px; }

.su .err { margin: 18px 0 0; padding: 11px 14px; border-radius: 2px; font-size: 14px; line-height: 1.4;
  background: rgba(168,52,58,.06); border-left: 2px solid var(--p1); color: #8E2A30; }

.su button.go { position: relative; width: 100%; height: 56px; margin-top: 26px; border-radius: 999px; cursor: pointer;
  font: 600 14px/1 var(--font-ui); letter-spacing: .3em; text-indent: .3em; text-transform: uppercase; color: var(--porcelain);
  background: var(--ink); border: 1px solid var(--ink);
  box-shadow: inset 0 0 0 3px var(--ink), inset 0 0 0 4px rgba(217,192,140,.55), 0 10px 22px -12px rgba(28,26,23,.55);
  transition: transform .15s ease-out, box-shadow .2s ease-out, opacity .2s; }
.su button.go:active { transform: translateY(1px) scale(.985);
  box-shadow: inset 0 0 0 3px var(--ink), inset 0 0 0 4px rgba(217,192,140,.9), 0 4px 10px -6px rgba(28,26,23,.5); }
.su button.go:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; }
.su button.go:disabled { opacity: .55; cursor: default; }
.su .note { margin: 16px 0 0; text-align: center; font-size: 12.5px; color: var(--muted-ink); }

.su .gifts { margin: -8px 0 24px; padding: 12px 6px 13px; text-align: center;
  border-top: 1px solid rgba(176,141,87,.32); border-bottom: 1px solid rgba(176,141,87,.32); }
.su .gifts .lbl { margin: 0 0 7px; }
.su .gifts p { margin: 0; font: italic 500 18px/1.3 var(--font-display); color: var(--ink); }
.su .gifts i { font-style: normal; color: var(--gold); padding: 0 6px; }
.su .state-sub { margin: 0; text-align: center; color: var(--muted-ink); font-size: 15px; line-height: 1.45; }
.su .spin { width: 40px; height: 40px; margin: 22px auto 6px; border-radius: 50%;
  border: 1.5px solid rgba(28,26,23,.10); border-top-color: var(--gold); animation: su-spin 1.2s linear infinite; }
@keyframes su-spin { to { transform: rotate(360deg) } }
.su .cd { display: flex; justify-content: center; margin: 20px 0 2px; }
.su .cd-u { display: grid; justify-items: center; gap: 6px; padding: 0 12px; }
.su .cd-u + .cd-u { border-left: 1px solid rgba(176,141,87,.38); }
.su .cd-n { font: 500 38px/1 var(--font-display); color: var(--ink); font-variant-numeric: lining-nums tabular-nums; }
.su .cd-l { font: 600 9.5px/1 var(--font-ui); letter-spacing: .22em; text-transform: uppercase; color: var(--gold-ink); }
@media (max-width: 350px) { .su .cd-u { padding: 0 8px; } .su .cd-n { font-size: 32px; } }

@media (prefers-reduced-motion: reduce) { .su-wrap { animation: none; } }
`

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2.5 7.5 L5.8 10.5 L11.5 3.5" fill="none" stroke="#FBF8F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const isDigitalBike = (client?: string) => !client || /digital\s*bike/i.test(client)

// Client signature on its ink plate: the Digital Bike logo, or the client's name in brass
// capitals for other clients. The page must include PLATE_CSS.
export function SponsorPlate({ client, height = 40, padX = 14, padY = 9 }: { client?: string; height?: number; padX?: number; padY?: number }) {
  return (
    <span className="plate" style={{ height, padding: `${padY}px ${padX}px` }}>
      {isDigitalBike(client)
        ? <img src="/brand/logo.png" alt="Digital Bike" />
        : <span className="plate-txt">{client}</span>}
    </span>
  )
}

type CardKind = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error'; retry: () => void } | { kind: 'closed'; campaign: CampaignInfo; onOpen?: () => void }

/** Same card as the sign-up form, for a campaign that cannot take players (or is loading). */
export function StateCard(p: CardKind) {
  const c = p.kind === 'closed' ? p.campaign : null
  const copy = p.kind === 'closed' ? closedCopy(p.campaign) : closedCopy(null)
  return (
    <div className="su">
      <style>{CSS}</style>
      <div className="su-wrap">
        <div className="su-card" aria-live="polite">
          {p.kind === 'loading' ? (
            <>
              <div className="eyebrow">Claw</div>
              <div className="spin" aria-hidden="true" />
              <p className="state-sub">Chargement du jeu…</p>
            </>
          ) : p.kind === 'error' ? (
            <>
              <div className="eyebrow">Connexion</div>
              <h1>Réseau <em>indisponible</em></h1>
              <p className="state-sub">Impossible de joindre le jeu. Vérifie ta connexion.</p>
              <button className="go" type="button" onClick={p.retry}>Réessayer</button>
            </>
          ) : (
            <>
              <div className="eyebrow">{c?.clientName || copy.eyebrow}</div>
              <h1 style={{ fontSize: 38, lineHeight: 1.05 }}>{copy.title} <em>{copy.em}</em></h1>
              {c?.state === 'upcoming' && p.kind === 'closed' && <Countdown to={c.startsAt} onDone={p.onOpen} />}
              <p className="state-sub" style={{ marginTop: 14 }}>{copy.sub}</p>
            </>
          )}
        </div>
        {c && <SponsorPlate client={c.clientName} />}
      </div>
    </div>
  )
}

export default function Signup({ campaign, onDone }: { campaign: PublicCampaign; onDone: (auth: Auth) => void }) {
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
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campaign.slug)}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firstName, email, acceptTerms, marketingOptIn, deviceId: deviceId() }),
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
      <div className="su-wrap">
        <form className="su-card" onSubmit={submit} noValidate>
          <div className="eyebrow">{campaign.clientName || (campaign.gameType === 'slice' ? 'Éclats' : 'Claw')}</div>
          <h1>Prêt à <em>jouer</em> ?</h1>
          <p className="lead">{campaign.name ? <>{campaign.name}<br /></> : null}{campaign.gameType === 'slice' ? 'Inscris-toi pour entrer dans la ronde des Éclats.' : 'Inscris-toi pour prendre la pince.'}</p>

          {campaign.prizes.length > 0 && (
            <div className="gifts">
              <span className="lbl">À gagner</span>
              <p aria-label={campaign.prizes.map(g => g.name).join(', ')}>{campaign.prizes.map((g, i) => <span key={g.id}>{i > 0 && <i aria-hidden="true">·</i>}{g.name}</span>)}</p>
            </div>
          )}

          <label className="field">
            <span className="lbl">Prénom</span>
            <input type="text" value={firstName} onChange={e => setFirstName(e.target.value)}
              autoComplete="given-name" maxLength={40} placeholder="Ton prénom" required />
          </label>
          <label className="field">
            <span className="lbl">Email</span>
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

          <button className="go" type="submit" disabled={sending}>{sending ? '…' : 'Jouer'}</button>
          <p className="note">Ton prénom s'affichera sur l'écran du jeu.</p>
        </form>

        <SponsorPlate client={campaign.clientName} />
      </div>
    </div>
  )
}
