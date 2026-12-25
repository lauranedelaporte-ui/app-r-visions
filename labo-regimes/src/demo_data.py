"""Fabrique une série de prix FICTIVE à 4 régimes, pour tester la tuyauterie sans réseau.
Les résultats obtenus dessus ne disent RIEN du vrai marché.
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent


def main(n: int = 2160, seed: int = 7) -> None:
    rng = np.random.default_rng(seed)
    params = {0: (0.0008, 0.004), 1: (-0.0008, 0.005), 2: (0.0, 0.002), 3: (0.0, 0.015)}
    state, rets = 2, []
    for _ in range(n):
        if rng.random() < 0.02:
            state = int(rng.integers(4))
        mu, sd = params[state]
        rets.append(rng.normal(mu, sd))
    price = 45000 * np.exp(np.cumsum(rets))
    ts = pd.date_range("2026-09-26", periods=n, freq="h", tz="UTC")
    out = ROOT / "data" / "demo_hourly.csv"
    out.parent.mkdir(exist_ok=True)
    pd.DataFrame({"timestamp": ts, "price": price, "volume": 0.0}).to_csv(out, index=False)
    print(f"Série fictive : {out.relative_to(ROOT)} ({n} barres)")


if __name__ == "__main__":
    main()
