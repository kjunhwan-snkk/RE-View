# -*- coding: utf-8 -*-
"""구별 공시지가 누적 상승률(data/gongsi_growth.json) 만들기. 해마다 5월 새 개별공시지가를 붙인 뒤 한 번 돌린다.

가격검토는 "실제 땅값 ÷ 공시지가" 배수를 과거 거래에서 구하는데, 거래마다 공시지가의 연도가 달라 그대로 섞으면
공시지가가 오른 해에 값이 부풀려진다. 이 표로 모든 거래의 공시지가를 같은 해 값으로 옮긴다.

사용: python3 scripts/build_growth.py                 (seoul_jiga.py 로컬 인덱스 사용)
      python3 scripts/build_growth.py --parcels x.json ({PNU: {연도: 원/㎡}})
거래가 있던 필지만 쓰고, 구마다 해마다 상승률의 중앙값을 쌓는다(필지가 적으면 서울 전체 쪽으로 당김).
"""
import argparse
import collections
import glob
import json
import math
import os
import re
import statistics as st
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHRINK = 20


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--parcels", default="")
    a = ap.parse_args()
    if a.parcels:
        with open(a.parcels, encoding="utf-8") as f:
            T = json.load(f)
    else:
        sys.path.insert(0, os.path.join(ROOT, "scripts"))
        import seoul_jiga
        T = seoul_jiga.load_index()
    if not T:
        raise SystemExit("연도별 공시지가가 없어 그대로 둠")
    use = set()
    for fn in glob.glob(os.path.join(ROOT, "data", "deals_*.json")):
        if re.search(r"deals_\d{4}\.json$", fn):
            with open(fn, encoding="utf-8") as f:
                use |= {r[1] for r in json.load(f) if r[1]}
    gu, al = collections.defaultdict(lambda: collections.defaultdict(list)), collections.defaultdict(list)
    for p, v in T.items():
        if p not in use:
            continue
        v = {int(y): float(x) for y, x in v.items() if x}
        for y in v:
            if v.get(y - 1) and 0.5 < v[y] / v[y - 1] < 2:      # 합필·용도변경 등으로 두 배 넘게 바뀐 필지는 뺀다
                r = math.log(v[y] / v[y - 1])
                gu[p[:5]][y].append(r)
                al[y].append(r)
    ys = sorted(y for y in al if len(al[y]) >= 300)
    if len(gu) < 20 or not ys or ys != list(range(ys[0], ys[-1] + 1)):
        raise SystemExit(f"필지가 모자라 그대로 둠: 구 {len(gu)}, 연도 {ys}")
    cum = {}
    for g in sorted(gu):
        c, cum[g] = 0.0, {str(ys[0] - 1): 0.0}
        for y in ys:
            v = gu[g][y]
            c += ((st.median(v) if v else 0) * len(v) + st.median(al[y]) * SHRINK) / (len(v) + SHRINK)
            cum[g][str(y)] = round(c, 4)
    with open(os.path.join(ROOT, "data", "gongsi_growth.json"), "w", encoding="utf-8") as f:
        json.dump(dict(note="구별 개별공시지가 누적 상승률(로그). 가격검토에서 공시지가 연도를 맞출 때 씀", first=ys[0] - 1, last=ys[-1], parcels=sum(len(v[ys[-1]]) for v in gu.values()), cum=cum), f, ensure_ascii=False, indent=1)
    print("GROWTH", ys, "서울", {y: round((math.exp(st.median(al[y])) - 1) * 100, 1) for y in ys})
    from stamp_version import stamp
    stamp(log=print)


if __name__ == "__main__":
    main()
