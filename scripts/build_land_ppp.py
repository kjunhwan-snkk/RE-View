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

같이 계산하는 것: **지역 공시지가 배수**(jigaFactor)
  - 배수 = 해당 필지 실거래 토지 평당가 ÷ (같은 필지 개별공시지가 평당가 × 시점보정)
  - 표본은 data/jiga_cache.json(VWorld 개별공시지가 조회 결과)에 있는 필지로 한정한다.
  - 구(시군구) 중위 → 표본 3~4건은 시·도 중위와 반반 보정 → 표본 2건 이하는 시·도 → 시·도도 없으면 전국.
    규모검토의 공시지가 폴백은 이 순서로 배수를 적용한다.

사용: python3 scripts/build_land_ppp.py
"""
import datetime
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
META_PATH = os.path.join(DATA_DIR, "meta.json")
INDEX_PATH = os.path.join(DATA_DIR, "land_index.json")
JIGA_PATH = os.path.join(DATA_DIR, "jiga_cache.json")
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


def trim_median_f(vals):
    """trim_median 과 같은 규칙이되 반올림하지 않는다(배수 계산용)."""
    a = sorted(v for v in vals if v and v > 0)
    n = len(a)
    if not n:
        return 0
    k = int(n * 0.1)
    if n >= 5 and k >= 1:
        a = a[k:n - k]
    m = len(a) // 2
    return a[m] if len(a) % 2 else (a[m - 1] + a[m]) / 2


def ppp(rec):
    la = rec[8] or 0
    price = rec[7] or 0
    if la <= 0 or price <= 0:
        return 0
    return price / (la / PY)


def cum_index():
    """시·도 월별 지가변동률 → 2022-01=100 누적지수 (공시지가 기준일 → 거래월 시점보정)."""
    d = load_json(INDEX_PATH, None) or {}
    out = {}
    for nm, months in (d.get("regions") or {}).items():
        base, c = None, {}
        for ym in sorted(months):
            base = 100.0 if base is None else base * (1 + months[ym] / 100.0)
            c[ym] = base
        out[nm] = c
    return out


def build_jiga_factor(deals, dong_info, sgg_name, cut, latest):
    """구별·시도별 공시지가 배수(실거래 평당가 ÷ 공시지가 평당가)를 계산한다."""
    cache = load_json(JIGA_PATH, None) or {}
    jiga = cache.get("pnu") or {}
    if not jiga:
        return None
    cum = cum_index()
    by_sgg, by_sido = {}, {}
    for r in deals:
        if (r[3] or "") < cut:
            continue
        if r[4] != "토지":
            continue
        info = dong_info.get(r[0])
        pnu = str(r[1] or "")
        years = jiga.get(pnu)
        if not info or not years:
            continue
        v = ppp(r)
        if not v:
            continue
        y = (r[3] or "")[:4]
        if y not in years:
            cand = [k for k in years if k <= y]
            if not cand:
                continue
            y = max(cand)
        jp = years[y] * PY / 10000.0                 # 만원/평
        sido = sgg_name.get(info[1], ("", ""))[1]
        c = cum.get(sido) or {}
        m0, m1 = y + "01", (r[3] or "")[:7]
        adj = (c[m1] / c[m0]) if (m0 in c and m1 in c and m1 >= m0) else 1.0
        jp *= adj
        if jp <= 0:
            continue
        ratio = v / jp
        if not (0.8 <= ratio <= 12):                 # 개발기대·지분·특수관계 등 제외
            continue
        by_sgg.setdefault(info[1], {})[pnu] = ratio  # 같은 필지 반복거래는 1건으로

    for sg, d in by_sgg.items():
        sido = sgg_name.get(sg, ("", ""))[1]
        by_sido.setdefault(sido, []).extend(d.values())

    sgg_f, sido_f = {}, {}
    for sg, d in by_sgg.items():
        vals = list(d.values())
        sgg_f[sg] = [len(vals), trim_median_f(vals)]
    for nm, vals in by_sido.items():
        if vals:
            sido_f[nm] = [len(vals), trim_median_f(vals)]
    allr = [v for vals in by_sido.values() for v in vals]
    if not allr:
        return None
    dflt = trim_median_f(allr)

    out_sgg, out_sido = {}, {}
    for nm, (n, med) in sido_f.items():
        out_sido[nm] = [round(med, 2), n]
    for sg, (n, med) in sgg_f.items():
        sido = sgg_name.get(sg, ("", ""))[1]
        sd = sido_f.get(sido)
        if n >= 5:
            f = med
        elif n >= 3 and sd:
            f = med * 0.5 + sd[1] * 0.5            # 표본이 얇으면 시·도 중위와 반반 보정
        elif sd:
            f = sd[1]
        else:
            f = dflt
        out_sgg[sg] = [round(f, 2), n]
    return {
        "meta": {
            "src": "VWorld 개별공시지가(data/jiga_cache.json) × 국토부 상업·업무용 토지 실거래",
            "unit": "배", "default": round(dflt, 2), "from": cut, "to": latest,
            "rule": "토지 실거래 평당가 ÷ (동일 필지 개별공시지가 평당가 × 시점보정). 구 중위, 표본 3~4건은 시·도와 반반, 2건 이하는 시·도 → 전국",
            "samples": sum(len(d) for d in by_sgg.values()),
            "fields": {"sgg": "[배수, 표본수]", "sido": "[배수, 표본수]"},
        },
        "default": round(dflt, 2),
        "sido": out_sido,
        "sgg": out_sgg,
    }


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

    jf = build_jiga_factor(deals, dong_info, sgg_name, cut, latest)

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
        "jigaFactor": jf,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(OUT_PATH)
    print(json.dumps({
        "out": OUT_PATH, "bytes": size, "from": cut, "to": latest,
        "landSamples": sum(len(v) for v in land_by_dong.values()),
        "dongs": len(dongs), "sgg": len(sgg),
        "jigaDefault": (jf or {}).get("default"), "jigaSgg": len((jf or {}).get("sgg", {})),
        "jigaSamples": ((jf or {}).get("meta") or {}).get("samples"),
    }, ensure_ascii=False))
    return 0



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
        _rc = main()
    finally:
        _stamp_version()
    sys.exit(_rc)
