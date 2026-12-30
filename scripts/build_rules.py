# -*- coding: utf-8 -*-
"""지역별 가격 규칙(data/area_rules.json) 만들기

배수 = 땅값(매매가 − 건물 잔존가치) ÷ 거래 때 공시지가.
전체 → 구(서울 외는 시) → 동 순서로 규칙을 좁혀 가고, 거래가 적은 곳은 윗단계 규칙을 빌려 쓴다.
최근 거래일수록 비중이 크고(1.5년마다 절반), 5년이 넘은 거래는 쓰지 않는다.
해마다의 상승 추세는 다음 해로 이어지지 않아(시험 결과) 규칙에 넣지 않고, 최근 수준만 쓴다.

사용: python3 scripts/build_rules.py [--asof YYYY-MM-DD] [--out 경로]   (numpy 필요)
"""
import argparse
import collections
import datetime
import json
import math
import os
import re
import statistics as st

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY = 3.305785
COST = [("판매", 2.6e6), ("업무", 2.7e6), ("제1종근린", 2.3e6), ("제2종근린", 2.3e6), ("숙박", 2.8e6),
        ("교육", 2.4e6), ("공장", 1.5e6), ("창고", 1.4e6), ("위험물", 1.5e6), ("자동차", 1.8e6)]
FEATS = ["공시지가 높은 자리", "큰 대지", "높은 용적", "신축(5년)", "준신축(15년)", "노후(35년)", "로변",
         "도로 미확인", "상업지역", "3종일반주거", "준주거·준공업", "공장·창고"]
YEARS, HALF, RIDGE, RIDGE_DONG, LEVEL = 5.0, 1.5, 20.0, 40.0, 2.0


def growth():
    """구별 공시지가 누적 상승률(로그). 없으면 연도를 맞추지 않는다"""
    p = os.path.join(ROOT, "data", "gongsi_growth.json")
    if not os.path.exists(p):
        return lambda sg, a, b: 0.0
    with open(p, encoding="utf-8") as f:
        G = json.load(f)

    def g(sg, a, b):
        c = G["cum"].get(sg)
        return c[str(min(G["last"], b))] - c[str(max(G["first"], a))] if c else 0.0
    return g


def price_year(d):
    """그날 쓰는 공시지가의 연도(5~12월 그해, 1~4월 전년)"""
    return int(d[:4]) - (0 if int(d[5:7]) >= 5 else 1)


def road_class(a):
    ws = [w for w in re.sub(r"\(.*", "", a or "").split() if re.search(r"(대로|로|길)$", w)]
    return "" if not ws else "대로" if ws[-1].endswith("대로") else "로" if ws[-1].endswith("로") else "길"


def region(c):
    return c[:5] if c[:2] == "11" else c[:4]


def load(asof):
    seen, out, up = {}, [], growth()
    for fn in sorted(os.listdir(os.path.join(ROOT, "data"))):
        if not re.match(r"deals_\d{4}\.json$", fn):
            continue
        with open(os.path.join(ROOT, "data", fn), encoding="utf-8") as f:
            for r in json.load(f):
                if len(r) < 27 or not r[25] or r[14] or not (r[8] and r[7]) or r[3] >= asof:
                    continue
                if "직거래" in (r[10] or "") or r[4] == "토지" or not (r[9] and r[6]):
                    continue
                yr, u = int(r[3][:4]), r[5] or ""
                life = 40 if "공장" in u else 35 if "창고" in u else 45
                rate = max(0.1, min(1, 1 - 0.9 * max(0, yr - r[6]) / life))
                b = next((v for k, v in COST if k in u), 2.4e6) * r[9] * rate / 1e4
                land = (r[7] - min(b, r[7] * 0.8)) / (r[8] / PY)
                if land <= 30:
                    continue
                t = datetime.date.fromisoformat(r[3]).toordinal() / 365.25
                k = (r[0], r[2], round(r[8], 1), round(r[9], 1), r[7])
                if "*" not in (r[2] or "*") and k in seen and t - seen[k]["t"] <= 0.5:
                    out.remove(seen[k])   # 정정·재신고는 최신 1건만
                # 공시지가를 규칙 만드는 날의 연도로 맞춘다(서울)
                g = math.log(float(r[25]) * PY / 1e4) + up(r[0][:5], price_year(r[3]), price_year(asof))
                x = dict(c=r[0], t=t, g=g, y=math.log(land) - g, la=r[8], far=r[9] / r[8], age=max(0, yr - r[6]),
                         rc=road_class(r[16]), z=r[13] or "", plant=bool(re.search("공장|창고", u)))
                seen[k] = x
                out.append(x)
    return out


def feat(x, base):
    z = x["z"]
    return [x["g"] - base, math.log(x["la"] / 250), math.log(min(max(x["far"], 0.2), 12) / 2), float(x["age"] <= 5),
            float(5 < x["age"] <= 15), float(x["age"] >= 35), float(x["rc"] in ("대로", "로")), float(x["rc"] == ""),
            float(z in ("일반상업", "중심상업")), float(z == "제3종일반주거"),
            float(z in ("준주거", "준공업", "근린상업", "유통상업")), float(x["plant"])]


def irls(X, r, w0, P, n):
    w = w0.copy()
    for _ in range(n):
        c = np.linalg.solve((X * w[:, None]).T @ X + P, (X * w[:, None]).T @ r)
        w = w0 / np.maximum(0.06, abs(r - X @ c)) * 0.2
    return c


def fit(L, t0):
    L = [x for x in L if 0 < t0 - x["t"] <= YEARS]
    dong, reg = collections.defaultdict(list), collections.defaultdict(list)
    for x in L:
        dong[x["c"]].append(x["g"])
        reg[region(x["c"])].append(x["g"])
    allm = st.median(x["g"] for x in L)
    rb = {k: st.median(v) for k, v in reg.items()}
    db = {k: (st.median(v) * len(v) + rb[region(k)] * 3) / (len(v) + 3) for k, v in dong.items()}
    X = np.array([[1] + feat(x, db[x["c"]]) for x in L])
    y = np.array([x["y"] for x in L])
    w0 = np.array([0.5 ** ((t0 - x["t"]) / HALF) for x in L])
    p = X.shape[1]
    P = np.eye(p)
    P[0, 0] = 1e-3
    b0 = irls(X, y, w0, P, 20)
    r = y - X @ b0
    out = [b0]
    for key, ridge, least in ((region, RIDGE, 1), (lambda c: c, RIDGE_DONG, 3)):
        P = np.eye(p) * ridge
        P[0, 0] = LEVEL
        ix = collections.defaultdict(list)
        for i, x in enumerate(L):
            ix[key(x["c"])].append(i)
        B = {k: irls(X[I], r[I], w0[I], P, 12) for k, I in ix.items() if len(I) >= least}
        z = np.zeros(p)
        r = r - np.array([X[i] @ B.get(key(x["c"]), z) for i, x in enumerate(L)])
        out.append(B)
    rd = lambda v: [round(float(a), 3) for a in v]
    return dict(all=rd(out[0]), reg={k: rd(v) for k, v in out[1].items()}, dong={k: rd(v) for k, v in out[2].items()},
                base=dict(all=round(allm, 3), reg={k: round(v, 3) for k, v in rb.items()}, dong={k: round(v, 3) for k, v in db.items()}),
                n={k: len(v) for k, v in dong.items()})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--asof", default=(datetime.date.today() + datetime.timedelta(days=1)).isoformat())
    ap.add_argument("--out", default=os.path.join(ROOT, "data", "area_rules.json"))
    a = ap.parse_args()
    L = load(a.asof)
    t0 = datetime.date.fromisoformat(a.asof).toordinal() / 365.25
    # 서울은 실제 공시지가, 서울 외는 대부분 추정 공시지가라 규칙을 따로 만든다
    res = dict(meta=dict(asof=a.asof, feats=FEATS, years=YEARS, half=HALF),
               seoul=fit([x for x in L if x["c"][:2] == "11"], t0), other=fit([x for x in L if x["c"][:2] != "11"], t0))
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    print("AREA_RULES", len(L), "건 · 동", len(res["seoul"]["dong"]) + len(res["other"]["dong"]), os.path.getsize(a.out), "bytes")


if __name__ == "__main__":
    main()
