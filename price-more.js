/* 가격검토의 '다른 방법으로 본 가격': 임대수익 환산과 타사 추정가 비교. 알이뷰 가격 계산에는 넣지 않는다.
   자료는 scripts/build_income.py 가 만든 data/income.json. 타사 추정가는 이 기기(localStorage)에만 남긴다. */
(function () {
  "use strict";
  var D = null, T = null, EL = null, prem = .3, rent = null, edit = false, open = {}, LOAN = null;
  var ZONE = { "11680": "강남", "11650": "강남", "11110": "도심", "11140": "도심", "11440": "영등포신촌", "11560": "영등포신촌" }, KN = { s: "소규모 상가", m: "중대형 상가", o: "오피스" };
  var CO = ["밸류맵", "부동산플래닛", "공간의가치", "하우스밸류", "로토스", "퍼플렉시티"];
  function n0(v) { return Math.round(v).toLocaleString("ko-KR"); }
  function pc(v) { return Math.abs(v) < .005 ? "0%" : (v > 0 ? "+" : "−") + Math.abs(v * 100).toFixed(0) + "%"; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* 오피스: 업무용 6층 이상. 소규모: 2층 이하 330㎡ 이하. 나머지는 중대형 상가(한국부동산원 구분을 따름) */
  function kind(t) { return /업무/.test(t.use || "") && t.floors >= 6 ? "o" : t.floors <= 2 && t.ba <= 330 ? "s" : "m"; }
  function area(t, k) {
    var c = []; Object.keys(D.m).forEach(function (n) { var x = D.m[n]; if (x.xy && x.v[k]) c.push([Math.hypot((t.lat - x.xy[0]) * 111, (t.lng - x.xy[1]) * 88.3), n]); });
    c.sort(function (a, b) { return a[0] - b[0]; });
    if (t.lat && c.length && c[0][0] <= 1.5) return { n: c[0][1].split(">").pop(), d: c[0][0], v: D.m[c[0][1]].v[k] };
    var z = ZONE[t.sg] || "기타"; if (!D.m[z] || !D.m[z].v[k]) z = "서울"; return { n: z === "서울" ? "서울 평균" : z + " 권역 평균", d: null, v: D.m[z].v[k] };
  }
  function calc(t) {
    var k = kind(t), a = area(t, k), noi = rent ? rent * (1 - a.v[2] / 100) : t.ba * a.v[0] / 1e5, f = function (p) { return noi / ((a.v[1] + p) / 100); };
    return { k: k, a: a, noi: noi, y: a.v[1], f: f, v: f(prem) };
  }
  DC.incomeCalc = function (d, t) { D = d; prem = .3; rent = null; return calc(t); };
  function income(t, c) {
    var q = c.a.v[4], need = c.noi / t.est * 100;
    return '<div class="pm-v"><strong class="num">' + n0(c.v) + "억</strong><span>위험 가산을 0.5%p에서 0까지 바꾸면 " + n0(c.f(.5)) + "억 ~ " + n0(c.f(0)) + "억</span></div>" +
      '<p class="pm-s">연 순수익 ' + c.noi.toFixed(1) + "억을 알이뷰 가격 " + n0(t.est) + "억으로 나누면 수익률이 <b>" + need.toFixed(1) + "%</b>입니다." + (LOAN ? " 기업 대출금리 " + LOAN.toFixed(2) + "%보다 " + (need < LOAN ? "낮아, 대출을 끼고 임대수익만 보는 매수자에게는 부담스러운 가격입니다." : "높습니다.") : "") + "</p>" +
      '<dl class="pm-d"><div><dt>상권</dt><dd>' + c.a.n + (c.a.d == null ? "" : "<small>약 " + c.a.d.toFixed(1) + "km</small>") + "</dd></div><div><dt>비교 유형</dt><dd>" + KN[c.k] + "</dd></div>" +
      "<div><dt>연 순수익</dt><dd>" + c.noi.toFixed(1) + "억<small>" + (rent ? "실제 임대료 − 경비 " + c.a.v[2].toFixed(0) + "%" : "연면적 ㎡당 " + (c.a.v[0] / 10).toFixed(1) + "만원") + "</small></dd></div><div><dt>지역 수익률</dt><dd>" + c.y.toFixed(2) + "%<small>+ 가산 " + prem.toFixed(1) + "%p</small></dd></div>" +
      "<div><dt>공실률</dt><dd>" + (c.a.v[3] < 0 ? "-" : c.a.v[3].toFixed(1) + "%") + "</dd></div><div><dt>기준</dt><dd>" + q.slice(0, 4) + "년 " + q.slice(5) + "분기</dd></div></dl>" +
      '<div class="pm-in"><div class="sg-seg" role="group" aria-label="위험 가산">' + [0, .3, .5].map(function (p) { return '<button type="button" data-p="' + p + '"' + (p === prem ? ' class="on"' : "") + ">" + (p ? "+" + p + "%p" : "가산 없음") + "</button>"; }).join("") + '</div><label>실제 연 임대료 <input type="number" inputmode="decimal" min="0" step="0.1" data-rent value="' + (rent || "") + '" placeholder="모르면 비움"> 억</label></div>';
  }
  function key() { return "rv-est-" + T.pnu; }
  function saved() { try { return JSON.parse(localStorage.getItem(key()) || "null") || T.ai || []; } catch (e) { return T.ai || []; } }
  function keep(L) { T.ai = L; try { localStorage.setItem(key(), JSON.stringify(L)); } catch (e) { } }
  function others(t, c) {
    var L = saved().slice().sort(function (a, b) { return b.v - a.v; }), all = L.map(function (x) { return x.v; }).concat(t.est, t.lo, t.hi, c ? c.v : [], t.ask || []), lo = Math.min.apply(0, all), hi = Math.max.apply(0, all), p = (hi - lo) * .07; lo -= p; hi += p;
    var X = function (v) { return ((v - lo) / (hi - lo) * 100).toFixed(1); }, g = t.gongsi * t.la / 1e8 || 0;
    var band = '<i class="bd" style="left:' + X(t.lo) + "%;width:" + (X(t.hi) - X(t.lo)) + '%"></i>' + (t.ask ? '<i class="ak" style="left:' + X(t.ask) + '%"></i>' : "");
    var row = function (n, s, v, k) { return '<div class="pm-r ' + k + '"><span>' + esc(n) + (s ? "<small>" + esc(s) + "</small>" : "") + '</span><span class="tr">' + band + '<b style="left:' + X(v) + '%"></b></span><span class="num">' + n0(v) + '</span><span class="num">' + (g ? (v / g).toFixed(2) : "-") + '</span><span class="num">' + (k === "me" ? "기준" : pc(v / t.est - 1)) + "</span></div>"; };
    var v = L.map(function (x) { return x.v; }), mid = v.length ? v.slice().sort(function (a, b) { return a - b; }) : [], m = mid.length ? (mid[(mid.length - 1) >> 1] + mid[mid.length >> 1]) / 2 : 0;
    return (L.length > 1 ? '<p class="pm-s">' + L.length + "곳의 추정가는 " + n0(mid[0]) + "억에서 " + n0(mid[mid.length - 1]) + "억 사이이고 가운데 값은 <b>" + n0(m) + "억</b>입니다. 알이뷰 가격" + (Math.abs(m / t.est - 1) < .005 ? "과 거의 같습니다" : "보다 " + Math.abs((m / t.est - 1) * 100).toFixed(0) + "% " + (m > t.est ? "높습니다" : "낮습니다")) + ".</p>" : L.length ? '<p class="pm-s">' + esc(L[0].n) + " 추정가는 <b>" + n0(L[0].v) + "억</b>으로 알이뷰 가격" + (Math.abs(L[0].v / t.est - 1) < .005 ? "과 거의 같습니다" : "보다 " + Math.abs((L[0].v / t.est - 1) * 100).toFixed(0) + "% " + (L[0].v > t.est ? "높습니다" : "낮습니다")) + ". 다른 곳의 값도 넣으면 함께 비교합니다.</p>" : '<p class="pm-s">조회한 추정가를 넣으면 알이뷰 가격과 나란히 비교합니다.</p>') +
      '<div class="pm-k"><span><i class="bd"></i>알이뷰 범위</span>' + (t.ask ? '<span><i class="ak"></i>매도 호가 ' + n0(t.ask) + "억</span>" : "") + '</div><div class="pm-l"><div class="pm-r hd"><span>출처</span><span></span><span>억원</span><span>공시<br>배수</span><span>차이</span></div>' + row("알이뷰", "", t.est, "me") + L.map(function (x) { return row(x.n, x.o, x.v, ""); }).join("") + (c ? row("임대수익 환산", "가산 " + prem.toFixed(1) + "%p", c.v, "in") : "") + "</div>" +
      (edit ? '<form class="pm-f"><select aria-label="출처">' + CO.concat("직접 입력").map(function (x) { return "<option>" + x + "</option>"; }).join("") + '</select><input type="text" placeholder="이름" aria-label="직접 입력할 이름" hidden><input type="number" inputmode="decimal" min="0" step="0.1" placeholder="추정가" aria-label="추정가" required> 억 <button class="st-btn">넣기</button></form>' + (L.length ? '<p class="pm-x">' + L.map(function (x) { return '<button type="button" data-x="' + esc(x.n) + '">' + esc(x.n) + " 지우기</button>"; }).join("") + "</p>" : "") : "") +
      '<button type="button" class="st-btn" data-edit>' + (edit ? "닫기" : "추정가 넣기") + '</button><p class="pm-n">넣은 값은 이 기기에만 저장되고 사이트에는 올라가지 않습니다. 회사마다 조사 시점과 방법이 달라 알이뷰 가격을 여기에 맞추지 않습니다. 정식 감정평가가 아닙니다.</p>';
  }
  function draw() {
    var ok = T.sg.slice(0, 2) === "11" && T.ba > 0, c = ok ? calc(T) : null, L = saved(), v = L.map(function (x) { return x.v; }).sort(function (a, b) { return a - b; }), m = v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : 0;
    var fold = function (k, n, s, val, body) { return '<details class="pm-f1" data-k="' + k + '"' + (open[k] ? " open" : "") + "><summary><span>" + n + "<small>" + s + "</small></span><strong class=\"num\">" + (val ? n0(val) + "억" : "") + '</strong><em class="num">' + (val ? pc(val / T.est - 1) : "") + '</em></summary><div class="pm-c">' + body + "</div></details>"; };
    EL.className = "ad-sec"; EL.innerHTML = '<h3 class="fs-h3" style="font-weight:800; color:var(--brand-navy)">다른 방법으로 본 가격</h3>' + fold("o", "타사 추정가", L.length ? L.length + "곳의 가운데 값" : "조회한 값을 넣어 비교", m, others(T, c)) + (!ok ? "" : fold("i", "임대수익 환산", c.a.n + " 상권 · 가산 " + prem.toFixed(1) + "%p", c.v, income(T, c) + '<details class="pm-h"><summary>계산 방법과 정확도</summary><p>연면적에 그 상권의 최근 4개 분기 순영업소득을 곱하고, 같은 상권의 소득수익률에 위험 가산을 더한 값으로 나눕니다. 상권은 대표 위치가 가장 가까운 곳이며 경계로 정한 것이 아닙니다. 1.5km 안에 없으면 권역 평균을 씁니다.</p><p>서울의 실제 거래 1,607건(2025.8~2026.12)에 대 보니 가운데 오차가 36%로, 알이뷰 가격(14%)보다 훨씬 컸습니다. 섞어도 정확해지지 않아 알이뷰 가격에는 넣지 않았습니다. 임대수익으로 받칠 수 있는 가격을 가늠하는 데만 쓰십시오.</p><p>자료: ' + D.src + ", 한국은행 기업 대출금리.</p></details>"));
    EL.querySelectorAll(".pm-f1").forEach(function (x) { x.ontoggle = function () { open[x.dataset.k] = x.open; }; });
  }
  DC.priceMore = function (el, t) {
    if (!T || T.pnu !== t.pnu) { rent = null; edit = false; open = {}; } EL = el; T = t; var get = function (f) { return DC.fetchData(f).then(function (r) { if (!r.ok) throw 0; return r.json(); }); };
    if (D) draw(); else Promise.all([get("income.json"), get("market_macro.json").catch(function () { return {}; })]).then(function (j) { D = j[0]; LOAN = j[1].loan && j[1].loan.now; draw(); }).catch(function () { EL.hidden = true; });
    el.onclick = function (e) { var b = e.target.closest("button"); if (!b) return; if (b.dataset.p) { prem = +b.dataset.p; draw(); } else if ("edit" in b.dataset) { edit = !edit; draw(); } else if (b.dataset.x) { keep(saved().filter(function (x) { return x.n !== b.dataset.x; })); draw(); } };
    el.onchange = function (e) { if ("rent" in e.target.dataset) { rent = parseFloat(e.target.value) || null; draw(); } else if (e.target.tagName === "SELECT") e.target.nextElementSibling.hidden = e.target.value !== "직접 입력"; };
    el.onsubmit = function (e) { e.preventDefault(); var f = e.target, n = f[0].value === "직접 입력" ? f[1].value.trim() : f[0].value, v = parseFloat(f[2].value); if (!n || !(v > 0)) return; keep(saved().filter(function (x) { return x.n !== n; }).concat({ n: n, v: v })); edit = false; draw(); };
  };
})();
