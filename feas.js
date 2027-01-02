/* 땅값 한도 칸. 최적용도와 규모검토가 같이 쓴다. 계산은 hbu-calc.js·hbu-regions.js 한 곳에서만 하고, 여기서는 완공 가치를 거래 사례와 임대수익 두 가지로 넣어 보여 준다.
 * 시험: node test/test_feas.js */
(function () {
  "use strict";
  var DC = window.DC = window.DC || {}, PY = 3.305785;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var n0 = function (x) { return Math.round(x).toLocaleString("ko-KR"); }, n1 = function (x) { return (Math.round(x * 10) / 10 || 0).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }, e0 = function (x) { return n0(x) + "억"; };
  /* 화면에서 바꿀 수 있는 가정: [이름, 글, 단위, 곱] */
  var OVER = [["acq", "땅 취득세·중개", "%", 100], ["ltvLand", "땅 대출 비율", "%", 100], ["rateLand", "땅 대출금리", "%", 100], ["ltvBuild", "공사 대출 비율", "%", 100], ["rateBuild", "공사 대출금리", "%", 100], ["monthsTotal", "전체 사업기간", "개월", 1], ["soft", "설계·감리 등", "%", 100], ["newTax", "신축 취득세", "%", 100], ["reserve", "예비비", "%", 100], ["sellFee", "매각 수수료", "%", 100]];

  /* 땅별로 기억하는 것: 규모검토에서 그린 용도·면적, 직접 고친 가정. 이 기기에만 저장된다 */
  var mem = {}, pk = function (addr) { return "rv-plan-" + String(addr || "").trim().split(/\s+/).slice(-2).join(" "); };
  DC.feasPlan = function (addr, v) {
    var k = pk(addr), x = null; try { x = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { x = mem[k] || null; }
    if (!x || typeof x !== "object" || Array.isArray(x)) x = mem[k] || null;
    if (v) { x = Object.assign({}, x, v); mem[k] = x; try { localStorage.setItem(k, JSON.stringify(x)); } catch (e) { /* 저장이 막혀도 이 화면에서는 쓴다 */ } }
    return x;
  };
  /* 기억한 것을 계산기에 넣을 모양으로 */
  DC.feasOpt = function (P, id, drawn, opt) {
    P = P || {}; var o = Object.assign({}, opt), ok = function (x) { return typeof x === "number" && isFinite(x) && x >= 0; };
    if (drawn && P.above > 0) { o.above = P.above; if (ok(P.under)) o.under = P.under; }
    if (ok(P.tenants)) o.tenants = P.tenants;
    if (P["cost_" + id] > 0) o.cost = P["cost_" + id];
    OVER.forEach(function (x) { if (ok((P.over || {})[x[0]])) o[x[0]] = P.over[x[0]]; });
    return o;
  };
  /* e: {C, G, A, plan, reg} */
  DC.feas = function (e, site, id, far, opt) {
    var c = function (k) { return opt[k] != null ? opt[k] : e.A.common[k].v; }, ex = e.A.extra, deal = e.G.one(e.C, e.A, e.plan, e.reg, site, id, far, opt), q = e.reg && e.reg.rone, F = { id: id, opt: opt, A: e.A, gu: site.gu, deal: deal, inc: null };
    F.acq = c("acq"); F.ltvLand = c("ltvLand"); F.ltvBuild = c("ltvBuild"); F.sellFee = c("sellFee"); F.landFin = deal.ok ? deal.land - 1 - F.acq - ex.holdTax.v * ex.holdTax.months / 12 : 0;
    if (!deal.ok) return F;
    F.baseUnit = opt.cost != null ? e.G.one(e.C, e.A, e.plan, e.reg, site, id, far, Object.assign({}, opt, { cost: null })).unit : deal.unit; F.sellFee = deal.sellCost / deal.value; F.ownCost = opt.cost != null;
    if (id !== "T12") F.noInc = "오피스만 계산함";
    else if (!q || !q.rent || !(q.officeYield > 0)) F.noInc = "이 지역 층별 임대료 자료가 아직 없음";
    else {
      var A2 = { rone: { yield: { "오피스 도산대로": q.officeYield }, rent: q.rent, vacancy: q.vacancy, opex: q.opex, newRent: q.newRent } }, rr = e.C.rentRoll(A2, deal, site.area * site.bcr / 100, null, !!q.newRent), s = {}, k; for (k in site) s[k] = site[k]; s.money = true;
      F.cap = q.officeYield + ex.risk.v; F.noi = rr.noi; F.isNew = !!q.newRent; F.inc = e.C.one(e.A, e.reg.model, s, id, far, Object.assign({}, opt, { income: { noi: rr.noi, cap: F.cap, opex: q.opex } }));
      if (!F.inc.ok || !(F.inc.value > 0)) { F.inc = null; F.noInc = "계산하지 못함"; }
    }
    return F;
  };
  var mid = function (r) { return (r.value - r.sellCost - r.cost) / r.land; };
  var txt = function (r, k) { var a = r.range ? r.range[k] : [r[k]]; return a[a.length - 1] <= 0 ? "남지 않음" : a.map(function (x) { return n0(x); }).join("~") + "억"; };
  DC.feasLimit = function (r) { return txt(r, "limit"); };
  /* 비용 줄: [항목, 억원, 근거]. 총사업비 = 매입가 + 이 줄들의 합 */
  DC.feasRows = function (F, r, buy) {
    var x = r.other, t = F.opt.tenants;
    return [["땅 취득세·중개", buy * F.acq, "매입가 × " + n1(F.acq * 100) + "%"], ["땅 대출 이자·보유세", buy * (r.land - 1 - F.acq), "대출 " + n0(F.ltvLand * 100) + "%"], ["명도", x.evict, t > 0 ? n0(t) + "곳 × " + F.A.extra.evict.v + "억" : "임차인 수 미입력"], ["공사비", x.build, n0(r.area.total / PY) + "평 × " + n0(r.unit) + "만원"], ["철거", x.demo, x.demo ? "기존 건물 연면적 기준" : "기존 건물 없음"], ["설계·감리 등", x.soft, "공사비 대비"], ["예비비", x.reserve, "공사비 대비"], ["신축 취득세", x.newTax, "공사비와 설계비 대비"], ["공사 대출 이자·수수료", x.interest + x.fee + x.equity, "대출 " + n0(F.ltvBuild * 100) + "%"], ["법무·임대 대행", x.legal + x.lease, ""]];
  };
  /* 보고서에 적는 가정: [이름, 값, 바꿨는지] */
  DC.feasAssume = function (F) {
    return [["공사비 단가", n0(F.deal.unit) + "만원/평 · " + n0(F.deal.area.total / PY) + "평", F.ownCost]].concat(OVER.map(function (x) { var v = F.opt[x[0]], own = v != null; return [x[1], n1((own ? v : F.A.common[x[0]].v) * x[3]) + x[2], own && v !== F.A.common[x[0]].v]; }));
  };
  DC.feasHtml = function (F, v) {
    var d = F.deal, i = F.inc, t = F.opt.tenants, a = d.area, k = F.A.costK, gn = F.gu === "강남구" && k;
    var row = function (h, sub, r) { return '<tr><th scope="row">' + h + "<small>" + sub + "</small></th><td>" + txt(r, "target") + '</td><td class="lim">' + txt(r, "limit") + "</td></tr>"; };
    var fld = function (key, name, unit, val, ph) { return "<label><span>" + name + " <small>" + unit + '</small></span><input type="number" inputmode="decimal" min="0" step="any" data-fs="' + key + '" value="' + val + '"' + (ph ? ' placeholder="' + ph + '"' : "") + "></label>"; };
    var rd = DC.feasRows(F, d, mid(d)), ri = i ? DC.feasRows(F, i, mid(i)) : null, lines = [["완공 가치", d.value, i && i.value], ["매각 수수료", -d.sellCost, i && -i.sellCost]].concat(rd.map(function (x, n) { return [x[0], -x[1], ri && -ri[n][1]]; }));
    return '<div class="fs2' + (d.range ? " rng" : "") + '"><h3>' + esc(d.use) + "로 지을 때 땅값 한도</h3>" +
      '<p class="fs2-sub">' + esc(v.from) + " " + n0(a.total / PY) + "평 (지상 " + n0(a.above / PY) + ", 지하 " + n0(a.under / PY) + ")</p>" +
      '<table class="fs2-t"><thead><tr><th>다 지은 건물 값</th><td>이익 10%</td><td>이익 0%</td></tr></thead><tbody>' + row("거래 사례", "비슷한 신축이 팔린 값 " + (d.range ? d.range.value.map(n0).join("~") + "억" : e0(d.value)), d) +
      (i ? row("임대수익", "순수익 " + n1(F.noi) + "억 ÷ " + (F.cap * 100).toFixed(2) + "% = " + e0(i.value), i) : "") + "</tbody></table>" +
      (i ? "" : '<p class="fs2-note">임대수익으로 본 값: ' + esc(F.noInc) + "</p>") +
      '<div class="fs2-in">' + fld("cost", "공사비", "만원/평", Math.round(d.unit)) + fld("tenants", "임차인", "곳", t == null ? "" : t, "모름") + "</div>" +
      '<p class="fs2-note">' + (F.ownCost ? "공사비는 직접 넣은 값. 기준은 " + n0(F.baseUnit) + "만원. 비우면 기준으로 돌아감." : gn ? "공사비는 조달청 공공 실적에 강남 가산 " + n0((k.v - 1) * 100) + "%를 더한 잠정값(강남 실제 계약 1건)." : "공사비는 조달청 공공 실적 기준" + (F.A.costSize && a.total < F.A.costSize.py * PY ? "에 1,000평 미만 가산 " + n0((F.A.costSize.v - 1) * 100) + "%를 더한 값." : ".")) + (t == null ? " <b>임차인 수를 넣으면 명도비가 더해짐.</b>" : "") + "</p>" +
      '<details class="fs2-d" data-k="cost"' + (v.open.cost ? " open" : "") + "><summary>비용 내역 보기</summary><table class=\"fs2-c\"><thead><tr><th>억원</th><td>거래 사례</td>" + (i ? "<td>임대수익</td>" : "") + "</tr></thead><tbody>" + lines.map(function (x) { return "<tr><th>" + x[0] + "</th><td>" + n1(x[1]) + "</td>" + (i ? "<td>" + n1(x[2]) + "</td>" : "") + "</tr>"; }).join("") +
      '<tr class="sum"><th>남는 돈 = 땅값 한도' + (d.range ? "(가운데)" : "") + "</th><td>" + n1(mid(d)) + "</td>" + (i ? "<td>" + n1(mid(i)) + "</td>" : "") + "</tr></tbody></table></details>" +
      '<details class="fs2-d" data-k="set"' + (v.open.set ? " open" : "") + "><summary>대출·세금·기간 바꾸기" + (OVER.some(function (x) { return F.opt[x[0]] != null; }) ? ' <em>바꾼 값 있음</em>' : "") + '</summary><div class="fs2-in">' + OVER.map(function (x) { var o = F.opt[x[0]]; return fld(x[0], x[1], x[2], +((o != null ? o : F.A.common[x[0]].v) * x[3]).toFixed(3)); }).join("") + '</div><button type="button" class="dc-btn" data-fs-reset>기준값으로</button></details></div>';
  };
  /* 그리고, 고치면 기억한 뒤 다시 그린다 */
  DC.feasDraw = function (box, F, v, again) {
    if (!box) return; if (!F || !F.deal.ok) { box.innerHTML = ""; return; }
    box.innerHTML = DC.feasHtml(F, v);
    DC.$$("[data-fs]", box).forEach(function (i) {
      i.addEventListener("change", function () {
        var k = i.getAttribute("data-fs"), x = i.value === "" ? null : +i.value, w = {}; if (x != null && !(x >= 0 && isFinite(x))) x = null;
        if (k === "tenants") w.tenants = x == null ? null : Math.round(x);
        else if (k === "cost") w["cost_" + F.id] = x > 0 && Math.round(x) !== Math.round(F.baseUnit) ? x : null;
        else { var m = OVER.filter(function (y) { return y[0] === k; })[0], ov = Object.assign({}, (DC.feasPlan(v.addr) || {}).over); if (x == null || Math.abs(x / m[3] - F.A.common[k].v) < 1e-9) delete ov[k]; else ov[k] = x / m[3]; w.over = ov; }
        DC.feasPlan(v.addr, w); again();
      });
    });
    DC.$$("details[data-k]", box).forEach(function (t) { t.addEventListener("toggle", function () { v.open[t.getAttribute("data-k")] = t.open; }); });
    var r = box.querySelector("[data-fs-reset]"); if (r) r.addEventListener("click", function () { var w = { over: {}, tenants: null }; w["cost_" + F.id] = null; DC.feasPlan(v.addr, w); again(); });
  };
})();
