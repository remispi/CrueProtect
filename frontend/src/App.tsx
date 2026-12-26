import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, type Batiment, type Budget, type Meta, type Poids, type Vigilance } from './api'
import Carte from './components/Carte'
import { BadgeVigicrues, BandeauAlerte, Legende, ModaleSources, SyntheseCommune } from './components/Divers'
import EspaceAssureur from './components/EspaceAssureur'
import EspaceCollectivite from './components/EspaceCollectivite'
import FicheBatiment from './components/FicheBatiment'
import { POIDS_DEFAUT, SEUIL_PRIORITAIRE, concerne, euros, nombre, priorite } from './format'

type Role = 'collectivite' | 'assureur'
const params = new URLSearchParams(window.location.search)

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [batiments, setBatiments] = useState<Batiment[]>([])
  const [communes, setCommunes] = useState<GeoJSON.FeatureCollection | null>(null)
  const [epci, setEpci] = useState<GeoJSON.Feature | null>(null)
  const [zones, setZones] = useState<GeoJSON.FeatureCollection | null>(null)
  const [zonesErreur, setZonesErreur] = useState(false)
  const [seine, setSeine] = useState<GeoJSON.Feature | null>(null)
  const [vigilance, setVigilance] = useState<Vigilance | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  const [commune, setCommune] = useState<string | null>(params.get('commune'))
  const [role, setRole] = useState<Role>(params.get('role') === 'assureur' ? 'assureur' : 'collectivite')
  const [poids, setPoids] = useState<Poids>(POIDS_DEFAUT)
  const [selection, setSelection] = useState<string | null>(null)
  const [communeOuverte, setCommuneOuverte] = useState<string | null>(null)
  const [budget, setBudget] = useState<Budget | null>(null)
  const [simulation, setSimulation] = useState<number | null>(null)
  const [bandeauMasque, setBandeauMasque] = useState(false)
  const [focusAlerte, setFocusAlerte] = useState(false)
  const [couches, setCouches] = useState({ zones: true, nappes: false })
  const [sources, setSources] = useState(false)
  const [recentrer, setRecentrer] = useState(0)
  const [panneauOuvert, setPanneauOuvert] = useState(true)

  const charger = useCallback(() => {
    setErreur(null)
    setZonesErreur(false)
    Promise.all([api.meta(), api.batiments(), api.communes(), api.epci()])
      .then(([m, b, c, e]) => {
        setMeta(m)
        setBatiments(b)
        setCommunes(c)
        setEpci(e)
      })
      .catch(() => setErreur("Impossible de joindre le serveur CrueProtect. Vérifiez qu'il est lancé, puis réessayez."))
    api.zones().then(setZones).catch(() => setZonesErreur(true))
    api.seine().then(setSeine).catch(() => undefined)
  }, [])
  useEffect(charger, [charger])
  useEffect(() => {
    const maj = () => api.vigilance().then(setVigilance).catch(() => setVigilance({ disponible: false, niveau: null, couleur: null, troncons: [], station: null, erreur: 'Vigicrues indisponible' }))
    maj()
    const t = setInterval(maj, 5 * 60_000)
    return () => clearInterval(t)
  }, [])

  // Synchronise l'URL (permet au partenaire d'intégrer une vue précise dans une iframe).
  useEffect(() => {
    const p = new URLSearchParams()
    if (commune) p.set('commune', commune)
    if (role === 'assureur') p.set('role', role)
    window.history.replaceState(null, '', `${window.location.pathname}${p.size ? `?${p}` : ''}`)
  }, [commune, role])

  const noms = useMemo(
    () => Object.fromEntries((communes?.features ?? []).map((f) => [f.properties?.code, f.properties?.nom])) as Record<string, string>,
    [communes],
  )
  const visibles = useMemo(() => (commune ? batiments.filter((b) => b.commune === commune) : batiments), [batiments, commune])

  // Alerte : niveau réel ou simulé
  const niveau = simulation ?? vigilance?.niveau ?? 1
  const alertes = useMemo(
    () => (niveau >= 2 ? batiments.filter((b) => concerne(b, niveau) && priorite(b.scores, poids) >= SEUIL_PRIORITAIRE) : []),
    [batiments, niveau, poids],
  )
  const alertesVisibles = commune ? alertes.filter((b) => b.commune === commune) : alertes
  useEffect(() => setBandeauMasque(false), [niveau])

  const surlignes = useMemo(() => {
    if (budget) return new Set(budget.batiments)
    if (niveau >= 2 && !bandeauMasque) return new Set(alertes.map((b) => b.id))
    return new Set<string>()
  }, [budget, alertes, niveau, bandeauMasque])
  const libSurlignage = budget ? 'Retenu par la simulation' : surlignes.size ? 'Concerné par la vigilance crue' : null

  const choisirCommune = (code: string | null) => {
    setCommune(code)
    setBudget(null)
    setCommuneOuverte(null)
    setSelection(null)
  }
  const ouvrirBatiment = useCallback((id: string) => {
    setSelection(id)
    setPanneauOuvert(true)
  }, [])
  const ouvrirCommune = useCallback((code: string) => {
    setSelection(null)
    setCommuneOuverte(code)
    setPanneauOuvert(true)
  }, [])

  const fermerSources = useCallback(() => setSources(false), [])

  if (erreur)
    return (
      <div className="ecran-etat">
        <img src="./logo-embleme.png" alt="" width="72" height="72" style={{ margin: '0 auto' }} />
        <h1>CrueProtect</h1>
        <p className="erreur">{erreur}</p>
        <button className="btn primaire" onClick={charger}>Réessayer</button>
      </div>
    )

  return (
    <div className={`app ${panneauOuvert ? '' : 'panneau-ferme'}`}>
      <header className="barre-haut">
        <div className="marque">
          <img src="./logo-embleme.png" alt="" width="34" height="34" />
          <span className="mot-marque" aria-label="CrueProtect">
            <b>CRUE</b>
            <small>PROTECT</small>
          </span>
        </div>
        <select
          className="select-commune"
          value={commune ?? ''}
          onChange={(e) => choisirCommune(e.target.value || null)}
          aria-label="Choisir une commune"
        >
          <option value="">Toute l'agglomération</option>
          {Object.entries(noms)
            .sort((a, b) => a[1].localeCompare(b[1], 'fr'))
            .map(([code, nom]) => (
              <option key={code} value={code}>{nom}</option>
            ))}
        </select>
        <div className="segmente" role="radiogroup" aria-label="Rôle">
          {(['collectivite', 'assureur'] as const).map((r) => (
            <button key={r} role="radio" aria-checked={role === r} className={role === r ? 'actif' : ''} onClick={() => { setRole(r); setBudget(null) }}>
              {r === 'collectivite' ? 'Collectivité' : 'Assureur'}
            </button>
          ))}
        </div>
        <div className="espace" />
        {meta?.simule && <span className="badge-simule" title="Les bâtiments affichés sont fictifs">Données simulées</span>}
        <BadgeVigicrues vigilance={vigilance} simulation={simulation} setSimulation={setSimulation} />
        <button className="btn-icone" onClick={() => setSources(true)} title="Sources et méthode" aria-label="Sources et méthode">
          ⓘ
        </button>
      </header>

      <main className="zone-carte">
        {niveau >= 2 && !bandeauMasque && (
          <BandeauAlerte
            niveau={niveau}
            simule={simulation !== null}
            prioritaires={alertesVisibles.length}
            nbCommunes={new Set(alertesVisibles.map((b) => b.commune)).size}
            onVoir={() => { setFocusAlerte(true); setSelection(null); setCommuneOuverte(null); setPanneauOuvert(true) }}
            onFermer={() => setBandeauMasque(true)}
          />
        )}
        <Carte
          batiments={visibles}
          communes={communes}
          epci={epci}
          zones={zones}
          seine={seine}
          commune={commune}
          poids={poids}
          role={role}
          selection={selection}
          surlignes={surlignes}
          couches={couches}
          recentrer={recentrer}
          onBatiment={ouvrirBatiment}
          onCommune={ouvrirCommune}
        />
        {!meta && <div className="chargement-carte" aria-live="polite">Chargement des bâtiments…</div>}
        <div className="controles-carte">
          <button onClick={() => setRecentrer((n) => n + 1)} title={commune ? `Recentrer sur ${noms[commune]}` : "Recentrer sur l'agglomération"} aria-label="Recentrer la carte">
            ⌖
          </button>
        </div>
        <Legende couches={couches} setCouches={setCouches} role={role} surlignage={libSurlignage} zonesErreur={zonesErreur} />
        {commune && (
          <div className="filtre-actif">
            Filtre : <strong>{noms[commune]}</strong>
            <button onClick={() => choisirCommune(null)} aria-label="Retirer le filtre commune">×</button>
          </div>
        )}
      </main>

      <aside className="panneau" aria-label="Panneau latéral">
        <button className="poignee" onClick={() => setPanneauOuvert(!panneauOuvert)} aria-label={panneauOuvert ? 'Replier le panneau' : 'Déplier le panneau'}>
          {panneauOuvert ? '›' : '‹'}
        </button>
        <div className="panneau-contenu">
          {!meta ? (
            <div className="onglet-corps"><p className="aide">Chargement…</p></div>
          ) : selection ? (
            <FicheBatiment id={selection} poids={poids} role={role} onFermer={() => setSelection(null)} />
          ) : communeOuverte ? (
            <SyntheseCommune
              code={communeOuverte}
              nom={noms[communeOuverte]}
              batiments={batiments}
              seuil={meta.seuil_risque}
              estFiltree={commune === communeOuverte}
              onFiltrer={(c) => { choisirCommune(c); setCommuneOuverte(c) }}
              onFermer={() => setCommuneOuverte(null)}
            />
          ) : focusAlerte && niveau >= 2 ? (
            <section className="onglet-corps">
              <header className="panneau-entete">
                <button className="btn-retour" onClick={() => setFocusAlerte(false)}>← Retour</button>
                <span className="sur-titre">Alerte crue</span>
              </header>
              <h2 className="fiche-titre">{alertesVisibles.length} bâtiments prioritaires concernés</h2>
              <p className="aide">
                Immeubles situés dans les zones touchées à ce niveau de vigilance et dont le score de priorité dépasse {SEUIL_PRIORITAIRE}.
                {alertesVisibles.length > 0 &&
                  ` ≈ ${nombre(alertesVisibles.reduce((s, b) => s + b.habitants, 0))} habitants à prévenir, ${euros(alertesVisibles.reduce((s, b) => s + b.dommages.reference, 0))} de dommages potentiels.`}
              </p>
              {alertesVisibles.length === 0 ? (
                <p className="vide">Aucun bâtiment prioritaire concerné{commune ? ` à ${noms[commune]}` : ''}.</p>
              ) : (
                <ol className="liste-batiments">
                  {[...alertesVisibles]
                    .sort((a, b) => priorite(b.scores, poids) - priorite(a.scores, poids))
                    .map((b) => (
                      <li key={b.id}>
                        <button onClick={() => ouvrirBatiment(b.id)}>
                          <span className="lb-texte">
                            <strong>{b.adresse}</strong>
                            <small>{noms[b.commune]} · {b.nb_log} logts · ≈ {b.habitants} habitants</small>
                          </span>
                        </button>
                      </li>
                    ))}
                </ol>
              )}
            </section>
          ) : role === 'collectivite' ? (
            <EspaceCollectivite
              batiments={visibles}
              tous={batiments}
              noms={noms}
              commune={commune}
              poids={poids}
              setPoids={setPoids}
              seuilRisque={meta.seuil_risque}
              budget={budget}
              setBudget={setBudget}
              onBatiment={ouvrirBatiment}
              onCommune={ouvrirCommune}
            />
          ) : (
            <EspaceAssureur
              batiments={visibles}
              tous={batiments}
              noms={noms}
              commune={commune}
              budget={budget}
              setBudget={setBudget}
              onBatiment={ouvrirBatiment}
              onCommune={ouvrirCommune}
            />
          )}
        </div>
      </aside>
      {sources && meta && <ModaleSources meta={meta} onFermer={fermerSources} />}
    </div>
  )
}
