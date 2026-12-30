# -*- coding: utf-8 -*-
"""서울시 개별공시지가(OA-1180) — 일일 갱신용 로컬 인덱스.

서울시 개별공시지가 원본 zip(2020~2026)은 저장소 밖 `tmp/jiga_src/seoul_gongsi_*.zip` 에 두고,
여기서 만든 경량 인덱스(`tmp/jiga_src/seoul_jiga_index.tsv.gz`)로 PNU·연도 값을 찾는다.
원본·인덱스 모두 GitHub 저장소에 커밋하지 않는다.
파일이 없으면 조용히 빈 인덱스를 돌려주고, 호출부(update_molit_db.py)가 기존
`extra_fields.fill_gongsi`('추정')로 넘어간다.

연도 규칙(기존 서울 실값 레코드와 동일): 거래월 5~12월 → 그 해 공시지가, 1~4월 → 전년 공시지가.
"""
import csv
import glob
import gzip
import io
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKSPACE = os.path.abspath(os.path.join(ROOT, "..", ".."))
DEFAULT_SRC_DIR = os.path.join(WORKSPACE, "tmp", "jiga_src")
INDEX_NAME = "seoul_jiga_index.tsv.gz"
YEARS = list(range(2020, 2027))
_CACHE = {}


def src_dir():
    return os.environ.get("REVIEW_SEOUL_JIGA_DIR", "").strip() or DEFAULT_SRC_DIR


def index_path(d=None):
    return os.path.join(d or src_dir(), INDEX_NAME)


def source_zips(d=None):
    return sorted(glob.glob(os.path.join(d or src_dir(), "seoul_gongsi_*.zip")))


def _year_cols(header):
    cols = {}
    for i, name in enumerate(header):
        if name.startswith("공시지가_"):
            y = name.split("_", 1)[1][:4]
            if y.isdigit():
                cols[int(y)] = i
    return cols


def build_index_from_zips(zips):
    """zip 여러 개 → {PNU: {연도: 원/㎡}} (값이 빈 연도는 뺀다)."""
    table = {}
    for p in zips:
        with zipfile.ZipFile(p) as z:
            for name in z.namelist():
                if not name.lower().endswith(".csv"):
                    continue
                with z.open(name) as f:
                    r = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
                    header = next(r, None)
                    if not header or "PNU" not in header:
                        continue
                    pi = header.index("PNU")
                    cols = _year_cols(header)
                    for row in r:
                        if len(row) <= pi or not row[pi]:
                            continue
                        vals = {}
                        for y, ci in cols.items():
                            if ci < len(row) and row[ci].strip():
                                try:
                                    vals[y] = int(float(row[ci]))
                                except ValueError:
                                    pass
                        if vals:
                            table[row[pi].strip()] = vals
    return table


def _write_index(path, table):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        for pnu in sorted(table):
            vals = table[pnu]
            f.write(pnu + "\t" + "\t".join(str(vals.get(y, "")) for y in YEARS) + "\n")
    os.replace(tmp, path)


def _read_index(path):
    table = {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 2 or not parts[0]:
                continue
            vals = {}
            for i, y in enumerate(YEARS):
                if i + 1 < len(parts) and parts[i + 1] != "":
                    vals[y] = int(parts[i + 1])
            if vals:
                table[parts[0]] = vals
    return table


def load_index(refresh=False):
    """인덱스 dict 반환. 원본 zip 이 인덱스보다 새로우면 다시 만들고, 파일이 없으면 {}."""
    d = src_dir()
    ip = index_path(d)
    zips = source_zips(d)
    if os.path.exists(ip):
        mt = os.path.getmtime(ip)
        zmt = max((os.path.getmtime(z) for z in zips), default=0)
        if refresh or zmt > mt:
            if zips:
                table = build_index_from_zips(zips)
                try:
                    _write_index(ip, table)
                    mt = os.path.getmtime(ip)
                except OSError:
                    pass
                _CACHE.update(path=ip, mtime=mt, table=table)
                return table
        c = _CACHE
        if not refresh and c.get("path") == ip and c.get("mtime") == mt:
            return c["table"]
        table = _read_index(ip)
        _CACHE.update(path=ip, mtime=mt, table=table)
        return table
    if zips:
        table = build_index_from_zips(zips)
        try:
            _write_index(ip, table)
        except OSError:
            pass
        mt = os.path.getmtime(ip) if os.path.exists(ip) else 0
        _CACHE.update(path=ip, mtime=mt, table=table)
        return table
    return {}


def price_year(deal_date):
    """거래일 → 적용 공시지가 기준연도(5~12월 그해, 1~4월 전년)."""
    try:
        y, mo = int(str(deal_date)[:4]), int(str(deal_date)[5:7])
    except (TypeError, ValueError):
        return None
    return y if mo >= 5 else y - 1


def lookup(index, pnu, deal_date):
    if not index or not pnu:
        return None
    y = price_year(deal_date)
    if y is None:
        return None
    v = (index.get(pnu) or {}).get(y)
    return v or None


def fill_record(rec, index):
    """서울 실거래 레코드에 서울시 개별공시지가 실제 값을 채운다(gsrc=""). 채웠으면 True."""
    if not index or not rec:
        return False
    if not str(rec[0]).startswith("11"):
        return False
    if len(rec) > 25 and rec[25]:
        return False
    if len(rec) < 4 or not rec[1] or "*" in str(rec[2]):
        return False
    v = lookup(index, rec[1], rec[3])
    if not v:
        return False
    while len(rec) < 27:
        rec.append("")
    rec[25] = int(v)
    rec[26] = ""
    return True
