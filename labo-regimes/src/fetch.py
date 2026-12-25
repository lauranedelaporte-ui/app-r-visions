"""Récupère l'historique de prix CoinGecko (plan Demo) et le sauve en CSV propre dans data/.

Aucune plateforme de trading : CoinGecko est un agrégateur de données.
La clé est lue dans .env (COINGECKO_DEMO_KEY) et n'est jamais affichée.
"""
import argparse
import os
import time
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
URL = "https://api.coingecko.com/api/v3/coins/{id}/market_chart"
MODES = {
    # daily : une valeur par jour, 365 jours (limite du plan Demo)
    "daily": {"days": 365, "interval": "daily", "step": pd.Timedelta("1D")},
    # hourly : sur 2 à 90 jours, CoinGecko renvoie automatiquement des points horaires
    "hourly": {"days": 90, "interval": None, "step": pd.Timedelta("1h")},
}


def load_key() -> str | None:
    """Clé Demo facultative : sans clé, on passe par l'accès public (plus limité)."""
    key = os.environ.get("COINGECKO_DEMO_KEY")
    env = ROOT / ".env"
    if not key and env.exists():
        for line in env.read_text().splitlines():
            if line.strip().startswith("COINGECKO_DEMO_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        print("Pas de clé COINGECKO_DEMO_KEY : accès public sans clé (limites plus strictes).")
    return key or None


def get_json(url: str, params: dict, key: str | None, tries: int = 6) -> dict:
    wait = 15.0
    headers = {"accept": "application/json"}
    if key:
        headers["x-cg-demo-api-key"] = key
    for attempt in range(1, tries + 1):
        r = requests.get(url, params=params, headers=headers, timeout=30)
        if r.status_code == 429:
            pause = float(r.headers.get("retry-after", wait))
            print(f"Limite de requêtes (429), pause {pause:.0f} s puis nouvel essai ({attempt}/{tries})")
            time.sleep(pause)
            wait *= 2
            continue
        r.raise_for_status()
        return r.json()
    raise SystemExit("Toujours limité après plusieurs essais : réessaie plus tard.")


def fetch(coin: str = "bitcoin", mode: str = "hourly", days: int | None = None) -> pd.DataFrame:
    cfg = MODES[mode]
    params = {"vs_currency": "usd", "days": days or cfg["days"]}
    if cfg["interval"]:
        params["interval"] = cfg["interval"]
    js = get_json(URL.format(id=coin), params, load_key())
    prices = pd.DataFrame(js["prices"], columns=["ts", "price"])
    vols = pd.DataFrame(js["total_volumes"], columns=["ts", "volume"])
    df = prices.merge(vols, on="ts", how="left")
    df["timestamp"] = pd.to_datetime(df["ts"], unit="ms", utc=True)
    df = df[["timestamp", "price", "volume"]].sort_values("timestamp")
    # CoinGecko ajoute souvent un dernier point "en cours" : on le garde, mais on retire les doublons
    df = df.drop_duplicates("timestamp", keep="last").reset_index(drop=True)
    return df


def load(path: str | Path) -> pd.DataFrame:
    df = pd.read_csv(path, parse_dates=["timestamp"])
    return df.sort_values("timestamp").drop_duplicates("timestamp").reset_index(drop=True)


def gaps(df: pd.DataFrame, step: pd.Timedelta) -> pd.DataFrame:
    d = df["timestamp"].diff()
    g = df.loc[d > step * 1.5, "timestamp"]
    return pd.DataFrame({"après": df["timestamp"].shift()[g.index], "avant": g, "durée": d[g.index]})


def summary(df: pd.DataFrame, step: pd.Timedelta) -> None:
    print(f"Lignes : {len(df)}")
    print(f"Première date : {df['timestamp'].iloc[0]}")
    print(f"Dernière date : {df['timestamp'].iloc[-1]}")
    g = gaps(df, step)
    print(f"Trous dans la série : {len(g)}")
    if len(g):
        print(g.to_string(index=False))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--coin", default="bitcoin")
    ap.add_argument("--mode", choices=list(MODES), default="hourly")
    a = ap.parse_args()
    df = fetch(a.coin, a.mode)
    DATA.mkdir(exist_ok=True)
    out = DATA / f"{a.coin}_{a.mode}.csv"
    df.to_csv(out, index=False)
    print(f"Sauvé : {out.relative_to(ROOT)}")
    summary(df, MODES[a.mode]["step"])


if __name__ == "__main__":
    main()
