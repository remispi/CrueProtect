import { useEffect, useState } from 'react'
import { api, type Batiment, type Meta, type Modele, type Vigilance } from '../api'
import { LEGENDE, NIVEAUX, euros, nombre } from '../format'
import { Kpi } from './ui'

/* ------------------------------------------------------------------ Badge Vigicrues */
export function BadgeVigicrues({
  vigilance,
  simulation,
  setSimulation,
}: {
  vigilance: Vigilance | null
  simulation: number | null
  setSimulation: (n: number | null) => void
}) {
  const [ouvert, setOuvert] = useState(false)
  const niveau = simulation ?? vigilance?.niveau ?? null
  const n = niveau ? NIVEAUX[niveau] : null
  return (
    <div className="vigi">
      <button
        className="badge-vigi"
        style={n ? { background: n.couleur, color: n.texte } : undefined}
        onClick={() => setOuvert(!ouvert)}
        aria-expanded={ouvert}
        aria-haspopup="dialog"
        title="Vigilance crues Vigicrues"
      >
        <span className="point-live" aria-hidden />
        {vigilance === null && simulation === null
          ? 'Vigicrues…'
          : n
            ? `Vigilance ${n.nom}${simulation ? ' (simulée)' : ''}`
            : 'Vigicrues indisponible'}
      </button>
      {ouvert && (
        <div className="popover" role="dialog" aria-label="Détails de la vigilance crues">
          <h4>Vigilance crues – temps réel</h4>
          {vigilance?.disponible ? (
            <>
              <ul className="liste-simple">
                {vigilance.troncons.map((t) => (
                  <li key={t.code}>
                    <span className="pastille-niv" style={{ background: NIVEAUX[t.niveau]?.couleur }} /> {t.nom} : {NIVEAUX[t.niveau]?.nom}
                  </li>
                ))}
              </ul>
              {vigilance.mise_a_jour && <p className="aide">Mise à jour Vigicrues : {new Date(vigilance.mise_a_jour).toLocaleString('fr-FR')}</p>}
            </>
          ) : (
            <p className="erreur">{vigilance?.erreur ?? 'Service Vigicrues indisponible.'}</p>
          )}
          {vigilance?.station && (
            <p className="aide">
              {vigilance.station.libelle} : {vigilance.station.hauteur_m.toLocaleString('fr-FR')} m (relevé Hub'Eau du{' '}
              {new Date(vigilance.station.date).toLocaleString('fr-FR')})
            </p>
          )}
          <h4>Simuler une alerte (démonstration)</h4>
          <div className="puces">
            {[2, 3, 4].map((k) => (
              <button key={k} className={`puce ${simulation === k ? 'actif' : ''}`} onClick={() => { setSimulation(k); setOuvert(false) }}>
                {NIVEAUX[k].nom}
              </button>
            ))}
            <button className="puce" onClick={() => { setSimulation(null); setOuvert(false) }} disabled={simulation === null}>
              Revenir au temps réel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Bandeau d'alerte */
export function BandeauAlerte({
  niveau,
  simule,
  prioritaires,
  nbCommunes,
  onVoir,
  onFermer,
}: {
  niveau: number
  simule: boolean
  prioritaires: number
  nbCommunes: number
  onVoir: () => void
  onFermer: () => void
}) {
  const n = NIVEAUX[niveau]
  return (
    <div className="bandeau-alerte" role="alert" style={{ background: n.couleur, color: n.texte }}>
      <span>
        <strong>Vigilance crue {n.nom}</strong>
        {simule && ' (simulation)'} : {prioritaires} bâtiments prioritaires dans {nbCommunes} commune{nbCommunes > 1 ? 's' : ''}
      </span>
      <button className="btn-bandeau" onClick={onVoir}>Voir la liste</button>
      <button className="btn-fermer" onClick={onFermer} aria-label="Masquer le bandeau">×</button>
    </div>
  )
}

/* ------------------------------------------------------------------ Légende */
export function Legende({
  couches,
  setCouches,
  role,
  surlignage,
}: {
  couches: { zones: boolean; nappes: boolean }
  setCouches: (c: { zones: boolean; nappes: boolean }) => void
  role: string
  surlignage: string | null
}) {
  const [replie, setReplie] = useState(window.innerWidth <= 760)
  return (
    <div className="legende">
      <button className="legende-titre" onClick={() => setReplie(!replie)} aria-expanded={!replie}>
        Légende {replie ? '▴' : '▾'}
      </button>
      {!replie && (
        <>
          <div className="legende-bloc">
            <span className="legende-sous">Score de priorité</span>
            <div className="echelle">
              {LEGENDE.map(([s, c]) => (
                <span key={s} style={{ background: c }} title={`≥ ${s}`} />
              ))}
            </div>
            <div className="echelle-lib"><span>0 faible</span><span>élevé 100</span></div>
            {role === 'assureur' && <p className="legende-ligne"><span className="rond gris" /> Hors portefeuille</p>}
            {surlignage && <p className="legende-ligne"><span className="rond violet" /> {surlignage}</p>}
            <p className="legende-ligne aide">Taille du point : nombre de logements</p>
          </div>
          <div className="legende-bloc">
            <label className="case">
              <input type="checkbox" checked={couches.zones} onChange={(e) => setCouches({ ...couches, zones: e.target.checked })} />
              Zones inondables (TRI Seine)
            </label>
            {couches.zones && (
              <div className="zones-lib">
                <span><i style={{ background: '#2171b5' }} /> fréquente</span>
                <span><i style={{ background: '#6baed6' }} /> moyenne (1910)</span>
                <span><i style={{ background: '#c6dbef' }} /> extrême</span>
              </div>
            )}
            <label className="case">
              <input type="checkbox" checked={couches.nappes} onChange={(e) => setCouches({ ...couches, nappes: e.target.checked })} />
              Remontées de nappe (BRGM)
            </label>
          </div>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Synthèse commune */
export function SyntheseCommune({
  code,
  nom,
  batiments,
  seuil,
  onFiltrer,
  onFermer,
  estFiltree,
}: {
  code: string
  nom: string
  batiments: Batiment[]
  seuil: number
  onFiltrer: (code: string) => void
  onFermer: () => void
  estFiltree: boolean
}) {
  const bs = batiments.filter((b) => b.commune === code)
  const r = bs.filter((b) => b.scores.exposition >= seuil)
  return (
    <section className="synthese-commune" aria-label={`Synthèse ${nom}`}>
      <header className="panneau-entete">
        <button className="btn-retour" onClick={onFermer}>← Retour</button>
        <span className="sur-titre">Synthèse communale</span>
      </header>
      <h2 className="fiche-titre">{nom}</h2>
      <div className="kpis">
        <Kpi valeur={nombre(bs.length)} libelle="immeubles collectifs" />
        <Kpi valeur={nombre(r.length)} libelle="bâtiments à risque" accent />
        <Kpi valeur={nombre(r.reduce((s, b) => s + b.habitants, 0))} libelle="habitants exposés" />
        <Kpi valeur={euros(bs.reduce((s, b) => s + b.dommages.reference, 0))} libelle="dommages estimés (crue 1910)" />
      </div>
      <p className="aide">Bâtiment à risque : score d'exposition ≥ {seuil}/100. Habitants estimés à partir de la taille moyenne des ménages (INSEE).</p>
      {bs.length === 0 && <p className="vide">Aucun immeuble de 10 logements ou plus recensé dans la BDNB pour cette commune.</p>}
      {!estFiltree && (
        <button className="btn primaire plein" onClick={() => onFiltrer(code)}>
          Filtrer l'application sur {nom}
        </button>
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ Sources & méthode */
export function ModaleSources({ meta, onFermer }: { meta: Meta; onFermer: () => void }) {
  const [modele, setModele] = useState<Modele | null>(null)
  useEffect(() => {
    api.modele().then(setModele).catch(() => undefined)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFermer()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onFermer])
  return (
    <div className="fond-modale" onClick={onFermer}>
      <div className="modale" role="dialog" aria-modal="true" aria-label="Sources et méthode" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Sources et méthode</h2>
          <button className="btn-fermer" onClick={onFermer} aria-label="Fermer">×</button>
        </header>
        <p className="aide">Jeu de données construit le {new Date(meta.genere_le).toLocaleString('fr-FR')} · {nombre(meta.nb_batiments)} immeubles de 10 logements ou plus.</p>
        <table className="tableau compact">
          <tbody>
            {Object.entries(meta.sources).map(([k, s]) => (
              <tr key={k}>
                <td>{s.source}</td>
                <td><span className={`etiquette ${s.reel ? 'ok' : 'simule'}`}>{s.reel ? 'Réel' : 'Estimé / simulé'}</span></td>
              </tr>
            ))}
            <tr><td>Vigicrues et Hub'Eau (temps réel)</td><td><span className="etiquette ok">Réel</span></td></tr>
          </tbody>
        </table>
        <h3>Comment le score est calculé</h3>
        <ul className="liste-simple puces-texte">
          <li><strong>Exposition (0-100)</strong> : zone inondable TRI (45 pts en crue fréquente, 32 en crue moyenne, 15 en crue extrême), remontée de nappe (15 ou 8), distance à la Seine (≤ 12), altitude (≤ 10), arrêtés CatNat (≤ 8), sous-sol et rez-de-chaussée exposés (5 + 5).</li>
          <li><strong>Vulnérabilité sociale (0-100)</strong> : pauvreté (35), 65 ans et + (25), 80 ans et + (10), niveau de vie (20), logement social ou quartier prioritaire (10), au carreau INSEE de 200 m.</li>
          <li><strong>Dommages (€)</strong> : par scénario, logements en rez-de-chaussée (18 k€ × facteur de hauteur d'eau), équipements techniques (35 k€ + 250 €/logement), sous-sol (60 €/m² + 400 €/logement), parties communes (80 €/m²). Coût annuel moyen = somme des probabilités × dommages.</li>
          <li><strong>Priorité</strong> : moyenne pondérée réglable de l'exposition, de la vulnérabilité sociale et de l'enjeu économique.</li>
        </ul>
        <h3>Contrôle par apprentissage automatique</h3>
        {modele ? (
          <>
            <p className="aide">
              {modele.modele}. R² en validation croisée : {modele.r2_validation_croisee?.toLocaleString('fr-FR')}. Variables les plus
              importantes :
            </p>
            <div className="importances">
              {modele.importances.slice(0, 7).map((i) => (
                <div key={i.variable} className="barre-ligne">
                  <span className="barre-lib">{i.variable}</span>
                  <div className="barre-piste"><div className="barre-val neutre" style={{ width: `${i.importance * 100}%` }} /></div>
                  <span className="barre-num">{Math.round(i.importance * 100)} %</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="aide">Entraînement du modèle…</p>
        )}
      </div>
    </div>
  )
}
