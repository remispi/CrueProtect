"""Moteur de score CrueProtect : règles transparentes, communes aux deux personas.

Pour chaque immeuble on calcule :
  - un score d'exposition (0-100)      : probabilité et gravité d'une inondation ;
  - un score de vulnérabilité sociale  : habitants âgés ou modestes (carreau INSEE 200 m) ;
  - un score d'enjeu économique        : dommages estimés en cas de crue de référence ;
  - un score de priorité               : moyenne pondérée des trois (pondérations réglables) ;
  - les dommages (€) par scénario, le coût annuel moyen attendu, et les interventions recommandées.
Chaque point attribué est accompagné d'une explication en français.
"""
from __future__ import annotations

import hashlib
import math

# --------------------------------------------------------------------------- hypothèses
# Probabilité annuelle des scénarios (Directive inondation / TRI Métropole francilienne)
PROBA = {"frequent": 1 / 30, "moyen": 1 / 100, "extreme": 1 / 1000}
SCENARIOS = ("frequent", "moyen", "extreme")
LIBELLE_ZONE = {
    "frequent": "crue fréquente (période de retour ≈ 10 à 30 ans)",
    "moyen": "crue moyenne (≈ centennale, type 1910)",
    "extreme": "crue extrême (≈ millénale)",
}
# Remontées de nappe : probabilité annuelle d'un épisode touchant les sous-sols
PROBA_NAPPE = {"debordement": 1 / 30, "cave": 1 / 50}
LIBELLE_NAPPE = {
    "debordement": "zone potentiellement sujette aux débordements de nappe",
    "cave": "zone potentiellement sujette aux inondations de cave",
}
ANNEE_PPRI = 2008   # PPRI de la Seine dans les Yvelines (approuvé fin 2007) : sous-sols interdits en zone inondable
TAILLE_MENAGE_DEFAUT = 2.2
POIDS_DEFAUT = {"exposition": 0.5, "social": 0.25, "dommages": 0.25}
PART_PORTEFEUILLE = 0.60  # portefeuille assureur fictif


def assure(bid: str) -> bool:
    """Portefeuille assureur SIMULÉ : tirage déterministe d'environ 60 % des immeubles."""
    return int(hashlib.md5(bid.encode()).hexdigest()[:6], 16) % 100 < PART_PORTEFEUILLE * 100


# --------------------------------------------------------------------------- caractéristiques estimées
def caracteristiques(b: dict) -> dict:
    """Sous-sol et logements en rez-de-chaussée ne sont pas dans les bases ouvertes : estimation par règle."""
    en_zone_ppri = b["zone_tri"] in ("frequent", "moyen")
    recent = (b.get("annee") or 0) >= ANNEE_PPRI
    sous_sol = not (recent and en_zone_ppri)
    niveaux = max(1, b.get("nb_niveau") or 4)
    log_rdc = 0 if (recent and en_zone_ppri) else math.ceil(b["nb_log"] / niveaux)
    emprise = b.get("emprise_m2") or b["nb_log"] * 25
    return {"sous_sol": sous_sol, "log_rdc": log_rdc, "emprise": emprise}


def hauteur_eau(zone: str | None, scenario: str) -> float:
    """Hauteur d'eau indicative (m) : 0,5 m en limite de zone, +0,6 m par scénario plus rare."""
    if zone is None:
        return 0.0
    iz, isc = SCENARIOS.index(zone), SCENARIOS.index(scenario)
    return 0.0 if isc < iz else round(0.5 + 0.6 * (isc - iz), 1)


# --------------------------------------------------------------------------- dommages
def dommages_evenement(b: dict, c: dict, h: float, nappe: bool, mesures: frozenset = frozenset()) -> dict:
    """Dommages (€) d'un événement, par poste. `mesures` = interventions réalisées."""
    d = {"rdc": 0.0, "equipements": 0.0, "sous_sol_infiltration": 0.0, "refoulement": 0.0, "structure": 0.0}
    n = b["nb_log"]
    if h > 0:
        d["rdc"] = c["log_rdc"] * 18_000 * min(1.6, 0.4 + h)                    # remise en état d'un logement
        d["structure"] = c["emprise"] * 80 * min(1.0, h)                          # nettoyage, séchage, parties communes
        if c["sous_sol"] or c["log_rdc"]:
            d["equipements"] = 35_000 + 250 * n                                  # chaufferie, TGBT, ascenseur
        if c["sous_sol"]:
            ss = c["emprise"] * 60 + 400 * n                                      # sous-sol noyé + contenu des caves
            d["sous_sol_infiltration"], d["refoulement"] = 0.7 * ss, 0.3 * ss
    elif nappe and c["sous_sol"]:
        ss = 0.5 * (c["emprise"] * 60 + 400 * n)                                 # eau de nappe : quelques dizaines de cm
        d["sous_sol_infiltration"], d["refoulement"] = 0.7 * ss, 0.3 * ss
        d["equipements"] = 0.3 * (35_000 + 250 * n)
    # effet des interventions
    if "batardeaux" in mesures:
        r = 0.7 if h <= 1.0 else 0.2          # efficaces jusqu'à ≈ 1 m d'eau
        d["rdc"] *= 1 - r
        d["structure"] *= 1 - r / 2
    if "rehaussement" in mesures:
        d["equipements"] *= 0.15
    if "clapets" in mesures:
        d["refoulement"] *= 0.1
    if "cuvelage" in mesures:
        d["sous_sol_infiltration"] *= 0.4
    return d


def bilan_dommages(b: dict, c: dict, mesures: frozenset = frozenset()) -> dict:
    """Dommages par scénario, dommages de référence (crue type 1910) et coût annuel moyen attendu."""
    nappe = b["nappe"] in PROBA_NAPPE
    par_scenario = {}
    for s in SCENARIOS:
        h = hauteur_eau(b["zone_tri"], s)
        par_scenario[s] = sum(dommages_evenement(b, c, h, nappe, mesures).values())
    d_nappe = sum(dommages_evenement(b, c, 0.0, nappe, mesures).values()) if nappe else 0.0
    # coût annuel moyen : somme des probabilités × dommages, en ne comptant que le surcroît de chaque scénario
    eal = 0.0
    if b["zone_tri"]:
        eal = sum(PROBA[s] * par_scenario[s] for s in SCENARIOS)
    if nappe:
        eal += PROBA_NAPPE[b["nappe"]] * d_nappe
    ref = par_scenario["moyen"] if par_scenario["moyen"] > 0 else d_nappe
    return {"par_scenario": par_scenario, "nappe": d_nappe, "reference": ref, "annuel": eal}


# --------------------------------------------------------------------------- interventions
def catalogue(b: dict, c: dict) -> list[dict]:
    n, inond = b["nb_log"], b["zone_tri"] is not None
    eau = inond or b["nappe"] in PROBA_NAPPE
    items = []
    if inond and (c["log_rdc"] or c["emprise"]):
        ouvertures = 2 + math.ceil(n / 15)
        items.append(("batardeaux", "Batardeaux amovibles",
                      f"{ouvertures} barrières anti-crue sur les portes, halls et rampes de parking. "
                      "Efficaces jusqu'à environ 1 m d'eau.", 1_500 * ouvertures))
    if eau and (c["sous_sol"] or c["log_rdc"]):
        items.append(("rehaussement", "Rehaussement des équipements électriques et techniques",
                      "Déplacement du tableau général, de la chaufferie et des commandes d'ascenseur "
                      "au-dessus des plus hautes eaux connues.", 25_000 + 200 * n))
    if eau and c["sous_sol"]:
        items.append(("clapets", "Clapets anti-retour",
                      "Clapets sur les réseaux d'eaux usées et pluviales pour empêcher le refoulement "
                      "des égouts dans les sous-sols.", 2_500 + 30 * n))
        items.append(("cuvelage", "Étanchéification du sous-sol",
                      "Cuvelage et traitement des murs enterrés pour limiter les infiltrations "
                      "(débordement de la Seine et remontée de nappe).", round(c["emprise"] * 150)))
    return [{"id": i, "libelle": l, "description": d, "cout": round(cout, -2)} for i, l, d, cout in items]


def interventions(b: dict, c: dict, base: dict) -> list[dict]:
    out = []
    for it in catalogue(b, c):
        avec = bilan_dommages(b, c, frozenset({it["id"]}))
        evite_ref = base["reference"] - avec["reference"]
        evite_an = base["annuel"] - avec["annuel"]
        if evite_ref <= 0 and evite_an <= 0:
            continue
        out.append({**it,
                    "evite_reference": round(evite_ref, -2),
                    "reduction_pct": round(100 * evite_ref / base["reference"]) if base["reference"] else 0,
                    "evite_10ans": round(10 * evite_an, -2),
                    "ratio_10ans": round(10 * evite_an / it["cout"], 3) if it["cout"] else 0})
    return sorted(out, key=lambda x: -x["ratio_10ans"])


# --------------------------------------------------------------------------- scores
def score_exposition(b: dict, c: dict) -> tuple[float, list[dict]]:
    pts, why = 0.0, []

    def add(p, texte):
        nonlocal pts
        if p:
            pts += p
            why.append({"points": round(p), "texte": texte})

    z = b["zone_tri"]
    add({"frequent": 45, "moyen": 32, "extreme": 15}.get(z, 0),
        f"Situé en zone inondable de {LIBELLE_ZONE[z]} – TRI Seine" if z else "")
    if not z:
        why.append({"points": 0, "texte": "Hors des zones inondables cartographiées par débordement de la Seine"})
    add({"debordement": 15, "cave": 8}.get(b["nappe"], 0),
        f"{LIBELLE_NAPPE.get(b['nappe'], '').capitalize()} (BRGM)")
    d = b.get("dist_seine_m")
    if d is not None:
        add(12 if d < 150 else 8 if d < 400 else 4 if d < 800 else 0,
            f"À {d:,} m de la Seine".replace(",", " "))
    alt = b.get("altitude")
    if alt is not None:
        add(10 if alt <= 29 else 5 if alt <= 32 else 0,
            f"Altitude du sol {alt:.0f} m NGF, proche des plus hautes eaux de 1910 (≈ 29 m)")
    add(round(8 * min(1, b["catnat_inondation"] / 10)),
        f"{b['catnat_inondation']} arrêtés de catastrophe naturelle « inondation » dans la commune")
    if c["sous_sol"] and (z or b["nappe"] in PROBA_NAPPE):
        add(5, "Sous-sol probable (caves, parking, locaux techniques) exposé à l'eau – estimation")
    if c["log_rdc"] and z:
        add(5, f"Environ {c['log_rdc']} logements en rez-de-chaussée – estimation")
    return min(100.0, pts), why


def score_social(b: dict) -> tuple[float, list[dict], float]:
    car = b.get("carreau")
    taille = (car or {}).get("taille_menage") or TAILLE_MENAGE_DEFAUT
    if not car:
        return 30.0, [{"points": 30, "texte": "Pas de données INSEE au carreau : valeur par défaut"}], taille
    pts, why = 0.0, []

    def add(p, texte):
        nonlocal pts
        p = round(p)
        if p:
            pts += p
            why.append({"points": p, "texte": texte})

    add(35 * min(1, car["part_pauvres"] / 30), f"{car['part_pauvres']:.0f} % des ménages sous le seuil de pauvreté")
    add(25 * min(1, car["part_65p"] / 35), f"{car['part_65p']:.0f} % d'habitants de 65 ans ou plus")
    add(10 * min(1, car["part_80p"] / 12), f"{car['part_80p']:.0f} % d'habitants de 80 ans ou plus")
    if car.get("niveau_vie"):
        add(20 * max(0, min(1, (35_000 - car["niveau_vie"]) / 20_000)),
            f"Niveau de vie moyen {car['niveau_vie']:,} € / an".replace(",", " "))
    if b.get("qpv"):
        add(10, f"Quartier prioritaire de la politique de la ville : {b['qpv']}")
    else:
        add(10 * min(1, car["part_log_soc"] / 50), f"{car['part_log_soc']:.0f} % de logements sociaux dans le carreau")
    if not why:
        why.append({"points": 0, "texte": "Population plutôt jeune et aisée dans le carreau INSEE"})
    return min(100.0, pts), why, taille


def score_dommages(ref: float) -> float:
    """Enjeu économique : 100 points pour 1,5 M€ de dommages (échelle racine pour lisser)."""
    return min(100.0, 100 * math.sqrt(ref / 1_500_000))


def priorite(scores: dict, poids: dict | None = None) -> float:
    w = poids or POIDS_DEFAUT
    tot = sum(w.values()) or 1
    return round(sum(scores[k] * w[k] for k in w) / tot, 1)


def evaluer(b: dict) -> dict:
    c = caracteristiques(b)
    expo, why_expo = score_exposition(b, c)
    soc, why_soc, taille = score_social(b)
    base = bilan_dommages(b, c)
    dmg = score_dommages(base["reference"])
    scores = {"exposition": round(expo), "social": round(soc), "dommages": round(dmg)}
    return {
        **b,
        "habitants": round(b["nb_log"] * taille),
        "sous_sol": c["sous_sol"], "log_rdc": c["log_rdc"],
        "assure": assure(b["id"]),
        "scores": scores,
        "priorite": priorite(scores),
        "explications": {"exposition": why_expo, "social": why_soc},
        "dommages": {"reference": round(base["reference"], -2), "annuel": round(base["annuel"]),
                     "par_scenario": {k: round(v, -2) for k, v in base["par_scenario"].items()},
                     "nappe": round(base["nappe"], -2)},
        "interventions": interventions(b, c, base),
    }
