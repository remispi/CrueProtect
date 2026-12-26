<p align="center"><img src="docs/logo.jpg" alt="CrueProtect" width="260"></p>

# CrueProtect

**Prévenir les inondations dans les logements collectifs de la Communauté d'agglomération Saint Germain Boucles de Seine (CASGBS).**

MVP réalisé pour le hackathon Omnes Education × GEOMINNOV : *comment accompagner les usagers et acteurs des logements collectifs d'Île-de-France à mieux prévenir les risques climatiques et à s'y adapter, avec des outils d'IA technique ?*

> **La prévention coûte moins cher que la réparation.** Collectivité et assureur partagent le même score de risque inondation et la même estimation des dommages en euros : l'assureur cofinance les travaux prioritaires, car ils réduisent ses sinistres futurs.

## Ce que fait l'application

| Écran | Contenu |
|---|---|
| **Carte** (accueil) | Carte Leaflet plein écran des 19 communes, contour de l'agglomération, zones inondables TRI de la Seine, 2 504 immeubles collectifs colorés selon leur score de priorité (vert → rouge). Barre supérieure : sélecteur de commune, rôle *Collectivité / Assureur*, badge Vigicrues en temps réel. Un clic sur une commune affiche sa synthèse. |
| **Fiche bâtiment** | Scores d'exposition, de vulnérabilité sociale et de priorité, avec le détail « Pourquoi ce score ? » point par point, dommages par scénario de crue, interventions recommandées (coût, réduction des dommages, rentabilité sur 10 ans). |
| **Espace collectivité** | Liste classée des immeubles prioritaires (recherche, export CSV), pondérations réglables, tableau comparatif des communes (triable), simulateur de budget avec mise en évidence sur la carte, **note PDF d'une page pour les élus**. |
| **Espace assureur** | Portefeuille (fictif) : exposition totale en €, sinistres annuels attendus par commune, immeubles aux sinistres attendus les plus élevés, simulation de **cofinancement prévention** (contribution comparée aux sinistres évités sur 10 ans). |
| **Alertes** | Quand Vigicrues signale une vigilance (réelle ou simulée depuis le badge), un bandeau indique par exemple « Vigilance crue jaune : 66 bâtiments prioritaires dans 7 communes » et ces immeubles sont entourés sur la carte. |

## Lancer l'application

Prérequis : Python 3.11+ et Node.js 20+.

**Sous Windows, double-cliquez sur [`CrueProtect.bat`](CrueProtect.bat)** : au premier lancement il crée l'environnement Python et compile l'interface (quelques minutes, bien moins si [uv](https://docs.astral.sh/uv/) est installé), puis il démarre le serveur et ouvre http://localhost:8000 dans le navigateur. Fermez la fenêtre pour arrêter. Variables facultatives : `PORT` (autre port), `NOBROWSER=1` (ne pas ouvrir le navigateur).

Installation manuelle (toutes plateformes) :

```powershell
# 1. Backend Python
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements.txt      # Linux/macOS : .venv/bin/pip

# 2. Frontend (compilé, puis servi par FastAPI)
cd frontend
npm install
npm run build
cd ..

# 3. Démarrer (http://localhost:8000)
.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --port 8000
```

Le jeu de données déjà construit est versionné dans `data/`. Pour le reconstruire depuis les API publiques (≈ 5 minutes, la BDNB ouverte limite à 10 lignes par requête) :

```powershell
cd backend
..\.venv\Scripts\python -m pipeline.build_dataset            # données réelles
..\.venv\Scripts\python -m pipeline.build_dataset --simule   # force le jeu simulé de repli
```

Développement du frontend avec rechargement à chaud : `cd frontend && npm run dev` (port 5173, les appels `/api` sont relayés vers le port 8000).

### Intégration dans le site d'un partenaire (iframe)

L'application est autonome (une seule origine, chemins relatifs, aucune connexion) et s'intègre telle quelle :

```html
<iframe src="https://<hôte>/?commune=78146&role=assureur" style="width:100%;height:700px;border:0"></iframe>
```

Paramètres d'URL optionnels : `commune` (code INSEE) et `role` (`assureur`). Voir [exemple-iframe.html](exemple-iframe.html).

## Données : ce qui est réel, ce qui est estimé

| Donnée | Source | Statut |
|---|---|---|
| Communes, codes INSEE, contours | [geo.api.gouv.fr](https://geo.api.gouv.fr) à partir du SIREN de l'EPCI `200058519` | **Réel** |
| Immeubles collectifs (≥ 10 logements) : adresse, nombre de logements, année, niveaux, emprise, altitude, copropriété, QPV | [BDNB](https://bdnb.io) (CSTB), API ouverte | **Réel** |
| Zones inondables par débordement (scénarios fréquent, moyen, extrême) | Géorisques, TRI Métropole francilienne (WFS) | **Réel** |
| Remontées de nappe | Géorisques / BRGM (WMS échantillonné) | **Réel** |
| Arrêtés de catastrophe naturelle « inondation » | Géorisques, base GASPAR | **Réel** |
| Revenus, pauvreté, âge, logements sociaux au carreau de 200 m | INSEE Filosofi 2019 via la Géoplateforme IGN (WFS) | **Réel** |
| Tracé de la Seine | IGN BD TOPO (WFS) | **Réel** |
| Fond de carte | IGN Plan (Géoplateforme) | **Réel** |
| Vigilance crues et hauteur de la Seine à Chatou | Vigicrues + Hub'Eau, temps réel | **Réel** (alerte simulable pour la démo) |
| Présence de sous-sol, nombre de logements en rez-de-chaussée | Règle : année de construction × zone PPRI | **Estimé** |
| Portefeuille de l'assureur | ≈ 60 % des immeubles tirés au hasard | **Simulé** |
| Coûts des dommages et des interventions | Barèmes simplifiés (ci-dessous) | **Hypothèses** |

Si la BDNB est inaccessible, le pipeline bascule sur un jeu d'environ 160 immeubles **simulés** placés sur de vraies adresses (API Adresse), avec davantage d'immeubles dans les communes riveraines de la Seine ; l'interface affiche alors un badge rouge « Données simulées ». Les données simulées ne sont jamais présentées comme réelles : le bouton ⓘ liste la provenance de chaque source.

## Le modèle de score (Python, `backend/app/scoring.py`)

Un moteur à base de **règles transparentes**, commun aux deux personas ; chaque point attribué est accompagné d'une phrase d'explication affichée dans la fiche.

- **Exposition (0-100)** : zone inondable TRI (45 pts crue fréquente, 32 crue moyenne type 1910, 15 crue extrême) ; remontée de nappe (15 débordement, 8 cave) ; distance à la Seine (≤ 12) ; altitude du sol par rapport aux plus hautes eaux de 1910 (≤ 10) ; arrêtés CatNat de la commune (≤ 8) ; sous-sol et logements en rez-de-chaussée exposés (5 + 5).
- **Vulnérabilité sociale (0-100)**, au carreau INSEE de 200 m : ménages pauvres (35), 65 ans et plus (25), 80 ans et plus (10), niveau de vie (20), logement social ou quartier prioritaire (10).
- **Enjeu économique (0-100)** : racine des dommages de référence, 100 points pour 1,5 M€.
- **Priorité** : moyenne pondérée des trois, pondérations réglables dans l'interface (50 / 25 / 25 par défaut).
- **Dommages (€)** par scénario, selon une hauteur d'eau indicative (0,5 m en limite de zone, +0,6 m par scénario plus rare) : logements en rez-de-chaussée (18 k€ × facteur de hauteur), équipements techniques (35 k€ + 250 €/logement), sous-sol (60 €/m² + 400 €/logement, dont 30 % de refoulement des réseaux), parties communes (80 €/m²). **Coût annuel moyen** = Σ probabilité × dommages (1/30, 1/100, 1/1000 ; nappe 1/30 ou 1/50).
- **Interventions** : batardeaux (efficaces jusqu'à ≈ 1 m d'eau), rehaussement des équipements électriques (−85 %), clapets anti-retour (−90 % du refoulement), étanchéification du sous-sol (−60 % des infiltrations). Leur gain est calculé en relançant le modèle de dommages avec la mesure.
- **Simulateur de budget** (`optimisation.py`) : algorithme glouton qui retient les interventions évitant le plus de dommages sur 10 ans par euro investi.
- **Contrôle ML** (`ml.py`) : une forêt aléatoire réapprend le score de priorité à partir des variables brutes (R² ≈ 0,96 en validation croisée) et affiche l'importance de chaque variable (bouton ⓘ). Sans historique de sinistres en open data, elle sert à vérifier ce qui pèse réellement dans le classement, pas à remplacer les règles.

## Scénario de démonstration (≈ 3 minutes)

1. **L'alerte arrive.** Ouvrir http://localhost:8000. Cliquer sur le badge Vigicrues (en haut à droite) : la vigilance réelle des tronçons du territoire et la hauteur de la Seine à Chatou s'affichent. Choisir *Simuler une alerte → jaune*.
2. **La carte met en évidence les bâtiments à risque.** Le bandeau annonce « Vigilance crue jaune (simulation) : 66 bâtiments prioritaires dans 7 communes » et ces immeubles sont entourés en violet. *Voir la liste* les classe avec le nombre d'habitants à prévenir.
3. **Frédéric filtre sur sa commune.** Sélecteur « Le Pecq » : la carte zoome, les listes se filtrent (19 bâtiments prioritaires en alerte). Ouvrir le premier immeuble (34 rue du Président Wilson) : priorité 80/100, « pourquoi ce score », 2,6 M€ de dommages en crue type 1910, batardeaux pour 30 k€ évitant 271 k€ sur 10 ans.
4. **Il lance le simulateur de budget.** Onglet *Simulateur de budget*, 500 k€ : 63 interventions sur 38 immeubles, 1,2 M€ de dommages évités sur 10 ans (× 2,4), 4,7 M€ en cas de crue type 1910. Les immeubles retenus sont entourés sur la carte. *Télécharger la note PDF pour les élus*.
5. **Il passe à la vue assureur des mêmes bâtiments.** Rôle *Assureur* : 9,1 M€ d'exposition du portefeuille au Pecq, 234 k€ de sinistres attendus par an. Onglet *Cofinancement prévention*, 500 k€ de travaux, 40 % cofinancés : pour 200 k€ versés, l'assureur évite ≈ 697 k€ de sinistres en 10 ans. **La prévention coûte moins cher que la réparation.**

## Architecture

```
backend/
  pipeline/build_dataset.py   récupération et croisement des sources -> data/
  app/main.py                 API FastAPI + service du frontend compilé
  app/scoring.py              règles de score, dommages, interventions
  app/optimisation.py         simulateur de budget
  app/ml.py                   forêt aléatoire et importance des variables
  app/vigicrues.py            vigilance temps réel (Vigicrues, Hub'Eau)
  app/rapport.py              note PDF d'une page
data/                         GeoJSON + JSON du territoire (aucune base à installer)
frontend/                     React + TypeScript + Leaflet (Vite)
```

Principaux points d'API : `GET /api/batiments`, `GET /api/batiments/{id}`, `POST /api/budget`, `GET /api/vigilance`, `GET /api/rapport.pdf`, `GET /api/modele`. Documentation interactive : http://localhost:8000/docs.

## Limites connues

- Les hauteurs d'eau sont indicatives : le croisement se fait au centroïde de l'immeuble, sans modèle hydraulique.
- Sous-sols et logements en rez-de-chaussée sont estimés par règle ; un relevé terrain ou les fichiers fonciers les préciseraient.
- Seuls les immeubles d'au moins 10 logements sont retenus (Aigremont n'en compte aucun dans la BDNB).
- Les barèmes de coûts sont des ordres de grandeur à calibrer avec les données de sinistralité d'un assureur.

## Prochaines étapes

- **Canicules** : îlots de chaleur (température de surface, végétation), confort d'été des logements (DPE, matériaux, exposition), population âgée isolée.
- **Retrait-gonflement des argiles** : aléa déjà présent dans la BDNB et sur Géorisques, à combiner à l'année de construction et au type de fondations.
- Calibrer les dommages sur l'historique de sinistres d'un assureur partenaire et remplacer les étiquettes issues des règles par des sinistres réels pour le modèle de ML.
- Hauteurs d'eau réelles (cartes TRI par classes de hauteur, plus hautes eaux connues) et emprises de bâtiments plutôt que centroïdes.
- Comptes partagés entre mairie, agglomération, bailleurs et syndics pour suivre l'avancement des travaux.
