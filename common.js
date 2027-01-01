(function (window) {
  "use strict";

  var PY = 3.305785;
  var CLIENT_ID = "mqwnedvvcz";
  var GEO_LS_KEY = "dealchecker_geo_v1";
  var SIDO_FULL = { "서울": "서울특별시", "경기": "경기도", "인천": "인천광역시" };

  var DC = {
    CLIENT_ID: CLIENT_ID,
    PY: PY,
    SIDO_FULL: SIDO_FULL,
    meta: null,
    deals: [],
    bySgg: {},
    byDong: {},
    byPnu: {},
    sggMap: {},
    dongMap: {},
    geoCache: {},
    geoFail: {},
    _dataPromise: null
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  DC.$ = $;
  DC.$$ = $$;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  DC.esc = esc;

  function num(n) {
    if (n == null || isNaN(n)) return "-";
    return Math.round(n).toLocaleString("ko-KR");
  }
  DC.num = num;

  // ---- 숫자 표기 단일 규칙 (P0-4) ----
  // 금액 단위는 만원. 1억 미만 "9,040만", 1억 이상 "1.15억" (소수 2자리, 끝자리 0 제거)
  function trimZero(s) {
    return String(s).indexOf(".") >= 0 ? String(s).replace(/\.?0+$/, "") : String(s);
  }
  function fmtEok(man) {
    if (man == null || isNaN(man) || man <= 0) return "-";
    var eok = man / 10000;
    if (eok >= 10000) return trimZero((Math.round(eok / 100) / 100).toFixed(2)) + "조";
    if (eok >= 100) return Math.round(eok).toLocaleString("ko-KR") + "억";
    if (eok >= 1) {
      var s = trimZero(eok.toFixed(2));
      return Number(s).toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + "억";
    }
    return Math.round(man).toLocaleString("ko-KR") + "만";
  }
  DC.fmtEok = fmtEok;
  DC.fmtPrice = fmtEok;

  // 금액 + '원' 이 필요 없는 화면에서는 fmtEok 를 쓴다 (같은 값, '원' 미표기)
  function fmtEokFull(man) { return fmtEok(man); }
  DC.fmtEokFull = fmtEokFull;

  // 평당가: "9,040만/평" · "1.15억/평"
  function fmtPpp(manPerPy) {
    if (!manPerPy || isNaN(manPerPy) || manPerPy <= 0) return "-";
    return fmtEok(manPerPy) + "/평";
  }
  DC.fmtPpp = fmtPpp;
  DC.fmtPppShort = fmtPpp;

  // 면적: 평 기본, ㎡는 보조표기 (fmtArea=텍스트, fmtAreaHtml=작은 회색 보조표기)
  function fmtArea(m2) {
    if (!m2 || m2 <= 0) return "-";
    var py = m2 / PY;
    return (Math.round(py * 10) / 10).toLocaleString("ko-KR") + "평";
  }
  DC.fmtArea = fmtArea;
  function fmtAreaHtml(m2) {
    if (!m2 || m2 <= 0) return "-";
    var py = m2 / PY;
    return (Math.round(py * 10) / 10).toLocaleString("ko-KR") + "평" +
      ' <small class="m2-sub">(' + Math.round(m2).toLocaleString("ko-KR") + "㎡)</small>";
  }
  DC.fmtAreaHtml = fmtAreaHtml;

  // 비율: 소수 1자리, 끝 .0 제거 (250% · 49.2%)
  function fmtPct(v, digits) {
    if (v == null || isNaN(v)) return "-";
    var d = digits == null ? 1 : digits;
    return trimZero(v.toFixed(d)) + "%";
  }
  DC.fmtPct = fmtPct;

  // 날짜: 목록·카드 "26.12.09" / 리포트 "2026-12-09"
  function fmtDate(d) {
    var s = String(d || "").trim();
    var m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})$/);
    if (!m) return s || "-";
    return m[1].slice(2) + "." + m[2] + "." + m[3];
  }
  DC.fmtDate = fmtDate;
  function fmtDateLong(d) {
    var s = String(d || "").trim();
    var m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})$/);
    if (!m) return s || "-";
    return m[1] + "-" + m[2] + "-" + m[3];
  }
  DC.fmtDateLong = fmtDateLong;

  // 증감: 0 이면 "– 0.0%" 회색, 그 외 ▲▼
  function fmtChange(pct, digits) {
    if (pct == null || isNaN(pct)) return '<span class="chg flat">-</span>';
    var d = digits == null ? 1 : digits;
    if (Math.abs(pct) < 0.05) return '<span class="chg flat">– ' + (0).toFixed(d) + "%</span>";
    var arrow = pct > 0 ? "▲" : "▼";
    return '<span class="chg ' + (pct > 0 ? "up" : "dn") + '">' + arrow + " " + trimZero(Math.abs(pct).toFixed(d)) + "%</span>";
  }
  DC.fmtChange = fmtChange;

  // 값 없음 표기 통일 (P1-13): "-" 회색
  function empty(v) {
    return '<span class="is-empty">-</span>';
  }
  DC.empty = empty;
  DC.isEmpty = function (v) {
    if (v == null) return true;
    var s = String(v).trim();
    return s === "" || s === "-" || s === "–" || s === "—" || s === "확인 필요" || s === "거래 이력 없음" || s === "미상";
  };

  function median(arr) {
    var a = arr.filter(function (v) { return v != null && !isNaN(v) && v > 0; }).sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  DC.median = median;

  function quantile(arr, q) {
    var a = arr.filter(function (v) { return v != null && !isNaN(v) && v > 0; }).sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    var pos = (a.length - 1) * q;
    var base = Math.floor(pos), rest = pos - base;
    return a[base + 1] !== undefined ? a[base] + rest * (a[base + 1] - a[base]) : a[base];
  }
  DC.quantile = quantile;

  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  DC.haversine = haversine;

  function kindBadge(kind) {
    if (kind === "토지") return { code: "토", cls: "land", label: "토지" };
    if (kind === "공장·창고" || (kind && kind.indexOf("창고") >= 0)) return { code: "창", cls: "wh", label: kind };
    return { code: "상", cls: "", label: kind || "상업업무용" };
  }
  DC.kindBadge = kindBadge;

  // Geo cache
  function loadGeoCache() {
    try { DC.geoCache = JSON.parse(localStorage.getItem(GEO_LS_KEY) || "{}") || {}; }
    catch (e) { DC.geoCache = {}; }
  }
  var _saveTimer = null;
  function saveGeoCache() {
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(function () {
      try {
        var ks = Object.keys(DC.geoCache);
        if (ks.length > 4500) {
          ks.slice(0, ks.length - 3500).forEach(function (k) { delete DC.geoCache[k]; });
        }
        localStorage.setItem(GEO_LS_KEY, JSON.stringify(DC.geoCache));
      } catch (e) {}
    }, 600);
  }
  DC.loadGeoCache = loadGeoCache;
  DC.getGeo = function (addr) { return DC.geoCache[addr] || null; };
  DC.setGeo = function (addr, lat, lng) {
    if (lat && lng) { DC.geoCache[addr] = [lat, lng]; saveGeoCache(); }
  };

  // 지번 주소 → 도로명 주소 (도로 등급 판정용). 네이버 지도가 없거나 실패하면 빈 값
  DC.geoRoad = {};
  DC.findRoad = function (addr, cb) {
    if (DC.geoRoad[addr] !== undefined) { cb(DC.geoRoad[addr]); return; }
    if (!window.naver || !naver.maps || !naver.maps.Service) { cb(""); return; }
    try {
      naver.maps.Service.geocode({ query: addr }, function (status, resp) {
        var a = resp && resp.v2 && resp.v2.addresses && resp.v2.addresses[0];
        DC.geoRoad[addr] = (a && a.roadAddress) || "";
        cb(DC.geoRoad[addr]);
      });
    } catch (e) { cb(""); }
  };

  DC.geocode = function (addr, cb) {
    var cached = DC.geoCache[addr];
    if (cached && cached[0]) { cb(cached[0], cached[1]); return; }
    if (!window.naver || !naver.maps || !naver.maps.Service) { cb(null, null); return; }
    var done = false;
    var t = setTimeout(function () { if (!done) { done = true; cb(null, null); } }, 5000);
    try {
      naver.maps.Service.geocode({ query: addr }, function (status, resp) {
        if (done) return;
        done = true; clearTimeout(t);
        if (status === naver.maps.Service.Status.OK && resp && resp.v2 && resp.v2.addresses && resp.v2.addresses.length) {
          var a = resp.v2.addresses[0];
          var lat = parseFloat(a.y), lng = parseFloat(a.x);
          DC.setGeo(addr, lat, lng);
          if (a.roadAddress) DC.geoRoad[addr] = a.roadAddress;
          cb(lat, lng);
        } else {
          DC.geoFail[addr] = 1;
          cb(null, null);
        }
      });
    } catch (e) {
      if (!done) { done = true; clearTimeout(t); cb(null, null); }
    }
  };

  DC.nearestDong = function (lat, lng) {
    var best = null, bestDist = 1e12;
    Object.keys(DC.dongMap).forEach(function (k) {
      var dm = DC.dongMap[k];
      if (!dm.lat || !dm.lng) return;
      var dist = haversine(lat, lng, dm.lat, dm.lng);
      if (dist < bestDist) { bestDist = dist; best = dm; }
    });
    return best;
  };

  DC.reverseGeocode = function (lat, lng, cb) {
    var vwKey = "7F2C87C8-D328-45AB-8FEE-5F46E457C8F9";
    function vwJsonp(url, timeoutMs, onRes) {
      var cbName = "_dcrg_" + Math.random().toString(36).slice(2);
      var sc = document.createElement("script");
      var finished = false;
      var timer = setTimeout(function () {
        if (finished) return;
        finished = true; cleanup(); onRes(null);
      }, timeoutMs || 3500);
      function cleanup() {
        clearTimeout(timer);
        if (sc.parentNode) sc.parentNode.removeChild(sc);
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
      }
      window[cbName] = function (res) {
        if (finished) return;
        finished = true; cleanup(); onRes(res);
      };
      sc.onerror = function () {
        if (finished) return;
        finished = true; cleanup(); onRes(null);
      };
      sc.src = url + (url.indexOf("?") >= 0 ? "&" : "?") + "callback=" + cbName;
      (document.head || document.body).appendChild(sc);
    }

    function afterVworld() {
      if (!window.naver || !naver.maps || !naver.maps.Service || !naver.maps.Service.reverseGeocode) {
        fallbackNominatim(); return;
      }
      tryNaver();
    }

    var vwUrl = "https://api.vworld.kr/req/address?service=address&request=getAddress&version=2.0&crs=epsg:4326&point=" +
      encodeURIComponent(lng + "," + lat) + "&format=json&type=both&zipcode=false&simple=false&key=" + encodeURIComponent(vwKey);
    vwJsonp(vwUrl, 3500, function (res) {
      var arr = res && res.response && res.response.status === "OK" && res.response.result;
      if (Array.isArray(arr) && arr.length) {
        var pItem = arr.find(function (x) { return x.type === "parcel"; });
        var rItem = arr.find(function (x) { return x.type === "road"; });
        var jibun = pItem && pItem.text ? pItem.text.trim() : "";
        var road = rItem && rItem.text ? rItem.text.trim() : "";
        if (jibun && /\d/.test(jibun)) {
          DC.setGeo(jibun, lat, lng);
          cb({ jibun: jibun, road: road, addr: jibun });
          return;
        }
      }
      var domain = location.hostname || "kjunhwan-snkk.github.io";
      var cadUrl = "https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=" +
        encodeURIComponent(vwKey) + "&domain=" + encodeURIComponent(domain) +
        "&geomFilter=POINT(" + encodeURIComponent(lng + " " + lat) + ")&format=json&size=1&page=1";
      vwJsonp(cadUrl, 3500, function (cRes) {
        var feat = cRes && cRes.response && cRes.response.result && cRes.response.result.featureCollection &&
          cRes.response.result.featureCollection.features && cRes.response.result.featureCollection.features[0];
        var props = feat && feat.properties;
        var addrText = props && (props.addr || "");
        if (addrText && /\d/.test(addrText)) {
          DC.setGeo(addrText, lat, lng);
          cb({ jibun: addrText, road: "", addr: addrText, pnu: props.pnu || "" });
          return;
        }
        afterVworld();
      });
    });
    return;

    function fallbackNominatim() {
      var done2 = false;
      var t2 = setTimeout(function () {
        if (done2) return;
        done2 = true;
        var dm = DC.nearestDong(lat, lng);
        if (dm) {
          var sFull = SIDO_FULL[dm.sido] || dm.sido;
          var a = sFull + " " + dm.sgName + " " + dm.name;
          cb({ jibun: a, road: "", addr: a, approx: true });
        } else { cb(null); }
      }, 3500);
      fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lng) + "&accept-language=ko&addressdetails=1")
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (done2) return;
          done2 = true; clearTimeout(t2);
          var ad = (data && data.address) || {};
          var sido = ad.city || ad.province || "";
          var sgg = ad.borough || ad.city_district || ad.county || "";
          var dong = ad.quarter || ad.neighbourhood || ad.suburb || ad.village || ad.town || "";
          var roadName = ad.road || "";
          var house = ad.house_number || "";
          var jibunParts = [sido, sgg, dong].filter(Boolean);
          var jibun = jibunParts.join(" ");
          var road = [sido, sgg, roadName, house].filter(Boolean).join(" ");
          if (!jibun) {
            var dm = DC.nearestDong(lat, lng);
            if (dm) jibun = (SIDO_FULL[dm.sido] || dm.sido) + " " + dm.sgName + " " + dm.name;
          }
          var addr = jibun || road;
          if (addr) {
            DC.setGeo(addr, lat, lng);
            cb({ jibun: jibun, road: road, addr: addr, approx: true });
          } else {
            cb(null);
          }
        })
        .catch(function () {
          if (done2) return;
          done2 = true; clearTimeout(t2);
          var dm = DC.nearestDong(lat, lng);
          if (dm) {
            var sFull = SIDO_FULL[dm.sido] || dm.sido;
            var a = sFull + " " + dm.sgName + " " + dm.name;
            cb({ jibun: a, road: "", addr: a, approx: true });
          } else { cb(null); }
        });
    }

    function tryNaver() {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; fallbackNominatim(); } }, 3000);
      try {
      naver.maps.Service.reverseGeocode({
        coords: new naver.maps.LatLng(lat, lng),
        orders: [
          naver.maps.Service.OrderType.ADDR,
          naver.maps.Service.OrderType.ROAD_ADDR
        ].join(",")
      }, function (status, resp) {
        if (done) return;
        done = true; clearTimeout(t);
        if (status !== naver.maps.Service.Status.OK || !resp || !resp.v2) {
          fallbackNominatim(); return;
        }
        var v2 = resp.v2;
        var jibun = (v2.address && v2.address.jibunAddress) ? v2.address.jibunAddress.trim() : "";
        var road = (v2.address && v2.address.roadAddress) ? v2.address.roadAddress.trim() : "";
        if (!jibun && v2.results && v2.results.length) {
          var r = v2.results.find(function (x) { return x.name === "addr"; }) || v2.results[0];
          if (r && r.region) {
            var parts = [
              r.region.area1 && r.region.area1.name,
              r.region.area2 && r.region.area2.name,
              r.region.area3 && r.region.area3.name,
              r.region.area4 && r.region.area4.name
            ].filter(Boolean);
            if (r.land && r.land.number1) {
              var numStr = (r.land.type === "2" ? "산 " : "") + r.land.number1 + (r.land.number2 ? "-" + r.land.number2 : "");
              parts.push(numStr);
            }
            jibun = parts.join(" ");
          }
        }
        var addr = jibun || road;
        if (addr) {
          DC.setGeo(addr, lat, lng);
          cb({ jibun: jibun, road: road, addr: addr });
        } else {
          fallbackNominatim();
        }
      });
      } catch (e) {
        if (!done) { done = true; clearTimeout(t); fallbackNominatim(); }
      }
    }
  };

  DC.loadNaverMaps = function (cb) {
    if (window.naver && window.naver.maps) { cb(); return; }
    window.navermap_authFailure = function () {
      var el = document.getElementById("map-auth-err");
      if (el) el.hidden = false;
    };
    var sc = document.createElement("script");
    sc.src = "https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=" + encodeURIComponent(CLIENT_ID) + "&submodules=geocoder";
    sc.async = true;
    sc.onload = function () { cb(); };
    sc.onerror = function () {
      var el = document.getElementById("map-auth-err");
      if (el) el.hidden = false;
      // SDK를 못 받았어도 콜백은 부른다 — 부르는 쪽은 모두 window.naver 유무를 확인하고 지도만 건너뛴다.
      // (예전엔 여기서 멈춰 가격검토·실거래 화면의 데이터까지 영영 안 나왔다)
      cb();
    };
    document.head.appendChild(sc);
  };

  // ---- 데이터 버전(data/version.json) ----
  // version.json(약 1KB)만 매번 서버에 확인하고(no-cache = 바뀌었는지만 묻기),
  // 나머지 데이터는 "data/파일?v=내용해시" 로 받는다. 해시가 같으면 캐시에서 즉시,
  // 데이터가 갱신되면 해시가 바뀌어 새로 받는다. scripts/stamp_version.py 가 생성.
  // version.json 을 못 받으면(구버전 배포·오류) 예전처럼 매번 확인하는 방식으로 동작.
  DC.loadVersion = function () {
    if (DC._verPromise) return DC._verPromise;
    DC._verPromise = fetch("data/version.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        DC.version = (v && v.files) ? v : null;
        if (v && v.sw === false) DC.disableSW();
        return DC.version;
      })
      .catch(function () { DC.version = null; return null; });
    return DC._verPromise;
  };
  // rel: "meta.json", "deals_2026.json", "history/summary.json" …
  DC.fetchData = function (rel) {
    return DC.loadVersion().then(function (v) {
      var h = v && v.files[rel];
      return h ? fetch("data/" + rel + "?v=" + h) : fetch("data/" + rel, { cache: "no-cache" });
    });
  };
  function fetchJson(rel) {
    return DC.fetchData(rel).then(function (r) {
      if (!r.ok) throw new Error(rel + " " + r.status);
      return r.json();
    });
  }
  // version.json 에 올라 있는 연도 파일 목록(prefix="deals_" 또는 "history/deals_")
  function versionYears(prefix) {
    var out = [];
    if (!DC.version) return out;
    Object.keys(DC.version.files).forEach(function (k) {
      var m = k.slice(0, prefix.length) === prefix && /^(\d{4})\.json$/.exec(k.slice(prefix.length));
      if (m) out.push(+m[1]);
    });
    return out;
  }

  // meta.json (시군구·법정동 목록) — loadData / loadDataFor 공용
  function loadMeta() {
    if (DC._metaPromise) return DC._metaPromise;
    loadGeoCache();
    // meta.json 도 version.json 의 해시로 받는다(해시가 같으면 캐시에서 즉시)
    DC._metaPromise = DC.loadVersion()
      .then(function () { return fetchJson("meta.json"); })
      .then(function (meta) {
        DC.meta = meta;
        meta.sgg.forEach(function (g) {
          DC.sggMap[g[0]] = { code: g[0], name: g[1], sido: g[2], n: g[3], lat: g[4], lng: g[5] };
        });
        Object.keys(meta.dongs).forEach(function (sgCode) {
          var sgg = DC.sggMap[sgCode];
          meta.dongs[sgCode].forEach(function (d) {
            DC.dongMap[d[0]] = {
              code: d[0], name: d[1], n: d[2], lat: d[3], lng: d[4],
              sgCode: sgCode, sgName: sgg ? sgg.name : "", sido: sgg ? sgg.sido : ""
            };
          });
        });
        return meta;
      });
    return DC._metaPromise;
  }
  function metaYears(meta) { return Array.isArray(meta.years) ? meta.years : Object.keys(meta.years); }

  // 연도별 원본 행 → 화면용 거래 목록 (동일 거래 중복 제거 + 최신순 정렬)
  function buildDeals(yearArrays, index) {
    var all = [];
    var seenR = {};
    yearArrays.forEach(function (arr) {
      for (var i = 0; i < arr.length; i++) {
        var r = arr[i];
        if (r[14]) continue;   // 해제 신고된 거래는 화면·통계·비교사례에서 제외(데이터에는 표시로 남음)
        // 동일 거래 중복 행 제거 (PNU·계약일·금액·대지면적 기준)
        // 연면적은 키에서 빼고, 같은 거래가 면적만 다르게 두 번 있으면 큰 연면적으로 합친다.
        var dk = (r[1] || (r[0] + "|" + r[2])) + "|" + r[3] + "|" + r[7] + "|" + (r[8] || 0);
        var prev = seenR[dk];
        if (prev) {
          if (r[9] && (!prev.ba || r[9] > prev.ba)) {
            prev.ba = r[9];
            prev.bppp = prev.la > 0 ? prev.p / (prev.ba / PY) : 0;
          }
          continue;
        }
        // index=true → bySgg / byDong / byPnu 색인 생성 (통계 탭·상세 모달 이력에 필요)
        var deal = toDeal(r, index);
        if (deal) { all.push(deal); seenR[dk] = deal; }
      }
    });
    all.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.p - a.p; });
    markDuplicates(all);
    return all;
  }

  DC.loadData = function () {
    if (DC._dataPromise) return DC._dataPromise;
    // 연도별 실거래 파일을 meta.json 과 동시에 받기 시작한다(예전엔 meta 를 다 받은 뒤 시작).
    var early = {};
    DC._dataPromise = DC.loadVersion()
      .then(function () {
        versionYears("deals_").forEach(function (y) { early[y] = fetchJson("deals_" + y + ".json"); });
        return loadMeta();
      })
      .then(function (meta) {
        // meta.years 가 기준. 미리 받기 시작한 파일은 그대로 쓰고, 빠진 연도만 추가로 받는다.
        return Promise.all(metaYears(meta).map(function (y) {
          return early[+y] || fetchJson("deals_" + y + ".json");
        }));
      })
      .then(function (yearArrays) {
        var all = buildDeals(yearArrays, true);
        DC.deals = all;
        DC.latestDealDate = all.length ? all[0].d : null;
        return DC;
      });
    DC._dataPromise.then(function () { DC.swRemember(); }, function () {});
    return DC._dataPromise;
  };

  // 시장분석용: from 연도부터만 받고, 더 긴 기간을 고르면 모자란 해를 더 받는다(첫 화면 전송량 절감).
  // from 을 비우면 최신 연도와 그 앞 2년. 받은 범위의 시작 연도는 DC.yearFrom. 색인(bySgg 등)은 만들지 않는다.
  var yearRows = {};
  DC.loadFrom = function (from) {
    var early = {};
    return DC.loadVersion()
      .then(function () {
        var ys = versionYears("deals_");
        if (from == null && ys.length) from = Math.max.apply(null, ys) - 2;
        if (from != null) ys.forEach(function (y) { if (y >= from && !yearRows[y]) early[y] = fetchJson("deals_" + y + ".json"); });
        return loadMeta();
      })
      .then(function (meta) {
        var ys = metaYears(meta).map(Number);
        if (from == null) from = Math.max.apply(null, ys) - 2;
        return Promise.all(ys.filter(function (y) { return y >= from && !yearRows[y]; }).map(function (y) {
          return (early[y] || fetchJson("deals_" + y + ".json")).then(function (rows) { yearRows[y] = rows; });
        })).then(function () {
          var have = ys.filter(function (y) { return yearRows[y]; });
          DC.deals = buildDeals(have.map(function (y) { return yearRows[y]; }), false);
          DC.yearFrom = Math.min.apply(null, have);
          DC.yearFirst = Math.min.apply(null, ys);
          DC.latestDealDate = DC.deals.length ? DC.deals[0].d : null;
          DC.swRemember();
          return DC;
        });
      });
  };

  // 같은 필지·면적이 같은 금액으로 6개월 안에 다시 실린 기록은 최신 1건만 남기고 dup 표시한다.
  // 데이터는 지우지 않고, 가격검토 비교사례에서만 뺀다. (정정·재신고로 추정)
  function markDuplicates(list) {   // list: 최신순
    var last = {}, n = 0;
    list.forEach(function (d) { if (d.dup) d.dup = false; });   // 조각을 나눠 받을 때 다시 계산할 수 있게 초기화
    list.forEach(function (d) {
      if (!d.j || d.j.indexOf("*") >= 0) return;
      var key = [d.rid, d.j, Math.round(d.la * 10), Math.round((d.ba || 0) * 10)].join("|");
      var p = last[key];
      if (p && Math.abs(d.p / p.p - 1) < 0.005 && (new Date(p.d) - new Date(d.d)) / 864e5 <= 183) { d.dup = true; n++; }
      last[key] = d;
    });
    DC.dupCount = n;
  }

  // 전체 실거래 중 가장 최근 계약일 (기간 기준점). 지역 조각만 받아도 전체 기준과 같게 유지한다.
  DC.latestDeal = function () {
    return DC.latestDealDate || (DC.deals.length ? DC.deals[0].d : "2026-12-01");
  };

  // ---- 가격검토 전용: 지역 조각(data/sgg/<시군구>.json)만 받기 ----
  // 결과(DC.deals 순서·중복 제거·bySgg/byDong/byPnu)는 받은 시군구 범위 안에서 DC.loadData()와 똑같다.
  // 조각 목록이 meta.json과 맞지 않거나 받기에 실패하면 전체 연도 파일로 자동 전환한다.
  var SH = { idx: null, loaded: {}, full: false, seen: {}, busy: null, sig: "" };
  DC._shardState = SH;
  DC.initShards = function () {
    if (DC._shardInit) return DC._shardInit;
    DC._shardMode = true;
    DC._shardInit = Promise.all([
      loadMeta(),
      DC.fetchData("sgg/index.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (res) {
      var meta = res[0], idx = res[1];
      var ok = idx && idx.v === 1 && idx.files && idx.latest &&
        JSON.stringify(idx.years.map(String)) === JSON.stringify(metaYears(meta).map(String)) &&
        metaYears(meta).every(function (y) { return meta.counts && Number(meta.counts[String(y)]) === Number(idx.counts[String(y)]); });
      if (ok) {
        SH.idx = idx;
        SH.sig = idx.sig || "";
        DC.latestDealDate = idx.latest;
        return DC;
      }
      // 조각이 오래됐거나 없음 → 전체 받기 (기존과 같은 결과)
      DC.shardFallback = "stale-index";
      return loadAllRows().then(function () { return DC; });
    });
    return DC._shardInit;
  };

  function insertRows(rows, seqs) {
    var added = [];
    var touchedPnu = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r[14]) continue;   // 해제 신고된 거래는 화면·통계·비교사례에서 제외(데이터에는 표시로 남음)
      var dk = (r[1] || (r[0] + "|" + r[2])) + "|" + r[3] + "|" + r[7] + "|" + (r[8] || 0);
      var prev = SH.seen[dk];
      if (prev) {
        if (r[9] && (!prev.ba || r[9] > prev.ba)) {
          prev.ba = r[9];
          prev.bppp = prev.la > 0 ? prev.p / (prev.ba / PY) : 0;
        }
        continue;
      }
      var deal = toDeal(r, true);
      if (deal) {
        deal._s = seqs[i];
        added.push(deal);
        SH.seen[dk] = deal;
        if (deal.pn) touchedPnu[deal.pn] = 1;
      }
    }
    if (!added.length) return;
    // 원래 전체 순서(seq)를 동점 기준으로 써서 전체 정렬과 같은 순서를 만든다
    var bySeq = function (a, b) { return a._s - b._s; };
    Object.keys(touchedPnu).forEach(function (p) { if (DC.byPnu[p] && DC.byPnu[p].length > 1) DC.byPnu[p].sort(bySeq); });
    var all = DC.deals.concat(added);
    all.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : (b.p - a.p) || (a._s - b._s); });
    DC.deals = all;
    markDuplicates(all);   // 받은 지역 범위 안에서 같은 필지·금액 6개월 내 재신고 표시(가격검토 비교사례 제외용)
  }

  function loadAllRows() {
    if (SH.full) return Promise.resolve(DC);
    if (SH.fullP) return SH.fullP;
    SH.fullP = loadMeta().then(function (meta) {
      return Promise.all(metaYears(meta).map(function (y) {
        return fetchJson("deals_" + y + ".json");
      }));
    }).then(function (yearArrays) {
      var rows = [], seqs = [], seq = 0, latest = "";
      yearArrays.forEach(function (arr) {
        for (var i = 0; i < arr.length; i++, seq++) {
          var dm = DC.dongMap[arr[i][0]];
          if (!dm) continue;
          if (arr[i][3] > latest) latest = arr[i][3];
          if (SH.loaded[dm.sgCode]) continue;
          rows.push(arr[i]); seqs.push(seq);
        }
      });
      insertRows(rows, seqs);
      Object.keys(DC.sggMap).forEach(function (k) { SH.loaded[k] = true; });
      SH.full = true;
      DC.latestDealDate = latest || DC.latestDealDate;
      return DC;
    });
    return SH.fullP;
  }
  DC.loadAllRows = loadAllRows;

  // 시군구 코드 목록의 조각을 받아 DC.deals / 색인에 더한다
  DC.ensureSgg = function (codes) {
    return DC.initShards().then(function () {
      if (SH.full) return DC;
      var need = [];
      (codes || []).forEach(function (c) {
        if (c && !SH.loaded[c] && need.indexOf(c) < 0) need.push(c);
      });
      if (!need.length) return DC;
      var withRows = need.filter(function (c) { return SH.idx.files[c]; });
      // 같은 조각을 동시에 두 번 받지 않도록 진행 중인 요청을 공유한다
      SH.pending = SH.pending || {};
      return Promise.all(withRows.map(function (c) {
        if (!SH.pending[c]) {
          // version.json 에 조각 해시가 있으면 그 해시로(서비스워커 캐시 우선·오프라인 가능), 없으면 예전처럼 index 서명으로
          var vh = DC.version && DC.version.files["sgg/" + c + ".json"];
          SH.pending[c] = fetch("data/sgg/" + c + ".json?v=" + encodeURIComponent(vh || SH.sig)).then(function (r) {
            if (!r.ok) throw new Error("shard " + c + " " + r.status);
            return r.json();
          });
          SH.pending[c].catch(function () { delete SH.pending[c]; });
        }
        return SH.pending[c].then(function (j) { return { c: c, j: j }; });
      })).then(function (parts) {
        if (SH.full) return DC;
        // 여러 조각을 seq 순으로 합쳐 한 번에 넣는다 (중복 제거 순서 = 원래 순서)
        var rows = [], seqs = [];
        parts.forEach(function (p) {
          if (SH.loaded[p.c]) return;
          for (var i = 0; i < p.j.rows.length; i++) { rows.push([p.j.seq[i], p.j.rows[i]]); }
        });
        rows.sort(function (a, b) { return a[0] - b[0]; });
        insertRows(rows.map(function (x) { return x[1]; }), rows.map(function (x) { return x[0]; }));
        need.forEach(function (c) { SH.loaded[c] = true; });
        if (DC.swRemember) DC.swRemember(); // 받은 조각을 오프라인용으로 담아 두게 알림
        return DC;
      }).catch(function () {
        DC.shardFallback = "fetch-error";
        return loadAllRows();
      });
    });
  };

  // 주소 문자열로 실거래 DB를 찾기 전에 필요한 시군구: 주소에 들어 있는 법정동(마지막 단어)·시군구 이름 기준.
  // 동 이름이 없으면(지번만, 도로명 등) 어느 지역인지 알 수 없으므로 전체를 받는다.
  DC.ensureForQuery = function (q) {
    return DC.initShards().then(function () {
      if (SH.full) return DC;
      var toks = String(q || "").replace(/\s+/g, " ").trim().split(" ");
      var codes = [];
      // findDbMatch는 '전체 주소 끝부분 = 입력' 일치만 인정한다. 따라서 일치 가능한 동은
      // 입력에 동 이름의 마지막 단어가 있고, 그 앞 단어들이 '시도 시군구 동(앞부분)'의 끝부분과 같은 동뿐이다.
      // (예: '강남구 신사동 548-5' → 강남구 신사동만, '신사동 548-5' → 강남·은평 신사동 모두)
      Object.keys(DC.dongMap).forEach(function (k) {
        var dm = DC.dongMap[k];
        if (codes.indexOf(dm.sgCode) >= 0) return;
        var w = String(dm.name).split(" ");
        var last = w[w.length - 1];
        var head = ((SIDO_FULL[dm.sido] || dm.sido) + " " + dm.sgName + (w.length > 1 ? " " + w.slice(0, -1).join(" ") : "")).split(" ");
        for (var i = 0; i < toks.length; i++) {
          if (toks[i] !== last) continue;
          var ok = i <= head.length;
          for (var j = 1; ok && j <= i; j++) { if (toks[i - j] !== head[head.length - j]) ok = false; }
          if (ok) { codes.push(dm.sgCode); return; }
        }
      });
      if (!codes.length) { DC.shardFallback = "query-no-dong"; return loadAllRows(); }
      return DC.ensureSgg(codes);
    });
  };

  // 좌표 주변 거래 계산(가격검토 computeNearby: 법정동 중심이 위도 ±0.022·경도 ±0.026 안)에 필요한 시군구
  DC.sggCodesNear = function (lat, lng) {
    var codes = [];
    Object.keys(DC.dongMap).forEach(function (k) {
      var dm = DC.dongMap[k];
      if (Math.abs(dm.lat - lat) <= 0.022 && Math.abs(dm.lng - lng) <= 0.026 && codes.indexOf(dm.sgCode) < 0) codes.push(dm.sgCode);
    });
    return codes;
  };
  // 필지(PNU) 이력에 필요한 시군구: PNU 앞 10자리 법정동의 시군구 + 조각 생성 때 기록한 예외(pnuCross)
  DC.sggForPnu = function (pn) {
    if (!pn) return [];
    var out = [];
    var dm = DC.dongMap[String(pn).slice(0, 10)];
    if (dm) out.push(dm.sgCode);
    var cross = SH.idx && SH.idx.pnuCross && SH.idx.pnuCross[pn];
    if (cross) out = out.concat(cross);
    return out;
  };
  DC.ensureForPoint = function (lat, lng, extra) {
    return DC.initShards().then(function () {
      var codes = (lat && lng) ? DC.sggCodesNear(lat, lng) : [];
      (extra || []).forEach(function (c) { if (c) codes.push(c); });
      return DC.ensureSgg(codes);
    });
  };

  // 검색창 자동완성: 전체 주소가 필요하므로 입력을 시작하면 그때 전체를 따로(색인 없이) 받는다
  DC.suggestList = function () {
    if (!DC._shardMode) return DC.deals;
    if (DC._fullSuggest) return DC._fullSuggest;
    if (SH.full) return DC.deals;
    if (!DC._suggestP) {
      DC._suggestP = loadMeta().then(function (meta) {
        return Promise.all(metaYears(meta).map(function (y) {
          return fetchJson("deals_" + y + ".json");
        }));
      }).then(function (yearArrays) {
        DC._fullSuggest = buildDeals(yearArrays, false);
        (DC._suggestWaiters || []).forEach(function (f) { try { f(); } catch (e) {} });
      }).catch(function () { DC._suggestP = null; });
    }
    return DC.deals;
  };

  // 레코드 1건 → 화면용 객체. index=true면 bySgg/byDong/byPnu 색인에도 넣는다.
  function toDeal(r, index) {
    var dm = DC.dongMap[r[0]];
    if (!dm) return null;
    var price = r[7];
    var la = r[8] || 0;
    var ba = r[9] || 0;
    var lppp = la > 0 ? price / (la / PY) : 0;
    var bppp = ba > 0 ? price / (ba / PY) : 0;
    var sidoFull = SIDO_FULL[dm.sido] || dm.sido;
    var jibun = r[2] || "";
    var isSan = r[1] && r[1].length >= 11 && r[1].charAt(10) === "2";
    var jibunDisp = jibun ? ((isSan && jibun.indexOf("산") !== 0 ? "산 " : "") + jibun) : "";
    var shortA = dm.sgName + " " + dm.name + (jibunDisp ? " " + jibunDisp : "");
    var fullA = sidoFull + " " + shortA;
    var deal = {
      rid: r[0], pn: r[1] || "", j: jibunDisp, d: r[3], ym: r[3].slice(0, 7),
      k: r[4], u: r[5], yb: r[6] || 0, p: price, la: la, ba: ba,
      dt: r[10], by: r[11], memo: r[12] || "",
      zone: r[13] || "", cancel: r[14] || "", seller: r[15] || "",
      road: r[16] && r[16] !== "-" ? r[16] : "", gf: r[17] || 0, uf: r[18] || 0,
      elv: r[19] === undefined ? "" : r[19], park: r[20] === undefined ? "" : r[20],
      strc: r[21] || "", bcr: r[22] || 0, far: r[23] || 0, apr: r[24] || "",
      gong: r[25] || 0, gsrc: r[26] || "",
      sido: dm.sido, sg: dm.sgCode, sgName: dm.sgName, dn: dm.name,
      lat: dm.lat, lng: dm.lng,
      lppp: lppp, bppp: bppp,
      shortAddr: shortA, addr: fullA
    };
    if (index) {
      (DC.bySgg[dm.sgCode] = DC.bySgg[dm.sgCode] || []).push(deal);
      (DC.byDong[r[0]] = DC.byDong[r[0]] || []).push(deal);
      if (r[1]) (DC.byPnu[r[1]] = DC.byPnu[r[1]] || []).push(deal);
    }
    return deal;
  }

  // 2006~2021 장기 이력(지번 마스킹 자료) — 시장분석 전용. 지도/가격검토에는 넣지 않는다.
  DC.loadHistory = function () {
    if (DC._histPromise) return DC._histPromise;
    var early = {};
    function histYear(y) {
      return DC.fetchData("history/deals_" + y + ".json").then(function (r) { return r.ok ? r.json() : []; });
    }
    DC._histPromise = DC.loadVersion()
      .then(function () {
        versionYears("history/deals_").forEach(function (y) { early[y] = histYear(y); });
        return DC.fetchData("history/summary.json");
      })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (sum) {
        if (!sum || !Array.isArray(sum.years) || !sum.years.length) { DC.history = []; return []; }
        return Promise.all(sum.years.map(function (y) {
          return early[+y] || histYear(y);
        })).then(function (arrs) {
          var hist = [];
          arrs.forEach(function (arr) {
            for (var i = 0; i < arr.length; i++) {
              var deal = toDeal(arr[i], false);
              if (deal) { deal.hist = 1; hist.push(deal); }
            }
          });
          hist.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.p - a.p; });
          DC.history = hist;
          DC.historyMeta = sum;
          return hist;
        });
      })
      .catch(function () { DC.history = []; return []; });
    DC._histPromise.then(function () { DC.swRemember(); }, function () {});
    return DC._histPromise;
  };

  DC.dealLatLng = function (d) {
    var g = DC.geoCache[d.addr];
    if (g && g[0]) return { lat: g[0], lng: g[1], exact: true };
    var h = 0;
    var s = d.pn || d.addr;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h) + s.charCodeAt(i);
    var dx = ((h & 0xff) / 255 - 0.5) * 0.0045;
    var dy = (((h >> 8) & 0xff) / 255 - 0.5) * 0.0055;
    return { lat: d.lat + dx, lng: d.lng + dy, exact: false };
  };

  // Global Nav Render (알이뷰 REview 브랜드 · 한글 메뉴)
  // 최근 검색. 이 기기에만 저장하고 어디에도 보내지 않는다
  var RECENT = "review.recent.v1";
  DC.recent = {
    list: function () { try { var a = JSON.parse(localStorage.getItem(RECENT) || "[]"); return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; } },
    add: function (addr) { addr = String(addr || "").trim(); if (!/\d/.test(addr)) return; try { localStorage.setItem(RECENT, JSON.stringify([addr].concat(DC.recent.list().filter(function (x) { return x !== addr; })).slice(0, 8))); } catch (e) {} },
    clear: function () { try { localStorage.removeItem(RECENT); localStorage.removeItem(SEEN); } catch (e) {} }
  };
  // 땅마다 마지막으로 봤을 때 주변 500m에 있던 거래를 적어 두고, 다음에 새로 실린 거래만 골라 낸다
  var SEEN = "review.seen.v1", NEW_DAYS = 200;
  function seenAll() { try { return JSON.parse(localStorage.getItem(SEEN) || "{}") || {}; } catch (e) { return {}; } }
  function dealId(d) { return String(d.pn || d.rid || "").slice(-14) + d.d.slice(2).replace(/-/g, "") + Math.round(d.p); }
  function dayBefore(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); }
  function around(lat, lng, from) { return DC.deals.filter(function (d) { return d.d >= from && Math.abs(d.lat - lat) < 0.012 && Math.abs(d.lng - lng) < 0.014 && (function () { var l = DC.dealLatLng(d); return DC.haversine(lat, lng, l.lat, l.lng) <= 500; })(); }); }
  DC.seen = {
    ver: function () { return (DC.version && DC.version.v) || ""; },
    has: function (addr) { return seenAll()[addr] || null; },
    fresh: function (addr) { var s = seenAll()[addr]; if (!s || !s.f || s.v === DC.seen.ver()) return []; return around(s.lat, s.lng, s.f).filter(function (d) { return s.k.indexOf(dealId(d)) < 0; }); },
    save: function (addr, lat, lng) {
      if (!addr || !(lat > 0) || !DC.deals.length) return;
      var a = seenAll(), keep = {}, f = dayBefore(DC.latestDeal(), NEW_DAYS), now = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
      DC.recent.list().forEach(function (x) { if (a[x]) keep[x] = a[x]; });
      keep[addr] = { lat: lat, lng: lng, v: DC.seen.ver(), at: now, f: f, k: around(lat, lng, f).map(dealId) };
      try { localStorage.setItem(SEEN, JSON.stringify(keep)); } catch (e) {}
    }
  };

  DC.renderNav = function (active, extraAddr) {
    if (extraAddr && (active === "dealcheck" || active === "volume")) DC.recent.add(extraAddr);
    var nav = document.getElementById("dc-nav");
    if (!nav) return;
    var land = extraAddr || DC.recent.list()[0] || "";   // 보던 땅을 가격·규모·용도 메뉴가 그대로 이어받는다
    var addrParam = land ? ("?address=" + encodeURIComponent(land)) : "";
    // 메뉴 순서: 가격검토(본질) → 실거래 → 규모검토 → 최적용도 → 시장분석. 가격검토는 대상지 탭(기본)으로 연다.
    var items = [
      { id: "dealcheck", href: "address.html" + addrParam, label: "가격검토", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>' },
      { id: "transactions", href: "transactions.html", label: "실거래", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6M7 17h4"/></svg>' },
      { id: "volume", href: "volume.html" + addrParam, label: "규모검토", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8l9-4 9 4-9 4-9-4z"/><path d="M3 8v8l9 4 9-4V8"/><path d="M3 12l9 4 9-4"/></svg>' },
      { id: "hbu", href: "hbu.html" + addrParam, label: "최적용도", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>' },
      { id: "stats", href: "stats.html", label: "시장분석", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>' }
    ];
    nav.className = "dc-nav";
    nav.innerHTML =
      '<div class="dc-nav-left">' +
        '<a class="dc-logo" href="index.html" aria-label="알이뷰 REview 홈">' +
          '<img class="dc-logo-ico" src="assets/review-icon.svg" alt="" width="30" height="30" />' +
          '<span class="dc-logo-text">' +
            '<span class="dc-logo-title">RE<span class="dc-logo-light">view</span></span>' +
            '<span class="dc-logo-sub">알이뷰</span>' +
          '</span>' +
        '</a>' +
        '<div class="dc-menu">' +
          items.map(function (it) {
            return '<a href="' + it.href + '" class="' + (active === it.id ? "active" : "") + (it.shortLabel ? " has-short" : "") + '">' + it.icon +
              '<span class="nav-full">' + it.label + '</span>' +
              (it.shortLabel ? '<span class="nav-short">' + it.shortLabel + '</span>' : '') + '</a>';
          }).join("") +
        '</div>' +
      '</div>' +
      '<div class="dc-nav-right">' +
        '<span class="dc-by-credit">by 김준환</span>' +
      '</div>';
  };

  // 지도 가장자리 접이식 메뉴(밸류맵형): 지도 위 도구를 좌우 가장자리 아이콘으로 접어 두고,
  // 아이콘 끝의 화살표를 누르면 펼쳐진다.
  DC.setEdgeDock = function (dock, open) {
    if (typeof dock === "string") dock = document.getElementById(dock);
    if (!dock) return;
    var tg = dock.querySelector(".dc-edge-toggle");
    var items = dock.querySelector(".dc-edge-items");
    var cur = dock._moWantOpen != null ? dock._moWantOpen : (dock.getAttribute("data-open") === "true");
    dock._moWantOpen = open;
    function label(on) {
      if (!tg) return;
      tg.setAttribute("aria-expanded", on ? "true" : "false");
      var base = dock.getAttribute("data-label") || "지도 메뉴";
      tg.setAttribute("aria-label", base + (on ? " 접기" : " 펼치기"));
    }
    var dir = dock.classList.contains("dc-edge-dock-left") ? -1 : 1;
    var canAnim = !!(items && items.animate && !(DC.reducedMotion && DC.reducedMotion()));
    if (open) {
      dock.setAttribute("data-open", "true");
      label(true);
      if (cur || !canAnim) return;
      if (items._moAnim) { try { items._moAnim.cancel(); } catch (e) {} items._moAnim = null; }
      try { items._moAnim = items.animate([{ opacity: 0, transform: "translateX(" + (dir * 10) + "px)" }, { opacity: 1, transform: "none" }], { duration: 160, easing: (DC.EASE || "ease-out") }); } catch (e) { items._moAnim = null; }
      return;
    }
    // 닫기: 열려 있는 중이라도 지금 높이·자리에서 바로 반대로 닫는다
    if (dock.getAttribute("data-open") === "false") { label(false); return; }
    if (!canAnim) {
      if (items && items._moAnim) { try { items._moAnim.cancel(); } catch (e) {} items._moAnim = null; }
      dock.setAttribute("data-open", "false"); label(false); return;
    }
    if (items._moAnim) { try { items._moAnim.cancel(); } catch (e) {} items._moAnim = null; }
    var a;
    try {
      a = items.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(" + (dir * 10) + "px)" }], { duration: 140, easing: (DC.EASE || "ease-out"), fill: "forwards" });
    } catch (e) {
      dock.setAttribute("data-open", "false"); label(false); return;
    }
    items._moAnim = a;
    a.onfinish = function () {
      if (items._moAnim !== a) return;
      items._moAnim = null;
      try { a.cancel(); } catch (e) {}
      if (dock._moWantOpen === false) { dock.setAttribute("data-open", "false"); label(false); }
    };
  };
  DC.initEdgeDocks = function (root) {
    DC.$$(".dc-edge-dock", root || document).forEach(function (dock) {
      var tg = dock.querySelector(".dc-edge-toggle");
      if (!tg) return;
      tg.addEventListener("click", function () {
        var on = dock._moWantOpen != null ? dock._moWantOpen : (dock.getAttribute("data-open") === "true");
        DC.setEdgeDock(dock, !on);
      });
      DC.setEdgeDock(dock, dock.getAttribute("data-open") === "true");
    });
  };
  DC.closeEdgeDocks = function (root) {
    DC.$$(".dc-edge-dock", root || document).forEach(function (dock) { DC.setEdgeDock(dock, false); });
  };

  // 지도 높이 조절 손잡이(ㅡ): 아래로 끌면 지도가 커지고 위로 끌면 작아진다. 가볍게 탭하면 기본↔확대.
  // 바뀌는 것은 지도 컨테이너 높이(보여 주는 영역)뿐 — 지도 전체 비율(축소/확대)은 건드리지 않는다.
  // 각 페이지는 onChange에서 지도 라이브러리에 resize만 알려 중심 좌표·줌을 그대로 둔다.
  DC.initMapResize = function (wrap, opts) {
    if (typeof wrap === "string") wrap = document.getElementById(wrap);
    if (!wrap) return null;
    opts = opts || {};
    // 손잡이는 지도 컨테이너 바로 아래의 얇은 바(지도 밖)로 옮겼다 — opts.grip으로 그 요소를 받는다(없으면 예전처럼 안에서 찾음)
    var grip = opts.grip || wrap.querySelector(".dc-map-grip");
    if (typeof grip === "string") grip = document.getElementById(grip);
    if (!grip) return null;
    var KEY = "review.mapH." + (opts.key || "map");
    var mq = window.matchMedia ? window.matchMedia(opts.mq || "(max-width: 900px)") : null;
    var MIN_H = opts.min || 160, MAX_VH = opts.maxVh || 0.78, TAP_SCALE = opts.tapScale || 1.5;
    var state = { active: false, h: 0 };
    var drag = null, rafId = 0;

    function isActive() { return mq ? mq.matches : true; }
    function collapsed() { return wrap.classList.contains("map-collapsed"); }
    function navH() { var n = document.getElementById("dc-nav"); return n ? n.offsetHeight : 0; }
    function baseH() {   // CSS가 정한 기본 높이(--dc-map-h를 잠시 뺀 값)
      var had = wrap.style.getPropertyValue("--dc-map-h");
      wrap.style.removeProperty("--dc-map-h");
      var h = wrap.getBoundingClientRect().height;
      if (had) wrap.style.setProperty("--dc-map-h", had);
      return h || 0;
    }
    function bounds() {
      var vh = window.innerHeight || 800;
      var b = Math.round(baseH());
      var min = Math.min(MIN_H, b || MIN_H);
      var max = Math.min(vh * MAX_VH, vh - navH() - 96);   // 위 메뉴·아래 내용이 최소한 보이게
      if (!(max > min + 24)) max = min + 24;
      return { min: Math.round(min), max: Math.round(max), base: b };
    }
    function save(h) { try { if (h) localStorage.setItem(KEY, String(h)); else localStorage.removeItem(KEY); } catch (e) {} }
    function load() { var v = 0; try { v = parseFloat(localStorage.getItem(KEY) || ""); } catch (e) {} return v > 0 ? v : 0; }
    function notify() {
      if (!opts.onChange) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(function () { rafId = 0; try { opts.onChange(state.h); } catch (e) {} });
    }
    function apply(h, persist) {
      var bd = bounds();
      h = Math.max(bd.min, Math.min(bd.max, Math.round(h)));
      var changed = state.h !== h || wrap.getAttribute("data-map-h") !== String(h);
      state.h = h;
      wrap.style.setProperty("--dc-map-h", h + "px");
      wrap.setAttribute("data-map-h", String(h));
      grip.setAttribute("aria-valuemin", String(bd.min));
      grip.setAttribute("aria-valuemax", String(bd.max));
      grip.setAttribute("aria-valuenow", String(h));
      if (persist) save(h);
      if (changed) notify();
      return h;
    }
    function reset() {
      var was = state.h || wrap.getAttribute("data-map-h");
      state.h = 0;
      wrap.style.removeProperty("--dc-map-h");
      wrap.removeAttribute("data-map-h");
      if (was) notify();
    }
    // 가볍게 탭: 지금 높이가 확대 높이보다 작으면 확대, 아니면 기본으로
    function toggle() {
      var bd = bounds();
      var ex = Math.min(bd.max, Math.round(bd.base * TAP_SCALE));
      var cur = state.h || bd.base;
      return apply(cur < ex - 8 ? ex : bd.base, true);
    }
    function syncMode() {
      var on = isActive();
      state.active = on;
      wrap.classList.toggle("dc-map-resizable", on);
      grip.classList.toggle("dc-map-resizable", on);   // 바가 지도 밖에 있으므로 바 자신에도 표시
      var s = on ? load() : 0;
      if (s) apply(s, false); else reset();
    }

    function onDown(e) {
      if (!state.active || collapsed()) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      var pid = e.pointerId;
      drag = { pid: pid, startY: e.clientY, startH: state.h || baseH(), moved: false, t0: Date.now() };
      try { grip.setPointerCapture(pid); } catch (err) {}
      grip.classList.add("dragging");
      document.body.classList.add("dc-map-resizing");
      e.preventDefault();
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dy) < 5) return;       // 5px 미만은 아직 탭 후보
      drag.moved = true;
      e.preventDefault();
      apply(drag.startH + dy, false);
    }
    function onUp(e) {
      if (!drag || (e && e.pointerId != null && e.pointerId !== drag.pid)) return;
      var d = drag;
      drag = null;
      grip.classList.remove("dragging");
      document.body.classList.remove("dc-map-resizing");
      try { grip.releasePointerCapture(d.pid); } catch (err) {}
      if (!d.moved && Date.now() - d.t0 < 450) { toggle(); return; }
      if (d.moved) save(state.h);
    }
    function onKey(e) {
      if (!state.active || collapsed()) return;
      var bd = bounds(), cur = state.h || bd.base, next = 0;
      if (e.key === "ArrowDown") next = cur + 24;
      else if (e.key === "ArrowUp") next = cur - 24;
      else if (e.key === "Home") next = bd.min;
      else if (e.key === "End") next = bd.max;
      else return;
      e.preventDefault();
      apply(next, true);
    }

    grip.addEventListener("pointerdown", onDown);
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onUp);
    grip.addEventListener("keydown", onKey);
    if (mq) {
      if (mq.addEventListener) mq.addEventListener("change", syncMode);
      else if (mq.addListener) mq.addListener(syncMode);
    }
    window.addEventListener("resize", function () { if (state.active && state.h) apply(state.h, false); });
    window.addEventListener("orientationchange", function () { if (state.active && state.h) apply(state.h, false); });
    syncMode();
    return {
      toggle: toggle,
      apply: function (h) { return apply(h, true); },
      reset: function () { reset(); save(0); },
      bounds: bounds,
      current: function () { return state.h; }
    };
  };

  // Building & Deal Detail Modal:
  // Left col: 매매가 / 토지 평단가 / 건물 평단가
  // Right col: 토지 면적 / 연면적 / 규모 (PNU 제외, 평 단위만)
  DC.openDetailModal = function (d) {
    if (!d) return;
    var existing = document.getElementById("dc-detail-modal");
    if (existing) existing.remove();
    // 같은 필지: 2022년 이후 + (받아 둔 경우) 2006~2021년. 지금 보는 거래는 항상 포함
    var hist = d.pn ? (DC.byPnu[d.pn] || []).concat((DC.history || []).filter(function (h) { return h.pn === d.pn; })) : [];
    if (hist.indexOf(d) < 0) hist.push(d);
    hist.sort(function (a, b) { return a.d < b.d ? 1 : -1; });
    var b = kindBadge(d.k);
    var div = document.createElement("div");
    div.id = "dc-detail-modal";
    div.className = "dc-modal-backdrop";
    div.innerHTML =
      '<div class="dc-modal" role="dialog" aria-modal="true">' +
        '<div class="dc-modal-head">' +
          '<div>' +
            '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:5px">' +
              '<span class="dc-chip ' + b.cls + '">' + esc(b.label) + '</span>' +
              (d.dt ? '<span class="dc-chip gray">' + esc(d.dt) + '</span>' : '') +
              (d.seller ? '<span class="dc-chip gray">매도 ' + esc(d.seller) + '</span>' : '') +
              (d.by ? '<span class="dc-chip gray">매수 ' + esc(d.by) + '</span>' : '') +
              (d.cancel ? '<span class="dc-chip memo">' + esc(d.cancel) + '</span>' : '') +
              (d.memo ? '<span class="dc-chip memo" title="비고">' + esc(d.memo) + '</span>' : '') +
            '</div>' +
            '<h3 class="fs-h2" style="font-weight:800; color:var(--brand-navy)">' + esc(d.addr) + '</h3>' +
            '<p class="fs-label" style="color:var(--muted); margin-top:2px">' + esc(d.u || '용도 미상') + ' · 계약일 ' + esc(d.d) + '</p>' +
          '</div>' +
          '<button class="dc-modal-close" aria-label="닫기">×</button>' +
        '</div>' +
        '<div class="dc-modal-grid">' +
          '<div class="dc-modal-cell"><span>매매가</span><strong class="num fs-h2" style="color:var(--brand-navy)">' + fmtEokFull(d.p) + '</strong></div>' +
          '<div class="dc-modal-cell"><span>토지 면적</span><strong class="num">' + fmtArea(d.la) + '</strong></div>' +
          '<div class="dc-modal-cell"><span>토지 평단가</span><strong class="num" style="color:var(--brand-blue)">' + fmtPpp(d.lppp) + '</strong></div>' +
          '<div class="dc-modal-cell"><span>건물 규모 (연면적)</span><strong class="num">' + (d.ba > 0 ? fmtArea(d.ba) : (d.k === '토지' ? '토지만 거래' : '-')) + '</strong></div>' +
          '<div class="dc-modal-cell"><span>건물 평단가</span><strong class="num" style="color:var(--brand-blue)">' + (d.ba > 0 ? fmtPpp(d.bppp) : '-') + '</strong></div>' +
          '<div class="dc-modal-cell"><span>건축 연도 (준공)</span><strong>' + (d.yb ? d.yb + '년 준공' + (d.yb <= 2026 ? ' (' + (2026 - d.yb) + '년차)' : '') : (d.k === '토지' ? '-' : '확인 필요')) + '</strong></div>' +
          (d.zone ? '<div class="dc-modal-cell"><span>용도지역</span><strong>' + esc(d.zone) + '</strong></div>' : '') +
          (d.gf ? '<div class="dc-modal-cell"><span>층수</span><strong class="num">지상 ' + d.gf + '층' + (d.uf ? ' · 지하 ' + d.uf + '층' : '') + '</strong></div>' : '') +
          (d.far ? '<div class="dc-modal-cell"><span>용적률</span><strong class="num">' + Math.round(d.far) + '%</strong></div>' : '') +
          (d.gf && d.elv !== "" ? '<div class="dc-modal-cell"><span>승강기 · 주차</span><strong class="num">' + (d.elv ? d.elv + '대' : '없음') + ' · ' + (d.park ? d.park + '대' : '없음') + '</strong></div>' : '') +
        '</div>' +
        (d.memo ? '<div class="dc-modal-memo"><span>비고</span><strong>' + esc(d.memo) + '</strong></div>' : '') +
        '<div class="dc-modal-hist">' +
          '<h4>동일 필지 거래이력 (' + hist.length + '건)</h4>' +
          hist.map(function (h) {
            return '<div class="dc-modal-hist-row">' +
              '<span><strong>' + esc(h.d) + '</strong> · ' + esc(h.dt || '-') + '</span>' +
              '<span class="num"><strong>' + fmtEokFull(h.p) + '</strong> (' + DC.fmtPppShort(h.lppp) + ')</span>' +
            '</div>';
          }).join("") +
        '</div>' +
        '<div class="dc-modal-foot">' +
          '<button class="dc-btn" id="dc-m-close-btn">닫기</button>' +
          '<a class="dc-btn dc-btn-navy" href="address.html?address=' + encodeURIComponent(d.addr) + '&tab=dealcheck">주소 요약 · 가격검토 보기 →</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(div);
    if (DC.overlayOpen) DC.overlayOpen(div);
    function close() { if (DC.overlayClose) DC.overlayClose(div, function () { div.remove(); }); else div.remove(); }
    div.querySelector(".dc-modal-close").onclick = close;
    div.querySelector("#dc-m-close-btn").onclick = close;
    div.onclick = function (e) { if (e.target === div) close(); };
  };

  // Deal Card HTML helper (평 단위 통일, 카드 전체 클릭=상세, 하단 CTA 1개)
  DC.renderDealCard = function (d, opts) {
    opts = opts || {};
    var b = kindBadge(d.k);
    var distHtml = opts.dist != null ? '<span class="dc-chip gray">' + (opts.approx ? '약 ' : '') + Math.round(opts.dist) + 'm</span>' : '';
    var numBadge = opts.num != null ? '<span class="deal-num-badge">' + opts.num + '</span>' : '';
    var maskedJibun = String(d.j || "").indexOf("*") >= 0;
    var cls = "deal-card" + (opts.active ? " active" : "");
    return '<article class="' + cls + '" data-pnu="' + esc(d.pn) + '" data-d="' + esc(d.d) + '" tabindex="0">' +
      '<div class="deal-card-top">' +
        '<div class="deal-card-title-wrap">' +
          numBadge +
          '<span class="deal-card-addr" title="' + esc(d.addr) + '">' + esc(d.shortAddr) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="deal-price-row">' +
        '<span class="deal-price num">' + fmtEok(d.p) + '</span>' +
        '<span class="deal-date num">' + esc(fmtDate(d.d)) + '</span>' + distHtml +
      '</div>' +
      '<div class="deal-chips">' +
        '<span class="dc-chip ' + b.cls + '">' + esc(b.label) + '</span>' +
        (d.memo ? '<span class="dc-chip memo" title="비고">' + esc(d.memo) + '</span>' : '') +
        (maskedJibun ? '<span class="dc-chip warn">지번 비공개</span>' : '') +
        (d.dt ? '<span class="dc-chip gray">' + esc(d.dt) + '</span>' : '') +
        (d.u ? '<span class="dc-chip gray">' + esc(d.u) + '</span>' : '') +
      '</div>' +
      '<div class="deal-spec-grid">' +
        '<span class="deal-spec-k">토지</span><span class="deal-spec-v num">' + fmtArea(d.la) + (d.lppp ? ' · <strong>' + fmtPpp(d.lppp) + '</strong>' : '') + '</span>' +
        '<span class="deal-spec-k">건물 규모</span><span class="deal-spec-v num">' + (d.ba > 0 ? fmtArea(d.ba) + (d.bppp ? ' · <strong>' + fmtPpp(d.bppp) + '</strong>' : '') : (d.k === '토지' ? '토지만 거래' : empty())) + '</span>' +
        '<span class="deal-spec-k">건축 연도</span><span class="deal-spec-v">' + (d.yb ? d.yb + '년 준공' + (d.yb <= 2026 ? ' (' + (2026 - d.yb) + '년차)' : '') : (d.k === '토지' ? empty() : empty())) + '</span>' +
      '</div>' +
      (opts.hideSummaryLink ? '' :
        '<div class="deal-card-foot">' +
          '<a class="deal-summary-link" href="address.html?address=' + encodeURIComponent(d.addr) + '&tab=dealcheck">가격검토 →</a>' +
        '</div>') +
    '</article>';
  };

  // 공통 아이콘
  DC.icoInfo = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2" stroke-linecap="round"/></svg>';
  DC.icoChev = '<svg class="ic-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  // 목록형 거래 행 (홈·실거래·가격검토 공통). 카드와 같은 deal-card 클래스·data 속성이라 누르면 같은 상세가 열린다
  DC.renderDealRow = function (d, opts) {
    opts = opts || {};
    var masked = String(d.j || "").indexOf("*") >= 0;
    var sub = [];
    if (opts.kindFirst) sub.push(esc(kindBadge(d.k).label));
    sub.push('토지 ' + (d.lppp ? '<span class="num">' + fmtPpp(d.lppp) + '</span>' : '-'));
    if (!opts.kindFirst) sub.push(esc(kindBadge(d.k).label));
    if (opts.dist != null) sub.push('<span class="num">' + (opts.approx ? '약 ' : '') + Math.round(opts.dist) + 'm</span>');
    return '<article class="deal-card dl-row' + (opts.active ? ' active' : '') + '" data-pnu="' + esc(d.pn) + '" data-d="' + esc(d.d) + '" tabindex="0" role="button" aria-label="' + esc(d.shortAddr + ' ' + fmtEok(d.p) + ' 상세') + '">' +
      (opts.num != null ? '<span class="deal-num-badge num">' + opts.num + '</span>' : '') +
      '<div class="dl-main"><div class="dl-addr" title="' + esc(d.addr) + '">' + esc(d.shortAddr) + '</div>' +
        '<div class="dl-sub">' + sub.join(' · ') + (masked ? ' <span class="dl-tag">지번 비공개</span>' : '') + '</div></div>' +
      '<div class="dl-side"><div class="dl-price num">' + fmtEok(d.p) + '</div><div class="dl-date num">' + esc(fmtDate(d.d)) + '</div></div>' +
    '</article>';
  };

  // Search Autocomplete
  DC.attachAutocomplete = function (inputEl, suggestEl, onPick) {
    if (!inputEl || !suggestEl) return;
    function render(q) {
      q = (q || "").trim();
      var src = DC.suggestList();
      if (!q && DC.recent.list().length) {         // 빈 칸이면 최근 검색을 보여 준다
        suggestEl.innerHTML = '<div class="dc-recent-h"><span>최근 검색</span><button type="button">지우기</button></div>' + DC.recent.list().map(function (a) { return '<div class="dc-suggest-item" data-addr="' + esc(a) + '"><b>' + esc(a) + "</b></div>"; }).join("");
        suggestEl.hidden = false; bind();
        $(".dc-recent-h button", suggestEl).onmousedown = function (e) { e.preventDefault(); DC.recent.clear(); suggestEl.hidden = true; };
        return;
      }
      if (!q || !src.length) { suggestEl.hidden = true; return; }
      var qLower = q.toLowerCase();
      var matches = [];
      var seenAddr = {};
      for (var i = 0; i < src.length && matches.length < 8; i++) {
        var d = src[i];
        if (seenAddr[d.addr]) continue;
        if (d.addr.toLowerCase().indexOf(qLower) >= 0 || d.shortAddr.toLowerCase().indexOf(qLower) >= 0) {
          seenAddr[d.addr] = 1;
          matches.push(d);
        }
      }
      if (!matches.length) { suggestEl.hidden = true; return; }
      suggestEl.innerHTML = matches.map(function (d) {
        return '<div class="dc-suggest-item" data-addr="' + esc(d.addr) + '">' +
          '<b>' + esc(d.addr) + '</b>' +
          '<small class="num">' + fmtEok(d.p) + ' · ' + esc(fmtDate(d.d)) + '</small>' +
        '</div>';
      }).join("");
      suggestEl.hidden = false;
      bind();
    }
    function bind() {
      $$(".dc-suggest-item", suggestEl).forEach(function (el) {
        el.onmousedown = function (e) {
          e.preventDefault();
          var addr = el.getAttribute("data-addr");
          inputEl.value = addr;
          suggestEl.hidden = true;
          onPick(addr);
        };
      });
    }
    inputEl.addEventListener("input", function () { render(inputEl.value); });
    inputEl.addEventListener("focus", function () { render(inputEl.value); });
    if (document.activeElement === inputEl && !inputEl.value.trim()) render("");   // 첫 화면은 칸을 누른 뒤에야 연결되므로 바로 한 번 보여 준다
    // 가격검토(지역 조각 모드): 전체 주소 목록이 뒤늦게 도착하면 입력 중인 검색어로 다시 보여준다
    (DC._suggestWaiters = DC._suggestWaiters || []).push(function () {
      if (document.activeElement === inputEl && inputEl.value.trim()) render(inputEl.value);
    });
    inputEl.addEventListener("blur", function () { setTimeout(function () { suggestEl.hidden = true; }, 160); });
  };

  // ValueMap-style Year Filter (2006 ~ current year)
  var curMaxYear = new Date().getFullYear();
  if (curMaxYear < 2026) curMaxYear = 2026;
  DC.ALL_YEARS = [];
  for (var yr = curMaxYear; yr >= 2006; yr--) DC.ALL_YEARS.push(yr);

  DC.makeYearSet = function (mode) {
    var set = {};
    if (mode === "all") {
      DC.ALL_YEARS.forEach(function (y) { set[y] = true; });
      return set;
    }
    var n = parseInt(mode, 10) || 1;
    if (n === 1 && new Date().getMonth() < 3) n = 2;   // 1~3월은 새해 신고분이 거의 없어 지난해까지 함께 보여준다
    for (var i = 0; i < n && i < DC.ALL_YEARS.length; i++) set[DC.ALL_YEARS[i]] = true;
    return set;
  };

  DC.formatYearLabel = function (set, minYear) {
    var floor = minYear || 2006;
    var ys = DC.ALL_YEARS.filter(function (y) { return y >= floor && !!set[y]; });
    if (!ys.length) return "연도 선택";
    var allCount = DC.ALL_YEARS.filter(function (y) { return y >= floor; }).length;
    if (ys.length === allCount) return floor > 2006 ? (floor + "~" + DC.ALL_YEARS[0]) : ("전체 (2006~" + DC.ALL_YEARS[0] + ")");
    if (ys.length === 1) return ys[0] + "년";
    var minY = ys[ys.length - 1], maxY = ys[0];
    var contiguous = (maxY - minY + 1) === ys.length;
    if (contiguous && maxY === DC.ALL_YEARS[0]) return "최근 " + ys.length + "년 (" + minY + "~)";
    if (contiguous) return minY + "~" + maxY + " (" + ys.length + "년)";
    return ys[0] + "년 외 " + (ys.length - 1) + "개";
  };

  DC.mountYearFilter = function (btnEl, opts) {
    if (!btnEl) return null;
    var minYear = opts.minYear || 2006;
    var years = DC.ALL_YEARS.filter(function (y) { return y >= minYear; });
    var selected = {};
    Object.keys(opts.selected || {}).forEach(function (k) {
      if (Number(k) >= minYear && opts.selected[k]) selected[Number(k)] = true;
    });
    if (!Object.keys(selected).length) selected[DC.ALL_YEARS[0]] = true;
    var popEl = null;

    function updateBtn() {
      btnEl.textContent = (opts.prefix || "") + DC.formatYearLabel(selected, minYear);
    }
    updateBtn();

    function closePop() {
      if (popEl) { popEl.remove(); popEl = null; }
      document.removeEventListener("mousedown", onOutside);
    }
    function onOutside(e) {
      if (popEl && !popEl.contains(e.target) && e.target !== btnEl && !btnEl.contains(e.target)) {
        closePop();
      }
    }

    function openPop() {
      if (popEl) { closePop(); return; }
      var draft = Object.assign({}, selected);
      popEl = document.createElement("div");
      popEl.className = "dc-yr-pop";

      function renderPop() {
        var cnt = years.filter(function (y) { return !!draft[y]; }).length;
        popEl.innerHTML =
          '<div class="dc-yr-pop-head">' +
            '<strong>거래연도 선택 (' + years[years.length - 1] + '~' + years[0] + ')</strong>' +
            '<button type="button" class="dc-modal-close fs-h3" id="dc-yr-x" style="width:26px; height:26px">×</button>' +
          '</div>' +
          '<div class="dc-yr-pop-hint">연도를 클릭해 선택·해제하거나, 더블클릭으로 해당 연도만 바로 봅니다.</div>' +
          '<div class="dc-yr-presets">' +
            '<button type="button" class="dc-yr-preset" data-p="all">전체(' + years[years.length - 1] + '~)</button>' +
            '<button type="button" class="dc-yr-preset" data-p="1">최근 1년</button>' +
            '<button type="button" class="dc-yr-preset" data-p="2">2년</button>' +
            '<button type="button" class="dc-yr-preset" data-p="3">3년</button>' +
            '<button type="button" class="dc-yr-preset" data-p="5">5년</button>' +
            '<button type="button" class="dc-yr-preset" data-p="none">해제</button>' +
          '</div>' +
          '<div class="dc-yr-grid">' +
            years.map(function (y) {
              return '<button type="button" class="dc-yr-chip' + (draft[y] ? ' on' : '') + '" data-y="' + y + '">' + y + '</button>';
            }).join("") +
          '</div>' +
          (opts.moreLink
            ? '<a class="dc-yr-more fs-label" href="' + opts.moreLink.href + '" style="display:block; margin:8px 0 2px; padding:7px 9px; border-radius:8px; background:#f2f8f4; border:1px solid var(--line); font-weight:700; color:var(--brand-blue); text-decoration:none">' + opts.moreLink.label + '</a>'
            : '') +
          '<div class="dc-yr-foot">' +
            '<span class="dc-yr-foot-cnt num">' + cnt + '개 연도 선택됨</span>' +
            '<div style="display:flex;gap:6px">' +
              '<button type="button" class="dc-btn fs-label" id="dc-yr-cancel" style="height:30px; padding:0 10px">취소</button>' +
              '<button type="button" class="dc-btn dc-btn-navy fs-label" id="dc-yr-apply" style="height:30px; padding:0 14px">적용</button>' +
            '</div>' +
          '</div>';

        $("#dc-yr-x", popEl).onclick = closePop;
        $("#dc-yr-cancel", popEl).onclick = closePop;
        $("#dc-yr-apply", popEl).onclick = function () {
          var any = years.some(function (y) { return !!draft[y]; });
          if (!any) { draft[DC.ALL_YEARS[0]] = true; }
          selected = {};
          years.forEach(function (y) { if (draft[y]) selected[y] = true; });
          updateBtn();
          closePop();
          if (opts.onApply) opts.onApply(Object.assign({}, selected));
        };
        $$(".dc-yr-preset", popEl).forEach(function (b) {
          b.onclick = function () {
            var p = b.getAttribute("data-p");
            draft = {};
            if (p !== "none") {
              var n = p === "all" ? years.length : (parseInt(p, 10) || 1);
              years.slice(0, n).forEach(function (y) { draft[y] = true; });
            }
            renderPop();
          };
        });
        $$(".dc-yr-chip", popEl).forEach(function (b) {
          var y = parseInt(b.getAttribute("data-y"), 10);
          b.onclick = function () {
            if (draft[y]) delete draft[y]; else draft[y] = true;
            renderPop();
          };
          b.ondblclick = function () {
            draft = {}; draft[y] = true;
            selected = Object.assign({}, draft);
            updateBtn();
            closePop();
            if (opts.onApply) opts.onApply(Object.assign({}, selected));
          };
        });
      }

      renderPop();
      document.body.appendChild(popEl);

      var rect = btnEl.getBoundingClientRect();
      var pw = popEl.offsetWidth || 336;
      var ph = popEl.offsetHeight || 360;
      var left = Math.min(rect.left, window.innerWidth - pw - 12);
      if (left < 12) left = 12;
      var top = rect.bottom + 6;
      if (top + ph > window.innerHeight - 12) {
        top = Math.max(12, rect.top - ph - 6);
      }
      popEl.style.left = left + "px";
      popEl.style.top = top + "px";
      setTimeout(function () { document.addEventListener("mousedown", onOutside); }, 10);
    }

    btnEl.addEventListener("click", openPop);
    return {
      setSelected: function (newSet) { selected = Object.assign({}, newSet); updateBtn(); },
      getSelected: function () { return Object.assign({}, selected); }
    };
  };

  // VWorld 필지 검색 — 결과 상태를 구분해 돌려준다 (ok | notfound | error)
  // 주소 검색이 진짜 필지인지 확인하는 관문으로 쓰인다.
  DC.vworldParcelLookup = function (addr, cb) {
    var a = String(addr || "").trim();
    if (!a || !/\d/.test(a)) { cb({ status: "notfound" }); return; }
    var url = "https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326" +
      "&size=1&page=1&type=address&category=parcel&format=json&errorFormat=json&key=" +
      encodeURIComponent(VW_KEY) + "&query=" + encodeURIComponent(a);
    var cbName = "_dcvl_" + Math.random().toString(36).slice(2);
    var sc = document.createElement("script");
    var done = false;
    var timer = setTimeout(function () {
      if (done) return; done = true; cleanup(); cb({ status: "error", reason: "timeout" });
    }, 5000);
    function cleanup() {
      clearTimeout(timer);
      if (sc.parentNode) sc.parentNode.removeChild(sc);
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    }
    window[cbName] = function (r) {
      if (done) return; done = true; cleanup();
      var resp = r && r.response;
      if (!resp) { cb({ status: "error", reason: "empty" }); return; }
      var it = resp.status === "OK" && resp.result && resp.result.items && resp.result.items[0];
      if (!it || !it.point) { cb({ status: "notfound" }); return; }
      cb({
        status: "ok",
        lat: parseFloat(it.point.y),
        lng: parseFloat(it.point.x),
        pnu: it.id || "",
        parcel: (it.address && it.address.parcel) || ""
      });
    };
    sc.onerror = function () {
      if (done) return; done = true; cleanup(); cb({ status: "error", reason: "network" });
    };
    sc.src = url + "&callback=" + cbName;
    (document.head || document.body).appendChild(sc);
  };

  // 도로명 주소 → 좌표 (지번 검색이 안 될 때 보조)
  DC.vworldRoadLookup = function (addr, cb) {
    var a = String(addr || "").trim();
    var url = "https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326" +
      "&size=1&page=1&type=address&category=road&format=json&errorFormat=json&key=" +
      encodeURIComponent(VW_KEY) + "&query=" + encodeURIComponent(a);
    var cbName = "_dcvr_" + Math.random().toString(36).slice(2);
    var sc = document.createElement("script");
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; cleanup(); cb({ status: "error" }); } }, 5000);
    function cleanup() {
      clearTimeout(timer);
      if (sc.parentNode) sc.parentNode.removeChild(sc);
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    }
    window[cbName] = function (r) {
      if (done) return; done = true; cleanup();
      var resp = r && r.response;
      if (!resp) { cb({ status: "error" }); return; }
      var it = resp.status === "OK" && resp.result && resp.result.items && resp.result.items[0];
      if (!it || !it.point) { cb({ status: "notfound" }); return; }
      cb({ status: "ok", lat: parseFloat(it.point.y), lng: parseFloat(it.point.x) });
    };
    sc.onerror = function () { if (!done) { done = true; cleanup(); cb({ status: "error" }); } };
    sc.src = url + "&callback=" + cbName;
    (document.head || document.body).appendChild(sc);
  };

  // 좌표가 놓인 필지(PNU·지번 주소) 조회
  DC.vworldPointParcel = function (lat, lng, cb) {
    var domain = location.hostname || "kjunhwan-snkk.github.io";
    var url = "https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=" +
      encodeURIComponent(VW_KEY) + "&domain=" + encodeURIComponent(domain) +
      "&geomFilter=POINT(" + encodeURIComponent(lng + " " + lat) + ")&format=json&size=1&page=1";
    var cbName = "_dcpp_" + Math.random().toString(36).slice(2);
    var sc = document.createElement("script");
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; cleanup(); cb(null); } }, 5000);
    function cleanup() {
      clearTimeout(timer);
      if (sc.parentNode) sc.parentNode.removeChild(sc);
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    }
    window[cbName] = function (r) {
      if (done) return; done = true; cleanup();
      var feat = r && r.response && r.response.result && r.response.result.featureCollection &&
        r.response.result.featureCollection.features && r.response.result.featureCollection.features[0];
      var props = feat && feat.properties;
      if (!props) { cb(null); return; }
      cb({ pnu: props.pnu || "", addr: props.addr || "" });
    };
    sc.onerror = function () { if (!done) { done = true; cleanup(); cb(null); } };
    sc.src = url + "&callback=" + cbName;
    (document.head || document.body).appendChild(sc);
  };

  // VWorld 필지 좌표 단일 조회 — 주소페이지와 규모검토가 같은 필지 좌표를 쓰도록 통일
  var VW_KEY = "7F2C87C8-D328-45AB-8FEE-5F46E457C8F9";
  DC.vworldParcelPoint = function (addr, cb) {
    var a = String(addr || "").trim();
    if (!a || !/\d/.test(a)) { cb(null); return; }
    var url = "https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326" +
      "&size=1&page=1&type=address&category=parcel&format=json&errorFormat=json&key=" +
      encodeURIComponent(VW_KEY) + "&query=" + encodeURIComponent(a);
    var cbName = "_dcvp_" + Math.random().toString(36).slice(2);
    var sc = document.createElement("script");
    var done = false;
    var timer = setTimeout(function () {
      if (done) return; done = true; cleanup(); cb(null);
    }, 4000);
    function cleanup() {
      clearTimeout(timer);
      if (sc.parentNode) sc.parentNode.removeChild(sc);
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    }
    window[cbName] = function (r) {
      if (done) return; done = true; cleanup();
      var it = r && r.response && r.response.status === "OK" && r.response.result &&
        r.response.result.items && r.response.result.items[0];
      if (!it || !it.point) { cb(null); return; }
      cb({ lat: parseFloat(it.point.y), lng: parseFloat(it.point.x), pnu: it.id || "" });
    };
    sc.onerror = function () {
      if (done) return; done = true; cleanup(); cb(null);
    };
    sc.src = url + "&callback=" + cbName;
    (document.head || document.body).appendChild(sc);
  };

  // 필지 번호(PNU)와 좌표로 면적·공시지가·용도지역·기존 건물을 한 번에 조회. 못 받은 항목은 비워 둔다 (최적용도에서 씀)
  DC.vworldParcelInfo = function (pnu, lat, lng, cb) {
    var host = location.hostname || "kjunhwan-snkk.github.io", out = { pnu: pnu }, left = 4;
    function call(path, read) {
      var name = "_dcvi_" + Math.random().toString(36).slice(2), sc = document.createElement("script"), done = false;
      function end(r) {
        if (done) return; done = true; clearTimeout(timer);
        if (sc.parentNode) sc.parentNode.removeChild(sc);
        try { delete window[name]; } catch (e) { window[name] = undefined; }
        try { if (r) read(r); } catch (e) {}
        if (--left === 0) cb(out);
      }
      var timer = setTimeout(end, 6000);
      window[name] = end; sc.onerror = function () { end(); };
      sc.src = "https://api.vworld.kr/" + path + "&key=" + encodeURIComponent(VW_KEY) + "&domain=" + encodeURIComponent(host) + "&format=json&callback=" + name;
      (document.head || document.body).appendChild(sc);
    }
    call("ned/data/ladfrlList?numOfRows=1&pageNo=1&pnu=" + pnu, function (r) { out.area = parseFloat(r.ladfrlVOList.ladfrlVOList[0].lndpclAr) || null; });
    call("ned/data/getIndvdLandPriceAttr?numOfRows=50&pageNo=1&pnu=" + pnu, function (r) {
      var a = r.indvdLandPrices.field.slice().sort(function (x, y) { return y.stdrYear - x.stdrYear; })[0];
      out.gj = parseFloat(a.pblntfPclnd) || null; out.gjYear = a.stdrYear;
    });
    call("ned/data/getLandUseAttr?numOfRows=60&pageNo=1&pnu=" + pnu, function (r) {
      out.uses = r.landUses.field.map(function (x) { return { name: x.prposAreaDstrcCodeNm || "", flag: x.cnflcAtNm || "" }; });
    });
    call("req/data?service=data&request=GetFeature&data=LT_C_BLDGINFO&size=5&page=1&geometry=false&attribute=true&crs=EPSG:4326&geomFilter=POINT(" + lng + "%20" + lat + ")", function (r) {
      var b = r.response.result.featureCollection.features.map(function (f) { return f.properties; }).sort(function (x, y) { return (parseFloat(y.totalarea) || 0) - (parseFloat(x.totalarea) || 0); })[0];
      if (b && parseFloat(b.totalarea) > 0) out.old = { area: parseFloat(b.totalarea), floors: parseInt(b.grnd_flr, 10) || 1, down: parseInt(b.ugrnd_flr, 10) || 0, year: parseInt(String(b.useapr_day || "").slice(0, 4), 10) || null };
    });
  };

  // ---- 서비스워커(sw.js): 재방문 즉시 표시·오프라인 열람 ----
  // 끄는 법: data/version.json 의 "sw": false (모든 방문자 다음 접속 때 해제) 또는 주소에 ?nosw=1
  DC.disableSW = function () {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      return Promise.all(regs.map(function (r) { return r.unregister(); }));
    }).then(function () {
      if (!window.caches) return;
      return caches.keys().then(function (ks) {
        ks.forEach(function (k) { if (k.indexOf("review-") === 0) caches.delete(k); });
      });
    }).catch(function () {});
  };
  // 서비스워커가 붙기 전에 이미 받은 파일(첫 방문의 데이터·글꼴)을 오프라인용으로 담아 두게 한다.
  DC.swRemember = function () {
    var c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!c || !window.performance || !performance.getEntriesByType) return;
    var urls = performance.getEntriesByType("resource").map(function (e) { return e.name; })
      .filter(function (u) { return u.indexOf(location.origin + "/") === 0; });
    urls.push(location.href);
    c.postMessage({ type: "remember", urls: urls });
  };
  (function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    if (/[?&]nosw=1/.test(location.search)) { DC.disableSW(); return; }
    var okHost = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!okHost) return;
    navigator.serviceWorker.addEventListener("controllerchange", function () { DC.swRemember(); });
    window.addEventListener("load", function () {
      DC.loadVersion().then(function (v) {
        if (v && v.sw === false) return; // 킬스위치
        navigator.serviceWorker.register("sw.js").then(function () {
          if (navigator.serviceWorker.controller) DC.swRemember();
        }).catch(function () {});
      });
    });
  })();


  // ================= 움직임(마이크로 인터랙션) 공통 도구 =================
  // 사용자 조작에만 반응하고, 동작 줄이기(prefers-reduced-motion)를 켠 기기에서는 즉시 바뀐다.
  var _rmq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  DC.reducedMotion = function () { return !!(_rmq && _rmq.matches); };
  DC.EASE = "cubic-bezier(.2,.8,.2,1)";
  DC._numLast = {};

  // 숫자 카운트: from → to 를 fmt(값) 문자열로 그린다. 연달아 바뀌면 이전 프레임을 취소한다.
  DC.animateNumber = function (el, from, to, fmt, opts) {
    if (!el || to == null || !isFinite(to) || typeof fmt !== "function") return;
    if (el._cntRaf) { cancelAnimationFrame(el._cntRaf); el._cntRaf = 0; }
    var dur = opts && opts.dur != null ? opts.dur : 220;
    if (DC.reducedMotion() || from == null || !isFinite(from) || from === to || dur <= 0) {
      el.innerHTML = fmt(to);
      return;
    }
    var t0 = 0;
    function step(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      if (p >= 1) { el._cntRaf = 0; el.innerHTML = fmt(to); return; }
      var e = 1 - Math.pow(1 - p, 3);
      el.innerHTML = fmt(from + (to - from) * e);
      el._cntRaf = requestAnimationFrame(step);
    }
    el._cntRaf = requestAnimationFrame(step);
  };
  DC.stopCount = function (el) { if (el && el._cntRaf) { cancelAnimationFrame(el._cntRaf); el._cntRaf = 0; } };
  // 요소에 마지막으로 그린 숫자를 기억해 두고(또는 opts.key 로) 바뀔 때만 카운트한다
  DC.countChange = function (el, to, fmt, opts) {
    if (!el || to == null || !isFinite(to)) return;
    opts = opts || {};
    var prev;
    if (opts.key) { prev = DC._numLast[opts.key]; DC._numLast[opts.key] = to; }
    else { prev = el._numShown; el._numShown = to; }
    if (prev == null) prev = opts.fromZero ? 0 : to;
    DC.animateNumber(el, prev, to, fmt, opts);
  };

  // 창·시트(모달·아래 시트) 열고 닫기: 클래스(mo-open)로 CSS transition 을 돌린다.
  // 열리는 도중에 닫아도 지금 상태에서 바로 반대로 닫히고, 잠금 플래그로 클릭을 막지 않는다.
  DC.overlayOpen = function (bd) {
    if (!bd) return;
    if (bd._moEnd) { bd.removeEventListener("transitionend", bd._moEnd); bd._moEnd = null; }
    if (bd._moTimer) { clearTimeout(bd._moTimer); bd._moTimer = 0; }
    bd._moToken = (bd._moToken || 0) + 1;
    bd.hidden = false;
    bd.style.pointerEvents = "";
    if (DC.reducedMotion() || bd.classList.contains("mo-open")) { bd.classList.add("mo-open"); return; }
    void bd.offsetWidth;   // 처음 상태를 기준으로 transition 을 시작시킨다
    bd.classList.add("mo-open");
  };
  DC.overlayClose = function (bd, done) {
    if (!bd) { if (done) done(); return; }
    if (bd.hidden) { if (done) done(); return; }
    if (bd._moEnd) { bd.removeEventListener("transitionend", bd._moEnd); bd._moEnd = null; }
    if (bd._moTimer) { clearTimeout(bd._moTimer); bd._moTimer = 0; }
    var token = bd._moToken = (bd._moToken || 0) + 1;
    var wasOpen = bd.classList.contains("mo-open");
    bd.classList.remove("mo-open");
    bd.style.pointerEvents = "none";   // 닫히는 동안에도 뒤쪽 화면을 바로 누를 수 있게
    if (!wasOpen || DC.reducedMotion()) { bd.hidden = true; bd.style.pointerEvents = ""; if (done) done(); return; }
    function finish() {
      if (bd._moToken !== token) return;
      if (bd._moEnd) { bd.removeEventListener("transitionend", bd._moEnd); bd._moEnd = null; }
      if (bd._moTimer) { clearTimeout(bd._moTimer); bd._moTimer = 0; }
      bd.hidden = true;
      bd.style.pointerEvents = "";
      if (done) done();
    }
    var onEnd = function (e) { if (e.target === bd) finish(); };
    bd._moEnd = onEnd;
    bd.addEventListener("transitionend", onEnd);
    bd._moTimer = setTimeout(finish, 300);
  };

  // 04 · <details> 펼치기/접기: 높이를 부드럽게 늘리고 줄인다(중간에 다시 누르면 그 자리에서 반대로).
  function toggleDetailsMotion(d) {
    var sum = null;
    for (var i = 0; i < d.children.length; i++) if (d.children[i].tagName === "SUMMARY") { sum = d.children[i]; break; }
    var wantOpen = d._moWant != null ? !d._moWant : !d.open;
    var startH = d.getBoundingClientRect().height;
    if (d._moAnim) { try { d._moAnim.cancel(); } catch (x) {} d._moAnim = null; }
    var cs = getComputedStyle(d);
    var padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
    var bdT = parseFloat(cs.borderTopWidth) || 0, bdB = parseFloat(cs.borderBottomWidth) || 0;
    var sumH = sum ? sum.getBoundingClientRect().height : 0;
    var closedH = sumH + padT + padB + bdT + bdB;
    if (wantOpen) d.open = true;
    var endH = wantOpen ? d.scrollHeight + bdT + bdB : closedH;
    d._moWant = wantOpen;
    if (!d.animate || Math.abs(endH - startH) < 1) { if (!wantOpen) d.open = false; d._moWant = null; return; }
    d.style.overflow = "hidden";
    var anim = d.animate([{ height: startH + "px" }, { height: endH + "px" }], { duration: 200, easing: DC.EASE });
    d._moAnim = anim;
    anim.onfinish = function () {
      if (d._moAnim !== anim) return;
      d._moAnim = null;
      d.style.overflow = "";
      if (d._moWant === false) d.open = false;
      d._moWant = null;
    };
    anim.oncancel = function () {
      if (d._moAnim === anim) { d._moAnim = null; d.style.overflow = ""; }
    };
  }
  var _detailsBound = false;
  function setupDetailsMotion() {
    if (_detailsBound) return; _detailsBound = true;
    document.addEventListener("click", function (e) {
      if (DC.reducedMotion()) return;
      var t = e.target;
      var sum = t && t.closest ? t.closest("summary") : null;
      if (!sum || e.defaultPrevented) return;
      var d = sum.parentNode;
      if (!d || d.tagName !== "DETAILS") return;
      e.preventDefault();
      toggleDetailsMotion(d);
    }, true);
  }

  // 02 · 탭·세그먼트 밑줄/알약 표시가 활성 버튼 자리로 미끄러지듯 이동
  DC.slideSync = function (container) {
    if (!container || !container.classList) return;
    var isLine = container.classList.contains("ad-tabs");
    var ind = container.querySelector(":scope > .dc-ind");
    var btns = DC.$$(":scope > button", container);
    if (!btns.length) return;
    if (!ind) {
      ind = document.createElement("i");
      ind.className = isLine ? "dc-ind dc-ind-line" : "dc-ind";
      ind.setAttribute("aria-hidden", "true");
      container.insertBefore(ind, container.firstChild);
      container.classList.add("has-ind", "dc-slide");
    }
    var active = null;
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].classList.contains("on") || btns[i].getAttribute("aria-pressed") === "true") { active = btns[i]; break; }
    }
    var first = !container._indReady;
    if (first) ind.style.transition = "none";
    if (!active) {
      ind.style.opacity = "0";
      if (first) { void ind.offsetWidth; ind.style.transition = ""; }
      container._indReady = true;
      return;
    }
    ind.style.opacity = "1";
    ind.style.width = active.offsetWidth + "px";
    if (isLine) {
      ind.style.transform = "translateX(" + active.offsetLeft + "px)";
    } else {
      ind.style.height = active.offsetHeight + "px";
      ind.style.transform = "translate(" + active.offsetLeft + "px," + active.offsetTop + "px)";
    }
    if (first) { void ind.offsetWidth; ind.style.transition = ""; }
    container._indReady = true;
  };
  DC.SLIDE_SEL = ".sg-seg, .hb-seg, .vs-tabs, .vs-vtabs, .vs-unit-toggle, .ad-tabs";
  DC.initSlides = function (root) {
    DC.$$(DC.SLIDE_SEL, root || document).forEach(function (c) { DC.slideSync(c); });
  };
  var _slideSyncRaf = 0;
  function syncAllSlides() {
    if (_slideSyncRaf) return;
    _slideSyncRaf = requestAnimationFrame(function () { _slideSyncRaf = 0; DC.initSlides(); });
  }

  // 09 · 단계·탭 전환: 앞으로 가면 오른쪽에서, 뒤로 가면 왼쪽에서 가볍게 들어온다
  DC.slideIn = function (el, dir, opts) {
    if (!el || !el.animate || DC.reducedMotion() || !dir) return;
    var dist = (opts && opts.dist) || 16;
    var dur = (opts && opts.dur) || 180;
    try {
      el.animate([{ opacity: 0, transform: "translateX(" + (dir > 0 ? dist : -dist) + "px)" }, { opacity: 1, transform: "translateX(0)" }], { duration: dur, easing: DC.EASE });
    } catch (e) {}
  };

  // 10 · 정렬하면 행·카드가 새 자리로 미끄러져 옮겨 가는 FLIP (상위 limit 개만, 큰 목록은 생략)
  DC.cardKey = function (el) { return (el.getAttribute("data-pnu") || "") + "|" + (el.getAttribute("data-d") || ""); };
  DC.flipCapture = function (root, sel, keyFn) {
    var out = {}, counts = {};
    if (!root) return out;
    DC.$$(sel, root).forEach(function (el) {
      var k = (keyFn || DC.cardKey)(el);
      var c = counts[k] = (counts[k] || 0) + 1;
      var r = el.getBoundingClientRect();
      out[k + "#" + c] = { top: r.top, left: r.left };
    });
    return out;
  };
  DC.flipPlay = function (prev, root, sel, keyFn, opts) {
    if (!prev || DC.reducedMotion() || !root) return;
    opts = opts || {};
    var limit = opts.limit || 28, max = opts.max || 200;
    var els = DC.$$(sel, root);
    if (els.length > max) return;
    var counts = {}, n = 0;
    els.forEach(function (el) {
      var k = (keyFn || DC.cardKey)(el);
      var c = counts[k] = (counts[k] || 0) + 1;
      var p = prev[k + "#" + c];
      if (!p || n >= limit || !el.animate) return;
      var r = el.getBoundingClientRect();
      var dy = p.top - r.top, dx = p.left - r.left;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) return;
      n++;
      try { el.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: 190, easing: DC.EASE }); } catch (e) {}
    });
  };

  function initMotion() {
    setupDetailsMotion();
    DC.initSlides();
    document.addEventListener("click", function (e) {
      var t = e.target;
      var c = t && t.closest ? t.closest(DC.SLIDE_SEL) : null;
      if (c) requestAnimationFrame(function () { DC.slideSync(c); });
    });
    window.addEventListener("resize", syncAllSlides);
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(syncAllSlides);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initMotion);
  else initMotion();

  // ⊕ 정보 버튼: 작은 연한 회색 원형 + 를 누르면 세부 근거·안내를 펼치고 다시 누르면 접는다(+가 돌아 × 가 된다).
  // HTML: <button class="dc-info-toggle" aria-expanded="false" aria-controls="some-id"></button><div class="dc-info-body" id="some-id" hidden>…</div>
  DC.infoBodyOf = function (btn) {
    if (!btn) return null;
    var id = btn.getAttribute("aria-controls");
    if (id) return document.getElementById(id);
    var n = btn.nextElementSibling;
    while (n && !(n.classList && n.classList.contains("dc-info-body"))) {
      if (n.matches && n.matches(".dc-info-toggle")) return null;
      n = n.nextElementSibling;
    }
    return n && n.classList && n.classList.contains("dc-info-body") ? n : null;
  };
  DC.setInfo = function (btn, body, on) {
    if (!btn || !body) return;
    var open = on == null ? body.hidden : !!on;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    var lbl = btn.getAttribute("data-label");
    if (lbl) btn.setAttribute("aria-label", lbl + (open ? " 접기" : " 보기"));
    if (open) {
      body.hidden = false;
      if (!DC.reducedMotion() && body.animate) {
        try { body.animate([{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 160, easing: DC.EASE || "ease-out" }); } catch (e) {}
      }
    } else {
      body.hidden = true;
    }
  };
  DC.initInfoToggles = function () {
    document.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest(".dc-info-toggle") : null;
      if (!t || t.disabled) return;
      var body = DC.infoBodyOf(t);
      if (!body) return;
      e.preventDefault();
      DC.setInfo(t, body, body.hidden);
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", DC.initInfoToggles);
  else DC.initInfoToggles();

  window.DC = DC;
})(window);
