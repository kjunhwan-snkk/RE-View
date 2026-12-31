/* 알이뷰 서비스워커 — 재방문 즉시 표시 + 연결이 끊겨도 마지막으로 본 화면 열람
 *
 * 요청별 방식
 *  - 다른 사이트(네이버 지도·VWorld·CDN 등) ........ 손대지 않음(브라우저 기본 동작)
 *  - data/version.json ............................ 네트워크 우선(6초 넘거나 실패 시 캐시)
 *  - data/파일?v=해시 (내용 해시가 붙은 데이터) ... 캐시 우선(해시가 바뀌면 주소가 바뀌므로 안전, 12시간마다 뒤에서 재확인)
 *  - 그 밖의 data/*.json (해시 없음) ............... 네트워크 우선 → 실패 시 캐시
 *  - HTML·JS·CSS .................................. 네트워크 우선(3.5초 넘으면 캐시) → 화면과 코드가 항상 같은 배포본
 *  - 글꼴·이미지 등 나머지 ......................... 캐시 먼저 보여주고 뒤에서 갱신(stale-while-revalidate)
 *
 * 안전장치
 *  - 킬스위치: data/version.json 에 "sw": false → 다음 접속 때 캐시를 지우고 스스로 해제
 *  - 주소에 ?nosw=1 → 그 브라우저에서 해제(common.js)
 *  - CACHE_VER 를 올리면 예전 캐시를 모두 지움
 */
var CACHE_VER = "r1";
var SHELL = "review-shell-" + CACHE_VER;   // HTML·JS·CSS
var DATA = "review-data-" + CACHE_VER;     // data/*.json
var ASSET = "review-asset-" + CACHE_VER;   // 글꼴·이미지
var KEEP = [SHELL, DATA, ASSET];
var BASE = new URL("./", self.location).href;           // 사이트 루트(…/RE-View/)
var PAGES = ["index.html", "address.html", "transactions.html", "volume.html", "hbu.html", "stats.html"];
var NET_TIMEOUT = 3500;
var killed = false;   // 킬스위치가 켜지면 더 이상 아무것도 담지 않음

// ---- 설치: 여섯 화면과 그 화면이 직접 쓰는 JS·CSS·아이콘을 미리 담음(하나 실패해도 설치는 계속)
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL).then(function (cache) {
    return Promise.all(PAGES.map(function (p) {
      return fetch(BASE + p).then(function (res) {
        if (!res.ok) return;
        var copy = res.clone();
        return res.text().then(function (html) {
          var refs = [];
          html.replace(/(?:src|href)="([^"#:]+)"/g, function (_, u) { refs.push(new URL(u, BASE).href); });
          return cache.put(BASE + p, copy).then(function () {
            return Promise.all(refs.map(function (u) { return remember(u); }));
          });
        });
      }).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

// ---- 활성화: 예전 버전 캐시 정리 후 열린 화면을 바로 맡음
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) {
      if (k.indexOf("review-") === 0 && KEEP.indexOf(k) < 0) return caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});

// ---- 화면이 "이미 받은 파일"을 알려주면 오프라인용으로 담아 둠(첫 방문 대비, common.js DC.swRemember)
self.addEventListener("message", function (e) {
  var d = e.data || {};
  if (d.type === "remember" && Array.isArray(d.urls)) {
    e.waitUntil(Promise.all(d.urls.slice(0, 200).map(remember)));
  }
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || req.url.indexOf(BASE) !== 0) return; // 외부 요청은 그대로 통과
  if (req.headers.has("range")) return;
  var path = req.url.slice(BASE.length).split("?")[0];

  if (path === "data/version.json") { e.respondWith(versionFirst(req)); return; }
  if (path.indexOf("data/") === 0) {
    e.respondWith(url.searchParams.has("v") ? dataCacheFirst(req) : networkFirst(req, DATA, 0));
    return;
  }
  if (req.mode === "navigate" || /\.(html|js|css)$/.test(path) || path === "") {
    e.respondWith(networkFirst(req, SHELL, NET_TIMEOUT));
    return;
  }
  e.respondWith(staleWhileRevalidate(req));
});

// ---- 도우미 ----
function cacheFor(u) {
  var path = u.slice(BASE.length).split("?")[0];
  if (path.indexOf("data/") === 0) return DATA;
  if (/\.(html|js|css)$/.test(path) || path === "") return SHELL;
  return ASSET;
}
// HTML 은 주소 뒤 ?address=… 와 무관하게 한 벌만 보관(…/ 는 index.html 로)
function keyFor(u) {
  var url = new URL(u);
  var path = u.slice(BASE.length).split("?")[0];
  if (path === "" || /\.html$/.test(path)) { url.search = ""; url.hash = ""; if (path === "") url.pathname += "index.html"; }
  return url.href;
}
function okToCache(res) { return res && res.ok && res.status === 200 && res.type === "basic" && !res.redirected; }

function put(cacheName, key, res) {
  if (killed) return Promise.resolve();
  return caches.open(cacheName).then(function (c) {
    if (cacheName !== DATA || key.indexOf("?v=") < 0) return c.put(key, res);
    // 같은 데이터 파일의 예전 해시 버전은 지워서 용량이 쌓이지 않게
    var bare = key.split("?")[0];
    return c.keys().then(function (ks) {
      return Promise.all(ks.filter(function (r) { return r.url.split("?")[0] === bare && r.url !== key; })
        .map(function (r) { return c.delete(r); }));
    }).then(function () { return c.put(key, res); });
  });
}
// 이미 담겨 있으면 건너뛰고, 없으면 받아서(대개 브라우저 캐시에서 나옴) 담음
function remember(u) {
  if (u.indexOf(BASE) !== 0) return Promise.resolve();
  var name = cacheFor(u), key = keyFor(u);
  if (name === DATA && u.indexOf("?v=") < 0 && u.split("?")[0].slice(-13) !== "/version.json") return Promise.resolve();
  return caches.open(name).then(function (c) { return c.match(key); }).then(function (hit) {
    if (hit) return;
    return fetch(u).then(function (res) { if (okToCache(res)) return put(name, key, res); });
  }).catch(function () {});
}
function fromCache(req) {
  var key = keyFor(req.url);
  return caches.match(key).then(function (hit) {
    // 오프라인일 때만: JS·CSS 의 ?v= 가 달라도 가진 것으로 대체
    return hit || caches.match(key, { ignoreSearch: true });
  });
}

function networkFirst(req, cacheName, timeoutMs, onFresh) {
  var key = keyFor(req.url);
  var net = fetch(req).then(function (res) {
    if (okToCache(res)) {
      put(cacheName, key, res.clone());
      if (onFresh) onFresh(res.clone());
    }
    return res;
  });
  var fallback = function () {
    return fromCache(req).then(function (hit) { return hit || net; });
  };
  if (!timeoutMs) return net.catch(fallback);
  return new Promise(function (resolve, reject) {
    var done = false;
    var t = setTimeout(function () {   // 망이 매우 느리면 캐시본을 먼저 보여줌
      fromCache(req).then(function (hit) { if (hit && !done) { done = true; resolve(hit); } });
    }, timeoutMs);
    net.then(function (res) { clearTimeout(t); if (!done) { done = true; resolve(res); } })
      .catch(function () {
        clearTimeout(t);
        if (done) return;
        fromCache(req).then(function (hit) { done = true; hit ? resolve(hit) : reject(new TypeError("offline")); });
      });
  });
}

// 해시 붙은 데이터: 캐시 우선. 보험으로, 담은 지 12시간 지난 파일은 뒤에서 조용히 재확인해
// (대개 304 수백 바이트) 내용이 바뀌었으면 교체한다 → version.json 갱신이 빠진 날에도 다음 접속엔 새 데이터.
var RECHECK_MS = 12 * 3600 * 1000;
function dataCacheFirst(req) {
  return caches.open(DATA).then(function (c) { return c.match(req.url); }).then(function (hit) {
    if (hit) {
      var age = Date.now() - (Date.parse(hit.headers.get("date") || "") || 0);
      if (age > RECHECK_MS) {
        fetch(req.url, { cache: "no-cache" }).then(function (res) {
          if (okToCache(res)) return put(DATA, req.url, res);
        }).catch(function () {});
      }
      return hit;
    }
    return fetch(req).then(function (res) {
      if (okToCache(res)) put(DATA, req.url, res.clone());
      return res;
    });
  });
}

// version.json: 네트워크 우선. 6초 넘게 응답이 없으면(끊길 듯한 망) 마지막 버전으로 먼저 열고,
// 늦게 온 응답은 캐시에 반영돼 다음 접속부터 새 데이터가 보인다. "sw": false 면 스스로 해제.
function versionFirst(req) {
  return networkFirst(req, DATA, 6000, function (copy) {
    copy.json().then(function (v) { if (v && v.sw === false) killSelf(); }).catch(function () {});
  });
}

function staleWhileRevalidate(req) {
  var key = keyFor(req.url);
  return caches.match(key).then(function (hit) {
    var net = fetch(req).then(function (res) {
      if (okToCache(res)) put(ASSET, key, res.clone());
      return res;
    });
    if (hit) { net.catch(function () {}); return hit; }
    return net;
  });
}

// 킬스위치: 캐시를 비우고 등록 해제. 열린 화면은 다음 새로고침부터 서비스워커 없이 동작.
function killSelf() {
  killed = true;
  function wipe() {
    return caches.keys().then(function (ks) {
      return Promise.all(ks.filter(function (k) { return k.indexOf("review-") === 0; }).map(function (k) { return caches.delete(k); }));
    });
  }
  return self.registration.unregister().then(wipe).then(function () { setTimeout(wipe, 3000); });
}
