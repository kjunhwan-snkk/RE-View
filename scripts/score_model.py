# -*- coding: utf-8 -*-
"""가격검토 산식 채점: 실제 거래를 '팔리기 전날까지의 자료'만으로 다시 계산해 실제 매매가와 비교한다.

사이트 화면(address.html)의 계산 함수를 그대로 불러 쓰므로 화면과 채점 결과가 어긋나지 않는다.
매달 1일 GitHub Actions(.github/workflows/monthly-score.yml)가 돌려 data/accuracy.json 을 새로 쓴다.
- months : 달마다의 중위 오차, 10% 이내 비율, 범위 안에 든 비율(그 달 이전 6개월로 맞춘 폭으로 계산)
- range  : 다음 달에 쓸 가격 범위 폭(최근 6개월 실제 거래로 다시 맞춤)
- misses : 최근 3개월에 두 배 넘게 틀린 거래(등기부로 특이 사정을 확인할 후보)

사용: python3 scripts/score_model.py [--months 18] [--raw 결과.json]
필요: playwright, numpy, 크롬
"""
import argparse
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
  const { S, DC, LAND, RULES, ODD } = __T;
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
  RULES.data = window.RQ[rq];
  S.hasTarget = true; S.lookupState = 'ok'; S.picksTouched = false; S.selectedPicks = {}; S.parcels = []; S.ownOff = '';
  S.roadAsked = base.addr;
  S.targetDeal = Object.assign({}, base, { p: 0, lppp: 0, d: '', landUse: r[13] + '지역', road: r[16], gongsiPpp: g * 3.305785 / 10000 });
  S.targetLat = base.lat; S.targetLng = base.lng; S.addr = base.addr;
  __T.computeNearby();
  const v = __T.computeValuation();
  DC.deals = all;
  DC.latestDealDate = all[0].d;
  if (!v || !v.hasArea) return null;
  return { a: base.shortAddr, d: r[3], act: r[7] / 1e4, est: v.totalNoFix / 1e4, ow: v.own ? v.own.w : 0, lo: v.rangeLo / 1e4, hi: v.rangeHi / 1e4,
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


def summary(L, last):
    for x in L:
        x["est0"] = x["est"]
    for x in L:
        if in_jongno_low(x):
            x["est"] = x["est0"] * math.exp(-jongno_fix(L, x["d"])["v"] * (1 - x["ow"]))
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
    end = (datetime.date.fromisoformat(max(x["d"] for x in L)) + datetime.timedelta(days=1)).isoformat()
    odd = sorted((x for x in L if x["d"][:7] >= shift(nxt, -3) and not 0.5 <= x["est"] / x["act"] <= 2), key=lambda x: x["d"], reverse=True)
    return dict(asof=max(x["d"] for x in L), fix=dict(jongnoLow=jongno_fix(L, end)), counts=by, range=dict(seoul=width(L, nxt, True), other=width(L, nxt, False)),
                recent=dict(months=12, **row(rec)), seoul=row(seoul), other=row([x for x in rec if x["c"][:2] != "11"]),
                months=[dict(m=m, **row([x for x in L if x["d"][:7] == m])) for m in ms if m >= shift(nxt, -12)],
                misses=[dict(a=x["a"], d=x["d"], act=round(x["act"], 1), est=round(x["est"], 1)) for x in odd])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=36)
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
    out = summary(L, hi[:7])
    if not all(out["range"].values()):
        raise SystemExit("범위를 맞출 거래가 부족함 - 결과를 저장하지 않음")
    with open(os.path.join(ROOT, "data", "accuracy.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    if a.raw:
        with open(a.raw, "w", encoding="utf-8") as f:
            json.dump(L, f, ensure_ascii=False)
    print("SCORE", {k: out[k] for k in ("asof", "range", "recent", "seoul", "other")})
    for m in out["months"]:
        print(m)


if __name__ == "__main__":
    main()
