/* 시장분석 맨 위 '시장 국면' 칸. 자료는 scripts/build_market_flow.py 가 만든 data/market_flow.json */
(function () {
  "use strict";
  var D = null, wait = null, tab = "gu";
  var WORD = { down: "내림", up: "오름", none: "방향 불확실", low: "거래 부족" };
  function pct(v) { if (Math.abs(v) < .005) return "0%"; return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(0) + "%"; }
  function cls(v) { return v > 0 ? "up" : v < 0 ? "dn" : "flat"; }
  function hf(h) { return h.slice(2, 4) + (h.slice(4) === "H1" ? "상" : "하"); }
  function dirOf(p) { return !p || p.chg == null ? "low" : p.dir; }
  function volChg(v) { return v[1] ? v[0] / v[1] - 1 : null; }
  /* 신호 넷: 금리, 기업심리(전국 공통), 거래량, 가격. 셋 이상이 같은 쪽이고, 그 구의 거래량과 가격이 둘 다 같은 쪽일 때만 우위라고 한다 */
  function judge(g) {
    var m = D.macro, r = m.rate.now - m.rate.before, s = m.sentiment.now - m.sentiment.before, v = volChg(g.vol), enough = g.vol[0] + g.vol[1] >= 40, d = dirOf(g.price);
    var S = [{ k: "금리", d: r >= .25 ? -1 : r <= -.25 ? 1 : 0, t: m.rate.before.toFixed(2) + " → " + m.rate.now.toFixed(2) + "%" },
      { k: "기업심리", d: s <= -2 ? -1 : s >= 2 ? 1 : 0, t: m.sentiment.before + " → " + m.sentiment.now },
      { k: "거래량", d: !enough || v == null ? null : v <= -.1 ? -1 : v >= .1 ? 1 : 0, t: g.vol[1] + " → " + g.vol[0] + "건" },
      { k: "가격", d: d === "low" ? null : d === "down" ? -1 : d === "up" ? 1 : 0, t: d === "low" ? "거래 부족" : pct(g.price.chg) }];
    var n = S.filter(function (x) { return x.d === -1; }).length, u = S.filter(function (x) { return x.d === 1; }).length, both = function (d) { return S[2].d === d && S[3].d === d; };
    return { S: S, call: S[2].d == null || S[3].d == null ? "판단 보류" : n >= 3 && both(-1) ? "매수자 우위" : u >= 3 && both(1) ? "매도자 우위" : "균형" };
  }
  function say(g, J) {
    var d = dirOf(g.price), v = volChg(g.vol), y = g.price && g.price.y2, a;
    a = d === "low" ? "가격을 비교할 거래가 모자랍니다" : d === "none" ? "최근 1년 가격은 한쪽으로 단정하기 어렵습니다" : "가격이 1년 전보다 " + (d === "down" ? "내렸습니다" : "올랐습니다");
    if (d === "none" && y && (y.dir === "up" || y.dir === "down")) a += ". 2년 전과 비교하면 " + (y.dir === "up" ? "올랐습니다" : "내렸습니다");
    return a + (v == null || g.vol[0] + g.vol[1] < 40 ? "." : ". 거래는 " + (v <= -.1 ? "줄었습니다." : v >= .1 ? "늘었습니다." : "비슷합니다."));
  }
  function chart(p) {
    var s = p.s, W = 560, H = 176, l = 14, r = 14, t = 26, b = 42, vs = s.map(function (x) { return x[1]; }), lo = Math.min.apply(0, vs), hi = Math.max.apply(0, vs), pad = Math.max(4, (hi - lo) * .15); lo -= pad; hi += pad;
    var X = function (i) { return l + 14 + (W - l - r - 28) * i / (s.length - 1); }, Y = function (v) { return t + (H - t - b) * (hi - v) / (hi - lo); }, o = "";
    o += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + (H - b) + '" y2="' + (H - b) + '" stroke="#d3e0d8"/>';
    o += '<polyline fill="none" stroke="#2e7d5b" stroke-width="2.5" stroke-linejoin="round" points="' + s.map(function (x, i) { return X(i).toFixed(1) + "," + Y(x[1]).toFixed(1); }).join(" ") + '"/>';
    s.forEach(function (x, i) {
      var z = i === s.length - 1, few = x[2] < 30;
      o += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(x[1]).toFixed(1) + '" r="' + (z ? 6 : 4) + '" fill="' + (few ? "#fff" : z ? "#112b23" : "#2e7d5b") + '" stroke="' + (z ? "#112b23" : "#2e7d5b") + '" stroke-width="2"/>' +
        '<text x="' + X(i).toFixed(1) + '" y="' + (Y(x[1]) - 12).toFixed(1) + '" text-anchor="middle" font-size="14" font-weight="' + (z ? 700 : 400) + '" fill="#13251e">' + x[1].toFixed(0) + "</text>" +
        '<text x="' + X(i).toFixed(1) + '" y="' + (H - b + 18) + '" text-anchor="middle" font-size="13" fill="#486157">' + hf(x[0]) + '</text><text x="' + X(i).toFixed(1) + '" y="' + (H - b + 35) + '" text-anchor="middle" font-size="12" fill="#5d746a">' + x[2] + "건</text>";
    });
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="반기별 가격 흐름">' + o + "</svg>";
  }
  function bar(p) { /* 95% 구간을 한 줄로: 가운데 세로선이 변화 없음 */
    if (!p || p.chg == null) return '<span class="fl-none">' + (p ? p.n_old + "·" + p.n_cur + "건" : "-") + "</span>";
    var x = function (v) { return Math.max(0, Math.min(100, 50 + v * 160)); };
    return '<span class="fl-bar" title="95% 구간 ' + pct(p.lo) + " ~ " + pct(p.hi) + '"><i style="left:' + x(p.lo) + "%;width:" + (x(p.hi) - x(p.lo)) + '%"></i><b class="' + p.dir + '" style="left:' + x(p.chg) + '%"></b></span>';
  }
  function guTable(sg) {
    var L = Object.keys(D.gu).map(function (c) { return [c, D.gu[c]]; }).sort(function (a, b) { var k = function (g) { return g.price && g.price.chg != null ? 1 : 0; }; return k(b[1]) - k(a[1]) || b[1].vol[0] - a[1].vol[0]; });
    return '<div class="fl-r hd"><span>구</span><span>95% 구간</span><span>1년 가격</span><span>거래</span><span>법인</span><span>배수</span></div>' + L.map(function (q, i) {
      var g = q[1], p = g.price, v = volChg(g.vol);
      return '<button type="button" class="fl-r' + (q[0] === sg ? " active" : "") + (i >= 8 ? " fl-x" : "") + '" data-g="' + q[0] + '"><span>' + g.name + "</span>" + bar(p) +
        "<span>" + (p && p.chg != null ? '<b class="num ' + (p.dir === "none" || p.dir === "low" ? "flat" : cls(p.chg)) + '">' + pct(p.chg) + "</b>" : '<small class="flat">거래 부족</small>') + "</span>" +
        '<span class="num">' + g.vol[0] + '건<small class="' + (v == null ? "" : cls(v)) + '">' + (v == null ? "" : pct(v)) + "</small></span>" +
        '<span class="num">' + (g.corp[1] ? Math.round(g.corp[0] / g.corp[1] * 100) + "%" : "-") + '</span><span class="num">' + (g.mult ? g.mult.q[1].toFixed(1) + "배" : "-") + "</span></button>";
    }).join("");
  }
  function odd(sg) {
    var L = D.odd.filter(function (o) { return sg === "all" || o[0] === sg; }), n = L.length; L = L.slice(0, 8);
    if (!n) return '<p class="st-note">최근 6개월에는 해당하는 거래가 없습니다.</p>';
    return L.map(function (o) { var a = Number(o[1].slice(11, 15)), b = Number(o[1].slice(15)); return '<a class="fl-o" href="address.html?address=' + encodeURIComponent("서울특별시 " + D.gu[o[0]].name + " " + o[5] + " " + a + (b ? "-" + b : "")) + '"><span><b>' + (sg === "all" ? D.gu[o[0]].name + " " : "") + o[5] + " " + a + (b ? "-" + b : "") + "</b><small>" + o[2].replace(/-/g, ".") + '</small></span><span class="num">' + DC.fmtEok(o[3]) + '</span><span class="num fl-t ' + (o[4] > 1 ? "up" : "dn") + '">' + o[4].toFixed(2) + "배</span></a>"; }).join("") +
      '<p class="st-note">비슷한 거래로 만든 추정가와 견준 배수입니다. 1.4배 이상이거나 0.65배 이하인 ' + n + "건 가운데 " + L.length + "건입니다. 추정가의 오차가 " + Math.round(D.odd_err * 100) + "% 안팎이라, 값보다 이유를 찾아볼 거래로 보십시오.</p>";
  }
  function again(p) { /* 가격검토 정식 산식으로 다시 잰 값 */
    var a = p.ck, b = p.y2 && p.y2.ck, f = function (t, x) { return t + ' <b class="' + cls(x.chg) + '">' + pct(x.chg) + "</b> (" + pct(x.lo) + " ~ " + pct(x.hi) + ")"; };
    return a || b ? '<p class="st-note">가격검토 산식으로 다시 재면 ' + [a && f("1년 전보다", a), b && f("2년 전보다", b)].filter(Boolean).join(" · ") + "입니다. 두 계산의 방향이 같을 때만 올랐다거나 내렸다고 적습니다.</p>" : "";
  }
  function head(sg) {
    if (sg !== "all") {
      var g = D.gu[sg], J = judge(g), p = g.price;
      return '<div class="fl-top"><span class="fl-call ' + (J.call === "매수자 우위" ? "b" : J.call === "매도자 우위" ? "s" : "") + '">' + J.call + "</span><p>" + say(g, J) + "</p></div>" +
        '<div class="fl-sig">' + J.S.map(function (x) { return "<div><span>" + x.k + '</span><strong class="num">' + x.t + '</strong><em class="' + (x.d === -1 ? "dn" : x.d === 1 ? "up" : "") + '">' + (x.d === -1 ? "▼ 나빠짐" : x.d === 1 ? "▲ 좋아짐" : x.d === 0 ? (x.k === "가격" ? "단정 못함" : "변화 작음") : "판단 제외") + "</em></div>"; }).join("") + "</div>" +
        (p && p.s ? '<div class="fl-ch"><div class="fl-h"><b>가격 흐름 참고</b><small>첫 반기 = 100</small></div>' + chart(p) +
          '<p class="st-note">1년 전보다 <b class="' + cls(p.chg) + '">' + pct(p.chg) + "</b> (95% 구간 " + pct(p.lo) + " ~ " + pct(p.hi) + ")" + (p.y2 ? " · 2년 전보다 <b class=\"" + cls(p.y2.chg) + '">' + pct(p.y2.chg) + "</b> (" + pct(p.y2.lo) + " ~ " + pct(p.y2.hi) + ")" : "") + ". 마지막 반기는 신고가 더 들어올 수 있습니다.</p>" + again(p) + "</div>" : "");
    }
    var A = Object.keys(D.gu).map(function (c) { return D.gu[c]; }), nm = function (f) { return A.filter(f).map(function (g) { return g.name; }); }, dn = nm(function (g) { return dirOf(g.price) === "down"; }), up = nm(function (g) { return dirOf(g.price) === "up"; }), b = nm(function (g) { return judge(g).call === "매수자 우위"; }), w = A.reduce(function (s, g) { return [s[0] + g.vol[0], s[1] + g.vol[1]]; }, [0, 0]), y2 = nm(function (g) { return g.price && g.price.y2 && g.price.y2.dir === "up" && dirOf(g.price) !== "up"; });
    return '<div class="fl-top"><p>최근 1년 동안 가격이 뚜렷하게 ' + (dn.length ? "내린 구는 <b>" + dn.join(", ") + "</b>입니다" : "내린 구는 없습니다") + (up.length ? ". 오른 구는 <b>" + up.join(", ") + "</b>입니다" : ". 뚜렷하게 오른 구는 없습니다") + "." + (y2.length ? " 2년 전과 비교하면 <b>" + y2.join(", ") + "</b>가 올랐습니다." : "") + " 서울 거래는 " + w[1] + "건에서 " + w[0] + "건으로 " + Math.abs((w[0] / w[1] - 1) * 100).toFixed(0) + "% " + (w[0] < w[1] ? "줄었습니다" : "늘었습니다") + ".</p></div>" +
      (b.length ? '<p class="fl-b"><span class="fl-call b">매수자 우위</span> ' + b.join(", ") + "</p>" : "");
  }
  function draw(el, sido, sg, pick) {
    el.hidden = false;
    if (sido !== "서울" || (sg !== "all" && !D.gu[sg])) { el.innerHTML = '<div class="st-h"><h2>시장 국면</h2></div><p class="st-note" style="margin:0">지금은 서울 25개 구만 제공합니다. 지역을 서울로 바꾸면 볼 수 있습니다.</p>'; return; }
    el.innerHTML = '<div class="st-h"><h2>' + (sg === "all" ? "서울" : D.gu[sg].name) + ' 시장 국면</h2><small>' + D.latest.replace(/-/g, ".") + " 기준</small></div>" + head(sg) +
      '<div class="sg-seg fl-seg" role="group" aria-label="표 선택"><button type="button" data-t="gu"' + (tab === "gu" ? ' class="on"' : "") + '>구별 비교</button><button type="button" data-t="odd"' + (tab === "odd" ? ' class="on"' : "") + ">눈에 띄는 거래</button></div><div>" +
      (tab === "gu" ? '<div class="fl-list">' + guTable(sg) + '</div><button type="button" class="st-btn" data-more>25개 구 모두 보기</button>' : odd(sg)) + "</div>" +
      '<details class="st-more"><summary>계산 방법 ' + DC.icoChev + "</summary><p>가격은 공시지가, 대지면적, 용적률, 건물 나이, 용도지역을 같게 맞춘 뒤 남는 시점의 차이입니다. 공식 지수가 아닙니다. 두 반기 모두 30건 이상이고 우연으로 보기 어려우며(99% 구간), 가격검토 산식으로 다시 재어도(95% 구간) 같은 방향일 때만 올랐다거나 내렸다고 적습니다. 막대는 95% 구간, 가운데 선은 변화 없음입니다.</p><p>거래량은 신고가 덜 끝난 마지막 달을 빼고 " + D.vol_from + "~" + D.vol_to + "월을 1년 전 같은 달과 비교했습니다. 법인은 최근 1년 건물 거래의 법인 매수 비중, 배수는 최근 2년 거래가를 공시지가로 나눈 가운데 값입니다. 토지만의 거래는 뺐습니다. 이 칸은 화면 위의 기간·금액 조건을 따르지 않습니다.</p><p>매수자 우위는 금리, 기업심리, 거래량, 가격 가운데 셋 이상이 나빠지고 그 구의 거래량과 가격이 모두 나빠졌을 때만 적습니다. 매도자 우위는 그 반대입니다. 거래가 모자라 가격이나 거래량을 비교할 수 없으면 판단을 보류합니다. 자료: 국토교통부 실거래가, " + D.macro.rate.src + ", " + D.macro.sentiment.src + ".</p></details>";
    el.onclick = function (e) {
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.t) { tab = t.dataset.t; draw(el, sido, sg, pick); } else if (t.dataset.g) pick(t.dataset.g === sg ? "all" : t.dataset.g); else if (t.hasAttribute("data-more")) { el.querySelector(".fl-list").classList.add("all"); t.remove(); }
    };
  }
  DC.flow = function (el, sido, sg, pick) {
    if (D) return draw(el, sido, sg, pick);
    wait = [el, sido, sg, pick];
    if (DC.flow.on) return; DC.flow.on = true;
    DC.fetchData("market_flow.json").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) { D = j; draw.apply(null, wait); }).catch(function () { el.hidden = true; });
  };
})();
