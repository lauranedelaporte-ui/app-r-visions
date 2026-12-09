# Intégrations : ce qu’il faut exactement

## 0. Utiliser Life OS dans claude.ai (recommandé)

Life OS est publié comme **artefact claude.ai** (build `npm run build:artifact` → un seul fichier `dist-artifact/index.html`). Dans ce mode, l’app s’appuie sur ton compte claude.ai, sans aucune configuration technique :

| Besoin | Dans l’artefact | Hors claude.ai (site hébergé) |
|---|---|---|
| Assistant IA | **Claude via ton compte** (capacité `sample`) : aucune clé. claude.ai te demande l’autorisation à la première question ; l’usage compte dans ton forfait claude.ai | Clé API Anthropic |
| Données | Copie locale **+ sauvegarde en ligne privée** (capacité `db`, sous-arbre `data/users/<ton id>`), synchronisée entre tous tes appareils connectés à ton compte | Uniquement sur l’appareil |
| Google Agenda | **Ton connecteur Google Calendar de claude.ai** (capacité `mcp`) : aucun Client ID | Client ID OAuth (section 2) |
| Rappels app fermée | Bouton « Créer ces rappels dans Google Agenda » : 3 événements récurrents avec notification | Idem, ou notifications web (app installée) |
| Exports | Capacité `downloads` (claude.ai confirme l’enregistrement) et boutons « Copier » | Téléchargement direct |
| Relier tes conversations | Assistant › « Enregistrer le rapport pour Claude » : document privé `lifeos/claude-report` que Claude peut lire quand tu le lui demandes dans une conversation | Copier/coller le rapport |

Ce qui ne fonctionne pas dans l’artefact (le cadre de claude.ai l’interdit) : notifications web, micro (notes vocales masquées), installation hors ligne (service worker), raccourcis iOS `/go`. Les confirmations utilisent des fenêtres intégrées.

Confidentialité : la sauvegarde en ligne est dans ton sous-arbre personnel, illisible par toute autre personne même si tu partages le lien de l’artefact. Le rapport pour Claude n’est lisible que par le propriétaire de l’artefact. La clé API éventuelle n’est jamais envoyée en ligne.

Synchronisation : chaque table est découpée en morceaux et comparée par empreinte ; seul ce qui a changé est envoyé (2 s après une modification, et à la fermeture). Si la même table a changé sur deux appareils hors ligne, les éléments sont fusionnés par identifiant (la version de l’appareil qui synchronise l’emporte pour un même élément ; un élément supprimé d’un côté peut réapparaître).

Protection contre l’écrasement : chaque appareil note les éléments qu’il a **vraiment supprimés** (« pierres tombales », gardées 60 jours). Un élément présent en ligne mais absent de l’appareil sans y avoir été supprimé (base locale vidée par le navigateur, appareil resté hors ligne…) est récupéré, jamais effacé de la sauvegarde. Si une table a perdu des lignes depuis la dernière synchro, l’appareil relit l’en-ligne avant d’envoyer.

## 1. Héberger l’app (prérequis pour l’iPhone)

L’app est un site statique (`npm run build` → dossier `dist/`). Pour l’installer sur iPhone, utiliser Google Agenda, le micro ou les notifications, elle doit être servie en **HTTPS**.

Options gratuites : Netlify (glisser le dossier `dist/`), Cloudflare Pages, Vercel, GitHub Pages. Aucune variable d’environnement n’est nécessaire.

> Les données ne sont **pas** sur l’hébergeur : elles restent dans le navigateur de chaque appareil. L’hébergeur ne sert que les fichiers de l’application.

### Installer sur iPhone
1. Ouvrir l’adresse dans **Safari**.
2. Partager › **Sur l’écran d’accueil**.
3. Ouvrir Life OS depuis l’icône (mode plein écran, hors ligne).

⚠️ Les données d’une app installée sont distinctes de celles de Safari : faire une sauvegarde (Réglages › Données) avant de changer de mode ou d’appareil.

## 2. Google Agenda

**Ce qui fonctionne** : import des événements des agendas choisis (ils deviennent des blocs fixes respectés par la planification), envoi d’un bloc vers Google sur clic explicite, suppression du bloc Google correspondant.

**Ce qu’il te faut** : un *Client ID OAuth* Google (gratuit, ~10 minutes).

1. Aller sur <https://console.cloud.google.com/> et créer un projet (ex. « Life OS »).
2. *API et services › Bibliothèque* : activer **Google Calendar API**.
3. *API et services › Écran de consentement OAuth* : type **Externe**, renseigner le nom de l’app et ton e-mail ; dans *Utilisateurs test*, ajouter ton adresse Gmail (l’app peut rester en mode « test » pour un usage personnel).
4. Champs d’application (scopes) : `.../auth/calendar.readonly` et `.../auth/calendar.events`.
5. *Identifiants › Créer des identifiants › ID client OAuth* : type **Application Web**.
   - *Origines JavaScript autorisées* : l’adresse exacte de ton app (ex. `https://mon-life-os.netlify.app`, et `http://localhost:5173` pour le développement). L’origine attendue est affichée dans Réglages › Google Agenda.
   - Aucune URI de redirection n’est nécessaire.
6. Copier le Client ID (`xxxx.apps.googleusercontent.com`) dans **Réglages › Google Agenda**, cliquer « Connecter », choisir les agendas à importer.
7. Dans l’Agenda, bouton **Google** pour synchroniser la période affichée.

Limites : le jeton d’accès dure ~1 h (reconnexion en un clic, aucun mot de passe stocké). Pas de synchronisation en arrière-plan sans serveur. Les événements « journée entière » ne sont pas importés comme blocs.

### Ce qui va dans Google Agenda, et ce qui n'y va pas

Google Agenda est **lu** par Life OS. Les tâches et créneaux ajoutés depuis Life OS (ou par un assistant qui l'aide) restent **dans Life OS seulement**, pour ne pas surcharger Google Agenda. Un bloc n'est envoyé vers Google que si on appuie soi-même sur « Envoyer vers Google Agenda » dans sa fiche.

Les créneaux qui se répètent (respiration, souplesse, repas de la semaine…) sont rangés dans la clé `recurringBlocks` : l'app en crée les occurrences 8 semaines à l'avance, comme des blocs normaux (déplaçables, à cocher, supprimables un par un).

## 3. Apple Calendrier

Il n’existe pas d’API web pour iCloud Calendrier. Solutions :
- **Recommandé aujourd’hui** : ajouter ton compte Google dans Réglages iOS › Calendrier › Comptes : les blocs envoyés vers Google apparaissent dans l’app Calendrier de l’iPhone.
- Prévu (feuille de route) : export `.ics` de l’agenda idéal (abonnement ou import ponctuel). Une synchronisation CalDAV bidirectionnelle nécessiterait un serveur et un mot de passe d’application Apple.

## 4. Assistant Claude (optionnel)

**Sans rien configurer**, l’onglet Assistant fournit : observations locales, analyse détaillée d’un objectif, et un **export Markdown** à coller dans une conversation sur claude.ai.

Pour discuter avec Claude directement dans l’app :
1. Créer une clé sur <https://console.anthropic.com/> (*API Keys*). L’usage est facturé au volume par Anthropic, indépendamment d’un abonnement claude.ai.
2. La coller dans **Réglages › Assistant IA**.

Ce qui est envoyé : uniquement le rapport des 30 derniers jours (arbre d’objectifs, tâches, temps, habitudes, finances ; le journal seulement si tu coches l’option) et tes questions. La clé reste sur l’appareil et n’est jamais exportée.

Détails techniques : appel direct depuis le navigateur (`dangerouslyAllowBrowser`, acceptable ici car c’est **ta** clé sur **ton** appareil — ne jamais publier une version de l’app contenant une clé intégrée). Le **repli côté serveur est activé** (`fallbacks: "default"`) : si le modèle choisi décline une demande, l’API peut la confier automatiquement à un modèle de secours. Le modèle utilisé est modifiable dans les réglages.

## 5. Raccourcis iOS (Siri, écran d’accueil, Apple Watch via Raccourcis)

L’app accepte des liens profonds (la page `/go` affiche ceux qui sont propres à tes tâches) :

| Action | URL |
|---|---|
| Démarrer / arrêter (bascule) | `https://TON-ADRESSE/#/go?action=toggle` |
| Démarrer avec un libellé | `…/#/go?action=start&label=Révisions` |
| Démarrer sur une tâche | `…/#/go?action=start&task=<id>` |
| Démarrer en Pomodoro | `…/#/go?action=start&mode=pomodoro` |
| Arrêter / pause / reprise | `…/#/go?action=stop` · `pause` · `resume` |
| Ouvrir une page | `…/#/go?to=/agenda` |

Dans l’app Raccourcis : nouvelle action **Ouvrir les URL** → coller l’URL → ajouter à l’écran d’accueil ou déclencher par Siri (« Dis Siri, chrono révisions »).

## 6. Notifications et rappels

- Sur iPhone, les notifications web nécessitent **iOS 16.4+** et l’app **installée sur l’écran d’accueil** ; l’autorisation se demande dans Réglages › Rappels.
- Actuellement, les rappels (matin, soir, hebdo, fin de Pomodoro) sont déclenchés **par l’app elle-même** : ils arrivent quand elle est ouverte ou récemment en arrière-plan. iOS suspend les apps web en arrière-plan : un rappel à heure fixe **garanti app fermée** nécessite un serveur d’envoi Web Push (clés VAPID + petit service planifié). C’est prévu dans la feuille de route.
- Les vibrations ne sont pas disponibles dans Safari iOS (l’API n’y existe pas) ; elles fonctionnent sur Android.

## 7. Apple Wallet

Un chronomètre **ne peut pas vivre dans Wallet** : un pass Wallet est une carte statique mise à jour par un serveur, pas une application. Ce qui serait faisable :
- un pass « carte de membre » affichant niveau / série / objectif du moment, mis à jour par notifications push Apple ;
- prérequis : compte **Apple Developer** (99 $/an), certificat de signature de pass, serveur web pour signer les `.pkpass` et pousser les mises à jour.

Pour un chronomètre visible sur l’écran verrouillé, la bonne solution est une **app iOS native** (Live Activity / Dynamic Island), donc une évolution hors PWA (voir feuille de route).

## 8. Exports

- **Sauvegarde complète** (JSON, photos incluses en base64) : Réglages › Données. Restauration en mode *remplacer* ou *fusionner*.
- **Temps chronométré** : CSV (séparateur `;`, compatible Excel français) ou JSON — page Chronomètre.
- **Rapport pour Claude** (Markdown) : page Assistant.
- **Analyse d’un objectif** (texte) : page Assistant › Copier.
