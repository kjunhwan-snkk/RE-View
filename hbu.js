/* 알이뷰 REview · 최적용도 (HBU 30종) — 화면 로직
 * 금액은 hbu-calc.js(v14.3 계산식)의 REcalc2, 지역 등급과 막는 규칙은 hbu-regions.js의 REregion이 정한다.
 * 화면은 두 파일이 돌려준 값을 보여 줄 뿐, 스스로 금액을 만들지 않는다. */
(function () {
  "use strict";
  var DOC = document;
  var D = null, R = null, G = null, A = null, S0 = null, Z = null;   // Z: 지역 자료
  var code = "11680", reg = null, plan = null, base = null, found = null;
  var el = function (id) { return DOC.getElementById(id); };
  var esc = function (s) { return (window.DC && DC.esc) ? DC.esc(s) : String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var PY = 3.305785;

  // base: 고른 지역의 예시 땅 또는 찾은 땅. state: 화면에서 바꾼 값까지 들어간 지금 값
  var state = { far: "base", eq: 0, status: "all", group: "all", q: "", site: {}, cars: null };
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
  function home() { return base && base.kind === "case"; }          // 청담동 46-20 대표 사례
  function siteNow() { return state.site; }
  function farOf(which) { return which === "max" ? state.site.farMax : state.site.farBase; }
  function optNow() {
    var o = { equity: state.eq / 100 };
    if (state.cars != null && state.cars > 0) o.cars = state.cars;
    o.tenants = FE.key === base.title ? FE.tenants : home() ? 12 : null;
    return o;
  }
  function calc(id, which) { var P = id === "T12" && which === "base" && DC.feasPlan && DC.feasPlan(base.title), q = optNow(); if (P) { if (P.above > 0) { q.above = P.above; q.under = P.under; } if (P.tenants != null) q.tenants = P.tenants; if (P.cost) q.cost = P.cost; }
    return G.one(R, A, plan, reg, siteNow(), id, farOf(which), q); }
  function landNow() { return G.land(R, plan, reg, siteNow()); }
  // 땅 시세도 식으로, 매입가도 한 숫자로 나올 때만 사도 되는지 말한다
  function verdictOf(r) {
    var mk = landNow();
    if (!r || !r.ok || r.range || mk.kind !== "formula") return null;
    if (r.limit < mk.low) return { text: "시세로 사면 손해", cls: "neg" };
    if (r.target >= mk.high) return { text: "살 만함", cls: "ok" };
    return { text: "협상 필요", cls: "" };
  }
  function span(a) { return money(a[0]).replace("억", "") + "~" + money(a[1]); }
  function targetText(r) { return r.range ? span(r.range.target) : money(r.target); }
  function limitText(r) { return r.range ? span(r.range.limit) : money(r.limit); }
  function ppp(x) { return fmtInt(Math.round(x)) + "만원"; }

  // ---------- 지역 ----------
  var GRADE = {
    A: ["식으로 계산", "이 지역 거래로 만든 식으로 땅 시세를 냅니다."],
    B: ["땅값 범위만", "공시지가의 몇 배에 거래됐는지로 땅값 범위만 봅니다."],
    C: ["평당가 요약만", "토지 평당가 분포만 보여 줍니다."],
    D: ["금액 없음", "거래가 10건도 안 돼 금액을 내지 않습니다."]
  };
  function sidos() { var o = []; Object.keys(Z.regions).forEach(function (c) { var s = Z.regions[c].sido; if (o.indexOf(s) < 0) o.push(s); }); return ["서울", "경기", "부산"].filter(function (s) { return o.indexOf(s) >= 0; }).concat(o.filter(function (s) { return ["서울", "경기", "부산"].indexOf(s) < 0; })); }
  function codesOf(sido) { return Object.keys(Z.regions).filter(function (c) { return Z.regions[c].sido === sido; }).sort(function (a, b) { return Z.regions[a].name.localeCompare(Z.regions[b].name, "ko"); }); }
  function renderRegion() {
    el("hb-sido").innerHTML = sidos().map(function (s) { var on = reg.sido === s; return '<button type="button" class="hb-chip-btn' + (on ? " on" : "") + '" data-sido="' + esc(s) + '" aria-pressed="' + on + '">' + esc(s) + '<span class="cnt">' + codesOf(s).length + "</span></button>"; }).join("");
    el("hb-sgg").innerHTML = codesOf(reg.sido).map(function (c) { return '<option value="' + c + '"' + (c === code ? " selected" : "") + ">" + esc(Z.regions[c].name) + " · " + G.plan(Z.regions[c]).grade + "등급</option>"; }).join("");
    el("hb-reg-name").textContent = reg.sido + " " + reg.name;
    el("hb-reg-how").textContent = base.kind === "found" ? "넣은 주소에서 자동으로 찾은 지역입니다." : base.kind === "case" ? "예시 땅의 지역입니다. 주소를 넣으면 그 지역으로 바뀝니다." : "직접 고른 지역입니다. 주소를 넣으면 그 지역으로 바뀝니다.";
    var g = plan.grade, s = reg.stats || {}, bits = ["거래 " + fmtInt(s.n || 0) + "건"];
    if (s.n) bits.push("공시지가 있는 거래 " + Math.round((s.gjShare || 0) * 100) + "%");
    if (s.mape) bits.push("식 평균 오차 " + s.mape + "%");
    el("hb-grade").innerHTML = '<span class="hb-gmark g' + g + '">' + g + '</span><div><b>' + GRADE[g][0] + "</b><p>" + GRADE[g][1] + "</p><p class=\"n\">" + esc(bits.join(" · ")) + (s.from ? " (" + esc(s.from) + "~" + esc(s.to) + ")" : "") + "</p>" +
      plan.why.map(function (w) { return '<p class="w">' + esc(w) + "</p>"; }).join("") + "</div>";
    el("hb-draft").hidden = !Z.draft;
    el("hb-draft").textContent = Z.draft ? "아직 검산이 끝나지 않은 지역 자료입니다. 판단에 쓰지 마세요." : "";
  }

  // ---------- 땅 ----------
  function siteFrom(b) {
    var z = G.zoneName(b.zone), L = z ? G.limits(code, reg, z) : null;
    return { gu: reg.name, zone: z, area: b.area || null, gj: b.gj || null, bcr: b.bcr || (L && L.bcr) || null, farBase: b.farBase || (L && L.far) || null,
      farMax: b.farMax || b.farBase || (L && L.far) || null, height: b.height || null, old: b.old || {}, blocked: b.kind === "case" ? A.blocked : G.blocked(code, z) };
  }
  function exampleOf() {
    if (reg.baseCase) { var c = JSON.parse(JSON.stringify(S0)); c.kind = "case"; c.title = S0.addr; return c; }
    var x = reg.sample; if (!x) return { kind: "empty", title: reg.name + " · 주소를 찾거나 값을 넣어 주세요" };
    return { kind: "sample", title: reg.name + " 거래의 가운데 크기 땅", zone: x.zone, area: x.area, gj: x.gj, old: x.old };
  }
  function pick(c, b) {
    code = c; reg = Z.regions[c]; plan = G.plan(reg); base = b || exampleOf();
    state.site = siteFrom(base); state.far = "base"; state.cars = null;
    fillInputs(); renderRegion(); showMsg(""); schedule();
    try { var u = new URL(location.href); u.searchParams.set("sgg", c); if (base.kind === "found") u.searchParams.set("address", base.title); else u.searchParams.delete("address"); history.replaceState(null, "", u); } catch (e) {}
  }
  function fillInputs() {
    var s = state.site, v = function (id, x) { el(id).value = x == null ? "" : String(x); };
    el("hb-in-zone").innerHTML = '<option value="">모름</option>' + G.ZONES.map(function (z) { return "<option" + (z === s.zone ? " selected" : "") + ">" + z + "</option>"; }).join("");
    v("hb-in-area", s.area); v("hb-in-gj", s.gj ? fmtInt(s.gj) : ""); v("hb-in-bcr", s.bcr); v("hb-in-far", s.farBase); v("hb-in-height", s.height); v("hb-in-old", s.old && s.old.area); v("hb-in-cars", state.cars);
    limitNote();
  }
  function limitNote() {
    var L = state.site.zone ? G.limits(code, reg, state.site.zone) : null;
    el("hb-limit-src").textContent = home() ? "지구단위계획 결정도서 기준: " + S0.zoneNote : L ? "건폐율·용적률: " + L.src + ". 지구단위계획이 있으면 그 값을 넣어 주세요." + (L.note ? " 예외: " + L.note : "") : "용도지역을 고르면 건폐율과 용적률이 채워집니다.";
  }
  function isChanged() { return JSON.stringify(state.site) !== JSON.stringify(siteFrom(base)) || state.cars != null || state.eq !== 0 || state.far !== "base"; }

  // 지번 주소로 땅 찾기. 못 받은 항목은 비워 두고 무엇이 비었는지 알린다
  function find(addr) {
    addr = String(addr || "").trim();
    if (!/\d/.test(addr)) { showMsg("번지까지 넣어 주세요. 예: 석촌동 24-8"); return; }
    var b = el("hb-find-btn"), my = found = {}; b.disabled = true; b.textContent = "찾는 중"; showMsg("");
    var end = function (t) { if (my !== found) return true; b.disabled = false; b.textContent = "찾기"; if (t) showMsg(t); };
    DC.vworldParcelLookup(addr, function (p) {
      if (p.status !== "ok") { end(p.status === "notfound" ? "그 주소의 땅을 찾지 못했습니다. 번지를 다시 확인해 주세요." : "지도 서버가 답하지 않습니다. 잠시 뒤 다시 누르거나 값을 직접 넣어 주세요."); return; }
      var c = G.codeOf(Z, p.pnu);
      if (!c) { end("서울·경기·부산 밖이거나 아직 자료가 없는 지역입니다."); return; }
      DC.vworldParcelInfo(p.pnu, p.lat, p.lng, function (i) {
        if (end()) return;
        var zs = (i.uses || []).filter(function (u) { return G.ZONES.indexOf(u.name) >= 0 && u.flag !== "접함"; }).map(function (u) { return u.name; }).filter(function (z, k, a) { return a.indexOf(z) === k; });
        var gu = (i.uses || []).some(function (u) { return /지구단위계획구역/.test(u.name) && u.flag !== "접함"; });
        var same = p.pnu === "1168010400100460020" && Z.regions[c].baseCase;
        if (same) { pick(c); return; }
        DC.recent.add(p.parcel || addr); recents();
        pick(c, { kind: "found", title: p.parcel || addr, zone: zs[0] || "", area: i.area, gj: i.gj, old: i.old });
        var miss = [["용도지역", zs[0]], ["대지면적", i.area], ["공시지가", i.gj]].filter(function (x) { return !x[1]; }).map(function (x) { return x[0]; }), m = [];
        if (miss.length) m.push(miss.join(", ") + "을(를) 받지 못했습니다. 직접 넣어 주세요.");
        if (zs.length > 1) m.push("용도지역이 " + zs.join("과 ") + "로 나뉜 땅입니다. 지금은 " + zs[0] + "로만 계산했습니다.");
        if (gu) m.push("지구단위계획구역입니다. 결정도서의 용적률과 높이를 넣어 주세요.");
        showMsg(m.join(" ")); el("hb-more").open = miss.length > 0;
      });
    });
  }

  // ---------- 상단 요약 ----------
  function landHtml(L) {
    var t = "땅 시세", v, sub;
    if (L.kind === "none") return '<span class="l">' + t + '</span><b class="na">금액 없음</b><small>' + esc(L.text) + "</small>";
    if (L.kind === "ppp") { t = "토지 평당가 (이 땅의 값이 아닌 지역 분포)"; v = ppp(L.low).replace("만원", "") + "~" + ppp(L.high); sub = "가운데 " + ppp(L.mid) + " · 거래 " + L.n + "건의 가운데 절반. 건물이 포함된 거래가를 대지로 나눈 값"; }
    else {
      v = money(L.low).replace("억", "") + "~" + money(L.high);
      sub = L.kind === "formula" ? "2000년 이전 건물 거래 " + L.n + "건으로 만든 식" : "공시지가의 " + reg.gjMultiple.p25.toFixed(2) + "~" + reg.gjMultiple.p75.toFixed(2) + "배 · " + (reg.gjMultiple.basis ? reg.gjMultiple.basis + " " : "") + "거래 " + L.n + "건";
      if (L.kind === "multiple") t = "땅값 참고 범위";
      if (L.note) sub += ". " + L.note; if (L.warn) sub += ". " + L.warn;
    }
    return '<span class="l">' + t + "</span><b>" + v + "</b><small>" + esc(sub) + "</small>";
  }

  function renderSummary() {
    var s = state.site, L = landNow(), two = s.farMax > s.farBase;
    el("hb-eq-chip").textContent = "자기 돈 이자 " + state.eq + "%";
    el("hb-sum-k").textContent = home() ? "대표 사례" : base.kind === "found" ? "찾은 땅" : "예시 땅";
    el("hb-sum-t").textContent = base.title;
    el("hb-site-line").textContent = [s.zone || "용도지역 모름", s.area ? "대지 " + s.area.toLocaleString("ko-KR") + "㎡" : null, s.gj ? "공시지가 " + fmtInt(s.gj) + "원/㎡" : null, s.bcr ? "건폐율 " + s.bcr + "%" : null, s.farBase ? "용적률 " + farOf(state.far) + "%" : null, s.height ? "높이 " + s.height + "m" : "높이 제한 모름", state.cars > 0 ? "주차 " + state.cars + "대" : null].filter(Boolean).join(" · ");
    el("hb-land").innerHTML = landHtml(L);

    el("hb-far-seg").hidden = !two; el("hb-far-note").hidden = !(two && home());
    ["base", "max"].forEach(function (f) {
      var b = DOC.querySelector('.hb-seg button[data-far="' + f + '"]'), on = state.far === f;
      b.textContent = farOf(f) + "% " + (f === "base" ? "기준" : "허용"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
    [0, 6].forEach(function (v) { var b = DOC.querySelector('.hb-seg button[data-eq="' + v + '"]'), on = state.eq === v; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    DC.$$(".hb-seg").forEach(function (c) { if (DC.slideSync) DC.slideSync(c); });

    var other = state.far === "max" ? "base" : "max", rMain = {};
    [["T12", "hb-k12"], ["T13", "hb-k13"], ["T04", "hb-k04"]].forEach(function (pair) {
      var id = pair[0], p = pair[1], m = rMain[id] = calc(id, state.far), ot = two ? calc(id, other) : null, vEl = el(p + "-v"), sEl = el(p + "-s"), bits = [];
      if (DC.stopCount) DC.stopCount(vEl);
      vEl.classList.toggle("neg", !m.ok || !!m.text);
      if (!m.ok) { vEl.textContent = "금액 없음"; sEl.textContent = stopText(m) + (m.area ? " · 지상 " + fmtInt(Math.round(m.area.above / PY)) + "평 " + m.area.floors + "층 규모" : ""); return; }
      if (m.text) vEl.textContent = m.text;
      else if (!m.range && m.target != null && isFinite(m.target)) DC.countChange(vEl, m.target, money, { key: "hbu.target." + id });
      else vEl.textContent = targetText(m);
      if (m.text) bits.push("목표 " + targetText(m));
      bits.push("한계 " + limitText(m));
      if (m.range) bits.push("완공가치 ±" + Math.round(m.range.band * 100) + "%로 본 범위");
      if (ot && ot.ok) bits.push(farOf(other) + "% " + targetText(ot));
      if (id === "T04" && L.kind === "formula" && !m.range && m.limit < L.low) bits.push("땅 시세 대비 성립 안 됨");
      sEl.textContent = bits.join(" · ");
    });

    renderFeas();
    renderRent(rMain.T12);

    // 판정 (오피스 기준) — 기본은 짧은 판정 한 줄만, 근거 문장은 ⊕ 뒤에 접어 둔다
    var vd = el("hb-verdict"), t12 = rMain.T12, v = verdictOf(t12);
    vd.className = "hb-verdict" + (v && v.cls ? " " + v.cls : "");
    var vdDetail = "", vdShort = "";
    if (v) {
      vdShort = esc(v.text);
      vdDetail = "땅 시세 " + money(L.low) + "~" + money(L.high) + " → 오피스 목표 " + money(t12.target) + " · 한계 " + money(t12.limit) + " → " + esc(v.text) + ". 자기 돈 이자 " + state.eq + "% 기준입니다.";
    } else if (t12 && t12.ok && t12.range) {
      vdShort = "판정 보류";
      vdDetail = "매입가가 범위로만 나와서 살 만한지는 판정하지 않습니다. 새 건물 거래나 임대 자료로 완공가치를 먼저 확인해 주세요.";
    } else {
      vdShort = "판정 안 함";
      vdDetail = "이 지역·이 땅은 매입가를 내지 않아 판정도 하지 않습니다. 지을 수 있는 규모와 인허가 점검표까지만 봐 주세요.";
    }
    vd.innerHTML = '<b class="hb-verdict-tag">' + vdShort + '</b>' +
      '<button type="button" class="dc-info-toggle" aria-expanded="false" aria-controls="hb-verdict-more" aria-label="판정 근거 보기"></button>' +
      '<div class="dc-info-body" id="hb-verdict-more" hidden>' + vdDetail + '</div>';
    el("hb-changed").hidden = !isChanged();
  }

  var FE = { open: false };
  function renderFeas() {
    var box = el("hb-feas"), s = state.site; box.innerHTML = "";
    if (plan.value !== "point" || (s.blocked || {}).T12) return;
    if (FE.key !== base.title) { FE.key = base.title; FE.cost = null; FE.tenants = home() ? 12 : null; }
    var P = state.far === "base" && DC.feasPlan(base.title); if (P && P.cost !== undefined) FE.cost = P.cost; if (P && P.tenants != null) FE.tenants = P.tenants; if (P && !(P.above > 0)) P = null;
    var F = DC.feas(R, A, reg, s, { far: farOf(state.far), above: P ? P.above : null, under: P ? P.under : null, cost: FE.cost, tenants: FE.tenants, equity: state.eq / 100, cars: state.cars > 0 ? state.cars : null }), a = F.deal.area;
    if (!F.deal.ok) return;
    box.innerHTML = DC.feasHtml(F, { cost: FE.cost, tenants: FE.tenants, open: FE.open, areaText: P ? "규모검토에서 그린 연면적 " + fmtInt(Math.round(a.total / PY)) + "평 (지상 " + fmtInt(Math.round(a.above / PY)) + ", 지하 " + fmtInt(Math.round(a.under / PY)) + ")" : "법정 용적률 " + farOf(state.far) + "%로 계산한 연면적 " + fmtInt(Math.round(a.total / PY)) + "평 (지상 " + fmtInt(Math.round(a.above / PY)) + ", 지하 " + fmtInt(Math.round(a.under / PY)) + ")" });
    DC.$$("[data-fs]", box).forEach(function (i) { i.addEventListener("change", function () { FE[i.getAttribute("data-fs")] = i.value === "" ? null : +i.value; var w = {}; w[i.getAttribute("data-fs")] = FE[i.getAttribute("data-fs")]; DC.feasPlan(base.title, w); renderSummary(); }); });
    var dt = box.querySelector("details"); if (dt) dt.addEventListener("toggle", function () { FE.open = dt.open; });
  }

  function stopText(r) { return (r.stop && r.stop[0]) ? r.stop[0] : "계산하지 않음"; }

  // 임대 수익률은 그 지역의 R-ONE 자료가 있을 때만 보인다
  function renderRent(t12) {
    var q = reg.rone, box = el("hb-rent"), pub = null, nw = null;
    if (!q) { box.hidden = false; box.classList.add("none"); el("hb-rone").textContent = "이 지역의 R-ONE 임대료·수익률 자료를 아직 모으지 못했습니다. 강남구 값으로 대신하지 않습니다."; el("hb-rent-src").textContent = ""; return; }
    if (t12 && t12.ok && !t12.range && q.rent) {
      var A2 = { rone: { yield: { "오피스 도산대로": q.officeYield }, rent: q.rent, vacancy: q.vacancy, opex: q.opex, newRent: q.newRent } }, plate = state.site.area * state.site.bcr / 100;
      pub = R.rentRoll(A2, t12, plate, null, false); if (q.newRent) nw = R.rentRoll(A2, t12, plate, null, true);
    }
    box.classList.toggle("none", !pub);              // 임대료가 없으면 빈 막대 대신 공식 수익률만 보인다
    [["pub", pub], ["new", nw]].forEach(function (x) {
      var rEl = el("hb-rent-" + x[0]);
      if (DC.stopCount) DC.stopCount(rEl);
      if (x[1]) DC.countChange(rEl, x[1].yield, function (v) { return pct(v, 1); }, { key: "hbu.rent." + x[0] });
      else rEl.textContent = "—";
      el("hb-rent-" + x[0] + "-bar").style.width = x[1] ? Math.min(100, x[1].yield / Math.max(pub.yield, nw ? nw.yield : 0, 0.03) * 100).toFixed(1) + "%" : "0";
    });
    el("hb-rone").innerHTML = "R-ONE 비교: " + (q.officeYield ? [[q.officeName, q.officeYield]] : []).concat(q.shops || []).map(function (x) { return esc(x[0]) + " <b>" + pct(x[1], 2) + "</b>"; }).join(" · ");
    el("hb-rent-src").textContent = [q.rent ? q.rentSrc : "이 지역은 층별 임대료를 아직 모으지 못해 완공 뒤 수익률은 계산하지 않음", q.vacancy != null ? "공실 " + pct(q.vacancy, 1) : null, q.opex != null ? "운영비 " + pct(q.opex, 0) + " 가정" : null, q.newRent ? "신축 실적: " + q.newRent.src : null].filter(Boolean).join(" · ") + ". 임대 수익률은 비교용이며 매입가 계산에는 넣지 않습니다.";
  }

  // ---------- 30종 카드 ----------
  function isBlocked(t) { return !!(state.site.blocked || {})[t.id]; }
  function statusOf(t) { return isBlocked(t) ? "blocked" : t.status === "blocked" ? "weak" : t.status; }
  function cardBadges(t, main, rOther) {
    var st = statusOf(t), jj = state.site.zone === "준주거지역";
    var out = '<span class="hb-badge ' + st + '">' + esc(D.meta.statusLabel[st] || st) + "</span>";
    var warns = ((main && main.warn) || []).concat((rOther && rOther.warn) || []);
    var joined = warns.join(" ");
    if (t.noAmount) out += '<span class="hb-badge warn">금액 미표시</span>';
    if (/위치 차이를 고치지 않은/.test(joined)) out += '<span class="hb-badge warn">위치 미반영 단가</span>';
    if (/사례가 적어/.test(joined)) out += '<span class="hb-badge warn">사례 적음</span>';
    if (/취득세/.test(joined)) out += '<span class="hb-badge good">취득세 70% 감면</span>';
    if (main && main.ok && main.area && main.area.cut === "높이") out += '<span class="hb-badge warn">높이 제한</span>';
    if (t.status === "ref" && t.id === "T04") {
      var mk = landNow();
      if (mk.kind === "formula" && main && main.ok && !main.range && main.limit < mk.low) out += '<span class="hb-badge blocked">시세 대비 성립 안 됨</span>';
    }
    if (main && main.range) out += '<span class="hb-badge warn">범위로만 표시</span>';
    if (jj && t.zoning && t.zoning.verdict === "조건부") out += '<span class="hb-badge warn">준주거 조건부</span>';
    if (jj && t.zoning && t.zoning.verdict === "불가" && st !== "blocked") out += '<span class="hb-badge blocked">준주거 불가</span>';
    return out;
  }

  function cardHtml(t) {
    var two = state.site.farMax > state.site.farBase, oth = state.far === "max" ? "base" : "max";
    var main = calc(t.id, state.far), other = two ? calc(t.id, oth) : null;
    var h = '<button type="button" class="hb-item" data-id="' + t.id + '">';
    h += '<div class="hb-item-top"><div class="hb-item-name"><b>' + esc(t.name) + "</b><small>" + esc(t.id) + " · " + esc(t.groupLabel) + " · " + esc(t.category) + "</small></div>";
    h += '<div class="hb-badges hb-item-badges">' + cardBadges(t, main, other) + "</div></div>";

    var size = main.area ? "총연면적 " + fmtInt(Math.round(main.area.total / PY)) + "평 · 지상 " + main.area.floors + "층" + (main.area.cut === "높이" ? " · 높이 제한" : "") : "";
    if (isBlocked(t)) {
      var bt = state.site.blocked[t.id].split(": ");
      h += '<div class="hb-item-main neg">법에서 막힘 — ' + esc(bt[0]) + "</div>";
      h += '<div class="hb-item-sub">' + esc(bt[1]) + "</div>";
    } else if (t.noAmount) {
      // 카드는 짧은 한 줄만 — 자세한 기준 설명은 모달 안쪽에만 둔다
      h += '<div class="hb-item-main note">기준 구분 필요 · 금액 미표시</div>';
    } else if (!main.ok) {
      h += '<div class="hb-item-main neg">금액 산출 안 함</div>';
      h += '<div class="hb-item-sub">' + esc([stopText(main), size].filter(Boolean).join(" · ")) + "</div>";
    } else {
      h += main.text ? '<div class="hb-item-main neg">' + esc(main.text) + "<small>목표 " + targetText(main) + " · 한계 " + limitText(main) + "</small></div>"
        : '<div class="hb-item-main">목표 ' + targetText(main) + " · 한계 " + limitText(main) + (other && other.ok ? "<small>" + farOf(oth) + "% " + targetText(other) + "</small>" : "") + "</div>";
      h += '<div class="hb-item-sub">' + esc(["완공가치 " + (main.range ? span(main.range.value) : money(main.value)), size, main.label && main.label !== main.use ? main.label : null].filter(Boolean).join(" · ")) + "</div>";
    }
    if (home()) h += '<div class="hb-item-hint">' + esc(t.hint) + "</div>";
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
      if (state.status !== "all" && statusOf(t) !== state.status) return false;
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
    D.order.forEach(function (id) { var s = statusOf(D.types[id]); counts[s] = (counts[s] || 0) + 1; });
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
    var two = state.site.farMax > state.site.farBase, oth = state.far === "max" ? "base" : "max", jj = state.site.zone === "준주거지역";
    var main = calc(t.id, state.far), other = two ? calc(t.id, oth) : null, pair = state.far === "max" ? [other, main] : [main, other];
    el("hb-m-title").textContent = t.fullName || t.name;
    el("hb-m-sub").textContent = [t.name, t.groupLabel !== t.name ? t.groupLabel : null, t.category, t.income].filter(Boolean).join(" · ");

    var h = '<div class="hb-m-badges">' + cardBadges(t, main, other);
    if (u && u.grade) h += '<span class="hb-badge ref">자료 등급 ' + esc(u.grade) + "</span>";
    if (jj && t.zoning && t.zoning.verdict) h += '<span class="hb-badge ' + (t.zoning.verdict === "가능" ? "good" : t.zoning.verdict === "불가" ? "blocked" : "warn") + '">준주거 ' + esc(t.zoning.verdict) + "</span>";
    h += "</div>";

    // 1. 금액
    h += '<div class="hb-m-sec"><h4>목표·한계 매입가</h4>';
    if (isBlocked(t)) {
      var bt = state.site.blocked[t.id].split(": ");
      h += '<div class="hb-m-box red"><b>법에서 막힘</b> — ' + esc(bt[0]) + ": " + esc(bt[1]) + ". 이 땅에서는 이 용도로 지을 수 없어 금액을 계산하지 않습니다.</div>";
    } else if (t.noAmount) {
      h += '<div class="hb-m-box"><b>' + esc(t.noAmountNote) + '</b><br/>완공가치는 수전 MW 기준, 공사비는 IT Load MW 기준으로 기준이 섞여 있어 목표·한계 매입금액을 표시하지 않습니다. 아래 체크리스트는 설비 참고용으로만 봐 주세요.</div>';
    } else if (!main.ok) {
      h += '<div class="hb-m-main"><div class="v neg">금액 산출 안 함</div><div class="s">' + esc(stopText(main)) + "</div></div>";
      if (main.area) h += '<p class="hb-m-src"><b>지을 수 있는 규모</b> 지상 ' + fmtInt(Math.round(main.area.above / PY)) + "평 · 지하 " + fmtInt(Math.round(main.area.under / PY)) + "평 · 지상 " + main.area.floors + "층(" + main.far + "%)</p>";
    } else {
      h += '<div class="hb-m-main"><div class="v' + (main.text ? " neg" : "") + '">' + (main.text ? esc(main.text) : "목표 " + targetText(main) + " · 한계 " + limitText(main)) + "</div>" +
        '<div class="s">' + main.far + "% 기준 · 완공가치 " + (main.range ? span(main.range.value) : money(main.value)) + " · 토지 외 비용 " + money(main.cost) + " · 총연면적 " + fmtInt(Math.round(main.area.total / PY)) + "평(지상 " + fmtInt(Math.round(main.area.above / PY)) + "평 · 지하 " + fmtInt(Math.round(main.area.under / PY)) + "평) · 지상 " + main.area.floors + "층</div></div>";
      if (main.range) h += '<p class="hb-m-src">' + esc(plan.why[plan.why.length - 1]) + ". 완공가치를 ±" + Math.round(main.range.band * 100) + "%로 놓고 계산했습니다.</p>";
      if (two) {
        h += '<table class="hb-m-tbl"><thead><tr><th>용적률</th><th>목표</th><th>한계</th><th>완공가치</th><th>총연면적</th></tr></thead><tbody>';
        pair.forEach(function (r, i) {
          h += "<tr" + (r === main ? ' class="on"' : "") + "><td>" + r.far + "% " + (i ? "허용" : "기준") + '</td><td class="num">' + targetText(r) + '</td><td class="num">' + limitText(r) + '</td><td class="num">' + (r.range ? span(r.range.value) : money(r.value)) + "</td><td>" + fmtInt(Math.round(r.area.total / PY)) + "평</td></tr>";
        });
        h += "</tbody></table>";
      }
      if (main.text) h += '<p class="hb-m-src">한계 매입가가 0 이하라 ' + esc(main.text) + "으로 표시했습니다.</p>";
      if (main.label && main.label !== main.use) h += '<p class="hb-m-src">주거 부분을 용적률 상한까지만 채우고 나머지는 근생으로 섞어 계산했습니다: <b>' + esc(main.label) + "</b></p>";
    }
    h += "</div>";

    // 2. 경고 배지
    var warns = [].concat(main.warn || [], (other && other.warn) || []);
    var uniq = warns.filter(function (w, i) { return warns.indexOf(w) === i; });
    if (uniq.length) {
      h += '<div class="hb-m-sec"><h4>경고</h4><div class="hb-m-badges">' + uniq.map(badgeWarn).join("") + "</div></div>";
    }

    // 3. 산출 기준
    h += '<div class="hb-m-sec"><h4>산출 기준</h4>';
    if (u && !reg.baseCase && u.mode !== "식") h += '<p class="hb-m-src">공사비 단가 ' + esc(fmtInt(u.cost)) + "만원/평. 매각 단가는 강남구 자료뿐이라 이 지역에는 쓰지 않습니다.</p>";
    else if (u) {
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
    h += '<div class="hb-m-sec"><h4>법적 제약 — ' + (home() ? "이 땅 기준 (준주거지역 · 청담지구)" : esc(state.site.zone || "용도지역 모름")) + '</h4>';
    if (!jj) h += '<p class="hb-m-src">' + (isBlocked(t) ? esc(state.site.blocked[t.id]) : "이 용도지역의 허용 여부는 토지이음과 지자체 조례로 확인해야 합니다. 지금 자료는 준주거지역 기준만 있습니다.") + "</p>";
    else if (t.zoning && (t.zoning.verdict || t.zoning.note)) {
      h += '<p class="hb-m-src"><b>용도지역 ' + esc(t.zoning.verdict || "-") + "</b> " + esc(t.zoning.note || "") + "</p>";
    }
    if (home() && t.blockedReason) h += '<p class="hb-m-src"><b>지구단위·현장 제약</b> ' + esc(t.blockedUse || "") + ": " + esc(t.blockedReason) + "</p>";
    if (home() && t.group === "stay") h += '<p class="hb-m-src"><b>교육환경</b> ' + esc(S0.school) + " — 50m 절대보호구역 밖, 200m 상대보호구역은 교육환경 심의 여부 확인 필요</p>";
    if (home() && (t.id === "T12" || t.id === "T13")) h += '<p class="hb-m-src"><b>지구단위계획</b> ' + esc(S0.zoneNote) + "</p>";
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

    // 하단 공통 고지는 페이지 푸터와 겹쳐 모달에는 기준일·계산식만 짧게
    h += '<p class="hb-m-foot">기준일 ' + esc(D.meta.asOf) + " (" + esc(D.meta.version) + ") · 계산식 " + esc(D.meta.formula) + "</p>";
    return h;
  }

  function openModal(id) {
    var t = D.types[id];
    if (!t) return;
    lastFocus = DOC.activeElement;
    el("hb-m-body").innerHTML = buildModal(t);
    var m = el("hb-modal");
    m._moClosing = false;
    if (DC.overlayOpen) DC.overlayOpen(m); else m.hidden = false;
    DOC.body.style.overflow = "hidden";
    var box = m.querySelector(".hb-modal");
    box.scrollTop = 0;
    el("hb-m-close").focus();
  }
  function closeModal() {
    var m = el("hb-modal");
    if (m.hidden || m._moClosing) return;
    m._moClosing = true;
    DOC.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    if (DC.overlayClose) DC.overlayClose(m, function () { m._moClosing = false; });
    else { m.hidden = true; m._moClosing = false; }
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

  var FIELDS = { area: ["hb-in-area", "대지면적", 100000], gj: ["hb-in-gj", "공시지가", 1e9], bcr: ["hb-in-bcr", "건폐율", 90], farBase: ["hb-in-far", "용적률", 1500], height: ["hb-in-height", "높이", 1000], old: ["hb-in-old", "기존 건물 연면적", 1e6], cars: ["hb-in-cars", "주차대수", 5000] };
  function apply(k) {
    var f = FIELDS[k], raw = el(f[0]).value.replace(/,/g, "").trim(), v = raw === "" ? null : Number(raw), s = state.site;
    if (v != null && !(v >= 0 && v <= f[2])) { showMsg(f[1] + "은(는) 0보다 크고 " + fmtInt(f[2]) + " 이하여야 합니다."); return; }
    showMsg("");
    if (!v) v = null;
    if (k === "cars") state.cars = v ? Math.floor(v) : null;
    else if (k === "old") s.old = v ? { area: v, floors: (base.old && base.old.floors) || Math.max(1, Math.round(v / ((s.area || v) * 0.5))) } : {};
    else { s[k] = v; if (k === "farBase") { s.farMax = home() && v === S0.farBase ? S0.farMax : v; state.far = "base"; } }
    if (k === "old" && v && base.old && base.old.area === v) s.old = base.old;
    schedule();
  }
  function applyZone() {
    var z = el("hb-in-zone").value, s = state.site, L = z ? G.limits(code, reg, z) : null;
    s.zone = z; s.blocked = home() && z === S0.zone ? A.blocked : G.blocked(code, z);
    if (home() && z === S0.zone) { s.bcr = S0.bcr; s.farBase = S0.farBase; s.farMax = S0.farMax; }
    else if (L) { s.bcr = L.bcr; s.farBase = s.farMax = L.far; }
    state.far = "base"; fillInputs(); schedule();
  }

  function bind() {
    DOC.querySelectorAll(".hb-seg button[data-far]").forEach(function (b) {
      b.addEventListener("click", function () { state.far = b.getAttribute("data-far"); schedule(); });
    });
    DOC.querySelectorAll(".hb-seg button[data-eq]").forEach(function (b) {
      b.addEventListener("click", function () { state.eq = +b.getAttribute("data-eq"); schedule(); });
    });
    Object.keys(FIELDS).forEach(function (k) { el(FIELDS[k][0]).addEventListener("input", function () { apply(k); }); });
    el("hb-in-gj").addEventListener("blur", function () { if (state.site.gj) el("hb-in-gj").value = fmtInt(state.site.gj); });
    el("hb-in-zone").addEventListener("change", applyZone);
    el("hb-sido").addEventListener("click", function (e) { var b = e.target.closest("button[data-sido]"); if (b && b.getAttribute("data-sido") !== reg.sido) { found = null; el("hb-addr").value = ""; pick(codesOf(b.getAttribute("data-sido"))[0]); } });
    el("hb-sgg").addEventListener("change", function () { found = null; el("hb-addr").value = ""; pick(el("hb-sgg").value); });
    el("hb-find").addEventListener("submit", function (e) { e.preventDefault(); el("hb-addr").blur(); find(el("hb-addr").value); });
    el("hb-reset").addEventListener("click", function () { state.eq = 0; el("hb-addr").value = ""; pick(code); });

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

  function recents() {
    var L = DC.recent.list().slice(0, 4), h = el("hb-recent"); h.hidden = !L.length;
    h.innerHTML = "<span>최근 검색</span>" + L.map(function (a) { return '<button type="button" class="cx-tag">' + esc(a.replace(/^(서울특별시|경기도|부산광역시|인천광역시) /, "")) + "</button>"; }).join("");
    DC.$$("button", h).forEach(function (b, i) { b.onclick = function () { el("hb-addr").value = L[i]; find(L[i]); }; });
  }

  function fallback() {
    var q = A.rone;
    return { regions: { "11680": { name: "강남구", sido: "서울", grade: "A", baseCase: true, stats: { n: 570, gjShare: 1, mape: 17.3, nNew: 17 }, model: D.model, sale: {},
      rone: { officeName: "도산대로 오피스", officeYield: q.yield["오피스 도산대로"], shops: [["청담 소규모 상가", q.yield["소규모 상가 청담"]], ["청담 중대형 상가", q.yield["중대형 상가 청담"]]], rent: q.rent, rentSrc: q.rentSrc, vacancy: q.vacancy, opex: q.opex, newRent: q.newRent } } } };
  }

  function init() {
    if (window.DC && DC.renderNav) DC.renderNav("hbu");
    R = window.RE && window.RE.REcalc2; G = window.RE && window.RE.REregion;
    if (!R || !G) { fail("계산식을 불러오지 못했습니다. 새로고침해 주세요."); return; }
    var get = function (f) { return DC.fetchData(f).then(function (r) { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); }); };
    // 지역 자료를 못 받아도 강남구 대표 사례는 보이게 한다
    Promise.all([get("hbu.json"), get("hbu_regions_v15.json").catch(function () { return null; })]).then(function (x) {
      D = x[0]; A = D.assump; S0 = D.site; Z = x[1];
      if (!Z || G.check(Z).some(function (t) { return /regions가 없음/.test(t); })) Z = fallback();
      else { G.check(Z).forEach(function (t) { console.warn("[hbu] 지역 자료 확인: " + t); }); if (!Z.regions["11680"]) Z.regions["11680"] = fallback().regions["11680"]; }
      bind(); recents();
      var q = new URLSearchParams(location.search), c = q.get("sgg"), a = q.get("address");
      pick(Z.regions[c] ? c : "11680");
      if (a) { el("hb-addr").value = a; find(a); }
    }).catch(function () {
      fail("30종 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.");
    });
  }

  if (DOC.readyState === "loading") DOC.addEventListener("DOMContentLoaded", init);
  else init();
})();
