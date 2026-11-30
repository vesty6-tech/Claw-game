// Template terms. Everything in [brackets] must be filled in by the organiser, and the
// whole text reviewed before use. Bump TERMS_VERSION in registrations.ts when it changes.

const CSS = `
.cgu { min-height: 100vh; background: var(--paper); color: var(--ink); font-family: var(--font-ui);
  padding: max(28px, env(safe-area-inset-top)) 16px max(48px, env(safe-area-inset-bottom)); }
.cgu article { position: relative; max-width: 680px; margin: 0 auto; border-radius: 6px; padding: 40px 26px 36px;
  background: var(--porcelain); border: 1px solid var(--hairline); box-shadow: var(--shadow-soft); }
.cgu article::before { content: ''; position: absolute; inset: 7px; border: 1px solid rgba(176,141,87,.38); border-radius: 3px; pointer-events: none; }
.cgu .eyebrow { display: flex; align-items: center; justify-content: center; gap: 12px; margin: 0 0 18px;
  font: 600 10.5px/1 var(--font-ui); letter-spacing: .28em; text-transform: uppercase; color: var(--gold-ink); }
.cgu .eyebrow::before, .cgu .eyebrow::after { content: ''; width: 26px; height: 1px; background: var(--gold); opacity: .7; }
.cgu h1 { text-align: center; font: 500 40px/1.05 var(--font-display); letter-spacing: -.01em; margin: 0 0 10px; color: var(--ink); }
.cgu .meta { text-align: center; color: var(--muted-ink); font-size: 13px; }
.cgu .meta::after { content: ''; display: block; width: 34px; height: 1px; margin: 26px auto 4px; background: var(--gold); opacity: .7; }
.cgu h2 { font: 600 23px/1.2 var(--font-display); letter-spacing: -.005em; margin: 30px 0 10px; color: var(--ink); }
.cgu p, .cgu li { font-size: 15px; line-height: 1.65; color: #3A352E; }
.cgu p + p { margin-top: 10px; }
.cgu ul { padding-left: 0; list-style: none; display: grid; gap: 8px; margin-top: 10px; }
.cgu li { position: relative; padding-left: 20px; }
.cgu li::before { content: ''; position: absolute; left: 2px; top: .72em; width: 5px; height: 5px; transform: rotate(45deg);
  background: var(--gold); }
.cgu mark { background: rgba(176,141,87,.16); color: #5E4724; border-radius: 2px; padding: 0 4px;
  box-decoration-break: clone; -webkit-box-decoration-break: clone; }
@media (min-width: 640px) { .cgu article { padding: 56px 56px 48px; } .cgu h1 { font-size: 48px; } }
`

const F = ({ children }: { children: string }) => <mark>{children}</mark>

export default function Terms() {
  return (
    <div className="cgu">
      <style>{CSS}</style>
      <article>
        <div className="eyebrow">Digital Bike · Claw</div>
        <h1>Conditions d'utilisation</h1>
        <p className="meta">Version du 28 novembre 2026</p>

        <h2>1. Organisateur</h2>
        <p>
          Le jeu « Claw » est proposé par <F>[raison sociale]</F>, <F>[forme juridique]</F>, dont le siège est situé
          <F>[adresse]</F>, immatriculée sous le numéro <F>[SIREN]</F> (ci-après « l'Organisateur »).
        </p>

        <h2>2. Principe du jeu</h2>
        <p>
          Le jeu est une machine à pince virtuelle affichée sur un écran, que chaque participant pilote depuis son
          téléphone. Chaque tour dure 25 secondes. Jusqu'à trois personnes jouent en même temps ; les suivantes
          attendent dans une file d'attente. La réussite d'une prise dépend en partie du hasard.
        </p>

        <h2>3. Participation</h2>
        <ul>
          <li>La participation est gratuite et sans obligation d'achat.</li>
          <li>Elle est ouverte à <F>[toute personne majeure / toute personne, les mineurs avec l'accord d'un représentant légal]</F>.</li>
          <li>Le participant fournit un prénom et une adresse email valides et accepte les présentes conditions.</li>
          <li>Toute tentative de fraude (inscriptions multiples, automatisation, contournement) entraîne l'exclusion du jeu.</li>
        </ul>

        <h2>4. Lots</h2>
        <p>
          Les lots mis en jeu sont : <F>[description des lots]</F>. Ils sont remis <F>[sur place, sur présentation du
          téléphone ayant gagné / par email]</F>, dans la limite des stocks disponibles. Les lots ne sont ni échangeables
          ni remboursables.
        </p>

        <h2>5. Données personnelles</h2>
        <p>
          L'Organisateur collecte votre prénom et votre adresse email afin de vous permettre de jouer, d'identifier les
          gagnants et de leur remettre leur lot. Cette collecte repose sur votre acceptation des présentes conditions.
          Votre prénom est affiché publiquement sur l'écran du jeu pendant votre partie.
        </p>
        <p>
          Si vous avez coché la case prévue à cet effet, votre email est également utilisé pour vous envoyer des offres et
          actualités de <F>[marque]</F>. Ce consentement est facultatif et peut être retiré à tout moment, via le lien de
          désinscription présent dans chaque email ou en écrivant à l'adresse ci-dessous.
        </p>
        <ul>
          <li>Destinataires : l'Organisateur et ses prestataires techniques (hébergement : <F>[hébergeur]</F>).</li>
          <li>Durée de conservation : <F>[X mois]</F> après l'événement, puis suppression. Pour les offres : jusqu'au retrait du consentement, et au plus 3 ans après le dernier contact.</li>
          <li>
            Vos droits : accès, rectification, effacement, opposition, limitation et portabilité, en écrivant à
            <F>[email de contact RGPD]</F>. Vous pouvez aussi introduire une réclamation auprès de la CNIL (www.cnil.fr).
          </li>
        </ul>

        <h2>6. Responsabilité</h2>
        <p>
          L'Organisateur ne saurait être tenu responsable d'une interruption du jeu due à un problème technique, réseau ou
          de force majeure. Il se réserve le droit de modifier, suspendre ou arrêter le jeu à tout moment.
        </p>

        <h2>7. Contact</h2>
        <p>Pour toute question : <F>[email de contact]</F>.</p>
      </article>
    </div>
  )
}
