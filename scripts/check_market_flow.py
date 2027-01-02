#!/usr/bin/env python3
"""시장 국면의 가격 방향을 가격검토 정식 산식으로 다시 재어 data/market_check.json 에 적는다. 매달 채점 뒤에 돈다(1분 안팎).

회귀 산식(build_market_flow.py)과 따로 재는 확인용이다. 평가 기준일을 비교할 앞 반기의 첫날로 묶고, 그 전 자료만으로
앞뒤 두 반기의 실제 거래를 모두 평가한다. 실제 가격 ÷ 평가액의 가운데 값이 두 반기 사이에 움직인 만큼을 가격 변화로 본다.
같은 땅의 옛 거래는 쓰지 않고, 공시지가는 기준일 해의 값으로 되돌려 넣는다. 구간은 거래를 다시 뽑는 방법(부트스트랩)으로 낸다.
build_market_flow.py 는 두 산식의 방향이 같을 때만 오름·내림이라고 적는다."""
import json, math, os, subprocess, sys, tempfile
import numpy as np
import score_model as M
D = os.path.join(M.ROOT, "data")
half = lambda d: d[:4] + ("H1" if d[5:7] <= "06" else "H2")
first = lambda h: h[:4] + ("-01-01" if h[4:] == "H1" else "-07-01")


def js():
    s = M.JS
    for a, b in (("([r, g, rq, odd]) => {", "([r, g, rq, odd, CUT]) => {"),
                 ("d.d < r[3] && !(d.pn === r[1] && d.d > c90)", "d.d < CUT && d.pn !== r[1]"),
                 ("__T.key !== r[1] + r[3] + r[7]", "__T.key !== r[1] + CUT"), ("__T.key = r[1] + r[3] + r[7]", "__T.key = r[1] + CUT"),
                 ("const ym = r[3].slice(0, 4) + r[3].slice(5, 7);", "const ym = CUT.slice(0, 4) + CUT.slice(5, 7);"), ("S.asofDate = r[3]", "S.asofDate = CUT")):
        if s.count(a) != 1:
            sys.exit("score_model.py 의 계산 코드가 바뀌어 대조를 멈춤: " + a)
        s = s.replace(a, b)
    return s


def move(a, b, rng):
    if min(len(a), len(b)) < 20:
        return None
    a, b = np.log(a), np.log(b); m = lambda v: np.median(rng.choice(v, (4000, len(v))), axis=1); z = m(b) - m(a); e = lambda v: round(math.exp(v) - 1, 4)
    lo, hi = np.percentile(z, [2.5, 97.5])
    return dict(chg=e(np.median(b) - np.median(a)), lo=e(lo), hi=e(hi), n=[len(a), len(b)], dir="down" if hi < 0 else "up" if lo > 0 else "none")


def main():
    with open(os.path.join(D, "market_flow.json"), encoding="utf-8") as f:
        P = {c: g["price"] for c, g in json.load(f)["gu"].items() if g["price"] and g["price"].get("chg") is not None}
    with open(os.path.join(D, "gongsi_growth.json"), encoding="utf-8") as f:
        cum = json.load(f)["cum"]
    if not P:
        return
    cur = max(p["cur"] for p in P.values()); back = lambda k: f"{int(cur[:4]) - k}{cur[4:]}"; code = js(); rng = np.random.default_rng(1); out = dict(cur=cur, gu={})
    base, seen = [], set()
    for r in M.cases(first(back(2)), cur[:4] + "-12-31"):
        if r[0][:5] in P and half(r[3]) in (cur, back(1), back(2)) and r[25] and not r[26] and not r[12] and (r[1], r[7]) not in seen:
            seen.add((r[1], r[7])); base.append(r)
    base.sort(key=lambda r: r[1])
    with tempfile.TemporaryDirectory() as t, M.page() as pg:
        for k, key in ((1, "y1"), (2, "y2")):
            cut = first(back(k)); fn = os.path.join(t, cut); V = {}
            subprocess.run([sys.executable, os.path.join(M.ROOT, "scripts", "build_rules.py"), "--asof", cut, "--out", fn], check=True, stdout=subprocess.DEVNULL)
            with open(fn, encoding="utf-8") as f:
                pg.evaluate("q => { window.RQ = q; return 1 }", {cut: json.load(f)})
            for r in base:
                h, L = half(r[3]), cum.get(r[0][:5], {})
                if h not in (cur, back(k)) or L.get(r[3][:4]) is None or L.get(cut[:4]) is None:
                    continue
                x = pg.evaluate(code, [r, r[25] * math.exp(L[cut[:4]] - L[r[3][:4]]), cut, None, cut])
                if x and x["est"] > 0:
                    V.setdefault(r[0][:5], {}).setdefault(h, []).append(x["act"] / x["est"])
            for c, v in V.items():
                m = move(v.get(back(k), []), v.get(cur, []), rng)
                if m:
                    out["gu"].setdefault(c, {})[key] = m
        if pg.errors:
            sys.exit("화면 오류로 대조를 멈춤: " + str(pg.errors[:3]))
    with open(os.path.join(D, "market_check.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    for c, v in out["gu"].items():
        print(c, v)


if __name__ == "__main__":
    main()
