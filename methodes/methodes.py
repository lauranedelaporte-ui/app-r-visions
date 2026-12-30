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
# Univers : clé → (id CoinGecko, nom affiché, famille, couleur). Les actions, indices,
# pétrole, immobilier et obligations passent par des jetons qui copient leur prix.
UNIVERSE = {
    "sp": ("sp500-xstock", "S&P 500", "Indice", "#0071e3"),
    "qqq": ("nasdaq-xstock", "Nasdaq 100", "Indice", "#5e5ce6"),
    "em": ("core-msci-emerging-markets-xstock", "Pays émergents", "Indice", "#64d2ff"),
    "nvda": ("nvidia-xstock", "Nvidia", "Action", "#30b46c"),
    "aapl": ("apple-xstock", "Apple", "Action", "#8e8e93"),
    "msft": ("microsoft-xstock", "Microsoft", "Action", "#00a4ef"),
    "meta": ("meta-xstock", "Meta", "Action", "#0866ff"),
    "tsla": ("tesla-xstock", "Tesla", "Action", "#e31937"),
    "amzn": ("amazon-xstock", "Amazon", "Action", "#ff9900"),
    "googl": ("alphabet-xstock", "Alphabet (Google)", "Action", "#34a853"),
    "brk": ("berkshire-hathaway-xstock", "Berkshire Hathaway", "Action", "#6e4b9e"),
    "btc": ("bitcoin", "Bitcoin", "Crypto", "#ff9f0a"),
    "eth": ("ethereum", "Ethereum", "Crypto", "#627eea"),
    "sol": ("solana", "Solana", "Crypto", "#9945ff"),
    "gold": ("pax-gold", "Or", "Métal", "#d4b106"),
    "silver": ("kinesis-silver", "Argent (métal)", "Métal", "#a8b0b8"),
    "oil": ("united-states-oil-fund-ondo-tokenized", "Pétrole", "Matière première", "#3a3a3c"),
    "reit": ("vanguard-real-estate-etf-ondo-tokenized", "Immobilier américain", "Immobilier", "#bf5af2"),
    "tlt": ("ishares-20-year-treasury-bond-etf-ondo-tokenized-etf", "Obligations d’État US 20 ans", "Obligation", "#ac8e68"),
    "bill": ("ousg", "Bons du Trésor US (court terme)", "Placement prudent", "#c7c7cc"),
}
IDS = {k: v[0] for k, v in UNIVERSE.items()}
MIN_DAYS = 330  # un actif sans assez d'historique est laissé de côté (et signalé)
INFOS = ROOT / "infos.json"
START = pd.Timestamp("2026-12-28", tz="UTC")
CAPITAL, FEE = 1000.0, 0.0015
KEYS = list(IDS)  # réduit dans load() aux actifs qui ont assez d’historique
SKIPPED = []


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
    global KEYS
    closes, now, last_ts = {}, {}, None
    for k, cid in IDS.items():
        f = DATA / f"{k}.csv"
        if not offline or not f.exists():
            try:
                fetch(cid).to_csv(f, index=False)
            except Exception as e:  # un actif indisponible ne bloque pas les autres
                print(f"{k} : téléchargement impossible ({e})")
            time.sleep(4)
        if not f.exists():
            SKIPPED.append(k)
            continue
        df = pd.read_csv(f, parse_dates=["ts"])
        if len(df) < MIN_DAYS:
            SKIPPED.append(k)
            continue
        # garde-fou : un jeton d'action ou d'indice qui bouge de plus de 25 % en un jour = donnée douteuse
        jump = df["p"].pct_change().abs().max()
        if UNIVERSE[k][2] != "Crypto" and jump > 0.25:
            print(f"{k} : saut de {jump:.0%} en un jour, données écartées")
            SKIPPED.append(k)
            continue
        day = df[(df.ts.dt.hour == 0) & (df.ts.dt.minute == 0)].drop_duplicates("ts", keep="last")
        closes[k] = day.set_index("ts")["p"]
        now[k] = float(df["p"].iloc[-1])  # dernier prix connu (le point « en cours »)
        last_ts = max(last_ts, df["ts"].iloc[-1]) if last_ts is not None else df["ts"].iloc[-1]
    px = pd.DataFrame(closes).sort_index().ffill().dropna()
    KEYS = list(px.columns)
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


def eq():
    return 1 / len(KEYS)


def m_hold(h, ctx):
    return {k: eq() for k in KEYS} if ctx["first"] else {}


def m_dca(h, ctx):
    return {k: ("add", 100.0 / len(KEYS)) for k in KEYS} if first_or_monday(ctx) else {}


def m_rebal(h, ctx):
    return {k: eq() for k in KEYS} if first_or_monday(ctx) else {}


def m_momentum(h, ctx):
    if not first_or_monday(ctx):
        return {}
    perf = h.iloc[-1] / h.iloc[-31] - 1
    top = [k for k in perf.sort_values(ascending=False).index[:3] if perf[k] > 0]
    return {k: (1 / 3 if k in top else 0.0) for k in KEYS}


def fixed(weights):
    """Allocation fixe, remise d'aplomb le premier lundi de chaque mois."""
    def fn(h, ctx):
        if not (ctx["first"] or (ctx["t"].day_of_week == 0 and ctx["t"].day <= 7)):
            return {}
        w = {k: v for k, v in weights.items() if k in KEYS}
        tot = sum(w.values()) or 1
        return {k: w.get(k, 0) / tot for k in KEYS}
    return fn


def m_lowvol(h, ctx):
    """Chaque lundi : les 5 actifs qui ont le moins bougé sur 30 jours (et qui ne baissent pas)."""
    if not first_or_monday(ctx):
        return {}
    r = h.tail(31).pct_change().dropna()
    perf = h.iloc[-1] / h.iloc[-31] - 1
    ok = [k for k in r.std().sort_values().index if perf[k] >= 0][:5]
    return {k: (1 / 5 if k in ok else 0.0) for k in KEYS}


def slots(ctx, flags):
    """Méthodes « tout ou rien » par actif : 25 % du total quand le signal dit oui."""
    st = ctx["state"]
    out = {}
    for k, on in flags.items():
        if on is None:
            continue
        if ctx["first"] or st.get(k) != on:
            out[k] = eq() if on else 0.0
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
     ["Jour 1 : la même somme dans chaque actif suivi.", "Ensuite : rien, quoi qu’il arrive."],
     "La méthode de référence. Battre « acheter et garder » après frais, c’est très dur."),
    ("dca", "Investissement programmé", m_dca,
     "J’investis un petit montant chaque semaine, sans me poser de question.",
     ["Chaque lundi : 100 €, répartis sur tous les actifs suivis.", "Je ne vends jamais.", "Au bout de 10 semaines, tout est investi."],
     "Lisse le prix d’achat : on achète plus quand c’est bas, moins quand c’est haut."),
    ("rebal", "Rééquilibrage", m_rebal,
     "Je garde la même part dans chaque actif. Ce qui a monté, j’en vends ; ce qui a baissé, j’en rachète.",
     ["Chaque lundi : je remets chaque actif à parts égales."],
     "Une façon automatique d’« acheter bas et vendre haut »."),
    ("trend", "Suivi de tendance", m_trend,
     "Je suis la tendance : j’achète ce qui monte depuis des semaines, je sors de ce qui baisse.",
     ["Moyenne des 20 derniers jours au-dessus de celle des 50 jours : j’ai une part dans l’actif.", "En dessous : je vends tout cet actif."],
     "Rate souvent le début et la fin des mouvements, mais évite les longues chutes."),
    ("momentum", "Momentum", m_momentum,
     "Je mise sur les trois actifs qui ont le plus monté le mois dernier.",
     ["Chaque lundi : un tiers dans chacun des 3 actifs qui ont le plus monté en 30 jours.", "S’il n’y en a pas assez qui montent : le reste en liquide."],
     "Ce qui monte a tendance à continuer… jusqu’au jour où ça s’arrête net."),
    ("breakout", "Cassure", m_breakout,
     "J’achète quand le prix dépasse son plus haut des 20 derniers jours.",
     ["Nouveau plus haut sur 20 jours : une part dans l’actif.", "Nouveau plus bas sur 10 jours : je vends tout cet actif."],
     "La méthode des « Turtle traders » des années 1980, en version simple."),
    ("rsi", "Retour à la moyenne (RSI)", m_rsi,
     "J’achète ce qui a beaucoup trop baissé, en pariant sur un rebond.",
     ["RSI sous 30 (l’actif a chuté très vite) : une part dans l’actif.", "RSI au-dessus de 55 (rebond fait) : je revends."],
     "Le contraire du suivi de tendance : marche bien quand le marché fait des allers-retours."),
    ("bollinger", "Bandes de Bollinger", m_bollinger,
     "J’achète quand le prix sort très en dessous de sa zone habituelle.",
     ["Prix sous la bande basse (moyenne 20 jours − 2 écarts) : une part dans l’actif.", "Retour à la moyenne : je revends."],
     "Une autre façon d’acheter les excès de baisse."),
    ("6040", "Classique 60/40", fixed({"sp": 0.6, "tlt": 0.4}),
     "Le portefeuille des banques depuis 50 ans : 60 % d’actions, 40 % d’obligations.",
     ["60 % S&P 500, 40 % obligations d’État US.", "Remis d’aplomb chaque mois."],
     "Les obligations amortissent souvent les chutes de la Bourse (pas toujours)."),
    ("permanent", "Portefeuille permanent", fixed({"sp": 0.25, "tlt": 0.25, "gold": 0.25, "bill": 0.25}),
     "Un quart dans chaque famille, pour tenir dans toutes les situations : croissance, crise, inflation.",
     ["25 % actions, 25 % obligations longues, 25 % or, 25 % placement prudent.", "Remis d’aplomb chaque mois."],
     "Inventé par Harry Browne : vise à ne jamais trop perdre, pas à gagner beaucoup."),
    ("tech", "Géants de la tech", fixed({"nvda": 1, "aapl": 1, "msft": 1, "meta": 1, "amzn": 1, "googl": 1}),
     "Je parie sur les plus grandes entreprises technologiques américaines.",
     ["Parts égales : Nvidia, Apple, Microsoft, Meta, Amazon, Alphabet.", "Remis d’aplomb chaque mois."],
     "Très gagnant ces dernières années, mais tout repose sur un seul secteur."),
    ("crypto", "Tout crypto", fixed({"btc": 0.6, "eth": 0.3, "sol": 0.1}),
     "Uniquement des cryptomonnaies.",
     ["60 % Bitcoin, 30 % Ethereum, 10 % Solana.", "Remis d’aplomb chaque mois."],
     "Le plus risqué : peut gagner ou perdre beaucoup en quelques jours."),
    ("lowvol", "Faible volatilité", m_lowvol,
     "Je choisis les actifs les plus calmes, pour dormir tranquille.",
     ["Chaque lundi : parts égales dans les 5 actifs qui ont le moins bougé sur 30 jours, sans être en baisse."],
     "Les actifs calmes rapportent souvent presque autant, avec moins de frayeurs."),
]


# ---------- Méthodes ajoutées (lot 2) ----------
def ema(x, n):
    return x.ewm(span=n, adjust=False).mean()


def m_macd(h, ctx):
    flags = {}
    for k in KEYS:
        m = ema(h[k], 12) - ema(h[k], 26)
        flags[k] = bool(m.iloc[-1] > ema(m, 9).iloc[-1])
    return slots(ctx, flags)


def m_golden(h, ctx):
    return slots(ctx, {k: bool(h[k].tail(50).mean() > h[k].tail(200).mean()) for k in KEYS})


def m_dualmom(h, ctx):
    """Momentum double (Antonacci) : les 3 meilleurs sur 90 jours, s'ils battent le placement sans risque."""
    if not first_or_monday(ctx):
        return {}
    perf = h.iloc[-1] / h.iloc[-min(91, len(h))] - 1
    safe = "bill" if "bill" in KEYS else None
    hurdle = perf[safe] if safe else 0.0
    risky = [k for k in perf.drop(safe, errors="ignore").sort_values(ascending=False).index[:3] if perf[k] > hurdle]
    w = {k: (1 / 3 if k in risky else 0.0) for k in KEYS}
    if safe:
        w[safe] = (3 - len(risky)) / 3
    return w


def m_riskparity(h, ctx):
    """Parité des risques : chaque actif pèse autant en RISQUE (moins d'argent dans ce qui bouge beaucoup)."""
    if not (ctx["first"] or (ctx["t"].day_of_week == 0 and ctx["t"].day <= 7)):
        return {}
    vol = h.tail(61).pct_change().std().replace(0, np.nan)
    inv = (1 / vol).fillna(0)
    return (inv / inv.sum()).to_dict()


def m_voltarget(h, ctx):
    """Ciblage de volatilité : parts égales, mais moins investi quand le marché s'agite (cible 10 %/an)."""
    if not first_or_monday(ctx):
        return {}
    r = h.tail(31).pct_change().dropna().mean(axis=1)
    vol = r.std() * np.sqrt(365)
    expo = float(min(1.0, 0.10 / vol)) if vol > 0 else 1.0
    return {k: expo / len(KEYS) for k in KEYS}


def m_dip(h, ctx):
    """Acheter les replis : l'actif est 10 % sous son plus haut d'un mois → j'achète ; nouveau plus haut → je revends."""
    st, flags = ctx["state"], {}
    for k in KEYS:
        hi = h[k].tail(30).max()
        p = h[k].iloc[-1]
        was = st.get(k, False)
        flags[k] = True if (not was and p <= hi * 0.90) else False if (was and p >= hi * 0.99) else (was if ctx["first"] else None)
    return slots(ctx, flags)


def m_contrarian(h, ctx):
    """À contre-courant : chaque lundi, les 3 actifs qui ont le plus baissé sur la semaine (pari sur un rebond)."""
    if not first_or_monday(ctx):
        return {}
    perf = h.iloc[-1] / h.iloc[-8] - 1
    low = list(perf.sort_values().index[:3])
    return {k: (1 / 3 if k in low else 0.0) for k in KEYS}


def m_stoch(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        w = h[k].tail(14)
        rng = w.max() - w.min()
        kk = 100 * (w.iloc[-1] - w.min()) / rng if rng > 0 else 50
        was = st.get(k, False)
        flags[k] = True if (not was and kk < 20) else False if (was and kk > 80) else (was if ctx["first"] else None)
    return slots(ctx, flags)


def m_grid(h, ctx):
    """Grille : 3 paliers par actif. −3 % → j'achète un palier ; +3 % → j'en revends un."""
    st, out = ctx["state"], {}
    for k in KEYS:
        p = h[k].iloc[-1]
        if ctx["first"]:
            st[k] = [1, p]
            out[k] = eq() / 3
            continue
        lvl, ref = st[k]
        old = lvl
        while p <= ref * 0.97 and lvl < 3:
            lvl, ref = lvl + 1, ref * 0.97
        while p >= ref * 1.03 and lvl > 0:
            lvl, ref = lvl - 1, ref * 1.03
        st[k] = [lvl, ref]
        if lvl != old:
            out[k] = eq() * lvl / 3
    return out


def m_season(h, ctx):
    """Saisonnalité (« Sell in May ») : investi de novembre à avril, à l'abri de mai à octobre."""
    if not (ctx["first"] or ctx["t"].day == 1):
        return {}
    inside = ctx["t"].month in (11, 12, 1, 2, 3, 4)
    safe = "bill" if "bill" in KEYS else None
    risky = [k for k in KEYS if k != safe]
    w = {k: (1 / len(risky) if inside else 0.0) for k in risky}
    if safe:
        w[safe] = 0.0 if inside else 1.0
    return w


PAIRS = [("btc", "eth"), ("gold", "silver"), ("sp", "qqq"), ("nvda", "msft")]


def m_pairs(h, ctx):
    """Trading de paires : dans chaque duo d'actifs qui bougent ensemble, je garde celui qui est en retard."""
    pairs = [(a, b) for a, b in PAIRS if a in KEYS and b in KEYS]
    if not pairs or not first_or_monday(ctx):
        return {}
    st, w = ctx["state"], {k: 0.0 for k in KEYS}
    for a, b in pairs:
        lr = np.log(h[a] / h[b]).tail(60)
        z = (lr.iloc[-1] - lr.mean()) / lr.std() if lr.std() > 0 else 0
        pick = b if z > 1 else a if z < -1 else st.get((a, b), None)
        st[(a, b)] = pick
        for k in ([pick] if pick else [a, b]):
            w[k] += (1 / len(pairs)) / (1 if pick else 2)
    return w


EXTRA = [
    ("macd", "Croisement MACD", m_macd,
     "J’utilise l’indicateur MACD, très suivi par les traders, pour repérer quand la tendance tourne.",
     ["MACD au-dessus de sa ligne de signal : une part dans l’actif.", "En dessous : je vends cet actif."],
     "Réagit plus vite que les moyennes simples, mais donne plus de faux signaux."),
    ("golden", "Croix dorée 50/200", m_golden,
     "La « croix dorée » : la tendance de fond est bonne quand la moyenne 50 jours passe au-dessus de la 200 jours.",
     ["Moyenne 50 jours au-dessus de la 200 jours : une part dans l’actif.", "En dessous (« croix de la mort ») : je vends."],
     "Très lente : peu d’opérations, rate les débuts de hausse. Test un peu faussé : moins de 200 jours d’historique au départ."),
    ("dualmom", "Momentum double", m_dualmom,
     "Je prends les 3 meilleurs actifs sur 3 mois, mais seulement s’ils font mieux que le placement sans risque.",
     ["Chaque lundi : un tiers dans chacun des 3 meilleurs sur 90 jours.", "S’ils font moins bien que les bons du Trésor : je mets cette part dans les bons du Trésor."],
     "Méthode de Gary Antonacci : vise à éviter les grosses chutes."),
    ("riskparity", "Parité des risques", m_riskparity,
     "Chaque actif pèse autant en risque : moins d’argent dans ce qui bouge beaucoup, plus dans ce qui est calme.",
     ["Chaque mois : part de chaque actif inversement proportionnelle à ses mouvements des 60 derniers jours."],
     "La méthode des grands fonds comme Bridgewater, en version simple."),
    ("voltarget", "Ciblage de volatilité", m_voltarget,
     "Parts égales, mais j’investis moins quand le marché devient agité.",
     ["Chaque lundi : je vise des mouvements d’environ 10 % par an.", "Marché calme : tout investi. Marché agité : une partie reste de côté."],
     "Réduit les frayeurs, mais peut rater les rebonds rapides."),
    ("dip", "Acheter les replis", m_dip,
     "« Buy the dip » : j’achète quand un actif est tombé de 10 % sous son plus haut du mois.",
     ["10 % sous le plus haut des 30 derniers jours : une part dans l’actif.", "De retour près de son plus haut : je revends."],
     "Marche bien dans un marché qui monte, mal dans une vraie chute."),
    ("contrarian", "À contre-courant", m_contrarian,
     "Chaque semaine, j’achète les 3 actifs qui ont le plus baissé, en pariant sur un rebond.",
     ["Chaque lundi : un tiers dans chacun des 3 plus gros perdants de la semaine."],
     "L’inverse du momentum. Risqué si la baisse continue."),
    ("stoch", "Stochastique", m_stoch,
     "J’achète quand le prix est tout en bas de sa fourchette des 2 dernières semaines.",
     ["Stochastique sous 20 : une part dans l’actif.", "Au-dessus de 80 : je revends."],
     "Un indicateur classique d’analyse technique, cousin du RSI."),
    ("grid", "Grille", m_grid,
     "Je place des paliers d’achat et de vente : j’achète un peu à chaque baisse, je revends un peu à chaque hausse.",
     ["Chaque actif a 3 paliers. Jour 1 : 1 palier acheté.", "Baisse de 3 % : j’achète un palier. Hausse de 3 % : j’en revends un."],
     "Très populaire en crypto. Gagne dans les allers-retours, souffre dans les grosses tendances."),
    ("season", "Saisonnalité", m_season,
     "Le dicton « Sell in May and go away » : investi de novembre à avril, à l’abri de mai à octobre.",
     ["De novembre à avril : parts égales dans tout.", "De mai à octobre : tout dans les bons du Trésor."],
     "Un effet observé sur un siècle de Bourse, mais loin d’être fiable chaque année."),
    ("pairs", "Trading de paires", m_pairs,
     "Dans chaque duo d’actifs qui bougent ensemble, je garde celui qui a pris du retard.",
     ["Duos : Bitcoin/Ethereum, or/argent, S&P 500/Nasdaq, Nvidia/Microsoft.", "Chaque lundi : si l’écart est inhabituel, je passe sur celui qui est en retard."],
     "Une version simple de « l’arbitrage statistique » des fonds quantitatifs."),
]


# ---------- Méthodes « nerveuses » (ajoutées le 30 déc. à la demande, départ le 31 déc.) ----------
# Plus de mises, moins de liquide. Elles démarrent après leur création : aucune n'a vu les prix
# de son propre départ. Mêmes frais que les autres.
NERV_START = pd.Timestamp("2026-12-31", tz="UTC")


def slots_big(ctx, flags, w, maxn):
    """Comme slots(), mais avec une grosse part (w du total) et au plus maxn positions."""
    st = ctx["state"]
    held = {k for k, v in st.items() if v is True}
    out = {}
    for k, on in flags.items():
        if on is None or st.get(k, False) == on:
            continue
        if on and len(held) >= maxn:
            continue
        out[k] = w if on else 0.0
        st[k] = on
        (held.add if on else held.discard)(k)
    return out


def m_rsi_nerv(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        r = rsi(h[k]).iloc[-1]
        was = st.get(k, False)
        flags[k] = True if (not was and r < 40) else False if (was and r > 50) else None
    return slots_big(ctx, flags, 0.24, 4)


def m_boll_nerv(h, ctx):
    st, flags = ctx["state"], {}
    for k in KEYS:
        s = h[k].tail(20)
        p, mid, sd = h[k].iloc[-1], s.mean(), s.std()
        was = st.get(k, False)
        flags[k] = True if (not was and p < mid - 1.5 * sd) else False if (was and p > mid) else None
    return slots_big(ctx, flags, 0.24, 4)


def m_swing(h, ctx):
    """Mode nerveux : −1,5 % en un jour → gros achat ; +2 % → je vends tout ; −5 % → je coupe."""
    st, out = ctx["state"], {}
    ent = st.setdefault("entry", {})
    p, prev = h.iloc[-1], h.iloc[-2]
    for k in list(ent):
        if p[k] >= ent[k] * 1.02 or p[k] <= ent[k] * 0.95:
            out[k] = 0.0
            del ent[k]
    drops = (p / prev - 1).sort_values()
    for k, d in drops.items():
        if len(ent) >= 3 or d > -0.015:
            break
        if k not in ent and k not in out:
            out[k] = 0.31
            ent[k] = p[k]
    return out


def m_express(h, ctx):
    """Momentum express : chaque jour, presque tout sur les 2 actifs qui montent le plus sur 3 jours."""
    perf = h.iloc[-1] / h.iloc[-4] - 1
    top = [k for k in perf.sort_values(ascending=False).index[:2] if perf[k] > 0]
    return {k: (0.47 if k in top else 0.0) for k in KEYS}


NERVOUS = [
    ("rsinerv", "RSI nerveux", m_rsi_nerv,
     "Le RSI, en plus impatient : j’achète dès qu’un actif est « un peu trop bas », avec de grosses parts.",
     ["RSI sous 40 : j’achète pour 24 % du portefeuille (4 actifs au maximum).", "RSI au-dessus de 50 : je revends tout l’actif."],
     "Plus d’opérations que le RSI classique, donc plus de frais. Démarre le 31 déc."),
    ("bollnerv", "Bollinger nerveux", m_boll_nerv,
     "Les bandes de Bollinger, plus serrées : j’achète dès que le prix sort un peu par le bas.",
     ["Prix sous la bande basse serrée (moyenne 20 jours − 1,5 écart) : 24 % du portefeuille (4 actifs maximum).", "Retour au-dessus de la moyenne : je revends."],
     "Plus de signaux, mais plus de faux signaux. Démarre le 31 déc."),
    ("swing", "Mode nerveux", m_swing,
     "Je fonce sur ce qui vient de chuter et je prends vite mes gains : peu d’argent de côté.",
     ["Un actif perd 1,5 % ou plus en un jour : j’achète pour 31 % du portefeuille (3 actifs maximum).", "+2 % depuis mon achat : je vends tout.", "−5 % depuis mon achat : je coupe la perte."],
     "Très risqué : si la baisse continue, les pertes arrivent vite. Démarre le 31 déc."),
    ("express", "Momentum express", m_express,
     "Chaque jour, je mets presque tout sur les 2 actifs qui montent le plus en ce moment.",
     ["Chaque jour : 47 % dans chacun des 2 actifs qui ont le plus monté sur 3 jours.", "Si rien ne monte : tout de côté."],
     "Le plus agressif : énormément d’opérations et de frais, gros gains ou grosses pertes. Démarre le 31 déc."),
]


# ---------- Méthode « Selon les infos » ----------
# Ses opérations sont décidées par Claude à chaque relevé, d'après l'actualité
# (économie, géopolitique, lois et régulation, résultats d'entreprises…) confirmée
# par plusieurs sources sérieuses. Elles sont écrites dans methodes/infos.json :
# {"orders": [{"at": "2026-12-28T09:47:00+01:00", "a": "btc", "type": "achat", "eur": 100,
#   "price": 49768, "why": "…", "src": [["nom", "https://…"]]}, {"type": "vente", "part": 0.5, …}]}
INFOS_RULES = [
    "Une info importante et confirmée par au moins 2 sources sérieuses : j’agis sur l’actif concerné.",
    "Bonne nouvelle (loi favorable, résultats, accord, baisse des taux…) : j’achète 100 à 150 €.",
    "Mauvaise nouvelle (sanction, guerre, enquête, mauvais chiffres…) : je vends la moitié ou tout.",
    "Rumeur, source unique ou info déjà vieille : je ne fais rien.",
    "Jamais plus de 30 % dans un actif, toujours au moins 10 % de côté.",
]


def infos_portfolio(now: pd.Series) -> dict:
    raw = json.loads(INFOS.read_text()) if INFOS.exists() else {}
    orders, avoided = raw.get("orders", []), raw.get("avoided", [])
    cash, units, trades = CAPITAL, {}, []
    for o in sorted(orders, key=lambda o: o["at"]):
        k, p = o["a"], float(o["price"])
        if o["type"] == "achat":
            eur = min(float(o["eur"]), cash)
            units[k] = units.get(k, 0) + eur * (1 - FEE) / p
            cash -= eur
        else:
            u = units.get(k, 0) * float(o.get("part", 1))
            units[k] = units.get(k, 0) - u
            eur = u * p
            cash += eur * (1 - FEE)
        t = pd.Timestamp(o["at"])
        trades.append({"d": fr(t), "a": k, "s": o["type"], "eur": round(eur, 2), "why": o.get("why", ""), "src": o.get("src", [])})
    price = lambda k: float(now[k]) if k in now.index else next(float(o["price"]) for o in reversed(orders) if o["a"] == k)
    pos = {k: round(u * price(k), 2) for k, u in units.items() if u * price(k) > 0.5}
    val = cash + sum(v * (1 - FEE) for v in pos.values())
    return {"id": "infos", "name": "Selon les infos", "idea": "J’achète et je vends selon l’actualité : économie, géopolitique, lois, résultats d’entreprises.",
            "rules": INFOS_RULES, "note": "C’est moi qui décide à chaque relevé, à partir de mes recherches. Impossible à tester honnêtement sur le passé.",
            "value": round(val, 2), "cash": round(cash, 2), "pos": pos, "trades": trades[::-1][:10], "ntrades": len(trades), "test": None,
            "avoided": [{"d": fr(pd.Timestamp(x["at"])), "a": x["a"], "why": x["why"], "src": x.get("src", [])} for x in avoided[::-1][:5]]}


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


MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]


def fr(t):
    return f"{t.day} {MOIS[t.month - 1]}"


def build(offline: bool) -> dict:
    px, now, last_ts = load(offline)
    test_start = px.index[60]  # 60 jours d'historique pour chauffer les indicateurs
    test_end = px.index[px.index < START][-1]
    out = []
    for mid, name, fn, idea, rules, note in METHODS + EXTRA + NERVOUS:
        mstart = NERV_START if fn in [x[2] for x in NERVOUS] else START
        cash, units, trades, _ = simulate(px, fn, mstart)
        live = value(cash, units, now)
        pos = {k: round(units[k] * now[k], 2) for k in KEYS if units[k] * now[k] > 0.5}
        tc, tu, ttr, tcurve = simulate(px, fn, test_start, test_end)
        tval = value(tc, tu, px.loc[test_end])
        wk = tcurve[::7] + [tcurve[-1]]
        out.append({
            "id": mid, "name": name, "idea": idea, "rules": rules, "note": note, "start": fr(mstart),
            "nerv": mstart == NERV_START,
            "value": round(live, 2), "cash": round(cash, 2), "pos": pos,
            "trades": [{"d": fr(t), "a": k, "s": s, "eur": round(e, 2)} for t, k, s, e, _ in trades[-8:]][::-1],
            "ntrades": len(trades),
            "test": {"ret": round((tval / CAPITAL - 1) * 100, 1), "dd": round(max_dd([v for _, v in tcurve]), 1),
                     "n": len(ttr), "curve": [round(v, 1) for _, v in wk]},
        })
    out.append(infos_portfolio(now))
    hold = next(m for m in out if m["id"] == "hold")["test"]
    return {
        "at": f"{fr(last_ts)} {last_ts.tz_convert('Europe/Paris'):%H h %M}",
        "start": fr(START), "testFrom": fr(test_start), "testTo": fr(test_end),
        "holdTest": hold["ret"], "methods": out,
        "assets": {k: {"n": UNIVERSE[k][1], "g": UNIVERSE[k][2], "c": UNIVERSE[k][3]} for k in KEYS},
        "skipped": [UNIVERSE[k][1] for k in SKIPPED],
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
        t = m["test"]
        print(f"{m['name']:<28} {m['value']:>8.2f} €  ({m['ntrades']} op.)   " + (f"test an passé : {t['ret']:+.1f} %  ({t['n']} op., pire baisse {t['dd']} %)" if t else "pas de test"))
    if d["skipped"]:
        print("Laissés de côté (pas assez d’historique) :", ", ".join(d["skipped"]))
