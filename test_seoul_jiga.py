# -*- coding: utf-8 -*-
"""서울시 개별공시지가 로컬 인덱스(scripts/seoul_jiga.py) 단위 테스트.

합성 zip(실제 컬럼과 같은 형식)으로 인덱스 생성·캐시·연도 규칙(5~12월 그해, 1~4월 전년)·
레코드 채움(gsrc="")·멱등성을 확인한다. 사용: python3 test_seoul_jiga.py
"""
import csv
import io
import os
import shutil
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "scripts"))
import extra_fields  # noqa: E402
import seoul_jiga  # noqa: E402

HEADER = ["PNU", "자치구", "법정동", "본번", "부번", "산여부"] + [
    "공시지가_%d(원/㎡)" % y for y in range(2020, 2027)]

ROWS = [
    ["1138011400100950000", "은평구", "역촌동", "95", "0", "", "3000000", "", "3800000", "4000000", "4200000", "4500000", "4800000"],
    ["1168010100100880001", "강남구", "역삼동", "88", "1", "", "28000000", "29000000", "30000000", "31000000", "32000000", "", "33000000"],
    ["1111010400100270000", "종로구", "효자동", "27", "0", "", "", "", "", "", "", "8600000", "8974000"],
]

fails = 0


def check(name, a, b):
    global fails
    ok = a == b
    fails += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  got=%r want=%r" % (a, b)))


def make_zip(path, rows):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(HEADER)
    w.writerows(rows)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("서울_개별공시지가_test.csv", "\ufeff" + buf.getvalue())


tmp = tempfile.mkdtemp(prefix="seoul_jiga_test_")
try:
    os.environ["REVIEW_SEOUL_JIGA_DIR"] = tmp
    z1 = os.path.join(tmp, "seoul_gongsi_test_a.zip")
    make_zip(z1, ROWS[:2])
    z2 = os.path.join(tmp, "seoul_gongsi_test_b.zip")
    make_zip(z2, ROWS[2:])

    # 1) 원본 zip → 인덱스 생성
    tbl = seoul_jiga.build_index_from_zips([z1, z2])
    check("인덱스 PNU 수", len(tbl), 3)
    check("빈 값 연도는 빠짐", tbl["1138011400100950000"], {2020: 3000000, 2022: 3800000, 2023: 4000000,
                                                          2024: 4200000, 2025: 4500000, 2026: 4800000})

    # 2) load_index: 파일이 없으면 zip에서 만들고 경량 인덱스를 저장
    idx = seoul_jiga.load_index()
    check("load_index PNU 수", len(idx), 3)
    check("인덱스 파일 생성(저장소 밖)", os.path.exists(seoul_jiga.index_path(tmp)), True)
    idx2 = seoul_jiga.load_index()
    check("재로드 동일", idx2, idx)

    # 3) 연도 규칙: 5~12월 그해, 1~4월 전년
    check("price_year 2026-05-08", seoul_jiga.price_year("2026-05-08"), 2026)
    check("price_year 2026-04-30", seoul_jiga.price_year("2026-04-30"), 2025)
    check("price_year 2022-01-12", seoul_jiga.price_year("2022-01-12"), 2021)
    check("lookup 2023-08-21→2023", seoul_jiga.lookup(idx, "1138011400100950000", "2023-08-21"), 4000000)
    check("lookup 2023-02-14→2022", seoul_jiga.lookup(idx, "1138011400100950000", "2023-02-14"), 3800000)
    check("lookup 공란 연도는 None", seoul_jiga.lookup(idx, "1138011400100950000", "2022-01-12"), None)

    # 4) fill_record: 서울 실값 채움(gsrc=""), 마스킹·비서울·기채움은 건드리지 않음
    rec = ["1138011400", "1138011400100950000", "95", "2023-08-21", "일반건물", "제1종근린생활", 1990, 100,
           50, 100, "중개거래", "개인", ""] + [""] * 14
    check("서울 채움", seoul_jiga.fill_record(rec, idx), True)
    check("서울 공시지가 값", rec[25], "4000000")
    check("서울 gsrc 실값('')", rec[26], "")
    check("멱등(두 번째는 False)", seoul_jiga.fill_record(rec, idx), False)
    check("채운 뒤 fill_gongsi는 건너뜀", extra_fields.fill_gongsi(rec, {}), False)

    masked = ["1138011400", "1138011400100950000", "9*", "2023-08-21"] + [""] * 23
    check("마스킹은 채우지 않음", seoul_jiga.fill_record(masked, idx), False)
    other = ["4119010100100010000", "4119010100100010000", "1", "2023-08-21"] + [""] * 23
    check("비서울은 채우지 않음", seoul_jiga.fill_record(other, idx), False)
    noyear = ["1138011400", "1138011400100950000", "95", "2022-01-12"] + [""] * 23
    check("공란 연도는 fill_gongsi로 넘김", seoul_jiga.fill_record(noyear, idx), False)

    # 5) 원본 zip·인덱스가 없으면 빈 인덱스(조용히 fill_gongsi fallback)
    empty = tempfile.mkdtemp(prefix="seoul_jiga_empty_")
    try:
        os.environ["REVIEW_SEOUL_JIGA_DIR"] = empty
        check("파일 없으면 빈 인덱스", seoul_jiga.load_index(refresh=True), {})
        r_empty = ["1138011400", "1138011400100950000", "95", "2023-08-21"] + [""] * 23
        check("빈 인덱스는 False", seoul_jiga.fill_record(r_empty, {}), False)
    finally:
        shutil.rmtree(empty, ignore_errors=True)
finally:
    os.environ.pop("REVIEW_SEOUL_JIGA_DIR", None)
    shutil.rmtree(tmp, ignore_errors=True)

print("결과:", "모두 통과" if not fails else "%d개 실패" % fails)
sys.exit(1 if fails else 0)
