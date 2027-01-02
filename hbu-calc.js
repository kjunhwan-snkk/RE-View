/* 알이뷰 계산식 2.4 (v14.3 + 권역). 화면을 읽지 않는 순수 함수. 면적 ㎡, 금액 억원, 단가 만원/평 */
(function (root) {
  "use strict";
  var PY = 3.305785;
  function est(m, x) { var s = m.coef.c; Object.keys(m.coef).forEach(function (k) { if (k !== "c") s += m.coef[k] * x[k]; }); return Math.exp(s) / 1e4; }
  function gm(a) { return Math.exp(a.reduce(function (s, v) { return s + Math.log(v); }, 0) / a.length); }

  /* 용적률과 높이로 지을 수 있는 지상 면적. 엑셀과 함수가 갈라지지 않게 여기 한 곳에만 둔다 */
  function above(site, U, far) {
    var plate = site.area * site.bcr / 100, floors = Math.max(1, Math.floor((site.height || 1e9) / U.fh));
    if (U.maxFloors) floors = Math.min(floors, U.maxFloors);
    var byFar = site.area * far / 100, byH = plate * floors;
    return { area: Math.min(byFar, byH), cut: byH < byFar ? (U.maxFloors ? "낮은 건물 용도" : "높이") : "용적률", floors: Math.min(floors, Math.ceil(byFar / plate)) };
  }

  /* 한 용도, 한 용적률 */
  function one(A, M, site, id, far, opt) {
    opt = opt || {};
    var U = A.uses[id], G = A.uses.T13, st = [], wn = [], c = function (k) { return opt[k] != null ? opt[k] : A.common[k].v; };
    var bl = site.blocked || A.blocked || {};   /* 막힌 용도는 땅마다 다르다. A.blocked는 청담 46-20 것 */
    if (bl[id]) return { ok: false, use: bl[id].split(":")[0], stop: ["법에서 막힘: " + bl[id]] };
    if (!U) return { ok: false, stop: ["모르는 용도"] };
    if (!(site.area > 0) || !(site.bcr > 0) || !(far > 0)) return { ok: false, use: U.name, stop: ["대지·건폐율·용적률이 비어 있음"] };
    var ab = above(site, U, far), a = opt.above > 0 ? opt.above : ab.area /* 규모검토에서 그린 지상 면적이 먼저 */, share = U.resCap ? Math.min(1, U.resCap / far) : 1;
    var need = opt.cars > 0 ? opt.cars * c("parkArea") : null, std = a * (share * U.ug + (1 - share) * G.ug), ug = opt.under != null ? opt.under : need != null ? need : std, tot = a + ug;
    /* 주거와 근생을 섞으면 값과 공사비를 같은 비율로 섞는다. 직접 넣은 단가는 그 용도에만 적용 */
    var mix = function (x, y) { return x * share + y * (1 - share); };
    var cost = mix(opt.cost != null ? opt.cost : U.cost, G.cost), sale = mix(opt.sale != null ? opt.sale : U.sale, opt.saleG != null ? opt.saleG : G.sale), value, errs = null, K = id === "T18" ? 1 : site.gu === "강남구" && A.costK ? A.costK.v : A.costSize && tot < A.costSize.py * PY ? A.costSize.v : 1 /* 강남 가산과 소형 가산은 겹쳐 쓸 근거가 없어 하나만 */, ex = A.extra || null, inc = opt.income || null;
    if (opt.cost == null) cost *= K;
    /* site.money: true면 이 지역 식을 씀, 글이면 그 이유로 막음, 없으면 예전 규칙 */
    if (site.money != null ? site.money !== true : site.gu !== "강남구") st.push(site.money || "금액 자료가 강남구 것뿐임");
    if (tot >= 3000 * PY) st.push("3,000평 이상은 연면적 단가와 수익률로 따로 계산");
    if (U.mode === "근거 부족" && opt.sale == null) st.push("근거 부족: " + U.why);
    if (U.mode === "식" && opt.sale == null) {
      if (!(site.gj > 0)) st.push("공시지가 없음");
      if (/상업|준주거/.test(site.zone)) wn.push("이 용도지역은 사례가 적어 값이 흔들릴 수 있음");
      if (!st.length) {
        var x = { lg: Math.log(site.gj * site.area / 1e4), lf: Math.log(tot / site.area), ls: Math.log(site.area), a: 0, t: 0, off: id === "T12" ? 1 : 0, jun: /준주거/.test(site.zone) ? 1 : 0, com: /상업/.test(site.zone) ? 1 : 0 };
        errs = M.value.map(function (m) { return est(m, x); }); value = gm(errs);
        var mm = M.value[M.value.length - 1]; if (tot / site.area > mm.farMax || site.area > mm.siteMax) wn.push("사례 범위를 벗어난 땅");
      }
    } else { value = (a + std) / PY * sale / 1e4; /* 단가는 보통 규모의 지하를 포함한 값이라, 주차 때문에 지하가 늘어도 매출은 늘지 않는다 */ if (U.mode === "참고") wn.push("위치 차이를 고치지 않은 단가. 순위 비교에 쓰지 말 것"); }
    if (opt.valueK > 0 && value) value *= opt.valueK;
    if (inc) value = inc.noi / inc.cap;
    var old = site.old || {}, demo = old.area > 0 ? old.area / PY * A.demo.filter(function (d) { return (old.floors || 1) <= d.maxFloor; })[0].v / 1e4 : 0;
    var build = tot / PY * cost / 1e4, soft = build * c("soft"), base = build + soft, loan = base * c("ltvBuild"), ms = inc && ex ? ex.leaseUp.v : 0, mb = c("monthsBuild") / 24 + ms / 12, mt = (c("monthsTotal") + ms) / 12;
    var cut = A.acqTaxCut && A.acqTaxCut.use === id ? A.acqTaxCut.byYear[opt.acqYear || 2027] || 0 : 0;
    var other = { build: build, soft: soft, reserve: build * c("reserve"), interest: loan * c("rateBuild") * mb, fee: loan * c("fee"), newTax: base * c("newTax") * (1 - cut), demo: demo, equity: (base - loan) * c("equity") * mb };
    if (ex) { other.evict = (opt.tenants > 0 ? opt.tenants : 0) * ex.evict.v; other.legal = ex.legal.v; other.lease = inc ? inc.noi / 12 / (1 - inc.opex) * ex.leaseFee.v : 0; }
    var N = Object.keys(other).reduce(function (s, k) { return s + other[k]; }, 0);
    var land = 1 + c("acq") - (cut ? A.acqTaxCut.rate * cut : 0) + c("ltvLand") * (c("rateLand") * mt + c("fee")) + (1 - c("ltvLand")) * c("equity") * mt + (ex ? ex.holdTax.v * ex.holdTax.months / 12 : 0);
    var fee = c("sellFee") + (U.unitSale ? share * c("sellFeeUnit") : 0), price = function (p) { return (value * (1 - fee) / (1 + p) - N) / land; };
    var r = { ok: !st.length, use: U.name, mode: U.mode, far: far, area: { above: a, under: ug, total: tot, cut: ab.cut, floors: ab.floors }, stop: st, warn: wn };
    if (!r.ok) return r;                       /* 막히면 금액 칸 자체를 만들지 않는다 */
    if (share < 1) r.label = U.name + "(근생 " + Math.round((1 - share) * 100) + "% 섞음)";
    if (cut) wn.push("취득세 " + cut * 100 + "% 감면 반영. 약정, 착공, 매도 기한을 지켜야 함");
    r.unit = cost; r.sellCost = value * fee; r.value = value; r.values = errs; r.other = other; r.cost = N; r.land = land; r.target = price(c("profit")); r.limit = price(0);
    if (r.limit <= 0) { r.text = "땅값이 남지 않음"; }
    return r;
  }

  /* 임대 수익 경고. 값을 정하는 데 쓰지 않는다 */
  /* 임대수익률 추계표. 층마다 공공 임대료(isNew면 새 건물 실적)를 쓰고, roll[층]={rent, deposit}(만원/평)이 있으면 그 값을 먼저 쓴다. 이 값은 경고에만 쓰고 매입가는 바꾸지 않는다 */
  function rentRoll(A, r, plate, roll, isNew) {
    var Q = A.rone, left = r.area.above, f = 1, rows = [], m = 0, dep = 0, own = 0; roll = roll || {};
    while (left > 0.01) {
      var x = Math.min(plate, left), pub = (isNew ? Q.newRent.v : f === 1 ? Q.rent["1"] : f === 2 ? Q.rent["2"] : f < 6 ? Q.rent["3"] : Q.rent["6"]) * PY / 10, u = roll[f] || {}, use = u.rent > 0 ? u.rent : pub, d = u.deposit > 0 ? u.deposit : 0;
      rows.push({ floor: f, area: x, pub: pub, rent: use, own: u.rent > 0 }); if (u.rent > 0) own++;
      m += x / PY * use; dep += x / PY * d; left -= x; f++;
    }
    var noi = m * 12 / 1e4 * (1 - Q.vacancy) * (1 - Q.opex); dep = dep / 1e4;
    var y = noi / (r.value - dep), need = (r.value - dep) * Q.yield["오피스 도산대로"], invest = r.target * r.land + r.cost;
    return { rows: rows, noi: noi, deposit: dep, yield: y, onCost: noi / (invest - dep), official: Q.yield["오피스 도산대로"], need: need, avg: m / (r.area.above / PY), needAvg: m / (r.area.above / PY) * need / noi, ownFloors: own,
      text: "완공 뒤 임대 수익률 약 " + (y * 100).toFixed(1) + "% (" + (own === rows.length ? "실제 임대료" : own ? "실제 임대료 " + own + "개 층, 나머지 " + (isNew ? "새 건물 실적" : "공공 임대료") : (isNew ? "새 건물 실적" : "공공 임대료")) + " 기준). 도산대로 오피스 " + (Q.yield["오피스 도산대로"] * 100).toFixed(2) + "%" };
  }

  function market(M, site, anyGu) {
    var far = site.old && site.old.area > 0 ? site.old.area / site.area : null; if (!far || !(site.gj > 0) || (!anyGu && site.gu !== "강남구")) return null;
    var x = { lg: Math.log(site.gj * site.area / 1e4), lf: Math.log(far), t: 0 }, v = M.land.map(function (m) { return est(m, x); }).sort(function (p, q) { return p - q; });
    return { low: v[0], high: v[v.length - 1] };
  }

  /* 화면이 부르는 함수. 인센티브를 확인하지 않았으면 기준 용적률 값이 대표값이고, 허용 용적률 값은 '조건을 채우면'으로만 보인다 */
  function run(A, M, site, id, opt) {
    var base = one(A, M, site, id, site.farBase, opt), up = site.farMax > site.farBase ? one(A, M, site, id, site.farMax, opt) : null, main = up && site.incentiveOk === true ? up : base, mk = market(M, site), v = null;
    if (main.ok && mk) v = main.limit < mk.low ? "시세로 사면 손해" : main.target >= mk.high ? "살 만함" : "협상 필요";
    var rent = main.ok && id === "T12" ? rentRoll(A, main, site.area * site.bcr / 100, opt && opt.rentRoll) : null;
    var rentNew = rent ? rentRoll(A, main, site.area * site.bcr / 100, opt && opt.rentRoll, true) : null;
    return { version: A.version, main: main, rent: rent, rentNew: rentNew, rentText: rent ? "완공 뒤 임대 수익률: 공공 임대료 기준 약 " + (rent.yield * 100).toFixed(1) + "%, 새 건물 실적 기준 약 " + (rentNew.yield * 100).toFixed(1) + "%" : null, base: base, up: up, market: mk, verdict: v };
  }
  root.REcalc2 = { run: run, one: one, market: market, rentRoll: rentRoll, above: above, PY: PY };
})(typeof module !== "undefined" ? module.exports : (this.RE = this.RE || {}));
