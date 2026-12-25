# Labo régimes de marché

Un labo de recherche, pas un bot qui trade. Il cherche si le Bitcoin passe par 4 « régimes » (monte, baisse, stagne, explose). Il teste ensuite honnêtement une règle simple : investir seulement quand le régime est « monte » et que le modèle en est sûr à plus de 80 %. Aucun ordre réel n'est jamais passé. Les règles du projet sont dans [CLAUDE.md](CLAUDE.md).

## Installer

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
echo 'COINGECKO_DEMO_KEY=ta_cle' > .env      # clé gratuite sur coingecko.com/en/api
```

## Lancer, dans l'ordre

```bash
.venv/bin/python -m src.fetch --coin bitcoin --mode hourly    # 90 jours, une valeur par heure
.venv/bin/python -m src.regimes --file data/bitcoin_hourly.csv
.venv/bin/python -m src.strategy --file data/bitcoin_hourly.csv
.venv/bin/python -m src.backtest --file data/bitcoin_hourly.csv
.venv/bin/python -m pytest -q tests                           # vérifie l'absence de look-ahead
```

Sans clé ni réseau, `python -m src.demo_data` fabrique une série fictive (`data/demo_hourly.csv`). Elle sert seulement à vérifier que tout tourne : ses résultats ne disent rien du vrai marché.

## Paper trading toutes les heures

`python -m src.paper` ajoute une ligne à `journal/paper.csv` : date, prix, régime, probabilité, décision, position fictive, frais et glissement simulés, et valeur du portefeuille fictif (départ : 1 000 unités). Il ne réentraîne pas le modèle : il utilise `models/hmm.pkl`, créé par `src.regimes`.

**Mac ou Linux (cron)** : tape `crontab -e`, puis ajoute cette ligne en remplaçant le chemin :

```
5 * * * * cd /chemin/vers/labo-regimes && .venv/bin/python -m src.paper >> journal/paper.log 2>&1
```

Le script tourne alors à la 5e minute de chaque heure. Sur Mac, l'ordinateur doit être allumé et pas en veille.

**Windows (Planificateur de tâches)** : dans un terminal ouvert dans le dossier, tape :

```
schtasks /create /sc hourly /tn "labo-paper" /tr "cmd /c cd /d %CD% && .venv\Scripts\python -m src.paper >> journal\paper.log 2>&1"
```

## À cocher pendant le paper trading

- [ ] Laisser tourner au moins 30 jours sans toucher aux réglages.
- [ ] Chaque semaine, comparer le journal au backtest : est-ce le même ordre de grandeur ?
- [ ] Noter chaque bug, chaque trou de données, chaque fois que le script n'a pas tourné.
- [ ] Si le paper trading fait nettement moins bien que le backtest, c'est le backtest qui avait tort.
