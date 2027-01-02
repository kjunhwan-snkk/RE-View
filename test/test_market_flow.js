/* node test/test_market_flow.js — 시장 국면: 방향과 우위를 붙이는 조건 */
const fs = require("fs"), a = require("assert"), vm = require("vm"), R = __dirname + "/../", D = JSON.parse(fs.readFileSync(R + "data/market_flow.json"));
let n = 0; const ok = (x, m) => { a(x, m); n++; };
async function show(data, sg) { // 화면 코드를 그대로 돌려 나온 글을 본다
  const el = { hidden: true, innerHTML: "" }, DC = { icoChev: "", fmtEok: v => v + "", fetchData: async () => ({ ok: true, json: async () => data }) };
  vm.runInNewContext(fs.readFileSync(R + "flow.js", "utf8"), { DC, console }); DC.flow(el, "서울", sg, () => {}); await new Promise(r => setTimeout(r, 5)); return el.innerHTML;
}
const call = h => h.match(/fl-call [bs]?">([^<]+)/)[1], P = (dir, chg) => ({ cur: "2026H2", old: "2025H2", n_cur: 50, n_old: 50, chg, lo: chg - .05, hi: chg + .05, dir, s: [["2025H2", 100, 50], ["2026H2", 90, 50]] });
const G = (price, vol, rate, sent) => ({ ...D, macro: { ...D.macro, rate: { ...D.macro.rate, before: 3, now: 3 + rate }, sentiment: { ...D.macro.sentiment, before: 100, now: 100 + sent } }, odd: [], gu: { "11680": { name: "강남구", price, vol, corp: [1, 2], mult: null } } });
(async () => {
  const down = P("down", -.14), up = P("up", .14), none = P("none", -.03), low = { cur: "2026H2", old: "2025H2", n_cur: 5, n_old: 5 };
  for (const [d, w, m] of [
    [G(down, [80, 100], .75, -4), "매수자 우위", "넷 다 나쁨"], [G(none, [80, 100], .75, -4), "균형", "가격이 안 내렸으면 거래량만으로 붙이지 않음"],
    [G(down, [100, 100], .75, -4), "균형", "거래량이 안 줄었으면 붙이지 않음"], [G(down, [80, 100], .75, 0), "매수자 우위", "셋이 나쁨"], [G(down, [80, 100], 0, 0), "균형", "둘만 나쁨"],
    [G(up, [120, 100], -.5, 4), "매도자 우위", "넷 다 좋음"], [G(up, [120, 100], .75, -4), "균형", "엇갈림"], [G(low, [80, 100], .75, -4), "판단 보류", "가격 비교 불가"], [G(down, [8, 10], .75, -4), "판단 보류", "거래량 비교 불가"]])
    { a.equal(call(await show(d, "11680")), w, m); n++; }
  const C = JSON.parse(fs.readFileSync(R + "data/market_check.json"));
  for (const c in D.gu) { const p = D.gu[c].price; if (!p || !p.dir) continue;
    for (const [q, k] of [[p, "y1"], [p.y2, "y2"]]) if (q && (q.dir === "up" || q.dir === "down")) { const x = C.cur === p.cur && C.gu[c] && C.gu[c][k]; ok(x && x.dir === q.dir, D.gu[c].name + k + " 두 산식 방향"); ok(q.dir === "up" ? q.lo > 0 : q.hi < 0); } }
  for (const c of ["all", ...Object.keys(D.gu)]) ok(!/undefined|NaN|null/.test(await show(D, c)), c);
  console.log(n + "개 통과");
})().catch(e => { console.error(e); process.exit(1); });
