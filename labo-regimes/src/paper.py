"""Paper trading : à lancer une fois par heure. N'envoie AUCUN ordre et n'appelle
aucune plateforme de trading. Il lit un prix chez CoinGecko et écrit une ligne
dans journal/paper.csv avec un portefeuille FICTIF (départ : 1 000 unités).
"""
import argparse
import pickle
from pathlib import Path

import pandas as pd

from src.backtest import FRAIS, GLISSEMENT
from src.fetch import fetch, load
from src.regimes import MODEL, ROOT, features, regime_frame
from src.strategy import SEUIL, decide

JOURNAL = ROOT / "journal" / "paper.csv"
DEPART = 1000.0
COLS = ["date", "prix", "regime", "probabilite", "decision", "position", "frais_glissement", "valeur"]


def last_state() -> dict:
    if JOURNAL.exists() and JOURNAL.stat().st_size:
        j = pd.read_csv(JOURNAL)
        if len(j):
            r = j.iloc[-1]
            return {"date": str(r["date"]), "prix": float(r["prix"]), "position": float(r["position"]), "valeur": float(r["valeur"])}
    return {"date": None, "prix": None, "position": 0.0, "valeur": DEPART}


def step(df: pd.DataFrame, bundle: dict, seuil: float = SEUIL) -> dict | None:
    """Une étape : régime au dernier point (filtré, modèle déjà entraîné, pas de réentraînement)."""
    feat = features(df, bundle.get("window", 24))
    rf = regime_frame(bundle, feat)
    now = rf.iloc[-1]
    st = last_state()
    date = now["timestamp"].isoformat()
    if st["date"] == date:
        return None  # déjà enregistré
    valeur = st["valeur"]
    if st["prix"]:  # la position d'avant a été détenue jusqu'à maintenant
        valeur *= 1 + st["position"] * (now["price"] / st["prix"] - 1)
    cible, sautee = decide(now["regime"], float(now["prob"]), seuil)
    cout = abs(cible - st["position"]) * (FRAIS + GLISSEMENT) * valeur
    valeur -= cout
    if sautee:
        dec = "occasion sautée (pas assez sûr)"
    elif cible > st["position"]:
        dec = "achat fictif"
    elif cible < st["position"]:
        dec = "vente fictive"
    else:
        dec = "rien"
    row = {
        "date": date, "prix": round(float(now["price"]), 2), "regime": now["regime"],
        "probabilite": round(float(now["prob"]), 4), "decision": dec, "position": cible,
        "frais_glissement": round(cout, 4), "valeur": round(valeur, 4),
    }
    JOURNAL.parent.mkdir(exist_ok=True)
    pd.DataFrame([row], columns=COLS).to_csv(JOURNAL, mode="a", header=not JOURNAL.exists() or not JOURNAL.stat().st_size, index=False)
    return row


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--coin", default="bitcoin")
    ap.add_argument("--file", help="CSV local au lieu de CoinGecko (tests)")
    a = ap.parse_args()
    if not MODEL.exists():
        raise SystemExit("Pas de modèle : lance d'abord python -m src.regimes")
    with open(MODEL, "rb") as f:
        bundle = pickle.load(f)
    # 30 jours horaires : assez d'historique pour la volatilité glissante et le filtrage
    df = load(a.file) if a.file else fetch(a.coin, "hourly", days=30)
    row = step(df, bundle)
    print("Déjà à jour pour cette heure." if row is None else row)


if __name__ == "__main__":
    main()
