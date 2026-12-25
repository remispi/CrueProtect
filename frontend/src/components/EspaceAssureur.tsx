import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Batiment, type Budget } from '../api'
import { euros, nombre, telechargerCsv } from '../format'
import { Kpi, Onglets, useTri } from './ui'

interface Props {
  batiments: Batiment[]
  tous: Batiment[]
  noms: Record<string, string>
  commune: string | null
  budget: Budget | null
  setBudget: (b: Budget | null) => void
  onBatiment: (id: string) => void
  onCommune: (code: string) => void
}

type Onglet = 'portefeuille' | 'cofinancement'

export default function EspaceAssureur(p: Props) {
  const [onglet, setOnglet] = useState<Onglet>('portefeuille')
  return (
    <section aria-label="Espace assureur">
      <Onglets
        onglets={[
          { id: 'portefeuille', libelle: 'Portefeuille' },
          { id: 'cofinancement', libelle: 'Cofinancement prévention' },
        ]}
        actif={onglet}
        onChange={setOnglet}
      />
      <p className="bandeau-info">Portefeuille fictif : ≈ 60 % des immeubles, tirés au hasard (démonstration).</p>
      {onglet === 'portefeuille' ? <Portefeuille {...p} /> : <Cofinancement {...p} />}
    </section>
  )
}

type Cle = 'nom' | 'nb' | 'exposes' | 'expo' | 'annuel'

function Portefeuille({ batiments, tous, noms, commune, onBatiment, onCommune }: Props) {
  const assures = batiments.filter((b) => b.assure)
  const exposes = assures.filter((b) => b.dommages.reference > 0)
  const expo = assures.reduce((s, b) => s + b.dommages.reference, 0)
  const annuel = assures.reduce((s, b) => s + b.dommages.annuel, 0)
  const top = [...assures].sort((a, b) => b.dommages.annuel - a.dommages.annuel).slice(0, 15)
  const { tri, entete, trier } = useTri<Cle>('expo')
  const lignes = useMemo(
    () =>
      Object.entries(noms).map(([code, nom]) => {
        const bs = tous.filter((b) => b.commune === code && b.assure)
        return {
          code,
          nom,
          nb: bs.length,
          exposes: bs.filter((b) => b.dommages.reference > 0).length,
          expo: bs.reduce((s, b) => s + b.dommages.reference, 0),
          annuel: bs.reduce((s, b) => s + b.dommages.annuel, 0),
        }
      }),
    [tous, noms],
  )
  const exporter = () =>
    telechargerCsv('portefeuille_exposition.csv', [
      ['Adresse', 'Commune', 'Logements', 'Exposition crue 1910 (€)', 'Sinistres annuels attendus (€)', 'Identifiant BDNB'],
      ...assures
        .sort((a, b) => b.dommages.annuel - a.dommages.annuel)
        .map((b) => [b.adresse, noms[b.commune], b.nb_log, b.dommages.reference, b.dommages.annuel, b.id]),
    ])

  return (
    <div className="onglet-corps">
      <div className="kpis">
        <Kpi valeur={nombre(assures.length)} libelle="immeubles assurés" />
        <Kpi valeur={nombre(exposes.length)} libelle="exposés aux inondations" accent />
        <Kpi valeur={euros(expo)} libelle="exposition (crue type 1910)" />
        <Kpi valeur={euros(annuel)} libelle="sinistres attendus / an" />
      </div>

      <h3>Sinistres attendus les plus élevés {commune ? `– ${noms[commune]}` : ''}</h3>
      {top.length === 0 ? (
        <p className="vide">Aucun immeuble assuré dans cette commune.</p>
      ) : (
        <ol className="liste-batiments">
          {top.map((b, i) => (
            <li key={b.id}>
              <button onClick={() => onBatiment(b.id)}>
                <span className="rang">{i + 1}</span>
                <span className="lb-texte">
                  <strong>{b.adresse}</strong>
                  <small>
                    {noms[b.commune]} · {euros(b.dommages.annuel)} / an · {euros(b.dommages.reference)} en crue 1910
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <button className="btn secondaire plein" onClick={exporter}>Exporter le portefeuille (CSV)</button>

      <h3>Exposition par commune</h3>
      <div className="tableau-defilant">
        <table className="tableau">
          <thead>
            <tr>
              {entete('nom', 'Commune', false)}
              {entete('nb', 'Assurés')}
              {entete('exposes', 'Exposés')}
              {entete('expo', 'Expo. 1910')}
              {entete('annuel', 'Sinistres/an')}
            </tr>
          </thead>
          <tbody>
            {trier(lignes, (l) => l[tri.cle]).map((l) => (
              <tr key={l.code} className={l.code === commune ? 'actif' : ''} onClick={() => onCommune(l.code)} tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onCommune(l.code)}>
                <td>{l.nom}</td>
                <td className="num">{l.nb}</td>
                <td className="num">{l.exposes}</td>
                <td className="num">{euros(l.expo)}</td>
                <td className="num">{euros(l.annuel)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Agglomération</td>
              <td className="num">{lignes.reduce((s, l) => s + l.nb, 0)}</td>
              <td className="num">{lignes.reduce((s, l) => s + l.exposes, 0)}</td>
              <td className="num">{euros(lignes.reduce((s, l) => s + l.expo, 0))}</td>
              <td className="num">{euros(lignes.reduce((s, l) => s + l.annuel, 0))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

function Cofinancement({ commune, noms, budget, setBudget, onBatiment }: Props) {
  const [montant, setMontant] = useState(500_000)
  const [part, setPart] = useState(40)
  const [indemnise, setIndemnise] = useState(80)
  const [charge, setCharge] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  // Ignore la réponse si la commune a changé ou si l'onglet est fermé entre-temps.
  const portee = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    portee.current = commune
    return () => { portee.current = undefined }
  }, [commune])

  const lancer = async () => {
    setCharge(true)
    setErreur(null)
    try {
      const resultat = await api.budget(montant, commune, true)
      if (portee.current === commune) setBudget(resultat)
    } catch {
      setErreur('La simulation a échoué. Vérifiez que le serveur est lancé.')
    } finally {
      setCharge(false)
    }
  }
  const contribution = budget ? (budget.cout_total * part) / 100 : 0
  const sinistresEvites = budget ? (budget.evite_10ans * indemnise) / 100 : 0
  const gain = sinistresEvites - contribution
  const maxBar = Math.max(contribution, sinistresEvites, budget?.cout_total ?? 0, 1)

  return (
    <div className="onglet-corps">
      <p className="aide">
        Les travaux prioritaires sur les immeubles assurés réduisent les sinistres futurs. Simulez la part que l'assureur
        cofinance et comparez-la aux sinistres évités sur 10 ans.
      </p>
      <form className="form-budget" onSubmit={(e) => { e.preventDefault(); lancer() }}>
        <label htmlFor="enveloppe">Enveloppe totale de travaux {commune ? `(${noms[commune]})` : '(agglomération)'}</label>
        <div className="champ-euro">
          <input id="enveloppe" type="number" min={0} step={10_000} value={montant} onChange={(e) => setMontant(Math.max(0, Number(e.target.value)))} />
          <span>€</span>
        </div>
        <button className="btn primaire plein" disabled={charge || montant <= 0}>
          {charge ? 'Calcul en cours…' : 'Sélectionner les travaux les plus rentables'}
        </button>
      </form>
      {erreur && <p className="erreur">{erreur}</p>}

      <label className="curseur">
        <span>Part cofinancée par l'assureur</span>
        <input type="range" min={0} max={100} step={5} value={part} onChange={(e) => setPart(Number(e.target.value))} />
        <output>{part} %</output>
      </label>
      <label className="curseur">
        <span>Part des dommages indemnisée</span>
        <input type="range" min={50} max={100} step={5} value={indemnise} onChange={(e) => setIndemnise(Number(e.target.value))} />
        <output>{indemnise} %</output>
      </label>

      {budget && (
        <div className="resultat-budget">
          <div className="barres-compare" role="img" aria-label="Comparaison coût des travaux et sinistres évités">
            <Barre libelle="Coût total des travaux" valeur={budget.cout_total} max={maxBar} classe="neutre" />
            <Barre libelle={`Contribution assureur (${part} %)`} valeur={contribution} max={maxBar} classe="cout" />
            <Barre libelle="Sinistres évités sur 10 ans" valeur={sinistresEvites} max={maxBar} classe="gain" />
          </div>
          <p className={`message-cle ${gain >= 0 ? '' : 'negatif'}`}>
            {gain >= 0
              ? `Pour ${euros(contribution)} versés, l'assureur évite ${euros(sinistresEvites)} de sinistres en 10 ans : gain net de ${euros(gain)} (× ${(sinistresEvites / (contribution || 1)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}).`
              : `Avec ${part} % de cofinancement, la contribution dépasse les sinistres évités sur 10 ans (${euros(-gain)} de surcoût). Réduisez la part ou l'enveloppe.`}
          </p>
          <p className="aide">
            {budget.nb_interventions} interventions sur {budget.batiments.length} immeubles assurés. Le reste à charge
            ({euros(budget.cout_total - contribution)}) est partagé entre copropriétés, bailleurs et collectivité.
          </p>
          <h4>Immeubles concernés</h4>
          <ul className="liste-simple">
            {[...new Map(budget.interventions.map((i) => [i.batiment_id, i])).values()].slice(0, 20).map((i) => (
              <li key={i.batiment_id}>
                <button className="lien" onClick={() => onBatiment(i.batiment_id)}>{i.adresse}</button>
              </li>
            ))}
          </ul>
          <button className="btn secondaire" onClick={() => setBudget(null)}>Effacer la simulation</button>
        </div>
      )}
    </div>
  )
}

function Barre({ libelle, valeur, max, classe }: { libelle: string; valeur: number; max: number; classe: string }) {
  return (
    <div className="barre-ligne">
      <span className="barre-lib">{libelle}</span>
      <div className="barre-piste">
        <div className={`barre-val ${classe}`} style={{ width: `${(valeur / max) * 100}%` }} />
      </div>
      <span className="barre-num">{euros(valeur)}</span>
    </div>
  )
}
