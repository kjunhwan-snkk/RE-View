# -*- coding: utf-8 -*-
"""data/deals_YYYY.json 동일 거래 중복 정리

1) 마스킹 지번 중복: 같은 거래(법정동코드 | 계약일 | 금액 | 대지면적 | 연면적)에
   지번이 복원된(비마스킹, PNU 있음) 레코드가 있으면 마스킹('*' 포함, PNU 공란) 쪽을 제거한다.
   (예: 체부동 99 vs 체부동 9*, 197쌍)
2) 완전 동일 레코드 중복: 모든 필드가 같은 행이 여러 번 있으면 1행만 남긴다.
3) 나머지는 기존 규칙대로 묶는다.
   중복 판정 키: PNU | 계약일 | 금액 | 대지면적
   - 연면적(ba)은 키에서 빼고, 묶인 그룹은 1행만 남기며 연면적은 그룹 내 최댓값으로 합친다.
   - PNU가 없는 마스킹 지번 행은 (법정동코드|지번) 을 PNU 대신 쓴다.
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


def is_masked(r):
    """지번이 마스킹('*')됐거나 PNU가 없는 레코드."""
    return ("*" in (r[2] or "")) or (not r[1])


def _ba_norm(ba):
    return round(float(ba or 0), 1)


def compat_key(r):
    """지번·PNU를 뺀 동일 거래 판별 키: 법정동 | 계약일 | 금액 | 대지면적 | 연면적."""
    return (r[0], r[3], int(r[7] or 0), round(float(r[8] or 0), 1), _ba_norm(r[9]))


def jibun_mask_compatible(masked_jibun, plain_jibun):
    """마스킹 지번('9*')이 복원된 지번('99', '9-5')과 같은 지번 계열인지."""
    mj = (masked_jibun or "").strip()
    uj = (plain_jibun or "").strip()
    if not mj or not uj:
        return False
    ms, us = mj.startswith("산"), uj.startswith("산")
    if ms != us:
        return False
    mcore = mj[1:].strip() if ms else mj
    ucore = uj[1:].strip() if us else uj
    pref = mcore.split("*", 1)[0]
    return (not pref) or ucore.startswith(pref)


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


def clean_rows(arr):
    """한 연도 배열에서 (1) 마스킹 중복 (2) 완전 동일 중복을 제거한 새 배열을 돌려준다."""
    unmasked = [r for r in arr if not is_masked(r)]
    unmasked_by_key = {}
    for r in unmasked:
        unmasked_by_key.setdefault(compat_key(r), []).append(r)

    out = []
    dropped_masked = 0
    seen_exact = set()
    dropped_exact = 0
    for r in arr:
        if is_masked(r):
            hit = any(jibun_mask_compatible(r[2], u[2])
                      for u in unmasked_by_key.get(compat_key(r), ()))
            if hit:
                dropped_masked += 1
                continue
        t = tuple(r)
        if t in seen_exact:
            dropped_exact += 1
            continue
        seen_exact.add(t)
        out.append(r)
    return out, dropped_masked, dropped_exact


def main():
    dry = "--dry-run" in sys.argv
    groups = OrderedDict()
    files = sorted(f for f in os.listdir(DATA) if f.startswith("deals_") and f.endswith(".json"))
    total_before = 0
    total_masked_dup = 0
    total_exact_dup = 0
    for fn in files:
        with open(os.path.join(DATA, fn), encoding="utf-8") as f:
            arr = json.load(f)
        total_before += len(arr)
        arr, dm, de = clean_rows(arr)
        total_masked_dup += dm
        total_exact_dup += de
        print("  %s: 마스킹 중복 %d행 · 완전 동일 중복 %d행 제거" % (fn, dm, de))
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
    print("rows %d → %d (제거 %d행: 마스킹 중복 %d · 완전 동일 %d · 기타 %d) · 연면적 통합 %d그룹" % (
        total_before, total_after, total_before - total_after,
        total_masked_dup, total_exact_dup,
        total_before - total_after - total_masked_dup - total_exact_dup, merged))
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
    # 가격검토용 시군구 조각(data/sgg/)도 같이 다시 만든다
    import subprocess
    import sys as _sys
    subprocess.run([_sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_sgg_shards.py")], check=False)

    # 홈 첫 화면 요약(data/home.json)도 같이 갱신
    sys.path.insert(0, HERE)
    import build_home_summary
    path, obj = build_home_summary.write(os.path.abspath(DATA))
    print("home.json 갱신: 거래 %d건 · 최신 %s" % (obj["count"], obj["latest"]))



def _stamp_version():
    import os, sys  # noqa: F811 - 스크립트별 import 차이 흡수
    # data/version.json(데이터 내용 해시) 갱신 — 브라우저가 새 데이터를 즉시 알아보게 한다
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from stamp_version import stamp
        stamp(log=lambda m: print(m, file=sys.stderr))
    except Exception as e:  # noqa: BLE001
        print("VERSION_WARN:", e, file=sys.stderr)

if __name__ == "__main__":
    try:
        main()
    finally:
        _stamp_version()
