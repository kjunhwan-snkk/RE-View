# -*- coding: utf-8 -*-
"""실거래 레코드(deals_YYYY.json) 13번째(비고) 뒤에 붙는 가치평가 항목.

앞 13칸(0~12)은 그대로 두고 13번부터 덧붙인다. 값이 없으면 "" 이다.
"""
F = {"zone": 13, "cancel": 14, "seller": 15, "road": 16, "gf": 17, "uf": 18, "elv": 19,
     "park": 20, "strc": 21, "bcr": 22, "far": 23, "apr": 24, "gong": 25, "gsrc": 26}
NAMES = ["용도지역", "해제여부", "매도주체", "도로명주소", "지상층수", "지하층수", "승강기(대)",
         "주차(대)", "구조", "건폐율(%)", "용적률(%)", "사용승인일", "공시지가(원/㎡)", "공시지가 구분"]
SIZE = 27


def pad(rec):
    while len(rec) < SIZE:
        rec.append("")
    return rec


def _set(rec, name, v):
    if v in (None, "") or rec[F[name]] == v:
        return False
    rec[F[name]] = v
    return True


def apply_trade(rec, it):
    """국토부 실거래 응답 1건 → 용도지역·매도주체. 바뀌면 True."""
    pad(rec)
    a = _set(rec, "zone", (it.get("landUse") or "").strip().replace("지역", ""))
    return _set(rec, "seller", (it.get("slerGbn") or "").strip()) or a


def mark_cancel(rec, it):
    pad(rec)
    return _set(rec, "cancel", "해제" + (" " + it["cdealDay"].strip() if it.get("cdealDay") else ""))


def to_num(v):
    """공시지가를 숫자로 맞춘다. 외부 조회 값이 글자('8974000')로 들어오면 정렬·계산이 멈춘다"""
    try:
        return int(float(str(v).replace(",", ""))) if v not in ("", None) else ""
    except ValueError:
        return ""


def fill_gongsi(rec, by_dong):
    """새 거래에 공시지가를 채운다. 같은 필지의 기존 값이 있으면 그 값, 없으면 같은 동·같은 용도지역에서
    본번이 가까운 거래 3건의 중위값('추정'). 해마다 5월에 새 공시지가 파일로 다시 붙이면 '추정'이 실제 값으로 바뀐다."""
    pad(rec)
    for r in [rec] + by_dong.get(rec[0], []):
        if len(r) >= SIZE and isinstance(r[F["gong"]], str) and r[F["gong"]]:
            r[F["gong"]] = to_num(r[F["gong"]])
    if rec[F["gong"]]:
        return False
    pool = [r for r in by_dong.get(rec[0], []) if r is not rec and len(r) >= SIZE and r[F["gong"]]]
    same = [r for r in pool if rec[1] and r[1] == rec[1]]
    if same:
        last = max(same, key=lambda r: r[3])
        rec[F["gong"]], rec[F["gsrc"]] = last[F["gong"]], last[F["gsrc"]]
        return True
    pool = [r for r in pool if r[F["zone"]] and r[F["zone"]] == rec[F["zone"]]]
    if not pool:
        return False

    def bun(r):
        s = "".join(c if c.isdigit() else " " for c in str(r[2] or "")).split()
        return int(s[0]) if s and "*" not in str(r[2]) else None

    b = bun(rec)
    if b is not None:
        pool = sorted(pool, key=lambda r: abs((bun(r) if bun(r) is not None else 9999) - b))[:3]
    v = sorted(r[F["gong"]] for r in pool)
    rec[F["gong"]], rec[F["gsrc"]] = v[len(v) // 2], "추정"
    return True


def _n(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0
    return int(f) if f == int(f) else round(f, 2)


def apply_building(rec, items):
    """건축물대장 표제부 → 도로명·층수·승강기 등.

    거래 뒤에 새로 지은 건물의 대장이면 거래 당시 건물이 아니므로 도로명만 붙인다.
    """
    pad(rec)
    if not items:
        return _set(rec, "road", "-") if not rec[F["road"]] else False  # 대장 없음(다시 조회하지 않게 표시)
    main = max(items, key=lambda x: _n(x.get("totArea")))
    ch = _set(rec, "road", " ".join((main.get("newPlatPlc") or "").split()))
    apr = (main.get("useAprDay") or "").strip()
    apr = apr if len(apr) >= 4 and apr[:4].isdigit() and apr[:4] > "1900" else ""
    if apr and (apr[:8] > rec[3].replace("-", "") or (rec[6] and int(apr[:4]) - int(rec[6]) > 1)):
        return ch
    if rec[4] == "토지":
        return ch
    tot = lambda *k: sum(_n(x.get(c)) for x in items for c in k)
    for name, v in (
        ("gf", max(_n(x.get("grndFlrCnt")) for x in items) or ""),
        ("uf", max(_n(x.get("ugrndFlrCnt")) for x in items)),
        ("elv", tot("rideUseElvtCnt")),
        ("park", tot("indrMechUtcnt", "oudrMechUtcnt", "indrAutoUtcnt", "oudrAutoUtcnt")),
        ("strc", (main.get("strctCdNm") or "").strip()),
        ("bcr", _n(main.get("bcRat")) or ""),
        ("far", _n(main.get("vlRat")) or ""),
        ("apr", apr),
    ):
        ch = _set(rec, name, v) or ch
    return ch
