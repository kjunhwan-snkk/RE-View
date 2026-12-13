# -*- coding: utf-8 -*-
"""data/deals_YYYY.json 동일 거래 중복 정리

중복 판정 키: PNU | 계약일 | 금액 | 대지면적
  - 예전에는 연면적(ba)까지 키에 넣어, 같은 거래가 연면적만 다르게 두 번 들어간 행이 남았다.
  - PNU가 없는 마스킹 지번 행은 (법정동코드|지번) 을 PNU 대신 쓴다.
  - 묶인 그룹은 1행만 남기고, 연면적(ba)은 그룹 내 최댓값으로 합친다.
  - 남길 행은 정보가 많은 쪽(건물 거래 → 준공연도·용도가 있는 쪽)을 기준으로 삼는다.

사용: python3 scripts/dedupe_deals.py [--dry-run]
"""
import json
import os
import sys
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
META = os.path.join(DATA, "meta.json")


def key_of(r):
    pid = r[1] or ("%s|%s" % (r[0], r[2] or ""))
    return (pid, r[3], int(r[7] or 0), round(float(r[8] or 0), 1))


def score(r):
    """남길 행 우선순위: 건물 거래 > 준공연도/용도/연면적 정보가 많은 행."""
    s = 0
    if r[4] == "일반건물":
        s += 100
    if r[9]:
        s += 20
    if r[6]:
        s += 10
    if r[5]:
        s += 5
    if r[10]:
        s += 2
    if r[11]:
        s += 1
    return s


def main():
    dry = "--dry-run" in sys.argv
    groups = OrderedDict()
    files = sorted(f for f in os.listdir(DATA) if f.startswith("deals_") and f.endswith(".json"))
    total_before = 0
    for fn in files:
        with open(os.path.join(DATA, fn), encoding="utf-8") as f:
            arr = json.load(f)
        total_before += len(arr)
        for r in arr:
            k = key_of(r)
            g = groups.get(k)
            if g is None:
                groups[k] = {"keep": r, "ba": r[9] or 0, "n": 1}
            else:
                g["n"] += 1
                if (r[9] or 0) > g["ba"]:
                    g["ba"] = r[9] or 0
                if score(r) > score(g["keep"]):
                    g["keep"] = r

    merged = 0
    per_year = OrderedDict()
    for k, g in groups.items():
        r = list(g["keep"])
        ba = g["ba"] or None
        if ba is not None and ba != r[9]:
            r[9] = ba
            merged += 1
        y = int((r[3] or "2022")[:4])
        per_year.setdefault(y, []).append(r)

    total_after = sum(len(v) for v in per_year.values())
    print("rows %d → %d (제거 %d행) · 연면적 통합 %d그룹" % (total_before, total_after, total_before - total_after, merged))
    for y in sorted(per_year):
        print("  %d: %d건" % (y, len(per_year[y])))

    if dry:
        print("(dry-run: 파일을 쓰지 않았습니다)")
        return

    for y, rows in per_year.items():
        rows.sort(key=lambda r: r[3])
        with open(os.path.join(DATA, "deals_%d.json" % y), "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))

    with open(META, encoding="utf-8") as f:
        meta = json.load(f)
    meta["years"] = sorted(per_year.keys())
    meta["counts"] = {str(y): len(per_year[y]) for y in sorted(per_year)}
    meta["totalDeals"] = total_after
    meta["meta"]["n"] = total_after
    with open(META, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    print("meta.json 갱신: totalDeals=%d, counts=%s" % (total_after, meta["counts"]))


if __name__ == "__main__":
    main()
