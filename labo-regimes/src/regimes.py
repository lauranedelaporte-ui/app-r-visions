"""Détection de 4 régimes de marché avec un HMM gaussien (hmmlearn).

Règle d'or : la probabilité au temps t n'utilise que les données jusqu'à t.
On n'utilise donc PAS model.predict_proba (lissage, qui regarde le futur),
mais un filtrage forward écrit ici (filtered_probs).
"""
import argparse
import pickle
import warnings
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from hmmlearn.hmm import GaussianHMM
from scipy.stats import multivariate_normal

from src.fetch import load

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"
MODEL = ROOT / "models" / "hmm.pkl"
NAMES = ["monte", "baisse", "stagne", "explose"]
COLORS = {"monte": "#2f9e44", "baisse": "#e03131", "stagne": "#868e96", "explose": "#f59f00"}
TRAIN_FRAC = 0.7
WINDOW = 24


def features(df: pd.DataFrame, window: int = WINDOW) -> pd.DataFrame:
    """Rendement log et volatilité glissante : à t, seulement les prix jusqu'à t."""
    out = df[["timestamp", "price"]].copy()
    out["ret"] = np.log(out["price"]).diff()
    out["vol"] = out["ret"].rolling(window).std()
    return out.dropna().reset_index(drop=True)


def split_at(n: int, frac: float = TRAIN_FRAC) -> int:
    return int(n * frac)


class Scaler:
    """Normalisation dont la moyenne et l'écart type viennent de l'entraînement seulement."""

    def __init__(self, X: np.ndarray):
        self.mu = X.mean(axis=0)
        self.sd = X.std(axis=0)
        self.sd[self.sd == 0] = 1.0

    def __call__(self, X: np.ndarray) -> np.ndarray:
        return (X - self.mu) / self.sd


def fit_best(X: np.ndarray, seeds=range(8)) -> tuple[GaussianHMM, int, float]:
    best = None
    for s in seeds:
        m = GaussianHMM(n_components=4, covariance_type="full", n_iter=300, random_state=s)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            try:
                m.fit(X)
                sc = m.score(X)
            except Exception:
                continue
        if best is None or sc > best[2]:
            best = (m, s, sc)
    if best is None:
        raise RuntimeError("Aucun modèle HMM n'a pu être entraîné.")
    return best


def name_states(model: GaussianHMM, scaler: Scaler) -> tuple[dict, list[str]]:
    """Nomme les états à partir de leurs moyennes (remises en unités réelles)."""
    means = model.means_ * scaler.sd + scaler.mu
    ret, vol = means[:, 0], means[:, 1]
    monte, baisse, explose = int(np.argmax(ret)), int(np.argmin(ret)), int(np.argmax(vol))
    notes = []
    if monte == baisse:
        notes.append("Le même état a à la fois le plus haut et le plus bas rendement : les états sont indiscernables.")
    if explose in (monte, baisse):
        who = "monte" if explose == monte else "baisse"
        notes.append(
            f"Conflit : l'état {explose} a à la fois la plus forte volatilité et le rôle « {who} ». "
            f"Je le laisse en « {who} » et je donne « explose » à l'état restant le plus volatil."
        )
        rest = [i for i in range(4) if i not in (monte, baisse)]
        explose = max(rest, key=lambda i: vol[i])
    stagne = [i for i in range(4) if i not in (monte, baisse, explose)]
    if len(stagne) != 1:
        notes.append("Impossible d'attribuer les 4 noms sans doublon.")
        stagne = [i for i in range(4) if i not in (monte, baisse)][:1]
    labels = {monte: "monte", baisse: "baisse", explose: "explose", stagne[0]: "stagne"}
    return labels, notes


def filtered_probs(model: GaussianHMM, X: np.ndarray) -> np.ndarray:
    """Algorithme forward normalisé : P(état_t | x_1..x_t). Aucune donnée après t."""
    K, T = model.n_components, len(X)
    logb = np.column_stack(
        [multivariate_normal(model.means_[k], model.covars_[k], allow_singular=True).logpdf(X) for k in range(K)]
    ).reshape(T, K)
    out = np.empty((T, K))
    alpha = model.startprob_.copy()
    for t in range(T):
        pred = alpha if t == 0 else alpha @ model.transmat_
        b = np.exp(logb[t] - logb[t].max())
        a = pred * b
        s = a.sum()
        alpha = a / s if s > 0 else np.full(K, 1 / K)
        out[t] = alpha
    return out


def train(feat: pd.DataFrame, seeds=range(8)) -> dict:
    X = feat[["ret", "vol"]].to_numpy()
    scaler = Scaler(X)
    model, seed, score = fit_best(scaler(X), seeds)
    labels, notes = name_states(model, scaler)
    return {"model": model, "scaler": scaler, "labels": labels, "notes": notes, "seed": seed, "score": score}


def regime_frame(bundle: dict, feat: pd.DataFrame) -> pd.DataFrame:
    """Ajoute la probabilité filtrée de chaque régime, le régime le plus probable et sa probabilité."""
    X = bundle["scaler"](feat[["ret", "vol"]].to_numpy())
    P = filtered_probs(bundle["model"], X)
    out = feat.copy()
    for k, name in bundle["labels"].items():
        out[f"p_{name}"] = P[:, k]
    cols = [f"p_{n}" for n in NAMES]
    out["regime"] = out[cols].idxmax(axis=1).str[2:]
    out["prob"] = out[cols].max(axis=1)
    return out


def runs(series: pd.Series) -> pd.DataFrame:
    grp = (series != series.shift()).cumsum()
    return series.groupby(grp).agg(["first", "size"]).rename(columns={"first": "regime", "size": "len"})


def table(rf: pd.DataFrame) -> pd.DataFrame:
    r = runs(rf["regime"])
    rows = []
    for n in NAMES:
        sub = rf[rf["regime"] == n]
        rows.append({
            "régime": n,
            "barres": len(sub),
            "rendement_moyen_%": sub["ret"].mean() * 100 if len(sub) else np.nan,
            "volatilité_%": sub["ret"].std() * 100 if len(sub) > 1 else np.nan,
            "durée_moyenne_barres": r.loc[r["regime"] == n, "len"].mean(),
        })
    return pd.DataFrame(rows)


def plot(rf: pd.DataFrame, split_ts, path: Path, title: str) -> None:
    fig, ax = plt.subplots(figsize=(11, 4.5))
    ax.plot(rf["timestamp"], rf["price"], color="#ced4da", lw=1, zorder=1)
    for n in NAMES:
        s = rf[rf["regime"] == n]
        ax.scatter(s["timestamp"], s["price"], s=5, color=COLORS[n], label=n, zorder=2)
    ax.axvline(split_ts, color="black", ls="--", lw=1)
    ax.text(split_ts, ax.get_ylim()[1], "  test →", va="top")
    ax.set_title(title)
    ax.legend(loc="upper left", markerscale=3)
    fig.tight_layout()
    fig.savefig(path, dpi=120)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=str(ROOT / "data" / "bitcoin_hourly.csv"))
    ap.add_argument("--window", type=int, default=WINDOW)
    a = ap.parse_args()
    # importé depuis src.regimes (et non __main__) pour que le modèle sauvé se recharge ailleurs
    from src.regimes import train as train_mod

    feat = features(load(a.file), a.window)
    cut = split_at(len(feat))
    bundle = train_mod(feat.iloc[:cut])
    bundle["window"] = a.window
    for n in bundle["notes"]:
        print("ATTENTION :", n)
    rf = regime_frame(bundle, feat)
    REPORTS.mkdir(exist_ok=True)
    MODEL.parent.mkdir(exist_ok=True)
    with open(MODEL, "wb") as f:
        pickle.dump(bundle, f)
    tb = table(rf)
    tb.to_csv(REPORTS / "regimes_table.csv", index=False)
    plot(rf, rf["timestamp"].iloc[cut], REPORTS / "regimes.png", f"Régimes filtrés — {Path(a.file).name}")
    print(f"Meilleur random_state : {bundle['seed']} (score {bundle['score']:.1f} sur l'entraînement)")
    print(tb.round(4).to_string(index=False))
    r = runs(rf["regime"])
    print(f"\nChangements de régime : {len(r) - 1} sur {len(rf)} barres")
    print(f"Barres où le régime le plus probable dépasse 80 % : {(rf['prob'] >= 0.8).mean():.0%}")


if __name__ == "__main__":
    main()
