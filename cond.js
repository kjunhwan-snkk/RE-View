/* 알이뷰 REview · 겹쳐 고르는 거래 조건. 실거래와 시장분석이 같은 조건을 쓴다.
 * 한 묶음 안에서는 하나라도 맞으면, 묶음끼리는 모두 맞아야 남는다. 주소의 c= 에 담겨 다른 메뉴로 넘어간다 */
(function () {
  "use strict";
  var EOK = 10000, PY = DC.PY, Y = new Date().getFullYear();
  function range(key, name, get, edges, unit) {
    return { key: key, name: name, get: get, opts: edges.slice(0, -1).map(function (lo, i) { var hi = edges[i + 1]; return { id: String(i), lo: lo, hi: hi, t: (lo ? lo.toLocaleString("ko-KR") : "") + "~" + (hi === Infinity ? "" : hi.toLocaleString("ko-KR")) + unit }; }), hit: function (d, o) { var v = get(d); return v != null && v >= o.lo && v < o.hi; } };
  }
  var ZONES = [["r1", "전용·1종주거", /전용주거|제1종일반/], ["r2", "2종주거", /제2종일반/], ["r3", "3종주거", /제3종일반/], ["qj", "준주거", /준주거/], ["cm", "상업", /상업/], ["in", "공업", /공업/], ["gr", "녹지·관리", /녹지|관리|농림|자연환경/]];
  var G = [
    range("p", "거래금액", function (d) { return d.p / EOK; }, [0, 30, 50, 100, 300, Infinity], "억"),
    range("l", "대지", function (d) { return d.la > 0 ? d.la / PY : null; }, [0, 50, 100, 200, 500, Infinity], "평"),
    range("b", "연면적", function (d) { return d.ba > 0 ? d.ba / PY : null; }, [0, 50, 100, 200, 300, 500, 1000, 3000, Infinity], "평"),
    range("a", "연식", function (d) { return d.yb > 0 ? Math.max(0, Y - d.yb) : null; }, [0, 6, 11, 21, 31, Infinity], "년"),
    { key: "y", name: "준공", get: function (d) { return d.yb > 0 ? d.yb : null; }, opts: [{ id: "20", t: "2020년 이후", lo: 2020, hi: 9999 }, { id: "10", t: "2010년대", lo: 2010, hi: 2020 }, { id: "00", t: "2000년대", lo: 2000, hi: 2010 }, { id: "90", t: "1990년대 이전", lo: 0, hi: 2000 }], hit: function (d, o) { return d.yb >= o.lo && d.yb < o.hi; } },
    { key: "z", name: "용도지역", get: function (d) { return d.zone || null; }, opts: ZONES.map(function (z) { return { id: z[0], t: z[1], re: z[2] }; }), hit: function (d, o) { return !!d.zone && o.re.test(d.zone); } },
    { key: "k", name: "유형", get: function (d) { return d.k; }, opts: [{ id: "g", t: "건물" }, { id: "t", t: "토지" }], hit: function (d, o) { return o.id === "t" ? d.k === "토지" : d.k !== "토지"; } }
  ];
  G[3].opts.forEach(function (o, i) { o.t = ["5년 이내", "6~10년", "11~20년", "21~30년", "30년 초과"][i]; });
  G[0].opts[0].t = "30억 미만"; G[0].opts[4].t = "300억 이상"; G[1].opts[0].t = "50평 미만"; G[1].opts[4].t = "500평 이상"; G[2].opts[0].t = "50평 미만"; G[2].opts[7].t = "3,000평 이상";

  function on(C, g) { return g.opts.filter(function (o) { return (C[g.key] || []).indexOf(o.id) >= 0; }); }
  function match(d, C, skip) { return G.every(function (g) { if (g.key === skip) return true; var s = on(C, g); return !s.length || s.some(function (o) { return g.hit(d, o); }); }); }
  function groups(C) { return G.filter(function (g) { return on(C, g).length; }); }
  function encode(C) { return groups(C).map(function (g) { return g.key + ":" + on(C, g).map(function (o) { return o.id; }).join("."); }).join("_"); }
  function decode(s) { var C = {}; String(s || "").split("_").forEach(function (x) { var p = x.split(":"), g = G.filter(function (y) { return y.key === p[0]; })[0]; if (g && p[1]) { var v = p[1].split(".").filter(function (i) { return g.opts.some(function (o) { return o.id === i; }); }); if (v.length) C[g.key] = v; } }); return C; }
  function text(C, g) { return on(C, g).map(function (o) { return o.t; }).join(", "); }
  /* 고른 조건 때문에 값이 비어 빠진 거래 수 */
  function dropped(rows, C) { var gs = groups(C); return rows.filter(function (d) { return gs.some(function (g) { return g.get(d) == null; }); }).length; }

  /* 고른 조건 줄: 누르면 그 묶음만 풀린다 */
  function bar(host, C, change) {
    var gs = groups(C); host.hidden = !gs.length;
    host.innerHTML = gs.map(function (g) { return '<button type="button" class="cx-tag" data-k="' + g.key + '" aria-label="' + g.name + ' 조건 풀기"><span>' + g.name + "</span> " + DC.esc(text(C, g)) + '<i aria-hidden="true">×</i></button>'; }).join("");
    DC.$$(".cx-tag", host).forEach(function (b) { b.onclick = function () { var n = JSON.parse(JSON.stringify(C)); delete n[b.getAttribute("data-k")]; change(n); }; });
  }

  /* 고르는 창. rows: 지역과 기간만 거른 거래. 건수는 다른 묶음 조건을 넣은 채로 센다 */
  function sheet(rows, C, ok) {
    var D = JSON.parse(JSON.stringify(C)), back = document.activeElement, host = document.createElement("div");
    host.className = "cx-bg"; host.innerHTML = '<div class="cx-sh" role="dialog" aria-modal="true" aria-label="거래 조건"><h2>거래 조건</h2><p class="cx-help">같은 줄은 하나라도 맞으면, 다른 줄끼리는 모두 맞아야 남습니다.</p><div class="cx-body"></div><div class="cx-foot"><button type="button" class="x">모두 풀기</button><button type="button" class="ok"></button></div></div>';
    document.body.appendChild(host); var of = document.body.style.overflow; document.body.style.overflow = "hidden";
    if (DC.overlayOpen) DC.overlayOpen(host);
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      document.body.style.overflow = of; document.removeEventListener("keydown", key); if (back && back.focus) back.focus();
      if (DC.overlayClose) DC.overlayClose(host, function () { host.remove(); }); else host.remove();
    }
    function key(e) { if (e.key === "Escape") close(); if (e.key === "Tab") { var f = DC.$$("button", host), a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } }
    function draw(focus) {
      DC.$(".cx-body", host).innerHTML = G.map(function (g) {
        var L = rows.filter(function (d) { return match(d, D, g.key); });
        return "<h3>" + g.name + '</h3><div class="cx-opts" role="group" aria-label="' + g.name + '">' + g.opts.map(function (o) { var s = (D[g.key] || []).indexOf(o.id) >= 0, n = L.filter(function (d) { return g.hit(d, o); }).length; return '<button type="button" data-g="' + g.key + '" data-o="' + o.id + '" aria-pressed="' + s + '"' + (n || s ? "" : ' class="zero"') + ">" + o.t + '<small class="num">' + DC.num(n) + "</small></button>"; }).join("") + "</div>";
      }).join("");
      var left = rows.filter(function (d) { return match(d, D); }).length, no = dropped(rows, D);
      DC.$(".ok", host).textContent = DC.num(left) + "건 보기"; DC.$(".cx-help", host).textContent = "같은 줄은 하나라도 맞으면, 다른 줄끼리는 모두 맞아야 남습니다." + (no ? " 고른 항목이 비어 있는 거래 " + DC.num(no) + "건은 빠집니다." : "");
      DC.$$(".cx-opts button", host).forEach(function (b) { b.onclick = function () { var k = b.getAttribute("data-g"), o = b.getAttribute("data-o"), a = (D[k] || []).slice(), i = a.indexOf(o); if (i >= 0) a.splice(i, 1); else a.push(o); if (a.length) D[k] = a; else delete D[k]; var t = DC.$(".cx-sh", host).scrollTop; draw(k + o); DC.$(".cx-sh", host).scrollTop = t; }; if (focus === b.getAttribute("data-g") + b.getAttribute("data-o")) b.focus({ preventScroll: true }); });
    }
    draw(); DC.$(".x", host).onclick = function () { D = {}; draw(); }; DC.$(".ok", host).onclick = function () { if (closed) return; ok(D); close(); };
    host.onclick = function (e) { if (e.target === host) close(); }; document.addEventListener("keydown", key); DC.$(".ok", host).focus({ preventScroll: true });
  }
  DC.cond = { match: match, groups: groups, encode: encode, decode: decode, text: text, dropped: dropped, bar: bar, sheet: sheet, GROUPS: G };
})();
