#!/usr/bin/env python3
"""시장분석 '시장 국면' 칸 자료(data/market_flow.json)를 만든다. 실거래를 갱신한 뒤 실행한다.

구마다 다섯 가지를 낸다.
- 반기별 가격: 공시지가·대지·용적률·연식·용도지역을 맞춘 뒤 남는 시점 차이(첫 반기 = 100). 공식 지수가 아니다.
- 전년·2년 전 같은 반기 대비 변화와 95% 구간. 비교하는 두 반기 모두 30건 이상이고 99% 구간이 0을 벗어나며,
  정식 산식 대조(check_market_flow.py → market_check.json)도 같은 방향일 때만 오름·내림이라고 말한다. 대조가 없으면 방향을 말하지 않는다.
- 거래량: 신고가 덜 끝난 마지막 달을 뺀 5개월과 전년 같은 달. 토지 거래는 뺀다.
- 법인 매수 비중: 최근 12개월 건물 거래.
- 공시지가 배수: 최근 2년 건물 거래의 가운데 값과 25~75% 구간.
눈에 띄는 거래: 최근 2년 서울 거래로 만든 산식에서 그 거래를 뺀 적정가(leave-one-out)와 비교해 1.4배 이상이거나 0.65배 이하인 최근 6개월 거래.
금리와 기업심리는 data/market_macro.json 에서 읽는다(사람이 확인해 고치는 파일)."""
import collections as C, json, math, os, sys
import numpy as np
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."); D = os.path.join(ROOT, "data")
J = lambda n: json.load(open(os.path.join(D, n), encoding="utf-8"))
g = lambda r, i: r[i] if len(r) > i else ""
half = lambda d: d[:4] + ("H1" if int(d[5:7]) <= 6 else "H2")
def gj(r):
    try: v = float(g(r, 25))
    except (TypeError, ValueError): return 0
    return 0 if g(r, 26) else v
def dong(r):
    a = g(r, 16) or ""; return a[a.rfind("(") + 1:].rstrip(")").split(",")[0] if "(" in a else ""

def main():
    R = []
    for y in range(2022, 2100):
        if os.path.exists(os.path.join(D, f"deals_{y}.json")): R += J(f"deals_{y}.json")
    R = [r for r in R if not g(r, 14) and r[0][:2] == "11"]; latest = max(r[3] for r in R); nm = {x[0]: x[1] for x in J("meta.json")["sgg"]}; cum = J("gongsi_growth.json")["cum"]
    macro = J("market_macro.json"); ly = int(latest[:4]); m1 = ly * 12 + int(latest[5:7]) - 2; ago = lambda k: f"{ly - k}{latest[4:]}"
    gus = {}
    ck = J("market_check.json") if os.path.exists(os.path.join(D, "market_check.json")) else {}
    def agree(c, p):
        """정식 산식이 같은 방향이라고 할 때만 방향을 남긴다"""
        k = ck.get("gu", {}).get(c, {}) if p and ck.get("cur") == p.get("cur") else {}
        for q, x in ((p, k.get("y1")), ((p or {}).get("y2"), k.get("y2"))):
            if not q or "dir" not in q: continue
            if x: q["ck"] = x
            if q["dir"] in ("up", "down") and (not x or x["dir"] != q["dir"]): q["dir"] = "none"
        return p
    # 반기 가격
    def ok(r): return r[10] != "직거래" and not g(r, 12) and r[8] and r[9] and r[6] and g(r, 13) and gj(r) > 0
    def fit(c):
        L = cum.get(c); 
        if not L: return None
        last = max(L); S, seen = [], set()
        for r in R:
            if r[0][:5] != c or not ok(r) or (r[1], r[7]) in seen or r[3][:4] not in L: continue
            seen.add((r[1], r[7])); S.append((half(r[3]), math.log(r[7] / r[8]), math.log(gj(r)) + L[last] - L[r[3][:4]], math.log(r[8]), math.log(r[9] / r[8]), math.log(max(int(r[3][:4]) - r[6], 0) + 1), r[13]))
        n = C.Counter(d[0] for d in S); cur = half(latest) if int(latest[5:7]) not in (1, 2, 7, 8) else max(h for h in n if h < half(latest)); old = f"{int(cur[:4]) - 1}{cur[4:]}"
        out = dict(cur=cur, old=old, n_cur=n[cur], n_old=n[old])
        if min(n[cur], n[old]) < 20: return out
        S = [d for d in S if d[0] <= cur]; hs = [h for h in sorted({d[0] for d in S}) if h != old]; zs = sorted({d[6] for d in S})[1:]
        X = np.array([[1, *d[2:6]] + [d[0] == h for h in hs] + [d[6] == z for z in zs] for d in S], float); y = np.array([d[1] for d in S]); Q = np.linalg.pinv(X.T @ X); w = Q @ X.T @ y; u = y - X @ w; V = Q @ (X.T * u ** 2) @ X @ Q
        b = {old: 0.0, **{h: float(w[5 + i]) for i, h in enumerate(hs)}}; i = 5 + hs.index(cur); se = V[i, i] ** .5; f = min(b); e = lambda z: round(math.exp(w[i] + z * se) - 1, 4)
        out.update(chg=e(0), lo=e(-1.96), hi=e(1.96), s=[[h, round(100 * math.exp(b[h] - b[f]), 1), n[h]] for h in sorted(b)])
        way = lambda d, sd, k: "low" if k < 30 else "down" if d + 2.576 * sd < 0 else "up" if d - 2.576 * sd > 0 else "none"
        out["dir"] = way(w[i], se, min(n[cur], n[old])); o2 = f"{int(cur[:4]) - 2}{cur[4:]}"
        if n.get(o2, 0) >= 20:                      # 2년 전 같은 반기와도 비교한다
            j = 5 + hs.index(o2); d = w[i] - w[j]; sd = (V[i, i] + V[j, j] - 2 * V[i, j]) ** .5; r = lambda z: round(math.exp(d + z * sd) - 1, 4)
            out["y2"] = dict(old=o2, n=n[o2], chg=r(0), lo=r(-1.96), hi=r(1.96), dir=way(d, sd, min(n[cur], n[o2])))
        return out
    # 거래량(중복 신고 제거)
    now, seen, vol = set(range(m1 - 4, m1 + 1)), set(), C.defaultdict(lambda: [0, 0])
    for r in R:
        if r[4] == "토지": continue
        t = int(r[3][:4]) * 12 + int(r[3][5:7]) - 1; k = (r[1], r[7], r[3][:4])
        if k in seen: continue
        seen.add(k); vol[r[0][:5]][0] += t in now; vol[r[0][:5]][1] += t + 12 in now
    for c in sorted({r[0][:5] for r in R}):
        S = [r for r in R if r[0][:5] == c and r[4] != "토지"]; k = [r for r in S if r[3] > ago(1) and r[11]]; m = [r[7] * 1e4 / r[8] / gj(r) for r in S if r[3] > ago(2) and ok(r)]
        q = [round(float(x), 2) for x in np.percentile(m, [25, 50, 75])] if len(m) >= 8 else None
        gus[c] = dict(name=nm.get(c, c), price=agree(c, fit(c)), vol=vol[c], corp=[sum("법인" in r[11] for r in k), len(k)], mult=q and dict(q=q, n=len(m)))
    # 눈에 띄는 거래
    T = [r for r in R if r[3] > ago(2) and ok(r) and cum.get(r[0][:5], {}).get(r[3][:4]) is not None]; gl = sorted({r[0][:5] for r in T}); dl = [d for d, n in C.Counter(r[1][:10] for r in T).items() if n >= 15]; zl = sorted({r[13] for r in T})[1:]; hl = sorted({half(r[3]) for r in T})[1:]
    X = np.array([[1, math.log(gj(r)), math.log(r[8]), math.log(max(r[9] / r[8], .1)), math.log(max(int(r[3][:4]) - r[6], 0) + 1)] + [r[13] == z for z in zl] + [r[0][:5] == c for c in gl[1:]] + [r[1][:10] == d for d in dl] + [half(r[3]) == h for h in hl] for r in T], float)
    y = np.log([r[7] for r in T]); Q = np.linalg.inv(X.T @ X + .5 * np.eye(X.shape[1])); res = (y - X @ (Q @ X.T @ y)) / (1 - np.einsum("ij,jk,ik->i", X, Q, X)); err = float(np.median(np.abs(np.exp(-res) - 1)))
    s6 = f"{(m1 - 5) // 12}-{(m1 - 5) % 12 + 1:02d}-01"; odd = []
    for r, e in zip(T, res):
        v = math.exp(e)
        if r[3] >= s6 and (v >= 1.4 or v <= .65): odd.append([r[0][:5], r[1], r[3], r[7], round(v, 2), dong(r)])
    odd.sort(key=lambda o: -abs(math.log(o[4]))); lab = lambda t: f"{t // 12}.{t % 12 + 1}"
    out = dict(latest=latest, vol_from=lab(m1 - 4), vol_to=lab(m1), macro=macro, gu=gus, odd=odd, odd_err=round(err, 3), odd_n=len(T), odd_from=s6)
    json.dump(out, open(os.path.join(D, "market_flow.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return out
if __name__ == "__main__":
    o = main(); P = lambda v: "-" if v is None else f"{v:+.0%}"
    for c, v in o["gu"].items():
        p = v["price"] or {}; print(v["name"], p.get("dir"), P(p.get("chg")), P(p.get("lo")), P(p.get("hi")), p.get("n_old"), p.get("n_cur"), "거래", v["vol"], "법인", v["corp"], "배수", v["mult"])
    print(o["latest"], o["vol_from"], o["vol_to"], "특이", len(o["odd"]), "산식오차", o["odd_err"], os.path.getsize(os.path.join(D, "market_flow.json")))
