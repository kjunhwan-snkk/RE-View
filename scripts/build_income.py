#!/usr/bin/env python3
"""가격검토 '임대수익으로 본 가격' 칸 자료(data/income.json)를 만든다. R-ONE 새 분기가 나오면 실행한다.

사용: python3 scripts/build_income.py <순영업소득.csv> <지역별수익률.csv> <지역별공실률.csv> <서울_세부상권_근사대표좌표.csv>
원본은 드라이브 000 DB 소스의 RONE_순영업소득_수도권, RONE_임대동향_지역별수익률, RONE_임대동향_지역별공실률, RONE_2026Q3_서울_세부상권_근사대표좌표.
- 3분기에는 재산세가 한꺼번에 들어가 순수익이 크게 줄므로 최근 4개 분기를 더한다.
- 오피스는 2026년 3분기에 상권을 다시 나눠 앞 분기와 이을 수 없다. 4개 분기가 같은 이름으로 이어지는 마지막 기간(2026Q2까지)을 쓴다."""
import csv, json, os, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "income.json")
KIND = {"소규모 상가": "s", "중대형 상가": "m", "오피스": "o"}
def load(f, item):
    with open(f, encoding="utf-8-sig") as h:
        return {(KIND[r["자산유형"]], r["상권명"], r["기준분기"]): float(r["값"]) for r in csv.DictReader(h)
                if r["항목명"] == item and r["값"] and r["자산유형"] in KIND and r["상권명"].startswith("서울")}
def prev(q, n): k = int(q[:4]) * 4 + int(q[5]) - 1 - n; return f"{k // 4}Q{k % 4 + 1}"
def main(noi_f, yld_f, vac_f, xy_f):
    noi, pct, yld, vac = load(noi_f, "순영업소득(천원/㎡)"), load(noi_f, "순영업소득(%)"), load(yld_f, "소득수익률"), load(vac_f, "공실률")
    with open(xy_f, encoding="utf-8-sig") as h: xy = {r["상권명_2026Q3"]: (float(r["대표좌표_위도"]), float(r["대표좌표_경도"])) for r in csv.DictReader(h) if r["대표좌표_위도"]}
    last = max(q for _, _, q in noi); out = {}
    for n in sorted({n for _, n, _ in noi}):
        v = {}
        for k in "smo":
            for end in (last, prev(last, 1)):
                Q = [prev(end, i) for i in range(4)]
                if all((k, n, q) in noi and (k, n, q) in yld for q in Q):
                    net = sum(noi[k, n, q] for q in Q); gross = sum(noi[k, n, q] / pct[k, n, q] * 100 for q in Q)
                    v[k] = [round(net, 1), round(sum(yld[k, n, q] for q in Q), 3), round(100 - net / gross * 100, 1), round(vac.get((k, n, end), -1), 1), end]; break
        if v: out[n.replace("서울>", "")] = dict(xy=xy.get(n), v=v)
    with open(OUT, "w", encoding="utf-8") as h: json.dump(dict(asof=last, src="한국부동산원 상업용부동산 임대동향조사", m=out), h, ensure_ascii=False, separators=(",", ":"))
    print(last, len(out), "곳,", sum(bool(x["xy"]) for x in out.values()), "곳에 좌표", os.path.getsize(OUT), "바이트")
if __name__ == "__main__": main(*sys.argv[1:5])
