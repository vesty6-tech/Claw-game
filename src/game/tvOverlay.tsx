import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { closedCopy, type CampaignInfo } from './campaign'
import { Countdown } from './Countdown'

// TV overlay pieces shared by the claw screen ("studio" look) and the Éclats screen:
// Luxe clair tokens, QR card, closed/upcoming state card, toasts.

export const SERIF = '"Cormorant Garamond", "Cormorant", Garamond, "Times New Roman", serif'
export const INK = '#1C1A17'

// "Luxe clair" tokens and the studio overlay components.
export const LUXE_CSS = `
  .luxe {
    --ivory: #F6F1E7; --porcelain: #FBF8F2; --sand: #E9DFCC;
    --gold: #B08D57; --gold-deep: #8A6A3A;
    --gold-sheen: linear-gradient(135deg, #D9C08C 0%, #B08D57 45%, #8A6A3A 100%);
    --ink: #1C1A17; --muted: #857A6B; --hairline: rgba(28,26,23,0.12);
    --serif: ${SERIF};
    --shadow: 0 1px 2px rgba(60,45,25,0.08), 0 12px 32px -12px rgba(60,45,25,0.28);
    font-family: 'Inter Tight', system-ui, sans-serif; color: var(--ink);
  }
  .luxe .label {
    font: 600 clamp(9px, 0.68vw, 12px)/1 'Inter Tight', system-ui, sans-serif;
    letter-spacing: 0.26em; text-transform: uppercase; color: var(--gold-deep);
  }
  .luxe .pill {
    background: var(--porcelain); border: 1px solid rgba(176,141,87,0.55);
    border-radius: 999px; box-shadow: var(--shadow);
  }
  .luxe .chip {
    display: flex; align-items: center; gap: clamp(8px, 0.8vw, 14px);
    padding: clamp(6px, 0.55vw, 10px) clamp(8px, 0.7vw, 12px) clamp(6px, 0.55vw, 10px) clamp(12px, 1vw, 18px);
    animation: luxeIn .5s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .chip-name {
    font: 600 clamp(17px, 1.45vw, 28px)/1 var(--serif); letter-spacing: -0.005em;
    max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .luxe .chip-score {
    min-width: 2.1em; text-align: center; padding: 0.38em 0.7em; border-radius: 999px;
    background: var(--ink); color: var(--porcelain);
    font: 600 clamp(11px, 0.85vw, 15px)/1 'Inter Tight', system-ui, sans-serif;
  }
  .luxe .gem {
    width: clamp(8px, 0.62vw, 11px); aspect-ratio: 1; border-radius: 50%; flex: none;
    box-shadow: inset 0 -1px 2px rgba(0,0,0,0.35), inset 0 1px 1px rgba(255,255,255,0.45), 0 0 0 2px var(--porcelain), 0 0 0 3px rgba(176,141,87,0.6);
  }
  .luxe .timer {
    position: absolute; left: 0; top: 0; opacity: 0; transition: opacity .4s ease-out; pointer-events: none;
    width: clamp(54px, 4.6vw, 84px); aspect-ratio: 1; border-radius: 50%; display: grid; place-items: center;
    background: radial-gradient(circle at 50% 35%, #FFFDF9, var(--porcelain) 60%, #F3ECDF);
    box-shadow: var(--shadow), 0 0 0 1px rgba(176,141,87,0.35);
  }
  .luxe .timer-num { font: 500 clamp(20px, 1.9vw, 34px)/1 var(--serif); transition: color .4s; }
  .luxe .qr-card {
    position: absolute; pointer-events: none; text-align: center;
    right: clamp(20px, 3.4vw, 64px); bottom: clamp(20px, 4.6vh, 64px);
    background: var(--porcelain); padding: clamp(14px, 1.3vw, 26px) clamp(14px, 1.3vw, 26px) clamp(12px, 1.1vw, 22px);
    box-shadow: 0 2px 4px rgba(60,45,25,0.08), 0 30px 60px -24px rgba(60,45,25,0.45);
    animation: luxeIn .8s .2s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .qr-card::before {
    content: ''; position: absolute; inset: clamp(5px, 0.45vw, 8px); border: 1px solid var(--gold); pointer-events: none;
  }
  .luxe .qr-card::after {
    content: ''; position: absolute; inset: clamp(8px, 0.7vw, 12px); border: 1px solid rgba(176,141,87,0.35); pointer-events: none;
  }
  .luxe .qr-img { width: clamp(118px, 10.5vw, 210px); aspect-ratio: 1; display: block; margin: clamp(6px, 0.5vw, 10px) auto 0; }
  .luxe .qr-title { font: 600 clamp(18px, 1.5vw, 30px)/1.05 var(--serif); margin-top: clamp(10px, 0.9vw, 16px); letter-spacing: -0.005em; }
  .luxe .qr-title em { font-style: italic; font-weight: 500; color: var(--gold-deep); }
  .luxe .qr-sub { font: 400 clamp(10px, 0.72vw, 13px)/1.4 'Inter Tight', system-ui, sans-serif; color: var(--muted); margin-top: 6px; }
  .luxe .rule { height: 1px; background: linear-gradient(90deg, transparent, var(--gold), transparent); }
  .luxe .toast {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    background: var(--porcelain); text-align: center; min-width: clamp(260px, 24vw, 440px);
    padding: clamp(18px, 1.8vw, 32px) clamp(28px, 2.8vw, 52px) clamp(16px, 1.5vw, 28px);
    box-shadow: 0 2px 4px rgba(60,45,25,0.08), 0 40px 80px -30px rgba(60,45,25,0.5);
    animation: toastIn .6s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .toast::before { content: ''; position: absolute; inset: 7px; border: 1px solid rgba(176,141,87,0.6); pointer-events: none; }
  .luxe .toast-title { font: italic 500 clamp(34px, 3.2vw, 60px)/1 var(--serif); letter-spacing: -0.01em; margin: 12px 0 14px; }
  .luxe .toast-name { font: 600 clamp(18px, 1.5vw, 28px)/1.1 var(--serif); }
  .luxe .toast-meta { color: var(--muted); font-size: clamp(11px, 0.8vw, 14px); margin-top: 6px; }
  .luxe .toast-gift { font: 500 clamp(26px, 2.3vw, 44px)/1.08 var(--serif); letter-spacing: -0.005em; margin-top: 14px; max-width: 18ch; margin-inline: auto; }
  .luxe .toast.miss { min-width: clamp(220px, 19vw, 360px); padding-bottom: clamp(14px, 1.3vw, 24px); }
  .luxe .toast.miss .toast-title { font-size: clamp(28px, 2.5vw, 46px); margin: 10px 0 12px; }
  .luxe .state-title { font: 600 clamp(20px, 1.75vw, 34px)/1.08 var(--serif); margin: clamp(12px, 1vw, 18px) auto 0; letter-spacing: -0.005em; text-wrap: balance; }
  .luxe .state-title em { font-style: italic; font-weight: 500; color: var(--gold-deep); display: block; text-wrap: balance; }
  .luxe .state-card { width: clamp(240px, 21vw, 400px); }
  .luxe .cd { display: flex; justify-content: center; margin-top: clamp(14px, 1.2vw, 22px); }
  .luxe .cd-u { display: grid; justify-items: center; gap: clamp(5px, 0.45vw, 8px); padding: 0 clamp(8px, 0.8vw, 14px); }
  .luxe .cd-u + .cd-u { border-left: 1px solid rgba(176,141,87,0.38); }
  .luxe .cd-n { font: 500 clamp(26px, 2.5vw, 48px)/1 var(--serif); letter-spacing: 0; }
  .luxe .cd-l { font: 600 clamp(8px, 0.55vw, 10px)/1 'Inter Tight', system-ui, sans-serif; letter-spacing: 0.22em; text-transform: uppercase; color: var(--gold-deep); }
  .luxe .pearl {
    width: clamp(22px, 1.8vw, 32px); aspect-ratio: 1; border-radius: 50%; margin: 14px auto 0;
    box-shadow: 0 6px 14px -6px rgba(60,45,25,0.5);
  }
  /* Last, so it wins over the font shorthands above. */
  .luxe .num { font-variant-numeric: tabular-nums lining-nums; }
  @keyframes luxeIn { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
  @keyframes toastIn { from { opacity: 0; transform: translate(-50%, calc(-50% + 12px)) scale(.98) } to { opacity: 1; transform: translate(-50%, -50%) } }
`

// Swatch for the win card, matching the ball finishes.
export function prizeSwatch(color?: string) {
  switch (color?.toLowerCase()) {
    case '#c8a46a': return 'radial-gradient(circle at 35% 28%, #FFF4D8 0%, #E4C287 30%, #A8844A 70%, #5E4626 100%)'
    case '#dcdde0': return 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #E6E6E4 28%, #8E8E8C 62%, #3A3A38 100%)'
    case '#cdbb98': return 'radial-gradient(circle at 35% 28%, #F6EBD6 0%, #D8C3A0 40%, #9C8564 100%)'
    case '#24211d': return 'radial-gradient(circle at 35% 28%, #77716A 0%, #24211D 32%, #0B0A09 100%)'
    case '#f1ebdf': return 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #F3EADC 35%, #E6D6CF 62%, #BBA98F 100%)'
    default: return `radial-gradient(circle at 32% 28%, #fff 0%, ${color ?? '#ccc'} 42%, rgba(0,0,0,0.25) 115%)`
  }
}

/** QR code (data URL) pointing at `/play/<slug>`, drawn in ink on porcelain. */
export function usePlayQr(slug: string | undefined, light = '#FBF8F2') {
  const [qr, setQr] = useState('')
  useEffect(() => {
    if (!slug) return
    const origin = window.location.origin
    QRCode.toDataURL(`${origin}/play/${slug}`, { width: 420, margin: 0, color: { dark: INK, light } }).then(setQr)
  }, [slug, light])
  return qr
}

/** Bottom-right "Scannez pour jouer" card. Needs LUXE_CSS inside a `.luxe` root. */
export function QrCard({ qr }: { qr: string }) {
  return (
    <div className="qr-card">
      <div className="label">Scannez pour jouer</div>
      {qr && <img className="qr-img" src={qr} alt="QR code pour jouer" />}
      <div className="qr-title">Tentez votre <em>chance</em></div>
      <div className="qr-sub">Jusqu'à 3 joueurs · sans application</div>
    </div>
  )
}

/** Same corner, for a campaign that is not live (with the countdown when it is scheduled). */
export function ClosedCard({ campaign }: { campaign: CampaignInfo }) {
  const closed = closedCopy(campaign)
  return (
    <div key={campaign.state} className="qr-card state-card">
      <div className="label">{closed.eyebrow}</div>
      <div className="state-title">{closed.title} <em>{closed.em}</em></div>
      {campaign.state === 'upcoming' && <Countdown to={campaign.startsAt} />}
      <div className="rule" style={{ margin: 'clamp(12px, 1vw, 18px) auto 0', width: '40%' }} />
      <div className="qr-sub" style={{ marginTop: 10 }}>{campaign.clientName || closed.sub}</div>
    </div>
  )
}
