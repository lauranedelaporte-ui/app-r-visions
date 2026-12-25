"""Une règle par régime + filtre de confiance. Séparé du calcul des régimes.

Position cible entre 0 (rien) et 1 (100 % investi).
La décision prise à la barre t ne s'applique qu'à la barre t+1 (voir backtest.py).
"""
import argparse
import pickle
from pathlib import Path

import pandas as pd

from src.fetch import load
from src.regimes import MODEL, ROOT, features, regime_frame, split_at

SEUIL = 0.80


def monte(prob: float) -> float:
    return 1.0


def baisse(prob: float) -> float:
    return 0.0


def stagne(prob: float) -> float:
    return 0.0


def explose(prob: float) -> float:
    return 0.0  # on testera des variantes plus tard (ex. 0.5)


RULES = {"monte": monte, "baisse": baisse, "stagne": stagne, "explose": explose}


def decide(regime: str, prob: float, seuil: float = SEUIL) -> tuple[float, bool]:
    """Renvoie (position cible, occasion sautée)."""
    if prob < seuil:
        return 0.0, True
    return RULES[regime](prob), False


def decisions(rf: pd.DataFrame, seuil: float = SEUIL) -> pd.DataFrame:
    out = rf[["timestamp", "price", "regime", "prob"]].copy()
    res = [decide(r, p, seuil) for r, p in zip(out["regime"], out["prob"])]
    out["position"] = [x[0] for x in res]
    out["sautee"] = [x[1] for x in res]
    return out


def count_trades(pos: pd.Series) -> int:
    """Un trade = une entrée en position (passage de 0 à >0)."""
    return int(((pos > 0) & (pos.shift(fill_value=0) == 0)).sum())


def sweep(rf: pd.DataFrame, seuils=(0.6, 0.7, 0.8, 0.9)) -> pd.DataFrame:
    rows = []
    for s in seuils:
        d = decisions(rf, s)
        rows.append({
            "seuil": s,
            "trades": count_trades(d["position"]),
            "occasions_sautées": int(d["sautee"].sum()),
            "temps_hors_marché_%": round((d["position"] == 0).mean() * 100, 1),
        })
    return pd.DataFrame(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=str(ROOT / "data" / "bitcoin_hourly.csv"))
    a = ap.parse_args()
    with open(MODEL, "rb") as f:
        bundle = pickle.load(f)
    feat = features(load(a.file), bundle.get("window", 24))
    rf = regime_frame(bundle, feat)
    d = decisions(rf)
    print("20 dernières décisions (seuil 0,80) :")
    print(d.tail(20).assign(prob=lambda x: x["prob"].round(3)).to_string(index=False))
    train = rf.iloc[: split_at(len(rf))]
    print("\nSur la période d'entraînement seulement :")
    print(sweep(train).to_string(index=False))


if __name__ == "__main__":
    main()
