/* 땅값 한도 칸. 최적용도와 규모검토가 같이 쓴다. 계산은 hbu-calc.js(REcalc2) 한 곳에서만 한다 */
(function () {
  "use strict";
  var DC = window.DC = window.DC || {}, PY = 3.305785, esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]; }); };
  var n0 = function (x) { return Math.round(x).toLocaleString("ko-KR"); }, e0 = function (x) { return n0(x) + "억"; }, e1 = function (x) { return (Math.round(x * 10) / 10).toLocaleString("ko-KR", { minimumFractionDigits: 1 }) + "억"; };
  /* C 계산기, A 가정, reg 지역 자료, site 땅, o: {id, far, above, under, tenants, cost, equity} */
  DC.feas = function (C, A, reg, site, o) {
    var id = o.id || "T12", s = {}, k; for (k in site) s[k] = site[k]; s.money = true;
    var opt = { equity: o.equity || 0, tenants: o.tenants }; ["above", "under", "cost", "cars"].forEach(function (x) { if (o[x] != null) opt[x] = o[x]; });
    var deal = C.one(A, reg.model, s, id, o.far, opt), q = reg.rone, inc = null;
    if (deal.ok && q && q.rent && q.officeYield && id === "T12") {
      var A2 = { rone: { yield: { "오피스 도산대로": q.officeYield }, rent: q.rent, vacancy: q.vacancy, opex: q.opex, newRent: q.newRent } }, rr = C.rentRoll(A2, deal, site.area * site.bcr / 100, null, !!q.newRent), cap = q.officeYield + A.extra.risk.v;
      var p2 = {}; for (k in opt) p2[k] = opt[k]; p2.income = { noi: rr.noi, cap: cap, opex: q.opex }; inc = C.one(A, reg.model, s, id, o.far, p2); inc.noi = rr.noi; inc.cap = cap; inc.rent = rr.avg;
    }
    return { deal: deal, inc: inc };
  };
  /* 규모검토에서 그린 면적과 임차인 수를 땅별로 기억해 두 화면이 같은 값을 쓴다 */
  var pk = function (addr) { return "rv-plan-" + String(addr || "").trim().split(/\s+/).slice(-2).join(" "); };
  DC.feasPlan = function (addr, v) { try { if (v) localStorage.setItem(pk(addr), JSON.stringify(Object.assign(DC.feasPlan(addr) || {}, v))); var x = JSON.parse(localStorage.getItem(pk(addr)) || "null"); return x && typeof x === "object" ? x : null; } catch (e) { return null; } };
  DC.feasRows = costRows;
  function costRows(r, buy) {
    var x = r.other, L = r.land - 1;
    return [["명도", x.evict], ["공사비", x.build], ["철거", x.demo], ["설계·감리 등", x.soft], ["예비비", x.reserve], ["신축 취득세", x.newTax], ["공사 대출 이자·수수료", x.interest + x.fee + x.equity], ["법무·임대 대행", x.legal + x.lease], ["땅 취득세·중개·대출 이자·보유세", buy * L]];
  }
  DC.feasHtml = function (F, v) {
    var d = F.deal, i = F.inc; if (!d.ok) return "";
    var row = function (t, sub, r) { return '<tr><th scope="row">' + t + "<small>" + sub + "</small></th><td>" + e0(r.target) + '</td><td class="lim">' + e0(r.limit) + "</td></tr>"; };
    var cmp = costRows(d, d.limit), cmi = i ? costRows(i, i.limit) : null;
    var h = '<div class="fs2"><h3>오피스로 지을 때 땅값 한도</h3><p class="fs2-sub">' + esc(v.areaText) + "</p>" +
      '<table class="fs2-t"><thead><tr><th>다 지은 건물 값</th><td>이익 10%</td><td>이익 0%</td></tr></thead><tbody>' + row("거래 사례", "비슷한 신축이 팔린 값 " + e0(d.value), d) +
      (i ? row("임대수익", "순수익 " + e1(i.noi) + " ÷ " + (i.cap * 100).toFixed(2) + "% = " + e0(i.value), i) : "") + "</tbody></table>" +
      '<div class="fs2-in"><label><span>공사비 <small>만원/평</small></span><input type="number" inputmode="numeric" step="10" data-fs="cost" value="' + Math.round(v.cost || d.unit) + '"></label><label><span>임차인 <small>곳</small></span><input type="number" inputmode="numeric" min="0" data-fs="tenants" value="' + (v.tenants == null ? "" : v.tenants) + '" placeholder="모름"></label></div>' +
      '<p class="fs2-note">공사비 기준 1,250만원은 강남 실제 계약 1건으로 정한 잠정값. 조달청 공공 실적은 1,038만원.' + (v.tenants == null ? " <b>임차인 수를 넣으면 명도비가 더해짐.</b>" : "") + "</p>" +
      '<details class="fs2-d"' + (v.open ? " open" : "") + "><summary>비용 내역 보기</summary><table class=\"fs2-c\"><thead><tr><th>억원</th><td>거래 사례</td>" + (i ? "<td>임대수익</td>" : "") + "</tr></thead><tbody>" +
      [["완공 가치", d.value, i && i.value], ["매각 수수료", -d.sellCost, i && -i.sellCost]].concat(cmp.map(function (x, k) { return [x[0], -x[1], cmi && -cmi[k][1]]; })).map(function (x) { return "<tr><th>" + x[0] + "</th><td>" + (Math.round(x[1] * 10) / 10 || 0).toFixed(1) + "</td>" + (i ? "<td>" + (Math.round(x[2] * 10) / 10 || 0).toFixed(1) + "</td>" : "") + "</tr>"; }).join("") +
      '<tr class="sum"><th>남는 돈 = 땅값 한도</th><td>' + d.limit.toFixed(1) + "</td>" + (i ? "<td>" + i.limit.toFixed(1) + "</td>" : "") + "</tr></tbody></table></details></div>";
    return h;
  };
})();
