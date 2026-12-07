# Architecture

## Choix techniques

| Besoin | Choix | Pourquoi |
|---|---|---|
| Interface | React 19 + TypeScript strict + Vite | Écosystème mature, typage fort pour un modèle de données riche |
| Style | Tailwind CSS v4, variables CSS (thème clair/sombre, couleur d’accent personnalisable) | Thèmes dynamiques sans recompilation |
| Données | **Dexie (IndexedDB), local-first** | Données personnelles qui restent sur l’appareil, fonctionnement hors ligne, aucune infrastructure à maintenir, réactivité via `useLiveQuery` |
| Mobile | PWA (vite-plugin-pwa) | Installable sur iPhone depuis Safari, hors ligne, sans App Store |
| Graphiques | Recharts | Composants déclaratifs |
| Glisser-déposer | @dnd-kit (souris + tactile) | Fonctionne sur iPhone (appui long) |
| IA | SDK officiel `@anthropic-ai/sdk`, chargé à la demande | Optionnel, n’alourdit pas le démarrage |
| Tests | Vitest + fake-indexeddb | Le moteur métier est testé indépendamment de l’interface |

### Deux modes d’exécution

- **Artefact claude.ai** (`npm run build:artifact`) : une page autonome dans un cadre isolé. `src/lib/host.ts` détecte `window.claude` et donne accès aux capacités de claude.ai (`sample`, `db`, `user`, `mcp`, `downloads`). `src/lib/cloud.ts` recopie la base Dexie dans le stockage privé `data/users/<id>` (tables découpées en morceaux, empreintes, fusion par élément), récupère les données au démarrage *avant* l’affichage et écoute les autres appareils. Si IndexedDB est refusé par le cadre, `db.ts` bascule sur une base en mémoire et la copie en ligne fait foi. Routeur en mémoire (l’adresse de l’artefact n’accepte pas `#/chemin`).
- **Site hébergé / PWA** (`npm run build`) : local-first pur, service worker, clé API et OAuth Google optionnels.

### Pourquoi pas de serveur à soi ?

Une application de vie contient des données très personnelles (journal, finances, humeur). Le local-first garantit que **rien ne quitte l’appareil sans action explicite**. La contrepartie — pas de synchronisation entre appareils, pas de notifications garanties app fermée — est documentée dans la feuille de route avec la solution envisagée (synchronisation chiffrée optionnelle).

## Organisation du code

```
src/
  db/          types.ts (modèle), db.ts (schéma Dexie), actions.ts (TOUTES les écritures), hooks.ts, seed.ts (exemple)
  domain/      logique pure et testée : arbre, progression, temps, chrono, planification, découpage,
               gamification, habitudes, finances, analyses, périodes
  lib/         utilitaires, export/import, Google Agenda, IA, sons/vibrations/notifications, événements
  components/  mise en page, éditeurs (tâche, objectif), sélecteurs, agenda, médias, célébrations, tâches de fond
  pages/       une page par module
  ui/kit.tsx   composants d’interface réutilisables
  test/        tests du moteur
```

Règle : **l’interface ne calcule rien d’important elle-même**. Les calculs vivent dans `domain/` (fonctions pures testées) ; les écritures passent par `db/actions.ts` (historique, XP, cohérence).

## Modèle de données (tables IndexedDB)

| Table | Rôle | Liens |
|---|---|---|
| `goals` | Objectifs à tous les niveaux | `parentId` (arbre), `habitId`, `identityIds[]`, `categoryId`, `evolvedIntoId` |
| `tasks` | Tâches | `goalId`, `projectIds[]` (plusieurs projets), `dependsOn[]` (plusieurs dépendances) |
| `projects` | Projets | `goalId`, jalons, ressources |
| `blocks` | Agenda idéal (prévu) | `taskId`/`goalId`/`habitId`/`categoryId`, `source: local|google`, `fixed` |
| `sessions` | Agenda réel (temps chronométré ou saisi) | `taskId`/`goalId`/`projectId`/`habitId`/`categoryId` |
| `habits`, `habitLogs` | Habitudes et réalisations | `identityIds[]`, `goalId` |
| `identities` | « Je suis quelqu’un qui… » | reliées aux habitudes et objectifs |
| `journal` | Journal, gratitude, rêves, intentions, check-ins humeur/énergie | — |
| `vision`, `visionStatements` | Tableau de vision par année, texte de vision | `fileId` |
| `files` | Photos, notes vocales (Blob) | propriétaire (objectif, vision, projet…) |
| `history` | Toute modification d’objectif (avant/après, raison) | entité |
| `snapshots` | Progression quotidienne de chaque objectif (graphiques) | `goalId` |
| `reviews` | Bilans jour/semaine/mois/année | clé `type:période` |
| `letters` | Lettres au futur moi | date d’ouverture |
| `xp`, `rewards`, `badges` | Gamification | `refId` unique → pas de double gain |
| `contributions` | Versements, retraits, relevés de valeur | `goalId` (objectif financier) |
| `routines`, `routineLogs`, `dayMarks` | Rituels, jours de repos | — |
| `kv` | Réglages, état du chronomètre, divers | — |

## Règles de calcul importantes

- **Temps remonté dans l’arbre** : une session liée à une tâche compte pour l’objectif de la tâche *et tous ses ancêtres* (« Révisions copropriété » compte pour le mois, le trimestre, l’année BTS et la vision).
- **Progression** (`domain/progress.ts`) — méthodes : automatique (moyenne des enfants et tâches), étapes, quantité, durée (minutes chronométrées), habitude (nombre de réalisations), jalons. La progression **finale** est plafonnée à 100 % ; la progression **d’une période** (ex. sport cette semaine) peut dépasser 100 %. Les objectifs abandonnés volontairement ou évolués sont exclus du calcul du parent : **jamais comptés comme un échec**.
- **Prévu vs réel** (`domain/time.ts`) : une activité réelle différente ne remplace jamais une tâche prévue. Prévu « Vinted 2 h » + réel « cuisine 1 h » ⇒ Vinted reste *non réalisé*, cuisine apparaît *non planifiée*.
- **Chronomètre** (`domain/timer.ts`) : état basé sur des horodatages (`segmentStart`, `accumulatedMs`) stocké en base ; fermer l’app ne perd rien. Pomodoro rattrapé correctement après une fermeture.
- **Planification** (`domain/scheduler.ts`) : ordre topologique des dépendances puis score (importance, urgence, échéance, reports) ; ne dépasse jamais `loadFactor` (70 % par défaut) des disponibilités ; marges entre blocs ; préparation d’un événement placée *avant* sa date ; blocs fixes et événements Google respectés ; **rien n’est appliqué sans confirmation**.
- **Semaine imprévue** : garde le fixe et les échéances proches, réduit (version minimale) ou reporte le reste, conserve les habitudes essentielles.
- **Gamification** : XP par tâche, temps (plafonné par jour pour ne pas récompenser le surmenage), habitudes, journal, bilans, repos ; série avec un joker par semaine ; un jour de repos déclaré compte comme actif ; bonus de reprise après ≥ 3 jours d’absence.
- **Finances** : on distingue toujours *investi* (certain), *valeur relevée* (réelle) et *projection* (hypothèse). Un premier relevé de valeur sans versement antérieur est compté comme capital de départ.

## Sécurité et confidentialité

- Données uniquement en IndexedDB local ; `navigator.storage.persist()` est demandé pour éviter l’éviction.
- Export complet JSON (avec photos), restauration (remplacer/fusionner), effacement total.
- Clé API Anthropic : stockée localement, **exclue des exports**, envoyée uniquement à l’API Anthropic lors d’une question.
- Jeton Google : courte durée, en `sessionStorage`, jamais de mot de passe.
- Code de verrouillage : haché (PBKDF2-SHA-256, 150 000 itérations, sel aléatoire). Il protège l’écran ; il ne chiffre pas la base (voir feuille de route).
