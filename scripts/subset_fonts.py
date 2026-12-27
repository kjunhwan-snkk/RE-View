#!/usr/bin/env python3
"""원신한 웹폰트 서브셋 생성 (10WH 글꼴 경량화).

원본 fonts/OneShinhan{Light,Medium,Bold}.woff2 는 한글 11,172자 + 한자 4,620자를 담아
3종 합계 5.3MB 임. 이 스크립트는 화면에 실제로 쓰일 글자만 담은
fonts/OneShinhan{W}-ks.woff2 를 만듦.

담는 글자
  1) KS X 1001 완성형 한글 2,350자 (EUC-KR 2바이트로 인코딩되는 음절)
  2) ASCII·Latin-1, 한글 호환 자모(ㄱ~ㅣ)
  3) 저장소의 html/js/css/json(data/ 포함) 파일에 실제로 등장하는 모든 글자
  ※ 원본 폰트에 없는 글자는 자동 제외

서브셋에 없는 희귀 글자는 styles.css 에서 원본 폰트를 두 번째 @font-face 로 남겨 두었기 때문에
그런 글자가 화면에 나올 때만 브라우저가 원본을 내려받아 원신한체로 표시함.

실행:  pip install fonttools brotli
       python3 scripts/subset_fonts.py            # 서브셋 재생성 + styles.css @font-face 자동 갱신
       python3 scripts/subset_fonts.py --check    # 데이터에 새로 생긴 서브셋 밖 글자만 확인
"""
import os
import subprocess
import sys
import tempfile

from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, "fonts")
WEIGHTS = ("Light", "Medium", "Bold")
SCAN_EXT = (".html", ".js", ".css", ".json")
SKIP_DIRS = {".git", "node_modules", "fonts"}


def ks_x_1001_hangul():
    return {cp for cp in range(0xAC00, 0xD7A4) if len(chr(cp).encode("euc_kr")) == 2}


def repo_chars():
    found = set()
    for d, dirs, files in os.walk(ROOT):
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
        for name in files:
            if name.endswith(SCAN_EXT):
                with open(os.path.join(d, name), encoding="utf-8", errors="ignore") as fh:
                    found.update(ord(c) for c in fh.read())
    return {cp for cp in found if cp >= 0x20}


def wanted():
    cps = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | set(range(0x3131, 0x318F))
    return cps | ks_x_1001_hangul() | repo_chars()


def to_ranges(cps):
    cps = sorted(cps)
    out, start, prev = [], None, None
    for cp in cps:
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            out.append((start, prev))
            start = prev = cp
    if start is not None:
        out.append((start, prev))
    return ", ".join("U+%X" % a if a == b else "U+%X-%X" % (a, b) for a, b in out)


def main():
    want = wanted()
    if "--check" in sys.argv:
        sub = set(TTFont(os.path.join(FONTS, "OneShinhanLight-ks.woff2")).getBestCmap())
        full = set(TTFont(os.path.join(FONTS, "OneShinhanLight.woff2")).getBestCmap())
        missing = sorted((repo_chars() & full) - sub)
        print("서브셋 밖 글자 %d개: %s" % (len(missing), "".join(map(chr, missing))))
        return 1 if missing else 0
    ranges = None
    for w in WEIGHTS:
        src = os.path.join(FONTS, "OneShinhan%s.woff2" % w)
        dst = os.path.join(FONTS, "OneShinhan%s-ks.woff2" % w)
        have = set(TTFont(src).getBestCmap())
        cps = want & have
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as tf:
            tf.write(",".join("U+%04X" % c for c in sorted(cps)))
            uni_file = tf.name
        cmd = [sys.executable, "-m", "fontTools.subset", src,
               "--unicodes-file=" + uni_file, "--output-file=" + dst,
               "--flavor=woff2", "--layout-features=*", "--name-IDs=*",
               "--name-languages=*", "--notdef-outline"]
        subprocess.run(cmd, check=True)
        os.unlink(uni_file)
        got = set(TTFont(dst).getBestCmap())
        r = to_ranges(got)
        if ranges is not None and r != ranges:
            print("경고: %s 의 글자 구성이 다른 굵기와 다름" % w, file=sys.stderr)
        ranges = r
        print("%s: %d자, %.0fKB -> %.0fKB" % (w, len(got), os.path.getsize(src) / 1024, os.path.getsize(dst) / 1024))
    full = set(TTFont(os.path.join(FONTS, "OneShinhanLight.woff2")).getBestCmap())
    sub = set(TTFont(os.path.join(FONTS, "OneShinhanLight-ks.woff2")).getBestCmap())

    def cjk_or_hangul(c):
        return 0x4E00 <= c <= 0x9FFF or 0xF900 <= c <= 0xFAFF or 0xAC00 <= c <= 0xD7A3
    # 원본(예비) face 범위 = 원본에만 있는 글자. ASCII 처럼 서브셋에 이미 있는 글자는 빼야
    # document.fonts.load('800 64px OneShinhan') 같은 호출이 원본까지 받지 않음.
    # 한글 음절·한자는 범위가 잘게 쪼개지므로 블록 단위로 묶어 표기(CSS 크기 절약).
    full_ranges = to_ranges({c for c in full - sub if not cjk_or_hangul(c)})
    full_ranges += ", U+4E00-9FFF, U+AC00-D7A3, U+F900-FAFF"
    write_css(ranges, full_ranges)


CSS_BEGIN = "/* @font-face:begin (scripts/subset_fonts.py 가 자동 생성 — 직접 고치지 말 것) */"
CSS_END = "/* @font-face:end */"
FACES = (("Light", "300"), ("Medium", "400 500"), ("Bold", "600 800"))
FACE_TMPL = """@font-face {
  font-family: "OneShinhan";
  src: url("fonts/OneShinhan%s.woff2") format("woff2");
  font-weight: %s;
  font-style: normal;
  font-display: swap;
  unicode-range: %s;
}
"""
CSS_NOTE = """/* 원신한 글꼴 (10WH): 굵기마다 @font-face 2개.
   1) 원본 전체 폰트(fonts/OneShinhan*.woff2, 1.5~2MB) — 서브셋에 없는 희귀 글자 전용 예비.
   2) 서브셋(fonts/OneShinhan*-ks.woff2, 170~240KB) — KS X 1001 한글 2,350자 + 사이트에 쓰인 글자.
   CSS Fonts 규칙상 unicode-range 가 겹치면 나중에 선언된 face 를 먼저 씀 → 서브셋을 뒤에 둠.
   보통 화면은 서브셋만 받고, 서브셋 밖 글자가 화면에 나올 때만 원본을 추가로 받음.
   원본 face 의 unicode-range 는 "원본에만 있는 글자"(+한글 음절·한자 블록)만 적음:
   원본에도 없는 기호(✓ ▾ 등)나 서브셋에 이미 있는 ASCII 때문에 원본을 헛받지 않게 함. */
"""


def write_css(sub_ranges, full_ranges):
    path = os.path.join(ROOT, "styles.css")
    css = open(path, encoding="utf-8").read()
    block = CSS_BEGIN + "\n" + CSS_NOTE
    block += "".join(FACE_TMPL % (w, wt, full_ranges) for w, wt in FACES)
    block += "".join(FACE_TMPL % (w + "-ks", wt, sub_ranges) for w, wt in FACES)
    block += CSS_END
    a, b = css.find(CSS_BEGIN), css.find(CSS_END)
    if a < 0 or b < 0:
        raise SystemExit("styles.css 에 @font-face:begin/end 표시가 없음")
    css = css[:a] + block + css[b + len(CSS_END):]
    open(path, "w", encoding="utf-8").write(css)
    print("styles.css @font-face 갱신 (서브셋 범위 %d자, 원본 범위 %d자)" % (len(sub_ranges), len(full_ranges)))


if __name__ == "__main__":
    sys.exit(main())
