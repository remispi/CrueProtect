import { useEffect, useMemo, useState } from 'react'
import { CircleMarker, GeoJSON, MapContainer, Pane, TileLayer, Tooltip, WMSTileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import type { Batiment, Poids } from '../api'
import { couleur, euros, priorite } from '../format'

interface Props {
  batiments: Batiment[]
  communes: GeoJSON.FeatureCollection | null
  epci: GeoJSON.Feature | null
  zones: GeoJSON.FeatureCollection | null
  seine: GeoJSON.Feature | null
  commune: string | null
  poids: Poids
  role: 'collectivite' | 'assureur'
  selection: string | null
  surlignes: Set<string>
  couches: { zones: boolean; nappes: boolean }
  recentrer: number
  onBatiment: (id: string) => void
  onCommune: (code: string) => void
}

const STYLE_ZONE: Record<string, L.PathOptions> = {
  extreme: { color: '#6baed6', weight: 0, fillColor: '#c6dbef', fillOpacity: 0.45 },
  moyen: { color: '#3182bd', weight: 0, fillColor: '#6baed6', fillOpacity: 0.45 },
  frequent: { color: '#08519c', weight: 0, fillColor: '#2171b5', fillOpacity: 0.5 },
}
const ORDRE_ZONES = ['extreme', 'moyen', 'frequent']

function Cadrage({ commune, communes, epci, recentrer }: Pick<Props, 'commune' | 'communes' | 'epci' | 'recentrer'>) {
  const map = useMap()
  useEffect(() => {
    const f = commune ? communes?.features.find((f) => f.properties?.code === commune) : epci
    if (f) map.flyToBounds(L.geoJSON(f).getBounds(), { padding: [30, 30], duration: 0.6 })
  }, [commune, communes, epci, recentrer, map])
  return null
}

/** Amène le bâtiment choisi (depuis une liste) dans la vue, sans quitter la carte. */
function SuiviSelection({ selection, batiments }: { selection: string | null; batiments: Batiment[] }) {
  const map = useMap()
  useEffect(() => {
    const b = selection && batiments.find((x) => x.id === selection)
    if (!b) return
    const ll = L.latLng(b.lat, b.lon)
    if (!map.getBounds().pad(-0.15).contains(ll) || map.getZoom() < 14) map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: 0.6 })
  }, [selection, batiments, map])
  return null
}

export default function Carte(p: Props) {
  const zonesTriees = useMemo(
    () =>
      p.zones && {
        ...p.zones,
        features: [...p.zones.features].sort(
          (a, b) => ORDRE_ZONES.indexOf(a.properties?.scenario) - ORDRE_ZONES.indexOf(b.properties?.scenario),
        ),
      },
    [p.zones],
  )
  // En SVG et non en canvas : les zones vides laissent passer les clics vers les communes.
  const [rendu] = useState(() => L.svg({ pane: 'batiments' }))
  // Les immeubles les plus prioritaires sont dessinés en dernier (au-dessus).
  const points = useMemo(
    () =>
      p.batiments
        .map((b) => ({ b, prio: priorite(b.scores, p.poids) }))
        .sort((a, b) => a.prio - b.prio),
    [p.batiments, p.poids],
  )

  return (
    <MapContainer
      className="carte"
      center={[48.9, 2.12]}
      zoom={12}
      minZoom={10}
      maxZoom={18}
      preferCanvas
      zoomControl={false}
      attributionControl
    >
      <TileLayer
        url="https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png"
        attribution='Fond : <a href="https://www.ign.fr/">IGN</a> Plan · Données : BDNB, Géorisques, INSEE, Vigicrues'
        className="fond-carte"
        maxZoom={19}
      />
      <Cadrage commune={p.commune} communes={p.communes} epci={p.epci} recentrer={p.recentrer} />
      <SuiviSelection selection={p.selection} batiments={p.batiments} />

      {p.couches.nappes && (
        <WMSTileLayer
          url="https://www.georisques.gouv.fr/services"
          params={{ layers: 'REMNAPPE_FR', format: 'image/png', transparent: true }}
          opacity={0.45}
        />
      )}
      {p.couches.zones && zonesTriees && (
        <GeoJSON key="zones" data={zonesTriees} style={(f) => STYLE_ZONE[f?.properties?.scenario] ?? {}} interactive={false} />
      )}
      {p.seine && <GeoJSON data={p.seine} style={{ color: '#08306b', weight: 2, opacity: 0.6 }} interactive={false} />}
      {p.communes && (
        <GeoJSON
          key={`communes-${p.commune}`}
          data={p.communes}
          style={(f) => ({
            color: '#33475b',
            weight: f?.properties?.code === p.commune ? 2.5 : 1,
            dashArray: f?.properties?.code === p.commune ? undefined : '4 4',
            fillColor: '#33475b',
            fillOpacity: p.commune && f?.properties?.code !== p.commune ? 0.12 : 0,
          })}
          onEachFeature={(f, layer) => {
            layer.bindTooltip(f.properties?.nom, { sticky: true, direction: 'top', className: 'tt-commune' })
            layer.on('click', () => p.onCommune(f.properties?.code))
          }}
        />
      )}
      {p.epci && <GeoJSON data={p.epci} style={{ color: '#0b2a3c', weight: 3, fill: false }} interactive={false} />}

      <Pane name="batiments" style={{ zIndex: 450 }}>
        {points.map(({ b, prio }) => {
          const attenue = p.role === 'assureur' && !b.assure
          const surligne = p.surlignes.has(b.id)
          const choisi = p.selection === b.id
          const r = Math.max(4, Math.min(11, 3 + Math.sqrt(b.nb_log) * 0.8))
          return (
            <CircleMarker
              key={b.id}
              renderer={rendu}
              center={[b.lat, b.lon]}
              radius={choisi ? r + 4 : surligne ? r + 2 : r}
              pathOptions={{
                color: choisi ? '#0b2a3c' : surligne ? '#5b21b6' : '#ffffff',
                weight: choisi ? 3 : surligne ? 3 : 1,
                fillColor: attenue ? '#9aa5b1' : couleur(prio),
                fillOpacity: attenue ? 0.35 : p.surlignes.size && !surligne ? 0.45 : 0.92,
              }}
              eventHandlers={{ click: () => p.onBatiment(b.id) }}
            >
              <Tooltip direction="top" offset={[0, -4]}>
                <strong>{b.adresse}</strong>
                <br />
                Priorité {Math.round(prio)}/100 · {b.nb_log} logements
                <br />
                Dommages crue 1910 : {euros(b.dommages.reference)}
                {attenue && <><br /><em>Hors portefeuille assuré</em></>}
              </Tooltip>
            </CircleMarker>
          )
        })}
      </Pane>
    </MapContainer>
  )
}
