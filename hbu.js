/* 알이뷰 REview · 최적용도 (HBU 30종) — 화면 로직
 * 계산은 hbu-calc.js(v14.3 계산식 그대로)의 REcalc2 만 쓴다. 화면은 값을 읽어 보여 줄 뿐이다. */
(function () {
  "use strict";
  var DOC = document;
  var D = null, R = null, A = null, M = null, S0 = null;
  var el = function (id) { return DOC.getElementById(id); };
  var esc = function (s) { return (window.DC && DC.esc) ? DC.esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var PY = 3.305785;

  // 기준값(청담동 46-20 · v14.3). 시뮬레이터에서 바꾸면 state 에만 반영한다.
  var BASE = { far: 400, eq: 0, area: 866.6, gj: 33640000, cars: null };
  var state = { far: 400, eq: 0, area: 866.6, gj: 33640000, cars: null, status: "all", group: "all", q: "" };
  var lastFocus = null;
  var pending = 0;

  // ---------- 숫자 표기 ----------
  function money(x) {
    if (x == null || !isFinite(x)) return "—";
    var r = Math.round(x);
    return (r < 0 ? "-" : "") + Math.abs(r).toLocaleString("ko-KR") + "억";
  }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + "%"; }
  function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, ""); }
  function fmtInt(n) { return Number(n).toLocaleString("ko-KR"); }

  // ---------- 계산 ----------
  function siteNow() {
    return {
      gu: S0.gu, zone: S0.zone, area: state.area, bcr: S0.bcr,
      farBase: S0.farBase, farMax: S0.farMax, height: S0.height, gj: state.gj, old: S0.old
    };
  }
  function optNow() {
    var o = { equity: state.eq / 100 };
    if (state.cars != null && state.cars > 0) o.cars = state.cars;
    return o;
  }
  function calc(id, far) { return R.one(A, M, siteNow(), id, far, optNow()); }
  function marketNow() { return R.market(M, siteNow()); }
  function verdictOf(r) {
    var mk = marketNow();
    if (!r || !r.ok || !mk) return null;
    if (r.limit < mk.low) return { text: "시세로 사면 손해", cls: "neg" };
    if (r.target >= mk.high) return { text: "살 만함", cls: "ok" };
    return { text: "협상 필요", cls: "" };
  }

  // ---------- 상단 요약 ----------
  function renderSummary() {
    var mk = marketNow();
    var o = optNow();

    el("hb-eq-chip").textContent = "자기 돈 이자 " + state.eq + "%";
    el("hb-site-line").textContent =
      S0.zone + "(청담지구 C1) · 대지 " + state.area.toLocaleString("ko-KR") + "㎡ · 공시지가 " + fmtInt(state.gj) + "원/㎡" +
      " · 건폐율 " + S0.bcr + "% · 높이 " + S0.height + "m" + (state.cars > 0 ? " · 주차 " + state.cars + "대" : "");

    [400, 440].forEach(function (f) {
      var b = DOC.querySelector('.hb-seg button[data-far="' + f + '"]');
      if (b) { b.classList.toggle("on", state.far === f); b.setAttribute("aria-pressed", state.far === f ? "true" : "false"); }
    });
    [0, 6].forEach(function (v) {
      var b = DOC.querySelector('.hb-seg button[data-eq="' + v + '"]');
      if (b) { b.classList.toggle("on", state.eq === v); b.setAttribute("aria-pressed", state.eq === v ? "true" : "false"); }
    });

    var farOther = state.far === 440 ? 400 : 440;
    var ids = [["T12", "hb-k12"], ["T13", "hb-k13"], ["T04", "hb-k04"]];
    var rMain = {};
    ids.forEach(function (pair) {
      var id = pair[0], p = pair[1];
      var m = calc(id, state.far), ot = calc(id, farOther);
      rMain[id] = m;
      var vEl = el(p + "-v"), sEl = el(p + "-s");
      if (!m.ok) {
        var reason = (m.stop && m.stop[0]) ? m.stop[0] : "계산하지 않음";
        vEl.textContent = "계산 불가";
        vEl.classList.add("neg");
        sEl.textContent = reason;
        return;
      }
      vEl.classList.remove("neg");
      if (m.text) {
        vEl.textContent = m.text;
        vEl.classList.add("neg");
      } else {
        vEl.textContent = money(m.target);
      }
      var bits = [];
      if (m.text) bits.push("목표 " + money(m.target));
      bits.push("한계 " + money(m.limit));
      if (ot.ok) bits.push(farOther + "% " + money(ot.target));
      if (id === "T04" && mk && m.limit < mk.low) bits.push("땅 시세 대비 성립 안 됨");
      sEl.textContent = bits.join(" · ");
    });

    // 임대 수익률 두 값
    var t12 = rMain.T12;
    var pub = null, nw = null;
    if (t12 && t12.ok) {
      var plate = state.area * S0.bcr / 100;
      try {
        pub = R.rentRoll(A, t12, plate, null, false);
        nw = R.rentRoll(A, t12, plate, null, true);
      } catch (e) { pub = null; nw = null; }
    }
    if (pub && nw) {
      el("hb-rent-pub").textContent = pct(pub.yield, 1);
      el("hb-rent-new").textContent = pct(nw.yield, 1);
      var maxY = Math.max(pub.yield, nw.yield, 0.03);
      el("hb-rent-pub-bar").style.width = Math.min(100, pub.yield / maxY * 100).toFixed(1) + "%";
      el("hb-rent-new-bar").style.width = Math.min(100, nw.yield / maxY * 100).toFixed(1) + "%";
    } else {
      el("hb-rent-pub").textContent = "—";
      el("hb-rent-new").textContent = "—";
    }

    // 판정 (오피스 기준)
    var vEl = el("hb-verdict");
    var v = verdictOf(t12);
    if (v && mk) {
      vEl.className = "hb-verdict" + (v.cls ? " " + v.cls : "");
      vEl.textContent = "땅 시세 " + money(mk.low) + "~" + money(mk.high) + " → 오피스 목표 " + money(t12.target) +
        " · 한계 " + money(t12.limit) + " → " + v.text + ". " +
        (state.eq === 6 ? "자기 돈 이자 6%를 켜면 한계가 시세 아래로 내려갑니다." : "자기 돈 이자 0% 기준입니다.");
    } else {
      vEl.className = "hb-verdict";
      vEl.textContent = "현재 입력값으로는 땅 시세·판정을 계산하지 못했습니다.";
    }
    el("hb-changed").hidden = !isChanged();
  }

  function isChanged() {
    return state.area !== BASE.area || state.gj !== BASE.gj || state.cars !== BASE.cars || state.far !== BASE.far || state.eq !== BASE.eq;
  }

  // ---------- 30종 카드 ----------
  function stateLabel(t) { return D.meta.statusLabel[t.status] || t.status; }
  function cardBadges(t, main, rOther) {
    var out = '<span class="hb-badge ' + t.status + '">' + esc(stateLabel(t)) + "</span>";
    var warns = ((main && main.warn) || []).concat((rOther && rOther.warn) || []);
    var joined = warns.join(" ");
    if (t.noAmount) out += '<span class="hb-badge warn">금액 미표시</span>';
    if (/위치 차이를 고치지 않은/.test(joined)) out += '<span class="hb-badge warn">위치 미반영 단가</span>';
    if (/사례가 적어/.test(joined)) out += '<span class="hb-badge warn">사례 적음</span>';
    if (/취득세/.test(joined)) out += '<span class="hb-badge good">취득세 70% 감면</span>';
    if (main && main.ok && main.area && main.area.cut === "높이") out += '<span class="hb-badge warn">높이 제한</span>';
    if (t.status === "ref" && t.id === "T04") {
      var mk = marketNow();
      if (mk && main && main.ok && main.limit < mk.low) out += '<span class="hb-badge blocked">시세 대비 성립 안 됨</span>';
    }
    if (t.zoning && t.zoning.verdict === "조건부") out += '<span class="hb-badge warn">준주거 조건부</span>';
    if (t.zoning && t.zoning.verdict === "불가" && t.status !== "blocked") out += '<span class="hb-badge blocked">준주거 불가</span>';
    return out;
  }

  function cardHtml(t) {
    var r4 = calc(t.id, 400), r44 = calc(t.id, 440);
    var main = state.far === 440 ? r44 : r4;
    var other = state.far === 440 ? r4 : r44;
    var otherFar = state.far === 440 ? 400 : 440;
    var h = '<button type="button" class="hb-item" data-id="' + t.id + '">';
    h += '<div class="hb-item-top"><div class="hb-item-name"><b>' + esc(t.name) + "</b><small>" + esc(t.id) + " · " + esc(t.groupLabel) + " · " + esc(t.category) + "</small></div>";
    h += '<div class="hb-badges hb-item-badges">' + cardBadges(t, main, other) + "</div></div>";

    if (t.status === "blocked") {
      h += '<div class="hb-item-main neg">법에서 막힘 — ' + esc(t.blockedUse || t.name) + "</div>";
      h += '<div class="hb-item-sub">' + esc(t.blockedReason) + "</div>";
    } else if (t.noAmount) {
      h += '<div class="hb-item-main note">' + esc(t.noAmountNote) + "</div>";
      h += '<div class="hb-item-sub">완공가치는 수전 MW, 공사비는 IT Load MW 기준이라 기준이 달라 금액을 표시하지 않습니다.</div>';
    } else if (!main.ok) {
      var reason = (main.stop && main.stop[0]) ? main.stop[0].replace(/^근거 부족:\s*/, "") : "계산하지 않음";
      h += '<div class="hb-item-main neg">금액 산출 안 함</div>';
      h += '<div class="hb-item-sub">근거 부족: ' + esc(reason) + "</div>";
    } else if (main.text) {
      h += '<div class="hb-item-main neg">' + esc(main.text) + "<small>목표 " + money(main.target) + " · 한계 " + money(main.limit) + "</small></div>";
    } else {
      h += '<div class="hb-item-main">목표 ' + money(main.target) + " · 한계 " + money(main.limit) +
        "<small>" + otherFar + "% " + money(other.target) + "</small></div>";
      var bits = ["완공가치 " + money(main.value), "총연면적 " + fmtInt(Math.round(main.area.total / PY)) + "평", "지상 " + main.area.floors + "층"];
      if (main.area.cut === "높이") bits.push("높이 제한");
      if (main.label && main.label !== main.use) bits.push(main.label);
      h += '<div class="hb-item-sub">' + esc(bits.join(" · ")) + "</div>";
    }
    h += '<div class="hb-item-hint">' + esc(t.hint) + "</div>";
    h += '<div class="hb-item-checks">' + (t.checks || []).map(function (c) { return '<span class="hb-tag">' + esc(c) + "</span>"; }).join("") + "</div>";
    h += '<span class="hb-item-more">자세히 보기 ›</span>';
    h += "</button>";
    return h;
  }

  function orderForList() {
    var gi = {};
    D.groups.forEach(function (g, i) { gi[g.id] = i; });
    return D.order.slice().sort(function (a, b) {
      var ta = D.types[a], tb = D.types[b];
      var d = (gi[ta.group] == null ? 99 : gi[ta.group]) - (gi[tb.group] == null ? 99 : gi[tb.group]);
      return d !== 0 ? d : (a < b ? -1 : 1);
    });
  }

  function filtered() {
    var q = norm(state.q);
    return orderForList().map(function (id) { return D.types[id]; }).filter(function (t) {
      if (state.status !== "all" && t.status !== state.status) return false;
      if (state.group !== "all" && t.group !== state.group) return false;
      if (!q) return true;
      var hay = norm([t.id, t.name, t.short, t.fullName, t.category, t.hint, t.legalUse, t.lawClass, t.coreRisk].concat(t.aliases || []).join(" "));
      return hay.indexOf(q) >= 0;
    });
  }

  function renderList() {
    var list = filtered();
    el("hb-count").textContent = list.length === 30 ? "30종 전체" : list.length + "종 표시 (전체 30종)";
    var box = el("hb-list");
    if (!list.length) { box.innerHTML = '<div class="hb-empty">조건에 맞는 용도가 없습니다. 검색어나 필터를 바꿔 보세요.</div>'; return; }
    box.innerHTML = list.map(cardHtml).join("");
  }

  function renderChips() {
    var counts = { all: D.order.length };
    D.order.forEach(function (id) { var s = D.types[id].status; counts[s] = (counts[s] || 0) + 1; });
    var defs = [["all", "전체"], ["calc", "산식 산출"], ["ref", "참고형"], ["weak", "근거 부족"], ["blocked", "법에서 막힘"]];
    el("hb-status-chips").innerHTML = defs.map(function (d) {
      return '<button type="button" class="hb-chip-btn' + (state.status === d[0] ? " on" : "") + '" data-status="' + d[0] + '" aria-pressed="' + (state.status === d[0] ? "true" : "false") + '">' +
        esc(d[1]) + '<span class="cnt">' + (counts[d[0]] || 0) + "</span></button>";
    }).join("");

    var gc = { all: D.order.length };
    D.order.forEach(function (id) { var g = D.types[id].group; gc[g] = (gc[g] || 0) + 1; });
    var gs = '<button type="button" class="hb-chip-btn grp' + (state.group === "all" ? " on" : "") + '" data-group="all">전체<span class="cnt">' + D.order.length + "</span></button>";
    gs += D.groups.map(function (g) {
      return '<button type="button" class="hb-chip-btn grp' + (state.group === g.id ? " on" : "") + '" data-group="' + g.id + '">' + esc(g.label) + '<span class="cnt">' + (gc[g.id] || 0) + "</span></button>";
    }).join("");
    el("hb-group-chips").innerHTML = gs;
  }

  // ---------- 상세 모달 ----------
  function badgeWarn(txt) { return '<span class="hb-badge warn">' + esc(txt) + "</span>"; }

  function buildModal(t) {
    var u = A.uses[t.id];
    var r4 = calc(t.id, 400), r44 = calc(t.id, 440);
    var main = state.far === 440 ? r44 : r4;
    el("hb-m-title").textContent = t.fullName || t.name;
    el("hb-m-sub").textContent = [t.name, t.groupLabel !== t.name ? t.groupLabel : null, t.category, t.income].filter(Boolean).join(" · ");

    var h = '<div class="hb-m-badges">' + cardBadges(t, main, state.far === 440 ? r4 : r44);
    if (u && u.grade) h += '<span class="hb-badge ref">자료 등급 ' + esc(u.grade) + "</span>";
    if (t.zoning && t.zoning.verdict) h += '<span class="hb-badge ' + (t.zoning.verdict === "가능" ? "good" : t.zoning.verdict === "불가" ? "blocked" : "warn") + '">준주거 ' + esc(t.zoning.verdict) + "</span>";
    h += "</div>";

    // 1. 금액
    h += '<div class="hb-m-sec"><h4>목표·한계 매입가</h4>';
    if (t.status === "blocked") {
      h += '<div class="hb-m-box red"><b>법에서 막힘</b> — ' + esc(t.blockedUse || t.name) + ": " + esc(t.blockedReason) + ". 이 땅(준주거지역·청담지구)에서는 이 용도로 지을 수 없어 금액을 계산하지 않습니다.</div>";
    } else if (t.noAmount) {
      h += '<div class="hb-m-box"><b>' + esc(t.noAmountNote) + '</b><br/>완공가치는 수전 MW 기준, 공사비는 IT Load MW 기준으로 기준이 섞여 있어 목표·한계 매입금액을 표시하지 않습니다. 아래 산출 기준과 체크리스트는 설비 참고용으로만 봐 주세요.</div>';
    } else if (!r4.ok) {
      h += '<div class="hb-m-main"><div class="v neg">금액 산출 안 함</div><div class="s">' + esc((r4.stop && r4.stop[0]) || "계산하지 않음") + "</div></div>";
    } else {
      var farNow = state.far;
      h += '<div class="hb-m-main"><div class="v' + (main.text ? " neg" : "") + '">' + (main.text ? esc(main.text) : "목표 " + money(main.target) + " · 한계 " + money(main.limit)) + "</div>" +
        '<div class="s">' + farNow + "% 기준 · 완공가치 " + money(main.value) + " · 토지 외 비용 " + money(main.cost) + " · 총연면적 " + fmtInt(Math.round(main.area.total / PY)) + "평(지상 " + fmtInt(Math.round(main.area.above / PY)) + "평 · 지하 " + fmtInt(Math.round(main.area.under / PY)) + "평) · 지상 " + main.area.floors + "층" + (main.area.cut === "높이" ? " (높이 제한)" : "") + "</div></div>";
      h += '<table class="hb-m-tbl"><thead><tr><th>용적률</th><th>목표</th><th>한계</th><th>완공가치</th><th>총연면적</th></tr></thead><tbody>';
      [[400, r4], [440, r44]].forEach(function (p) {
        var f = p[0], r = p[1];
        h += '<tr' + (f === farNow ? ' class="on"' : "") + "><td>" + f + "% " + (f === 400 ? "기준" : "허용") + '</td><td class="num">' + money(r.target) + '</td><td class="num">' + money(r.limit) + '</td><td class="num">' + money(r.value) + "</td><td>" + fmtInt(Math.round(r.area.total / PY)) + "평</td></tr>";
      });
      h += "</tbody></table>";
      if (main.text) h += '<p class="hb-m-src">한계 매입가가 0 이하라 ' + esc(main.text) + "으로 표시했습니다.</p>";
      if (main.label && main.label !== main.use) h += '<p class="hb-m-src">주거 부분을 용적률 상한까지만 채우고 나머지는 근생으로 섞어 계산했습니다: <b>' + esc(main.label) + "</b></p>";
    }
    h += "</div>";

    // 2. 경고 배지
    var warns = [].concat(r4.warn || [], r44.warn || []);
    var uniq = warns.filter(function (w, i) { return warns.indexOf(w) === i; });
    if (t.status !== "blocked" && !r4.ok && r4.stop && r4.stop[0] && !/근거 부족/.test(r4.stop[0])) uniq.unshift(r4.stop[0]);
    if (uniq.length) {
      h += '<div class="hb-m-sec"><h4>경고</h4><div class="hb-m-badges">' + uniq.map(badgeWarn).join("") + "</div></div>";
    }

    // 3. 산출 기준
    h += '<div class="hb-m-sec"><h4>산출 기준</h4>';
    if (u) {
      h += '<dl class="hb-m-kv">';
      h += "<div><dt>공사비 단가</dt><dd>" + esc(fmtInt(u.cost)) + "만원/평</dd></div>";
      h += "<div><dt>매각 단가</dt><dd>" + fmtInt(u.sale) + "만원/평" + (u.unitSale ? " (전용면적 기준)" : "") + (u.low && u.high ? " · 범위 " + fmtInt(u.low) + "~" + fmtInt(u.high) : "") + "</dd></div>";
      h += "<div><dt>기준 가정</dt><dd>지하 " + (u.ug * 100).toFixed(1) + "% · 층고 " + u.fh + "m" + (u.resCap ? " · 주거 부분 용적률 " + u.resCap + "%까지" : "") + (u.maxFloors ? " · 최대 " + u.maxFloors + "층" : "") + "</dd></div>";
      h += "</dl>";
      h += '<p class="hb-m-src"><b>공사비</b> ' + esc(u.costSrc || "-") + "</p>";
      h += '<p class="hb-m-src"><b>매각 단가</b> ' + esc(u.saleSrc || "-") + "</p>";
      if (u.why) h += '<p class="hb-m-src"><b>근거 부족 사유</b> ' + esc(u.why) + "</p>";
    }
    if (t.id === "T04" && A.acqTaxCut) {
      var by = A.acqTaxCut.byYear || {};
      h += '<p class="hb-m-src"><b>취득세 감면</b> ' + esc(A.acqTaxCut.src || "") + " (" +
        Object.keys(by).map(function (y) { return y + "년 " + Math.round(by[y] * 100) + "%"; }).join(", ") + ")</p>";
    }
    var cm = A.common;
    h += '<p class="hb-m-src"><b>공통 가정</b> 목표 이익률 ' + Math.round(cm.profit.v * 100) + "% · 예비비 " + Math.round(cm.reserve.v * 100) + "% · 취득세·중개보수 " + (cm.acq.v * 100).toFixed(1) +
      "% · 설계·감리 " + Math.round(cm.soft.v * 100) + "% · 신축 취득세 " + (cm.newTax.v * 100).toFixed(2) + "% · 매각비 " + (cm.sellFee.v * 100).toFixed(1) +
      "% · 사업 기간 " + cm.monthsTotal.v + "개월(착공~준공 " + cm.monthsBuild.v + "개월) · 토지 대출 " + Math.round(cm.ltvLand.v * 100) + "%(" + (cm.rateLand.v * 100).toFixed(1) + "%) · 공사비 대출 " + Math.round(cm.ltvBuild.v * 100) + "%(" + (cm.rateBuild.v * 100).toFixed(1) + "%) · 자기 돈 이자 " + state.eq + "%</p>";
    h += "</div>";

    // 4. 법적 제약
    h += '<div class="hb-m-sec"><h4>법적 제약 — 이 땅 기준 (준주거지역 · 청담지구)</h4>';
    if (t.zoning && (t.zoning.verdict || t.zoning.note)) {
      h += '<p class="hb-m-src"><b>용도지역 ' + esc(t.zoning.verdict || "-") + "</b> " + esc(t.zoning.note || "") + "</p>";
    }
    if (t.blockedReason) h += '<p class="hb-m-src"><b>지구단위·현장 제약</b> ' + esc(t.blockedUse || "") + ": " + esc(t.blockedReason) + "</p>";
    if (t.group === "stay") h += '<p class="hb-m-src"><b>교육환경</b> ' + esc(S0.school) + " — 50m 절대보호구역 밖, 200m 상대보호구역은 교육환경 심의 여부 확인 필요</p>";
    if (t.id === "T12" || t.id === "T13") h += '<p class="hb-m-src"><b>지구단위계획</b> ' + esc(S0.zoneNote) + "</p>";
    h += "</div>";

    // 5. 핵심 체크리스트
    if (t.checklist && t.checklist.length) {
      h += '<div class="hb-m-sec"><h4>핵심 체크리스트</h4><ul class="hb-m-list">';
      t.checklist.forEach(function (c) {
        var cls = c.onFail === "탈락" ? "blocked" : c.onFail === "조건" ? "weak" : "ref";
        h += "<li><div class=\"t\"><span class=\"hb-badge " + cls + "\">" + esc(c.onFail) + "</span>" + esc(c.item) + '</div><div class="r">' + esc(c.rule) + "</div></li>";
      });
      h += "</ul></div>";
    }

    // 6. 핵심 리스크 · 출구
    h += '<div class="hb-m-sec"><h4>핵심 리스크 · 출구</h4>';
    if (t.coreRisk) h += '<p class="hb-m-src"><b>핵심 리스크</b> ' + esc(t.coreRisk) + "</p>";
    if (t.fatalRisk && t.fatalRisk.risk) {
      h += '<p class="hb-m-src"><b>치명 리스크</b> ' + esc(t.fatalRisk.risk) + (t.fatalRisk.trigger ? " · 신호: " + esc(t.fatalRisk.trigger) : "") + (t.fatalRisk.mitigation ? " · 대응: " + esc(t.fatalRisk.mitigation) : "") + "</p>";
    }
    if (t.exitTypes) h += '<p class="hb-m-src"><b>출구</b> ' + esc(t.exitTypes) + "</p>";
    if (t.sizeNote) h += '<p class="hb-m-src"><b>면적·규모 권장선</b> ' + esc(t.sizeNote) + "</p>";
    h += "</div>";

    h += '<p class="hb-m-foot">' + esc(D.meta.disclaimer) + " · 기준일 " + esc(D.meta.asOf) + " (" + esc(D.meta.version) + ") · 계산식 " + esc(D.meta.formula) + "</p>";
    return h;
  }

  function openModal(id) {
    var t = D.types[id];
    if (!t) return;
    lastFocus = DOC.activeElement;
    el("hb-m-body").innerHTML = buildModal(t);
    var m = el("hb-modal");
    m.hidden = false;
    DOC.body.style.overflow = "hidden";
    var box = m.querySelector(".hb-modal");
    box.scrollTop = 0;
    el("hb-m-close").focus();
  }
  function closeModal() {
    var m = el("hb-modal");
    if (m.hidden) return;
    m.hidden = true;
    DOC.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  // ---------- 다시 그리기 ----------
  function renderAll() {
    if (!D) return;
    renderSummary();
    renderChips();
    renderList();
  }
  function schedule() {
    if (pending) return;
    pending = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () {
      pending = 0;
      renderAll();
    });
  }

  function showMsg(text) {
    var m = el("hb-sim-msg");
    if (!text) { m.hidden = true; m.textContent = ""; return; }
    m.hidden = false;
    m.textContent = text;
  }

  function applyArea() {
    var raw = el("hb-in-area").value;
    var v = parseFloat(raw);
    if (!raw || !isFinite(v) || v <= 0) { showMsg("대지면적은 0보다 큰 숫자여야 합니다."); return; }
    if (v > 100000) { showMsg("대지면적이 너무 큽니다(100,000㎡ 이하)."); return; }
    showMsg("");
    state.area = v;
    schedule();
  }
  function applyGj() {
    var raw = el("hb-in-gj").value.replace(/[^\d]/g, "");
    if (!raw) { showMsg("공시지가는 0보다 큰 금액이어야 합니다."); return; }
    var v = parseInt(raw, 10);
    if (!(v > 0)) { showMsg("공시지가는 0보다 큰 금액이어야 합니다."); return; }
    showMsg("");
    state.gj = v;
    schedule();
  }
  function applyCars() {
    var raw = el("hb-in-cars").value.trim();
    if (raw === "") { state.cars = null; showMsg(""); schedule(); return; }
    var v = Math.floor(Number(raw));
    if (!isFinite(v) || v < 0) { showMsg("주차대수는 0 이상의 정수여야 합니다."); return; }
    showMsg("");
    state.cars = v > 0 ? v : null;
    schedule();
  }

  function bind() {
    DOC.querySelectorAll(".hb-seg button[data-far]").forEach(function (b) {
      b.addEventListener("click", function () { state.far = +b.getAttribute("data-far"); schedule(); });
    });
    DOC.querySelectorAll(".hb-seg button[data-eq]").forEach(function (b) {
      b.addEventListener("click", function () { state.eq = +b.getAttribute("data-eq"); schedule(); });
    });
    el("hb-in-area").addEventListener("input", applyArea);
    el("hb-in-gj").addEventListener("input", applyGj);
    el("hb-in-gj").addEventListener("blur", function () {
      var raw = el("hb-in-gj").value.replace(/[^\d]/g, "");
      if (raw) el("hb-in-gj").value = parseInt(raw, 10).toLocaleString("ko-KR");
    });
    el("hb-in-cars").addEventListener("input", applyCars);
    el("hb-reset").addEventListener("click", function () {
      state.far = BASE.far; state.eq = BASE.eq; state.area = BASE.area; state.gj = BASE.gj; state.cars = BASE.cars;
      el("hb-in-area").value = String(BASE.area);
      el("hb-in-gj").value = BASE.gj.toLocaleString("ko-KR");
      el("hb-in-cars").value = "";
      showMsg("");
      schedule();
    });

    el("hb-status-chips").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-status]");
      if (!b) return;
      state.status = b.getAttribute("data-status");
      renderChips(); renderList();
    });
    el("hb-group-chips").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-group]");
      if (!b) return;
      state.group = b.getAttribute("data-group");
      renderChips(); renderList();
    });
    el("hb-search").addEventListener("input", function () {
      state.q = el("hb-search").value;
      renderList();
    });

    el("hb-list").addEventListener("click", function (e) {
      var b = e.target.closest(".hb-item[data-id]");
      if (b) openModal(b.getAttribute("data-id"));
    });
    DOC.querySelectorAll(".hb-kpi[data-open]").forEach(function (b) {
      b.addEventListener("click", function () { openModal(b.getAttribute("data-open")); });
    });
    el("hb-m-close").addEventListener("click", closeModal);
    el("hb-modal").addEventListener("click", function (e) { if (e.target === el("hb-modal")) closeModal(); });
    DOC.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });
  }

  function fail(msg) {
    var box = el("hb-list");
    if (box) box.innerHTML = '<div class="hb-empty">' + esc(msg) + "</div>";
    el("hb-count").textContent = "불러오지 못함";
  }

  function init() {
    if (window.DC && DC.renderNav) DC.renderNav("hbu");
    R = window.RE && window.RE.REcalc2;
    if (!R) { fail("계산식을 불러오지 못했습니다. 새로고침해 주세요."); return; }
    DC.fetchData("hbu.json").then(function (r) {
      if (!r.ok) throw new Error("hbu.json " + r.status);
      return r.json();
    }).then(function (data) {
      D = data; A = D.assump; M = D.model; S0 = D.site;
      state.area = BASE.area = S0.area; state.gj = BASE.gj = S0.gj;
      bind();
      renderAll();
    }).catch(function () {
      fail("30종 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.");
    });
  }

  if (DOC.readyState === "loading") DOC.addEventListener("DOMContentLoaded", init);
  else init();
})();
