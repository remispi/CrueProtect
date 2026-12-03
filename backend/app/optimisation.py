"""Simulateur de budget : sélectionne les interventions qui évitent le plus de dommages par euro investi.

Algorithme glouton (sac à dos) : on trie toutes les interventions possibles par
« dommages évités sur 10 ans / coût » décroissant et on les retient tant que le budget le permet.
Les interventions d'un même immeuble visent des postes de dommages distincts : leurs gains s'additionnent.
"""
from __future__ import annotations


def optimiser(batiments: list[dict], budget: float) -> dict:
    candidats = [(b, it) for b in batiments for it in b["interventions"] if it["evite_10ans"] > 0]
    candidats.sort(key=lambda t: -t[1]["ratio_10ans"])
    reste, retenues = budget, []
    for b, it in candidats:
        if it["cout"] <= reste:
            reste -= it["cout"]
            retenues.append({"batiment_id": b["id"], "adresse": b["adresse"], "commune": b["commune"],
                             "priorite": b["priorite"], **{k: it[k] for k in (
                                 "id", "libelle", "cout", "evite_10ans", "evite_reference", "ratio_10ans")}})
    cout = sum(r["cout"] for r in retenues)
    evite = sum(r["evite_10ans"] for r in retenues)
    return {
        "budget": budget,
        "cout_total": cout,
        "reste": budget - cout,
        "evite_10ans": evite,
        "evite_reference": sum(r["evite_reference"] for r in retenues),
        "ratio": round(evite / cout, 2) if cout else 0,
        "nb_interventions": len(retenues),
        "batiments": sorted({r["batiment_id"] for r in retenues}),
        "interventions": retenues,
    }
