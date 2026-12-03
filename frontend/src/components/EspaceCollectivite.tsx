import { useMemo, useState } from 'react'
import { api, type Batiment, type Budget, type Poids } from '../api'
import { couleur, euros, nombre, priorite, telechargerCsv } from '../format'
import { Kpi, Onglets, useTri } from './ui'

interface Props {
  batiments: Batiment[] // déjà filtrés sur la commune sélectionnée
  tous: Batiment[]
  noms: Record<string, string>
  commune: string | null
  poids: Poids
  setPoids: (p: Poids) => void
  seuilRisque: number
  budget: Budget | null
  setBudget: (b: Budget | null) => void
  onBatiment: (id: string) => void
  onCommune: (code: string) => void
}

type Onglet = 'priorites' | 'communes' | 'budget'

export default function EspaceCollectivite(p: Props) {
  const [onglet, setOnglet] = useState<Onglet>('priorites')
  return (
    <section aria-label="Espace collectivité">
      <Onglets
        onglets={[
          { id: 'priorites', libelle: 'Priorités' },
          { id: 'communes', libelle: 'Communes' },
          { id: 'budget', libelle: 'Simulateur de budget' },
        ]}
        actif={onglet}
        onChange={setOnglet}
      />
      {onglet === 'priorites' && <Priorites {...p} />}
      {onglet === 'communes' && <Communes {...p} />}
      {onglet === 'budget' && <SimulateurBudget {...p} />}
    </section>
  )
}

/* ------------------------------------------------------------------ Priorités */
function Priorites({ batiments, noms, commune, poids, setPoids, seuilRisque, onBatiment }: Props) {
  const [recherche, setRecherche] = useState('')
  const [nb, setNb] = useState(25)
  const classes = useMemo(
    () =>
      batiments
        .map((b) => ({ ...b, prio: priorite(b.scores, poids) }))
        .sort((a, b) => b.prio - a.prio),
    [batiments, poids],
  )
  const filtres = classes.filter((b) => b.adresse.toLowerCase().includes(recherche.toLowerCase()))
  const risque = batiments.filter((b) => b.scores.exposition >= seuilRisque)

  const exporter = () =>
    telechargerCsv(`priorites_${commune ? noms[commune] : 'agglomeration'}.csv`, [
      ['Rang', 'Adresse', 'Commune', 'Logements', 'Priorité', 'Exposition', 'Social', 'Dommages crue 1910 (€)', 'Identifiant BDNB'],
      ...filtres.map((b, i) => [i + 1, b.adresse, noms[b.commune], b.nb_log, Math.round(b.prio), b.scores.exposition, b.scores.social, b.dommages.reference, b.id]),
    ])

  return (
    <div className="onglet-corps">
      <div className="kpis">
        <Kpi valeur={nombre(batiments.length)} libelle="immeubles collectifs" />
        <Kpi valeur={nombre(risque.length)} libelle="à risque élevé" accent />
        <Kpi valeur={nombre(risque.reduce((s, b) => s + b.habitants, 0))} libelle="habitants exposés" />
        <Kpi valeur={euros(batiments.reduce((s, b) => s + b.dommages.reference, 0))} libelle="dommages crue 1910" />
      </div>

      <details className="poids">
        <summary>Pondérations du score de priorité</summary>
        {(['exposition', 'social', 'dommages'] as const).map((k) => (
          <label key={k} className="curseur">
            <span>{{ exposition: 'Exposition aux inondations', social: 'Vulnérabilité sociale', dommages: 'Dommages estimés' }[k]}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={poids[k]}
              onChange={(e) => setPoids({ ...poids, [k]: Number(e.target.value) })}
            />
            <output>{Math.round((poids[k] / (poids.exposition + poids.social + poids.dommages || 1)) * 100)} %</output>
          </label>
        ))}
        <button className="lien" onClick={() => setPoids({ exposition: 0.5, social: 0.25, dommages: 0.25 })}>
          Rétablir les valeurs par défaut
        </button>
      </details>

      <div className="barre-outils">
        <input
          type="search"
          placeholder="Rechercher une adresse…"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          aria-label="Rechercher une adresse"
        />
        <button className="btn secondaire" onClick={exporter} title="Exporter la liste filtrée au format CSV">
          Export CSV
        </button>
      </div>
      <p className="compteur">
        {filtres.length === classes.length ? `${nombre(classes.length)} immeubles classés` : `${nombre(filtres.length)} sur ${nombre(classes.length)} immeubles`}
        {commune && ` · ${noms[commune]}`}
      </p>

      {filtres.length === 0 ? (
        <p className="vide">Aucun immeuble ne correspond à « {recherche} ».</p>
      ) : (
        <ol className="liste-batiments">
          {filtres.slice(0, nb).map((b, i) => (
            <li key={b.id}>
              <button onClick={() => onBatiment(b.id)}>
                <span className="rang">{i + 1}</span>
                <span className="pastille" style={{ background: couleur(b.prio) }}>{Math.round(b.prio)}</span>
                <span className="lb-texte">
                  <strong>{b.adresse}</strong>
                  <small>
                    {!commune && `${noms[b.commune]} · `}
                    {b.nb_log} logts · dommages {euros(b.dommages.reference)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {filtres.length > nb && (
        <button className="btn secondaire plein" onClick={() => setNb(nb + 50)}>
          Afficher 50 de plus ({nombre(filtres.length - nb)} restants)
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Communes */
type CleCommune = 'nom' | 'nb' | 'risque' | 'habitants' | 'dommages' | 'prio'

function Communes({ tous, noms, poids, seuilRisque, onCommune, commune }: Props) {
  const { tri, entete, trier } = useTri<CleCommune>('dommages')
  const lignes = useMemo(
    () =>
      Object.entries(noms).map(([code, nom]) => {
        const bs = tous.filter((b) => b.commune === code)
        const r = bs.filter((b) => b.scores.exposition >= seuilRisque)
        return {
          code,
          nom,
          nb: bs.length,
          risque: r.length,
          habitants: r.reduce((s, b) => s + b.habitants, 0),
          dommages: bs.reduce((s, b) => s + b.dommages.reference, 0),
          prio: bs.length ? bs.reduce((s, b) => s + priorite(b.scores, poids), 0) / bs.length : 0,
        }
      }),
    [tous, noms, poids, seuilRisque],
  )
  const max = Math.max(...lignes.map((l) => l.dommages), 1)
  const rows = trier(lignes, (l) => l[tri.cle])
  return (
    <div className="onglet-corps">
      <p className="aide">Comparaison des 19 communes. Cliquez sur un en-tête pour trier, sur une ligne pour zoomer.</p>
      <div className="tableau-defilant">
        <table className="tableau">
          <thead>
            <tr>
              {entete('nom', 'Commune', false)}
              {entete('nb', 'Imm.')}
              {entete('risque', 'À risque')}
              {entete('habitants', 'Hab. exposés')}
              {entete('dommages', 'Dommages 1910')}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.code} className={l.code === commune ? 'actif' : ''} onClick={() => onCommune(l.code)} tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onCommune(l.code)}>
                <td>{l.nom}</td>
                <td className="num">{l.nb}</td>
                <td className="num">{l.risque}</td>
                <td className="num">{nombre(l.habitants)}</td>
                <td className="num barre-cellule">
                  <span className="mini-barre" style={{ width: `${(l.dommages / max) * 100}%` }} />
                  <span>{euros(l.dommages)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Budget */
function SimulateurBudget({ commune, noms, budget, setBudget, poids, onBatiment }: Props) {
  const [montant, setMontant] = useState(500_000)
  const [charge, setCharge] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)

  const lancer = async () => {
    setCharge(true)
    setErreur(null)
    try {
      setBudget(await api.budget(montant, commune))
    } catch {
      setErreur('La simulation a échoué. Vérifiez que le serveur est lancé.')
    } finally {
      setCharge(false)
    }
  }
  const parType = useMemo(() => {
    const m = new Map<string, { n: number; cout: number; evite: number }>()
    budget?.interventions.forEach((i) => {
      const v = m.get(i.libelle) ?? { n: 0, cout: 0, evite: 0 }
      m.set(i.libelle, { n: v.n + 1, cout: v.cout + i.cout, evite: v.evite + i.evite_10ans })
    })
    return [...m.entries()].sort((a, b) => b[1].evite - a[1].evite)
  }, [budget])

  return (
    <div className="onglet-corps">
      <p className="aide">
        Saisissez un budget : CrueProtect retient les interventions qui évitent le plus de dommages par euro investi
        {commune ? ` à ${noms[commune]}` : ' dans toute l’agglomération'}. Les immeubles retenus sont mis en évidence sur la carte.
      </p>
      <form
        className="form-budget"
        onSubmit={(e) => {
          e.preventDefault()
          lancer()
        }}
      >
        <label htmlFor="budget">Budget disponible</label>
        <div className="champ-euro">
          <input
            id="budget"
            type="number"
            min={0}
            step={10_000}
            value={montant}
            onChange={(e) => setMontant(Math.max(0, Number(e.target.value)))}
          />
          <span>€</span>
        </div>
        <div className="puces">
          {[100_000, 250_000, 500_000, 1_000_000, 2_000_000].map((v) => (
            <button type="button" key={v} className={`puce ${montant === v ? 'actif' : ''}`} onClick={() => setMontant(v)}>
              {euros(v)}
            </button>
          ))}
        </div>
        <button className="btn primaire plein" disabled={charge || montant <= 0}>
          {charge ? 'Calcul en cours…' : 'Lancer la simulation'}
        </button>
      </form>
      {erreur && <p className="erreur">{erreur}</p>}

      {budget && (
        <div className="resultat-budget">
          <div className="kpis">
            <Kpi valeur={budget.nb_interventions} libelle={`interventions sur ${budget.batiments.length} immeubles`} />
            <Kpi valeur={euros(budget.cout_total)} libelle="investis" />
            <Kpi valeur={euros(budget.evite_10ans)} libelle="dommages évités sur 10 ans" accent />
            <Kpi valeur={`× ${budget.ratio.toLocaleString('fr-FR')}`} libelle="€ évités par € investi" />
          </div>
          {budget.nb_interventions === 0 ? (
            <p className="vide">Aucune intervention ne tient dans ce budget. Essayez un montant plus élevé.</p>
          ) : (
            <>
              <p className="message-cle">
                En cas de crue type 1910, ces travaux éviteraient {euros(budget.evite_reference)} de dommages. La prévention
                coûte moins cher que la réparation.
              </p>
              <table className="tableau compact">
                <thead>
                  <tr><th>Intervention</th><th className="num">Nb</th><th className="num">Coût</th><th className="num">Évité 10 ans</th></tr>
                </thead>
                <tbody>
                  {parType.map(([lib, v]) => (
                    <tr key={lib}><td>{lib}</td><td className="num">{v.n}</td><td className="num">{euros(v.cout)}</td><td className="num">{euros(v.evite)}</td></tr>
                  ))}
                </tbody>
              </table>
              <h4>Immeubles retenus</h4>
              <ul className="liste-simple">
                {[...new Map(budget.interventions.map((i) => [i.batiment_id, i])).values()].slice(0, 30).map((i) => (
                  <li key={i.batiment_id}>
                    <button className="lien" onClick={() => onBatiment(i.batiment_id)}>{i.adresse}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="actions">
            <a className="btn primaire" href={api.rapportUrl(commune, budget.budget, poids)} download>
              Télécharger la note PDF pour les élus
            </a>
            <button className="btn secondaire" onClick={() => setBudget(null)}>Effacer la simulation</button>
          </div>
        </div>
      )}
      {!budget && (
        <a className="btn secondaire plein" href={api.rapportUrl(commune, 0, poids)} download>
          Télécharger la note PDF (sans simulation)
        </a>
      )}
    </div>
  )
}
