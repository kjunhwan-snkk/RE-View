#!/usr/bin/env python3
"""data/version.json 생성 — 화면이 받는 데이터 파일의 내용 해시 목록.

브라우저는 version.json(약 1KB)만 매번 새로 확인하고, 나머지 데이터는
`data/파일?v=<해시>` 주소로 받는다. 해시가 같으면 서비스워커·브라우저 캐시에서
바로 꺼내고, 파일 내용이 바뀌면 해시(=주소)가 바뀌어 새로 받는다.

  python3 scripts/stamp_version.py          # data/version.json 갱신
  python3 scripts/stamp_version.py --check  # 해시가 낡았으면 종료코드 1 (커밋 전 점검용)

data/*.json 을 바꾸는 스크립트(update_molit_db.py, build_land_ppp.py, dedupe_deals.py,
build_data.py, backfill_molit_db.py, fetch_land_index.py)는 끝에서 stamp() 를 부른다.
수작업으로 data/ 를 고쳤다면 이 스크립트를 한 번 실행하고 함께 커밋할 것.

"sw": false 로 바꾸면 모든 방문자의 서비스워커가 다음 접속 때 스스로 해제된다(킬스위치).
이 값은 재생성 때도 유지된다.
"""
import hashlib
import json
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(ROOT, "data")
VERSION_PATH = os.path.join(DATA_DIR, "version.json")


def _file_hashes():
    files = {}
    for dirpath, _dirs, names in os.walk(DATA_DIR):
        for n in names:
            if not n.endswith(".json"):
                continue
            p = os.path.join(dirpath, n)
            rel = os.path.relpath(p, DATA_DIR).replace(os.sep, "/")
            if rel == "version.json":
                continue
            with open(p, "rb") as f:
                files[rel] = hashlib.sha1(f.read()).hexdigest()[:10]
    return dict(sorted(files.items()))


def build():
    old = {}
    if os.path.exists(VERSION_PATH):
        try:
            with open(VERSION_PATH, "r", encoding="utf-8") as f:
                old = json.load(f)
        except Exception:  # noqa: BLE001 - 깨진 파일이면 새로 만든다
            old = {}
    files = _file_hashes()
    v = hashlib.sha1(json.dumps(files, sort_keys=True).encode()).hexdigest()[:10]
    out = {
        "v": v,
        # 킬스위치: 기존 값 유지(기본 True)
        "sw": old.get("sw", True) is not False,
        "files": files,
    }
    return old, out


def stamp(log=None):
    """version.json 을 다시 쓴다. 바뀐 게 없으면 파일을 건드리지 않는다. 실패해도 예외를 올리지 않음."""
    try:
        old, out = build()
        if old.get("v") == out["v"] and old.get("sw", True) == out["sw"] and old.get("files") == out["files"]:
            return out["v"]
        out["stamped"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        tmp = VERSION_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, VERSION_PATH)
        if log:
            log("VERSION %s (%d files)" % (out["v"], len(out["files"])))
        return out["v"]
    except Exception as e:  # noqa: BLE001 - 데이터 갱신 자체를 막지 않게
        msg = "VERSION_WARN: %s" % e
        (log or (lambda m: print(m, file=sys.stderr)))(msg)
        return None


def main():
    if "--check" in sys.argv[1:]:
        old, out = build()
        if old.get("files") != out["files"]:
            stale = sorted(k for k in set(old.get("files", {})) | set(out["files"])
                           if old.get("files", {}).get(k) != out["files"].get(k))
            print("version.json 낡음 — python3 scripts/stamp_version.py 실행 필요: " + ", ".join(stale))
            sys.exit(1)
        print("version.json 최신 (v=%s)" % out["v"])
        return
    print(stamp(log=print) or "실패")


if __name__ == "__main__":
    main()
