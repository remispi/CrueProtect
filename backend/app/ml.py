"""Modèle ML simple et explicable : une forêt aléatoire réapprend le score de priorité
à partir des variables brutes, puis on affiche l'importance de chaque variable.

Les étiquettes viennent des règles (pas de sinistres réels disponibles en open data) :
le modèle sert surtout à vérifier quelles variables pèsent réellement dans le classement.
"""
from __future__ import annotations

import numpy as np

VARIABLES = {
    "zone_tri": "Zone inondable (TRI)",
    "nappe": "Remontée de nappe",
    "dist_seine_m": "Distance à la Seine",
    "altitude": "Altitude du sol",
    "catnat_inondation": "Arrêtés CatNat",
    "annee": "Année de construction",
    "nb_log": "Nombre de logements",
    "part_pauvres": "Ménages pauvres (INSEE)",
    "part_65p": "Habitants de 65 ans et + (INSEE)",
    "niveau_vie": "Niveau de vie (INSEE)",
}


def _row(b):
    car = b.get("carreau") or {}
    return [
        {"frequent": 3, "moyen": 2, "extreme": 1}.get(b["zone_tri"], 0),
        {"debordement": 2, "cave": 1}.get(b["nappe"], 0),
        b.get("dist_seine_m") if b.get("dist_seine_m") is not None else 3000,
        b.get("altitude") if b.get("altitude") is not None else 40,
        b["catnat_inondation"],
        b.get("annee") or 1970,
        b["nb_log"],
        car.get("part_pauvres", 10),
        car.get("part_65p", 20),
        car.get("niveau_vie") or 28000,
    ]


def entrainer(batiments: list[dict]) -> dict:
    # Import différé : scikit-learn pèse plus de la moitié du démarrage et seul /api/modele s'en sert.
    from sklearn.ensemble import RandomForestRegressor
    from sklearn.model_selection import cross_val_score

    X = np.array([_row(b) for b in batiments], dtype=float)
    y = np.array([b["priorite"] for b in batiments])
    rf = RandomForestRegressor(n_estimators=200, max_depth=8, random_state=0, n_jobs=-1)
    r2 = cross_val_score(rf, X, y, cv=5, scoring="r2").mean() if len(y) >= 25 else None
    rf.fit(X, y)
    imp = sorted(zip(VARIABLES.values(), rf.feature_importances_), key=lambda t: -t[1])
    return {
        "modele": "Forêt aléatoire (200 arbres) entraînée sur les scores issus des règles",
        "r2_validation_croisee": round(float(r2), 3) if r2 is not None else None,
        "importances": [{"variable": v, "importance": round(float(i), 3)} for v, i in imp],
        "nb_batiments": len(y),
    }
