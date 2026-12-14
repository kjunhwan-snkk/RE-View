#!/usr/bin/env python3
"""
지역 실거래 토지 평당가 지수(land_ppp.json) 생성기.

알이뷰 '규모검토'의 예상 매각대금 자동 산식이 쓰는 지역 기준값을 미리 계산해 둔다.
브라우저가 20,000여 건 전체 실거래를 다시 내려받지 않아도 되도록, 법정동·시군구·시도
세 층위의 표본을 압축해 담는다.

  - 표본: 국토부 상업·업무용 실거래 중 '토지' 거래(대지면적>0), 최근 3년(최신 거래일 기준)
  - 평당가: 거래금액(만원) ÷ (대지면적(㎡) ÷ 3.305785)
  - 중위값: 표본 5건 이상이면 상·하위 10%를 절사한 중위값(이상치 완화)
  - 동 항목에는 원 표본값을 그대로 담아, 화면에서 반경 검색 시 인근 동 표본을 합산할 수 있게 한다.

사용: python3 scripts/build_land_ppp.py
"""
import datetime
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
META_PATH = os.path.join(DATA_DIR, "meta.json")
OUT_PATH = os.path.join(DATA_DIR, "land_ppp.json")
PY = 3.305785
YEARS_BACK = 3
MIN_PPP = 30          # 만원/평 — 도로·구거 등 사실상 대지가 아닌 표본 제거
MAX_PPP = 100000      # 만원/평 — 10억/평 초과는 지분·특수거래로 본다


def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def trim_median(vals):
    """표본 5건 이상이면 상·하위 10%를 절사한 중위값."""
    a = sorted(v for v in vals if v and v > 0)
    n = len(a)
    if not n:
        return 0
    k = int(n * 0.1)
    if n >= 5 and k >= 1:
        a = a[k:n - k]
    m = len(a) // 2
    return round(a[m] if len(a) % 2 else (a[m - 1] + a[m]) / 2)


def ppp(rec):
    la = rec[8] or 0
    price = rec[7] or 0
    if la <= 0 or price <= 0:
        return 0
    return price / (la / PY)


def main():
    meta = load_json(META_PATH, None)
    if not meta:
        print("meta.json 없음", file=sys.stderr)
        return 1
    sgg_name = {g[0]: (g[1], g[2]) for g in meta.get("sgg", [])}
    dong_info = {}   # 법정동코드 → (이름, sgg코드, lat, lng)
    for sg_code, ds in meta.get("dongs", {}).items():
        for d in ds:
            dong_info[d[0]] = (d[1], sg_code, d[3], d[4])

    deals = []
    for y in meta.get("years", []):
        arr = load_json(os.path.join(DATA_DIR, "deals_%s.json" % y), [])
        deals.extend(arr)
    if not deals:
        print("실거래 데이터 없음", file=sys.stderr)
        return 1
    deals.sort(key=lambda r: r[3] or "", reverse=True)
    latest = deals[0][3]
    d0 = datetime.date.fromisoformat(latest)
    try:
        cut = d0.replace(year=d0.year - YEARS_BACK).isoformat()
    except ValueError:  # 2/29
        cut = d0.replace(year=d0.year - YEARS_BACK, day=28).isoformat()

    land_by_dong, all_by_dong = {}, {}
    land_by_sgg, all_by_sgg = {}, {}
    land_by_sido, all_by_sido = {}, {}
    for r in deals:
        if (r[3] or "") < cut:
            continue
        code = r[0]
        info = dong_info.get(code)
        if not info:
            continue
        sg = info[1]
        sido = sgg_name.get(sg, ("", ""))[1]
        v = ppp(r)
        all_by_dong.setdefault(code, [])
        if v:
            all_by_dong[code].append(v)
        if r[4] != "토지" or not v:
            continue
        if v < MIN_PPP or v > MAX_PPP:
            continue
        land_by_dong.setdefault(code, []).append(v)
        land_by_sgg.setdefault(sg, []).append(v)
        if sido:
            land_by_sido.setdefault(sido, []).append(v)

    # 전체(토지+건물) 대지 평당가 — 토지 표본이 얇은 지역의 보조 기준
    for code in list(all_by_dong.keys()):
        pass
    for r in deals:
        if (r[3] or "") < cut:
            continue
        info = dong_info.get(r[0])
        if not info:
            continue
        sg = info[1]
        sido = sgg_name.get(sg, ("", ""))[1]
        v = ppp(r)
        if not v:
            continue
        all_by_sgg.setdefault(sg, []).append(v)
        if sido:
            all_by_sido.setdefault(sido, []).append(v)

    dongs = {}
    for code, (name, sg, lat, lng) in dong_info.items():
        lv = sorted(round(x) for x in land_by_dong.get(code, []))
        av = all_by_dong.get(code, [])
        if not lv and len(av) < 2:
            continue
        dongs[code] = [name, sg, round(lat, 6), round(lng, 6), lv, len(av), trim_median(av)]

    sgg = {}
    for code, (name, sido) in sgg_name.items():
        lv = land_by_sgg.get(code, [])
        sgg[code] = [name, sido, len(lv), trim_median(lv), len(all_by_sgg.get(code, [])), trim_median(all_by_sgg.get(code, []))]

    sido = {}
    for nm, lv in land_by_sido.items():
        sido[nm] = [len(lv), trim_median(lv), len(all_by_sido.get(nm, [])), trim_median(all_by_sido.get(nm, []))]

    out = {
        "meta": {
            "src": "국토교통부 상업·업무용 부동산 매매 실거래가(토지) · 대지면적 기준 평당가",
            "generatedAt": datetime.date.today().isoformat(),
            "from": cut, "to": latest, "yearsBack": YEARS_BACK,
            "unit": "만원/평", "py": PY,
            "rule": "토지 거래금액 ÷ (대지면적 ÷ 3.305785) · 5건 이상 절사(10%) 중위",
            "fields": {
                "dongs": "[이름, 시군구코드, lat, lng, [토지 평당가 표본…], 전체거래 표본수, 전체거래 중위]",
                "sgg": "[이름, 시도, 토지 표본수, 토지 중위, 전체거래 표본수, 전체거래 중위]",
                "sido": "[토지 표본수, 토지 중위, 전체거래 표본수, 전체거래 중위]"
            }
        },
        "dongs": dongs,
        "sgg": sgg,
        "sido": sido,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(OUT_PATH)
    print(json.dumps({
        "out": OUT_PATH, "bytes": size, "from": cut, "to": latest,
        "landSamples": sum(len(v) for v in land_by_dong.values()),
        "dongs": len(dongs), "sgg": len(sgg),
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
