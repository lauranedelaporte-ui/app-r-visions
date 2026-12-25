# Labo régimes de marché

Labo de RECHERCHE sur les régimes de marché, en Python. Ce n'est pas un bot qui trade.

## Règles à respecter à chaque session

- Ce projet ne passe JAMAIS d'ordre réel. Aucun code qui se connecte à un compte de trading.
- Aucune clé d'API de plateforme de trading dans ce projet. Seule clé autorisée : la clé de données CoinGecko (`COINGECKO_DEMO_KEY`), dans un fichier `.env` ignoré par git. Ne jamais l'afficher.
- Tout calcul au temps t n'utilise que les données disponibles jusqu'à t (pas de look-ahead). Les probabilités de régime sont filtrées (algorithme forward), jamais lissées.
- Chaque backtest inclut les frais et le glissement, et se compare à « acheter et garder ».
- Quand un résultat semble trop beau, on cherche le bug avant de se réjouir.

## Structure

- `data/` : données brutes (ignoré par git)
- `src/` : code (`fetch`, `regimes`, `strategy`, `backtest`, `paper`, `demo_data`)
- `reports/` : graphiques et résultats
- `journal/` : journal de paper trading (`paper.csv`)
- `models/` : modèle entraîné (ignoré par git)

## Commandes

Toutes depuis ce dossier, avec `.venv/bin/python -m src.<module>` :

1. `fetch --coin bitcoin --mode hourly` → `data/bitcoin_hourly.csv`
2. `regimes --file data/bitcoin_hourly.csv` → `reports/regimes.png`, `reports/regimes_table.csv`, `models/hmm.pkl`
3. `strategy --file data/bitcoin_hourly.csv` → 20 dernières décisions + balayage des seuils (entraînement seulement)
4. `backtest --file data/bitcoin_hourly.csv` → chiffres entraînement/test, frais doublés, walk-forward, `reports/equity.png`
5. `paper` → une ligne de plus dans `journal/paper.csv` (à lancer toutes les heures)

`demo_data` fabrique une série FICTIVE pour tester la tuyauterie sans réseau. Ses résultats ne veulent rien dire sur le vrai marché.
