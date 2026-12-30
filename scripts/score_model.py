# -*- coding: utf-8 -*-
"""가격검토 산식 채점: 실제 거래를 '팔리기 전날까지의 자료'만으로 다시 계산해 실제 매매가와 비교한다.

사이트 화면(address.html)의 계산 함수를 그대로 불러 쓰므로 화면과 채점 결과가 어긋나지 않는다.
매달 1일 GitHub Actions(.github/workflows/monthly-score.yml)가 돌려 data/accuracy.json 을 새로 쓴다.
- months : 달마다의 중위 오차, 10% 이내 비율, 범위 안에 든 비율(그 달 이전 6개월로 맞춘 폭으로 계산)
- range  : 다음 달에 쓸 가격 범위 폭(최근 6개월 실제 거래로 다시 맞춤)
- misses : 최근 3개월에 두 배 넘게 틀린 거래(등기부로 특이 사정을 확인할 후보)
같은 채점 결과로 물건별 자동 보정과 신뢰 등급·보수값 배율(data/adjust.json)도 다시 배운다.
accuracy.json 의 수치는 그 거래 이전 자료로만 배운 보정을 얹어 잰 값이다(자기 답을 보고 맞힌 값이 아님).

사용: python3 scripts/score_model.py [--months 48] [--raw 결과.json]
필요: playwright, numpy, scikit-learn, 크롬
"""
import argparse
import collections
import contextlib
import datetime
import functools
import http.server
import json
import math
import os
import subprocess
import sys
import tempfile
import statistics as st
import threading

CAL = 6                  # 범위 폭을 맞추는 기간(개월)
QL, QH = 0.085, 0.915    # 표본이 적은 몫을 감안해 80%보다 조금 넓게 잡는다
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

JS = """([r, g, rq, odd]) => {
  const { S, DC, LAND, RULES, ODD, ADJ } = __T;
  ADJ.raw = true;   // 보정 없이 계산하고, 학습에 쓸 입력값만 받는다
  const all = __T.all || (__T.all = DC.deals);
  const base = all.find(d => d.pn === r[1] && d.d === r[3] && d.p === r[7]);
  if (!base) return null;
  if (odd) Object.assign(ODD, odd);
  const c90 = new Date(new Date(r[3]) - 90 * 864e5).toISOString().slice(0, 10);
  if (__T.key !== r[1] + r[3] + r[7]) {
    __T.cut = all.filter(d => d.d < r[3] && !(d.pn === r[1] && d.d > c90)); __T.key = r[1] + r[3] + r[7];
  }
  DC.deals = __T.cut;
  DC.latestDealDate = __T.cut.length ? __T.cut[0].d : null;   // 기준일도 매매 직전으로
  __T.lm = __T.lm || LAND.data.latestMonth;
  const ym = r[3].slice(0, 4) + r[3].slice(5, 7);
  LAND.data.latestMonth = ym < __T.lm ? ym : __T.lm;
  RULES.data = window.RQ[rq]; S.asofDate = r[3];
  S.hasTarget = true; S.lookupState = 'ok'; S.picksTouched = false; S.selectedPicks = {}; S.parcels = []; S.ownOff = '';
  S.roadAsked = base.addr;
  S.targetDeal = Object.assign({}, base, { p: 0, lppp: 0, d: '', landUse: r[13] + '지역', road: r[16], gongsiPpp: g * 3.305785 / 10000 });
  S.targetLat = base.lat; S.targetLng = base.lng; S.addr = base.addr;
  __T.computeNearby();
  const v = __T.computeValuation();
  DC.deals = all;
  DC.latestDealDate = all[0].d;
  if (!v || !v.hasArea) return null;
  return { a: base.shortAddr, d: r[3], act: r[7] / 1e4, est: v.totalNoFix / 1e4, f: v.adj ? v.adj.f : null, key: v.adj ? v.adj.key : '', ow: v.own ? v.own.w : 0, lo: v.rangeLo / 1e4, hi: v.rangeHi / 1e4,
    own: v.own ? v.own.yrs : null, n: v.picks.length, odd: v.picks.filter(p => p.odd).length,
    ru: v.rangeU };
}"""


def cases(lo, hi):
    out = []
    for y in range(int(lo[:4]), int(hi[:4]) + 1):
        with open(os.path.join(ROOT, "data", f"deals_{y}.json"), encoding="utf-8") as f:
            for r in json.load(f):
                if len(r) < 27 or not lo <= r[3] <= hi or r[4] == "토지" or "*" in (r[2] or "*") or r[14]:
                    continue
                if not (r[1] and r[6] and r[9] and r[13]) or r[16] in ("", "-") or "직거래" in (r[10] or ""):
                    continue
                out.append(r)
    return out


def quarter(d):
    return f"{d[:4]}-{(int(d[5:7]) - 1) // 3 * 3 + 1:02d}-01"


@contextlib.contextmanager
def page():
    from playwright.sync_api import sync_playwright

    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
        pg = b.new_page(viewport={"width": 430, "height": 1900}, device_scale_factor=2)
        pg.errors = []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.route(lambda u: "127.0.0.1" not in u, lambda r: r.abort())
        pg.goto(f"http://127.0.0.1:{srv.server_port}/address.html?score=1&address=서울특별시 서초구 양재동 5-1", wait_until="domcontentloaded")
        pg.wait_for_function("window.__T && __T.DC.deals && __T.DC.deals.length && __T.LAND.data", timeout=90000)
        pg.wait_for_timeout(9000)
        # 화면은 대상지 주변 시군구만 받으므로, 채점은 전체 거래를 따로 받는다
        pg.evaluate("() => __T.DC.loadData().then(() => 1)")
        pg.evaluate("() => __T.DC.loadHistory().then(() => 1)")
        yield pg
        b.close()
    srv.shutdown()


def run(C, variants=({},)):
    """거래마다 화면 계산을 돌린다. variants 는 시험용(특이거래 설정 등)"""
    qs = sorted({quarter(r[3]) for r in C})
    rq = {}
    with tempfile.TemporaryDirectory() as t:
        for q in qs:
            fn = os.path.join(t, q + ".json")
            subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_rules.py"), "--asof", q, "--out", fn], check=True, stdout=subprocess.DEVNULL)
            with open(fn, encoding="utf-8") as f:
                rq[q] = json.load(f)
    out = [{} for _ in variants]
    with page() as pg:
        pg.evaluate("q => { window.RQ = q; return 1 }", rq)
        for r in C:
            for i, v in enumerate(variants):
                x = pg.evaluate(JS, [r, r[25] or 0, quarter(r[3]), v or None])
                if x:
                    x.update(c=r[0], gsrc=r[26] or "", noG=not r[25], by=r[11], sl=r[15], g=r[25], la=r[8], ba=r[9], yb=r[6], z=r[13], use=r[5])
                    out[i][f"{r[1]}|{r[3]}|{r[7]}"] = x
        if pg.errors:
            print("화면 오류", pg.errors[:3], file=sys.stderr)
    return out


def shift(m, n):
    k = int(m[:4]) * 12 + int(m[5:7]) - 1 + n
    return f"{k // 12}-{k % 12 + 1:02d}"


def quant(v, q):
    v = sorted(v)
    i = q * (len(v) - 1)
    a = int(i)
    return v[a] + (v[min(a + 1, len(v) - 1)] - v[a]) * (i - a)


def width(L, m, seoul):
    """m 월 이전 CAL 개월 거래로 맞춘 범위 폭"""
    z = [math.log(x["act"] / x["est"]) / x["ru"] for x in L if shift(m, -CAL) <= x["d"][:7] < m and (x["c"][:2] == "11") == seoul]
    return dict(lo=round(quant(z, QL), 3), hi=round(quant(z, QH), 3), n=len(z)) if len(z) >= 60 else None


LOW = ("제1종일반주거", "제2종일반주거", "제1종전용주거", "제2종전용주거")


def in_jongno_low(x):
    return x["c"][:5] == "11110" and x["z"] in LOW


def jongno_fix(L, day):
    """종로 저층주거지(북촌·서촌 쪽)는 해마다 낮게 나와, 직전 2년 채점에서 벗어난 만큼 되돌린다. 신고가 덜 된 30일은 뺀다.
    2025·2026년 두 해 모두 오차가 줄어든 칸만 쓴다(다른 구는 해마다 방향이 바뀌어 효과 없음)"""
    t = datetime.date.fromisoformat(day)
    a, b = (t - datetime.timedelta(days=730)).isoformat(), (t - datetime.timedelta(days=30)).isoformat()
    v = [math.log(x["est0"] / x["act"]) for x in L if in_jongno_low(x) and a <= x["d"] < b]
    return dict(v=round(st.median(v) * len(v) / (len(v) + 10), 3), n=len(v)) if len(v) >= 8 else dict(v=0, n=len(v))


def apply_fix(L):
    """종로 저층주거지 보정까지 넣은 값(화면에서 자동 보정 직전의 값)"""
    for x in L:
        x["est0"] = x["est"]
    for x in L:
        if in_jongno_low(x):
            x["est"] = x["est0"] * math.exp(-jongno_fix(L, x["d"])["v"] * (1 - x["ow"]))


# ---- 물건별 자동 보정과 신뢰 등급 ----
SHARE, CAP = 0.5, 0.15        # 배운 치우침의 절반만, 최대 15%까지 되돌린다(2025·2026년 두 해 시험으로 정함)
SEEDS = 3


def _fit(X, y, loss, trees, leaf):
    from sklearn.ensemble import GradientBoostingRegressor
    return [GradientBoostingRegressor(loss=loss, n_estimators=trees, max_depth=3, learning_rate=0.04, subsample=0.6,
                                      min_samples_leaf=leaf, random_state=k).fit(X, y) for k in range(SEEDS)]


def fit_adj(T):
    """계산값이 실제와 어느 쪽으로 얼마나 벌어졌는지 배운다"""
    return _fit([x["f"] for x in T], [math.log(x["act"] / x["est"]) for x in T], "huber", 250, 25)


def fit_risk(T):
    """보정한 뒤에도 얼마나 크게 틀리는지 배운다"""
    return _fit([risk_in(x) for x in T], [min(abs(math.log(x["act"] / x["fin"])), 0.8) for x in T], "squared_error", 150, 30)


def risk_in(x):
    return x["f"] + [abs(x["f"][15]), abs(x["f"][16])]


def pred(ms, X):
    return sum(m.predict(X) for m in ms) / len(ms)


def adjust(L, last):
    """거래마다 그 이전 자료로만 배운 보정을 얹어 x["fin"]을 만들고, 화면이 쓸 data/adjust.json 내용을 돌려준다"""
    import numpy as np
    G = [x for x in L if x["f"]]
    ms = sorted({x["d"][:7] for x in G})
    first, end = shift(ms[0], 12), shift(last, 1)
    m = first
    while m < end:                                     # 석 달마다 다시 배움. 신고가 덜 된 직전 한 달은 뺀다
        n = shift(m, 3)
        tr, te = [x for x in G if x["d"][:7] < shift(m, -1)], [x for x in G if m <= x["d"][:7] < n]
        if te and len(tr) >= 500:
            for x, p in zip(te, pred(fit_adj(tr), [x["f"] for x in te])):
                x["fin"] = x["est"] * max(1 - CAP, min(1 + CAP, math.exp(SHARE * float(p))))
        m = n
    F = [x for x in G if "fin" in x]
    if len(F) < 1500:
        return None
    m, Z = shift(first, 12), []
    while m < end:
        n = shift(m, 6)
        tr, te = [x for x in F if x["d"][:7] < shift(m, -1)], [x for x in F if m <= x["d"][:7] < n]
        if te and len(tr) >= 500:
            R = fit_risk(tr)
            cut = np.quantile(pred(R, [risk_in(x) for x in tr]), [0.4, 0.8])
            for x, p in zip(te, pred(R, [risk_in(x) for x in te])):
                x["gr"] = int(p >= cut[0]) + int(p >= cut[1])
                Z.append(x)
        m = n
    q25 = lambda T, g: float(np.quantile([x["act"] / x["fin"] for x in T if x["gr"] == g], 0.25))
    mid = shift(end, -12)
    old, new = [x for x in Z if x["d"][:7] < mid], [x for x in Z if x["d"][:7] >= mid]
    if min(sum(x["gr"] == g for x in T) for T in (old, new) for g in range(3)) < 60:
        return None
    # 보수값: 지난해까지의 거래로 정한 배율이 최근 1년에도 통했는지 재고, 화면에는 그 비율을 적는다
    c0 = [q25(old, g) for g in range(3)]
    hold = 100 * sum(x["act"] >= x["fin"] * c0[x["gr"]] for x in new) / len(new)

    def pack(T):
        e = sorted(abs(x["fin"] / x["act"] - 1) for x in T)
        r = [x["fin"] / x["act"] for x in T]
        return [len(T), round(st.median(e) * 100, 1), round(e[int(0.9 * (len(e) - 1))] * 100),
                round((st.median(r) - 1) * 100, 1), round(sum(v > 1.2 for v in r) / len(r) * 100)]
    seg = collections.defaultdict(list)
    for x in F:
        seg[x["key"]].append(x)
        seg["|".join(x["key"].split("|")[:2])].append(x)
    sd = ("11", "41", "28")
    low = lambda x: x["yb"] <= 1995 and x["ba"] / x["la"] < 2
    A, R = fit_adj(G), fit_risk(F)
    cut = np.quantile(pred(R, [risk_in(x) for x in F]), [0.4, 0.8])

    def dump(M):
        out = []
        for g in M:
            T = []
            for e in g.estimators_[:, 0]:
                t = e.tree_
                T.append([t.feature.tolist(), [round(float(v), 6) for v in t.threshold], t.children_left.tolist(), t.children_right.tolist(),
                          [round(float(v), 6) for v in t.value[:, 0, 0]]])
            out.append(dict(b=float(g.init_.constant_.ravel()[0]), lr=g.learning_rate, t=T))
        return out
    y0, y1 = min(x["d"] for x in F)[:4], max(x["d"] for x in F)[:4]
    return dict(asof=max(x["d"] for x in G), span=f"{y0}~{y1}년", share=SHARE, cap=CAP, adj=dump(A), risk=dump(R), cut=[float(v) for v in cut],
                cons=[round(q25(Z, g), 3) for g in range(3)], hold=round(hold, 1), grade=[pack([x for x in Z if x["gr"] == g]) for g in range(3)],
                seg={k: pack(v) for k, v in sorted(seg.items()) if len(v) >= 20}, base={a: pack([x for x in F if x["c"][:2] == a]) for a in sd},
                old={a: pack([x for x in F if x["c"][:2] == a and low(x)]) for a in sd if sum(x["c"][:2] == a and low(x) for x in F) >= 20})


def summary(L, last):
    err = lambda x: abs(x["est"] / x["act"] - 1)
    for x in L:
        w = width(L, x["d"][:7], x["c"][:2] == "11")
        x["in"] = None if not w else w["lo"] <= math.log(x["act"] / x["est"]) / x["ru"] <= w["hi"]

    def row(Q):
        e = [err(x) for x in Q]
        c = [x["in"] for x in Q if x["in"] is not None]
        return dict(n=len(Q), med=round(st.median(e) * 100, 1), in10=round(sum(v <= 0.1 for v in e) / len(e) * 100, 1),
                    cover=round(sum(c) / len(c) * 100, 1) if c else None)

    ms = sorted({x["d"][:7] for x in L})
    nxt = shift(last, 1)
    rec = [x for x in L if shift(nxt, -12) <= x["d"][:7]]
    seoul = [x for x in rec if x["c"][:2] == "11"]
    by = {}
    for x in rec:
        by[x["c"][:5]] = by.get(x["c"][:5], 0) + 1
    odd = sorted((x for x in L if x["d"][:7] >= shift(nxt, -3) and not 0.5 <= x["est"] / x["act"] <= 2), key=lambda x: x["d"], reverse=True)
    return dict(asof=max(x["d"] for x in L), counts=by, range=dict(seoul=width(L, nxt, True), other=width(L, nxt, False)),
                recent=dict(months=12, **row(rec)), seoul=row(seoul), other=row([x for x in rec if x["c"][:2] != "11"]),
                months=[dict(m=m, **row([x for x in L if x["d"][:7] == m])) for m in ms if m >= shift(nxt, -12)],
                misses=[dict(a=x["a"], d=x["d"], act=round(x["act"], 1), est=round(x["est"], 1)) for x in odd])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=48)
    ap.add_argument("--raw", default="")
    a = ap.parse_args()
    with open(os.path.join(ROOT, "data", "meta.json"), encoding="utf-8") as f:
        years = sorted(str(y) for y in json.load(f)["years"])
    hi = max(r[3] for r in cases(years[-1] + "-01-01", years[-1] + "-12-31") or cases(years[-2] + "-01-01", years[-2] + "-12-31"))
    C = cases(shift(hi[:7], 1 - a.months) + "-01", hi)
    res = run(C)[0]
    L = list(res.values())
    if len(L) < 0.9 * len(C) or len(L) < 300:
        raise SystemExit(f"채점된 거래가 너무 적음 {len(L)}/{len(C)} - 결과를 저장하지 않음")
    apply_fix(L)
    adj = adjust(L, hi[:7])
    if not adj:
        raise SystemExit("자동 보정을 배울 거래가 부족함 - 결과를 저장하지 않음")
    fix = L
    L = [x for x in L if "fin" in x]
    for x in L:
        x["est1"], x["est"] = x["est"], x["fin"]
    out = summary(L, hi[:7])
    end = (datetime.date.fromisoformat(max(x["d"] for x in fix)) + datetime.timedelta(days=1)).isoformat()
    out["fix"] = dict(jongnoLow=jongno_fix(fix, end))
    if not all(out["range"].values()):
        raise SystemExit("범위를 맞출 거래가 부족함 - 결과를 저장하지 않음")
    with open(os.path.join(ROOT, "data", "accuracy.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    with open(os.path.join(ROOT, "data", "adjust.json"), "w", encoding="utf-8") as f:
        json.dump(adj, f, ensure_ascii=False, separators=(",", ":"))
    print("ADJUST", {k: adj[k] for k in ("span", "cons", "hold", "grade", "base")})
    from stamp_version import stamp
    stamp(log=print)
    if a.raw:
        with open(a.raw, "w", encoding="utf-8") as f:
            json.dump(L, f, ensure_ascii=False)
    print("SCORE", {k: out[k] for k in ("asof", "range", "recent", "seoul", "other")})
    for m in out["months"]:
        print(m)


if __name__ == "__main__":
    main()
