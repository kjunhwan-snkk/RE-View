# -*- coding: utf-8 -*-
"""추정 공시지가를 실제 값으로 바꾸는 규칙(scripts/vworld_jiga.py) 시험. 인터넷을 쓰지 않는다."""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripts"))
import vworld_jiga as V  # noqa: E402


def rec(pnu, jb, d, g, s):
    r = [pnu[:10], pnu, jb, d] + [""] * 23
    r[25], r[26] = g, s
    return r


A, B, C = "4113510300100010000", "2811010100100020000", "4111710100100030000"
new, old = rec(A, "1", "2026-12-01", 100, "추정"), rec(A, "1", "2026-03-01", 100, "추정")
real, mask, none, past = rec(B, "2", "2026-11-01", 200, ""), rec("", "2*", "2026-11-01", 300, "추정"), rec(C, "3", "2026-10-01", 400, "추정"), rec(A, "1", "2024-10-01", 100, "추정")
D, calls = {2024: [past], 2026: [new, old, real, mask, none]}, []


def get(p, k, d):
    calls.append(p)
    return {A: {2025: 900, 2026: 1000}}.get(p, {})


os.environ.pop("VWORLD_API_KEY", None)
assert V.refresh(D, get=get) == (0, []) and not calls, "키가 없으면 그대로"
assert V.refresh(D, key="x", get=get, log=lambda m: None) == (2, [2026])
assert (new[25], new[26]) == (1000, ""), "5~12월 거래는 그해 값"
assert (old[25], old[26]) == (900, ""), "1~4월 거래는 전년 값"
assert real[25] == 200 and mask[26] == "추정" and none[26] == "추정" and past[26] == "추정"
assert calls == [A, C], "같은 필지는 한 번만 조회"


def boom(p, k, d):
    calls.append(p)
    raise RuntimeError("조회 실패")


calls.clear()
E2 = {2026: [rec("41135103001%04d0000" % i, str(i), "2026-12-01", 1, "추정") for i in range(1, 30)]}
assert V.refresh(E2, key="x", get=boom, log=lambda m: None) == (0, []) and len(calls) == V.MAX_FAIL, "잇달아 실패하면 멈춤"
print("모두 통과")
