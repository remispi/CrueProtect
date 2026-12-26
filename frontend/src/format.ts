import type { Batiment, Poids, Scores } from './api'

export const euros = (x: number) => {
  if (Math.abs(x) >= 1_000_000) return `${(x / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M€`
  if (Math.abs(x) >= 10_000) return `${Math.round(x / 1000).toLocaleString('fr-FR')} k€`
  return `${Math.round(x).toLocaleString('fr-FR')} €`
}
export const nombre = (x: number) => Math.round(x).toLocaleString('fr-FR')

export const priorite = (s: Scores, w: Poids) => {
  const tot = w.exposition + w.social + w.dommages || 1
  return (s.exposition * w.exposition + s.social * w.social + s.dommages * w.dommages) / tot
}

export const POIDS_DEFAUT: Poids = { exposition: 0.5, social: 0.25, dommages: 0.25 }

/** Vert → jaune → orange → rouge, lisible sur fond clair. */
const PALIERS: [number, string][] = [
  [0, '#2e9d5b'],
  [20, '#8cbf3f'],
  [35, '#f2c230'],
  [50, '#f08a24'],
  [65, '#d7301f'],
  [80, '#8f0f1c'],
]
export const couleur = (p: number) => {
  let c = PALIERS[0][1]
  for (const [seuil, col] of PALIERS) if (p >= seuil) c = col
  return c
}
export const LEGENDE = PALIERS

export const NIVEAUX: Record<number, { nom: string; couleur: string; texte: string }> = {
  1: { nom: 'verte', couleur: '#2e9d5b', texte: '#fff' },
  2: { nom: 'jaune', couleur: '#f6d32d', texte: '#3a3000' },
  3: { nom: 'orange', couleur: '#f08a24', texte: '#fff' },
  4: { nom: 'rouge', couleur: '#d7301f', texte: '#fff' },
}

export const LIBELLE_ZONE: Record<string, string> = {
  frequent: 'Crue fréquente',
  moyen: 'Crue moyenne (type 1910)',
  extreme: 'Crue extrême',
}

/** Immeubles concernés par un niveau de vigilance : jaune = crue fréquente ou nappe, orange = jusqu'à la crue moyenne, rouge = toutes les zones. */
export const concerne = (b: Batiment, niveau: number) => {
  if (niveau >= 4) return b.zone_tri !== null || b.nappe === 'debordement'
  if (niveau === 3) return b.zone_tri === 'frequent' || b.zone_tri === 'moyen' || b.nappe === 'debordement'
  if (niveau === 2) return b.zone_tri === 'frequent' || b.nappe === 'debordement'
  return false
}
export const SEUIL_PRIORITAIRE = 50

export function telechargerCsv(nom: string, lignes: (string | number)[][]) {
  const csv = lignes.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: nom })
  a.click()
  URL.revokeObjectURL(url)
}
