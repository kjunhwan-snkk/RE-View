#!/usr/bin/env python3
"""
Daily MOLIT (국토교통부 실거래가 OpenAPI) updater for 수도권 10억+ 비집합·비지분 상업업무용/토지 매매 DB.
Reads DATA_GO_KR_API_KEY from environment (via Pickle vault).

중복 판정: PNU | 계약일 | 금액 | 대지면적 (연면적은 키에서 제외, 들어온 값 중 최댓값으로 합침)
  + 마스킹 지번('*')으로 들어온 거래는, 이미 같은 (법정동코드 | 계약일 | 금액 | 대지면적 | 연면적)의
    비마스킹(지번 복원) 거래가 DB에 있으면 중복으로 보고 추가하지 않는다.
"""
import argparse
import datetime
import json
import math
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
META_PATH = os.path.join(DATA_DIR, "meta.json")
EXCEL_OUT = os.path.abspath(os.path.join(ROOT, "..", "..", "downloads", "real_estate_db_수도권_10억이상_최신.xlsx"))

NRG_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade"
LAND_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade"
BLDG_URL = "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo"

PNU_GEO_PATH = os.path.join(DATA_DIR, "pnu_geo.json")
RESOLVE_CACHE_PATH = os.path.join(ROOT, "scripts", "masked_resolve_cache.json")
RESOLVE_RETRY_DAYS = 7      # 미매칭/다수후보는 7일 뒤에 다시 시도
RESOLVE_BROAD_RETRY_DAYS = 30  # 범위가 넓어 스캔 상한을 넘은 건은 30일 뒤에 다시 시도
RESOLVE_MAX_SCAN_PAGES = 45  # 지번 범위 스캔 상한(페이지)
RESOLVE_ROWS = 100
RESOLVE_WORKERS = 6         # 건축HUB 조회 병렬 수(503·빈응답 잦아 재시도 포함해도 6이 무리 없음)
RESOLVE_BUDGET_SEC = 60     # 한 실행에서 지번 역추적에 쓰는 시간 상한(초). 0이면 생략
SCRIPT_TIME_LIMIT_SEC = 240  # 수집+역추적 전체 목표 시간(초). 남은 시간만큼 역추적 예산을 줄인다
RESOLVE_HTTP_RETRIES = 7    # 건축HUB 503·빈응답·타임아웃 등 일시 오류 재시도 횟수(응답 실패율 30~40%라 넉넉히)


def fetch_xml(url: str, skey: str, lawd_cd: str, deal_ymd: str) -> list[dict]:
    items = []
    page = 1
    while True:
        q = f"{url}?serviceKey={skey}&LAWD_CD={lawd_cd}&DEAL_YMD={deal_ymd}&numOfRows=1000&pageNo={page}"
        req = urllib.request.Request(q, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as r:
            txt = r.read().decode("utf-8", errors="replace")
        root = ET.fromstring(txt)
        rc = (root.findtext(".//resultCode") or "").strip()
        if rc not in ("00", "000", ""):
            raise RuntimeError(f"API error {rc}: {root.findtext('.//resultMsg')}")
        batch = root.findall(".//item")
        for el in batch:
            d = {c.tag: (c.text or "").strip() for c in el}
            items.append(d)
        total = int((root.findtext(".//totalCount") or "0").strip() or "0")
        if page * 1000 >= total or not batch:
            break
        page += 1
    return items


def parse_jibun(jibun: str) -> tuple[str, str, str]:
    j = (jibun or "").strip()
    is_san = "2" if j.startswith("산") else "1"
    j_clean = j[1:].strip() if j.startswith("산") else j
    parts = j_clean.split("-")
    bon = "".join(ch for ch in parts[0] if ch.isdigit())[:4].zfill(4)
    bu = "".join(ch for ch in (parts[1] if len(parts) > 1 else "") if ch.isdigit())[:4].zfill(4)
    return is_san, bon, bu


def make_pnu(dong_code: str, jibun: str) -> str:
    """마스킹된 지번('7**')은 PNU를 만들 수 없으므로 빈 문자열(가짜 필지번호 금지)."""
    if not dong_code or not jibun or "*" in jibun:
        return ""
    is_san, bon, bu = parse_jibun(jibun)
    return f"{dong_code}{is_san}{bon}{bu}"


def jibun_mask_compatible(masked_jibun: str, plain_jibun: str) -> bool:
    """마스킹 지번('9*')이 복원된 지번('99', '9-5')과 같은 지번 계열인지 확인한다."""
    mj = (masked_jibun or "").strip()
    uj = (plain_jibun or "").strip()
    if not mj or not uj or "*" not in mj:
        return False
    ms, us = mj.startswith("산"), uj.startswith("산")
    if ms != us:
        return False
    mcore = mj[1:].strip() if ms else mj
    ucore = uj[1:].strip() if us else uj
    pref = mcore.split("*", 1)[0]
    return (not pref) or ucore.startswith(pref)


def parse_amount(val: str) -> int:
    digits = "".join(ch for ch in (val or "") if ch.isdigit())
    return int(digits) if digits else 0


# ---------------------------------------------------------- 건축HUB 지번 역추적
def _area(v) -> float:
    try:
        return float(str(v).replace(",", "") or 0)
    except (TypeError, ValueError):
        return 0.0


def parse_mask_jibun(jibun: str):
    """마스킹 지번('1*', '6**', '1***') → (산 여부, 본번 lo, 본번 hi). 마스킹이 아니면 None."""
    j = (jibun or "").strip()
    if "*" not in j:
        return None
    san = j.startswith("산")
    s = j[1:].strip() if san else j
    prefix = s.split("*", 1)[0]
    stars = s.count("*")
    if prefix and not prefix.isdigit():
        return None
    base = prefix or "0"
    lo = int(base + "0" * stars)
    hi = int(base + "9" * stars) if stars else lo
    return san, lo, hi


def parcel_to_jibun(san: bool, bun: str, ji: str) -> str:
    b, j = int(bun), int(ji)
    s = str(b) if j == 0 else f"{b}-{j}"
    return f"산 {s}" if san else s


def parcel_to_pnu(dong_code: str, san: bool, bun: str, ji: str) -> str:
    return f"{dong_code}{'2' if san else '1'}{int(bun):04d}{int(ji):04d}"


def _bun_int(x) -> int:
    try:
        return int(str(x.get("bun") or "0"))
    except ValueError:
        return -1


class ResolveStop(Exception):
    """역추적을 더 진행하면 안 되는 상황(시간 예산 소진·API 트래픽 한도)."""


class _RetryableError(Exception):
    """503·타임아웃·비JSON 응답 등 잠시 뒤 재시도할 수 있는 건축HUB 오류."""


class BldgHub:
    """건축HUB 표제부(getBrTitleInfo) 페이지 조회. 한 실행 안에서 페이지를 재사용한다.

    - 503·타임아웃·비JSON 응답은 짧게 쉬었다가 최대 RESOLVE_HTTP_RETRIES 번 재시도한다.
    - 같은 페이지를 여러 스레드가 동시에 요청하면 한 번만 호출하고 결과를 나눠 쓴다.
    - deadline(epoch 초)이 지나면 새 호출을 시작하지 않고 ResolveStop을 던진다.
    """

    def __init__(self, skey: str, deadline=None):
        self.skey = skey
        self.calls = 0
        self.errors = 0
        self.deadline = deadline
        self._lock = threading.Lock()
        self._pages = {}
        self._inflight = {}

    def _timeout(self) -> float:
        if not self.deadline:
            return 25.0
        left = self.deadline - time.time()
        if left <= 0:
            raise ResolveStop("시간 예산 소진")
        return max(3.0, min(25.0, left))

    def page(self, sigungu: str, bjdong: str, plat: str, p: int):
        k = (sigungu, bjdong, plat, p)
        while True:
            with self._lock:
                if k in self._pages:
                    return self._pages[k]
                ev = self._inflight.get(k)
                if ev is None:
                    ev = threading.Event()
                    self._inflight[k] = ev
                    owner = True
                else:
                    owner = False
            if owner:
                break
            ev.wait(timeout=30)

        q = (f"{BLDG_URL}?serviceKey={self.skey}&sigunguCd={sigungu}&bjdongCd={bjdong}"
             f"&platGbCd={plat}&numOfRows={RESOLVE_ROWS}&pageNo={p}&_type=json")
        last_err = None
        for attempt in range(1 + RESOLVE_HTTP_RETRIES):
            try:
                req = urllib.request.Request(q, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=self._timeout()) as r:
                    raw = r.read().decode("utf-8", errors="replace")
                if not raw.strip():
                    raise _RetryableError("건축HUB 빈 응답")
                try:
                    d = json.loads(raw)
                except json.JSONDecodeError:
                    raise _RetryableError("건축HUB 응답이 JSON이 아님(키 승인/트래픽 확인)")
                resp = d.get("response") or {}
                hdr = resp.get("header") or {}
                code = str(hdr.get("resultCode") or "")
                msg = str(hdr.get("resultMsg") or "")
                if code not in ("", "0", "00", "000"):
                    if "LIMIT" in msg.upper() or code == "22":
                        raise ResolveStop(f"건축HUB 트래픽 한도({code} {msg})")
                    raise _RetryableError(f"건축HUB {code} {msg}")
                body = resp.get("body") or {}
                total = int(str(body.get("totalCount") or "0"))
                items = body.get("items")
                if isinstance(items, dict):
                    it = items.get("item") or []
                    if isinstance(it, dict):
                        it = [it]
                else:
                    it = []
                with self._lock:
                    self.calls += 1
                    self._pages[k] = (total, it)
                    self._inflight.pop(k, None).set()
                return total, it
            except ResolveStop:
                with self._lock:
                    self._inflight.pop(k, None).set()
                raise
            except (_RetryableError, urllib.error.HTTPError, urllib.error.URLError,
                    TimeoutError, OSError) as e:
                last_err = e
                if isinstance(e, urllib.error.HTTPError) and 400 <= e.code < 500 and e.code != 429:
                    break  # 4xx(429 제외)는 재시도해도 소용없다
                if attempt < RESOLVE_HTTP_RETRIES:
                    time.sleep(min(2.0, 0.4 * (attempt + 1)))
            except Exception as e:  # noqa: BLE001 - 예상 밖 오류는 바로 실패 처리
                last_err = e
                break
        with self._lock:
            self.errors += 1
            self._inflight.pop(k, None).set()
        raise RuntimeError(f"건축HUB 조회 실패: {last_err}")


def find_start_page(hub: BldgHub, sigungu: str, bjdong: str, plat: str, pages: int, lo: int) -> int:
    """페이지 순서(bun 오름차순)에서 '이 페이지의 마지막 bun >= lo'인 첫 페이지를 찾는다.

    마지막 페이지의 최대 bun과 범위 비율로 시작 페이지를 한 번 보간(선형 추정)해 보고
    이웃 페이지로 확정한다. 어긋나면 이분 탐색으로 좁힌다. 결과는 이분 탐색과 동일(정확)하다.
    """
    left, right = 1, pages
    if pages <= 1:
        return 1

    def last_bun(p):
        _, it = hub.page(sigungu, bjdong, plat, p)
        return _bun_int(it[-1]) if it else -1

    max_bun = last_bun(pages)
    if 0 <= max_bun < lo:
        return pages  # 이 동의 최대 bun 보다도 큰 범위 → 원래 이분 탐색과 같이 마지막 페이지 반환
    if max_bun > 0:
        est = int(math.ceil(lo * pages / max_bun))
        est = max(left, min(right, est))
        lb = last_bun(est)
        if lb < lo:
            if est < right and last_bun(est + 1) >= lo:
                return est + 1
            left = est + 1
        else:
            if est == 1 or last_bun(est - 1) < lo:
                return est
            right = est - 1
    while left < right:
        mid = (left + right) // 2
        if last_bun(mid) < lo:
            left = mid + 1
        else:
            right = mid
    return left


def scan_bun_range(hub: BldgHub, dong_code: str, san: bool, lo: int, hi: int):
    """해당 법정동에서 bun 이 lo~hi 인 표제부 행을 모은다(이진 탐색 시작 페이지).

    반환 (행 목록, truncated). truncated=True 는 범위가 스캔 상한(RESOLVE_MAX_SCAN_PAGES)을
    넘어 완전히 확인하지 못했다는 뜻 → 1:1 판정하지 않고 '범위 넓음'으로 캐시한다.
    스캔 전에 상한 위치의 페이지를 먼저 찍어보고, 범위가 상한을 넘으면 페이지를 긁지 않고 바로 반환한다.
    """
    sigungu, bjdong = dong_code[:5], dong_code[5:10]
    plat = "1" if san else "0"
    total, first = hub.page(sigungu, bjdong, plat, 1)
    if total <= 0 or not first:
        return [], False
    pages = (total + RESOLVE_ROWS - 1) // RESOLVE_ROWS
    left = find_start_page(hub, sigungu, bjdong, plat, pages, lo)

    probe = left + RESOLVE_MAX_SCAN_PAGES - 1
    if probe < pages:
        _, pit = hub.page(sigungu, bjdong, plat, probe)
        if pit and _bun_int(pit[-1]) <= hi:
            return [], True  # 상한 페이지까지도 hi 이하 → 범위가 상한 초과

    out, scanned, p = [], 0, left
    truncated = False
    while p <= pages:
        if scanned >= RESOLVE_MAX_SCAN_PAGES:
            truncated = True
            break
        _, it = hub.page(sigungu, bjdong, plat, p)
        scanned += 1
        if not it:
            break
        stop = False
        for x in it:
            b = _bun_int(x)
            if b > hi:
                stop = True
                break
            if b >= lo:
                out.append(x)
        if stop:
            break
        p += 1
    return out, truncated


def pick_parcel(items, la: float, ba: float, yb: int):
    """검증된 역추적 규칙으로 후보를 추린다. 1필지로 유일할 때만 ((bun, ji), 1)을 돌려준다.

    조건(모두 필수):
    - 거래 DB는 집합건물을 제외하므로 건축물대장이 '집합'(regstrGbCd 2)인 행은 후보에서 뺀다.
    - |연면적(totArea) − 거래 연면적| ≤ 5㎡ (거래 연면적이 있을 때)
    - |사용승인연도 − 건축년도| ≤ 1 (양쪽 값이 있을 때)
    - |대지면적(platArea) − 거래 대지면적| ≤ 5㎡ (거래 대지면적(la)과 표제부 platArea가
      모두 0보다 클 때). 크게 어긋나면 연면적만 같은 다른 필지일 수 있으므로
      추측으로 1:1 확정하지 않고 마스킹 상태로 남긴다.
    - platArea가 0인 구형 대장은 대지면적 비교가 불가능하므로 연면적·준공연도만으로 판정.
    """
    cand = []
    for x in items:
        if str(x.get("regstrGbCd") or "") == "2" or "집합" in str(x.get("regstrGbCdNm") or ""):
            continue
        if ba and abs(_area(x.get("totArea")) - ba) > 5.0:
            continue
        iyb = str(x.get("useAprDay") or "")[:4]
        if yb and iyb.isdigit() and abs(int(iyb) - yb) > 1:
            continue
        plat = _area(x.get("platArea"))
        if la and plat > 0 and abs(plat - la) > 5.0:
            continue  # 대지면적이 5㎡ 초과로 다르면 다른 필지로 본다(1:1 확정 금지)
        cand.append(x)
    parcels = {}
    for x in cand:
        parcels.setdefault((str(x.get("bun") or ""), str(x.get("ji") or "")), []).append(x)
    if len(parcels) != 1:
        return None, len(parcels)
    return next(iter(parcels)), 1


def _load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return default


def _save_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def dong_center_map(meta) -> dict:
    out = {}
    for _sgg, rows in (meta.get("dongs") or {}).items():
        for d in rows:
            if len(d) >= 5 and d[3] and d[4]:
                out.setdefault(d[0], (float(d[3]), float(d[4])))
    return out


def resolve_masked_buildings(deals_by_year, meta, skey, force=False, log=None,
                             budget_sec=RESOLVE_BUDGET_SEC, max_targets=0, dry_run=False):
    """마스킹 지번 일반건물을 건축HUB 표제부로 역추적해 지번·PNU·좌표를 채운다.

    1:1로 유일하게 확정된 건만 채우고, 다수 후보/미매칭은 마스킹 그대로 둔다.

    - 시간 예산(budget_sec)을 넘기면 새 건은 시작하지 않고 남은 건은 다음 실행으로 미룬다.
      예산 안에 끝난 건만 캐시·DB에 반영한다(중간에 끊겨도 손실 없음).
    - 최신 거래일부터, 같은 날짜면 지번 범위가 좁은(1* → 2** → 1***) 것부터 처리한다.
    - 범위가 스캔 상한을 넘은 건('broad')은 30일간 다시 조회하지 않는다.
    """
    t_start = time.time()
    stats = {"checked": 0, "resolved": 0, "miss": 0, "multi": 0, "broad": 0,
             "errors": 0, "cached": 0, "skipped": 0, "api_calls": 0,
             "changed_years": [], "budget_sec": budget_sec, "elapsed": 0.0}
    targets = [(yr, rec) for yr, arr in deals_by_year.items() for rec in arr
               if rec[4] == "일반건물" and "*" in (rec[2] or "")]
    if not targets:
        return stats

    stop_logged = {"done": False}

    def note_stop(msg):
        if not stop_logged["done"]:
            stop_logged["done"] = True
            if log:
                log(f"RESOLVE_STOP {msg}")

    deadline = time.time() + budget_sec if budget_sec and budget_sec > 0 else None
    cache = _load_json(RESOLVE_CACHE_PATH, {})
    geo = _load_json(PNU_GEO_PATH, {})
    dongs = dong_center_map(meta)
    hub = BldgHub(skey, deadline=deadline)
    today = datetime.date.today()
    changed, geo_changed = set(), False

    def plan(yr, rec):
        dong_code = rec[0]
        jibun = rec[2] or ""
        mask = parse_mask_jibun(jibun)
        if not mask:
            return None
        yb = int(rec[6] or 0)
        la, ba = _area(rec[8]), _area(rec[9])
        ckey = f"{dong_code}|{jibun}|{la}|{ba}|{yb}"
        cached = cache.get(ckey)
        if cached and not force and cached.get("r") != "hit":
            try:
                age = (today - datetime.date.fromisoformat(str(cached.get("at")))).days
            except ValueError:
                age = RESOLVE_BROAD_RETRY_DAYS
            ttl = RESOLVE_BROAD_RETRY_DAYS if cached.get("b") else RESOLVE_RETRY_DAYS
            if age < ttl:
                return {"state": "cached"}
        san, lo, hi = mask
        return {"state": "todo", "yr": yr, "rec": rec, "dong_code": dong_code,
                "jibun": jibun, "yb": yb, "la": la, "ba": ba, "ckey": ckey, "mask": mask,
                "date": rec[3] or "", "span": hi - lo + 1}

    def work(task):
        if deadline and time.time() >= deadline:
            return dict(task, state="skipped")
        san, lo, hi = task["mask"]
        try:
            items, truncated = scan_bun_range(hub, task["dong_code"], san, lo, hi)
        except ResolveStop as e:
            note_stop(str(e))
            return dict(task, state="skipped")
        except Exception as e:  # noqa: BLE001 - 한 건 실패가 전체 업데이트를 막지 않게
            return dict(task, state="error", err=str(e))
        if truncated:
            # 범위가 스캔 상한을 넘으면 부분 결과로 1:1 판정하지 않는다(오탐 방지)
            return dict(task, state="broad", n=2)
        parcel, n = pick_parcel(items, task["la"], task["ba"], task["yb"])
        if parcel:
            return dict(task, state="hit", parcel=parcel)
        return dict(task, state="multi" if n > 1 else "miss", n=n)

    planned = [t for t in (plan(yr, rec) for yr, rec in targets) if t]
    stats["cached"] = sum(1 for t in planned if t["state"] == "cached")
    todo = [t for t in planned if t["state"] == "todo"]
    # 최신 거래 먼저, 같은 날짜면 지번 범위가 좁은 것부터(reverse=True: -span 큰 순 = span 작은 순)
    todo.sort(key=lambda t: (t.get("date") or "", -t.get("span") or 0), reverse=True)
    if max_targets and max_targets > 0 and len(todo) > max_targets:
        stats["skipped"] += len(todo) - max_targets
        todo = todo[:max_targets]
    stats["checked"] = len(todo)
    results = []
    if todo:
        with ThreadPoolExecutor(max_workers=RESOLVE_WORKERS) as ex:
            results = list(ex.map(work, todo))

    for res in results:
        ckey, dong_code, jibun = res["ckey"], res["dong_code"], res["jibun"]
        if res["state"] == "skipped":
            stats["skipped"] += 1
            continue
        if res["state"] == "error":
            stats["errors"] += 1
            if log:
                log(f"RESOLVE_ERROR {dong_code} {jibun}: {res.get('err')}")
            continue
        if res["state"] == "broad":
            # 범위가 넓어 상한 초과 → 30일간 재조회하지 않는다
            cache[ckey] = {"r": "multi", "n": 2, "b": 1, "at": today.isoformat()}
            stats["broad"] += 1
            continue
        if res["state"] != "hit":
            n = res.get("n") or 0
            cache[ckey] = {"r": "multi" if n > 1 else "miss", "n": n, "at": today.isoformat()}
            stats["multi" if n > 1 else "miss"] += 1
            continue
        bun, ji = res["parcel"]
        san = res["mask"][0]
        new_jibun = parcel_to_jibun(san, bun, ji)
        new_pnu = parcel_to_pnu(dong_code, san, bun, ji)
        rec = res["rec"]
        rec[1], rec[2] = new_pnu, new_jibun
        if new_pnu not in geo or (geo[new_pnu] or [None, None, ""])[2] == "dong_center":
            center = dongs.get(dong_code)
            if center:
                geo[new_pnu] = [round(center[0], 6), round(center[1], 6), "dong_center"]
                geo_changed = True
        cache.pop(ckey, None)  # 확정된 건은 다시 조회할 필요가 없다
        stats["resolved"] += 1
        changed.add(res["yr"])
        if log:
            log(f"RESOLVED {dong_code} {jibun} -> {new_jibun} ({new_pnu})")

    if not dry_run:
        if changed:
            for yr in changed:
                arr = deals_by_year[yr]
                arr.sort(key=lambda r: r[3])
                _save_json(os.path.join(DATA_DIR, f"deals_{yr}.json"), arr)
        if geo_changed:
            _save_json(PNU_GEO_PATH, geo)
        if len(cache) > 1000:
            keep = sorted(cache.items(), key=lambda kv: str(kv[1].get("at")), reverse=True)[:1000]
            cache = dict(keep)
        _save_json(RESOLVE_CACHE_PATH, cache)

    stats["api_calls"] = hub.calls
    stats["changed_years"] = sorted(changed)
    stats["elapsed"] = round(time.time() - t_start, 1)
    if log:
        log("RESOLVE_SUMMARY " + json.dumps({k: stats[k] for k in (
            "checked", "resolved", "miss", "multi", "broad", "errors",
            "cached", "skipped", "api_calls", "elapsed")}, ensure_ascii=False))
    return stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", nargs="*", help="YYYYMM list (default: prev month + current month)")
    ap.add_argument("--export-excel", action="store_true", help="Always export Excel even if 0 new deals")
    ap.add_argument("--export-only", action="store_true", help="API 수집 없이 엑셀·메타만 재생성")
    ap.add_argument("--resolve-masked", action="store_true",
                    help="마스킹 지번 역추적 강제 실행(미매칭 캐시 무시)")
    ap.add_argument("--resolve-budget", type=int, default=RESOLVE_BUDGET_SEC,
                    help="마스킹 지번 역추적에 쓸 시간 상한(초). 0이면 생략 (기본 %d)" % RESOLVE_BUDGET_SEC)
    ap.add_argument("--resolve-max-targets", type=int, default=0,
                    help="한 실행에서 역추적할 최대 건수 (0=제한 없음, 시간 예산이 먼저 걸림)")
    ap.add_argument("--dry-run", action="store_true",
                    help="파일을 쓰지 않고 수집·역추적 결과만 출력(테스트용)")
    args = ap.parse_args()

    key = os.environ.get("DATA_GO_KR_API_KEY", "").strip()
    if not key and (not args.export_only or args.resolve_masked):
        print("ERROR: DATA_GO_KR_API_KEY env var is missing", file=sys.stderr)
        sys.exit(2)
    skey = urllib.parse.quote(key, safe="%") if key else ""

    now = datetime.datetime.now()
    if args.export_only:
        months = []
    elif args.months:
        months = args.months
    else:
        first_this = now.replace(day=1)
        prev = first_this - datetime.timedelta(days=1)
        months = sorted({prev.strftime("%Y%m"), now.strftime("%Y%m")})

    t_main = time.time()
    with open(META_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    # Build lookup (sgg_code, dong_name) -> dong_code
    dong_lookup = {}
    sgg_codes = []
    for sgg_row in meta["sgg"]:
        sg = sgg_row[0]
        sgg_codes.append(sg)
        for d_row in meta["dongs"].get(sg, []):
            d_code, d_name = d_row[0], d_row[1]
            dong_lookup[(sg, d_name)] = d_code
            # Also handle spaces in 읍면리
            dong_lookup[(sg, d_name.replace(" ", ""))] = d_code

    # 동일 거래 판정 키: PNU | 계약일 | 금액 | 대지면적
    # (연면적은 키에서 뺀다 — 같은 거래가 연면적만 다르게 두 번 들어오는 것을 막고, 연면적은 최댓값으로 합친다)
    def dedupe_key(pnu: str, dong_code: str, jibun: str, deal_date: str, amt: int, la: float) -> tuple:
        pid = pnu or f"{dong_code}|{jibun or ''}"
        return (pid, deal_date, int(amt or 0), round(float(la or 0), 1))

    # 지번·PNU를 뺀 동일 거래 판별 키(마스킹 중복 판정용): 법정동 | 계약일 | 금액 | 대지면적 | 연면적
    def compat_key(dong_code: str, deal_date: str, amt: int, la: float, ba) -> tuple:
        return (dong_code, deal_date, int(amt or 0), round(float(la or 0), 1), round(float(ba or 0), 1))

    # Load existing deals by year
    deals_by_year: dict[int, list] = {}
    seen_index: dict[tuple, tuple[int, int]] = {}
    # 같은 (법정동|계약일|금액|대지면적|연면적)의 비마스킹(지번 복원) 거래 인덱스
    unmasked_index: dict[tuple, list[tuple[int, int]]] = {}
    for yr in meta["years"]:
        p_file = os.path.join(DATA_DIR, f"deals_{yr}.json")
        if os.path.exists(p_file):
            with open(p_file, "r", encoding="utf-8") as f:
                arr = json.load(f)
        else:
            arr = []
        deals_by_year[yr] = arr
        for idx, r in enumerate(arr):
            seen_index[dedupe_key(r[1], r[0], r[2], r[3], r[7], r[8])] = (yr, idx)
            if r[1] and "*" not in (r[2] or ""):
                ck = compat_key(r[0], r[3], r[7], r[8], r[9])
                unmasked_index.setdefault(ck, []).append((yr, idx))

    added = []
    errors = 0
    LAND_OK = ("대", "공장용지", "창고용지", "잡종지")  # 사업용 토지만(기존 DB 기준)
    for ym in months:
        for sg in sgg_codes:
            for kind, url in (("nrg", NRG_URL), ("land", LAND_URL)):
                try:
                    items = fetch_xml(url, skey, sg, ym)
                except Exception as e:
                    errors += 1
                    continue
                for it in items:
                    if it.get("cdealType"):
                        continue
                    amt = parse_amount(it.get("dealAmount", ""))
                    if amt < 100000:
                        continue
                    btype = it.get("buildingType", "")
                    if "집합" in btype:
                        continue
                    if "지분" in btype or "지분" in it.get("shareDealingYn", "") or "지분" in it.get("dealingGbn", ""):
                        continue

                    umd = it.get("umdNm", "").strip()
                    dong_code = dong_lookup.get((sg, umd)) or dong_lookup.get((sg, umd.replace(" ", "")))
                    if not dong_code:
                        continue

                    jibun = it.get("jibun", "").strip()
                    if not jibun:
                        continue
                    pnu = make_pnu(dong_code, jibun)

                    yr = int(it.get("dealYear") or ym[:4])
                    mo = int(it.get("dealMonth") or ym[4:])
                    dy = int(it.get("dealDay") or 1)
                    deal_date = f"{yr:04d}-{mo:02d}-{dy:02d}"

                    # 면적을 먼저 확정한 뒤 중복 판정 (키에 대지면적이 들어간다)
                    if kind == "nrg":
                        k = "일반건물"
                        u = it.get("buildingUse", "")
                        yb = int(it.get("buildYear") or 0) if (it.get("buildYear") or "").isdigit() else 0
                        la = round(float(it.get("plottageAr") or 0), 1)
                        ba = round(float(it.get("buildingAr") or 0), 1) or None
                    else:
                        if (it.get("jimok") or "").strip() not in LAND_OK:
                            continue
                        k = "토지"
                        u = ""
                        yb = 0
                        la = round(float(it.get("dealArea") or 0), 1)
                        ba = None

                    dt = it.get("dealingGbn", "")
                    bg = it.get("buyerGbn", "")

                    dk = dedupe_key(pnu, dong_code, jibun, deal_date, amt, la)
                    prev = seen_index.get(dk)
                    if prev is not None:
                        # 이미 있는 거래: 연면적만 더 크면 합치고, 새 행은 넣지 않는다
                        pyr, pidx = prev
                        prev_rec = deals_by_year[pyr][pidx]
                        if ba and (not prev_rec[9] or ba > prev_rec[9]):
                            prev_rec[9] = ba
                        continue

                    if "*" in jibun:
                        # 마스킹 지번으로 들어온 거래가 이미 같은 (법정동|계약일|금액|대지면적|연면적)의
                        # 비마스킹(지번 복원) 거래로 DB에 있으면 중복 추가하지 않는다.
                        dup_unmasked = False
                        for uyr, uidx in unmasked_index.get(compat_key(dong_code, deal_date, amt, la, ba), ()):
                            if jibun_mask_compatible(jibun, deals_by_year[uyr][uidx][2]):
                                dup_unmasked = True
                                break
                        if dup_unmasked:
                            continue

                    rec = [dong_code, pnu, jibun, deal_date, k, u, yb, amt, la, ba, dt, bg]
                    deals_by_year.setdefault(yr, []).append(rec)
                    seen_index[dk] = (yr, len(deals_by_year[yr]) - 1)
                    if pnu and "*" not in jibun:
                        ck = compat_key(dong_code, deal_date, amt, la, ba)
                        unmasked_index.setdefault(ck, []).append((yr, len(deals_by_year[yr]) - 1))
                    added.append(rec)

    # 신규 수집분은 지번 역추적보다 먼저 저장한다(역추적이 길어져도 수집분이 날아가지 않게).
    if added and not args.dry_run:
        for yr, arr in deals_by_year.items():
            if yr not in meta["years"]:
                meta["years"].append(yr)
            arr.sort(key=lambda r: r[3])
            p_file = os.path.join(DATA_DIR, f"deals_{yr}.json")
            with open(p_file, "w", encoding="utf-8") as f:
                json.dump(arr, f, ensure_ascii=False, separators=(",", ":"))
            meta["counts"][str(yr)] = len(arr)

        meta["years"] = sorted(meta["years"])
        meta["totalDeals"] = sum(len(v) for v in deals_by_year.values())
        meta["meta"]["n"] = meta["totalDeals"]
        all_dates = [r[3] for arr in deals_by_year.values() for r in arr]
        max_date = max(all_dates) if all_dates else "2026-11-30"
        meta["meta"]["period"] = f"2022-01 ~ {max_date[:7]}"
        with open(META_PATH, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))

    resolve_stats = None
    resolve_budget = args.resolve_budget
    if resolve_budget > 0 and not args.export_only and not args.resolve_masked:
        # 수집이 오래 걸린 날엔 남은 시간(전체 목표 240초 - 엑셀 등 마무리 20초 여유) 안으로 역추적 예산을 줄인다
        left_total = SCRIPT_TIME_LIMIT_SEC - (time.time() - t_main) - 20
        resolve_budget = max(0, min(resolve_budget, int(left_total)))
    if resolve_budget > 0 and ((not args.export_only) or args.resolve_masked):
        try:
            resolve_stats = resolve_masked_buildings(
                deals_by_year, meta, skey, force=args.resolve_masked,
                budget_sec=resolve_budget, max_targets=args.resolve_max_targets,
                dry_run=args.dry_run, log=lambda m: print(m, file=sys.stderr))
        except Exception as e:  # noqa: BLE001 - 역추적 실패해도 수집 결과는 저장
            print(f"RESOLVE_WARN: {e}", file=sys.stderr)
            resolve_stats = None

    # 2006~2021 장기 이력(시장분석 전용) 메타 동기화
    hist_sum_path = os.path.join(DATA_DIR, "history", "summary.json")
    hist_by_year = {}
    if os.path.exists(hist_sum_path):
        try:
            with open(hist_sum_path, "r", encoding="utf-8") as f:
                hs = json.load(f)
            for y in hs.get("years", []):
                hp = os.path.join(DATA_DIR, "history", f"deals_{y}.json")
                if os.path.exists(hp):
                    with open(hp, "r", encoding="utf-8") as f:
                        hist_by_year[y] = json.load(f)
            if hs.get("years"):
                meta["meta"]["history"] = {
                    "period": f"{hs['years'][0]}-01 ~ {hs['years'][-1]}-12",
                    "count": hs.get("total", 0),
                    "years": hs["years"],
                    "note": "국토부 실거래가 공개시스템 대량 다운로드(지번 일부 마스킹 → PNU 없음) · 시장분석 전용",
                }
                if not args.dry_run:
                    with open(META_PATH, "w", encoding="utf-8") as f:
                        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
        except Exception as e:
            print("HISTORY_WARN:", e, file=sys.stderr)

    resolved_now = bool(resolve_stats and resolve_stats.get("resolved"))

    # 규모검토 예상 매각대금 자동 산식이 쓰는 지역 토지 평당가 지수(data/land_ppp.json) 갱신
    if not args.dry_run:
        try:
            import subprocess
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_land_ppp.py")],
                               capture_output=True, text=True, timeout=300)
            if r.returncode != 0:
                print("LANDPPP_WARN:", (r.stderr or "").strip()[:400], file=sys.stderr)
            else:
                print("LANDPPP:", (r.stdout or "").strip()[:400], file=sys.stderr)
        except Exception as e:  # noqa: BLE001 - 지수 생성 실패가 실거래 갱신을 막지 않게
            print("LANDPPP_WARN:", e, file=sys.stderr)
    if (added or args.export_excel or args.export_only or resolved_now) and not args.dry_run:
        try:
            import openpyxl
            wb = openpyxl.Workbook(write_only=True)
            ws = wb.create_sheet("수도권_실거래_10억이상")
            ws.append(["법정동코드", "PNU", "지번", "계약일", "유형", "주용도", "건축년도", "거래금액(만원)", "대지면적(㎡)", "연면적(㎡)", "거래유형", "매수주체", "지번공개"])
            for yr in sorted(list(hist_by_year.keys()) + list(deals_by_year.keys())):
                src_rows = hist_by_year.get(yr) or deals_by_year.get(yr) or []
                for r in src_rows:
                    ws.append(list(r) + (["일부(법정동 단위)"] if ("*" in str(r[2])) else ["전체"]))
            os.makedirs(os.path.dirname(EXCEL_OUT), exist_ok=True)
            wb.save(EXCEL_OUT)
        except Exception as e:
            print("EXCEL_WARN:", e, file=sys.stderr)

    print(json.dumps({
        "months": months,
        "added": len(added),
        "totalDeals": meta["totalDeals"],
        "period": meta["meta"]["period"],
        "errors": errors,
        "dry_run": bool(args.dry_run),
        "resolved_jibun": (resolve_stats or {}).get("resolved", 0),
        "resolve": resolve_stats,
        "excel": EXCEL_OUT if ((added or args.export_excel or args.export_only or resolved_now) and not args.dry_run) else None
    }, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
