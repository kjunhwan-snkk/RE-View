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
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extra_fields  # noqa: E402 - 같은 폴더
import seoul_jiga  # noqa: E402 - 같은 폴더(서울시 개별공시지가 로컬 인덱스)
import vworld_jiga  # noqa: E402 - 같은 폴더(경기·인천 등 추정 공시지가를 실제 값으로)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
META_PATH = os.path.join(DATA_DIR, "meta.json")
EXCEL_OUT = os.path.abspath(os.path.join(ROOT, "..", "..", "downloads", "real_estate_db_수도권_10억이상_최신.xlsx"))

NRG_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade"
LAND_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade"
BLDG_FILL_MAX = 60   # 1회 실행에서 건축물대장을 새로 붙일 거래 수
BLDG_FILL_SEC = 25   # 위 작업의 시간 상한(초)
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

# 국토부 실거래 API 동시 조회 수(과도한 병렬·트래픽 한도 방지를 위해 최대 8로 제한).
# 환경변수 MOLIT_FETCH_WORKERS 또는 --fetch-workers 로 조절한다.
FETCH_WORKERS_DEFAULT = 4
FETCH_WORKERS_MAX = 8
# 일시 오류 재시도: 최초 시도 포함 최대 1 + FETCH_RETRY_COUNT 회, 지수 백오프(1→2→4초).
FETCH_RETRY_COUNT = 3
FETCH_BACKOFF_BASE = 1.0
FETCH_BACKOFF_MAX = 8.0
FETCH_TIMEOUT_SEC = 20
# data.go.kr 공통코드 중 일시적일 수 있는 응답(애플리케이션/DB/HTTP/타임아웃/일시정지/한도/UNKNOWN)
FETCH_RETRYABLE_API_CODES = {"01", "02", "04", "05", "21", "22", "99"}


def _env_positive_int(name: str, default: int) -> int:
    try:
        v = int(str(os.environ.get(name, "")).strip())
        return v if v > 0 else default
    except ValueError:
        return default


FETCH_WORKERS = min(FETCH_WORKERS_MAX, _env_positive_int("MOLIT_FETCH_WORKERS", FETCH_WORKERS_DEFAULT))
FETCH_RETRY_COUNT = _env_positive_int("MOLIT_FETCH_RETRIES", FETCH_RETRY_COUNT)


class FetchError(RuntimeError):
    """국토부 API 조회 최종 실패. 메시지와 속성에 serviceKey·요청 URL을 담지 않는다."""

    def __init__(self, message: str, attempts: int = 1):
        super().__init__(message)
        self.attempts = attempts


class _RetryableFetchError(Exception):
    """타임아웃·5xx·429·빈 응답·XML 파싱 오류 등 잠시 뒤 다시 시도할 수 있는 오류."""


def _redact_secret(text, secrets=()) -> str:
    """오류 문자열에서 serviceKey 값(원문·URL 인코딩형)을 지운다."""
    s = str(text)
    for sec in secrets:
        if not sec:
            continue
        for variant in (sec, urllib.parse.quote(sec, safe="%"), urllib.parse.unquote(sec)):
            if variant:
                s = s.replace(variant, "***")
    return re.sub(r"(serviceKey=)[^&\s'\"<>]+", r"\1***", s, flags=re.IGNORECASE)


def _describe_fetch_error(e: Exception) -> str:
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code} {e.reason or ''}".strip()
    if isinstance(e, urllib.error.URLError):
        return f"URLError: {e.reason}"
    if isinstance(e, _RetryableFetchError):
        return str(e)
    return f"{type(e).__name__}: {e}".strip(": ")


def fetch_xml(url: str, skey: str, lawd_cd: str, deal_ymd: str,
              max_retries=None, backoff_base=None, timeout=None) -> list[dict]:
    """실거래 XML 조회. 일시 오류는 지수 백오프로 재시도하고, 최종 실패는 FetchError로 올린다.

    오류 메시지에는 serviceKey·요청 URL을 절대 넣지 않는다.
    """
    retries = FETCH_RETRY_COUNT if max_retries is None else max(0, int(max_retries))
    base = FETCH_BACKOFF_BASE if backoff_base is None else float(backoff_base)
    timeout_s = FETCH_TIMEOUT_SEC if timeout is None else float(timeout)
    secrets = (skey,)
    items = []
    page = 1
    total_attempts = 0
    while True:
        q = f"{url}?serviceKey={skey}&LAWD_CD={lawd_cd}&DEAL_YMD={deal_ymd}&numOfRows=1000&pageNo={page}"
        last_err = None
        retry_after = None
        for attempt in range(1, retries + 2):
            total_attempts += 1
            retry_after = None
            try:
                req = urllib.request.Request(q, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=timeout_s) as r:
                    txt = r.read().decode("utf-8", errors="replace")
                if not txt.strip():
                    raise _RetryableFetchError("빈 응답")
                try:
                    root = ET.fromstring(txt)
                except ET.ParseError:
                    raise _RetryableFetchError("XML 파싱 실패")
                rc = (root.findtext(".//resultCode") or "").strip()
                if rc not in ("00", "000", ""):
                    api_msg = (root.findtext(".//resultMsg") or "").strip()
                    msg = _redact_secret(f"API error {rc}: {api_msg}", secrets)
                    if rc in FETCH_RETRYABLE_API_CODES or "LIMIT" in api_msg.upper() or "TIMEOUT" in api_msg.upper():
                        raise _RetryableFetchError(msg)
                    raise FetchError(msg, attempts=total_attempts)
                last_err = None
                break
            except FetchError:
                raise
            except _RetryableFetchError as e:
                last_err = e
            except urllib.error.HTTPError as e:
                last_err = e
                if not (e.code == 429 or e.code == 408 or 500 <= e.code < 600):
                    msg = _redact_secret(_describe_fetch_error(e), secrets)
                    raise FetchError(msg, attempts=total_attempts) from None
                try:
                    ra = e.headers.get("Retry-After") if e.headers is not None else None
                    retry_after = min(30.0, max(0.0, float(ra))) if ra else None
                except (TypeError, ValueError):
                    retry_after = None
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last_err = e
            except Exception as e:  # noqa: BLE001 - 예상 밖 오류도 재시도 후 안전한 메시지로 실패
                last_err = e

            if attempt <= retries:
                delay = min(FETCH_BACKOFF_MAX, base * (2 ** (attempt - 1)))
                if retry_after is not None:
                    delay = max(delay, retry_after)
                time.sleep(delay)

        if last_err is not None:
            desc = _redact_secret(_describe_fetch_error(last_err), secrets)
            raise FetchError(f"요청 실패(재시도 {retries + 1}회 시도, page {page}): {desc}",
                             attempts=total_attempts) from None
        batch = root.findall(".//item")
        for el in batch:
            d = {c.tag: (c.text or "").strip() for c in el}
            items.append(d)
        total = int((root.findtext(".//totalCount") or "0").strip() or "0")
        if page * 1000 >= total or not batch:
            break
        page += 1
    return items


def _fetch_task(task, ym: str, skey: str):
    """서버 요청 1건(ym, 시군구, nrg/land) 실행. 실패해도 예외를 결과로 돌려준다."""
    sg, kind, url = task
    try:
        return fetch_xml(url, skey, sg, ym), None
    except Exception as e:  # noqa: BLE001 - 한 조합의 실패가 전체 수집을 막지 않게
        return None, e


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


def fetch_parcel_titles(skey: str, pnu: str) -> list:
    """필지 1곳의 건축물대장 표제부 목록(없으면 빈 목록). 실패하면 예외."""
    q = (f"{BLDG_URL}?serviceKey={skey}&sigunguCd={pnu[:5]}&bjdongCd={pnu[5:10]}"
         f"&platGbCd={'1' if pnu[10] == '2' else '0'}&bun={pnu[11:15]}&ji={pnu[15:]}"
         f"&numOfRows=20&pageNo=1&_type=json")
    err = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(q, headers={"User-Agent": "Mozilla/5.0"}), timeout=8) as r:
                resp = json.loads(r.read().decode("utf-8", errors="replace"))["response"]
            if str(resp["header"]["resultCode"]) not in ("0", "00", "000"):
                raise RuntimeError(resp["header"].get("resultMsg"))
            it = (resp["body"].get("items") or {}).get("item") or []
            return [it] if isinstance(it, dict) else it
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"건축HUB 조회 실패: {err}")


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


def _seoul_jiga_index():
    """서울시 개별공시지가 로컬 인덱스(저장소 밖 tmp/jiga_src, 1회만 로드). 파일이 없으면 {}."""
    if not hasattr(_seoul_jiga_index, "cache"):
        try:
            _seoul_jiga_index.cache = seoul_jiga.load_index()
        except Exception as e:  # noqa: BLE001 - 인덱스 문제로 일일 갱신을 막지 않는다
            print("SEOUL_JIGA_WARN:", e, file=sys.stderr)
            _seoul_jiga_index.cache = {}
    return _seoul_jiga_index.cache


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


# ---------------------------------------------------------------- 두 엑셀 파일(수도권·전국) 일일 갱신 연동
MOLIT_WORK_DIR = os.path.abspath(os.path.join(ROOT, "..", "molit_2006_2021"))
SUDO_HISTORY_PATH = os.path.join(MOLIT_WORK_DIR, "sudo_merged_06_21.json")
JIP_WHOLE_PATH = os.path.join(DATA_DIR, "jip_whole_deals.json")
NATION_PARTS = os.path.join(MOLIT_WORK_DIR, "nation_parts")
NATION_MANIFEST = os.path.join(NATION_PARTS, "manifest_comp.json")
NATION_STREAM = os.path.join(MOLIT_WORK_DIR, "nationwide_stream_comp.py")
NATION_FIFO = os.path.join(MOLIT_WORK_DIR, "up_fifo")
DRIVE_SUDO_ID = "1cjGhEXCcmZERQsA8xRsAEZolp8kzZFCB"
DRIVE_NATION_ID = "1rUnNDQT6v_S8INGS6FQcyvPkp--Q084F"
SUDO_EXCEL_NAME = "DB_실거래_수도권_10억 (06.01~).xlsx"
NATION_EXCEL_NAME = "DB_실거래_전국_전체 (06.01~26.11) REM.xlsx"
JIP_WHOLE_MEMO = "집합건축물 1개동 전체거래(일반전환)"
SIDO_FULL = {"서울": "서울특별시", "경기": "경기도", "인천": "인천광역시"}
_NATION_COLS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O",
                "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "AA"]


def _nation_sheet_zipname(year: int, byname=None):
    """전국 전체 워크북의 연도 시트 zip 경로.
    2022~2026=sheet1~5, 2006~2021=sheet6~21 은 기존 배치를 그대로 쓰고,
    2027년 이후는 번호를 짐작하지 않고 workbook.xml 의 시트 이름(연도)으로 찾는다.
    (2027 을 sheet{year-2021} 로 계산하면 2006 의 sheet6 과 번호가 겹친다.)
    시트가 없으면 None → 호출부가 NATION_SKIP 으로 건너뛴다."""
    if 2006 <= year <= 2021:
        return f"xl/worksheets/sheet{6 + year - 2006}.xml"
    if 2022 <= year <= 2026:
        return f"xl/worksheets/sheet{year - 2021}.xml"
    if not byname or year < 2027:
        return None
    wb = byname.get("xl/workbook.xml")
    rels = byname.get("xl/_rels/workbook.xml.rels")
    if not wb or not rels:
        return None
    try:
        with open(os.path.join(NATION_PARTS, wb["path"]), "r", encoding="utf-8") as f:
            wb_xml = f.read()
        sm = re.search(r'<sheet\b[^>]*\bname="' + str(int(year)) + r'"[^>]*>', wb_xml)
        if not sm:
            return None
        rid_m = re.search(r'\br:id="([^"]+)"', sm.group(0))
        if not rid_m:
            return None
        with open(os.path.join(NATION_PARTS, rels["path"]), "r", encoding="utf-8") as f:
            rels_xml = f.read()
        rm = re.search(r'<Relationship\b[^>]*\bId="' + re.escape(rid_m.group(1)) + r'"[^>]*>', rels_xml)
        if not rm:
            return None
        tm = re.search(r'\bTarget="([^"]+)"', rm.group(0))
        if not tm:
            return None
        target = tm.group(1)
        if target.startswith("/"):
            z = target.lstrip("/")
        elif target.startswith("xl/"):
            z = target
        else:
            z = "xl/" + target
        z = os.path.normpath(z).replace(os.sep, "/")
        return z if z in byname else None
    except Exception:  # noqa: BLE001 - workbook.xml 형식이 다르면 건너뛴다
        return None


def _nation_table_zipname(sheet_z: str, byname):
    """그 연도 시트에 붙은 Excel 표(table) 부품 경로. 2022~2026 은 sheet1~5 ↔ table1~5,
    새 연도 시트는 시트 rels 에서 table 관계를 찾는다. 표가 없으면 None."""
    base = os.path.basename(sheet_z or "")
    m = re.match(r"sheet(\d+)\.xml$", base)
    if m and 1 <= int(m.group(1)) <= 5:
        return f"xl/tables/table{m.group(1)}.xml"
    rels = byname.get(f"xl/worksheets/_rels/{base}.rels") if base else None
    if not rels:
        return None
    try:
        with open(os.path.join(NATION_PARTS, rels["path"]), "r", encoding="utf-8") as f:
            rels_xml = f.read()
        for rm in re.findall(r'<Relationship\b[^>]*>', rels_xml):
            if 'relationships/table"' not in rm:
                continue
            tm = re.search(r'\bTarget="([^"]+)"', rm)
            if not tm:
                continue
            z = os.path.normpath(os.path.join("xl/worksheets", tm.group(1))).replace(os.sep, "/")
            return z if z in byname else None
    except Exception:  # noqa: BLE001
        return None
    return None


def _xml_esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def build_nation_row(it, rec, kind, sgg_meta, dong_name_map):
    """알이뷰 12필드 rec(API 신규 거래) → 전국 전체 워크북 27컬럼 행."""
    sg_code = (it.get("sggCd") or "").strip() or (rec[0] or "")[:5]
    sg_name, sido_short = sgg_meta.get(sg_code, ("", ""))
    dong_name = dong_name_map.get(rec[0], (it.get("umdNm") or "").strip())
    jibun = rec[2] or ""
    is_land = rec[4] == "토지"
    today = datetime.date.today()
    nowdt = datetime.datetime.now().replace(microsecond=0)
    return [
        "토지" if is_land else "상업용 부동산",
        rec[1], int(rec[0]), SIDO_FULL.get(sido_short, sido_short), sg_name, dong_name,
        "산" if jibun.startswith("산") else "", jibun, rec[3], today,
        int(rec[7]), rec[9] if rec[9] is not None else "", rec[8], ("" if is_land else (rec[5] or "")),
        ((it.get("jimok") or "").strip() if is_land else "일반"),
        ("" if is_land else (it.get("floor") or "").strip()),
        rec[6] if rec[6] else "",
        (it.get("landUse") or "").strip(), rec[10] or "", "", "", "",
        (it.get("estateAgentSggNm") or "").strip(),
        (it.get("slerGbn") or "").strip(), rec[11] or "", nowdt, nowdt,
    ]


def _nation_row_xml(idx, row):
    parts = [f'<row r="{idx}" spans="1:27" x14ac:dyDescent="0.45">']
    for ci, v in enumerate(row):
        ref = f"{_NATION_COLS[ci]}{idx}"
        if ci in (8, 9):  # 계약년월일, 자료 요청일자 → serial, s=2
            d = v if isinstance(v, datetime.date) else datetime.date.fromisoformat(str(v)[:10])
            parts.append(f'<c r="{ref}" s="2"><v>{(d - datetime.date(1899, 12, 30)).days}</v></c>')
        elif ci in (25, 26):  # 생성일시, 수정일시 → serial, s=3
            dt = v if isinstance(v, datetime.datetime) else datetime.datetime.fromisoformat(str(v))
            ser = (dt - datetime.datetime(1899, 12, 30)).total_seconds() / 86400.0
            parts.append(f'<c r="{ref}" s="3"><v>{ser!r}</v></c>')
        elif v is None or v == "":
            parts.append(f'<c r="{ref}" s="1"/>')
        elif isinstance(v, (int, float)):
            num = int(v) if (isinstance(v, int) or float(v).is_integer()) else float(v)
            parts.append(f'<c r="{ref}" s="1"><v>{num}</v></c>')
        else:
            s = str(v)
            if s != s.strip() or "\n" in s:
                parts.append(f'<c r="{ref}" s="1" t="inlineStr"><is><t xml:space="preserve">{_xml_esc(s)}</t></is></c>')
            else:
                parts.append(f'<c r="{ref}" s="1" t="inlineStr"><is><t>{_xml_esc(s)}</t></is></c>')
    parts.append("</row>")
    return "".join(parts)


def _deflate_file(src, dst, level=6):
    crc = 0
    usize = 0
    csize = 0
    co = zlib.compressobj(level, zlib.DEFLATED, -15)
    with open(src, "rb") as f, open(dst, "wb") as fo:
        while True:
            b = f.read(4 * 1024 * 1024)
            if not b:
                break
            usize += len(b)
            crc = zlib.crc32(b, crc)
            c = co.compress(b)
            if c:
                fo.write(c)
                csize += len(c)
        c = co.flush()
        if c:
            fo.write(c)
            csize += len(c)
    return crc & 0xFFFFFFFF, csize, usize


def append_nationwide_rows(nation_added, log=print):
    """전국 전체 워크북 부품(nation_parts)의 해당 연도 시트 XML 끝에 행을 추가하고
    dimension·Excel table ref·definedName 을 갱신한 뒤 압축부품(comp)을 다시 만든다.
    nation_added: [(year, row27), ...]. 반환: 갱신된 연도 목록."""
    if not nation_added:
        return []
    if not os.path.exists(NATION_MANIFEST):
        log("NATION_WARN: manifest missing")
        return []
    with open(NATION_MANIFEST, "r", encoding="utf-8") as f:
        man = json.load(f)
    byname = {e["zipname"]: e for e in man}
    by_year = {}
    for yr, row in nation_added:
        by_year.setdefault(int(yr), []).append(row)
    changed_years = []
    for yr, rows in sorted(by_year.items()):
        zname = _nation_sheet_zipname(yr, byname)
        e = byname.get(zname) if zname else None
        if not e:
            log(f"NATION_SKIP {yr}: 시트 없음(새 연도 시트 필요)")
            continue
        path = os.path.join(NATION_PARTS, e["path"])
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            head = f.read(8192)
            hlen = len(head)  # 8192보다 작은 시트(새로 만든 연도 시트)도 그 길이대로 처리
            m = re.search(rb'<dimension ref="A1:AA(\d+)"/>', head)
            if not m:
                log(f"NATION_WARN {yr}: dimension not found")
                continue
            old_last = int(m.group(1))
            f.seek(max(0, size - 262144))
            tail = f.read()
        ti = tail.rfind(b"</sheetData>")
        if ti < 0:
            log(f"NATION_WARN {yr}: </sheetData> not found")
            continue
        pos = size - len(tail) + ti
        new_last = old_last + len(rows)
        tmp = path + ".tmp"
        new_head = head.replace(m.group(0), f'<dimension ref="A1:AA{new_last}"/>'.encode(), 1)
        with open(path, "rb") as fi, open(tmp, "wb") as fo:
            if pos <= hlen:
                # 작은 시트(새로 만든 연도 시트): head 안에 </sheetData> 까지 들어 있으므로 pos 앞까지만 쓴다
                fo.write(head[:pos].replace(m.group(0), f'<dimension ref="A1:AA{new_last}"/>'.encode(), 1))
            else:
                fo.write(new_head)
                # 이미 읽은 원본 head(hlen) 다음 바이트부터 pos 직전까지 이어 쓴다.
                # (seek 없이 0번부터 읽으면 쓸 때마다 앞부분이 복제되고 끝부분이 잘려 XML 이 깨진다)
                fi.seek(hlen)
                remaining = pos - hlen
                while remaining > 0:
                    b = fi.read(min(4 * 1024 * 1024, remaining))
                    if not b:
                        break
                    fo.write(b)
                    remaining -= len(b)
            buf = []
            for k, row in enumerate(rows):
                buf.append(_nation_row_xml(old_last + 1 + k, row))
                if len(buf) >= 5000:
                    fo.write("".join(buf).encode("utf-8"))
                    buf = []
            if buf:
                fo.write("".join(buf).encode("utf-8"))
            fo.write(tail[ti:])
        os.replace(tmp, path)
        touched = [e]
        # Excel table(2022~2026 = table1~5, 새 연도는 시트 rels 로 찾음) ref·autoFilter ref 와 workbook definedName 범위 갱신
        table_z = _nation_table_zipname(zname, byname)
        for z2 in ([table_z] if table_z else []) + ["xl/workbook.xml"]:
            e2 = byname.get(z2)
            if not e2:
                continue
            p2 = os.path.join(NATION_PARTS, e2["path"])
            with open(p2, "r", encoding="utf-8") as f2:
                s2 = f2.read()
            if z2 == "xl/workbook.xml":
                old_span = f"'{yr}'!$A$1:$AA${old_last}"
                new_span = f"'{yr}'!$A$1:$AA${new_last}"
            else:
                old_span = f'ref="A1:AA{old_last}"'
                new_span = f'ref="A1:AA{new_last}"'
            if old_span in s2:
                with open(p2, "w", encoding="utf-8") as f2:
                    f2.write(s2.replace(old_span, new_span))
                touched.append(e2)
        for ec in touched:
            src = os.path.join(NATION_PARTS, ec["path"])
            dst = os.path.join(NATION_PARTS, ec["comp"])
            crc, csize, usize = _deflate_file(src, dst)
            ec.update({"crc": crc, "csize": csize, "usize": usize})
        changed_years.append(yr)
        log(f"NATION_APPENDED {yr}: +{len(rows)}행 (총 {new_last}행)")
    if changed_years:
        tmp = NATION_MANIFEST + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(man, f, ensure_ascii=False, indent=1)
        os.replace(tmp, NATION_MANIFEST)
    return changed_years


def _gog_upload(local_path, file_id, name, timeout=280):
    cmd = ["gog", "drive", "upload", local_path, "--replace", file_id, "--name", name]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    ok = '"ok": true' in (r.stdout or "")
    return ok, (r.stdout or "").strip()[:400], (r.stderr or "").strip()[:200]


def upload_sudo_excel(log=print):
    ok, out, err = _gog_upload(EXCEL_OUT, DRIVE_SUDO_ID, SUDO_EXCEL_NAME)
    log(("DRIVE_SUDO_OK " if ok else "DRIVE_SUDO_WARN ") + out + (" " + err if not ok else ""))
    return ok


def upload_nationwide_excel(log=print):
    ok = False
    writer = None
    try:
        if os.path.exists(NATION_FIFO):
            os.remove(NATION_FIFO)
        os.mkfifo(NATION_FIFO)
        writer = subprocess.Popen([sys.executable, NATION_STREAM, NATION_FIFO],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ok, out, err = _gog_upload(NATION_FIFO, DRIVE_NATION_ID, NATION_EXCEL_NAME, timeout=280)
        writer.wait(timeout=60)
        log(("DRIVE_NATION_OK " if ok else "DRIVE_NATION_WARN ") + out + (" " + err if not ok else ""))
    except Exception as e:  # noqa: BLE001
        log(f"DRIVE_NATION_WARN {e}")
    finally:
        if writer is not None:
            try:
                writer.wait(timeout=5)
            except Exception:  # noqa: BLE001
                pass
        try:
            os.remove(NATION_FIFO)
        except OSError:
            pass
    return ok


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
    ap.add_argument("--no-drive", action="store_true",
                    help="로컬 갱신만 하고 Google Drive 업로드는 생략")
    ap.add_argument("--fetch-workers", type=int, default=FETCH_WORKERS,
                    help="국토부 API 동시 조회 수(1~%d, 기본 %d, 환경변수 MOLIT_FETCH_WORKERS). 1이면 순차"
                         % (FETCH_WORKERS_MAX, FETCH_WORKERS))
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
    sgg_meta = {row[0]: (row[1], row[2]) for row in meta["sgg"]}
    dong_name_map = {d[0]: d[1] for rows in meta["dongs"].values() for d in rows}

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

    # 집합건축물 1개동 전체거래 전환분(레저: jip_whole_deals.json) — 알이뷰 deals JSON 에도
    # 13번째 필드(비고 메모)와 함께 수록한다(지난 전환분이 deals JSON 에 빠져 있으면 여기서 보충).
    jip_whole = []
    if os.path.exists(JIP_WHOLE_PATH):
        try:
            with open(JIP_WHOLE_PATH, "r", encoding="utf-8") as f:
                jip_whole = json.load(f)
        except Exception:  # noqa: BLE001
            jip_whole = []
    jip_whole_keys = {(e["rec"][0], e["rec"][2], e["rec"][3], int(e["rec"][7])) for e in jip_whole}
    jip_synced = 0
    for e in jip_whole:
        jr = list(e.get("rec") or [])
        if len(jr) < 12 or not jr[3]:
            continue
        if len(jr) < 13:
            jr = jr[:12] + [JIP_WHOLE_MEMO]
        yr_e = int(e.get("year") or jr[3][:4])
        dk_e = dedupe_key(jr[1], jr[0], jr[2], jr[3], jr[7], jr[8])
        if dk_e in seen_index:
            continue
        deals_by_year.setdefault(yr_e, []).append(jr)
        seen_index[dk_e] = (yr_e, len(deals_by_year[yr_e]) - 1)
        jip_synced += 1
    if jip_synced:
        print(f"JIP_SYNC {jip_synced}건: jip_whole_deals.json → deals_YYYY.json 보충", file=sys.stderr)
    jip_added = []
    nation_added = []  # [(year, row27)] 전국 전체 엑셀에 추가할 행
    enriched = 0       # 기존 거래에 용도지역 등이 새로 채워진 건수
    cancelled = []     # 해제 신고된 거래(이미 DB에 있으면 해제 표시만 한다)
    live_ids = set()   # 이번 조회에서 살아 있는 것으로 확인된 레코드

    added = []
    errors = 0
    failed_requests = []
    LAND_OK = ("대", "공장용지", "창고용지", "잡종지")  # 사업용 토지만(기존 DB 기준)
    fetch_workers = max(1, min(FETCH_WORKERS_MAX, int(args.fetch_workers or 1)))
    for ym in months:
        jip_pool = []
        # 월별 (시군구 × nrg/land) 요청을 소규모 병렬로 조회해 둔 뒤,
        # 기존 순차 루프와 같은 (시군구 → nrg → land) 순서로 병합한다(결과 순서·중복 판정 동일).
        tasks = [(sg, kind, url) for sg in sgg_codes
                 for kind, url in (("nrg", NRG_URL), ("land", LAND_URL))]
        if fetch_workers > 1 and len(tasks) > 1:
            with ThreadPoolExecutor(max_workers=fetch_workers) as ex:
                fetched = list(ex.map(lambda t: _fetch_task(t, ym, skey), tasks))
        else:
            fetched = [_fetch_task(t, ym, skey) for t in tasks]
        for (sg, kind, _url), (items, err) in zip(tasks, fetched):
            if err is not None:
                errors += 1
                attempts = int(getattr(err, "attempts", 1) or 1)
                msg = _redact_secret(str(err), (skey, key))
                failed_requests.append({"ym": ym, "sgg": sg, "kind": kind,
                                        "attempts": attempts, "error": msg})
                print(f"FETCH_FAILED ym={ym} sgg={sg} kind={kind} attempts={attempts}: {msg}",
                      file=sys.stderr)
                continue
            for it in items:
                amt = parse_amount(it.get("dealAmount", ""))
                if amt < 100000:
                    continue
                if it.get("cdealType"):
                    if "집합" not in it.get("buildingType", ""):
                        cancelled.append((sg, kind, it, amt))
                    continue
                btype = it.get("buildingType", "")
                if "지분" in btype or "지분" in it.get("shareDealingYn", "") or "지분" in it.get("shareDealingType", "") or "지분" in it.get("dealingGbn", ""):
                    continue
                if "집합" in btype:
                    # 집합건물 개별 호실·층 거래는 제외. 1개동 전체(일괄 다층) 거래는 월별 묶음 처리에서 일반건물로 전환한다.
                    if kind == "nrg":
                        jip_pool.append(it)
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
                    enriched += bool(extra_fields.apply_trade(prev_rec, it))
                    live_ids.add(id(prev_rec))
                    continue

                if "*" in jibun:
                    # 마스킹 지번으로 들어온 거래가 이미 같은 (법정동|계약일|금액|대지면적|연면적)의
                    # 비마스킹(지번 복원) 거래로 DB에 있으면 중복 추가하지 않는다.
                    dup_unmasked = False
                    for uyr, uidx in unmasked_index.get(compat_key(dong_code, deal_date, amt, la, ba), ()):
                        if jibun_mask_compatible(jibun, deals_by_year[uyr][uidx][2]):
                            dup_unmasked = True
                            enriched += bool(extra_fields.apply_trade(deals_by_year[uyr][uidx], it))
                            live_ids.add(id(deals_by_year[uyr][uidx]))
                            break
                    if dup_unmasked:
                        continue

                rec = [dong_code, pnu, jibun, deal_date, k, u, yb, amt, la, ba, dt, bg]
                extra_fields.apply_trade(rec, it)
                live_ids.add(id(rec))
                deals_by_year.setdefault(yr, []).append(rec)
                seen_index[dk] = (yr, len(deals_by_year[yr]) - 1)
                if pnu and "*" not in jibun:
                    ck = compat_key(dong_code, deal_date, amt, la, ba)
                    unmasked_index.setdefault(ck, []).append((yr, len(deals_by_year[yr]) - 1))
                added.append(rec)
                nation_added.append((yr, build_nation_row(it, rec, kind, sgg_meta, dong_name_map)))

        # ---- 집합건물 1개동 전체거래(일괄 다층·동일 거래금액 신고) → 일반건물 1건으로 전환
        if jip_pool:
            groups = {}
            for it in jip_pool:
                gk = (it.get("sggCd"), it.get("umdNm"), it.get("jibun"), it.get("dealYear"),
                      it.get("dealMonth"), it.get("dealDay"), it.get("dealAmount"))
                groups.setdefault(gk, []).append(it)
            for gk, gv in groups.items():
                floors = {(x.get("floor") or "").strip() for x in gv} - {""}
                if len(floors) < 2:
                    continue
                sg_c = (gk[0] or "").strip()
                umd = (gk[1] or "").strip()
                dong_code = dong_lookup.get((sg_c, umd)) or dong_lookup.get((sg_c, umd.replace(" ", "")))
                jibun = (gk[2] or "").strip()
                if not dong_code or not jibun:
                    continue
                yr_j = int(gk[3])
                date_j = f"{yr_j:04d}-{int(gk[4]):02d}-{int(gk[5]):02d}"
                unit_amt = parse_amount(gk[6])
                total_amt = unit_amt * len(gv)
                jkey = (dong_code, jibun, date_j, total_amt)
                if jkey in jip_whole_keys:
                    continue
                yb_j = int(gv[0].get("buildYear") or 0) if (gv[0].get("buildYear") or "").isdigit() else 0
                ba_j = round(sum(float(x.get("buildingAr") or 0) for x in gv), 1) or None
                jrec = [dong_code, make_pnu(dong_code, jibun), jibun, date_j, "일반건물",
                        gv[0].get("buildingUse", ""), yb_j, total_amt, 0, ba_j,
                        gv[0].get("dealingGbn", ""), gv[0].get("buyerGbn", ""), JIP_WHOLE_MEMO]
                jip_whole.append({"year": yr_j, "rec": jrec})
                jip_whole_keys.add(jkey)
                jip_added.append(jrec)
                # 알이뷰 사이트(deals_YYYY.json)에도 바로 반영 — 13번째 필드가 비고 메모
                dk_j = dedupe_key(jrec[1], dong_code, jibun, date_j, total_amt, 0)
                if dk_j not in seen_index:
                    deals_by_year.setdefault(yr_j, []).append(jrec)
                    seen_index[dk_j] = (yr_j, len(deals_by_year[yr_j]) - 1)

    # 등록 뒤 해제된 거래 표시: (시군구|계약일|금액|대지면적)이 같고 살아 있는 신고가 없는 레코드
    if cancelled:
        by_key = {}
        for arr in deals_by_year.values():
            for r in arr:
                by_key.setdefault((r[4] == "토지", r[0][:5], r[3], int(r[7]), round(float(r[8] or 0), 1)), []).append(r)
        for sg, kind, it, amt in cancelled:
            is_land = kind == "land"
            try:
                d = f"{int(it['dealYear'])}-{int(it['dealMonth']):02d}-{int(it['dealDay']):02d}"
            except (KeyError, ValueError):
                continue
            la_c = round(_area(it.get("dealArea" if is_land else "plottageAr")) or 0, 1)
            for r in by_key.get((is_land, sg, d, amt, la_c), []):
                if id(r) not in live_ids:
                    enriched += bool(extra_fields.mark_cancel(r, it))

    # 건축물대장 정보가 아직 없는 최근 건물 거래를 채운다(1회 실행당 상한·시간 제한)
    if not args.export_only and not args.dry_run:
        todo = [r for arr in deals_by_year.values() for r in arr
                if r[4] != "토지" and r[1] and "*" not in str(r[2]) and len(str(r[1])) == 19
                and (len(r) < extra_fields.SIZE or not r[extra_fields.F["road"]])]
        todo.sort(key=lambda r: r[3], reverse=True)
        t_b = time.time()
        for r in todo[:BLDG_FILL_MAX]:
            if time.time() - t_b > BLDG_FILL_SEC:
                break
            try:
                enriched += bool(extra_fields.apply_building(r, fetch_parcel_titles(skey, r[1])))
            except Exception as e:  # noqa: BLE001 - 대장 조회 실패는 다음 실행 때 다시 시도
                print("BLDG_FILL_WARN:", _redact_secret(str(e), (skey, key)), file=sys.stderr)
                break

    # 새 거래의 공시지가 (지번이 복원된 거래·과거 누락분은 역추적 뒤에 따로 채운다)
    if added:
        by_dong = {}
        for arr in deals_by_year.values():
            for r in arr:
                by_dong.setdefault(r[0], []).append(r)
        for r in added:
            # 서울은 추정(fill_gongsi)보다 먼저 서울시 개별공시지가 실제 값으로 채운다
            if str(r[0]).startswith("11") and seoul_jiga.fill_record(r, _seoul_jiga_index()):
                continue
            extra_fields.fill_gongsi(r, by_dong)

    # 신규 수집분은 지번 역추적보다 먼저 저장한다(역추적이 길어져도 수집분이 날아가지 않게).
    if (added or jip_added or jip_synced or enriched) and not args.dry_run:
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

    if jip_added and not args.dry_run:
        jip_whole.sort(key=lambda e: (e["rec"][3], e["rec"][2], e["rec"][7]))
        _save_json(JIP_WHOLE_PATH, jip_whole)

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

    # 지번(PNU)이 확정됐는데 공시지가가 빈 거래 — 방금 지번이 복원된 거래와 과거 누락분을 역추적 뒤에 채운다
    gong_filled, gong_years = 0, []
    gong_todo = [(yr, r) for yr, arr in deals_by_year.items() for r in arr
                 if r[1] and "*" not in str(r[2])
                 and (len(r) < extra_fields.SIZE or not r[extra_fields.F["gong"]])]
    if gong_todo:
        by_dong = {}
        for arr in deals_by_year.values():
            for r in arr:
                by_dong.setdefault(r[0], []).append(r)
        for yr, r in gong_todo:
            # 서울은 추정(fill_gongsi)보다 먼저 서울시 개별공시지가 실제 값으로 채운다(gsrc="")
            seoul_hit = str(r[0]).startswith("11") and seoul_jiga.fill_record(r, _seoul_jiga_index())
            if seoul_hit or extra_fields.fill_gongsi(r, by_dong):
                gong_filled += 1
                if yr not in gong_years:
                    gong_years.append(yr)
        if gong_filled and not args.dry_run:
            for yr in sorted(gong_years):
                _save_json(os.path.join(DATA_DIR, f"deals_{yr}.json"), deals_by_year[yr])

    # 추정으로 채운 공시지가를 VWorld 실제 값으로 바꾼다(VWORLD_API_KEY가 있을 때만, 최근 12개월 거래)
    if not args.dry_run and not args.export_only:
        try:
            left = SCRIPT_TIME_LIMIT_SEC - (time.time() - t_main) - 20
            real_n, real_years = vworld_jiga.refresh(deals_by_year, log=lambda m: print(m, file=sys.stderr),
                                                     max_sec=max(10, min(vworld_jiga.MAX_SEC, left)))
            for yr in real_years:
                _save_json(os.path.join(DATA_DIR, f"deals_{yr}.json"), deals_by_year[yr])
            gong_filled += real_n
            if real_n:
                print(f"VWORLD_JIGA: 추정 → 실제 {real_n}건", file=sys.stderr)
        except Exception as e:  # noqa: BLE001 - 공시지가 교체 실패가 실거래 갱신을 막지 않게
            print("VWORLD_JIGA_WARN:", type(e).__name__, file=sys.stderr)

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
                restored_n = int((hs.get("merged") or {}).get("restored_jibun") or 0)
                hist_note = ("국토부 실거래가 공개시스템 대량 다운로드 + 비주거용 실거래가 2006~2021 통합"
                             + (f"(지번 복원 {restored_n:,}행 포함)" if restored_n else "")
                             + " · 시장분석 전용")
                meta["meta"]["history"] = {
                    "period": f"{hs['years'][0]}-01 ~ {hs['years'][-1]}-12",
                    "count": hs.get("total", 0),
                    "years": hs["years"],
                    "note": hist_note,
                }
                if not args.dry_run:
                    with open(META_PATH, "w", encoding="utf-8") as f:
                        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
        except Exception as e:
            print("HISTORY_WARN:", e, file=sys.stderr)

    resolved_now = bool(resolve_stats and resolve_stats.get("resolved"))

    # 동별(서울)·시별(서울 외) 가격 규칙 갱신. numpy가 없거나 실패하면 이전 규칙을 그대로 쓴다
    if not args.dry_run:
        try:
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_rules.py")],
                               capture_output=True, text=True, timeout=120)
            print("RULES:" if r.returncode == 0 else "RULES_WARN:",
                  ((r.stdout if r.returncode == 0 else r.stderr) or "").strip()[-300:], file=sys.stderr)
        except Exception as e:  # noqa: BLE001
            print("RULES_WARN:", e, file=sys.stderr)

    # 규모검토 예상 매각대금 자동 산식이 쓰는 지역 토지 평당가 지수(data/land_ppp.json) 갱신
    if not args.dry_run:
        try:
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_land_ppp.py")],
                               capture_output=True, text=True, timeout=300)
            if r.returncode != 0:
                print("LANDPPP_WARN:", (r.stderr or "").strip()[:400], file=sys.stderr)
            else:
                print("LANDPPP:", (r.stdout or "").strip()[:400], file=sys.stderr)
        except Exception as e:  # noqa: BLE001 - 지수 생성 실패가 실거래 갱신을 막지 않게
            print("LANDPPP_WARN:", e, file=sys.stderr)
    # 시장분석 '시장 국면' 칸(data/market_flow.json) 갱신. 실패하면 어제 자료가 남는다(화면에 기준일이 적혀 있음).
    if not args.dry_run:
        try:
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_market_flow.py")],
                               capture_output=True, text=True, timeout=300)
            print("MARKET_FLOW:" if r.returncode == 0 else "MARKET_FLOW_WARN:",
                  ((r.stdout if r.returncode == 0 else r.stderr) or "").strip()[-200:], file=sys.stderr)
        except Exception as e:  # noqa: BLE001 - 실패가 실거래 갱신을 막지 않게
            print("MARKET_FLOW_WARN:", e, file=sys.stderr)
    # 홈 첫 화면 요약(data/home.json) 갱신 — deals_*.json/meta.json 을 바꾼 모든 경우(수집·역추적·이력 동기화) 뒤에 실행.
    # 실패해도 홈은 home.json 형식 검사·사후 비교로 전체 데이터 경로로 되돌아가므로 수집을 막지 않는다.
    if not args.dry_run:
        try:
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_home_summary.py")],
                               capture_output=True, text=True, timeout=120)
            ok_home = r.returncode == 0
            print((r.stdout if ok_home else "HOME_SUMMARY_WARN: " + (r.stderr or "")).strip()[:400], file=sys.stderr)
        except Exception as e:  # noqa: BLE001
            ok_home = False
            print("HOME_SUMMARY_WARN:", e, file=sys.stderr)
        if not ok_home:
            # 예전 요약이 남아 틀린 숫자를 보여주니 지워서 홈이 전체 데이터 경로를 쓰게 한다
            try:
                os.remove(os.path.join(DATA_DIR, "home.json"))
                print("HOME_SUMMARY_WARN: data/home.json 삭제(홈은 전체 데이터로 표시)", file=sys.stderr)
            except FileNotFoundError:
                pass
    do_export = (added or enriched or jip_added or jip_synced or args.export_excel or args.export_only or resolved_now or gong_filled) and not args.dry_run
    if do_export:
        try:
            import openpyxl
            # 2006~2021 통합 이력(새 비주거용 실거래가 기반) 우선, 없으면 기존 data/history 사용
            sudo_hist = None
            if os.path.exists(SUDO_HISTORY_PATH):
                try:
                    with open(SUDO_HISTORY_PATH, "r", encoding="utf-8") as f:
                        sd = json.load(f)
                    sudo_hist = {int(k): v for k, v in (sd.get("years") or {}).items()}
                except Exception as e:  # noqa: BLE001
                    print("SUDO_HIST_WARN:", e, file=sys.stderr)
            hist_excel = sudo_hist if sudo_hist else hist_by_year
            jip_by_year = {}
            for e in jip_whole:
                jip_by_year.setdefault(int(e["year"]), []).append(e["rec"])
            wb = openpyxl.Workbook(write_only=True)
            ws = wb.create_sheet("수도권_실거래_10억이상")
            ws.append(["법정동코드", "PNU", "지번", "계약일", "유형", "주용도", "건축년도", "거래금액(만원)",
                       "대지면적(㎡)", "연면적(㎡)", "거래유형", "매수주체", "지번공개", "비고"] + extra_fields.NAMES)
            all_years = sorted(set(hist_excel.keys()) | set(deals_by_year.keys()) | set(jip_by_year.keys()))
            for yr in all_years:
                if yr in hist_excel:
                    for r in hist_excel[yr]:
                        ws.append(list(r[:12]) + (["일부(법정동 단위)"] if ("*" in str(r[2])) else ["전체"]) + [""])
                    continue
                # deals_YYYY.json 에 이미 집합 전환분이 13번째 필드(비고)와 함께 들어 있으므로 그대로 내보낸다.
                comb = [(r[3], r[:12], (r[12] if len(r) > 12 and r[12] else ""), list(r[13:])) for r in (deals_by_year.get(yr) or [])]
                have = {(r[0], r[2], r[3], int(r[7])) for r in (deals_by_year.get(yr) or [])}
                for jr in jip_by_year.get(yr, []):
                    if (jr[0], jr[2], jr[3], int(jr[7])) not in have:
                        comb.append((jr[3], jr[:12], jr[12] if len(jr) > 12 else JIP_WHOLE_MEMO, list(jr[13:])))
                comb.sort(key=lambda x: x[0])
                for _d, r, memo, ext in comb:
                    ws.append(list(r) + (["일부(법정동 단위)"] if ("*" in str(r[2])) else ["전체"]) + [memo] + ext)
            os.makedirs(os.path.dirname(EXCEL_OUT), exist_ok=True)
            wb.save(EXCEL_OUT)
        except Exception as e:  # noqa: BLE001
            print("EXCEL_WARN:", e, file=sys.stderr)

    # ---- 전국 전체 워크북(부품 기반) 갱신 및 두 Drive 엑셀 업로드
    nation_years = []
    drive_sudo = drive_nation = None
    if nation_added and not args.dry_run:
        try:
            nation_years = append_nationwide_rows(nation_added, log=lambda m: print(m, file=sys.stderr))
        except Exception as e:  # noqa: BLE001
            print("NATION_WARN:", e, file=sys.stderr)
    if not args.dry_run and not args.no_drive:
        if do_export:
            try:
                drive_sudo = upload_sudo_excel(log=lambda m: print(m, file=sys.stderr))
            except Exception as e:  # noqa: BLE001
                print("DRIVE_SUDO_WARN:", e, file=sys.stderr)
        if nation_years:
            try:
                drive_nation = upload_nationwide_excel(log=lambda m: print(m, file=sys.stderr))
            except Exception as e:  # noqa: BLE001
                print("DRIVE_NATION_WARN:", e, file=sys.stderr)

    # 가격검토가 받는 시군구 조각(data/sgg/) 갱신 — deals_*.json 을 바꾼 모든 단계(수집·역추적) 뒤에 실행
    if not args.dry_run:
        try:
            r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_sgg_shards.py")],
                               capture_output=True, text=True, timeout=300)
            if r.returncode != 0:
                print("SGG_SHARD_WARN:", (r.stderr or "").strip()[:400], file=sys.stderr)
            else:
                print((r.stdout or "").strip()[:400], file=sys.stderr)
        except Exception as e:  # noqa: BLE001 - 조각 생성 실패가 실거래 갱신을 막지 않게(화면은 전체 받기로 자동 전환)
            print("SGG_SHARD_WARN:", e, file=sys.stderr)

    print(json.dumps({
        "months": months,
        "added": len(added),
        "enriched": enriched,
        "jip_whole_added": len(jip_added),
        "jip_synced": jip_synced,
        "totalDeals": meta["totalDeals"],
        "period": meta["meta"]["period"],
        "errors": errors,
        "failed_requests": failed_requests,
        "dry_run": bool(args.dry_run),
        "resolved_jibun": (resolve_stats or {}).get("resolved", 0),
        "gong_filled": gong_filled,
        "resolve": resolve_stats,
        "excel": EXCEL_OUT if do_export else None,
        "nation_appended_years": nation_years,
        "drive_sudo": drive_sudo,
        "drive_nation": drive_nation
    }, ensure_ascii=False, default=str))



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
