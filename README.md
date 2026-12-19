# Life OS

Application personnelle de pilotage de vie : **vision → objectifs → projets → tâches → agenda → temps réel → progression**, avec développement personnel, gamification bienveillante et assistant optionnel.

> « Chaque petite action contribue à construire la personne que je souhaite devenir. »

- **Dans claude.ai (artefact)** : Claude intégré sans clé API, sauvegarde en ligne privée synchronisée entre tes appareils, Google Agenda via ton connecteur claude.ai. Voir [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md#0-utiliser-life-os-dans-claudeai-recommandé).
- **Ou 100 % local** (site hébergé) : toutes les données restent dans le navigateur (IndexedDB). Aucun compte, aucun serveur.
- **Installable sur iPhone** (PWA) : Safari › Partager › *Sur l’écran d’accueil*. Fonctionne hors ligne.
- **Rien n’est inventé** : statistiques, analyses et rapports sont calculés uniquement à partir de ce que tu as saisi ou chronométré.

## Démarrer

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests du moteur métier (Vitest)
npm run build      # vérification TypeScript + build de production dans dist/
npm run preview    # sert le build de production
npm run build:artifact  # version artefact claude.ai : un seul fichier dist-artifact/index.html
```

Au premier lancement, choisis « exemple complet » (arborescence BTS immobilier, patrimoine, habitudes, 10 jours d’historique — supprimable en un clic dans Réglages › Données) ou « partir de zéro ».

### Mettre l’app sur ton iPhone

L’app doit être servie en **HTTPS** pour être installable (et pour les notifications, le micro, Google). Le dossier `dist/` est un site statique : il peut être déposé tel quel sur n’importe quel hébergeur statique (Netlify, Vercel, GitHub Pages, Cloudflare Pages…). Ensuite, dans Safari : Partager › *Sur l’écran d’accueil*. Voir [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).

## Ce que contient l’app

| Module | Où | Fonctionnalités |
|---|---|---|
| Accueil | `/` | 3 priorités, tâches du jour, prévu vs réel, boussole (« pourquoi »), chrono, niveau, missions, objectifs de la semaine/mois, mode reprise après une absence |
| Rituel | `/rituel` | Matin (humeur/énergie, intention, 3 priorités, pourquoi) et soir (réel, gratitudes, victoire, priorités de demain) — 3 à 5 min |
| Objectifs | `/objectifs` | Arbre « poupées russes » vision → 10 ans → 5 ans → année → trimestre → mois → semaine → jour → tâches ; glisser-déposer ; propositions automatiques à accepter/refuser ; 6 méthodes de progression ; statuts (actif, pause, évolué, abandonné volontairement, accompli) ; « Mon pourquoi » (texte, photos, citation, notes vocales) ; historique |
| Projets | `/projets` | Liste, kanban (glisser-déposer), arborescence, timeline ; jalons, ressources, notes ; tâches multi-projets |
| Agenda | `/agenda` | Idéal / réel / côte à côte ; jour, semaine, mois, comparaison, carte thermique ; glisser-déposer ; « Planifier pour moi » (marges, jamais 100 %) ; « Semaine imprévue » ; Google Agenda |
| Chronomètre | `/chrono` | Libre ou Pomodoro, basé sur des horodatages (survit à la fermeture), lié tâche/objectif/catégorie, historique éditable, ajout manuel, export CSV/JSON |
| Habitudes | `/habitudes` | Quotidiennes/hebdo/mensuelles, en nombre ou en minutes, séries (repos neutre), version minimale, identités reliées |
| Statistiques | `/stats` | Temps par jour/catégorie/grand objectif/projet, prévu vs réel, équilibre travail/perso, habitudes, humeur, carte annuelle |
| Bilans | `/bilans` | Jour, semaine, mois, année : faits calculés + questions ; report en un clic de ce qui n’a pas été fait |
| Intérieur | `/interieur` | Journal, gratitude, rêves, question du jour, humeur & énergie, respiration guidée, méditation, routines matin/soir |
| Vision | `/vision` | « Ma vie idéale » : texte de vision par année, tableau (images, citations, affirmations) par domaine de vie, diaporama plein écran, comparaison entre années |
| Évolution | `/evolution` | Chronologie de tous les changements, archives par statut, lettres à mon futur moi (scellées jusqu’à une date) |
| Finances | `/finances` | Versements, retraits, relevés de valeur ; investi vs valeur ; simulateur 5/10/20/30 ans (scénarios 2/5/7 %) clairement présenté comme hypothèse |
| Signaux d’actualité | `/signaux` | **Paper trading uniquement** : collecte (RSS, GDELT, NewsAPI, Bluesky, Mastodon, calendrier économique, saisie/CSV), score 0-100 + phrase (actif, sentiment, importance, fiabilité, fraîcheur), étude d’événements à 1 min / 5 min / 1 h / 24 h frais compris (grappes dédoublonnées, correction des tests multiples, stabilité), stratégie active seulement si avantage prouvé, ordres virtuels avec stop-loss et taille limitée, journal, alertes, garde-fous (source unique, fausses infos, pump and dump) |
| Progression | `/progression` | XP, niveaux, séries avec joker, badges, missions jour/semaine/mois, boutique de récompenses personnelles |
| Assistant | `/assistant` | Observations locales, analyse détaillée d’un objectif (« qu’ai-je révisé ? »), export Markdown pour Claude, discussion optionnelle avec Claude (clé API) |
| Réglages | `/reglages` | Profil, thème, disponibilités, Pomodoro, rappels, catégories, Google Agenda, clé IA, sauvegarde/restauration/effacement, code de verrouillage |
| Raccourcis | `/go` | Liens profonds pour Raccourcis iOS (démarrer/arrêter le chrono) |

Documentation détaillée :

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — choix techniques, modèle de données, règles de calcul
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) — ce qu’il faut exactement pour Google Agenda, Claude, iPhone, Raccourcis, notifications, Wallet
- [docs/ROADMAP.md](docs/ROADMAP.md) — ce qui est terminé, ce qui reste à faire
