"""Backtest honnête : 70 % entraînement / 30 % test, décision à t appliquée à t+1,
frais et glissement à chaque transaction, comparaison à « acheter et garder ».
"""
import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from src.fetch import load
from src.regimes import REPORTS, ROOT, WINDOW, features, regime_frame, split_at, train
from src.strategy import SEUIL, decisions

FRAIS = 0.001  # 0,1 % par transaction
GLISSEMENT = 0.0005  # 0,05 % par transaction


def simulate(d: pd.DataFrame, frais: float = FRAIS, glissement: float = GLISSEMENT) -> dict:
    """d : décisions (position décidée à chaque barre). Renvoie les chiffres et la courbe."""
    price = d["price"].to_numpy()
    r = np.r_[0.0, price[1:] / price[:-1] - 1]
    held = np.r_[0.0, d["position"].to_numpy()[:-1]]  # décision à t → détenue pendant t+1
    change = np.abs(np.diff(np.r_[0.0, held]))
    cost = change * (frais + glissement)
    net = held * r - cost
    eq = np.cumprod(1 + net)
    # coût de sortie si on finit en position (comparaison juste avec acheter-et-garder)
    if held[-1] > 0:
        eq[-1] *= 1 - held[-1] * (frais + glissement)
    bh = (price[-1] / price[0]) * (1 - frais - glissement) ** 2 - 1
    # trades : de chaque entrée (0 → >0) jusqu'à la sortie
    inpos = held > 0
    tid = np.cumsum(inpos & ~np.r_[False, inpos[:-1]]) * inpos
    tr = []
    for k in range(1, tid.max() + 1 if tid.size else 1):
        idx = np.where(tid == k)[0]
        end = min(idx[-1] + 1, len(net) - 1)
        seg = net[idx[0]: end + 1]
        tr.append(np.prod(1 + seg) - 1)
    peak = np.maximum.accumulate(eq)
    return {
        "rendement_%": (eq[-1] - 1) * 100,
        "acheter_garder_%": bh * 100,
        "max_drawdown_%": ((eq / peak) - 1).min() * 100,
        "trades": len(tr),
        "trades_gagnants_%": (np.mean(np.array(tr) > 0) * 100) if tr else np.nan,
        "temps_en_marché_%": inpos.mean() * 100,
        "occasions_sautées": int(d["sautee"].sum()),
        "equity": pd.Series(eq, index=d["timestamp"]),
    }


def bar_step(feat: pd.DataFrame) -> pd.Timedelta:
    return feat["timestamp"].diff().median()


def walk_forward(feat: pd.DataFrame, cut: int, seuil: float, every: pd.Timedelta = pd.Timedelta("30D")) -> pd.DataFrame:
    """Réentraîne tous les 30 jours sur le passé seulement (fenêtre qui s'agrandit)."""
    n_every = max(1, int(every / bar_step(feat)))
    parts = []
    for start in range(cut, len(feat), n_every):
        end = min(start + n_every, len(feat))
        bundle = train(feat.iloc[:start], seeds=range(4))
        rf = regime_frame(bundle, feat.iloc[:end])  # filtrage causal jusqu'à end
        parts.append(rf.iloc[start:end])
    return decisions(pd.concat(parts), seuil)


def fmt(res: dict) -> dict:
    return {k: (round(v, 2) if isinstance(v, float) else v) for k, v in res.items() if k != "equity"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=str(ROOT / "data" / "bitcoin_hourly.csv"))
    ap.add_argument("--frais", type=float, default=FRAIS)
    ap.add_argument("--glissement", type=float, default=GLISSEMENT)
    ap.add_argument("--seuil", type=float, default=SEUIL)
    a = ap.parse_args()

    feat = features(load(a.file), WINDOW)
    cut = split_at(len(feat))
    bundle = train(feat.iloc[:cut])  # modèle, normalisation : entraînement seulement
    for n in bundle["notes"]:
        print("ATTENTION :", n)
    d = decisions(regime_frame(bundle, feat), a.seuil)  # seuil fixé à l'avance, pas optimisé
    tr, te = d.iloc[:cut], d.iloc[cut:]

    rows = {
        "entraînement": simulate(tr, a.frais, a.glissement),
        "test": simulate(te, a.frais, a.glissement),
        "test, frais doublés": simulate(te, a.frais * 2, a.glissement * 2),
    }
    wf = walk_forward(feat, cut, a.seuil)
    rows["test, walk-forward"] = simulate(wf, a.frais, a.glissement)
    rows["walk-forward, frais doublés"] = simulate(wf, a.frais * 2, a.glissement * 2)

    tab = pd.DataFrame({k: fmt(v) for k, v in rows.items()}).T
    REPORTS.mkdir(exist_ok=True)
    tab.to_csv(REPORTS / "backtest.csv")
    print(f"Fichier : {Path(a.file).name} · {len(feat)} barres · test à partir du {feat['timestamp'].iloc[cut]:%Y-%m-%d %H:%M}")
    print(f"Frais {a.frais:.2%} + glissement {a.glissement:.2%} par transaction · seuil {a.seuil:.2f}\n")
    print(tab.to_string())

    fig, ax = plt.subplots(figsize=(11, 4.5))
    px = te["price"] / te["price"].iloc[0]
    ax.plot(te["timestamp"], px, color="#868e96", label="Acheter et garder")
    ax.plot(rows["test"]["equity"].index, rows["test"]["equity"].values, color="#1d2bd8", label="Système (modèle fixe)")
    ax.plot(rows["test, walk-forward"]["equity"].index, rows["test, walk-forward"]["equity"].values, color="#2f9e44", label="Système (walk-forward)")
    ax.axhline(1, color="black", lw=0.6)
    ax.set_title("Période de test : système contre acheter et garder (frais compris)")
    ax.legend()
    fig.tight_layout()
    fig.savefig(REPORTS / "equity.png", dpi=120)
    plt.close(fig)
    print("\nGraphique : reports/equity.png")


if __name__ == "__main__":
    main()
