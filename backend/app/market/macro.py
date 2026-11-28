"""Macro & global context from the price store. Correlations are shown as correlations — never as causes."""
from __future__ import annotations

from datetime import datetime, timezone

import numpy as np

from . import store

UNAVAILABLE = {
    "RBI repo rate & policy decisions": "No licensed machine-readable feed connected (RBI publishes press releases; add an RBI/DBIE integration).",
    "India CPI inflation": "MOSPI releases not integrated.",
    "India GDP / IIP": "MOSPI releases not integrated.",
    "India 10Y G-Sec yield": "No free licensed source in the current data provider.",
    "FII / DII flows": "Not available from the current source; never inferred from prices.",
    "US Fed decisions / economic calendar": "No economic-calendar feed integrated.",
}


def overview() -> dict:
    names = list(store.MACRO)
    syms = list(store.MACRO.values())
    sectors = {"NIFTY 50": "^NSEI", **store.SECTOR_INDICES}
    dates, cl = store.closes_frame([*syms, *sectors.values()])
    indicators = []
    for n, s in zip(names, syms):
        c = cl[s]
        ok = ~np.isnan(c)
        if ok.sum() < 30:
            indicators.append({"name": n, "symbol": s, "status": "unavailable"})
            continue
        v = c[ok]
        d = [x for x, k in zip(dates, ok) if k]
        ch = lambda k: round(float((v[-1] / v[-1 - k] - 1) * 100), 2) if len(v) > k else None
        indicators.append({"name": n, "symbol": s, "status": "ok", "value": round(float(v[-1]), 3), "date": d[-1],
                           "change_1m_pct": ch(21), "change_3m_pct": ch(63), "change_1y_pct": ch(252),
                           "trend": "up" if v[-1] > v[-50:].mean() else "down", "source": "Yahoo Finance (unofficial, end-of-day)",
                           "spark": [round(float(x), 3) for x in v[-120::3]]})
    # 1-year correlation of daily returns: sector index vs macro series (same dates only)
    corr = []
    for sn, ss in sectors.items():
        row = {"sector": sn}
        for n, s in zip(names, syms):
            a, b = cl[ss], cl[s]
            m = ~np.isnan(a) & ~np.isnan(b)
            a, b = a[m][-253:], b[m][-253:]
            if len(a) > 120:
                ra, rb = np.diff(np.log(a)), np.diff(np.log(b))
                row[n] = round(float(np.corrcoef(ra, rb)[0, 1]), 2)
        corr.append(row)
    return {"as_of": datetime.now(timezone.utc).isoformat(), "indicators": indicators, "sector_correlations_1y": corr, "unavailable": UNAVAILABLE,
            "note": "Correlations of daily returns over the last year describe co-movement only. They do not show that one causes the other and can change quickly."}
