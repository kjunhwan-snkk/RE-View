/* 알이뷰 지도 「지구단위계획구역」 레이어.
   - 기본 꺼짐. 켤 때 경계와 구역 이름·고시를, 구역을 처음 누를 때 그 구의 용적률·용도 자료를 받는다.
   - 지도에는 화면 안 구역만 그린다. 도형은 클릭을 받지 않게 두고(clickable:false) 지도 클릭 좌표로 구역을 찾으므로
     실거래 핀·대상지 핀이 늘 먼저 눌린다.
   - 지역 추가: REGIONS 에 한 줄 넣고 data/ 에 경계·속성·구별 상세 파일을 두면 된다. */
(function () {
  var DC = window.DC;
  var REGIONS = [
    { id: "seoul", box: [126.73, 37.41, 127.20, 37.72], geo: "udp_seoul.geojson", info: "udp_seoul_info.json", detail: "udp_seoul_d_" }
  ];
  var MIN_ZOOM = 13, COLOR = "#6a3d8f";
  var U = window.UDP = { on: false, map: null, sel: "", opt: {} };
  var zones = [], drawn = {}, R = {}, DT = {}, bound = false, box = null, tapNo = 0;

  function esc(s) { return DC.esc(String(s == null ? "" : s)); }
  function getJson(f) { return DC.fetchData(f).then(function (r) { if (!r.ok) throw new Error(f); return r.json(); }); }
  function hitBox(a, b) { return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]; }
  function viewBox() {
    var b = U.map.getBounds(), s = b.getSW(), n = b.getNE();
    return [s.lng(), s.lat(), n.lng(), n.lat()];
  }
  function loadRegion(g) {
    if (R[g.id]) return R[g.id];
    return (R[g.id] = Promise.all([getJson(g.geo), getJson(g.info)]).then(function (v) {
      v[0].features.forEach(function (f) {
        var co = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates, b = [999, 999, -999, -999];
        co.forEach(function (p) { p[0].forEach(function (q) { b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }); });
        var o = v[1][f.properties.id] || {};
        zones.push({ id: f.properties.id, r: g, co: co, box: b, a: o.a || f.properties.a || 0, n: o.n || f.properties.n || "이름 미확인 구역", i: o });
      });
      zones.sort(function (x, y) { return y.a - x.a; });   // 큰 구역을 먼저 그려 작은 구역이 위에 오게
    }).catch(function (e) { delete R[g.id]; throw e; }));
  }
  function style(z, on) {
    return {
      strokeColor: COLOR, strokeOpacity: on ? 1 : .85, strokeStyle: on ? "solid" : "shortdash",
      strokeWeight: (z >= 17 ? 2 : z >= 15 ? 1.6 : 1.2) + (on ? .8 : 0),
      fillColor: COLOR, fillOpacity: on ? .16 : z >= 15 ? .06 : .1
    };
  }
  function draw() {
    if (!U.map) return;
    var z = U.map.getZoom(), vb = viewBox(), keep = {};
    if (U.on && z >= MIN_ZOOM) zones.forEach(function (o, k) {
      if (!hitBox(o.box, vb)) return;
      keep[o.id] = 1;
      var st = style(z, U.sel === o.id);
      if (drawn[o.id]) { drawn[o.id].setOptions(st); return; }
      st.map = U.map; st.clickable = false; st.zIndex = 5;
      st.paths = [].concat.apply([], o.co).map(function (ring) { return ring.map(function (p) { return new naver.maps.LatLng(p[1], p[0]); }); });
      drawn[o.id] = new naver.maps.Polygon(st);
    });
    Object.keys(drawn).forEach(function (id) { if (!keep[id]) { drawn[id].setMap(null); delete drawn[id]; } });
    note(U.on && z < MIN_ZOOM ? "지도를 조금 더 확대하면 지구단위계획구역이 보입니다" : "");
  }
  function note(t) {
    var w = U.map && document.getElementById("nmap").parentNode, el = document.getElementById("udp-note");
    if (!el && t) { el = document.createElement("div"); el.id = "udp-note"; el.className = "udp-note"; el.setAttribute("role", "status"); w.appendChild(el); }
    if (el) { el.textContent = t; el.hidden = !t; }
  }
  function refresh() {
    if (!U.on) return Promise.resolve();
    var vb = viewBox(), need = REGIONS.filter(function (g) { return hitBox(g.box, vb); });
    if (!need.length) { draw(); note("이 지역의 지구단위계획구역 경계는 아직 준비되지 않았습니다"); return Promise.resolve(); }
    if (need.some(function (g) { return !R[g.id]; })) note("지구단위계획구역 경계를 불러오는 중…");
    return Promise.all(need.map(loadRegion)).then(draw, function () { note("경계를 불러오지 못했습니다. 레이어를 껐다가 다시 켜 주세요"); });
  }
  /* 켜고 끄기. opt.target() = {addr, lat, lng, query} : 지금 보고 있는 대상지 */
  U.toggle = function (map, opt) {
    U.map = map; U.opt = opt || {}; U.on = !U.on;
    if (!bound) { bound = true; naver.maps.Event.addListener(map, "idle", refresh); }
    if (U.on) refresh(); else { U.close(); draw(); }
    return U.on;
  };
  function inRing(x, y, r) {
    for (var c = false, i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    return c;
  }
  function inside(o, lat, lng) {
    return hitBox(o.box, [lng, lat, lng, lat]) && o.co.some(function (p) { return p.reduce(function (c, ring) { return c !== inRing(lng, lat, ring); }, false); });
  }
  U.at = function (lat, lng) { return zones.filter(function (o) { return inside(o, lat, lng); }).reverse(); };   // 작은 구역부터
  /* 지도 클릭 때 부른다. 구역을 눌렀으면 카드를 열고 true */
  U.tap = function (lat, lng) {
    if (!U.on || U.map.getZoom() < MIN_ZOOM) return false;
    var L = U.at(lat, lng);
    if (!L.length) { U.close(); return false; }
    open(L, 0, { lat: lat, lng: lng });
    return true;
  };
  U.close = function () {
    U.sel = ""; tapNo++;
    if (box) box.classList.remove("on");
    if (U.map) draw();
  };

  function py(m2) { return Math.round(m2 / DC.PY).toLocaleString() + "평"; }
  function area(m2) { return '<b class="num">' + py(m2) + '</b> <span class="num">(' + Math.round(m2).toLocaleString() + "㎡)</span>"; }
  function lim(s) { return esc(s).replace(/\s*이하/g, " 이하").replace(/X/g, "×"); }
  function gname(c) { var g = DC.sggMap && DC.sggMap[c]; return g ? g.name : ""; }
  var FLAG = { "갱": ["247호 반영", 0], "불": ["고시와 다름", 1], "비": ["고시와 비교 불가", 0] };
  function farHtml(d, i) {
    if (!d || !d.f) return '<p class="udp-none">' + (i.nw ? "새로 고시된 구역이라 서울시 공개 지도에 아직 수치가 없습니다. " : "") + "개별 시행지침 확인 필요</p>";
    var tot = d.f.reduce(function (s, r) { return s + r[5]; }, 0);
    var row = function (r) {
      var fl = FLAG[r[6]], name = r[6].charAt(0) === "=" ? r[6].slice(1) : "", cnt = r[5] ? r[5].toLocaleString() + "개 획지" + (tot > r[5] ? " (" + Math.round(r[5] / tot * 100) + "%)" : "") : "";
      var wide = Math.max((r[0] || "").length, (r[1] || "").length, (r[2] || "").length) > 13;
      var cell = function (t, v, no) { return "<div><dt>" + t + "</dt><dd" + (v ? "" : ' class="no"') + ">" + (v ? lim(v) : no) + "</dd></div>"; };
      return '<li><div class="udp-rt">' + (name ? esc(name) + (cnt ? " <span>" + cnt + "</span>" : "") : cnt) + (fl ? ' <em class="' + (fl[1] ? "w" : "") + '">' + fl[0] + "</em>" : "") + "</div>" +
        '<dl' + (wide ? ' class="wide"' : "") + ">" + cell("건폐율", r[0], "지침 확인") + cell("기준", r[1], "값 없음") + cell("허용", r[2], "값 없음") + "</dl>" +
        (r[7] ? '<div class="udp-rs">서울시 포털(변경 전): 기준 ' + (lim(r[7][0]) || "없음") + " · 허용 " + (lim(r[7][1]) || "없음") + (r[7][2] ? " · 상한 " + lim(r[7][2]) : "") + "</div>" : "") +
        (r[3] || r[4] ? '<div class="udp-rs">' + (r[3] ? "상한 " + lim(r[3]) : "") + (r[3] && r[4] ? "<br>" : "") + (r[4] ? "높이 " + lim(r[4]) : "") + "</div>" : "") + "</li>";
    };
    var m = d.m, rest = d.f.length - 2;
    return (d.late ? '<p class="udp-mix"><b>원문 확인 필요</b>고시 제2025-247호 뒤에 ' + esc(d.late) + " 고시가 있어, 용적률이 다시 바뀌었는지 확인해야 합니다</p>" : "") +
      (m ? '<p class="udp-mix"><b>' + (d.g ? "일부 획지는 고시 제2025-247호와 다름" : "고시 제2025-247호와 섞여 있음") + " · 원문 확인 필요</b>" + (d.g ? "247호 값 일치·반영 " + m[0] : "변경값과 일치 " + m[0] + " · 변경 전 값 " + m[1]) + " · 고시와 다름 " + m[2] + " · 비교 불가 " + m[3] + "개 획지</p>" : "") +
      '<ul class="udp-far">' + d.f.slice(0, 2).map(row).join("") + "</ul>" +
      (rest > 0 ? '<details class="udp-more"><summary>나머지 ' + rest + '개 조건 보기</summary><ul class="udp-far">' + d.f.slice(2).map(row).join("") + "</ul></details>" : "") +
      '<p class="udp-src">출처: ' + esc(d.s) + (d.v ? ", 시행지침 원문 확인" : "") + (d.g ? " · 기준·허용은 고시 제2025-247호 변경값 " + d.g.toLocaleString() + "개 획지 반영" : d.q ? " · 고시 제2025-247호 변경값 반영" : "") + (d.z ? " · 값이 비어 있는 획지 " + d.z + "개" : "") + "</p>";
  }
  function useHtml(u) {
    if (!u) return '<p class="udp-none">개별 시행지침 확인 필요</p>';
    return [["ban", "불허 용도"], ["des", "지정 용도"], ["rec", "권장 용도"], ["allow", "허용 용도"]].map(function (k) {
      var t = u[k[0]]; if (!t) return "";
      t = t.replace(/\s*\|\|\s*/g, "\n");
      var one = t.replace(/\[[^\]]{1,8}\]\s*/g, "").replace(/(^|\n)\s*[-○·•]\s*/g, "$1").replace(/\n+/g, ", ").slice(0, 60);
      return '<details class="udp-use udp-' + k[0] + '"><summary><b>' + k[1] + "</b><span>" + esc(one) + "</span></summary><div>" + esc(t).replace(/\n/g, "<br>") + "</div></details>";
    }).join("");
  }
  function open(L, k, at) {
    var o = L[k], i = o.i, my = ++tapNo;
    U.sel = o.id; draw();
    if (U.opt.onOpen) U.opt.onOpen();
    if (!box) {
      box = document.createElement("section"); box.className = "udp-card"; box.setAttribute("aria-label", "지구단위계획구역 정보");
      document.getElementById("nmap").parentNode.appendChild(box);
      box.addEventListener("click", function (e) { e.stopPropagation(); });
    }
    var h = i.h, T = U.opt.target ? U.opt.target() : null, mine = T && T.lat && inside(o, T.lat, T.lng);
    box.innerHTML = '<div class="udp-grip" aria-hidden="true"></div><button type="button" class="udp-x" aria-label="닫기">×</button><div class="udp-body">' +
      (L.length > 1 ? '<div class="udp-tabs">' + L.map(function (z, n) { return '<button type="button" data-n="' + n + '"' + (n === k ? ' class="on"' : "") + ">" + esc(z.n.replace(/\s*(제1종)?지구단위계획구?역?\s*$/, "")) + "</button>"; }).join("") + "</div>" : "") +
      '<h3>' + esc(o.n) + "</h3>" + (i.w ? '<span class="udp-badge">용적률 혼재 · 원문 확인 필요</span>' : "") +
      '<p class="udp-meta">' + (esc(gname(i.c)) || "자치구 미확인") + " · " + area(o.a) + "</p>" +
      (i.ga ? '<p class="udp-src">고시 면적은 ' + py(i.ga) + " (" + i.ga.toLocaleString() + "㎡)로 경계 면적과 다름</p>" : "") +
      '<p class="udp-meta">' + (h ? "최근 고시 " + esc(h[0]) + ' <span class="num">(' + esc(h[1].replace(/-/g, ".")) + (h[2] ? " " + esc(h[2]) : "") + ")</span>" : "고시번호 미확인") + "</p>" +
      '<h4>건폐율 · 용적률</h4><div id="udp-far"><p class="udp-none">불러오는 중…</p></div>' +
      '<h4>용도</h4><div id="udp-use"><p class="udp-none">불러오는 중…</p></div>' +
      '<p class="udp-src">경계와 수치는 참고용. 최종 확인은 결정도와 고시 원문으로 하세요.</p></div>' +
      '<div class="udp-foot"><a class="dc-btn dc-btn-navy" id="udp-vol">규모검토로 이동</a></div>';
    box.classList.add("on"); box.querySelector(".udp-body").scrollTop = 0;
    box.querySelector(".udp-x").onclick = U.close;
    DC.$$(".udp-tabs button", box).forEach(function (b) { b.onclick = function () { open(L, Number(b.getAttribute("data-n")), at); }; });
    var a = box.querySelector("#udp-vol");
    function link(addr, qs) {
      a.href = "volume.html?address=" + encodeURIComponent(addr) + (qs || "");
      a.innerHTML = "규모검토로 이동 <span>" + esc(addr.replace(/^(서울특별시|경기도|인천광역시)\s+\S+구?\s*/, "")) + "</span>"; a.removeAttribute("aria-disabled");
    }
    if (mine) link(T.addr, T.query);          // 보고 있던 대상지가 이 구역 안이면 주소·필지 구성을 그대로 넘긴다
    else {
      a.innerHTML = "규모검토로 이동 <span>누른 위치 확인 중</span>"; a.setAttribute("aria-disabled", "true");
      DC.reverseGeocode(at.lat, at.lng, function (r) {
        if (my !== tapNo) return;
        var ad = r && (r.jibun || r.addr);
        if (ad && /\d/.test(ad)) link(ad, "&lat=" + at.lat.toFixed(6) + "&lng=" + at.lng.toFixed(6));
        else a.innerHTML = "번지를 찾지 못함 <span>건물이나 필지 위를 다시 눌러 주세요</span>";
      });
    }
    var g = o.r, dk = g.id + i.c;
    DT[dk] = DT[dk] || getJson(g.detail + i.c + ".json").catch(function () { DT[dk] = null; return null; });
    DT[dk].then(function (d) {
      if (my !== tapNo) return;
      var x = d && (d[o.id] || {}), er = '<p class="udp-none">자료를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요</p>';
      document.getElementById("udp-far").innerHTML = d ? farHtml(x, i) : er;
      document.getElementById("udp-use").innerHTML = d ? useHtml(x.u) : er;
    });
  }
})();
