// Template terms. Everything in [brackets] must be filled in by the organiser, and the
// whole text reviewed before use. Bump TERMS_VERSION in registrations.ts when it changes.

const CSS = `
.cgu { min-height: 100vh; background: #0c0814; color: #fff; font-family: 'Inter Tight', system-ui, sans-serif;
  padding: max(24px, env(safe-area-inset-top)) 18px 48px; }
.cgu article { max-width: 680px; margin: 0 auto; border-radius: 28px; padding: 28px 24px;
  background: linear-gradient(155deg, rgba(255,255,255,.14), rgba(255,255,255,.05));
  border: 1px solid rgba(255,255,255,.25); }
.cgu h1 { font-size: 28px; letter-spacing: -.02em; margin: 0 0 6px; }
.cgu h2 { font-size: 17px; margin: 28px 0 8px; color: #d9c4ff; }
.cgu p, .cgu li { font-size: 15px; line-height: 1.6; color: rgba(255,255,255,.82); }
.cgu ul { padding-left: 20px; }
.cgu .meta { color: rgba(255,255,255,.5); font-size: 13px; }
.cgu mark { background: rgba(255,200,80,.22); color: #ffe2a8; border-radius: 4px; padding: 0 4px; }
`

const F = ({ children }: { children: string }) => <mark>{children}</mark>

export default function Terms() {
  return (
    <div className="cgu">
      <style>{CSS}</style>
      <article>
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
