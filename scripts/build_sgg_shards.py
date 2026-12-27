#!/usr/bin/env python3
"""data/deals_YYYY.json → data/sgg/<시군구코드>.json 지역 조각(샤드) 생성

가격검토(address.html)는 주소 하나의 주변 거래만 필요하므로, 수도권 전체(deals_*.json 5개)를
받지 않고 대상지 주변 시군구 조각만 받는다. 이 스크립트는 그 조각을 만든다.

- 입력: data/meta.json(years, sgg, dongs) + data/deals_YYYY.json (커밋된 파일 그대로)
- 출력: data/sgg/<sgCode>.json  {"rows": [...원본 행...], "seq": [전체 이어붙인 순서 번호...]}
        data/sgg/index.json     {"v", "years", "counts", "latest", "sig", "files": {sgCode: 행수}}
- 시군구 배정: 행의 법정동코드(r[0]) → meta.dongs 의 시군구 (common.js toDeal 과 같은 기준).
  meta.dongs 에 없는 동의 행은 화면에서도 버려지므로(toDeal → null) 조각에도 넣지 않는다.
- seq: meta.years 순서로 연도 파일을 이어붙였을 때의 행 번호. 화면은 seq 로 원래 순서를 복원해
  DC.loadData() 와 똑같은 중복 제거·정렬 결과를 만든다.
- 같은 거래(중복 키)가 서로 다른 시군구 조각에 나뉘면 조각만으로는 중복 제거가 달라지므로,
  그런 행이 있으면 실패한다(--allow-cross 로 무시 가능, 권장하지 않음).

같은 입력이면 항상 같은 출력(재현 가능). 실거래 갱신(update_molit_db.py, dedupe_deals.py) 끝에 자동 실행된다.
  python3 scripts/build_sgg_shards.py          # 생성
  python3 scripts/build_sgg_shards.py --check  # 조각이 최신인지 확인만(다르면 종료코드 1)
"""
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "sgg")
VERSION = 1


def dedupe_key(r):
    # common.js DC.loadData 와 같은 키: (PNU || 동코드|지번) | 계약일 | 금액 | 대지면적
    la = r[8] if len(r) > 8 and r[8] else 0
    head = r[1] if r[1] else (str(r[0]) + "|" + str(r[2]))
    return "%s|%s|%s|%s" % (head, r[3], _js_num(r[7]), _js_num(la))


def _js_num(v):
    # JS 문자열 변환과 같게: 1658.0 → "1658", 83.3 → "83.3"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def build():
    with open(os.path.join(DATA, "meta.json"), encoding="utf-8") as f:
        meta = json.load(f)
    years = meta["years"] if isinstance(meta["years"], list) else list(meta["years"].keys())
    dong2sg = {}
    for sg, dongs in meta["dongs"].items():
        for d in dongs:
            dong2sg[d[0]] = sg

    sig = hashlib.sha1()
    shards = {}
    counts = {}
    latest = ""
    key_sg = {}
    cross = []
    pnu_sg = {}
    pnu_cross = set()
    seq = 0
    for y in years:
        p = os.path.join(DATA, "deals_%s.json" % y)
        with open(p, "rb") as f:
            raw = f.read()
        sig.update(raw)
        arr = json.loads(raw.decode("utf-8"))
        counts[str(y)] = len(arr)
        for r in arr:
            s = seq
            seq += 1
            sg = dong2sg.get(r[0])
            if sg is None:
                continue
            sh = shards.setdefault(sg, {"rows": [], "seq": []})
            sh["rows"].append(r)
            sh["seq"].append(s)
            if r[3] > latest:
                latest = r[3]
            k = dedupe_key(r)
            if k in key_sg and key_sg[k] != sg:
                cross.append(k)
            key_sg.setdefault(k, sg)
            if r[1]:
                if r[1] in pnu_sg and pnu_sg[r[1]] != sg:
                    pnu_cross.add(r[1])
                pnu_sg.setdefault(r[1], sg)
    index = {
        "v": VERSION,
        "years": years,
        "counts": counts,
        "latest": latest,
        "sig": sig.hexdigest()[:16],
        "files": {sg: len(shards[sg]["rows"]) for sg in sorted(shards)},
        # 같은 PNU 가 여러 시군구에 걸친 경우(필지 이력 byPnu 를 맞추려면 해당 시군구도 받아야 함)
        "pnuCross": {p: sorted({dong2sg.get(p[:10]) or "", pnu_sg[p]} - {""}) for p in sorted(pnu_cross)},
    }
    return index, shards, cross


def dumps(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


def main():
    check = "--check" in sys.argv
    index, shards, cross = build()
    if cross and "--allow-cross" not in sys.argv:
        print("SGG_SHARD_FAIL: 중복 키가 시군구 경계를 넘음 %d건 (예: %s)" % (len(cross), cross[:3]), file=sys.stderr)
        sys.exit(2)
    want = {"index.json": dumps(index)}
    for sg, sh in shards.items():
        want[sg + ".json"] = dumps(sh)
    if check:
        bad = []
        for name, body in want.items():
            p = os.path.join(OUT, name)
            if not os.path.exists(p) or open(p, encoding="utf-8").read() != body:
                bad.append(name)
        extra = [n for n in (os.listdir(OUT) if os.path.isdir(OUT) else []) if n.endswith(".json") and n not in want]
        if bad or extra:
            print("SGG_SHARD_STALE: 다시 만들어야 함 %s %s" % (bad[:5], extra[:5]), file=sys.stderr)
            sys.exit(1)
        print("SGG_SHARD_OK sig=%s files=%d" % (index["sig"], len(shards)))
        return
    os.makedirs(OUT, exist_ok=True)
    for n in os.listdir(OUT):
        if n.endswith(".json") and n not in want:
            os.remove(os.path.join(OUT, n))
    total = 0
    for name, body in want.items():
        p = os.path.join(OUT, name)
        b = body.encode("utf-8")
        total += len(b)
        if os.path.exists(p) and open(p, "rb").read() == b:
            continue
        with open(p, "wb") as f:
            f.write(b)
    print("SGG_SHARD sig=%s files=%d rows=%d latest=%s %.0fKB pnuCross=%d" % (
        index["sig"], len(shards), sum(index["files"].values()), index["latest"], total / 1024, len(index["pnuCross"])))


if __name__ == "__main__":
    main()
