"""Construit le jeu de données CrueProtect à partir des API publiques.

Usage :  python -m pipeline.build_dataset          (depuis le dossier backend/)
         python -m pipeline.build_dataset --simule  (force le jeu simulé)

Sorties (dossier data/) :
  communes.geojson        contours des 19 communes (geo.api.gouv.fr)
  epci.geojson            contour de l'agglomération (union des communes)
  zones_inondables.geojson zones inondables TRI de la Seine (Géorisques), simplifiées
  seine.geojson           tracé de la Seine (IGN BD TOPO)
  batiments_bruts.json    bâtiments de logements collectifs + variables brutes
  meta.json               provenance des données (réel / simulé), date de construction
Le calcul des scores se fait ensuite à la volée par app/scoring.py.
"""
from __future__ import annotations

import io
import json
import math
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from shapely.geometry import Point, mapping, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

SIREN_EPCI = "200058519"
DATA = Path(__file__).resolve().parents[2] / "data"
UA = {"User-Agent": "CrueProtect-hackathon/0.1"}
GEORISQUES_WFS = "https://www.georisques.gouv.fr/services"
GEOPF_WFS = "https://data.geopf.fr/wfs/ows"
BDNB = "https://api.bdnb.io/v1/bdnb/donnees/batiment_groupe_complet"

# Scénarios TRI (Directive inondation) : couche Géorisques -> libellé
SCENARIOS = {
    "frequent": "ALEA_SYNT_01_01FOR_FXX",  # crue fréquente (période de retour 10-30 ans)
    "moyen": "ALEA_SYNT_01_02MOY_FXX",     # crue moyenne (~100 ans, type 1910)
    "extreme": "ALEA_SYNT_01_04FAI_FXX",   # crue extrême (~1000 ans)
}


def log(*a):
    print(*a, flush=True)


def get_json(url, params=None, timeout=60, retries=3):
    for i in range(retries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001
            if i == retries - 1:
                raise
            log(f"  nouvelle tentative ({e})")
            time.sleep(2 * (i + 1))


# --------------------------------------------------------------------------- communes
def fetch_communes():
    log("Communes de l'EPCI via geo.api.gouv.fr …")
    data = get_json(
        f"https://geo.api.gouv.fr/epcis/{SIREN_EPCI}/communes",
        {"fields": "nom,code,population,centre,contour", "format": "json"},
    )
    feats = []
    for c in sorted(data, key=lambda c: c["nom"]):
        feats.append({
            "type": "Feature",
            "geometry": c["contour"],
            "properties": {"code": c["code"], "nom": c["nom"], "population": c.get("population"),
                           "centre": c["centre"]["coordinates"]},
        })
    log(f"  {len(feats)} communes")
    return {"type": "FeatureCollection", "features": feats}


# --------------------------------------------------------------------------- géorisques
def wfs_geojson(base, layer, bbox, page=1000):
    """Récupère toutes les entités d'une couche WFS dans une bbox (lon/lat)."""
    minx, miny, maxx, maxy = bbox
    feats, start = [], 0
    fmt = "geojson" if "georisques" in base else "application/json"
    while True:
        d = get_json(base, {
            "service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layer,
            "bbox": f"{miny},{minx},{maxy},{maxx},urn:ogc:def:crs:EPSG::4326",
            "outputFormat": fmt, "count": page, "startIndex": start,
        }, timeout=120)
        batch = d.get("features", [])
        feats += batch
        if len(batch) < page:
            return feats
        start += page


def fetch_flood_zones(epci_geom):
    log("Zones inondables TRI (Géorisques WFS) …")
    zones = {}
    for name, layer in SCENARIOS.items():
        feats = wfs_geojson(GEORISQUES_WFS, layer, epci_geom.bounds)
        geoms = [shape(f["geometry"]).buffer(0) for f in feats if f.get("geometry")]
        g = unary_union(geoms).intersection(epci_geom.buffer(0.005)) if geoms else None
        zones[name] = g
        log(f"  {name}: {len(feats)} polygones")
    return zones


def fetch_nappe_raster(bbox):
    """La couche « remontées de nappe » n'est diffusée qu'en WMS : on échantillonne l'image."""
    from PIL import Image
    log("Remontées de nappe (Géorisques WMS, BRGM) …")
    minx, miny, maxx, maxy = bbox
    w = 2000
    h = max(400, int(2000 * (maxy - miny) / ((maxx - minx) * math.cos(math.radians((miny + maxy) / 2)))))
    r = requests.get(GEORISQUES_WFS, params={
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": "REMNAPPE_FR", "STYLES": "",
        "CRS": "EPSG:4326", "BBOX": f"{miny},{minx},{maxy},{maxx}", "WIDTH": w, "HEIGHT": h,
        "FORMAT": "image/png", "TRANSPARENT": "true"}, headers=UA, timeout=120)
    r.raise_for_status()
    img = Image.open(io.BytesIO(r.content)).convert("RGB")

    def classe(lon, lat):
        x = int((lon - minx) / (maxx - minx) * (w - 1))
        y = int((maxy - lat) / (maxy - miny) * (h - 1))
        if not (0 <= x < w and 0 <= y < h):
            return "aucune"
        R, G, B = img.getpixel((x, y))
        if R > 170 and G < 70:
            return "debordement"      # zones potentiellement sujettes aux débordements de nappe
        if R > 230 and 80 < G < 190 and B < 120:
            return "cave"             # zones potentiellement sujettes aux inondations de cave
        return "aucune"
    return classe


def fetch_catnat(code):
    d = get_json("https://georisques.gouv.fr/api/v1/gaspar/catnat",
                 {"code_insee": code, "page": 1, "page_size": 100})
    n = sum(1 for x in d.get("data", []) if "inond" in (x.get("libelle_risque_jo") or "").lower())
    return n


def fetch_seine(bbox):
    log("Tracé de la Seine (IGN BD TOPO) …")
    feats = wfs_geojson(GEOPF_WFS, "BDTOPO_V3:cours_d_eau", bbox, page=500)
    lines = [shape(f["geometry"]) for f in feats
             if (f["properties"].get("toponyme") or "").lower() in ("la seine", "bras de marly")]
    return unary_union(lines)


# --------------------------------------------------------------------------- filosofi
def fetch_filosofi(bbox):
    log("Carroyage INSEE Filosofi 200 m (Géoplateforme IGN) …")
    feats = wfs_geojson(GEOPF_WFS, "INSEE.FILOSOFI.INDICATORS:carreaux_200m", bbox, page=1000)
    cells = []
    for f in feats:
        p = f["properties"]
        ind, men = p.get("ind") or 0, p.get("men") or 0
        if ind <= 0 or men <= 0:
            continue
        cells.append((shape(f["geometry"]), {
            "ind": ind, "men": men,
            "niveau_vie": round(p["ind_snv"] / ind) if p.get("ind_snv") else None,
            "part_65p": round(100 * ((p.get("ind_65_79") or 0) + (p.get("ind_80p") or 0)) / ind, 1),
            "part_80p": round(100 * (p.get("ind_80p") or 0) / ind, 1),
            "part_pauvres": round(100 * (p.get("men_pauv") or 0) / men, 1),
            "part_log_soc": round(100 * (p.get("log_soc") or 0) / men, 1),
            "taille_menage": round(ind / men, 2),
        }))
    log(f"  {len(cells)} carreaux")
    return cells


# --------------------------------------------------------------------------- bdnb
BDNB_FIELDS = ("batiment_groupe_id,libelle_adr_principale_ban,latitude,longitude,code_commune_insee,"
               "nb_log,annee_construction,nb_niveau,hauteur_mean,surface_emprise_sol,altitude_sol_mean,"
               "usage_niveau_1_txt,nom_qp,numero_immat_principal,mat_mur_txt")


MIN_LOGEMENTS = 10  # on retient les immeubles d'au moins 10 logements


def fetch_bdnb(code):
    """L'API ouverte BDNB renvoie 10 lignes par requête (120 req/min) : on pagine et on met en cache."""
    cache = DATA / "cache" / f"bdnb_{code}.json"
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    rows, offset, page = [], 0, 10
    while True:
        batch = get_json(BDNB, {
            "code_commune_insee": f"eq.{code}", "usage_niveau_1_txt": "eq.Résidentiel collectif",
            "nb_log": f"gte.{MIN_LOGEMENTS}", "select": BDNB_FIELDS, "order": "batiment_groupe_id",
            "limit": page, "offset": offset,
        }, timeout=120, retries=6)
        rows += batch
        time.sleep(0.55)
        if len(batch) < page:
            break
        offset += page
    cache.parent.mkdir(exist_ok=True)
    cache.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    return rows


# --------------------------------------------------------------------------- simulé (repli)
def simulated_buildings(communes, n_total=160):
    """Repli si la BDNB est inaccessible : bâtiments fictifs placés sur de vraies rues (API Adresse)."""
    log("!! BDNB inaccessible : génération d'un jeu SIMULÉ placé sur de vraies adresses (BAN)")
    rnd = random.Random(42)
    riveraines = {"78124", "78146", "78190", "78358", "78396", "78418", "78481", "78502", "78551", "78586",
                  "78650", "95063"}
    rows = []
    for f in communes["features"]:
        code = f["properties"]["code"]
        n = 14 if code in riveraines else 4
        res = get_json("https://api-adresse.data.gouv.fr/search/",
                       {"q": "rue", "citycode": code, "type": "housenumber", "limit": n})
        for a in res.get("features", []):
            lon, lat = a["geometry"]["coordinates"]
            nb_log = rnd.choice([8, 12, 20, 30, 45, 60, 90, 120])
            rows.append({
                "batiment_groupe_id": f"sim-{code}-{len(rows)}", "libelle_adr_principale_ban": a["properties"]["label"],
                "latitude": lat, "longitude": lon, "code_commune_insee": code, "nb_log": nb_log,
                "annee_construction": rnd.choice([1880, 1930, 1955, 1965, 1972, 1985, 1998, 2008, 2016]),
                "nb_niveau": rnd.randint(3, 10), "surface_emprise_sol": nb_log * 25, "altitude_sol_mean": None,
                "nom_qp": None, "numero_immat_principal": None,
            })
    return rows[:n_total] if len(rows) > n_total else rows


# --------------------------------------------------------------------------- main
def main(force_simule=False):
    DATA.mkdir(exist_ok=True)
    communes = fetch_communes()
    (DATA / "communes.geojson").write_text(json.dumps(communes, ensure_ascii=False), encoding="utf-8")
    commune_geoms = {f["properties"]["code"]: shape(f["geometry"]) for f in communes["features"]}
    epci = unary_union(list(commune_geoms.values())).buffer(0)
    (DATA / "epci.geojson").write_text(json.dumps({"type": "Feature", "properties": {
        "siren": SIREN_EPCI, "nom": "Saint Germain Boucles de Seine"}, "geometry": mapping(epci)}),
        encoding="utf-8")
    bbox = epci.bounds

    zones = fetch_flood_zones(epci)
    zfeats = [{"type": "Feature", "properties": {"scenario": k},
               "geometry": mapping(g.simplify(0.00008, preserve_topology=True))}
              for k, g in zones.items() if g is not None and not g.is_empty]
    (DATA / "zones_inondables.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": zfeats}), encoding="utf-8")

    seine = fetch_seine(bbox)
    (DATA / "seine.geojson").write_text(json.dumps({"type": "Feature", "properties": {},
                                                    "geometry": mapping(seine.simplify(0.0001))}), encoding="utf-8")
    nappe = fetch_nappe_raster(bbox)
    cells = fetch_filosofi(bbox)
    cell_tree = STRtree([c[0] for c in cells])

    log("Arrêtés CatNat inondation (Géorisques) …")
    catnat = {}
    for code in commune_geoms:
        catnat[code] = fetch_catnat(code)
    log(f"  {catnat}")

    sources = {}
    simule = force_simule
    rows = []
    if not force_simule:
        log("Bâtiments de logements collectifs (BDNB) …")
        try:
            for code, f in zip(commune_geoms, communes["features"]):
                r = fetch_bdnb(code)
                log(f"  {f['properties']['nom']}: {len(r)}")
                rows += r
        except Exception as e:  # noqa: BLE001
            log(f"  échec BDNB : {e}")
            simule = True
    if simule:
        rows = simulated_buildings(communes)

    # Altitudes manquantes -> API altimétrie IGN (RGE ALTI)
    missing = [r for r in rows if r.get("altitude_sol_mean") is None and r.get("latitude")]
    for i in range(0, len(missing), 100):
        chunk = missing[i:i + 100]
        try:
            d = get_json("https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json", {
                "lon": "|".join(str(r["longitude"]) for r in chunk),
                "lat": "|".join(str(r["latitude"]) for r in chunk),
                "resource": "ign_rge_alti_wld", "zonly": "true"})
            for r, z in zip(chunk, d["elevations"]):
                r["altitude_sol_mean"] = z if z > -100 else None
        except Exception as e:  # noqa: BLE001
            log(f"  altimétrie indisponible : {e}")

    log("Croisement spatial …")
    prepared = {k: g for k, g in zones.items() if g is not None}
    out = []
    for r in rows:
        if not r.get("latitude") or not r.get("nb_log"):
            continue
        lon, lat = r["longitude"], r["latitude"]
        p = Point(lon, lat)
        code = r["code_commune_insee"]
        if code not in commune_geoms:
            continue
        zone = None
        for sc in ("frequent", "moyen", "extreme"):  # du plus probable au moins probable
            if sc in prepared and prepared[sc].intersects(p.buffer(0.00008)):
                zone = sc
                break
        idx = cell_tree.query(p)
        carreau = next((cells[i][1] for i in idx if cells[i][0].contains(p)), None)
        # distance à la Seine en mètres (approximation locale lon/lat -> m)
        d_deg = seine.distance(p) if not seine.is_empty else None
        dist_m = round(d_deg * 111_000 * 0.82) if d_deg is not None else None
        out.append({
            "id": r["batiment_groupe_id"],
            "adresse": r.get("libelle_adr_principale_ban") or "Adresse inconnue",
            "lon": round(lon, 6), "lat": round(lat, 6), "commune": code,
            "nb_log": int(r["nb_log"]),
            "annee": int(r["annee_construction"]) if r.get("annee_construction") else None,
            "nb_niveau": int(r["nb_niveau"]) if r.get("nb_niveau") else None,
            "emprise_m2": round(r["surface_emprise_sol"]) if r.get("surface_emprise_sol") else None,
            "altitude": round(r["altitude_sol_mean"], 1) if r.get("altitude_sol_mean") is not None else None,
            "qpv": r.get("nom_qp"),
            "copropriete": bool(r.get("numero_immat_principal")),
            "zone_tri": zone,
            "nappe": nappe(lon, lat),
            "dist_seine_m": dist_m,
            "catnat_inondation": catnat.get(code, 0),
            "carreau": carreau,
        })
    log(f"  {len(out)} bâtiments retenus")
    (DATA / "batiments_bruts.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")

    sources = {
        "communes": {"source": "geo.api.gouv.fr (SIREN 200058519)", "reel": True},
        "zones_inondables": {"source": "Géorisques – TRI Métropole francilienne (WFS)", "reel": True},
        "nappes": {"source": "Géorisques / BRGM – remontées de nappe (WMS)", "reel": True},
        "catnat": {"source": "Géorisques – base GASPAR CatNat", "reel": True},
        "batiments": {"source": "API Adresse – bâtiments SIMULÉS" if simule else "BDNB (CSTB) – open data",
                      "reel": not simule},
        "altitude": {"source": "BDNB / IGN RGE ALTI", "reel": True},
        "seine": {"source": "IGN BD TOPO – cours d'eau", "reel": True},
        "filosofi": {"source": "INSEE Filosofi 2019 – carreaux 200 m (Géoplateforme)", "reel": True},
        "sous_sol_rdc": {"source": "Estimé par règle (année de construction, zone PPRI)", "reel": False},
        "portefeuille_assureur": {"source": "Portefeuille fictif (≈ 60 % des bâtiments tirés au hasard)",
                                  "reel": False},
    }
    (DATA / "meta.json").write_text(json.dumps({
        "genere_le": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "simule": simule, "nb_batiments": len(out), "sources": sources}, ensure_ascii=False, indent=2),
        encoding="utf-8")
    log("Terminé.")


if __name__ == "__main__":
    main(force_simule="--simule" in sys.argv)
