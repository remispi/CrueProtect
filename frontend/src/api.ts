export type Zone = 'frequent' | 'moyen' | 'extreme' | null
export type Scores = { exposition: number; social: number; dommages: number }
export type Poids = Scores

export interface Batiment {
  id: string
  adresse: string
  lon: number
  lat: number
  commune: string
  nb_log: number
  habitants: number
  annee: number | null
  scores: Scores
  priorite: number
  assure: boolean
  zone_tri: Zone
  nappe: 'debordement' | 'cave' | 'aucune'
  qpv: string | null
  copropriete: boolean
  dommages: { reference: number; annuel: number }
  prevention: { cout: number; evite_10ans: number }
}

export interface Explication { points: number; texte: string }
export interface Intervention {
  id: string
  libelle: string
  description: string
  cout: number
  evite_reference: number
  reduction_pct: number
  evite_10ans: number
  ratio_10ans: number
}
export interface BatimentDetail extends Omit<Batiment, 'dommages'> {
  commune_nom: string
  nb_niveau: number | null
  emprise_m2: number | null
  altitude: number | null
  dist_seine_m: number | null
  catnat_inondation: number
  sous_sol: boolean
  log_rdc: number
  carreau: Record<string, number> | null
  explications: { exposition: Explication[]; social: Explication[] }
  dommages: { reference: number; annuel: number; nappe: number; par_scenario: Record<'frequent' | 'moyen' | 'extreme', number> }
  interventions: Intervention[]
}

export interface Source { source: string; reel: boolean }
export interface Meta {
  genere_le: string
  simule: boolean
  nb_batiments: number
  sources: Record<string, Source>
  poids_defaut: Poids
  seuil_risque: number
}

export interface Vigilance {
  disponible: boolean
  niveau: number | null
  couleur: string | null
  troncons: { code: string; nom: string; niveau: number }[]
  station: { libelle: string; hauteur_m: number; date: string } | null
  mise_a_jour?: string
  erreur?: string
}

export interface Synthese {
  nb_batiments: number
  nb_logements: number
  nb_a_risque: number
  habitants_exposes: number
  dommages_reference: number
  dommages_annuels: number
}

export interface Budget {
  budget: number
  cout_total: number
  reste: number
  evite_10ans: number
  evite_reference: number
  ratio: number
  nb_interventions: number
  batiments: string[]
  interventions: (Pick<Intervention, 'id' | 'libelle' | 'cout' | 'evite_10ans' | 'evite_reference' | 'ratio_10ans'> & {
    batiment_id: string
    adresse: string
    commune: string
  })[]
}

export interface Modele {
  modele: string
  r2_validation_croisee: number | null
  importances: { variable: string; importance: number }[]
}

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

export const api = {
  meta: () => get<Meta>('api/meta'),
  batiments: () => get<Batiment[]>('api/batiments'),
  batiment: (id: string) => get<BatimentDetail>(`api/batiments/${encodeURIComponent(id)}`),
  communes: () => get<GeoJSON.FeatureCollection>('api/geo/communes'),
  epci: () => get<GeoJSON.Feature>('api/geo/epci'),
  zones: () => get<GeoJSON.FeatureCollection>('api/geo/zones'),
  seine: () => get<GeoJSON.Feature>('api/geo/seine'),
  vigilance: () => get<Vigilance>('api/vigilance'),
  modele: () => get<Modele>('api/modele'),
  budget: async (budget: number, commune: string | null, assures_seulement = false): Promise<Budget> => {
    const r = await fetch('api/budget', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ budget, commune, assures_seulement }),
    })
    if (!r.ok) throw new Error('Simulation impossible')
    return r.json()
  },
  rapportUrl: (commune: string | null, budget: number, p: Poids) =>
    `api/rapport.pdf?${new URLSearchParams({
      ...(commune ? { commune } : {}),
      budget: String(budget),
      w_exposition: String(p.exposition),
      w_social: String(p.social),
      w_dommages: String(p.dommages),
    })}`,
}
