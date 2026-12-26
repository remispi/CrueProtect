import { useEffect, useState } from 'react'
import { api, type BatimentDetail, type Poids } from '../api'
import { LIBELLE_ZONE, couleur, euros, nombre, priorite } from '../format'
import { Jauge, Kpi, Squelette } from './ui'

interface Props {
  id: string
  poids: Poids
  role: 'collectivite' | 'assureur'
  onFermer: () => void
}

export default function FicheBatiment({ id, poids, role, onFermer }: Props) {
  const [b, setB] = useState<BatimentDetail | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    let actif = true
    setB(null)
    setErreur(null)
    api.batiment(id)
      .then((r) => { if (actif) setB(r) })
      .catch(() => { if (actif) setErreur('Impossible de charger la fiche de ce bâtiment.') })
    return () => { actif = false }
  }, [id])

  return (
    <section className="fiche" aria-label="Fiche bâtiment">
      <header className="panneau-entete">
        <button className="btn-retour" onClick={onFermer} aria-label="Fermer la fiche et revenir à la liste">
          ← Retour
        </button>
        <span className="sur-titre">Fiche bâtiment</span>
      </header>
      {erreur && <p className="erreur">{erreur}</p>}
      {!b && !erreur && <Squelette lignes={8} />}
      {b && <Contenu b={b} poids={poids} role={role} />}
    </section>
  )
}

function Contenu({ b, poids, role }: { b: BatimentDetail; poids: Poids; role: Props['role'] }) {
  const prio = priorite(b.scores, poids)
  const total = poids.exposition + poids.social + poids.dommages || 1
  const pct = (x: number) => Math.round((x / total) * 100)
  const meilleures = b.interventions.filter((i) => i.ratio_10ans >= 0.5)
  const coutPrev = meilleures.reduce((s, i) => s + i.cout, 0)
  const evite = meilleures.reduce((s, i) => s + i.evite_10ans, 0)
  return (
    <div className="fiche-corps">
      <h2 className="fiche-titre">{b.adresse}</h2>
      <p className="fiche-sous-titre">
        {b.commune_nom} · {b.nb_log} logements · ≈ {nombre(b.habitants)} habitants
        {b.annee ? ` · construit en ${b.annee}` : ''}
      </p>
      <div className="etiquettes">
        {b.zone_tri && <span className="etiquette eau">{LIBELLE_ZONE[b.zone_tri]}</span>}
        {b.nappe !== 'aucune' && (
          <span className="etiquette nappe">{b.nappe === 'debordement' ? 'Débordement de nappe' : 'Inondation de cave (nappe)'}</span>
        )}
        {b.qpv && <span className="etiquette">QPV</span>}
        {b.copropriete && <span className="etiquette">Copropriété</span>}
        {role === 'assureur' && (
          <span className={`etiquette ${b.assure ? 'ok' : ''}`}>{b.assure ? 'Assuré (portefeuille simulé)' : 'Non assuré'}</span>
        )}
      </div>

      <div className="carte-prio" style={{ borderColor: couleur(prio) }}>
        <div className="prio-valeur" style={{ background: couleur(prio) }}>
          {Math.round(prio)}
          <small>/100</small>
        </div>
        <div>
          <strong>Score de priorité</strong>
          <p className="aide">
            Moyenne pondérée : exposition {pct(poids.exposition)} %, vulnérabilité sociale{' '}
            {pct(poids.social)} %, dommages {pct(poids.dommages)} %.
          </p>
        </div>
      </div>

      <div className="jauges">
        <Jauge libelle="Exposition aux inondations" valeur={b.scores.exposition} />
        <Jauge libelle="Vulnérabilité sociale" valeur={b.scores.social} />
        <Jauge libelle="Enjeu économique (dommages)" valeur={b.scores.dommages} />
      </div>

      <details className="pourquoi" open>
        <summary>Pourquoi ce score ?</summary>
        <h4>Exposition ({b.scores.exposition}/100)</h4>
        <ul>
          {b.explications.exposition.map((e, i) => (
            <li key={i}>
              <span className="pts">{e.points > 0 ? `+${e.points}` : '0'}</span> {e.texte}
            </li>
          ))}
        </ul>
        <h4>Vulnérabilité sociale ({b.scores.social}/100)</h4>
        <ul>
          {b.explications.social.map((e, i) => (
            <li key={i}>
              <span className="pts">{e.points > 0 ? `+${e.points}` : '0'}</span> {e.texte}
            </li>
          ))}
        </ul>
        <p className="aide">Source sociale : INSEE Filosofi, carreau de 200 m contenant l'immeuble.</p>
      </details>

      <h3>Dommages estimés</h3>
      <div className="kpis kpis-2">
        <Kpi valeur={euros(b.dommages.reference)} libelle="en cas de crue type 1910" />
        <Kpi valeur={euros(b.dommages.annuel)} libelle="coût moyen par an (toutes crues)" />
      </div>
      <table className="tableau compact">
        <tbody>
          <tr><td>Crue fréquente (1 an sur 30)</td><td className="num">{euros(b.dommages.par_scenario.frequent)}</td></tr>
          <tr><td>Crue moyenne (1 an sur 100)</td><td className="num">{euros(b.dommages.par_scenario.moyen)}</td></tr>
          <tr><td>Crue extrême (1 an sur 1000)</td><td className="num">{euros(b.dommages.par_scenario.extreme)}</td></tr>
          {b.nappe !== 'aucune' && <tr><td>Remontée de nappe (sous-sols)</td><td className="num">{euros(b.dommages.nappe)}</td></tr>}
        </tbody>
      </table>
      <p className="aide">
        Règles : remise en état des logements en rez-de-chaussée (≈ {b.log_rdc} estimés), équipements techniques,
        sous-sol {b.sous_sol ? '(présence estimée)' : '(absent : construit après le PPRI)'} et parties communes,
        selon la hauteur d'eau de chaque scénario.
      </p>

      <h3>Interventions recommandées</h3>
      {b.interventions.length === 0 ? (
        <p className="vide">Aucune intervention nécessaire : l'immeuble est hors des zones exposées.</p>
      ) : (
        <>
          <ul className="interventions">
            {b.interventions.map((i) => (
              <li key={i.id} className={i.ratio_10ans >= 1 ? 'rentable' : ''}>
                <div className="int-tete">
                  <strong>{i.libelle}</strong>
                  <span className="int-cout">{euros(i.cout)}</span>
                </div>
                <p>{i.description}</p>
                <p className="int-gain">
                  −{i.reduction_pct} % de dommages en crue 1910 ({euros(i.evite_reference)}) · {euros(i.evite_10ans)} évités sur 10 ans
                  {i.ratio_10ans >= 1 && <span className="badge-rentable">Rentable en 10 ans</span>}
                </p>
              </li>
            ))}
          </ul>
          {coutPrev > 0 && (
            <p className="message-cle">
              {role === 'assureur'
                ? `Cofinancer ${euros(coutPrev)} de travaux éviterait ${euros(evite)} de sinistres sur 10 ans.`
                : `${euros(coutPrev)} de travaux évitent ${euros(evite)} de dommages sur 10 ans : la prévention coûte moins cher que la réparation.`}
            </p>
          )}
        </>
      )}

      <h3>Caractéristiques</h3>
      <table className="tableau compact">
        <tbody>
          <tr><td>Distance à la Seine</td><td className="num">{b.dist_seine_m != null ? `${nombre(b.dist_seine_m)} m` : '—'}</td></tr>
          <tr><td>Altitude du sol</td><td className="num">{b.altitude != null ? `${b.altitude} m NGF` : '—'}</td></tr>
          <tr><td>Niveaux</td><td className="num">{b.nb_niveau ?? '—'}</td></tr>
          <tr><td>Emprise au sol</td><td className="num">{b.emprise_m2 ? `${nombre(b.emprise_m2)} m²` : '—'}</td></tr>
          <tr><td>Arrêtés CatNat inondation (commune)</td><td className="num">{b.catnat_inondation}</td></tr>
        </tbody>
      </table>
      <p className="aide">Identifiant BDNB : {b.id}</p>
    </div>
  )
}
