// Back-office styles: "Luxe clair" tokens from index.html, tuned for a dense work tool.
// Cormorant for page titles only; Inter Tight + tabular numerals everywhere else.

export const CSS = `
.adm { min-height: 100vh; min-height: 100dvh; background: var(--ivory); color: var(--ink);
  font: 400 14px/1.45 var(--font-ui); -webkit-tap-highlight-color: transparent;
  --line: rgba(28,26,23,.10); --line-strong: rgba(28,26,23,.18); --field: #FFFEFB;
  --s-blue: #2C5491; --s-gold: #B9862F; --s-green: #1F7A55;
  --ok: #1F6B4C; --ok-bg: rgba(31,122,85,.10); --warn: #8A5A12; --warn-bg: rgba(185,134,47,.14);
  --err: #8E2A30; --err-bg: rgba(168,52,58,.07); --info: #2C5491; --info-bg: rgba(44,84,145,.09);
  --radius: 6px; }
.adm *, .adm *::before, .adm *::after { box-sizing: border-box; }
.adm .num, .adm td, .adm .kpi-v, .adm .tab-n { font-variant-numeric: lining-nums tabular-nums; }
.adm a { color: inherit; }
.adm :focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.adm .sm-only { display: none; }
.adm .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---------- shell */
.adm-top { position: sticky; top: 0; z-index: 20; height: 56px; display: flex; align-items: center; gap: 16px;
  padding: 0 max(16px, env(safe-area-inset-left)); background: rgba(251,248,242,.92); backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--line); }
.adm-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--ink); }
.adm-brand .mark { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: var(--ink);
  box-shadow: inset 0 0 0 1px rgba(217,192,140,.55); }
.adm-brand .mark i { width: 8px; height: 8px; border-radius: 50%; background: var(--gold-sheen); }
.adm-brand b { font: 600 11px/1 var(--font-ui); letter-spacing: .26em; text-transform: uppercase; }
.adm-brand span { font: 500 11px/1 var(--font-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--gold-ink); }
.adm-top .grow { flex: 1; }
.adm-mock { font: 600 10px/1 var(--font-ui); letter-spacing: .18em; text-transform: uppercase; padding: 5px 8px; border-radius: 3px;
  color: var(--warn); background: var(--warn-bg); }
.adm-main { width: min(1240px, 100%); margin: 0 auto; padding: 24px max(16px, env(safe-area-inset-left)) 64px; }

/* ---------- page header */
.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 6px; font-size: 12.5px; color: var(--muted-ink); }
.crumbs a { text-decoration: none; color: var(--muted-ink); }
.crumbs a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.ph { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 20px; margin-bottom: 20px; }
.ph h1 { font: 500 34px/1.05 var(--font-display); letter-spacing: -.01em; margin: 0; }
.ph .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin-top: 8px; color: var(--muted-ink); font-size: 13px; }
.ph .actions { display: flex; flex-wrap: wrap; gap: 8px; }

/* ---------- buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 36px; padding: 0 16px; border-radius: 999px;
  font: 600 13px/1 var(--font-ui); letter-spacing: .01em; cursor: pointer; white-space: nowrap; text-decoration: none;
  border: 1px solid var(--line-strong); background: var(--porcelain); color: var(--ink);
  transition: background-color .15s ease-out, border-color .15s ease-out, box-shadow .15s ease-out, opacity .15s; }
.btn:hover { background: #fff; border-color: rgba(28,26,23,.3); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: .5; cursor: default; transform: none; }
.btn.primary { background: var(--ink); color: var(--porcelain); border-color: var(--ink);
  box-shadow: inset 0 0 0 2px var(--ink), inset 0 0 0 3px rgba(217,192,140,.5); }
.btn.primary:hover { background: #2B2823; }
.btn.ghost { background: transparent; border-color: transparent; }
.btn.ghost:hover { background: rgba(28,26,23,.05); }
.btn.danger { color: var(--err); }
.btn.danger:hover { border-color: rgba(142,42,48,.45); background: var(--err-bg); }
.btn.sm { height: 30px; padding: 0 12px; font-size: 12.5px; }
.btn.icon { width: 32px; height: 32px; padding: 0; }
.btn svg { flex: 0 0 auto; }

/* ---------- cards */
.card { background: var(--porcelain); border: 1px solid var(--line); border-radius: var(--radius);
  box-shadow: 0 1px 2px rgba(60,45,25,.04); }
.card-h { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); }
.card-h h2, .sec-t { margin: 0; font: 600 11px/1.2 var(--font-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--gold-ink); }
.card-b { padding: 18px; }
.card-sub { font-size: 12.5px; color: var(--muted-ink); }

/* ---------- badges */
.badge { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px; white-space: nowrap;
  font: 600 11.5px/1 var(--font-ui); letter-spacing: .02em; border: 1px solid transparent; }
.badge i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.badge.live { color: var(--ok); background: var(--ok-bg); border-color: rgba(31,122,85,.25); }
.badge.live i { animation: adm-pulse 1.8s ease-in-out infinite; }
.badge.upcoming { color: var(--info); background: var(--info-bg); border-color: rgba(44,84,145,.22); }
.badge.draft { color: var(--muted-ink); background: rgba(28,26,23,.05); border-color: var(--line); }
.badge.draft i { background: transparent; border: 1.5px solid currentColor; }
.badge.ended { color: #4A443B; background: var(--sand); border-color: rgba(28,26,23,.08); }
.badge.archived { color: var(--muted-ink); background: transparent; border: 1px dashed var(--line-strong); }
.badge.archived i { display: none; }
.badge.yes { color: var(--ok); background: var(--ok-bg); }
.badge.no { color: var(--muted-ink); background: rgba(28,26,23,.05); }
.badge.game { gap: 5px; padding: 0 9px 0 7px; color: var(--gold-ink); background: var(--porcelain); border: 1px solid rgba(176,141,87,.38); }
.badge.game svg { flex: none; }
.badge.game.slice { background: linear-gradient(180deg, #FFFDF8, rgba(217,192,140,.18)); }
@keyframes adm-pulse { 0%,100% { opacity: 1 } 50% { opacity: .35 } }

/* ---------- forms */
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.field > .lbl { font: 600 12px/1.2 var(--font-ui); color: #3A352E; }
.field .hint { font-size: 12px; color: var(--muted-ink); }
.field .ferr { font-size: 12.5px; color: var(--err); font-weight: 500; }
.inp, .sel, .ta { width: 100%; height: 38px; padding: 0 12px; border-radius: 4px; border: 1px solid var(--line-strong); background: var(--field);
  font: 500 14px/1 var(--font-ui); color: var(--ink); caret-color: var(--gold-deep); outline: none;
  transition: border-color .15s ease-out, box-shadow .15s ease-out; }
.ta { height: auto; min-height: 38px; padding: 9px 12px; line-height: 1.4; resize: vertical; }
.inp::placeholder, .ta::placeholder { color: #9B9083; }
.inp:focus, .sel:focus, .ta:focus { border-color: var(--gold); box-shadow: 0 0 0 3px rgba(176,141,87,.22); outline: none; }
.inp[aria-invalid=true], .sel[aria-invalid=true] { border-color: rgba(168,52,58,.7); box-shadow: 0 0 0 3px rgba(168,52,58,.10); }
.inp.num { text-align: right; }
.sel { appearance: none; padding-right: 32px; cursor: pointer;
  background: var(--field) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%236B6052' stroke-width='1.5'/%3E%3C/svg%3E") no-repeat right 12px center; }
.inp-wrap { position: relative; display: flex; align-items: center; }
.inp-wrap .pre { position: absolute; left: 12px; color: var(--muted-ink); font-size: 13px; pointer-events: none; }
.inp-wrap .inp { padding-left: var(--pre, 12px); }
.search { position: relative; }
.search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--muted-ink); pointer-events: none; }
.search .inp { padding-left: 34px; }

.toggle { position: relative; display: inline-flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; font-size: 13px; }
.toggle input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.toggle .tr { width: 34px; height: 20px; border-radius: 999px; background: rgba(28,26,23,.16); position: relative; flex: 0 0 auto;
  transition: background-color .18s ease-out; }
.toggle .tr::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .18s ease-out; }
.toggle input:checked + .tr { background: var(--ok); }
.toggle input:checked + .tr::after { transform: translateX(14px); }
.toggle input:focus-visible + .tr { outline: 2px solid var(--gold); outline-offset: 2px; }
.toggle input:disabled + .tr { opacity: .5; }

.range { -webkit-appearance: none; appearance: none; width: 100%; height: 24px; background: transparent; cursor: pointer; }
.range::-webkit-slider-runnable-track { height: 4px; border-radius: 2px;
  background: linear-gradient(90deg, var(--gold) 0 var(--p), rgba(28,26,23,.14) var(--p) 100%); }
.range::-moz-range-track { height: 4px; border-radius: 2px; background: rgba(28,26,23,.14); }
.range::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--gold); }
.range::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -7px; border-radius: 50%;
  background: var(--porcelain); border: 2px solid var(--gold-deep); box-shadow: 0 1px 3px rgba(60,45,25,.3); }
.range::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--porcelain); border: 2px solid var(--gold-deep); }
.range:focus-visible { outline: none; }
.range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px rgba(176,141,87,.35); }

/* ---------- alerts & toasts */
.alert { padding: 10px 14px; border-radius: 4px; font-size: 13.5px; line-height: 1.45; border-left: 2px solid; }
.alert.err { background: var(--err-bg); border-color: #A8343A; color: var(--err); }
.alert.info { background: var(--info-bg); border-color: var(--info); color: #23426F; }
.alert.warn { background: var(--warn-bg); border-color: var(--gold); color: var(--warn); }
.toasts { position: fixed; z-index: 50; left: 50%; bottom: max(20px, env(safe-area-inset-bottom)); transform: translateX(-50%);
  display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; width: min(420px, calc(100% - 32px)); }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 999px;
  background: var(--ink); color: var(--porcelain); font-size: 13px; font-weight: 500;
  box-shadow: 0 10px 30px -10px rgba(28,26,23,.6); animation: adm-in .22s ease-out both; }
.toast.err { background: #7A2328; }
.toast svg { color: #D9C08C; }
@keyframes adm-in { from { opacity: 0; transform: translateY(6px) } }

/* ---------- tables */
.tbl-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.tbl th { position: sticky; top: 0; text-align: left; font: 600 11px/1.2 var(--font-ui); letter-spacing: .12em; text-transform: uppercase;
  color: var(--muted-ink); padding: 10px 14px; background: var(--porcelain); border-bottom: 1px solid var(--line-strong); white-space: nowrap; }
.tbl td { padding: 10px 14px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.tbl tr:last-child td { border-bottom: 0; }
.tbl tbody tr:hover td { background: rgba(176,141,87,.05); }
.tbl .r { text-align: right; }
.tbl .c { text-align: center; }
.tbl .muted { color: var(--muted-ink); }
.tbl .nowrap { white-space: nowrap; }
.tbl tr.clickable { cursor: pointer; }
.code { font: 600 13.5px/1 ui-monospace, 'SF Mono', Menlo, monospace; letter-spacing: .14em; padding: 4px 7px; border-radius: 3px;
  background: rgba(176,141,87,.12); color: var(--gold-ink); white-space: nowrap; }
.empty { padding: 40px 20px; text-align: center; color: var(--muted-ink); }
.empty b { display: block; font: 500 22px/1.2 var(--font-display); color: var(--ink); margin-bottom: 6px; }

/* ---------- progress */
.bar { position: relative; height: 6px; border-radius: 3px; background: rgba(28,26,23,.08); overflow: hidden; min-width: 60px; }
.bar > i { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: var(--gold); }
.bar > i.low { background: #A8343A; }
.bar > i.redeemed { background: var(--s-green); }

/* ---------- login */
.login { min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 24px 16px; background: var(--paper); }
.login form { position: relative; width: min(400px, 100%); padding: 38px 30px 30px; border-radius: 6px; background: var(--porcelain);
  border: 1px solid var(--hairline); box-shadow: var(--shadow-soft); display: flex; flex-direction: column; gap: 18px; }
.login form::before { content: ''; position: absolute; inset: 7px; border: 1px solid rgba(176,141,87,.38); border-radius: 3px; pointer-events: none; }
.login .eyebrow { display: flex; align-items: center; justify-content: center; gap: 12px;
  font: 600 10.5px/1 var(--font-ui); letter-spacing: .28em; text-transform: uppercase; color: var(--gold-ink); }
.login .eyebrow::before, .login .eyebrow::after { content: ''; width: 26px; height: 1px; background: var(--gold); opacity: .7; }
.login h1 { text-align: center; font: 500 38px/1 var(--font-display); margin: 0; }
.login h1 em { font-style: italic; color: var(--gold-ink); }
.login p { margin: -6px 0 4px; text-align: center; color: var(--muted-ink); font-size: 14px; }
.login .inp { height: 46px; font-size: 15px; }
.login .btn { height: 46px; font-size: 13px; letter-spacing: .24em; text-transform: uppercase; }
.pw { position: relative; }
.pw .inp { padding-right: 46px; }
.pw button { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 38px; height: 38px; border: 0; background: transparent;
  color: var(--muted-ink); border-radius: 4px; cursor: pointer; display: grid; place-items: center; }
.pw button:hover { color: var(--ink); }

/* ---------- campaign list */
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 16px; }
.toolbar .search { flex: 1 1 240px; max-width: 360px; }
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 999px; background: rgba(28,26,23,.05); border: 1px solid var(--line); }
.seg button { height: 28px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; cursor: pointer; white-space: nowrap;
  font: 600 12.5px/1 var(--font-ui); color: var(--muted-ink); display: inline-flex; align-items: center; gap: 6px; }
.seg button:hover { color: var(--ink); }
.seg button[aria-pressed=true] { background: var(--porcelain); color: var(--ink); box-shadow: 0 1px 2px rgba(60,45,25,.12), 0 0 0 1px var(--line); }
.seg .tab-n { font-weight: 500; color: var(--muted-ink); font-size: 11.5px; }

.camp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; }
.camp { display: flex; flex-direction: column; gap: 14px; padding: 16px 18px; text-decoration: none; color: inherit;
  transition: border-color .15s ease-out, box-shadow .15s ease-out, transform .15s ease-out; }
.camp:hover { border-color: rgba(176,141,87,.55); box-shadow: 0 1px 2px rgba(60,45,25,.05), 0 12px 28px -18px rgba(60,45,25,.4); }
.camp-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.camp .client { font: 600 11px/1.2 var(--font-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--gold-ink); }
.camp h3 { margin: 4px 0 0; font: 600 16.5px/1.25 var(--font-ui); letter-spacing: -.005em; }
.camp .dates { font-size: 12.5px; color: var(--muted-ink); display: flex; align-items: center; gap: 6px; }
.camp-meta { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; }
.camp-meta .game-info { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted-ink); }
.camp-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding-top: 12px; border-top: 1px solid var(--line); }
.camp-stats div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.camp-stats b { font: 600 17px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
.camp-stats span { font-size: 11px; color: var(--muted-ink); white-space: nowrap; }
.camp-stats .bar { margin-top: 4px; height: 4px; }

/* ---------- detail */
.tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--line-strong); margin-bottom: 20px; overflow-x: auto; scrollbar-width: none; }
.tabs button { position: relative; height: 42px; padding: 0 14px; border: 0; background: transparent; cursor: pointer; white-space: nowrap;
  font: 600 13.5px/1 var(--font-ui); color: var(--muted-ink); display: inline-flex; align-items: center; gap: 8px; }
.tabs button:hover { color: var(--ink); }
.tabs button[aria-selected=true] { color: var(--ink); }
.tabs button[aria-selected=true]::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: -1px; height: 2px; background: var(--gold); border-radius: 2px 2px 0 0; }
.tabs .tab-n { font-size: 11.5px; font-weight: 600; padding: 3px 6px; border-radius: 999px; background: rgba(28,26,23,.06); color: var(--muted-ink); }

.links { display: grid; grid-template-columns: 1fr 1fr auto; gap: 14px; margin-bottom: 16px; }
.link-box { padding: 14px 16px; display: flex; flex-direction: column; justify-content: center; gap: 8px; min-width: 0; }
.link-box .lbl { font: 600 11px/1.2 var(--font-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--gold-ink); }
.link-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.link-row a.url { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px;
  font-family: ui-monospace, 'SF Mono', Menlo, monospace; color: var(--ink); text-decoration: none; }
.link-row a.url:hover { text-decoration: underline; text-underline-offset: 3px; }
.qr-box { padding: 12px; display: flex; align-items: center; gap: 14px; }
.qr-box img { width: 84px; height: 84px; border-radius: 3px; background: #fff; border: 1px solid var(--line); image-rendering: pixelated; }
.qr-box .qr-side { display: flex; flex-direction: column; gap: 6px; }

.range-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-bottom: 16px; }
.range-bar .dates { display: flex; align-items: center; gap: 6px; }
.range-bar .inp { height: 32px; width: 150px; font-size: 13px; }
.range-bar .lbl { font-size: 12.5px; color: var(--muted-ink); }

.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: var(--line); border: 1px solid var(--line);
  border-radius: var(--radius); overflow: hidden; margin-bottom: 16px; }
.kpi { background: var(--porcelain); padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.kpi-l { font: 600 11px/1.2 var(--font-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--muted-ink); }
.kpi-v { font: 600 28px/1 var(--font-ui); letter-spacing: -.02em; color: var(--ink); }
.kpi-s { font-size: 12px; color: var(--muted-ink); }

.charts { display: grid; grid-template-columns: 1.7fr 1fr; gap: 16px; margin-bottom: 16px; }
.chart { position: relative; }
.chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.chart .axis { font: 500 10.5px var(--font-ui); fill: var(--muted-ink); font-variant-numeric: tabular-nums; }
.chart .grid { stroke: rgba(28,26,23,.08); stroke-width: 1; }
.chart .base { stroke: rgba(28,26,23,.25); stroke-width: 1; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12.5px; color: #3A352E; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 12px; height: 3px; border-radius: 2px; }
.legend i.dot { width: 8px; height: 8px; border-radius: 50%; }
.tip { position: absolute; z-index: 5; pointer-events: none; min-width: 150px; padding: 9px 11px; border-radius: 4px; background: var(--ink); color: var(--porcelain);
  font-size: 12px; line-height: 1.5; box-shadow: 0 10px 24px -10px rgba(28,26,23,.6); transform: translate(-50%, calc(-100% - 10px)); white-space: nowrap; }
.tip b { display: block; font-weight: 600; margin-bottom: 3px; color: #E9DFCC; }
.tip b::first-letter { text-transform: uppercase; }
.tip .row { display: flex; align-items: center; justify-content: space-between; gap: 14px; font-variant-numeric: tabular-nums; }
.tip .row span { display: inline-flex; align-items: center; gap: 6px; }
.tip .row i { width: 8px; height: 8px; border-radius: 50%; box-shadow: 0 0 0 1.5px var(--ink), 0 0 0 2.5px rgba(255,255,255,.6); }
.data-toggle { margin-top: 10px; font-size: 12.5px; }
.data-toggle summary { cursor: pointer; color: var(--muted-ink); width: max-content; }
.data-toggle summary:hover { color: var(--ink); }
.data-toggle .tbl-wrap { max-height: 260px; margin-top: 8px; border: 1px solid var(--line); border-radius: 4px; }

/* ---------- campaign form */
.form-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.form-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ph-logo { flex: 0 0 auto; width: 88px; height: 56px; object-fit: contain; padding: 6px; border-radius: 8px;
  border: 1px solid var(--line); background: repeating-conic-gradient(#EFE8DC 0 25%, #FBF8F2 0 50%) 0 0 / 12px 12px; }
@media (max-width: 560px) { .ph-logo { width: 64px; height: 44px; } }
.logo-pick { display: flex; align-items: center; gap: 14px; padding: 10px; border: 1px dashed var(--line-strong);
  border-radius: var(--radius); background: var(--field); }
.logo-prev { flex: 0 0 auto; width: 168px; height: 84px; display: grid; place-items: center; border-radius: 8px;
  border: 1px solid var(--line); color: var(--muted-ink); font-size: 12px;
  background: repeating-conic-gradient(#EFE8DC 0 25%, #FBF8F2 0 50%) 0 0 / 14px 14px; }
.logo-prev img { max-width: 90%; max-height: 80%; object-fit: contain; }
.logo-pick:not(.has) .logo-prev { background: var(--porcelain); }
.logo-act { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.logo-drop { font-size: 12px; color: var(--muted-ink); }
@media (max-width: 560px) { .logo-pick { flex-direction: column; align-items: stretch; } .logo-prev { width: 100%; } }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.stack { display: flex; flex-direction: column; gap: 14px; }
.prob-out { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.prob-out b { font: 600 22px/1 var(--font-ui); font-variant-numeric: tabular-nums; }
.prob-help { font-size: 13px; color: #3A352E; padding: 9px 12px; border-radius: 4px; background: rgba(176,141,87,.10); }
.slug-prev { font: 12px/1.4 ui-monospace, 'SF Mono', Menlo, monospace; color: var(--muted-ink); word-break: break-all; }
.slug-prev b { color: var(--ink); font-weight: 600; }
/* game picker: two porcelain cards acting as radios */
.game-pick { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.game-opt { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px 34px 12px 12px; cursor: pointer;
  border-radius: var(--radius); border: 1px solid var(--line-strong); background: var(--field);
  transition: border-color .15s ease-out, box-shadow .15s ease-out, background .15s ease-out; }
.game-opt:hover { border-color: rgba(176,141,87,.55); }
.game-opt input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.game-opt .g-art { flex: none; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 40%, #FFFFFF, var(--ivory) 70%); box-shadow: inset 0 0 0 1px rgba(176,141,87,.28); }
.game-opt .g-txt { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.game-opt .g-txt b { font: 500 21px/1.05 var(--font-display); letter-spacing: .01em; color: var(--ink); }
.game-opt .g-txt span { font-size: 12.5px; line-height: 1.35; color: var(--muted-ink); }
.game-opt .g-tick { position: absolute; top: 10px; right: 10px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center;
  border: 1px solid var(--line-strong); color: transparent; background: var(--porcelain); transition: all .15s ease-out; }
.game-opt:has(input:checked) { border-color: var(--gold); background: linear-gradient(180deg, #FFFDF8, rgba(217,192,140,.12));
  box-shadow: 0 0 0 1px var(--gold), 0 10px 24px -18px rgba(60,45,25,.5); }
.game-opt:has(input:checked) .g-tick { border-color: var(--gold-deep); background: var(--gold-sheen); color: #FFFDF8; }
.game-opt:has(input:focus-visible) { outline: 2px solid var(--gold); outline-offset: 2px; }
.game-pick[aria-invalid=true] .game-opt { border-color: var(--err); }

.prizes { display: flex; flex-direction: column; }
.prize { display: grid; grid-template-columns: 28px minmax(0, 2.2fr) 90px 96px 90px 58px 34px; gap: 10px; align-items: start;
  padding: 12px 18px; border-bottom: 1px solid var(--line); }
.prize.head { padding-top: 10px; padding-bottom: 8px; align-items: end; font: 600 10.5px/1.2 var(--font-ui); letter-spacing: .12em;
  text-transform: uppercase; color: var(--muted-ink); background: rgba(28,26,23,.02); }
.prize.off { background: rgba(28,26,23,.025); }
.prize.off .p-main .inp { color: var(--muted-ink); }
.prize .reorder { display: flex; flex-direction: column; gap: 2px; padding-top: 2px; }
.prize .reorder button { width: 26px; height: 17px; border: 0; border-radius: 3px; background: transparent; color: var(--muted-ink); cursor: pointer; display: grid; place-items: center; }
.prize .reorder button:hover:not(:disabled) { background: rgba(28,26,23,.06); color: var(--ink); }
.prize .reorder button:disabled { opacity: .3; cursor: default; }
.prize .p-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.prize .p-main .ta { min-height: 32px; height: 32px; font-size: 13px; padding: 7px 12px; font-weight: 400; }
.prize .inp { height: 34px; }
.prize .won { font-size: 11.5px; color: var(--muted-ink); margin-top: 4px; white-space: nowrap; }
.prize .won.full { color: #8E2A30; }
.prize .pct { font-size: 11.5px; color: var(--gold-ink); margin-top: 4px; font-variant-numeric: tabular-nums; }
.prize .ferr { font-size: 11.5px; color: var(--err); margin-top: 4px; font-weight: 500; }
.prize .cell-l { display: none; font: 600 10.5px/1.2 var(--font-ui); letter-spacing: .1em; text-transform: uppercase; color: var(--muted-ink); margin-bottom: 4px; }
.prize .act-cell { padding-top: 7px; }
.prizes-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 18px; }
.sticky-actions { position: sticky; bottom: 0; z-index: 10; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px;
  margin-top: 16px; padding: 12px max(16px, env(safe-area-inset-left)) max(12px, env(safe-area-inset-bottom)); background: rgba(246,241,231,.94);
  backdrop-filter: blur(6px); border-top: 1px solid var(--line); }
/* keep focused / scrolled-to controls clear of the sticky save bar */
html:has(.adm .sticky-actions) { scroll-padding-bottom: 90px; }
.sticky-actions .grow { flex: 1; }
.sticky-actions .dirty { font-size: 12.5px; color: var(--muted-ink); }

.pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--line);
  font-size: 13px; color: var(--muted-ink); }
.pager .pg { display: flex; align-items: center; gap: 6px; }

.claims-search { display: flex; flex-direction: column; gap: 8px; padding: 18px; }
.claims-search .inp { height: 52px; font: 600 22px/1 ui-monospace, 'SF Mono', Menlo, monospace; letter-spacing: .28em; text-transform: uppercase; padding-left: 44px; }
.claims-search .search svg { left: 15px; }
.claims-search .inp::placeholder { letter-spacing: .06em; text-transform: none; font: 500 15px var(--font-ui); }
.claim-hit { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; padding: 16px 18px; border-top: 1px solid var(--line);
  background: rgba(31,122,85,.05); }
.claim-hit .who { flex: 1 1 220px; min-width: 0; }
.claim-hit .who b { display: block; font-size: 17px; font-weight: 600; }
.claim-hit .who span { font-size: 13px; color: var(--muted-ink); }

.loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 48px 0; color: var(--muted-ink); font-size: 13px; }
.spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid rgba(176,141,87,.25); border-top-color: var(--gold-deep); animation: adm-spin .8s linear infinite; }
@keyframes adm-spin { to { transform: rotate(360deg) } }
.skel { border-radius: 4px; background: linear-gradient(90deg, rgba(28,26,23,.05), rgba(28,26,23,.09), rgba(28,26,23,.05)); background-size: 200% 100%;
  animation: adm-sk 1.4s ease-in-out infinite; }
@keyframes adm-sk { to { background-position: -200% 0 } }

/* ---------- dialog */
.dlg-back { position: fixed; inset: 0; z-index: 40; background: rgba(28,26,23,.35); display: grid; place-items: center; padding: 16px; animation: adm-fade .15s ease-out; }
.dlg { width: min(440px, 100%); padding: 22px; display: flex; flex-direction: column; gap: 12px; box-shadow: 0 30px 60px -20px rgba(28,26,23,.5); }
.dlg h2 { margin: 0; font: 500 26px/1.1 var(--font-display); }
.dlg p { margin: 0; color: #3A352E; }
.dlg .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
@keyframes adm-fade { from { opacity: 0 } }

/* ---------- responsive */
@media (max-width: 1080px) {
  .form-grid { grid-template-columns: 1fr; }
  .prize { grid-template-columns: 28px minmax(0, 1fr) 80px 90px 80px 54px 34px; }
}
@media (max-width: 960px) {
  .links { grid-template-columns: 1fr 1fr; }
  .links .qr-box { grid-column: 1 / -1; }
  .charts { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .adm-main { padding-top: 16px; }
  .ph h1 { font-size: 28px; }
  .ph .actions { width: 100%; }
  .kpis { grid-template-columns: 1fr 1fr; }
  .kpi-v { font-size: 24px; }
  .links { grid-template-columns: 1fr; }
  .row2 { grid-template-columns: 1fr; }
  .game-pick { grid-template-columns: 1fr; }
  .camp-grid { grid-template-columns: 1fr; }
  .toolbar .search { max-width: none; }
  .adm-brand span { display: none; }
  .prize.head { display: none; }
  .prize { grid-template-columns: repeat(6, minmax(0, 1fr)); padding: 14px 16px; gap: 10px;
    grid-template-areas: "state state state ord ord del" "main main main main main main" "stock stock weight weight cap cap"; }
  .prize > .reorder { grid-area: ord; flex-direction: row; justify-content: flex-end; gap: 4px; padding: 0; }
  .prize .reorder button { width: 32px; height: 30px; }
  .prize > .p-main { grid-area: main; }
  .prize > .c-stock { grid-area: stock; } .prize > .c-weight { grid-area: weight; } .prize > .c-cap { grid-area: cap; }
  .prize > .p-state { grid-area: state; align-self: center; }
  .prize > .act-cell { grid-area: del; justify-self: end; padding: 0; }
  .prize .cell-l { display: block; }
  .tbl .hide-sm { display: none; }
  /* tables that become stacked rows on phones */
  .tbl.stack-sm thead { display: none; }
  .tbl.stack-sm tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: center;
    padding: 12px 14px; border-bottom: 1px solid var(--line); }
  .tbl.stack-sm td { padding: 0; border: 0; min-width: 0 !important; }
  .tbl.stack-sm td.hide-sm, .tbl.stack-sm .none-sm { display: none; }
  .tbl.stack-sm tbody tr:hover td { background: transparent; }
  .tbl.stack-sm tbody tr:hover { background: rgba(176,141,87,.05); }
  .tbl.stack-sm .sm-only { display: inline; }
  .tbl.stack-sm .s-a { grid-row: 1; grid-column: 1; }
  .tbl.stack-sm .s-b { grid-row: 1; grid-column: 2; justify-self: end; }
  .tbl.stack-sm .s-c { grid-row: 2; grid-column: 1 / -1; font-size: 13px; }
  .tbl.stack-sm .s-d { grid-row: 3; grid-column: 1 / -1; font-size: 13px; }
  .card-h { padding: 12px 14px; }
  .card-b { padding: 14px; }
  .camp-stats b { font-size: 15px; }
  .camp-stats { grid-template-columns: 1fr 1fr 1fr 1.5fr; }
  .seg { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scrollbar-width: none; }
  .seg::-webkit-scrollbar { display: none; }
  .range-bar .dates { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .adm *, .adm *::before, .adm *::after { animation: none !important; transition: none !important; }
}
`
