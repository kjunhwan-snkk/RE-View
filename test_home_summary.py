# -*- coding: utf-8 -*-
"""data/home.json(홈 첫 화면 요약)이 common.js 의 DC.loadData() 결과와 똑같은지 검증.

common.js 를 quickjs 에서 그대로 실행해(전체 실거래 로드) 홈 화면 값(최근 카드 6장·시장 현황·건수)을
계산하고, scripts/build_home_summary.py 가 만든 값과 하나씩 비교한다. 커밋된 home.json 이 최신인지도 확인.

사용: python3 test_home_summary.py
"""
import json
import os
import subprocess
import sys

import quickjs

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "scripts"))
import build_home_summary  # noqa: E402

DATA = os.path.join(HERE, "data")
common_js = open(os.path.join(HERE, "common.js"), encoding="utf-8").read()

files = {"data/meta.json": open(os.path.join(DATA, "meta.json"), encoding="utf-8").read()}
for y in json.loads(files["data/meta.json"])["years"]:
    files["data/deals_%s.json" % y] = open(os.path.join(DATA, "deals_%s.json" % y), encoding="utf-8").read()

STUB = r"""
var window = {};
var localStorage = { getItem: function(){return null;}, setItem: function(){}, removeItem: function(){} };
var location = { search: "", href: "https://example.invalid/index.html", pathname: "/index.html" };
var navigator = { userAgent: "test" };
var document = { addEventListener: function(){}, querySelector: function(){ return null; }, querySelectorAll: function(){ return []; },
  createElement: function(){ return { style:{}, setAttribute:function(){}, appendChild:function(){}, classList:{add:function(){},remove:function(){}} }; },
  head: { appendChild: function(){} }, body: { appendChild: function(){}, classList:{add:function(){},remove:function(){}} }, getElementById: function(){ return null; } };
window.document = document; window.location = location; window.localStorage = localStorage; window.navigator = navigator;
var __FILES = {};
function fetch(url) {
  var body = __FILES[url];
  return Promise.resolve({ ok: body != null, status: body != null ? 200 : 404, json: function () { return Promise.resolve(JSON.parse(body)); } });
}
window.fetch = fetch;
"""

ctx = quickjs.Context()
ctx.eval(STUB)
for k, v in files.items():
    ctx.set("__tmp", v)
    ctx.eval("__FILES[%s] = __tmp;" % json.dumps(k))
ctx.eval(common_js)
ctx.eval("""var DC = window.DC; var __out = null;
DC.loadData().then(function () {
  var latestYm = DC.deals[0].ym;
  var ym = DC.deals.filter(function (d) { return d.ym === latestYm; });
  var seoul = ym.filter(function (d) { return d.sido === "서울"; });
  var recent = DC.deals.filter(function (d) { return d.sido === "서울" && d.pn && d.j && String(d.j).indexOf("*") === -1; }).slice(0, 6);
  __out = JSON.stringify({
    count: DC.deals.length, latest: DC.deals[0].d, period: DC.meta.meta.period,
    market: { ym: latestYm, n: ym.length, sum: ym.reduce(function (s, d) { return s + d.p; }, 0), seoulMed: DC.median(seoul.map(function (d) { return d.lppp; })) },
    cards: recent.map(function (d) { return DC.renderDealCard(d, { hideSummaryLink: false }); }),
    hist: recent.map(function (d) { return DC.byPnu[d.pn].map(function (h) { return [h.d, h.dt, h.p, h.lppp]; }); })
  });
});""")
while ctx.execute_pending_job():
    pass
js = json.loads(ctx.eval("__out"))

home = build_home_summary.build(DATA)
ctx.set("__home", json.dumps(home, ensure_ascii=False))
py_cards = json.loads(ctx.eval("JSON.stringify(JSON.parse(__home).recent.map(function (d) { return DC.renderDealCard(d, { hideSummaryLink: false }); }))"))

fails = 0
def check(name, a, b):
    global fails
    ok = a == b
    fails += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  js=%r py=%r" % (a, b)))

check("count", js["count"], home["count"])
check("latest", js["latest"], home["latest"])
check("period", js["period"], home["period"])
for k in ("ym", "n", "sum", "seoulMed"):
    check("market." + k, js["market"][k], home["market"][k])
check("recent 카드 HTML 6장 동일", js["cards"], py_cards)
check("동일 필지 이력", js["hist"], [[[h["d"], h["dt"], h["p"], h["lppp"]] for h in d["hist"]] for d in home["recent"]])
r = subprocess.run([sys.executable, os.path.join(HERE, "scripts", "build_home_summary.py"), "--check"], capture_output=True, text=True)
check("커밋된 data/home.json 최신", r.returncode, 0)
print("결과:", "모두 통과" if not fails else "%d개 실패" % fails)
sys.exit(1 if fails else 0)
