# Résultats sur les vrais prix du Bitcoin (relevé du 25 déc. 2026)

Les données viennent de CoinGecko (accès public, sans clé) : 2 161 points horaires du 26 sept. au 25 déc. 2026, et 366 points journaliers sur un an. Il n'y a aucun trou. Frais 0,1 % et glissement 0,05 % par transaction. Seuil de confiance : 80 %, fixé à l'avance, sans optimisation.

## En une phrase

Le système a « battu » acheter-et-garder seulement parce que le Bitcoin a perdu 30 à 40 % pendant la période et que le système restait presque toujours hors du marché. Il n'a pas montré qu'il sait gagner de l'argent.

## Chiffres

| | Système | Acheter et garder | Trades | Temps investi |
|---|---|---|---|---|
| Horaire, entraînement | −1,5 % | −30,0 % | 8 | 9 % |
| Horaire, test (27 jours) | 0,0 % | −16,9 % | 0 | 0 % |
| Journalier, entraînement | −6,6 % | −18,0 % | 1 | 10 % |
| Journalier, test (101 jours) | +7,4 % | −37,0 % | 2 | 7 % |
| Journalier, test, frais doublés | +6,8 % | −37,2 % | 2 | 7 % |
| Journalier, walk-forward | −3,1 % | −37,0 % | 2 | 13 % |

Graphiques : `regimes.png` (horaire), `equity_hourly.png` et `equity_daily.png`. Les chiffres complets sont dans `backtest_hourly.csv` et `backtest_daily.csv`.

## Régimes (horaire)

Le régime « monte » couvre seulement 138 barres sur 2 137, et son rendement moyen n'est que de +0,02 % par heure. Le modèle confond « baisse » et « explose » : le même état avait à la fois le rendement le plus bas et la volatilité la plus forte. Il a fallu donner « explose » à un autre état. Les régimes durent en moyenne 17 à 32 heures et sont sûrs à plus de 80 % dans 96 % des cas. Ils ont l'air stables, mais ils décrivent surtout un marché qui baisse.

## Avocat du diable : pourquoi ces résultats peuvent être faux ou trop optimistes

1. **Le marché n'a fait que baisser.** Rester dehors gagne forcément contre acheter-et-garder. Sur un marché qui monte, la même règle raterait presque toute la hausse.
2. **Trop peu de trades.** 0 à 2 trades par période de test, c'est du hasard, pas une preuve. Le +7,4 % journalier vient de 2 trades.
3. **Le walk-forward contredit le modèle fixe** (−3,1 % contre +7,4 %). Le résultat dépend donc de l'entraînement, pas d'un vrai avantage.
4. **Le nom des régimes change à chaque entraînement.** En journalier, « monte » était aussi l'état le plus volatil (conflit signalé).
5. **Période courte.** 90 jours en horaire et un an en journalier, avec un seul grand mouvement (la chute d'octobre à décembre).
6. **J'ai choisi la fenêtre de volatilité (24 barres)** et le nombre de régimes (4) avant de voir les données, mais je les ai utilisés aussi pour les données journalières, où 24 jours, c'est autre chose que 24 heures.
7. **Les prix CoinGecko sont des moyennes entre plateformes**, pas des prix auxquels on peut vraiment acheter. Le dernier point de chaque fichier est un prix « en cours », pas une barre fermée.

## Recherche de look-ahead dans le code

- Probabilités : filtrage forward (`filtered_probs`), jamais `predict_proba`, qui lisse avec le futur. Un test vérifie qu'ajouter des données futures ne change aucune probabilité passée.
- Normalisation, modèle et noms des états : calculés sur l'entraînement seulement.
- Volatilité glissante : fenêtre qui regarde en arrière (`rolling`), donc pas de futur.
- Décision à t appliquée à t+1. Un test le vérifie.
- Point d'attention : le choix du meilleur `random_state` se fait sur le score d'entraînement. C'est permis, mais c'est un réglage de plus.
- Point d'attention : le walk-forward réentraîne tous les 30 jours. En horaire, la période de test fait moins de 30 jours : il n'y a donc qu'un seul réentraînement, et le résultat est identique au modèle fixe.

**Conclusion :** aucun avantage prouvé. La seule chose démontrée, c'est que le filtre « ne rien faire quand on n'est pas sûr » a évité la chute. Il faut au moins 30 jours de paper trading avant d'en penser quoi que ce soit.
