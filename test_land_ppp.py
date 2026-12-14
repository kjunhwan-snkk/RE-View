# -*- coding: utf-8 -*-
"""volume.js 예상 매각대금 자동 산식(지역 실거래 보정)을 DOM 스텁 + quickjs로 검증.

확인 항목
  1) 지역 토지 평당가 결정 순위: 동일 법정동 → 반경 확장 → 시군구 → 시·도 → 공시지가 → 용도별 단가
  2) 예상 매각대금 = 대지면적(평) × 지역 토지 평당가 + 건축공사비 × 신축 프리미엄
  3) 하한(공시지가 평가액 + 공사비)이 자동값보다 높을 때 하한이 적용되는지

사용: python3 test_land_ppp.py
"""
import json
import os
import sys

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
common_js = open(os.path.join(HERE, "common.js"), encoding="utf-8").read()
volume_js = open(os.path.join(HERE, "volume.js"), encoding="utf-8").read()
land_json = open(os.path.join(HERE, "data", "land_ppp.json"), encoding="utf-8").read()

STUB = r"""
var window = {};
var localStorage = { getItem: function(){return null;}, setItem: function(){}, removeItem: function(){} };
var location = { search: "", href: "https://example.invalid/volume.html", pathname: "/volume.html" };
var navigator = { userAgent: "test" };
var document = { addEventListener: function(){}, querySelector: function(){ return null; }, querySelectorAll: function(){ return []; },
  createElement: function(){ return { style:{}, setAttribute:function(){}, appendChild:function(){}, classList:{add:function(){},remove:function(){}} }; },
  head: { appendChild: function(){} }, body: { appendChild: function(){}, classList:{add:function(){},remove:function(){}} }, getElementById: function(){ return null; } };
window.document = document; window.location = location; window.localStorage = localStorage; window.navigator = navigator;
window.addEventListener = function(){};
var fetch = function(){ return { then: function(){ return { then: function(){ return this; }, catch: function(){ return this; } }; }, catch: function(){ return this; } }; };
window.fetch = fetch;
var setTimeout = function(){ return 0; }; var clearTimeout = function(){}; var setInterval = function(){ return 0; }; var clearInterval = function(){};
"""

PROBE = r"""
  window.__VS = {
    S: S, MAIN_USE: MAIN_USE, landLevel: landLevel, autoSaleParts: autoSaleParts, trimMedian: trimMedian,
    sellBasisText: sellBasisText, sellDetailText: sellDetailText,
    setLand: function (j) { LAND = j; }, setM: function (m) { S.M = m; },
    jigaFactor: jigaFactor, landScope: landScope,
    jfFor: function (addr) {
      S.addr = addr; S.pnu = ""; S.lat = 0; S.lng = 0;
      var j = jigaFactor(landScope());
      return JSON.stringify({ f: j.f, scope: j.scope, label: j.label });
    },
    run: function (o) {
      S.pnu = o.pnu; S.addr = o.addr; S.la = o.la; S.jiga = o.jiga; S.lat = o.lat; S.lng = o.lng;
      S.params = { mainUse: o.use || "mixed", floors: 6, basement: 2, bcrLimit: 60, farLimit: 250, lowZone: 2, upperRatio: 82,
                   biz: { unit: o.unit || 1450, sell: 0, sellAuto: o.auto !== false } };
      S.M = { A: o.la, farArea: o.farArea, bTotal: o.bTotal, total: o.farArea + o.bTotal };
      var lv = landLevel();
      var r = autoSaleParts();
      S.sellInfo = r;
      return JSON.stringify({
        tier: lv && lv.tier, label: lv && lv.label, sampleN: lv && lv.n,
        ppp: lv ? Math.round(lv.ppp) : null, applied: Math.round(r.lppp || 0),
        landP: Math.round(r.landP * 10) / 10,
        landEok: Math.round(r.landValue / 1e4), buildEok: Math.round(r.buildMan / 1e4),
        auto: r.auto, floor: r.floor, floorApplied: r.floorApplied, sell: r.sell,
        tier2: r.tier, jf: r.jf && { f: r.jf.f, scope: r.jf.scope, label: r.jf.label, n: r.jf.n },
        review: r.review || null,
        basis: sellBasisText(), detail: sellDetailText()
      });
    }
  };
  window.addEventListener("DOMContentLoaded", init);
"""

ctx = quickjs.Context()
ctx.eval(STUB)
ctx.eval(common_js)
ctx.eval("var DC = window.DC;")
ctx.eval(volume_js.replace('  window.addEventListener("DOMContentLoaded", init);', PROBE, 1))
ctx.eval("window.__VS.setLand(" + land_json + ")")

JG = {
    "서울특별시 강남구 테스트동 1-1": "11680",
    "서울특별시 성동구 테스트동 1-1": "11200",
    "경기도 하남시 테스트동 1-1": "41450",
    "부산광역시 부산진구 부전동 1-1": None,
}

CASES = [
    # 이름, PNU, 주소, 대지㎡, 공시지가(원/㎡), lat, lng, 지상연면적㎡, 지하연면적㎡
    ("신사동 548-5 (강남 고가)", "1168010700105480005", "서울특별시 강남구 신사동 548-5", 471.0, 9000000, 37.5175, 127.0205, 1900, 500),
    ("성수동1가 (동 표본 2건 → 반경)", "1120011400100668001", "서울특별시 성동구 성수동1가 668-97", 500.0, 5000000, 37.5424, 127.0421, 1500, 400),
    ("포일동 (경기 의왕)", "4143010900100001001", "경기도 의왕시 포일동 1-1", 600.0, 2000000, 37.3625, 126.9897, 1200, 300),
    ("부산 (수도권 밖 → 공시지가)", "2626010100100001001", "부산광역시 부산진구 부전동 1-1", 500.0, 3000000, 35.15, 129.06, 1000, 260),
    ("공시지가 없음 (→ 용도 단가)", "", "주소 미확인", 500.0, 0, 0, 0, 1000, 260),
]


def main():
    ok = True
    for name, pnu, addr, la, jiga, lat, lng, far, bas in CASES:
        out = json.loads(ctx.eval(
            "window.__VS.run(%s)" % json.dumps(
                {"pnu": pnu, "addr": addr, "la": la, "jiga": jiga, "lat": lat, "lng": lng,
                 "farArea": far, "bTotal": bas}, ensure_ascii=False)))
        print("[%s]" % name)
        print("  근거: %s (표본 %s건, %s만/평)" % (out["label"], out["sampleN"], out["ppp"]))
        print("  자동 %s억 / 하한 %s억%s → 적용 %s억" % (
            out["auto"], out["floor"], " (하한 적용)" if out["floorApplied"] else "", out["sell"]))
        print("  표: %s" % out["basis"])
        print("  상세: %s" % out["detail"])
        if out["sell"] != max(out["auto"], out["floor"]):
            ok = False
            print("  !! 하한 규칙 위반")
    # 공시지가 지역 배수: 구 → 시·도 → 전국 순 적용
    for addr, sg in JG.items():
        got = json.loads(ctx.eval("window.__VS.jfFor(%s)" % json.dumps(addr, ensure_ascii=False)))
        if sg:
            want = json.load(open(os.path.join(HERE, "data", "land_ppp.json"), encoding="utf-8"))["jigaFactor"]["sgg"][sg][0]
            okf = abs(got["f"] - want) < 0.001 and got["scope"] == "sgg"
        else:
            want = json.load(open(os.path.join(HERE, "data", "land_ppp.json"), encoding="utf-8"))["jigaFactor"]["default"]
            okf = got["scope"] in ("all", "sido")
        print("  배수 %-28s → %s배 (%s) 기대 %s ⇒ %s" % (addr, got["f"], got["label"], want, "OK" if okf else "FAIL"))
        if not okf:
            ok = False

    # 괴리 30%↑ 자동 재검토: 중간값 / 3배 이상은 공시지가 기준
    for name, jiga in (("괴리 재검토(기하평균)", 7400000), ("괴리 재검토(큰 괴리)", 1500000)):
        out = json.loads(ctx.eval(
            "window.__VS.run(%s)" % json.dumps({"pnu": "", "addr": "서울특별시 강남구 테스트동 1-1", "la": 500.0, "jiga": jiga,
                                                "lat": 0, "lng": 0, "farArea": 1500, "bTotal": 400}, ensure_ascii=False)))
        rv = out.get("review") or {}
        want = (rv.get("region", 0) * rv.get("jiga", 0)) ** 0.5
        print("[%s] 재검토=%s gap=%.2f 지역 %s ↔ 공시지가 %s → 적용 %s만/평(기하 %.0f)" % (
            name, bool(rv), rv.get("gap") or 0, out["ppp"], round(rv.get("jiga") or 0), out["applied"], want))
        if not rv or abs(out["applied"] - want) > max(2, want * 0.01):
            ok = False
            print("  !! 재검토 규칙 불일치")

    # 신사동 표본의 절사 중위값이 파이썬 규칙과 같은지
    med = ctx.eval("window.__VS.trimMedian([5354,12907,15579,16545,21649,24269,25586,26397,28459,28459])")
    print("신사동 절사 중위: %s만/평" % med)
    if abs(med - 22959) > 1:
        ok = False
        print("!! 절사 중위 불일치")
    print("OK" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
