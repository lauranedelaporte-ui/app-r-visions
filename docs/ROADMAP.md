# Feuille de route

Légende : ✅ fait et testé · 🟡 partiel · ⏳ à faire

## Phase 1 — Socle ✅
- ✅ Modèle de données complet et relations (IndexedDB local-first)
- ✅ Arborescence d’objectifs vision → jour → tâches, glisser-déposer sans casser l’arbre
- ✅ Tâches multi-projets, multi-dépendances (détection des cycles), flexibilité, version minimale
- ✅ Statuts d’objectifs (actif, pause, évolué, abandonné volontairement, accompli) + historique complet avec raison
- ✅ Moteur de progression (6 méthodes), plafonds et périodes, temps remonté dans l’arbre — **tests**

## Phase 2 — Agenda & temps ✅
- ✅ Agenda idéal / réel, côte à côte, jour / semaine / mois / comparaison / carte thermique, glisser-déposer
- ✅ Chronomètre libre et Pomodoro, horodaté (survit à la fermeture), lien tâche/objectif, ajout/modification manuelle, export CSV/JSON — **tests**
- ✅ Règle « une activité réelle ne remplace jamais une tâche prévue » — **tests**

## Phase 3 — Planification intelligente ✅
- ✅ « Planifier pour moi » : dépendances, priorités, échéances, préparation avant un événement, marges, plafond de charge, blocs fixes respectés, confirmation obligatoire — **tests**
- ✅ Détection de conflits, mode « Semaine imprévue » — **tests**
- ✅ Propositions automatiques d’objectifs enfants (trimestre/mois/semaine) et répartition de tâches jusqu’à une échéance (ex. 8 chapitres en 10 jours), à accepter / refuser / modifier — **tests**
- ⏳ Re-planification automatique continue (proposée chaque soir à partir du réel)

## Phase 4 — Gamification ✅
- ✅ XP, niveaux, titres, séries avec joker, repos récompensé, bonus de reprise, badges, missions jour/semaine/mois, récompenses personnelles, confettis/sons
- ⏳ Animations de mascotte, sons personnalisables

## Phase 5 — Vision & motivation ✅
- ✅ « Ma vie idéale » par année, tableau (images/citations/affirmations), domaines de vie, diaporama, comparaison entre années
- ✅ « Mon pourquoi » par objectif (8 questions, photos, citation, notes vocales) et bouton « J’ai du mal à commencer »

## Phase 6 — Développement personnel ✅
- ✅ Journal, gratitude, rêves, introspection, intentions, humeur & énergie, respiration guidée, méditation, routines, rituel guidé matin/soir
- ✅ Habitudes (nombre/minutes, séries, repos neutre) et identités reliées aux habitudes et objectifs

## Phase 7 — Statistiques, bilans, archives ✅
- ✅ Statistiques complètes, bilans jour/semaine/mois/année avec report en un clic
- ✅ Chronologie, archives par statut, lettres au futur moi, versions de la vision

## Phase 8 — Finances ✅
- ✅ Versements/retraits/relevés, investi vs valeur, simulateur multi-scénarios avec avertissements
- ⏳ Import de relevés bancaires (CSV) ; lien éventuel avec un agrégateur

## Phase 10 — Artefact claude.ai ✅
- ✅ Build un seul fichier (`npm run build:artifact`), publié comme artefact claude.ai
- ✅ Assistant : Claude via le compte claude.ai, sans clé API
- ✅ Sauvegarde en ligne privée et synchronisation multi-appareils (fusion par élément en cas de conflit), repli en mémoire si le cadre bloque IndexedDB
- ✅ Google Agenda via le connecteur claude.ai (import, envoi, suppression) ; rappels récurrents créés dans Google Agenda
- ✅ Rapport privé lisible par Claude dans les conversations
- ✅ Fenêtres de confirmation intégrées (remplacent `confirm()` / `prompt()`)
- ✅ Vérifié dans un cadre isolé simulé (avec et sans stockage local, nouvel appareil, envoi des modifications)

## Phase 9 — Intégrations 🟡
- ✅ Google Agenda (import, envoi sur clic) — nécessite un Client ID (voir INTEGRATIONS.md)
- ✅ Assistant local + export pour Claude + discussion optionnelle via l’API
- ✅ Liens profonds pour Raccourcis iOS
- ✅ PWA installable, hors ligne
- ⏳ Export `.ics` de l’agenda idéal (Apple Calendrier)
- ✅ Rappels garantis app fermée via des événements récurrents Google Agenda
- ⏳ Notifications Web Push propres à l’app : serveur (VAPID) + tâche planifiée
- ✅ Synchronisation multi-appareils dans l’artefact claude.ai
- ⏳ Synchronisation pour la version hébergée hors claude.ai (backend optionnel, chiffrement de bout en bout)
- ⏳ Chiffrement local de la base (clé dérivée du code de verrouillage)
- ⏳ App iOS native (Live Activity pour le chrono sur l’écran verrouillé, widgets, Apple Watch)
- ⏳ Pass Apple Wallet (niveau/série) — nécessite compte Apple Developer + serveur de signature

## Vérifications effectuées
- `npm test` : tests du moteur métier (arbre, progression, temps, chrono, planification, découpage, gamification, habitudes, finances, projets)
- `npm run build` : TypeScript strict sans erreur
- Parcours vérifiés dans Chromium (émulation iPhone 13 et bureau) : onboarding, toutes les pages, ajout/complétion de tâche, chronomètre, habitude, planification, récompense, export — sans erreur console

## Limites connues
- Hors claude.ai, les données ne se synchronisent pas entre appareils : utiliser export/restauration (dans l’artefact, c’est automatique).
- Safari peut effacer les données d’un site non installé et inutilisé pendant longtemps : installer l’app et faire des sauvegardes régulières.
- Le glisser-déposer de l’arbre d’objectifs utilise le glisser-déposer natif (bureau) ; sur iPhone, déplacer un objectif se fait via « Modifier › Contribue à (objectif parent) ».
