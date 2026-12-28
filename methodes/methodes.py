"""Portefeuilles VIRTUELS, un par méthode de trading connue, 1 000 € chacun.

Aucun ordre réel, aucune plateforme de trading : seulement des prix publics
CoinGecko (Bitcoin, et des jetons qui copient le S&P 500, Nvidia et l'or).

- Départ « en vrai » : START. Avant cette date, l'historique sert seulement
  à calculer les indicateurs (moyennes, RSI…), jamais à trader.
- Chaque décision au jour t n'utilise que les prix jusqu'à t (pas de look-ahead)
  et s'exécute au prix de t (hypothèse « au cours de clôture », un peu optimiste).
- Frais : 0,15 % par achat et par vente. Euro et dollar confondus (simplification).
- Test sur l'année passée : mêmes règles, appliquées avant START, à titre indicatif.

Usage : python3 methodes/methodes.py [--offline]  → met à jour la page.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PAGE = ROOT.parent / "portefeuille-virtuel" / "index.html"
IDS = {"sp": "sp500-xstock", "btc": "bitcoin", "gold": "pax-gold", "nvda": "nvidia-xstock"}
START = pd.Timestamp("2026-12-28", tz="UTC")
CAPITAL, FEE = 1000.0, 0.0015
KEYS = list(IDS)


# ---------- Données ----------
def fetch(cid: str) -> pd.DataFrame:
    url = f"https://api.coingecko.com/api/v3/coins/{cid}/market_chart"
    for attempt in range(6):
        r = requests.get(url, params={"vs_currency": "usd", "days": 365, "interval": "daily"}, timeout=30)
        if r.status_code == 429:
            time.sleep(20 * (attempt + 1))
            continue
        r.raise_for_status()
        df = pd.DataFrame(r.json()["prices"], columns=["ts", "p"])
        df["ts"] = pd.to_datetime(df["ts"], unit="ms", utc=True)
        return df
    raise SystemExit(f"CoinGecko limite les requêtes pour {cid} : réessaie plus tard.")


def load(offline: bool) -> tuple[pd.DataFrame, pd.Series, pd.Timestamp]:
    DATA.mkdir(exist_ok=True)
    closes, now = {}, {}
    for k, cid in IDS.items():
        f = DATA / f"{k}.csv"
        if not offline or not f.exists():
            fetch(cid).to_csv(f, index=False)
            time.sleep(4)
        df = pd.read_csv(f, parse_dates=["ts"])
        day = df[(df.ts.dt.hour == 0) & (df.ts.dt.minute == 0)].drop_duplicates("ts", keep="last")
        closes[k] = day.set_index("ts")["p"]
        now[k] = float(df["p"].iloc[-1])  # dernier prix connu (le point « en cours »)
        last_ts = df["ts"].iloc[-1]
    px = pd.DataFrame(closes).sort_index().ffill().dropna()
    return px, pd.Series(now), last_ts


# ---------- Indicateurs (passé seulement) ----------
def rsi(s: pd.Series, n: int = 14) -> pd.Series:
    d = s.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


# ---------- Méthodes ----------
# Chaque méthode reçoit l'historique jusqu'à t (px.loc[:t]), le jour t, et un état.
# Elle renvoie un dict d'ordres : asset → poids cible (0 à 1 du total), ou ('add', €).
# Un actif absent du dict n'est pas touché.
def first_or_monday(ctx):
    return ctx["first"] or ctx["t"].day_of_week == 0


def m_hold(h, ctx):
    return {k: 0.25 for k in KEYS} if ctx["first"] else {}


def m_dca(h, ctx):
    return {k: ("add", 25.0) for k in KEYS} if first_or_monday(ctx) else {}


def m_rebal(h, ctx):
    return {k: 0.25 for k in KEYS} if first_or_monday(ctx) else {}


def m_momentum(h, ctx):
    if not first_or_monday(ctx):
        return {}
    perf = h.iloc[-1] / h.iloc[-31] - 1
    top = [k for k in perf.sort_values(ascending=False).index[:2] if perf[k] > 0]
    return {k: (0.5 if k in top else 0.0) for k in KEYS}


def slots(ctx, flags):
    """Méthodes « tout ou rien » par actif : 25 % du total quand le signal dit oui."""
    st = ctx["state"]
    out = {}
    for k, on in flags.items():
        if on is None:
            continue
        if ctx["first"] or st.get(k) != on:
            out[k] = 0.25 if on else 0.0
            st[k] = on
    return out


def m_trend(h, ctx):
    return slots(ctx, {k: bool(h[k].tail(20).mean() > h[k].tail(50).mean()) for k in KEYS})


def m_breakout(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        p, prev = h[k].iloc[-1], h[k].iloc[:-1]
        was = st.get(k, False)
        if not was and p > prev.tail(20).max():
            flags[k] = True
        elif was and p < prev.tail(10).min():
            flags[k] = False
        else:
            flags[k] = None if not ctx["first"] else was
    return slots(ctx, flags)


def m_rsi(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        r = rsi(h[k]).iloc[-1]
        was = st.get(k, False)
        flags[k] = True if (not was and r < 30) else False if (was and r > 55) else (was if ctx["first"] else None)
    return slots(ctx, flags)


def m_bollinger(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        s = h[k].tail(20)
        p, mid, sd = h[k].iloc[-1], s.mean(), s.std()
        was = st.get(k, False)
        flags[k] = True if (not was and p < mid - 2 * sd) else False if (was and p > mid) else (was if ctx["first"] else None)
    return slots(ctx, flags)


METHODS = [
    ("hold", "Acheter et garder", m_hold,
     "J’achète un peu de tout le premier jour et je n’y touche plus jamais.",
     ["Jour 1 : 250 € dans chacun des 4 actifs.", "Ensuite : rien, quoi qu’il arrive."],
     "La méthode de référence. Battre « acheter et garder » après frais, c’est très dur."),
    ("dca", "Investissement programmé", m_dca,
     "J’investis un petit montant chaque semaine, sans me poser de question.",
     ["Chaque lundi : 100 € (25 € par actif).", "Je ne vends jamais.", "Au bout de 10 semaines, tout est investi."],
     "Lisse le prix d’achat : on achète plus quand c’est bas, moins quand c’est haut."),
    ("rebal", "Rééquilibrage", m_rebal,
     "Je garde toujours 25 % dans chaque actif. Ce qui a monté, j’en vends ; ce qui a baissé, j’en rachète.",
     ["Chaque lundi : je remets chaque actif à 25 % du total."],
     "Une façon automatique d’« acheter bas et vendre haut »."),
    ("trend", "Suivi de tendance", m_trend,
     "Je suis la tendance : j’achète ce qui monte depuis des semaines, je sors de ce qui baisse.",
     ["Moyenne des 20 derniers jours au-dessus de celle des 50 jours : j’ai 25 % dans l’actif.", "En dessous : je vends tout cet actif."],
     "Rate souvent le début et la fin des mouvements, mais évite les longues chutes."),
    ("momentum", "Momentum", m_momentum,
     "Je mise sur les deux actifs qui ont le plus monté le mois dernier.",
     ["Chaque lundi : 50 % dans chacun des 2 actifs qui ont le plus monté en 30 jours.", "Si aucun n’a monté : je reste en liquide."],
     "Ce qui monte a tendance à continuer… jusqu’au jour où ça s’arrête net."),
    ("breakout", "Cassure", m_breakout,
     "J’achète quand le prix dépasse son plus haut des 20 derniers jours.",
     ["Nouveau plus haut sur 20 jours : 25 % dans l’actif.", "Nouveau plus bas sur 10 jours : je vends tout cet actif."],
     "La méthode des « Turtle traders » des années 1980, en version simple."),
    ("rsi", "Retour à la moyenne (RSI)", m_rsi,
     "J’achète ce qui a beaucoup trop baissé, en pariant sur un rebond.",
     ["RSI sous 30 (l’actif a chuté très vite) : 25 % dans l’actif.", "RSI au-dessus de 55 (rebond fait) : je revends."],
     "Le contraire du suivi de tendance : marche bien quand le marché fait des allers-retours."),
    ("bollinger", "Bandes de Bollinger", m_bollinger,
     "J’achète quand le prix sort très en dessous de sa zone habituelle.",
     ["Prix sous la bande basse (moyenne 20 jours − 2 écarts) : 25 % dans l’actif.", "Retour à la moyenne : je revends."],
     "Une autre façon d’acheter les excès de baisse."),
]


# ---------- Simulation ----------
def simulate(px: pd.DataFrame, fn, start: pd.Timestamp, end: pd.Timestamp | None = None):
    days = px.index[(px.index >= start) & ((px.index <= end) if end is not None else True)]
    cash, units, trades, curve = CAPITAL, {k: 0.0 for k in KEYS}, [], []
    ctx = {"state": {}}
    for i, t in enumerate(days):
        h = px.loc[:t]
        p = h.iloc[-1]
        ctx.update(t=t, first=(i == 0))
        orders = fn(h, ctx)
        total = cash + sum(units[k] * p[k] for k in KEYS)
        sells = {k: v for k, v in orders.items() if not isinstance(v, tuple) and v * total < units[k] * p[k]}
        buys = {k: v for k, v in orders.items() if k not in sells}
        for k, v in list(sells.items()) + list(buys.items()):  # ventes d'abord, pour avoir le liquide
            if isinstance(v, tuple):
                eur = min(v[1], cash)
            else:
                eur = v * total - units[k] * p[k]
                if abs(eur) < 5:  # pas de micro-opération
                    continue
                if eur > 0:
                    eur = min(eur, cash)
            if eur > 0.5:
                units[k] += eur * (1 - FEE) / p[k]
                cash -= eur
                trades.append((t, k, "achat", eur, p[k]))
            elif eur < -0.5:
                u = min(units[k], -eur / p[k])
                units[k] -= u
                cash += u * p[k] * (1 - FEE)
                trades.append((t, k, "vente", u * p[k], p[k]))
        curve.append((t, cash + sum(units[k] * p[k] for k in KEYS)))
    return cash, units, trades, curve


def value(cash, units, prices):
    return cash + sum(units[k] * prices[k] * (1 - FEE) for k in KEYS)


def max_dd(vals):
    v = np.array(vals)
    return float(((v / np.maximum.accumulate(v)) - 1).min() * 100)


NAMES = {"sp": "S&P 500", "btc": "Bitcoin", "gold": "Or", "nvda": "Nvidia"}
MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def fr(t):
    return f"{t.day} {MOIS[t.month - 1]}"


def build(offline: bool) -> dict:
    px, now, last_ts = load(offline)
    test_start = px.index[60]  # 60 jours d'historique pour chauffer les indicateurs
    test_end = px.index[px.index < START][-1]
    out = []
    for mid, name, fn, idea, rules, note in METHODS:
        cash, units, trades, _ = simulate(px, fn, START)
        live = value(cash, units, now)
        pos = {k: round(units[k] * now[k], 2) for k in KEYS if units[k] * now[k] > 0.5}
        tc, tu, ttr, tcurve = simulate(px, fn, test_start, test_end)
        tval = value(tc, tu, px.loc[test_end])
        wk = tcurve[::7] + [tcurve[-1]]
        out.append({
            "id": mid, "name": name, "idea": idea, "rules": rules, "note": note,
            "value": round(live, 2), "cash": round(cash, 2), "pos": pos,
            "trades": [{"d": fr(t), "a": k, "s": s, "eur": round(e, 2)} for t, k, s, e, _ in trades[-8:]][::-1],
            "ntrades": len(trades),
            "test": {"ret": round((tval / CAPITAL - 1) * 100, 1), "dd": round(max_dd([v for _, v in tcurve]), 1),
                     "n": len(ttr), "curve": [round(v, 1) for _, v in wk]},
        })
    hold = next(m for m in out if m["id"] == "hold")["test"]
    return {
        "at": f"{fr(last_ts)} {last_ts.tz_convert('Europe/Paris'):%H h %M}",
        "start": fr(START), "testFrom": fr(test_start), "testTo": fr(test_end),
        "holdTest": hold["ret"], "methods": out,
    }


def inject(data: dict) -> None:
    s = PAGE.read_text()
    a, b = "/*METHODES*/", "/*FIN-METHODES*/"
    i, j = s.index(a) + len(a), s.index(b)
    PAGE.write_text(s[:i] + "const METHODS = " + json.dumps(data, ensure_ascii=False) + ";" + s[j:])


if __name__ == "__main__":
    d = build("--offline" in sys.argv)
    inject(d)
    for m in sorted(d["methods"], key=lambda m: -m["value"]):
        print(f"{m['name']:<28} {m['value']:>8.2f} €  ({m['ntrades']} op.)   test an passé : {m['test']['ret']:+.1f} %  ({m['test']['n']} op., pire baisse {m['test']['dd']} %)")
