"""Vigilance crues en temps réel : Vigicrues (tronçons du territoire) + hauteur de la Seine à Chatou (Hub'Eau)."""
from __future__ import annotations

import time

import requests
from shapely.geometry import shape

UA = {"User-Agent": "CrueProtect-hackathon/0.1"}
NIVEAUX = {1: "vert", 2: "jaune", 3: "orange", 4: "rouge"}
STATION = {"code": "F712000102", "libelle": "La Seine à Chatou (barrage aval)"}
_cache: dict = {"t": 0, "data": None}


def vigilance(epci_geom, ttl: int = 300) -> dict:
    if _cache["data"] and time.time() - _cache["t"] < ttl:
        return _cache["data"]
    out = {"disponible": False, "niveau": None, "couleur": None, "troncons": [], "station": None,
           "source": "Vigicrues / Hub'Eau"}
    try:
        r = requests.get("https://www.vigicrues.gouv.fr/services/InfoVigiCru.geojson", headers=UA, timeout=20)
        r.raise_for_status()
        d = r.json()
        zone = epci_geom.buffer(0.01)
        for f in d["features"]:
            p = f["properties"]
            if f.get("geometry") and shape(f["geometry"]).intersects(zone):
                out["troncons"].append({"code": p["CdEntCru"], "nom": p["lbentcru"], "niveau": p["NivInfViCr"]})
        if out["troncons"]:
            n = max(t["niveau"] for t in out["troncons"])
            out.update(disponible=True, niveau=n, couleur=NIVEAUX.get(n), mise_a_jour=d.get("DtHrInfoVigiCru"))
    except Exception as e:  # noqa: BLE001
        out["erreur"] = f"Vigicrues indisponible : {e.__class__.__name__}"
    try:
        r = requests.get("https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr", params={
            "code_entite": STATION["code"], "grandeur_hydro": "H", "size": 1, "sort": "desc"},
            headers=UA, timeout=20)
        obs = r.json()["data"][0]
        out["station"] = {**STATION, "hauteur_m": round(obs["resultat_obs"] / 1000, 2), "date": obs["date_obs"]}
    except Exception:  # noqa: BLE001
        pass
    _cache.update(t=time.time(), data=out)
    return out
