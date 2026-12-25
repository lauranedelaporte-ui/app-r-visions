"""Vérifie l'absence de look-ahead : ajouter des données futures ne change rien au passé."""
import numpy as np

from src.demo_data import main as make_demo
from src.fetch import load
from src.regimes import ROOT, features, regime_frame, train
from src.strategy import decisions
from src.backtest import simulate


def test_futur_ne_change_pas_le_passe():
    make_demo()
    feat = features(load(ROOT / "data" / "demo_hourly.csv"))
    bundle = train(feat.iloc[:1000], seeds=range(2))
    court = regime_frame(bundle, feat.iloc[:1200])
    long = regime_frame(bundle, feat)
    assert np.allclose(court["prob"].to_numpy(), long["prob"].to_numpy()[:1200])
    assert (court["regime"].to_numpy() == long["regime"].to_numpy()[:1200]).all()


def test_decision_appliquee_a_t_plus_1():
    feat = features(load(ROOT / "data" / "demo_hourly.csv"))
    bundle = train(feat.iloc[:1000], seeds=range(2))
    d = decisions(regime_frame(bundle, feat)).iloc[1000:1100].copy()
    d["position"] = 0.0
    d.iloc[-1, d.columns.get_loc("position")] = 1.0  # position prise à la toute dernière barre
    assert abs(simulate(d)["rendement_%"]) < 1e-9  # elle ne peut rien rapporter : pas de barre t+1
