/* node test/test_price_more.js — 가격검토 '다른 방법으로 본 가격': 임대수익 환산 계산과 빈 값 처리 */
const fs = require("fs"), a = require("assert"), vm = require("vm"), R = __dirname + "/../", D = JSON.parse(fs.readFileSync(R + "data/income.json"));
let n = 0; const ok = (x, m) => { a(x, m); n++; }, near = (x, y, m) => ok(Math.abs(x - y) < .05, m + " " + x);
const store = {}, DC = { fetchData: async f => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(R + "data/" + f)) }) };
vm.runInNewContext(fs.readFileSync(R + "price-more.js", "utf8"), { DC, localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } });
const T = { pnu: "1114016200104260004", lat: 37.5567262, lng: 127.0087982, sg: "11140", use: "업무", floors: 4, ba: 2706.73, la: 1146, gongsi: 9735000, est: 254, lo: 189, hi: 338 };
// 1. 손으로 검산: 신당동 = 연면적 × 약수역 순영업소득 ÷ (수익률 + 가산)
let c = DC.incomeCalc(D, T), v = D.m["기타>약수역"].v.m; a.equal(c.a.n, "약수역"); near(c.noi, 2706.73 * v[0] * 1000 / 1e8, "순수익"); near(c.f(0), c.noi / (v[1] / 100), "가산 없음"); near(c.v, c.noi / ((v[1] + .3) / 100), "가산 0.3");
ok(c.f(.5) < c.v && c.v < c.f(0), "가산이 클수록 낮음");
// 2. 비교 유형과 상권
a.equal(DC.incomeCalc(D, { ...T, floors: 10 }).k, "o"); a.equal(DC.incomeCalc(D, { ...T, floors: 2, ba: 200 }).k, "s"); a.equal(DC.incomeCalc(D, { ...T, use: "제2종근린생활", floors: 10 }).k, "m"); n += 3;
c = DC.incomeCalc(D, { ...T, lat: 37.70, lng: 127.10, sg: "11350" }); ok(c.a.d == null && /평균/.test(c.a.n), "먼 곳은 평균"); c = DC.incomeCalc(D, { ...T, lat: null }); ok(c.v > 0, "좌표가 없어도 평균으로 계산");
for (const k in D.m) for (const q in D.m[k].v) { const x = D.m[k].v[q]; ok(x[0] > 0 && x[1] > .2 && x[1] < 8 && x[2] > 0 && x[2] < 60, k + q + x); }
// 3. 화면: 서울 밖, 건물 없음, 공시지가 없음, 이상한 저장값
const show = async t => { const el = { innerHTML: "", hidden: false, querySelectorAll: () => [] }; DC.priceMore(el, t); await new Promise(r => setTimeout(r, 15)); return el.innerHTML; };
(async () => {
  let h = await show(T); ok(/임대수익 환산/.test(h) && /조회한 값을 넣어 비교/.test(h)); ok(!/NaN|undefined|Infinity/.test(h));
  h = await show({ ...T, pnu: "4113510300100000000", sg: "41135" }); ok(!/임대수익 환산/.test(h) && !/NaN|undefined|Infinity/.test(h), "서울 밖");
  h = await show({ ...T, pnu: "x1", ba: 0 }); ok(!/임대수익 환산/.test(h) && !/NaN|undefined|Infinity/.test(h), "건물 없음");
  h = await show({ ...T, pnu: "x2", gongsi: 0 }); ok(!/NaN|undefined|Infinity/.test(h), "공시지가 없음");
  store["rv-est-x3"] = "{깨진 값"; h = await show({ ...T, pnu: "x3" }); ok(/다른 방법/.test(h), "깨진 저장값");
  store["rv-est-x4"] = JSON.stringify([{ n: "<img src=x>", v: 100 }]); h = await show({ ...T, pnu: "x4" }); ok(!/<img/.test(h), "이름에 넣은 코드가 실행되지 않음");
  console.log(n + "개 통과");
})().catch(e => { console.error(e); process.exit(1); });
