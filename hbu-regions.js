/* 알이뷰 REview · 최적용도 권역 엔진. 화면을 읽지 않는 순수 함수.
 * 지역 자료(data/hbu_regions_v15.json)를 읽어 "이 지역에서 무엇까지 보여도 되는지"를 정한다.
 * A 식 / B 공시지가 배수 참고 / C 토지 평당가 요약 / D 근거 부족. C·D에서는 매입가를 만들지 않는다. */
(function (root) {
  "use strict";
  // 숫자 기준은 여기 한 곳에만 둔다
  var GATE = { aN: 100, aGj: 0.8, aMape: 20, bN: 20, bGj: 0.5, cN: 10, minNew: 10, band: 0.2, lg: [0.5, 1.2] };
  var RANK = { A: 0, B: 1, C: 2, D: 3 };

  /* 자료 건수·오차로 등급을 다시 매긴다. 파일에 적힌 등급이 더 높아도 낮은 쪽을 쓴다 */
  function gradeOf(s) {
    s = s || {};
    if (s.n >= GATE.aN && s.gjShare >= GATE.aGj && s.mape > 0 && s.mape < GATE.aMape) return "A";
    if (s.n >= GATE.bN && s.gjShare >= GATE.bGj) return "B";
    if (s.n >= GATE.cN) return "C";
    return "D";
  }
  function sane(m) { return !!m && m.coef && m.coef.lg >= GATE.lg[0] && m.coef.lg <= GATE.lg[1]; }

  /* 지역에서 보여도 되는 것. land: formula|multiple|ppp|none, value: point|range|none */
  function plan(R) {
    if (!R) return { grade: "D", land: "none", value: "none", why: ["이 지역 자료가 없음"] };
    var calc = gradeOf(R.stats), g = RANK[R.grade] > RANK[calc] ? R.grade : calc, why = [], land = "none", value = "none";
    if (R.grade && R.grade !== g) why.push("파일에는 " + R.grade + "등급이지만 건수·오차로 다시 매기면 " + g + "등급");
    var mul = R.gjMultiple && R.gjMultiple.p50 > 0, ppp = R.landPpp && R.landPpp.p50 > 0, M = R.model;
    if (g === "A") {
      var okV = M && M.value && M.value.length && M.value.every(sane), okL = M && M.land && M.land.length && M.land.every(sane), nw = (R.stats && R.stats.nNew) || 0;
      if (okL) land = "formula"; else { land = mul ? "multiple" : ppp ? "ppp" : "none"; why.push("오래된 건물 거래가 적거나 식이 공시지가를 잘 따르지 못해, 땅 시세는 공시지가 배수로 봄"); }
      if (!okV) why.push("완공가치 식을 믿기 어려워 매입가를 내지 않음");
      else if (nw >= GATE.minNew) value = "point";
      else { value = "range"; why.push("새로 지은 큰 건물 거래가 " + nw + "건뿐이라 매입가는 범위로만 보임"); }
    } else if (g === "B") { land = mul ? "multiple" : ppp ? "ppp" : "none"; why.push("거래는 있지만 식의 오차가 크거나 거래가 적어 매입가는 내지 않음"); }
    else if (g === "C") { land = ppp ? "ppp" : "none"; why.push(R.stats.n >= GATE.bN ? "거래는 " + R.stats.n + "건 있지만 공시지가가 붙은 자료가 부족해 토지 평당가 요약만 보임" : "거래가 적어 토지 평당가 요약만 보임"); }
    else why.push("거래가 10건 미만이라 금액을 내지 않음");
    return { grade: g, land: land, value: value, band: R.valueBand > 0 ? R.valueBand : GATE.band, why: why };
  }

  /* PNU 앞 5자리 → 지역 코드. 경기도의 구는 시로 묶인 자료가 있으면 시를 쓴다 */
  function codeOf(D, pnu) {
    var c = String(pnu || "").slice(0, 5), city = c.slice(0, 4) + "0";
    return D.regions[c] ? c : c.charAt(0) === "4" && D.regions[city] ? city : null;
  }

  var OUT = /녹지|관리지역|농림|자연환경/;     // 이 자료(상업·업무용 건물 거래)로 볼 수 없는 땅
  var OUT_WHY = "녹지·관리지역 땅은 도시 건물 거래와 섞으면 값이 틀어져 금액을 내지 않음";
  /* 강남구 밖에서는 거래된 땅보다 큰 땅에 식을 늘려 쓰지 않는다. 강남구는 v14.3대로 경고만 한다 */
  function tooBig(P, R, s) { var m = R && R.model && R.model.value; return P.value === "range" && m && m.length && s.area > Math.max.apply(null, m.map(function (x) { return x.siteMax || 1e9; })) ? "이 지역 식에 쓴 가장 큰 땅(" + Math.round(m[0].siteMax) + "㎡)보다 커서 식을 쓰지 않음" : ""; }
  /* 땅 시세. 금액은 억원, 평당가는 만원 */
  function land(C, P, R, s) {
    var none = function (t) { return { kind: "none", text: t }; };
    if (P.land === "ppp") return { kind: "ppp", low: R.landPpp.p25, mid: R.landPpp.p50, high: R.landPpp.p75, n: R.landPpp.n };
    if (OUT.test(s.zone || "")) return none(OUT_WHY);
    if (P.land === "none") return none("근거 부족");
    if (!(s.area > 0) || !(s.gj > 0)) return none("대지면적과 공시지가를 넣으면 계산됨");
    var tot = s.area * s.gj / 1e8, q = R.gjMultiple, mul = q ? { kind: "multiple", low: tot * q.p25, high: tot * q.p75, mid: tot * q.p50, n: q.n } : null;
    var big = tooBig(P, R, s); if (big && mul) { mul.note = big; return mul; }
    if (P.land === "formula") {
      var m = C.market(R.model, s, true);
      if (m) {
        if (R.model.land.length < 2) { var e = R.model.land[0].err / 100; m = { low: m.low / (1 + e), high: m.high * (1 + e) }; }
        var r = { kind: "formula", low: m.low, high: m.high, n: R.model.land[0].n };
        if (mul && ((m.low + m.high) / 2 > mul.high * 1.3 || (m.low + m.high) / 2 < mul.low / 1.3)) {
          var t = "식(" + Math.round(m.low) + "~" + Math.round(m.high) + "억)과 공시지가 배수(" + Math.round(mul.low) + "~" + Math.round(mul.high) + "억)의 차이가 큼";
          if (!R.baseCase) return none(t + ". 어느 쪽도 믿기 어려워 금액을 내지 않음"); r.warn = t;
        }
        return r;
      }
      if (mul) { mul.note = "기존 건물 연면적이 없어 공시지가 배수로 봄"; return mul; }
    }
    return mul || none("근거 부족");
  }

  /* 한 용도. 범위로만 보일 지역은 target/limit 대신 lowHigh를 채우고 한 숫자는 지운다 */
  function one(C, A, P, R, s, id, far, opt) {
    var o = {}, k; for (k in opt || {}) o[k] = opt[k];
    var U = A.uses[id], home = !!(R && R.baseCase), site = {}; for (k in s) site[k] = s[k];
    site.money = P.value === "none" ? P.grade + "등급: " + P.why[P.why.length - 1] : true;
    if (OUT.test(s.zone || "")) site.money = OUT_WHY;
    if (site.money === true && tooBig(P, R, s)) site.money = tooBig(P, R, s);
    if (site.money === true && P.value === "range") { var L = land(C, P, R, s); if (L.kind === "none") site.money = L.text; }
    if (U && !home && U.mode !== "식") {          // 강남구 단가를 다른 지역에 쓰지 않는다
      var own = R && R.sale && R.sale[id], mix = U.resCap && far > U.resCap;
      if (own && own.v > 0 && !(mix && !(R.sale.T13 && R.sale.T13.v > 0))) { o.sale = own.v; if (mix) o.saleG = R.sale.T13.v; }
      else if (site.money === true) site.money = "이 지역의 매각 단가 자료가 없음";
    }
    var M = R && R.model && R.model.value ? R.model : { value: [], land: [] }, r = C.one(A, M, site, id, far, o);
    if (!r.ok || P.value !== "range") return r;
    var run = function (x) { var q = {}; for (k in o) q[k] = o[k]; q.valueK = x; return C.one(A, M, site, id, far, q); }, a = run(1 / (1 + P.band)), b = run(1 + P.band);
    r.range = { target: [a.target, b.target], limit: [a.limit, b.limit], value: [a.value, b.value], band: P.band };
    delete r.target; delete r.limit; delete r.text;
    if (b.limit <= 0) r.text = "땅값이 남지 않음";
    return r;
  }

  /* 용도지역 상한. 서울은 조례, 그 밖은 시행령 상한(조례는 더 낮을 수 있음). 자료에 조례 값이 있으면 그것을 쓴다 */
  var SEOUL = { "제1종전용주거지역": [50, 100], "제2종전용주거지역": [40, 120], "제1종일반주거지역": [60, 150], "제2종일반주거지역": [60, 200], "제3종일반주거지역": [50, 250], "준주거지역": [60, 400], "중심상업지역": [60, 1000], "일반상업지역": [60, 800], "근린상업지역": [60, 600], "유통상업지역": [60, 600], "전용공업지역": [60, 200], "일반공업지역": [60, 200], "준공업지역": [60, 400], "보전녹지지역": [20, 50], "생산녹지지역": [20, 50], "자연녹지지역": [20, 50] };
  var LAW = { "제1종전용주거지역": [50, 100], "제2종전용주거지역": [50, 150], "제1종일반주거지역": [60, 200], "제2종일반주거지역": [60, 250], "제3종일반주거지역": [50, 300], "준주거지역": [70, 500], "중심상업지역": [90, 1500], "일반상업지역": [80, 1300], "근린상업지역": [70, 900], "유통상업지역": [80, 1100], "전용공업지역": [70, 300], "일반공업지역": [70, 350], "준공업지역": [70, 400], "보전녹지지역": [20, 80], "생산녹지지역": [20, 100], "자연녹지지역": [20, 100], "계획관리지역": [40, 100] };
  function zoneName(z) {
    z = String(z || "").replace(/\s/g, ""); if (LAW[z]) return z;
    return Object.keys(LAW).filter(function (k) { return k === z + "지역" || k === z.replace(/(\d)종/, "제$1종") + "지역" || z.indexOf(k) >= 0; })[0] || "";
  }
  function limits(code, R, zone) {
    var z = zoneName(zone), own = R && R.zones && R.zones[z], v = own ? [own.bcr, own.far] : String(code).slice(0, 2) === "11" ? SEOUL[z] || LAW[z] : LAW[z];
    return v ? { bcr: v[0], far: v[1], src: own ? own.src || "지자체 조례" : String(code).slice(0, 2) === "11" ? "서울시 도시계획 조례" : "국토계획법 시행령 상한. 이 지역 조례는 더 낮을 수 있음", note: own && own.note || "", sure: !!own || String(code).slice(0, 2) === "11" } : null;
  }

  /* 용도지역에서 바로 막히는 용도(서울 조례 기준). 나머지는 화면에서 '확인 필요'로 둔다 */
  function blocked(code, zone) {
    var z = zoneName(zone), b = {}, put = function (ids, t) { ids.forEach(function (i) { b[i[0]] = i[1] + ": " + t; }); };
    if (String(code).slice(0, 2) !== "11" || !z) return b;
    var office = [["T12", "오피스"]], ot = [["T11", "오피스텔"]], inn = [["T09", "일반숙박"], ["T10", "생활숙박"]], sale = [["T14", "판매시설"]];
    if (/전용주거|제1종일반/.test(z)) { put(office, z + "에서는 업무시설을 지을 수 없음"); put(sale, z + "에서 막힘"); }
    if (/전용주거|제2종일반/.test(z)) put(ot, z + "에서 막힘");
    if (/주거지역/.test(z)) put(inn, z + "에서 막힘");
    if (/녹지/.test(z)) { put(office.concat(ot, inn, sale), z + "에서 막힘"); }
    return b;
  }

  /* 파일 검사. 틀린 곳을 글로 돌려준다 */
  function check(D) {
    var e = [], rs = D && D.regions; if (!rs) return ["regions가 없음"];
    Object.keys(rs).forEach(function (c) {
      var r = rs[c], t = c + " " + (r.name || ""), q = function (o, n) { if (o && !(o.p25 > 0 && o.p25 <= o.p50 && o.p50 <= o.p75)) e.push(t + ": " + n + " 순서가 틀림"); };
      if (!/^\d{5}$/.test(c)) e.push(t + ": 코드는 숫자 5자리");
      if (!r.name || !r.sido) e.push(t + ": name·sido가 필요함");
      if (!r.stats || !(r.stats.n >= 0) || !(r.stats.gjShare >= 0 && r.stats.gjShare <= 1)) e.push(t + ": stats.n과 stats.gjShare(0~1)가 필요함");
      if (r.stats && r.stats.mape != null && !(r.stats.mape > 1)) e.push(t + ": mape는 % 단위(17.3)로 적음");
      if (r.grade && r.stats && r.grade !== gradeOf(r.stats)) e.push(t + ": 등급 " + r.grade + "가 기준과 다름(" + gradeOf(r.stats) + ")");
      q(r.gjMultiple, "gjMultiple"); q(r.landPpp, "landPpp");
      if (r.model) (r.model.value || []).concat(r.model.land || []).forEach(function (m) { if (!m.coef || !isFinite(m.coef.c) || !isFinite(m.coef.lg) || !(m.err > 0)) e.push(t + ": 식 '" + m.name + "'에 coef.c, coef.lg, err가 필요함"); });
      if (r.rone) { var ys = (r.rone.shops || []).map(function (x) { return x[1]; }); if (r.rone.officeYield != null) ys.push(r.rone.officeYield); if (!ys.length || ys.some(function (y) { return !(y > 0 && y < 0.2); })) e.push(t + ": rone 수익률은 소수(0.0236)로 적고, 오피스나 상가 가운데 하나는 있어야 함"); }
    });
    return e;
  }
  root.REregion = { GATE: GATE, gradeOf: gradeOf, plan: plan, codeOf: codeOf, land: land, one: one, limits: limits, zoneName: zoneName, blocked: blocked, check: check, ZONES: Object.keys(LAW) };
})(typeof module !== "undefined" ? module.exports : (this.RE = this.RE || {}));
