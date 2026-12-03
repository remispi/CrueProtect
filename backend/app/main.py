"""API CrueProtect (FastAPI). Sert aussi le frontend compilé (frontend/dist) : une seule origine,
intégrable telle quelle dans une iframe."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from shapely.geometry import shape

from . import ml, optimisation, rapport, scoring, vigicrues

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
DIST = ROOT / "frontend" / "dist"

app = FastAPI(title="CrueProtect API", version="0.1")
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

SEUIL_RISQUE = 40  # exposition ≥ 40 : immeuble « à risque »


def _load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


@lru_cache
def donnees():
    if not (DATA / "batiments_bruts.json").exists():
        raise RuntimeError("Jeu de données absent : lancez « python -m pipeline.build_dataset » dans backend/.")
    bats = [scoring.evaluer(b) for b in _load("batiments_bruts.json")]
    communes = _load("communes.geojson")
    noms = {f["properties"]["code"]: f["properties"]["nom"] for f in communes["features"]}
    epci = _load("epci.geojson")
    return {"batiments": bats, "index": {b["id"]: b for b in bats}, "communes": communes, "noms": noms,
            "epci": epci, "epci_geom": shape(epci["geometry"]), "meta": _load("meta.json")}


@lru_cache
def modele_ml():
    return ml.entrainer(donnees()["batiments"])


def poids_q(w_exposition: float, w_social: float, w_dommages: float) -> dict:
    return {"exposition": w_exposition, "social": w_social, "dommages": w_dommages}


def filtrer(commune: str | None, poids: dict) -> list[dict]:
    bats = donnees()["batiments"]
    if commune:
        bats = [b for b in bats if b["commune"] == commune]
    return [{**b, "priorite": scoring.priorite(b["scores"], poids)} for b in bats]


def synthese(bats: list[dict]) -> dict:
    risque = [b for b in bats if b["scores"]["exposition"] >= SEUIL_RISQUE]
    assures = [b for b in bats if b["assure"]]
    return {
        "nb_batiments": len(bats),
        "nb_logements": sum(b["nb_log"] for b in bats),
        "nb_a_risque": len(risque),
        "habitants_exposes": sum(b["habitants"] for b in risque),
        "dommages_reference": sum(b["dommages"]["reference"] for b in bats),
        "dommages_annuels": sum(b["dommages"]["annuel"] for b in bats),
        "portefeuille": {
            "nb_batiments": len(assures),
            "exposition_reference": sum(b["dommages"]["reference"] for b in assures),
            "sinistres_annuels": sum(b["dommages"]["annuel"] for b in assures),
            "nb_exposes": sum(1 for b in assures if b["dommages"]["reference"] > 0),
        },
    }


# --------------------------------------------------------------------------- API
@app.get("/api/meta")
def meta():
    d = donnees()
    return {**d["meta"], "poids_defaut": scoring.POIDS_DEFAUT, "seuil_risque": SEUIL_RISQUE,
            "probabilites": scoring.PROBA, "epci": d["epci"]["properties"]}


@app.get("/api/geo/communes")
def geo_communes():
    d = donnees()
    feats = []
    for f in d["communes"]["features"]:
        code = f["properties"]["code"]
        s = synthese([b for b in d["batiments"] if b["commune"] == code])
        feats.append({**f, "properties": {**f["properties"], **{k: v for k, v in s.items() if k != "portefeuille"}}})
    return {"type": "FeatureCollection", "features": feats}


@app.get("/api/geo/{nom}")
def geo(nom: str):
    fichiers = {"epci": "epci.geojson", "zones": "zones_inondables.geojson", "seine": "seine.geojson"}
    if nom not in fichiers:
        raise HTTPException(404)
    return _load(fichiers[nom])


CHAMPS_LISTE = ("id", "adresse", "lon", "lat", "commune", "nb_log", "habitants", "annee", "scores", "priorite",
                "assure", "zone_tri", "nappe", "qpv", "copropriete")


@app.get("/api/batiments")
def batiments():
    """Liste compacte (carte + classements). Le détail s'obtient par /api/batiments/{id}."""
    return [{**{k: b[k] for k in CHAMPS_LISTE},
             "dommages": {"reference": b["dommages"]["reference"], "annuel": b["dommages"]["annuel"]},
             "prevention": {"cout": sum(i["cout"] for i in b["interventions"] if i["ratio_10ans"] >= 0.5),
                            "evite_10ans": sum(i["evite_10ans"] for i in b["interventions"] if i["ratio_10ans"] >= 0.5)}}
            for b in donnees()["batiments"]]


@app.get("/api/batiments/{bid}")
def batiment(bid: str):
    b = donnees()["index"].get(bid)
    if not b:
        raise HTTPException(404, "Bâtiment introuvable")
    return {**b, "commune_nom": donnees()["noms"].get(b["commune"])}


@app.get("/api/synthese")
def api_synthese(commune: str | None = None):
    return synthese(filtrer(commune, scoring.POIDS_DEFAUT))


class BudgetIn(BaseModel):
    budget: float
    commune: str | None = None
    assures_seulement: bool = False


@app.post("/api/budget")
def budget(req: BudgetIn):
    if req.budget < 0:
        raise HTTPException(422, "Le budget doit être positif")
    bats = filtrer(req.commune, scoring.POIDS_DEFAUT)
    if req.assures_seulement:
        bats = [b for b in bats if b["assure"]]
    return optimisation.optimiser(bats, req.budget)


@app.get("/api/vigilance")
def api_vigilance():
    return vigicrues.vigilance(donnees()["epci_geom"])


@app.get("/api/modele")
def api_modele():
    return modele_ml()


@app.get("/api/rapport.pdf")
def api_rapport(commune: str | None = None, budget: float = Query(0, ge=0),
                w_exposition: float = 0.5, w_social: float = 0.25, w_dommages: float = 0.25):
    d = donnees()
    poids = poids_q(w_exposition, w_social, w_dommages)
    tot = sum(poids.values()) or 1
    poids = {k: v / tot for k, v in poids.items()}
    bats = filtrer(commune, poids)
    top = sorted(bats, key=lambda b: -b["priorite"])[:12]
    terr = d["noms"].get(commune, "Communauté d'agglomération Saint Germain Boucles de Seine") if commune else \
        "Communauté d'agglomération Saint Germain Boucles de Seine"
    bud = optimisation.optimiser(bats, budget) if budget > 0 else None
    pdf = rapport.generer(terr, synthese(bats), top, bud, poids, d["noms"], d["meta"]["simule"])
    nom = f"CrueProtect_{(d['noms'].get(commune) or 'agglomeration').replace(' ', '_')}.pdf"
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{nom}"'})


# --------------------------------------------------------------------------- frontend
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{chemin:path}", include_in_schema=False)
    def spa(chemin: str):
        f = DIST / chemin
        return FileResponse(f if chemin and f.is_file() else DIST / "index.html")
