import { useState, type ReactNode } from 'react'
import { couleur } from '../format'

export function Jauge({ libelle, valeur }: { libelle: string; valeur: number }) {
  return (
    <div className="jauge">
      <div className="jauge-tete">
        <span>{libelle}</span>
        <strong>{Math.round(valeur)}</strong>
      </div>
      <div className="jauge-piste" role="meter" aria-valuenow={valeur} aria-valuemin={0} aria-valuemax={100} aria-label={libelle}>
        <div className="jauge-barre" style={{ width: `${valeur}%`, background: couleur(valeur) }} />
      </div>
    </div>
  )
}

export function Squelette({ lignes = 5 }: { lignes?: number }) {
  return (
    <div className="squelette" aria-busy="true" aria-label="Chargement">
      {Array.from({ length: lignes }, (_, i) => (
        <div key={i} className="squelette-ligne" style={{ width: `${60 + ((i * 37) % 40)}%` }} />
      ))}
    </div>
  )
}

export function Kpi({ valeur, libelle, accent }: { valeur: ReactNode; libelle: string; accent?: boolean }) {
  return (
    <div className={`kpi ${accent ? 'accent' : ''}`}>
      <span className="kpi-val">{valeur}</span>
      <span className="kpi-lib">{libelle}</span>
    </div>
  )
}

export function Onglets<T extends string>({
  onglets,
  actif,
  onChange,
}: {
  onglets: { id: T; libelle: string }[]
  actif: T
  onChange: (id: T) => void
}) {
  return (
    <div className="onglets" role="tablist">
      {onglets.map((o) => (
        <button key={o.id} role="tab" aria-selected={actif === o.id} className={actif === o.id ? 'actif' : ''} onClick={() => onChange(o.id)}>
          {o.libelle}
        </button>
      ))}
    </div>
  )
}

export type Tri<K extends string> = { cle: K; desc: boolean }

export function useTri<K extends string>(initial: K, desc = true) {
  const [tri, setTri] = useState<Tri<K>>({ cle: initial, desc })
  const basculer = (cle: K) => setTri((t) => (t.cle === cle ? { cle, desc: !t.desc } : { cle, desc: true }))
  const entete = (cle: K, libelle: string, num = true) => (
    <th
      className={`${num ? 'num' : ''} triable`}
      aria-sort={tri.cle === cle ? (tri.desc ? 'descending' : 'ascending') : 'none'}
    >
      <button onClick={() => basculer(cle)}>
        {libelle}
        <span className="tri-ind" aria-hidden>{tri.cle === cle ? (tri.desc ? '▼' : '▲') : '↕'}</span>
      </button>
    </th>
  )
  const trier = <T,>(rows: T[], val: (r: T) => number | string) =>
    [...rows].sort((a, b) => {
      const va = val(a), vb = val(b)
      const c = typeof va === 'string' ? va.localeCompare(vb as string, 'fr') : (va as number) - (vb as number)
      return tri.desc ? -c : c
    })
  return { tri, entete, trier }
}
