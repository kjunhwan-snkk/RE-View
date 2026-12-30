#!/usr/bin/env python3
"""홈(index.html) 첫 화면용 요약 파일 data/home.json 생성.

홈 화면은 '서울 최근 실거래' 카드 6장과 '최근 시장 현황' 숫자 4개, DB 건수·기간만 보여준다.
이것 때문에 meta.json + deals_2022~2026.json(약 3MB, gzip 550KB)을 통째로 받던 것을
수 KB짜리 요약 파일 하나로 대신한다.

계산은 common.js 의 DC.loadData()/toDeal()/DC.median() 과 똑같이 맞춘다
(중복 제거 키, 연면적 최댓값 병합, 정렬 순서, 평단가 계산식).
입력: data/meta.json + data/deals_YYYY.json (커밋된 파일만 사용, 외부 호출·DB 없음)

사용:
  python3 scripts/build_home_summary.py            # data/home.json 생성
  python3 scripts/build_home_summary.py --check    # 현재 home.json 이 데이터와 맞는지 확인(다르면 종료코드 1)
"""
import hashlib
import json
import os
import sys
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DATA_DIR = os.path.join(ROOT, "data")
SCHEMA = 1
PY = 3.305785  # common.js 의 PY 와 같아야 함
SIDO_FULL = {"서울": "서울특별시", "경기": "경기도", "인천": "인천광역시"}
RECENT_N = 6


def _js_str(v):
    """JS 의 문자열 연결 결과와 같은 키를 만들기 위한 최소 변환."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _num(v):
    # JSON 의 1658.0 은 JS 에서 1658 — 출력도 정수면 정수로 맞춘다
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def median(arr):
    a = sorted(v for v in arr if v is not None and v == v and v > 0)
    if not a:
        return 0
    m = len(a) // 2
    return a[m] if len(a) % 2 else (a[m - 1] + a[m]) / 2


def _minus_years(d, n):
    # JS setFullYear 와 같음(2월 29일은 3월 1일이 됨)
    try:
        return d.replace(year=d.year - n)
    except ValueError:
        return date(d.year - n, 3, 1)


def build(data_dir=DEFAULT_DATA_DIR):
    with open(os.path.join(data_dir, "meta.json"), encoding="utf-8") as f:
        meta = json.load(f)

    sgg_map = {g[0]: {"name": g[1], "sido": g[2]} for g in meta["sgg"]}
    dong_map = {}
    for sg_code, rows in meta["dongs"].items():
        sgg = sgg_map.get(sg_code)
        for d in rows:
            dong_map[d[0]] = {"name": d[1], "sgCode": sg_code,
                              "sgName": sgg["name"] if sgg else "",
                              "sido": sgg["sido"] if sgg else ""}

    years = meta["years"] if isinstance(meta["years"], list) else list(meta["years"].keys())
    sig = hashlib.sha1()
    year_arrays = []
    for y in years:
        p = os.path.join(data_dir, "deals_%s.json" % y)
        with open(p, "rb") as f:
            raw = f.read()
        sig.update(raw)
        year_arrays.append(json.loads(raw.decode("utf-8")))

    all_deals = []
    seen = {}
    by_pnu = {}
    for arr in year_arrays:
        for r in arr:
            r = list(r) + [None] * (15 - len(r))
            if r[14]: continue   # 해제 신고된 거래는 common.js DC.loadData 와 똑같이 제외(데이터에는 표시로 남음)
            dk = "|".join([r[1] or (_js_str(r[0]) + "|" + _js_str(r[2])),
                           _js_str(r[3]), _js_str(r[7]), _js_str(r[8] or 0)])
            prev = seen.get(dk)
            if prev is not None:
                if r[9] and (not prev["ba"] or r[9] > prev["ba"]):
                    prev["ba"] = r[9]
                    prev["bppp"] = prev["p"] / (prev["ba"] / PY) if prev["la"] > 0 else 0
                continue
            dm = dong_map.get(r[0])
            if not dm:
                continue
            price = r[7]
            la = r[8] or 0
            ba = r[9] or 0
            jibun = r[2] or ""
            is_san = bool(r[1]) and len(r[1]) >= 11 and r[1][10] == "2"
            jibun_disp = ((("산 " if is_san and not jibun.startswith("산") else "") + jibun) if jibun else "")
            short_a = dm["sgName"] + " " + dm["name"] + (" " + jibun_disp if jibun_disp else "")
            deal = {
                "pn": r[1] or "", "j": jibun_disp, "d": r[3], "ym": r[3][:7],
                "k": r[4], "u": r[5], "yb": r[6] or 0, "p": price, "la": la, "ba": ba,
                "dt": r[10], "by": r[11], "memo": r[12] or "",
                "sido": dm["sido"],
                "lppp": price / (la / PY) if la > 0 else 0,
                "bppp": price / (ba / PY) if ba > 0 else 0,
                "shortAddr": short_a, "addr": SIDO_FULL.get(dm["sido"], dm["sido"]) + " " + short_a,
            }
            all_deals.append(deal)
            seen[dk] = deal
            if r[1]:
                by_pnu.setdefault(r[1], []).append(deal)

    # JS: d 내림차순, 같으면 p 내림차순, 같으면 원래 순서(안정 정렬)
    all_deals.sort(key=lambda x: (x["d"], x["p"]), reverse=True)

    recent = [d for d in all_deals
              if d["sido"] == "서울" and d["pn"] and d["j"] and "*" not in str(d["j"])][:RECENT_N]

    def card(d):
        out = {k: _num(v) for k, v in d.items() if k not in ("sido", "ym")}
        # 상세 모달의 '동일 필지 거래이력' — DC.byPnu 와 같은 삽입 순서(정렬은 화면에서 함)
        out["hist"] = [{"d": h["d"], "dt": h["dt"], "p": _num(h["p"]), "lppp": _num(h["lppp"])}
                       for h in by_pnu.get(d["pn"], [d])]
        return out

    latest_ym = all_deals[0]["ym"] if all_deals else ""
    ym_deals = [d for d in all_deals if d["ym"] == latest_ym]
    seoul_ym = [d for d in ym_deals if d["sido"] == "서울"]

    # 서울 최근 1년(시장분석 기본 화면과 같은 기간 계산: stats.html getCutoffs(1), 한국 시간)
    seoul_y = None
    if all_deals:
        end = date.fromisoformat(all_deals[0]["d"])
        cut = [(_minus_years(end, k) - timedelta(days=1)).isoformat() for k in (1, 2)]
        cur = [d for d in all_deals if d["sido"] == "서울" and d["d"] >= cut[0]]
        prev = [d for d in all_deals if d["sido"] == "서울" and cut[1] <= d["d"] < cut[0]]
        seoul_y = {"n": len(cur), "med": _num(median([d["lppp"] for d in cur])),
                   "chg": (len(cur) - len(prev)) / len(prev) * 100 if prev else None}

    period = meta["meta"].get("period") or ""
    return {
        "schema": SCHEMA,
        "src": {
            "built": meta["meta"].get("built"),
            "period": period,
            "years": {str(y): len(a) for y, a in zip(years, year_arrays)},
            "sig": sig.hexdigest()[:16],
        },
        "count": len(all_deals),
        "latest": all_deals[0]["d"] if all_deals else period.split("~")[-1].strip(),
        "period": period,
        "recent": [card(d) for d in recent],
        "market": {
            "ym": latest_ym,
            "n": len(ym_deals),
            "sum": _num(sum(d["p"] for d in ym_deals)),
            "seoulMed": _num(median([d["lppp"] for d in seoul_ym])),
        },
        "seoulYear": seoul_y,
    }


def dumps(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def write(data_dir=DEFAULT_DATA_DIR):
    obj = build(data_dir)
    path = os.path.join(data_dir, "home.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(dumps(obj))
    os.replace(tmp, path)  # 중간에 끊겨도 반쯤 쓴 파일이 남지 않게
    return path, obj


def main(argv):
    data_dir = DEFAULT_DATA_DIR
    for a in argv:
        if a.startswith("--data-dir="):
            data_dir = a.split("=", 1)[1]
    if "--check" in argv:
        path = os.path.join(data_dir, "home.json")
        want = dumps(build(data_dir))
        try:
            with open(path, encoding="utf-8") as f:
                have = f.read()
        except FileNotFoundError:
            have = ""
        if have != want:
            print("HOME_SUMMARY_STALE: data/home.json 이 실거래 데이터와 다릅니다. "
                  "python3 scripts/build_home_summary.py 로 다시 만드세요.", file=sys.stderr)
            return 1
        print("HOME_SUMMARY_OK")
        return 0
    path, obj = write(data_dir)
    print("HOME_SUMMARY: %s %d bytes · 거래 %d건 · 최신 %s · 최근카드 %d장 · sig %s" % (
        os.path.relpath(path, ROOT), os.path.getsize(path), obj["count"], obj["latest"],
        len(obj["recent"]), obj["src"]["sig"]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
