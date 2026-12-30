/* 가격검토 물건별 자동 보정과 신뢰 등급.
   - 자동 보정: 비슷한 물건이 과거에 어느 쪽으로 틀렸는지 배운 값을 절반만 되돌린다(최대 15%).
   - 신뢰 등급: 얼마나 크게 틀릴 것 같은지로 높음·보통·낮음을 나눈다. 보수값 배율은 등급마다 다르다.
   학습은 scripts/score_model.py 가 매달 하고(data/adjust.json), 화면은 읽어서 계산만 한다.
   채점 때도 이 파일의 features()를 그대로 쓰므로 학습과 화면이 어긋나지 않는다. */
(function () {
  var A = window.ADJ = { data: null, raw: false };
  function run(ms, f) {
    return ms.reduce(function (s, m) {
      return s + m.b + m.lr * m.t.reduce(function (a, t) {
        var i = 0; while (t[2][i] >= 0) i = f[t[0][i]] <= t[1][i] ? t[2][i] : t[3][i];
        return a + t[4][i];
      }, 0);
    }, 0) / ms.length;
  }
  var ln = Math.log, b = function (v) { return v ? 1 : 0; };
  A.farBand = function (f) { return f < 1 ? "~1" : f < 2 ? "1~2" : f < 4 ? "2~4" : "4~"; };
  A.features = function (q) {
    var fa = Math.min(12, Math.max(.2, q.ba / q.la)), ag = q.year - q.yb, z = q.zone;
    var v = q.dongGong.slice().sort(function (x, y) { return x - y; }), n = v.length, h = n >> 1;
    var rel = n >= 3 && q.gong ? ln(q.gong / (n % 2 ? v[h] : (v[h - 1] + v[h]) / 2)) : 0;
    return [ln(q.la / 250), ln(fa / 2), b(ag <= 5), b(ag > 5 && ag <= 15), b(ag >= 35), rel, Math.abs(rel), b(z === "준공업"), b(/상업/.test(z)), b(z === "준주거"),
      b(/제1종/.test(z)), b(/제3종/.test(z)), b(/녹지|관리|개발제한/.test(z)), b(!q.alley), q.ow, q.gs ? ln(q.comp / q.gs) : 0, q.rl && q.gs ? ln(q.rl / q.gs) : 0,
      ln(Math.max(q.est, 1) / 30), b(ag > 45), ag, q.lat, q.lng, ln(q.gong + 1), ln(q.comp), ln(q.gs || q.comp), ln(q.rl || q.comp), q.ru, q.dsh, q.n, ln(Math.max(q.bl, .01))];
  };
  /* 돌려주는 값: k 곱할 배율, gr 등급(0 높음 1 보통 2 낮음), cons 보수값 배율, seg 같은 조건 과거 채점.
     off 는 입력이 모자라 계산하지 않았다는 뜻. raw 는 채점용(보정 없이 입력값만 돌려줌) */
  A.key = function (q) { var fa = q.ba / q.la; return [q.pnu2, q.zone, A.farBand(fa), q.yb <= 1995 ? "구" : "신"].join("|"); };
  A.calc = function (q) {
    var M = A.data, ok = q.la > 0 && q.ba > 0 && q.yb > 0 && q.gong > 0 && q.zone && q.comp > 0 && /^(11|41|28)$/.test(q.pnu2);
    if (A.raw) return { k: 1, f: ok ? A.features(q) : null, key: ok ? A.key(q) : "" };
    if (!M) return null;
    if (!ok) return { off: 1, k: 1 };
    var f = A.features(q), k = Math.max(1 - M.cap, Math.min(1 + M.cap, Math.exp(M.share * run(M.adj, f))));
    var r = run(M.risk, f.concat([Math.abs(f[15]), Math.abs(f[16])])), gr = r < M.cut[0] ? 0 : r < M.cut[1] ? 1 : 2;
    var old = q.yb <= 1995, fa = q.ba / q.la, seg = M.seg[A.key(q)], nm = [q.zone];
    if (seg) nm.push({ "~1": "용적률 100% 미만", "1~2": "용적률 100~200%", "2~4": "용적률 200~400%", "4~": "용적률 400% 이상" }[A.farBand(fa)], old ? "1995년 이전" : "1996년 이후");
    else seg = M.seg[q.pnu2 + "|" + q.zone];
    var sido = { 11: "서울", 41: "경기", 28: "인천" }[q.pnu2];
    return { k: k, risk: r, gr: gr, cons: M.cons[gr], hold: M.hold, seg: seg || null, segName: sido + " " + nm.join(" · "), base: M.base[q.pnu2], sido: sido, oldLow: old && fa < 2, old: M.old[q.pnu2] };
  };
})();
