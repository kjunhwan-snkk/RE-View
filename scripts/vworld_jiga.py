# -*- coding: utf-8 -*-
"""VWorld 개별공시지가 조회 — 매일 갱신 때 '추정' 공시지가를 실제 값으로 바꾼다.

키는 환경변수 VWORLD_API_KEY(필요하면 VWORLD_DOMAIN)에서만 읽는다. 파일·출력·오류 문구에 남기지 않는다.
키가 없거나 조회가 안 되면 아무것도 바꾸지 않는다(추정 값 그대로).
연도 규칙은 서울과 같다: 거래월 5~12월은 그해, 1~4월은 전년 공시지가.
"""
import json
import os
import time
import urllib.parse
import urllib.request

import extra_fields
import seoul_jiga

URL = "https://api.vworld.kr/ned/data/getIndvdLandPriceAttr"
MAX_PNU = 300    # 하루에 조회할 필지 수
MAX_SEC = 60     # 하루에 쓰는 시간(초)
MAX_FAIL = 5     # 잇달아 이만큼 실패하면 그날은 멈춘다


def fetch(pnu, key, domain="", timeout=8):
    """필지 1곳의 {연도: 원/㎡}. 값이 없으면 {}, 조회가 안 되면 예외(키는 담지 않음)."""
    q = {"key": key, "pnu": pnu, "format": "json", "numOfRows": 100, "pageNo": 1}
    if domain:
        q["domain"] = domain
    try:
        req = urllib.request.Request(URL + "?" + urllib.parse.urlencode(q), headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = json.loads(r.read().decode("utf-8", errors="replace"))
        box = body["indvdLandPrices"]
    except Exception as e:  # noqa: BLE001
        raise RuntimeError("VWorld 개별공시지가 조회 실패: " + type(e).__name__) from None
    if box.get("resultCode"):
        raise RuntimeError("VWorld 개별공시지가 응답 오류")
    rows = box.get("field") or []
    out = {}
    for x in [rows] if isinstance(rows, dict) else rows:
        y, v = extra_fields.to_num(x.get("stdrYear")), extra_fields.to_num(x.get("pblntfPclnd"))
        if y and v:
            out[y] = v
    return out


def targets(deals_by_year, months=12):
    """최근 거래 가운데 공시지가가 추정이거나 빈 것(지번이 확인된 거래만). 새 거래부터."""
    F = extra_fields.F
    rows = [(yr, r) for yr, arr in deals_by_year.items() for r in arr
            if len(r) >= extra_fields.SIZE and r[1] and "*" not in str(r[2])
            and (r[F["gsrc"]] == "추정" or not r[F["gong"]])]
    if not rows:
        return []
    y, m = map(int, max(r[3] for arr in deals_by_year.values() for r in arr)[:7].split("-"))
    m -= months
    while m < 1:
        y, m = y - 1, m + 12
    lo = "%04d-%02d" % (y, m)
    return sorted((x for x in rows if x[1][3][:7] >= lo), key=lambda x: x[1][3], reverse=True)


def refresh(deals_by_year, key="", get=fetch, log=print, max_sec=MAX_SEC):
    """실제 값이 확인된 거래만 고친다. 돌려주는 값: (바꾼 건수, 바뀐 연도 목록)"""
    key = key or os.environ.get("VWORLD_API_KEY", "").strip()
    if not key:
        return 0, []
    F, dom, seen, n, years, bad, t0 = extra_fields.F, os.environ.get("VWORLD_DOMAIN", "").strip(), {}, 0, set(), 0, time.time()
    for yr, r in targets(deals_by_year):
        p = r[1]
        if p not in seen:
            if len(seen) >= MAX_PNU or time.time() - t0 > max_sec:
                break
            try:
                seen[p] = get(p, key, dom)
                bad = 0
            except RuntimeError as e:
                seen[p], bad = {}, bad + 1
                log("VWORLD_JIGA_WARN: " + str(e))
                if bad >= MAX_FAIL:
                    break
        v = seen[p].get(seoul_jiga.price_year(r[3]))
        if v:
            r[F["gong"]], r[F["gsrc"]] = v, ""
            n += 1
            years.add(yr)
    return n, sorted(years)
