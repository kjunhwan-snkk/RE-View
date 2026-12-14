/* =========================================================================
   규모검토 — 필지 건축규모 사전검토
   구성: VWorld 조회 → 용도지역 상한(서울시 조례·법정·지구단위) → 용도 프리셋
        → 규모·층별면적 계산 → 2D/3D/주차 도면 → 사업수지 → 검토이력 → 인쇄
   ========================================================================= */
(function (window, document) {
  "use strict";

  var PY = 3.305785;
  var VW_KEY = "7F2C87C8-D328-45AB-8FEE-5F46E457C8F9";
  var LS_HIST = "dc_volume_history_v1";
  var LS_PARAM = "dc_volume_params_v1";

  /* ---- 용도지역 상한 (2026-12 기준) ----
     ZONE = 국토의 계획 및 이용에 관한 법률 시행령 제84조(건폐율)·제85조(용적률) 법정 상한값
     SEOUL_ZONE = 서울특별시 도시계획 조례 제44조(건폐율)·제48조(용적률) 상한
       · 제2종전용주거 40%/120%, 제1종일반 60%/150%, 제2종일반 60%/200%,
         제3종일반 50%/250%, 준주거 60%/400%, 중심상업 60%/1,000%(서울도심 800%),
         일반상업 60%/800%(도심 600%), 근린·유통상업 60%/600%(도심 500%),
         준공업 60%/400%, 녹지 20%/50% */
  var ZONE = {
    "제1종전용주거지역": { bcr: 50, far: 100 },
    "제2종전용주거지역": { bcr: 50, far: 150 },
    "제1종일반주거지역": { bcr: 60, far: 200 },
    "제2종일반주거지역": { bcr: 60, far: 250 },
    "제3종일반주거지역": { bcr: 50, far: 300 },
    "준주거지역": { bcr: 70, far: 500 },
    "중심상업지역": { bcr: 90, far: 1500 },
    "일반상업지역": { bcr: 80, far: 1300 },
    "근린상업지역": { bcr: 70, far: 900 },
    "유통상업지역": { bcr: 80, far: 1100 },
    "전용공업지역": { bcr: 70, far: 300 },
    "일반공업지역": { bcr: 70, far: 350 },
    "준공업지역": { bcr: 70, far: 400 },
    "보전녹지지역": { bcr: 20, far: 80 },
    "생산녹지지역": { bcr: 20, far: 100 },
    "자연녹지지역": { bcr: 20, far: 100 },
    "계획관리지역": { bcr: 40, far: 100 },
    "생산관리지역": { bcr: 20, far: 80 },
    "보전관리지역": { bcr: 20, far: 80 },
    "농림지역": { bcr: 20, far: 100 },
    "자연환경보전지역": { bcr: 20, far: 80 }
  };
  var SEOUL_ZONE = {
    "제1종전용주거지역": { bcr: 50, far: 100 },
    "제2종전용주거지역": { bcr: 40, far: 120 },
    "제1종일반주거지역": { bcr: 60, far: 150 },
    "제2종일반주거지역": { bcr: 60, far: 200 },
    "제3종일반주거지역": { bcr: 50, far: 250 },
    "준주거지역": { bcr: 60, far: 400 },
    "중심상업지역": { bcr: 60, far: 1000 },
    "일반상업지역": { bcr: 60, far: 800 },
    "근린상업지역": { bcr: 60, far: 600 },
    "유통상업지역": { bcr: 60, far: 600 },
    "전용공업지역": { bcr: 60, far: 200 },
    "일반공업지역": { bcr: 60, far: 200 },
    "준공업지역": { bcr: 60, far: 400 },
    "보전녹지지역": { bcr: 20, far: 50 },
    "생산녹지지역": { bcr: 20, far: 50 },
    "자연녹지지역": { bcr: 20, far: 50 },
    "계획관리지역": { bcr: 40, far: 100 },
    "생산관리지역": { bcr: 20, far: 80 },
    "보전관리지역": { bcr: 20, far: 80 },
    "농림지역": { bcr: 20, far: 100 },
    "자연환경보전지역": { bcr: 20, far: 80 }
  };

  /* ---- 용도지역 안에서의 건축제한 (용도지역 × 계획 용도 적합성) ----
     근거: 국토계획법 시행령 제71조 별표 2~14, 서울특별시 도시계획 조례 제27~35조
     lv: ok(허용) / cond(조건부·규모·입지 요건) / no(불가)
     cap: 용도 바닥면적 합계 상한(㎡) */
  var ZONE_USE = {
    J1E: {
      retail: { lv: "cond", why: "제1종근린생활시설 중 주민공동이용시설 등 일부만 허용" },
      office: { lv: "no", why: "업무시설은 건축할 수 없습니다" },
      mixed: { lv: "no", why: "업무시설이 포함되어 건축할 수 없습니다" },
      housing: { lv: "no", why: "공동주택은 건축할 수 없고 단독주택만 허용됩니다" },
      officetel: { lv: "no", why: "오피스텔(업무시설)은 건축할 수 없습니다" },
      hotel: { lv: "no", why: "숙박시설은 건축할 수 없습니다" },
      sales: { lv: "no", why: "판매시설은 건축할 수 없습니다" },
      detached: { lv: "ok" }
    },
    J2E: {
      retail: { lv: "cond", why: "제1종근린생활시설만 허용되고 제2종근린생활시설은 제한됩니다" },
      office: { lv: "no", why: "업무시설은 건축할 수 없습니다" },
      mixed: { lv: "no", why: "업무시설이 포함되어 건축할 수 없습니다" },
      housing: { lv: "cond", why: "공동주택 중 연립·다세대 등만 검토 대상입니다(아파트는 지구단위계획 확인)" },
      officetel: { lv: "no", why: "오피스텔(업무시설)은 건축할 수 없습니다" },
      hotel: { lv: "no", why: "숙박시설은 건축할 수 없습니다" },
      sales: { lv: "no", why: "판매시설은 건축할 수 없습니다" },
      detached: { lv: "ok" }
    },
    J1G: {
      retail: { lv: "ok", why: "제1·2종근린생활시설 허용(조례 용도는 4층 이하)" },
      office: { lv: "no", why: "일반 업무시설은 건축할 수 없습니다(오피스텔 3,000㎡ 미만만 조례 허용)" },
      mixed: { lv: "no", why: "업무시설이 포함되어 건축할 수 없습니다" },
      housing: { lv: "ok" },
      officetel: { lv: "cond", why: "업무시설 중 오피스텔로서 용도 바닥면적 3,000㎡ 미만만 허용", cap: 3000 },
      hotel: { lv: "no", why: "숙박시설은 건축할 수 없습니다" },
      sales: { lv: "no", why: "판매시설은 건축할 수 없습니다" },
      detached: { lv: "ok" }
    },
    J2G: {
      retail: { lv: "ok", why: "제1·2종근린생활시설 허용" },
      office: { lv: "cond", why: "업무시설(공공업무·금융업소·사무소) 용도 바닥면적 3,000㎡ 미만만 허용", cap: 3000 },
      mixed: { lv: "cond", why: "근생은 허용, 업무 부분은 용도 바닥면적 3,000㎡ 미만이어야 합니다", cap: 3000 },
      housing: { lv: "ok" },
      officetel: { lv: "no", why: "서울시 도시계획 조례상 제2종일반주거지역에 오피스텔은 건축할 수 없습니다" },
      hotel: { lv: "no", why: "숙박시설은 건축할 수 없습니다(관광숙박업 등 별도 요건)" },
      sales: { lv: "cond", why: "판매시설 중 일부만 2,000㎡ 미만·15m 이상 도로 접도 조건으로 허용" },
      detached: { lv: "ok" }
    },
    J3G: {
      retail: { lv: "ok" },
      office: { lv: "cond", why: "업무시설 용도 바닥면적 3,000㎡ 미만만 허용", cap: 3000 },
      mixed: { lv: "cond", why: "업무 부분은 용도 바닥면적 3,000㎡ 미만이어야 합니다", cap: 3000 },
      housing: { lv: "ok" },
      officetel: { lv: "cond", why: "오피스텔은 너비 20m 이상 도로에 접한 대지에서만 허용", cap: 3000 },
      hotel: { lv: "no", why: "숙박시설은 이 용도지역에서 건축할 수 없습니다" },
      sales: { lv: "cond", why: "판매시설은 2,000㎡ 미만·너비 20m 이상 도로 접도 조건으로 허용" },
      detached: { lv: "ok" }
    },
    QJ: {
      retail: { lv: "ok" },
      office: { lv: "ok" },
      mixed: { lv: "ok" },
      housing: { lv: "cond", why: "공동주택은 주거외 용도 20% 이상을 섞은 주거복합만 가능(심의 시 10%)" },
      officetel: { lv: "ok" },
      hotel: { lv: "cond", why: "일반숙박시설은 가능하나 생활숙박시설은 건축할 수 없습니다" },
      sales: { lv: "ok" },
      detached: { lv: "ok" }
    },
    COM: {
      retail: { lv: "ok" },
      office: { lv: "ok" },
      mixed: { lv: "ok" },
      housing: { lv: "cond", why: "공동주택은 주거외 용도 20% 이상(심의 시 10%)을 섞은 주거복합만 가능하고 주거 용적률 400% 이하" },
      officetel: { lv: "ok" },
      hotel: { lv: "ok" },
      sales: { lv: "ok" },
      detached: { lv: "cond", why: "단독주택은 다른 용도와 복합된 경우만 허용됩니다" }
    },
    IND: {
      retail: { lv: "ok" },
      office: { lv: "cond", why: "업무시설은 지식산업센터 지원시설 등 일부만 허용됩니다" },
      mixed: { lv: "cond", why: "업무 부분은 지식산업센터 지원시설 등 일부만 허용됩니다" },
      housing: { lv: "cond", why: "공동주택은 준공업지역에서만 250% 이하로 허용됩니다" },
      officetel: { lv: "cond", why: "준공업지역 외에는 오피스텔을 짓기 어렵습니다" },
      hotel: { lv: "no", why: "숙박시설은 이 용도지역에서 건축할 수 없습니다" },
      sales: { lv: "cond", why: "판매시설은 일부만 허용됩니다" },
      detached: { lv: "cond", why: "단독주택은 준공업지역에서 일부 허용됩니다" }
    },
    GRN: {
      retail: { lv: "cond", why: "자연녹지지역에서 제1종근생·제2종근생 일부만 허용됩니다" },
      office: { lv: "no", why: "업무시설은 녹지지역에서 건축할 수 없습니다" },
      mixed: { lv: "no", why: "업무시설이 포함되어 건축할 수 없습니다" },
      housing: { lv: "cond", why: "자연녹지지역에서 단독주택만 일부 허용됩니다" },
      officetel: { lv: "no", why: "오피스텔은 녹지지역에서 건축할 수 없습니다" },
      hotel: { lv: "no", why: "숙박시설은 녹지지역에서 건축할 수 없습니다" },
      sales: { lv: "no", why: "판매시설은 녹지지역에서 건축할 수 없습니다" },
      detached: { lv: "cond", why: "자연녹지지역에서 단독주택만 일부 허용됩니다" }
    },
    MAN: {
      retail: { lv: "cond", why: "계획관리지역은 허용되나 생산·보전관리지역은 제한됩니다" },
      office: { lv: "cond", why: "계획관리지역에서 일부 허용, 생산·보전관리지역은 제한" },
      mixed: { lv: "cond", why: "계획관리지역 위주로 검토 가능" },
      housing: { lv: "cond", why: "계획관리지역에서 일부 허용" },
      officetel: { lv: "cond", why: "계획관리지역에서 일부 허용" },
      hotel: { lv: "cond", why: "계획관리지역에서 일부 허용" },
      sales: { lv: "cond", why: "계획관리지역에서 일부 허용" },
      detached: { lv: "ok" }
    },
    AGR: {
      retail: { lv: "no", why: "농림지역은 농림어업용 건축물 위주로만 허용됩니다" },
      office: { lv: "no", why: "업무시설은 건축할 수 없습니다" },
      mixed: { lv: "no", why: "업무시설이 포함되어 건축할 수 없습니다" },
      housing: { lv: "cond", why: "농가주택 등 예외만 허용됩니다" },
      officetel: { lv: "no", why: "오피스텔은 건축할 수 없습니다" },
      hotel: { lv: "no", why: "숙박시설은 건축할 수 없습니다" },
      sales: { lv: "no", why: "판매시설은 건축할 수 없습니다" },
      detached: { lv: "cond", why: "농가주택 등 예외만 허용됩니다" }
    },
    NAT: {
      retail: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      office: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      mixed: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      housing: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      officetel: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      hotel: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      sales: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" },
      detached: { lv: "no", why: "자연환경보전지역은 원칙적으로 건축할 수 없습니다" }
    }
  };
  var ZONE_GROUP_LABEL = {
    J1E: "제1종전용주거지역", J2E: "제2종전용주거지역", J1G: "제1종일반주거지역",
    J2G: "제2종일반주거지역", J3G: "제3종일반주거지역", QJ: "준주거지역",
    COM: "상업지역", IND: "공업지역", GRN: "녹지지역", MAN: "관리지역",
    AGR: "농림지역", NAT: "자연환경보전지역"
  };
  /* 용도지역별 실무 층수 상한(조례·정비계획 기준, 없으면 0) */
  var ZONE_FLOOR_CAP = { J1G: 4 };

  /* ---- 주차 산정 기준 (서울시 주차장 설치 및 관리 조례 별표2) ----
     근생·숙박 134㎡/대, 일반업무·판매 100㎡/대, 주거는 세대·호실 기준 */
  var USE_LIST = [
    { k: "근생(소매)", rate: 134 },
    { k: "근생(음식점)", rate: 134 },
    { k: "근생(의원)", rate: 134 },
    { k: "업무시설(사무소)", rate: 100 },
    { k: "판매시설", rate: 100 },
    { k: "숙박시설", rate: 134 },
    { k: "공동주택(세대)", rate: 0, dwell: "housing" },
    { k: "오피스텔(호실)", rate: 0, dwell: "officetel" },
    { k: "문화집회시설", rate: 100 },
    { k: "의료시설", rate: 100 },
    { k: "교육연구시설", rate: 200 },
    { k: "공장", rate: 233 },
    { k: "창고시설", rate: 267 }
  ];
  var USE_RATE = {}, USE_ITEM = {};
  USE_LIST.forEach(function (u) { USE_RATE[u.k] = u.rate; USE_ITEM[u.k] = u; });

  /* ---- 용도 프리셋: 선택 한 번으로 층고·코어율·매스·주차·단가를 전환 ---- */
  var MAIN_USE = {
    retail: {
      label: "근린생활시설 (리테일·상가)", short: "근생",
      f1: 4.5, fh: 3.8, b1: 3.8, b2: 3.5,
      core: 0.035, coreMin: 24, coreType: "simple",
      low: 2, upper: 88, basement: 82,
      rgb: "216,196,150", c3d: 0xc9a86a, c3dSel: 0xefdfc0,
      eff: 0.62, cost: 1300, sale: 3000, rent: "월 4.5~6.5만원/㎡",
      park: "근생 134㎡/대",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push(f === 1 ? "근생(소매)" : f <= 2 ? "근생(음식점)" : f <= 4 ? "근생(의원)" : "근생(소매)");
        return a;
      }
    },
    office: {
      label: "업무시설 (오피스)", short: "업무",
      f1: 5.0, fh: 3.9, b1: 4.2, b2: 3.8,
      core: 0.075, coreMin: 60, coreType: "large",
      low: 1, upper: 100, basement: 85,
      rgb: "160,190,209", c3d: 0x8fb3c9, c3dSel: 0xe2f2f8,
      eff: 0.68, cost: 1500, sale: 3200, rent: "월 3.0~4.2만원/㎡",
      park: "업무 100㎡/대",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push(f === 1 ? "근생(소매)" : "업무시설(사무소)");
        return a;
      }
    },
    mixed: {
      label: "복합 (저층 근생 + 상층 업무)", short: "복합",
      f1: 4.8, fh: 3.9, b1: 4.0, b2: 3.6,
      core: 0.06, coreMin: 40, coreType: "large",
      low: 2, upper: 82, basement: 84,
      rgb: "158,199,179", c3d: 0x9ec7b3, c3dSel: 0xdff0e7,
      eff: 0.65, cost: 1450, sale: 3300, rent: "근생 5.0 · 업무 3.6만원/㎡",
      park: "근생 134 · 업무 100㎡/대",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push(f <= 2 ? "근생(소매)" : f === 3 ? "근생(음식점)" : "업무시설(사무소)");
        return a;
      }
    },
    housing: {
      label: "공동주택 (아파트·다세대)", short: "공동주택",
      f1: 3.6, fh: 3.0, b1: 3.5, b2: 3.3,
      core: 0.045, coreMin: 30, coreType: "normal",
      low: 1, upper: 78, basement: 88,
      rgb: "216,195,160", c3d: 0xd8c3a0, c3dSel: 0xf2e8d4,
      eff: 0.65, hh: 84.9, hhPer: 1.0, dwellLabel: "공동주택",
      cost: 1100, sale: 3500, rent: "분양·전세 중심",
      park: "세대당 1대 (전용 60㎡ 초과)",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push("공동주택(세대)");
        return a;
      }
    },
    officetel: {
      label: "오피스텔 (주거·업무형)", short: "오피스텔",
      f1: 3.6, fh: 3.0, b1: 3.5, b2: 3.3,
      core: 0.05, coreMin: 30, coreType: "normal",
      low: 1, upper: 80, basement: 86,
      rgb: "168,198,201", c3d: 0xa8c6c9, c3dSel: 0xe3f2f3,
      eff: 0.55, hh: 45, hhPer: 0.8, dwellLabel: "오피스텔",
      cost: 1150, sale: 2400, rent: "월 2.2~3.2만원/㎡",
      park: "호실당 0.8대 (전용 30~60㎡)",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push(f === 1 ? "근생(소매)" : "오피스텔(호실)");
        return a;
      }
    },
    hotel: {
      label: "숙박시설 (호텔·생활숙박)", short: "숙박",
      f1: 4.5, fh: 3.4, b1: 4.0, b2: 3.6,
      core: 0.08, coreMin: 45, coreType: "large",
      low: 1, upper: 90, basement: 85,
      rgb: "183,158,201", c3d: 0xb79ec9, c3dSel: 0xeadff5,
      eff: 0.60, cost: 1600, sale: 3000, rent: "객실 단가 기준 별도",
      park: "숙박 134㎡/대",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push(f === 1 ? "근생(음식점)" : "숙박시설");
        return a;
      }
    },
    sales: {
      label: "판매시설 (대형 리테일)", short: "판매",
      f1: 5.0, fh: 4.5, b1: 3.8, b2: 3.5,
      core: 0.06, coreMin: 40, coreType: "large",
      low: 2, upper: 95, basement: 82,
      rgb: "207,154,122", c3d: 0xcf9a7a, c3dSel: 0xf3dbc9,
      eff: 0.70, cost: 1350, sale: 2600, rent: "월 2.8~4.0만원/㎡",
      park: "판매 100㎡/대",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push("판매시설");
        return a;
      }
    },
    detached: {
      label: "단독주택 (다가구·다세대)", short: "단독",
      f1: 3.3, fh: 2.9, b1: 3.0, b2: 3.0,
      core: 0.025, coreMin: 16, coreType: "simple",
      low: 1, upper: 92, basement: 78,
      rgb: "209,196,170", c3d: 0xd1c4aa, c3dSel: 0xf2ead9,
      eff: 0.70, hh: 66, hhPer: 1.0, dwellLabel: "다가구·다세대",
      cost: 1050, sale: 3100, rent: "분양·전세 중심",
      park: "세대당 1대 (전용 60㎡ 초과)",
      uses: function (n) {
        var a = [];
        for (var f = 1; f <= n; f++) a.push("공동주택(세대)");
        return a;
      }
    }
  };
  var MAIN_USE_ORDER = ["retail", "office", "mixed", "housing", "officetel", "hotel", "sales", "detached"];

  var CORE_TYPES = {
    simple: { label: "간소형 · WC 층내", factor: 0.035, min: 24, name: "계단 1 · EV 1" },
    normal: { label: "일반형 · 공용 WC", factor: 0.055, min: 36, name: "계단 2 · EV 2 · WC" },
    large: { label: "확장형 · WC·EV 확대", factor: 0.075, min: 54, name: "계단 2 · EV 3 · WC" }
  };

  var S = {
    ready: false,
    addr: "",
    pnu: "",
    lat: 0, lng: 0,
    la: 0,
    jiga: 0,
    jimok: "",
    designations: [],
    districts: [],
    dgu: [],           // 지구단위계획구역 지정 내역
    basis: "seoul",    // seoul | legal | district
    plan: { base: 0, allow: 0, cap: 0, bcr: 0 },  // 지구단위계획 직접입력
    mainUse: "mixed",
    ring: [],          // WGS84 [[lng,lat],...]
    localPoly: [],     // meters
    bldg: null,
    view: "plan",
    floor: 1,
    zoom: 1,
    panX: 0, panY: 0,
    params: null,
    M: null,
    savedParams: null
  };

  /* ---------------- helpers ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n0(v) { return (v == null || isNaN(v)) ? "-" : Math.round(v).toLocaleString("ko-KR"); }
  function n1(v) { return (v == null || isNaN(v)) ? "-" : (Math.round(v * 10) / 10).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function n2(v) { return (v == null || isNaN(v)) ? "-" : (Math.round(v * 100) / 100).toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pyeong(m2) { return m2 / PY; }
  function m2p(m2) { return n0(m2) + "㎡ · " + n1(pyeong(m2)) + "평"; }
  function eok(manwon) { // 만원 → 억원 문자열
    if (manwon == null || isNaN(manwon)) return "-";
    var e = manwon / 10000;
    if (Math.abs(e) >= 100) return n0(e) + "억";
    return n2(e) + "억";
  }
  function setStatus(msg, kind) {
    var box = $("#vs-status");
    if (!msg) { box.hidden = true; return; }
    box.hidden = false;
    box.className = "vs-alert vs-noprint" + (kind === "ok" ? " ok" : kind === "err" ? " err" : "");
    $("#vs-status-msg").textContent = msg;
  }

  function jsonp(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var cb = "_vw" + Math.random().toString(36).slice(2);
      var sc = document.createElement("script");
      var done = false;
      function netErr(msg) { var e = new Error(msg); e.kind = "network"; return e; }
      var timer = setTimeout(function () {
        if (done) return; done = true; cleanup(); reject(netErr("timeout"));
      }, timeoutMs || 15000);
      function cleanup() {
        clearTimeout(timer);
        if (sc.parentNode) sc.parentNode.removeChild(sc);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      }
      window[cb] = function (res) { if (done) return; done = true; cleanup(); resolve(res); };
      sc.onerror = function () { if (done) return; done = true; cleanup(); reject(netErr("network")); };
      sc.src = url + (url.indexOf("?") >= 0 ? "&" : "?") + "callback=" + cb;
      (document.head || document.body).appendChild(sc);
    });
  }
  function vwData(params) {
    var domain = location.hostname || "kjunhwan-snkk.github.io";
    var qs = Object.keys(params).map(function (k) {
      return k + "=" + encodeURIComponent(params[k]);
    }).join("&");
    return jsonp("https://api.vworld.kr/req/data?service=data&request=GetFeature&version=2.0&format=json&errorformat=json&key=" +
      encodeURIComponent(VW_KEY) + "&domain=" + encodeURIComponent(domain) + "&crs=EPSG:4326&" + qs);
  }
  function vwNed(path, params) {
    var domain = location.hostname || "kjunhwan-snkk.github.io";
    var qs = Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return jsonp("https://api.vworld.kr/ned/data/" + path + "?key=" + encodeURIComponent(VW_KEY) +
      "&domain=" + encodeURIComponent(domain) + "&format=json&" + qs);
  }
  function feats(res) {
    var fc = res && res.response && res.response.result && res.response.result.featureCollection;
    return (fc && fc.features) || [];
  }

  /* ---------------- geometry ---------------- */
  function ringOf(feature) {
    var g = feature && feature.geometry;
    if (!g || !g.coordinates) return [];
    var coords = g.coordinates;
    if (g.type === "Polygon") return coords[0] || [];
    if (g.type === "MultiPolygon") {
      var best = [], bestA = 0;
      coords.forEach(function (poly) {
        var r = poly[0] || [];
        var a = Math.abs(ringArea(r));
        if (a > bestA) { bestA = a; best = r; }
      });
      return best;
    }
    return [];
  }
  function polyRingsOf(feature) {
    var g = feature && feature.geometry;
    if (!g || !g.coordinates) return [];
    if (g.type === "Polygon") return [g.coordinates[0] || []];
    if (g.type === "MultiPolygon") return g.coordinates.map(function (p) { return p[0] || []; });
    return [];
  }
  function ringArea(ring) {
    var a = 0;
    for (var i = 0, n = ring.length; i < n; i++) {
      var p = ring[i], q = ring[(i + 1) % n];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  }
  function project(ring, lat0, lng0) {
    var mPerLat = 110574, mPerLng = 111320 * Math.cos(lat0 * Math.PI / 180);
    return ring.map(function (p) {
      return [(p[0] - lng0) * mPerLng, (p[1] - lat0) * mPerLat];
    });
  }
  function centroid(poly) {
    var cx = 0, cy = 0, a = 0;
    for (var i = 0, n = poly.length; i < n; i++) {
      var p = poly[i], q = poly[(i + 1) % n];
      var cr = p[0] * q[1] - q[0] * p[1];
      a += cr; cx += (p[0] + q[0]) * cr; cy += (p[1] + q[1]) * cr;
    }
    if (Math.abs(a) < 1e-9) {
      var sx = 0, sy = 0;
      poly.forEach(function (p) { sx += p[0]; sy += p[1]; });
      return [sx / poly.length, sy / poly.length];
    }
    a *= 3;
    return [cx / a, cy / a];
  }
  function areaOf(poly) { return Math.abs(ringArea(poly)); }
  function scalePoly(poly, f) {
    var c = centroid(poly);
    return poly.map(function (p) { return [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]; });
  }
  function pointInPoly(pt, poly) {
    var x = pt[0], y = pt[1], inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function bbox(poly) {
    var b = [1e9, 1e9, -1e9, -1e9];
    poly.forEach(function (p) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]);
      b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    });
    return b;
  }
  function multiPolyArea(mp) {
    var a = 0;
    (mp || []).forEach(function (poly) {
      if (!poly.length) return;
      a += Math.abs(ringArea(poly[0]));
      for (var i = 1; i < poly.length; i++) a -= Math.abs(ringArea(poly[i]));
    });
    return Math.max(0, a);
  }
  function biggestRing(mp) {
    var best = null, bestA = 0;
    (mp || []).forEach(function (poly) {
      var r = poly && poly[0];
      if (!r || r.length < 3) return;
      var a = Math.abs(ringArea(r));
      if (a > bestA) { bestA = a; best = r; }
    });
    return best;
  }

  // 대지 경계 안에 들어오는 건축 바닥: 중심 배율 후 대지와 교집합으로 보정
  var FOOT_CACHE = {};
  function footprintPoly(poly, targetArea) {
    var key = Math.round(targetArea);
    if (FOOT_CACHE[key]) return FOOT_CACHE[key];
    var base = areaOf(poly);
    if (!base || targetArea <= 0) return poly;
    var f = Math.sqrt(targetArea / base);
    var scale = Math.min(0.995, f);
    var best = null, bestA = 0;
    for (var i = 0; i < 24; i++) {
      var cand = scalePoly(poly, scale);
      var clipped = cand;
      if (window.polygonClipping) {
        try {
          var res = window.polygonClipping.intersection([poly], [cand]);
          var r = biggestRing(res);
          if (r) clipped = r;
        } catch (e) {}
      }
      var a = areaOf(clipped);
      if (a > bestA) { bestA = a; best = clipped; }
      if (a >= targetArea * 0.98) break;
      scale = Math.min(0.995, scale * 1.02);
    }
    if (!best) best = scalePoly(poly, Math.min(0.995, f));
    FOOT_CACHE[key] = best;
    return best;
  }

  // 상층 바닥: 1층 바닥(기준) 형상을 중심축소해 항상 1층 안에 들어가도록 한다
  var UPPER_CACHE = {};
  function upperPolyOf(basePoly, baseArea, targetArea) {
    if (!basePoly || basePoly.length < 3) return basePoly;
    if (targetArea >= baseArea - 0.5) return basePoly;
    var key = Math.round(targetArea) + ":" + Math.round(baseArea);
    if (UPPER_CACHE[key]) return UPPER_CACHE[key];
    var p = scalePoly(basePoly, Math.sqrt(Math.max(0.01, targetArea) / Math.max(1, baseArea)));
    if (window.polygonClipping) {
      try {
        var r = biggestRing(window.polygonClipping.intersection([basePoly], [p]));
        if (r && areaOf(r) > 1) p = r;
      } catch (e) {}
    }
    UPPER_CACHE[key] = p;
    return p;
  }

  /* 대지가 직각 사각형에 가까운지 */
  function isRoughRect(poly) {
    if (!poly || poly.length < 3) return false;
    var bb = bbox(poly);
    var ba = Math.max(1e-6, (bb[2] - bb[0]) * (bb[3] - bb[1]));
    return areaOf(poly) / ba > 0.85;
  }
  /* 일조권 배치: 대지 폭을 꽉 쓰고 남북깊이를 줄여 목표 건축면적을 유지한 채 정북 이격을 확보한다 */
  function daylightFootprintRect(sitePoly, footArea, need) {
    var sb = bbox(sitePoly);
    var ew = Math.max(1, sb[2] - sb[0]), ns = Math.max(1, sb[3] - sb[1]);
    var room = Math.max(2, (sb[3] - need) - sb[1]);
    var depth = Math.min(ns, room, Math.max(2, footArea / ew));
    var width = Math.min(ew, footArea / Math.max(0.1, depth));
    var cx = (sb[0] + sb[2]) / 2;
    var rect = [[cx - width / 2, sb[1]], [cx + width / 2, sb[1]], [cx + width / 2, sb[1] + depth], [cx - width / 2, sb[1] + depth]];
    if (window.polygonClipping) {
      try {
        var r = biggestRing(window.polygonClipping.intersection([sitePoly], [rect]));
        if (r && areaOf(r) > 1) return r;
      } catch (e) {}
    }
    return rect;
  }

  /* 일조권 이격: 정북 경계에서 need만큼 띄우도록 매스를 남쪽에 붙이고, 자리가 모자라면 남북깊이를 줄인다 */
  function fitFootprintDaylight(fp, sitePoly, need) {
    if (!fp || fp.length < 3 || !sitePoly || sitePoly.length < 3 || !(need > 0)) return fp;
    var sb = bbox(sitePoly), fb = bbox(fp);
    var limit = sb[3] - need;
    if (fb[3] <= limit) return fp;
    var dy = limit - fb[3];
    if (fb[1] + dy >= sb[1] - 0.001) {
      return fp.map(function (q) { return [q[0], q[1] + dy]; });
    }
    var room = Math.max(2, limit - sb[1]);
    var depth = Math.max(0.1, fb[3] - fb[1]);
    var k = Math.max(0.2, Math.min(1, room / depth));
    // 깊이를 줄인 만큼 동서로 넓혀 건축면적 손실을 줄인다(대지 폭 안에서)
    var cx0 = (fb[0] + fb[2]) / 2, w0 = Math.max(0.1, fb[2] - fb[0]);
    var kx = Math.min(1 / Math.sqrt(k), Math.max(1, (sb[2] - sb[0]) / w0), 1.6);
    return fp.map(function (q) {
      var nx = clamp(cx0 + (q[0] - cx0) * kx, sb[0], sb[2]);
      return [nx, sb[1] + (q[1] - fb[1]) * k];
    });
  }

  /* ---------------- 조회 ---------------- */
  function lookupPnu(addr, lat, lng) {
    if (addr && /\d/.test(addr)) {
      return jsonp("https://api.vworld.kr/req/search?service=search&request=search&version=2.0&crs=EPSG:4326" +
        "&size=1&page=1&type=address&category=parcel&format=json&errorFormat=json&key=" + encodeURIComponent(VW_KEY) +
        "&query=" + encodeURIComponent(addr)).then(function (r) {
        var it = r && r.response && r.response.result && r.response.result.items && r.response.result.items[0];
        if (!it || !it.id) { var e = new Error("주소를 찾지 못했습니다."); e.kind = "address"; throw e; }
        return {
          pnu: it.id,
          lat: it.point ? parseFloat(it.point.y) : lat,
          lng: it.point ? parseFloat(it.point.x) : lng,
          addr: (it.address && it.address.parcel) || addr
        };
      });
    }
    return vwData({
      data: "LP_PA_CBND_BUBUN", geomFilter: "POINT(" + lng + " " + lat + ")",
      size: 1, page: 1, geometry: "false", attribute: "true"
    }).then(function (r) {
      var f = feats(r)[0];
      if (!f || !f.properties || !f.properties.pnu) { var e2 = new Error("이 지점의 필지를 찾지 못했습니다."); e2.kind = "parcel"; throw e2; }
      return { pnu: f.properties.pnu, lat: lat, lng: lng, addr: f.properties.addr || addr };
    });
  }

  function loadParcel(addr, lat, lng) {
    setStatus("VWorld에서 필지 정보를 조회하는 중입니다…");
    var ringP = null;
    return lookupPnu(addr, lat, lng).then(function (base) {
      S.pnu = base.pnu; S.addr = base.addr; S.lat = base.lat; S.lng = base.lng;
      ringP = vwData({
        data: "LP_PA_CBND_BUBUN", geomFilter: "POINT(" + base.lng + " " + base.lat + ")",
        size: 1, page: 1, geometry: "true", attribute: "true"
      }).then(function (r) {
        var f = feats(r)[0];
        if (f) {
          S.ring = ringOf(f);
          if (f.properties) {
            if (f.properties.jiga && !S.jiga) { S.jiga = parseFloat(f.properties.jiga) || 0; S.jigaYear = String(f.properties.gosi_year || ""); }
            if (f.properties.addr) S.addr = f.properties.addr;
          }
        }
        return f;
      }).catch(function () { return null; });

      var laP = vwNed("ladfrlList", { pnu: base.pnu, numOfRows: 1, pageNo: 1 }).then(function (r) {
        var f = r && r.ladfrlVOList && r.ladfrlVOList.ladfrlVOList && r.ladfrlVOList.ladfrlVOList[0];
        if (f) {
          S.la = parseFloat(f.lndpclAr) || S.la;
          S.jimok = f.lndcgrCodeNm || "";
          if (f.ldCodeNm) S.ldCodeNm = f.ldCodeNm;
        }
      }).catch(function () {});

      var priceP = vwNed("getIndvdLandPriceAttr", { pnu: base.pnu, numOfRows: 50, pageNo: 1 }).then(function (r) {
        var arr = r && r.indvdLandPrices && r.indvdLandPrices.field;
        if (Array.isArray(arr) && arr.length) {
          arr.sort(function (a, b) { return Number(b.stdrYear || 0) - Number(a.stdrYear || 0); });
          var v = parseFloat(arr[0].pblntfPclnd) || 0;
          // 개별공시지가 공표자료(가장 최근 stdrYear)를 우선 적용 — 주소요약 페이지와 같은 기준
          if (v > 0) { S.jiga = v; S.jigaYear = String(arr[0].stdrYear || ""); }
        }
      }).catch(function () {});

      var useP = vwNed("getLandUseAttr", { pnu: base.pnu, numOfRows: 40, pageNo: 1 }).then(function (r) {
        var arr = r && r.landUses && r.landUses.field;
        var seen = {}, out = [];
        (arr || []).forEach(function (x) {
          var nm = x.prposAreaDstrcCodeNm || "";
          if (!nm) return;
          var key = nm + "|" + (x.cnflcAtNm || "");
          if (seen[key]) return;
          seen[key] = 1;
          out.push({ name: nm, flag: x.cnflcAtNm || "", code: x.prposAreaDstrcCode || "", date: x.lastUpdtDt || "" });
        });
        S.designations = out;
        S.dgu = out.filter(function (d) { return /지구단위계획/.test(d.name); });
      }).catch(function () {});

      var bldgP = vwData({
        data: "LT_C_BLDGINFO", geomFilter: "POINT(" + base.lng + " " + base.lat + ")",
        size: 5, page: 1, geometry: "false", attribute: "true"
      }).then(function (r) {
        var arr = feats(r);
        if (arr.length) {
          arr.sort(function (a, b) {
            return (parseFloat((b.properties && b.properties.totalarea) || 0)) -
              (parseFloat((a.properties && a.properties.totalarea) || 0));
          });
          var p = arr[0].properties || {};
          S.bldg = {
            ba: parseFloat(p.totalarea) || 0,
            yb: parseInt(String(p.useapr_day || "").slice(0, 4), 10) || 0,
            fl: (parseInt(p.ugrnd_flr, 10) || 0) + "/" + (parseInt(p.grnd_flr, 10) || 0),
            nm: p.bld_nm || ""
          };
        }
      }).catch(function () {});

      return Promise.all([ringP, laP, priceP, useP, bldgP]);
    }).then(function () {
      if (!S.la && S.ring.length) {
        var lat0 = S.ring[0][1], lng0 = S.ring[0][0];
        S.la = areaOf(project(S.ring, lat0, lng0));
      }
      if (!S.ring.length) { var e3 = new Error("필지 경계를 불러오지 못했습니다."); e3.kind = "parcel"; throw e3; }
      // 필지 구성 초기화 (기본 1필지) — 다필지는 여기에 추가한다
      S.origin = [S.ring[0][1], S.ring[0][0]];
      S.parcels = [{ pnu: S.pnu, addr: S.addr, la: S.la, ring: S.ring, checked: true }];
      S.baseParcel = S.parcels[0];
      S.mapRings = [S.ring];
      S.localPoly = project(S.ring, S.origin[0], S.origin[1]);
      return loadDistricts();
    }).then(function () {
      if (!S.params || S.paramsAddr !== S.addr) {
        S.params = defaultParams();
        S.paramsAddr = S.addr;
        S.floor = 1;
      }
      S.applied = JSON.parse(JSON.stringify(S.params));
      S.ready = true;
      setStatus("");
      S.applied = JSON.parse(JSON.stringify(S.params));
      S.hrefAddr = S.addr;
      updatePriceLink();
      DC.renderNav("volume", S.addr);
      renderAll(true);
    }).catch(function (e) {
      // 주소 미검색 / 필지 미확인 / 네트워크·API 일시 오류를 구분해 안내
      var kind = e && e.kind;
      var msg = e && e.message ? e.message : "";
      if (kind === "address" || msg.indexOf("주소를 찾지 못") >= 0) {
        setStatus("입력한 주소로 필지를 찾지 못했습니다. 번지나 도로명주소를 다시 확인해 주세요.", "err");
      } else if (kind === "parcel" || msg.indexOf("필지를 찾지 못") >= 0) {
        setStatus("필지 경계를 확인하지 못했습니다. 지도에서 필지 위를 다시 클릭하거나 번지로 검색해 주세요.", "err");
      } else {
        setStatus("VWorld 서버 응답이 지연되거나 일시 오류입니다(네트워크·API). 입력한 주소는 그대로 두고 [필지 확인]을 다시 눌러 주세요.", "err");
        try { console.warn("[volume] VWorld 오류:", e); } catch (err) {}
      }
    });
  }

  function updatePriceLink() {
    var a = $("#vs-price-link");
    if (!a) return;
    if (S.addr) {
      a.href = "address.html?address=" + encodeURIComponent(S.addr) + "&tab=dealcheck";
      a.textContent = "이 필지 가격검토 →";
    } else {
      a.href = "address.html?tab=dealcheck";
      a.textContent = "가격검토 →";
    }
  }

  function loadDistricts() {
    FOOT_CACHE = {};
    var lat0 = S.origin ? S.origin[0] : S.ring[0][1], lng0 = S.origin ? S.origin[1] : S.ring[0][0];
    if (!S.localPoly || !S.localPoly.length) S.localPoly = project(S.ring, lat0, lng0);
    var rings = (S.mapRings && S.mapRings.length) ? S.mapRings : [S.ring];
    var b = [1e9, 1e9, -1e9, -1e9];
    rings.forEach(function (r) { var bb = bbox(r); b = [Math.min(b[0], bb[0]), Math.min(b[1], bb[1]), Math.max(b[2], bb[2]), Math.max(b[3], bb[3])]; });
    var siteArea = S.la || areaOf(S.localPoly);
    var zoneNames = S.designations.filter(function (d) {
      return ZONE[d.name] || /지역$/.test(d.name);
    }).map(function (d) { return d.name; });

    function fallback() {
      var name = zoneNames[0] || "용도지역 미확인";
      var z = ZONE[name] || { bcr: 50, far: 250 };
      S.districts = [{ name: name, area: siteArea, bcr: z.bcr, far: z.far, ratio: 1 }];
      S.districtApprox = true;
      return;
    }

    return vwData({
      data: "LT_C_UQ111", geomFilter: "BOX(" + b[0] + "," + b[1] + "," + b[2] + "," + b[3] + ")",
      size: 12, page: 1, geometry: "true", attribute: "true"
    }).then(function (r) {
      var fs = feats(r);
      if (!fs.length || !window.polygonClipping) { fallback(); return; }
      var localSite = S.localPoly;
      var byName = {};
      fs.forEach(function (f) {
        var pr = f.properties || {};
        var nm = pr.uname || pr.uq111_nm || "";
        if (!ZONE[nm]) return;
        var rings = polyRingsOf(f).map(function (ring) { return project(ring, lat0, lng0); });
        if (!rings.length) return;
        (byName[nm] = byName[nm] || []).push(rings);
      });
      var acc = [];
      Object.keys(byName).forEach(function (nm) {
        var polys = byName[nm];
        var merged;
        try {
          merged = polys.length > 1 ? window.polygonClipping.union.apply(null, polys) : polys[0];
        } catch (e) { merged = polys[0]; }
        var inter = null;
        try { inter = window.polygonClipping.intersection([localSite], merged); } catch (e) { inter = null; }
        if (!inter) return;
        var a = multiPolyArea(inter);
        if (a > 1) acc.push({ name: nm, area: a });
      });
      var total = acc.reduce(function (s, x) { return s + x.area; }, 0);
      if (!acc.length || total <= 0) { fallback(); return; }
      var k = siteArea / total;
      acc.forEach(function (x) { x.area = x.area * k; });
      acc.sort(function (a, b2) { return b2.area - a.area; });
      S.districts = acc.map(function (x) {
        var z = ZONE[x.name];
        return { name: x.name, area: x.area, bcr: z.bcr, far: z.far, ratio: x.area / siteArea };
      });
      S.districtApprox = false;
    }).catch(function () { fallback(); });
  }

  /* ---------------- 필지 구성 (다필지) ---------------- */
  function checkedParcels() {
    return (S.parcels || []).filter(function (p) { return p.checked && p.ring && p.ring.length; });
  }
  function rebuildGeometry() {
    var cs = checkedParcels();
    if (!cs.length) return false;
    S.origin = S.origin || [cs[0].ring[0][1], cs[0].ring[0][0]];
    var polys = cs.map(function (p) { return [project(p.ring, S.origin[0], S.origin[1])]; });
    var merged = polys[0];
    if (polys.length > 1 && window.polygonClipping) {
      try { merged = window.polygonClipping.union.apply(null, polys); } catch (e) { merged = polys[0]; }
    }
    var ring = biggestRing(merged) || polys[0][0];
    S.localPoly = ring;
    S.la = cs.reduce(function (s, p) { return s + (p.la || 0); }, 0) || areaOf(ring);
    S.ring = cs[0].ring;
    S.mapRings = cs.map(function (p) { return p.ring; });
    FOOT_CACHE = {};
    return true;
  }
  function applyParcelChange() {
    if (!rebuildGeometry()) { setStatus("선택한 필지가 없습니다. 필지를 하나 이상 체크해 주세요.", "err"); return; }
    setStatus("필지 구성으로 용도지역·면적을 다시 계산하는 중입니다…");
    loadDistricts().then(function () {
      if (!S.params || S.paramsAddr !== S.addr) { S.params = defaultParams(); S.paramsAddr = S.addr; }
      S.ready = true;
      renderAll(true);
      setStatus("필지 구성을 반영했습니다. 구성 필지 " + checkedParcels().length + "개 · 대장상 대지 " + m2p(S.la), "ok");
    });
  }
  function addParcel(addr) {
    setStatus("필지를 추가하는 중입니다…");
    lookupPnu(addr, 0, 0).then(function (base) {
      return vwData({
        data: "LP_PA_CBND_BUBUN", geomFilter: "POINT(" + base.lng + " " + base.lat + ")",
        size: 1, page: 1, geometry: "true", attribute: "true"
      }).then(function (r) {
        var f = feats(r)[0];
        var ring = f ? ringOf(f) : [];
        if (!ring.length) { setStatus("필지 경계를 찾지 못했습니다. 다른 번지로 시도해 주세요.", "err"); return; }
        return vwNed("ladfrlList", { pnu: base.pnu, numOfRows: 1, pageNo: 1 }).then(function (lr) {
          var lf = lr && lr.ladfrlVOList && lr.ladfrlVOList.ladfrlVOList && lr.ladfrlVOList.ladfrlVOList[0];
          return lf ? (parseFloat(lf.lndpclAr) || 0) : 0;
        }).catch(function () { return 0; }).then(function (la) {
          if ((S.parcels || []).some(function (p) { return p.pnu === base.pnu; })) {
            setStatus("이미 추가된 필지입니다.", "err"); return;
          }
          S.parcels.push({ pnu: base.pnu, addr: base.addr, la: la, ring: ring, checked: true });
          applyParcelChange();
        });
      });
    }).catch(function () {
      setStatus("필지를 추가하지 못했습니다. 주소를 확인해 주세요.", "err");
    });
  }

  /* ---------------- 파라미터 ---------------- */
  function profileOf() {
    return MAIN_USE[(S.params && S.params.mainUse) || S.mainUse || "mixed"] || MAIN_USE.mixed;
  }
  function zoneSrc() { return S.basis === "legal" ? ZONE : SEOUL_ZONE; }
  function zoneRow(name) {
    var z = zoneSrc()[name];
    if (!z) z = ZONE[name] || SEOUL_ZONE[name] || { bcr: 50, far: 250 };
    return z;
  }
  function zoneLimits() {
    return (S.districts || []).map(function (d) {
      var z = zoneRow(d.name);
      return { name: d.name, area: d.area, ratio: d.ratio, bcr: z.bcr, far: z.far };
    });
  }
  function weightedLimits() {
    var A = S.la || 0, far = 0, bcr = 0;
    var arr = zoneLimits();
    if (!arr.length) return { far: 250, bcr: 50 };
    var sum = 0;
    arr.forEach(function (d) { sum += d.area || 0; });
    arr.forEach(function (d) {
      var w = A > 0 ? (d.area || 0) / A : (sum > 0 ? (d.area || 0) / sum : 1 / arr.length);
      far += d.far * w; bcr += d.bcr * w;
    });
    return { far: Math.round(far * 100) / 100, bcr: Math.round(bcr * 100) / 100 };
  }
  /* ---------------- 용도지역 × 용도 적합성 ---------------- */
  function zoneGroupOf(name) {
    var n = name || "";
    if (/제1종전용주거/.test(n)) return "J1E";
    if (/제2종전용주거/.test(n)) return "J2E";
    if (/제1종일반주거/.test(n)) return "J1G";
    if (/제2종일반주거/.test(n)) return "J2G";
    if (/제3종일반주거/.test(n)) return "J3G";
    if (/준주거/.test(n)) return "QJ";
    if (/상업지역/.test(n)) return "COM";
    if (/공업지역/.test(n)) return "IND";
    if (/녹지지역/.test(n)) return "GRN";
    if (/관리지역/.test(n)) return "MAN";
    if (/농림지역/.test(n)) return "AGR";
    if (/자연환경보전/.test(n)) return "NAT";
    return "";
  }
  function useRuleAt(key, zoneName) {
    var g = zoneGroupOf(zoneName);
    var r = (ZONE_USE[g] || {})[key];
    return r || { lv: "ok", why: "" };
  }
  function primaryZone() {
    var arr = (S.districts || []).slice();
    if (!arr.length) return "";
    arr.sort(function (a, b) { return (b.area || 0) - (a.area || 0); });
    return arr[0].name;
  }
  function isResidentialZone(name) {
    return /전용주거지역|일반주거지역|준주거지역/.test(name || "");
  }
  function isDaylightZone(name) { return /전용주거지역|일반주거지역/.test(name || ""); }

  /* 용도지역 적합성 종합 판정 — 배너·용도탭·검토메모가 같은 결과를 쓴다 */
  function useAudit() {
    var key = (S.params && S.params.mainUse) || S.mainUse || "mixed";
    var out = { key: key, level: "ok", items: [], forbidden: [], conditional: [], officeArea: 0, dwellArea: 0, suggested: "" };
    var arr = S.districts || [];
    out.suggested = defaultUseKey();
    if (!arr.length) return out;
    var rank = { ok: 0, cond: 1, no: 2 };
    arr.forEach(function (d) {
      var r = useRuleAt(key, d.name);
      if (r.lv === "ok") return;
      var item = { zone: d.name, lv: r.lv, why: r.why || "", ratio: d.ratio || 0 };
      out.items.push(item);
      if (r.lv === "no") out.forbidden.push(item); else out.conditional.push(item);
      if (rank[r.lv] > rank[out.level] && (d.ratio == null || d.ratio >= 0.05)) out.level = r.lv;
    });
    var pz = primaryZone();
    out.primary = pz;
    out.rule = useRuleAt(key, pz);
    var M = S.M;
    if (M && M.useAreas) {
      Object.keys(M.useAreas).forEach(function (u) {
        if (/업무/.test(u)) out.officeArea += M.useAreas[u];
        if (/공동주택|오피스텔/.test(u)) out.dwellArea += M.useAreas[u];
      });
      var cap = out.rule.cap;
      if (cap && out.officeArea >= cap) {
        out.level = "no";
        var over = { zone: pz, lv: "no", why: "업무시설 바닥면적 " + n0(out.officeArea) + "㎡로 허용 상한 " + n0(cap) + "㎡를 넘었습니다", ratio: 1 };
        out.items.push(over); out.forbidden.push(over);
      }
      if ((key === "housing" || key === "detached") && /상업지역|준주거지역/.test(pz) && M.farArea > 0) {
        var nonDwell = Math.max(0, M.farArea - out.dwellArea) / M.farArea * 100;
        out.nonDwellPct = nonDwell;
        if (nonDwell < 20) {
          if (out.level !== "no") out.level = "cond";
          out.items.push({ zone: pz, lv: "cond", why: "주거외 용도 비율 " + n1(nonDwell) + "% — 주거복합은 20%(심의 시 10%) 이상이어야 합니다", ratio: 1 });
        }
      }
    }
    out.levelLabel = out.level === "no" ? "건축 불가" : out.level === "cond" ? "조건부 허용" : "허용";
    return out;
  }

  function zoneShare(re) {
    var arr = S.districts || [], tot = 0, hit = 0;
    arr.forEach(function (d) {
      var a = d.area || 0;
      tot += a;
      if (re.test(d.name)) hit += a;
    });
    return tot > 0 ? hit / tot : 0;
  }
  function defaultUseKey() {
    var pz = primaryZone(), g = zoneGroupOf(pz);
    if (!pz) return "mixed";
    // 상업·준주거가 30% 이상이면 복합(근생+업무)을 기본으로
    if (zoneShare(/상업지역|준주거지역/) >= 0.3) return "mixed";
    var pref = {
      J1E: ["detached"], J2E: ["detached"],
      J1G: ["retail", "detached"], J2G: ["retail", "housing", "detached"],
      J3G: ["retail", "housing"], QJ: ["mixed", "office"],
      COM: ["mixed", "office"], IND: ["mixed", "retail"],
      GRN: ["detached", "retail"], MAN: ["retail", "detached"],
      AGR: ["detached", "retail"], NAT: ["retail", "detached"]
    }[g] || ["retail"];
    return pref[0] || "retail";
  }
  function zoneFloorCap(key) {
    var g = zoneGroupOf(primaryZone());
    var cap = ZONE_FLOOR_CAP[g] || 0;
    if (!cap) return 0;
    if (g === "J1G" && (key === "housing" || key === "detached")) return 0;
    return cap;
  }

  /* ---------------- 일조권 (건축법 제61조, 2026.11.12 시행) ---------------- */
  function daylightSetbackAt(h) {
    if (h <= 10) return 1.5;
    if (h <= 17) return 5;
    return h / 2;
  }
  function daylightContext(p) {
    var pz = primaryZone();
    if (!p || p.daylight === false || !isDaylightZone(pz)) return { applies: false };
    // 필지 일부만 주거지역이면 그 부분 배치로 일조권을 피할 수 있으므로 자동 적용하지 않는다
    var resShare = zoneShare(/전용주거지역|일반주거지역/);
    if (resShare < 0.6) return { applies: false, skipped: "mixed", resShare: resShare };
    var poly = S.localPoly;
    if (!poly || poly.length < 3) return { applies: false };
    var b = bbox(poly);
    var siteNS = b[3] - b[1];
    var siteEW = Math.max(1, b[2] - b[0]);
    var foot = (S.la || 0) * (p.bcrLimit || 0) / 100;
    if (foot <= 0) return { applies: false };
    // 건축면을 동서로 꽉 채우고 남쪽으로 붙였을 때의 최소 남북깊이 — 이게 정북 이격을 가장 크게 확보하는 배치
    var footNS = foot / siteEW;
    var room = Math.max(0, siteNS - footNS);
    var maxH;
    if (room < 1.5) maxH = 8;
    else if (room < 5) maxH = 10;
    else if (room < 8.5) maxH = 17;
    else maxH = Math.min(200, room * 2);
    return {
      applies: true, siteNS: siteNS, footNS: footNS, room: room,
      maxH: maxH, need: daylightSetbackAt(maxH), zone: pz,
      binding: maxH < 120
    };
  }
  function floorsByHeight(H, p) {
    if (!(H > 2)) return 1;
    var n = 1 + Math.floor((H - p.f1Height) / Math.max(0.1, p.floorHeight) + 1e-6);
    return clamp(n, 1, 60);
  }

  /* ---------------- 층수 상한 (용적률·층수제한·일조권) ---------------- */
  function farAtFloors(p, n) {
    var A = S.la || 0;
    if (!A) return 0;
    var foot = A * p.bcrLimit / 100;
    var upper = foot * p.upperRatio / 100;
    var low = clamp(p.lowZone, 1, Math.max(1, n));
    return (low * foot + Math.max(0, n - low) * upper) / A * 100;
  }
  function farCeiling(p) {
    var A = S.la || 0;
    if (!A) return 40;
    var foot = A * p.bcrLimit / 100;
    var upper = foot * p.upperRatio / 100;
    var low = clamp(p.lowZone, 1, 60);
    if (upper <= 0.001) return 60;
    var target = (p.farLimit / 100) * A;
    var n = low + (target - low * foot) / upper;
    var cap = Math.floor(n + 1e-6);
    var guard = 0;
    while (cap > 1 && farAtFloors(p, cap) > p.farLimit + 0.05 && guard++ < 80) cap -= 1;
    return clamp(cap, 1, 60);
  }
  function floorCeiling(p) {
    if (!p) return 40;
    var cap = farCeiling(p);
    var zc = zoneFloorCap(p.mainUse);
    if (zc) cap = Math.min(cap, zc);
    var dl = daylightContext(p);
    S.daylight = dl;
    if (dl.applies) cap = Math.min(cap, floorsByHeight(dl.maxH, p));
    return clamp(cap, 1, 60);
  }

  function basisLabel() {
    return S.basis === "legal" ? "국토법 법정 상한" : S.basis === "district" ? "지구단위계획 직접입력" : "서울시 조례";
  }
  function lawHintText() {
    var p = S.params;
    if (!p) return "";
    if (S.basis === "district") return "지구단위계획 결정값 " + n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%를 적용 중입니다. 기준·허용·상한 중 입력한 값이 우선합니다.";
    return basisLabel() + " 가중평균 " + n2(p.farBase) + "% / " + n2(p.bcrBase) + "%. 지구단위계획·정비구역·역세권 완화값이 있으면 직접 입력하세요.";
  }
  function dguInside() {
    var seen = {}, out = [];
    (S.dgu || []).forEach(function (d) {
      if (d.flag === "접함") return;
      if (seen[d.name]) return;
      seen[d.name] = 1; out.push(d);
    });
    return out;
  }
  function dguNear() {
    return (S.dgu || []).some(function (d) { return d.flag === "접함"; });
  }
  function floorUsesFor(key, n) {
    var u = MAIN_USE[key] || MAIN_USE.mixed;
    return u.uses(Math.max(1, n || 1));
  }
  function plannedFarArea(p) {
    var A = S.la || 0, foot = A * p.bcrLimit / 100;
    var low = clamp(p.lowZone, 1, Math.max(1, p.floors));
    return low * foot + Math.max(0, p.floors - low) * foot * p.upperRatio / 100;
  }
  function saleFromProfile(u, p) {
    return Math.round(pyeong(plannedFarArea(p)) * u.sale / 10000);
  }
  function fitFloors(p) {
    var A = S.la || 0;
    if (!A) { p.floors = clamp(p.floors || 2, 1, 60); return; }
    p.floors = clamp(floorCeiling(p), 1, 60);
    if (p.lowZone > p.floors) p.lowZone = Math.max(1, p.floors);
  }
  function applyProfile(key) {
    var p = S.params, u = MAIN_USE[key];
    if (!p || !u) return;
    p.mainUse = key;
    S.mainUse = key;
    p.f1Height = u.f1; p.floorHeight = u.fh;
    p.b1Height = u.b1; p.b2Height = u.b2;
    p.coreType = u.coreType; p.coreOverride = 0;
    p.lowZone = u.low; p.upperRatio = u.upper; p.basementRatio = u.basement;
    p.biz.unit = u.cost;
    p.biz.sellAuto = true;
    fitFloors(p);
    p.uses = floorUsesFor(key, p.floors);
    p.biz.sell = saleFromProfile(u, p);
  }
  function applyBasis(b) {
    S.basis = b;
    var p = S.params;
    if (!p) return;
    if (b === "district") {
      if (S.plan.base > 0) p.farBase = S.plan.base;
      if (S.plan.bcr > 0) p.bcrBase = S.plan.bcr;
      if (S.plan.cap > 0) p.farLimit = S.plan.cap;
      else if (S.plan.allow > 0) p.farLimit = S.plan.allow;
      else if (S.plan.base > 0) p.farLimit = S.plan.base;
      if (S.plan.bcr > 0) p.bcrLimit = S.plan.bcr;
    } else {
      var w = weightedLimits();
      p.farBase = w.far; p.bcrBase = w.bcr;
      p.farLimit = w.far; p.bcrLimit = w.bcr;
    }
    fitFloors(p);
    p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
  }

  function defaultParams(mainUse) {
    var key = mainUse || defaultUseKey();
    var u = MAIN_USE[key] || MAIN_USE.mixed;
    var p = {
      mainUse: key,
      floors: 6,
      basement: 2,
      farLimit: 250,
      bcrLimit: 50,
      farBase: 250,
      bcrBase: 50,
      f1Height: u.f1,
      floorHeight: u.fh,
      b1Height: u.b1,
      b2Height: u.b2,
      lowZone: u.low,
      upperRatio: u.upper,
      basementRatio: u.basement,
      coreType: u.coreType,
      corePos: "SE",
      coreOverride: 0,
      parkMode: "auto",
      parkStandard: "general",
      daylight: true,
      uses: [],
      biz: {
        buy: 0, unit: u.cost, sell: 0, loan: 0, rate: 5.0, months: 24,
        taxBuy: 4.6, broker: 1.1, taxNew: 3.16, reserve: 5, sellCost: 1.0, lift: 1.8,
        useTaxBuy: true, useTaxNew: true, useBroker: true, sellAuto: true
      }
    };
    var w = weightedLimits();
    p.farBase = w.far; p.bcrBase = w.bcr;
    p.farLimit = w.far; p.bcrLimit = w.bcr;
    S.mainUse = key;
    fitFloors(p);
    p.uses = floorUsesFor(key, p.floors);
    p.biz.sell = saleFromProfile(u, p);
    return p;
  }

  /* ---------------- 계산 ---------------- */
  function compute() {
    var p = S.params, A = S.la || 0;
    var out = { A: A, warnings: [] };
    if (!A) return out;

    var bcrLimit = p.bcrLimit, farLimit = p.farLimit;
    var foot = A * bcrLimit / 100;                  // 1층(기준층) 건축면적(건폐율 상한)
    var floors = p.floors, lowF = clamp(p.lowZone, 1, Math.max(1, floors));
    var hTop0 = p.f1Height + (floors - 1) * p.floorHeight;

    // 1층 바닥을 기준으로 위층 바닥을 안쪽으로 줄여 항상 포함되게 한다(대지 형상이 오목해도 위층이 삐져나오지 않게)
    var footBase = foot > 0 ? footprintPoly(S.localPoly, foot) : S.localPoly;
    // 일조권 사선제한: 이 높이에서 필요한 정북 이격을 확보하도록 매스를 남쪽에 붙이고 깊이를 줄인다
    var dlNow = S.daylight || daylightContext(p);
    var needNow = dlNow.applies ? daylightSetbackAt(hTop0) : 0;
    if (needNow > 0 && footBase && footBase.length > 2) {
      footBase = (foot > 0 && isRoughRect(S.localPoly))
        ? daylightFootprintRect(S.localPoly, foot, needNow)
        : fitFootprintDaylight(footBase, S.localPoly, needNow);
    }
    var footBaseA = areaOf(footBase) || foot || A;
    var footEff = foot > 0 ? Math.min(foot, footBaseA) : foot;
    var upperF = footEff * p.upperRatio / 100;
    var floorAreas = [];
    for (var f = 1; f <= floors; f++) {
      floorAreas.push(f <= lowF ? footEff : upperF);
    }
    out.floorPolys = floorAreas.map(function (a, i) {
      return i === 0 ? footBase : upperPolyOf(footBase, footBaseA, a);
    });
    out.footPoly = footBase;
    // 코어는 전 층에 걸쳐 서는 수직 부재이므로 가장 작은 층 바닥을 기준으로 앉힌다
    // (1층이 넓고 위층이 좁은 매스에서 코어가 위층 밖으로 삐져나오지 않게)
    var corePoly = null;
    var farArea = floorAreas.reduce(function (s, x) { return s + x; }, 0);
    var far = A > 0 ? farArea / A * 100 : 0;

    var baseFloorArea = A * p.basementRatio / 100;
    var bAreas = [];
    for (var b = 1; b <= p.basement; b++) bAreas.push(baseFloorArea);
    var bTotal = bAreas.reduce(function (s, x) { return s + x; }, 0);

    // 코어 (용도별 코어율)
    var prof = profileOf();
    var ct = CORE_TYPES[p.coreType] || CORE_TYPES.normal;
    var coreFactor = prof ? prof.core : ct.factor;
    var coreMin = prof ? prof.coreMin : ct.min;
    var coreAuto = Math.max(coreMin, Math.round(foot * coreFactor));
    var coreCapArea = Math.max(10, foot * 0.25);
    coreAuto = clamp(Math.max(Math.min(coreMin, coreCapArea), foot * coreFactor), 8, coreCapArea);
    var core = p.coreOverride > 0 ? clamp(p.coreOverride, 4, foot * 0.4) : coreAuto;
    var coreTotal = core * floors;
    var netGround = Math.max(0, farArea - coreTotal);

    // 높이
    var hTop = p.f1Height + (floors - 1) * p.floorHeight;
    var hBot = (p.basement >= 1 ? p.b1Height : 0) + (p.basement >= 2 ? (p.basement - 1) * p.b2Height : 0);

    // 용도 배분 (층별)
    var uses = p.uses || [];
    var useAreas = {};
    floorAreas.forEach(function (a, i) {
      var u = uses[i] || "업무시설(사무소)";
      useAreas[u] = (useAreas[u] || 0) + a;
    });

    // 주차 산정 (서울시 주차장 설치 및 관리 조례 별표2)
    var need = 0, needDetail = [], dwellArea = 0;
    Object.keys(useAreas).forEach(function (u) {
      var item = USE_ITEM[u];
      if (item && item.dwell) { dwellArea += useAreas[u]; return; }
      var rate = USE_RATE[u] || 134;
      var c = useAreas[u] / rate;
      need += c;
      needDetail.push({ use: u, area: useAreas[u], rate: rate, rateTxt: rate + "㎡", count: c });
    });
    if (dwellArea > 0) {
      var dp = prof || MAIN_USE.mixed;
      var hhSize = dp.hh || 84.9, per = dp.hhPer || 1.0;
      var hh = Math.max(0, Math.floor(dwellArea * (dp.eff || 0.65) / hhSize));
      if (hh > 0) {
        var cD = hh * per;
        need += cD;
        needDetail.push({ use: (dp.dwellLabel || "주거") + " " + hh + "호실", area: dwellArea, rate: 0, rateTxt: hhSize + "㎡/호", count: cD });
      }
    }
    // 지하 근생·업무(추정) — 공동주택은 지하를 주차·부대시설로 사용
    var bUseArea = p.basement >= 1 ? baseFloorArea * 0.94 : 0;
    var bCom = !(prof && prof.dwellLabel === "공동주택");
    if (p.basement >= 1 && bCom) {
      var rateB = 134;
      need += bUseArea / rateB;
      needDetail.push({ use: "지하 근생·업무(추정)", area: bUseArea, rate: rateB, rateTxt: rateB + "㎡", count: bUseArea / rateB });
    }
    var needRaw = need;
    need = needRaw < 1 ? 0 : Math.floor(needRaw + 0.5);

    var park = (p.parkMode === "under" || p.parkMode === "machine") ? { stalls: [], rows: [] } : parkingPlan(footBase, null);
    var coreIdx = 0;
    floorAreas.forEach(function (a, i) { if (a < floorAreas[coreIdx]) coreIdx = i; });
    corePoly = coreRectOf(out.floorPolys[coreIdx] || out.footPoly, core);
    out.corePoly = corePoly;
    out.coreBasePoly = out.floorPolys[coreIdx] || out.footPoly;   // 코어가 붙은 기준층 바닥(2D에 점선으로 표시)
    var coreRectForPark = corePoly || coreRectOf(out.footPoly, core);
    if (p.parkMode !== "under" && p.parkMode !== "machine") {
      park = parkingPlan(out.footPoly, coreRectForPark);
    }
    var groundStalls = park.stalls.length;
    var underSpace = p.basement * baseFloorArea * 0.9;
    var underCap = p.parkMode === "ground" ? 0 : Math.floor(underSpace / (p.parkMode === "machine" ? 24 : 40));
    var planTotal = groundStalls + underCap;
    // 지하 자주식 램프 현실성: 지하 층당 바닥이 좁으면 램프·회차 공간이 부족해진다
    out.rampNote = (p.parkMode !== "machine" && p.basement >= 1 && baseFloorArea < 600)
      ? "지하 층당 " + n0(baseFloorArea) + "㎡ — 자주식 램프(폭 3.5m·경사 15% 이하·진입 전면 6m)와 회차 공간을 넣기에는 좁을 수 있습니다. 기계식(2단)이나 지상·인접 주차장 검토가 필요합니다."
      : null;

    out.foot = footEff;
    out.footRaw = foot;
    out.upperF = upperF;
    out.floorAreas = floorAreas;
    out.farArea = farArea;
    out.far = far;
    out.farLimit = farLimit;
    out.farGap = farLimit - far;
    out.bcr = A > 0 ? footEff / A * 100 : 0;
    out.bcrLimit = bcrLimit;
    out.bAreas = bAreas;
    out.bTotal = bTotal;
    out.total = farArea + bTotal;
    out.core = core;
    out.coreRatio = foot > 0 ? core / foot : 0;
    out.coreTotal = coreTotal;
    out.netGround = netGround;
    out.hTop = hTop;
    out.hBot = hBot;
    out.uses = uses.slice(0, floors);
    out.useAreas = useAreas;
    out.need = need;
    out.needRaw = needRaw;
    out.needDetail = needDetail;
    out.park = park;
    out.groundStalls = groundStalls;
    out.underCap = underCap;
    out.planTotal = planTotal;
    out.excess = Math.max(0, planTotal - need);
    out.short = Math.max(0, need - planTotal);

    if (far > farLimit + 0.05) out.warnings.push("용적률이 적용 상한(" + n2(farLimit) + "%)을 " + n2(far - farLimit) + "%p 초과했습니다.");
    var dl = S.daylight || daylightContext(p);
    out.daylight = dl;
    out.daylightNeed = needNow;
    if (dl.applies && needNow > 0) {
      var sbN = bbox(S.localPoly)[3], fbN = bbox(out.footPoly)[3];
      out.daylightGap = sbN - fbN;
      if (out.daylightGap < needNow - 0.05) {
        out.warnings.push("일조권 이격 " + n1(needNow) + "m를 확보하지 못했습니다(확보 " + n1(out.daylightGap) + "m). 건축면적을 줄이거나 층수를 낮춰야 합니다.");
      }
    }
    if (dl.applies && hTop > dl.maxH + 0.5) out.warnings.push("일조권 사선제한상 높이 " + n1(dl.maxH) + "m를 " + n1(hTop - dl.maxH) + "m 초과했습니다(정북방향 이격 " + n1(dl.need) + "m 필요).");
    if (out.coreRatio > 0.3) out.warnings.push("코어가 기준층 바닥의 " + Math.round(out.coreRatio * 100) + "%를 차지합니다. 소형 필지에서는 코어 면적을 직접 줄여 보세요.");
    if (out.short > 0) out.warnings.push("법정 주차 " + need + "대 중 " + out.short + "대가 부족합니다.");
    if (out.rampNote) out.warnings.push("지하 주차 램프 여유가 부족할 수 있습니다(지하 층당 " + n0(baseFloorArea) + "㎡). 기계식·인근 주차장 검토.");
    if (hTop > 60) out.warnings.push("높이 " + n1(hTop) + "m — 가로구역별 최고높이·일조·경관 심의 대상 여부를 확인하세요.");
    return out;
  }

  /* ---- 주차 배치 (대지 여유공간에 2.5×5.0m 구획, 6m 차로) ---- */
  function parkingPlan(footprint, coreRect) {
    var poly = S.localPoly;
    var stalls = [], rows = [];
    if (!poly.length) return { stalls: stalls, rows: rows };
    // 코어는 주축에 맞춰 회전한 사각형이므로 축정렬 bbox 대신 회전 좌표계로 충돌을 본다
    var coreBox = null;
    if (coreRect && coreRect.length === 4) {
      var k0 = coreRect[0], k1 = coreRect[1], k2 = coreRect[2];
      var ax = [k1[0] - k0[0], k1[1] - k0[1]], ay = [k2[0] - k1[0], k2[1] - k1[1]];
      var axl = Math.hypot(ax[0], ax[1]) || 1, ayl = Math.hypot(ay[0], ay[1]) || 1;
      coreBox = {
        c: centroid(coreRect), eu: [ax[0] / axl, ax[1] / axl], ev: [ay[0] / ayl, ay[1] / ayl],
        hu: axl / 2, hv: ayl / 2
      };
    }
    function hitsCore(xy) {
      if (!coreBox) return false;
      var dx = xy[0] - coreBox.c[0], dy = xy[1] - coreBox.c[1];
      var u = dx * coreBox.eu[0] + dy * coreBox.eu[1];
      var v = dx * coreBox.ev[0] + dy * coreBox.ev[1];
      return Math.abs(u) < coreBox.hu + 1.6 && Math.abs(v) < coreBox.hv + 1.6;
    }
    // 주 방향 = 가장 긴 경계
    var best = null, bestLen = 0;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > bestLen) { bestLen = len; best = [a, b]; }
    }
    if (!best) return { stalls: stalls, rows: rows };
    var dx = (best[1][0] - best[0][0]) / bestLen, dy = (best[1][1] - best[0][1]) / bestLen;
    var px = -dy, py = dx;
    function toUV(p) { return [p[0] * dx + p[1] * dy, p[0] * px + p[1] * py]; }
    function toXY(u, v) { return [u * dx + v * px, u * dy + v * py]; }
    var siteUV = poly.map(toUV);
    var footUV = (footprint || []).map(toUV);
    var b = bbox(siteUV);
    var set = 1.5, depth = 5.0, aisle = 6.0, pitch = depth + aisle;
    var num = 1, placed = [];
    var rows = [];
    function occupied(u, v, w) {
      for (var i = 0; i < placed.length; i++) {
        var q = placed[i];
        if (Math.abs((u + w / 2) - (q.uv[0] + q.uv[2] / 2)) < (w + q.uv[2]) / 2 - 0.05 &&
          Math.abs((v + depth / 2) - (q.uv[1] + q.uv[3] / 2)) < depth - 0.05) return true;
      }
      return false;
    }
    function fits(u, v, w) {
      var c1 = [u, v], c2 = [u + w, v], c3 = [u + w, v + depth], c4 = [u, v + depth];
      var ctr = [u + w / 2, v + depth / 2];
      if (!(pointInPoly(c1, siteUV) && pointInPoly(c2, siteUV) && pointInPoly(c3, siteUV) &&
        pointInPoly(c4, siteUV) && pointInPoly(ctr, siteUV))) return false;
      if (footUV.length) {
        if (pointInPoly(ctr, footUV) || pointInPoly(c1, footUV) || pointInPoly(c2, footUV) ||
          pointInPoly(c3, footUV) || pointInPoly(c4, footUV)) return false;
      }
      if (hitsCore(toXY(u + w / 2, v + depth / 2))) return false;
      return !occupied(u, v, w);
    }
    var vLines = [], v;
    for (v = b[1] + set; v + depth <= b[3] - set; v += pitch) vLines.push(v);
    for (v = b[3] - set - depth; v >= b[1] + set; v -= pitch) vLines.push(v);
    vLines.forEach(function (vv) {
      var rowStalls = [];
      var uMin = 1e9, uMax = -1e9;
      [1, -1].forEach(function (dir) {
        var u = dir > 0 ? b[0] + set : b[2] - set - 2.5;
        var guard = 0;
        while (guard++ < 200) {
          var w = (placed.length === 0 && rowStalls.length === 0) ? 3.3 : 2.5;
          var uu = dir > 0 ? u : u - (w - 2.5);
          if (uu < b[0] + set - 0.01 || uu + w > b[2] - set + 0.01) break;
          if (fits(uu, vv, w)) {
            var xy = toXY(uu + w / 2, vv + depth / 2);
            var st = {
              n: num++, x: xy[0], y: xy[1], w: w, d: depth,
              ang: Math.atan2(dy, dx) * 180 / Math.PI,
              dis: placed.length === 0 && rowStalls.length === 0,
              uv: [uu, vv, w, depth]
            };
            placed.push(st); rowStalls.push(st);
            uMin = Math.min(uMin, uu); uMax = Math.max(uMax, uu + w);
            u += dir > 0 ? w : -w;
          } else {
            u += dir > 0 ? 2.5 : -2.5;
          }
        }
      });
      if (rowStalls.length && uMax - uMin > 6) {
        rows.push({
          aisleA: toXY(uMin + 1, vv + depth + 3),
          aisleB: toXY(uMax - 1, vv + depth + 3)
        });
      }
    });
    return { stalls: placed, rows: rows };
  }

  /* ---------------- 렌더 ---------------- */
  function renderAll(isNewParcel) {
    if (S.params && S.ready) {
      var _cap = floorCeiling(S.params);
      if (S.params.floors > _cap) { S.params.floors = _cap; S.params.uses = floorUsesFor(S.params.mainUse || "mixed", S.params.floors); }
    }
    S.M = compute();
    if (isNewParcel) {
      renderLand();
      renderBuilding();
      renderReason();
      renderControls();
      $("#vs-title").textContent = S.addr || "필지를 선택하세요";
      $("#vs-sub").textContent = (S.districts.map(function (d) { return d.name; }).join(" · ") || "용도지역 미확인") +
        " · 대지 " + m2p(S.la) + (S.jimok ? " · 지목 " + S.jimok : "");
      var floorSlider = $("#vs-floor");
      floorSlider.max = S.params.floors;
      S.floor = Math.min(S.floor, S.params.floors) || 1;
      floorSlider.value = S.floor;
      var flbl = $("#vs-floor-lbl");
      if (flbl) flbl.textContent = S.floor + "F";
    }
    renderKpis();
    renderViewer();
    renderAreaTable();
    renderBiz();
    renderHistory();
    renderParamsSummary();
    renderPrintSummary();
    renderUsebar();
    renderNotices();
    renderLawBanner();
    syncBizInputs();
  }

  function renderKpis() {
    var M = S.M, box = $("#vs-kpis");
    if (!M || !S.ready) return;
    var farCls = M.far > M.farLimit + 0.05 ? "warn" : "";
    box.innerHTML =
      '<div class="vs-kpi"><span>대지면적</span><strong>' + m2p(M.A) + '</strong></div>' +
      '<div class="vs-kpi"><span>건축면적 (건폐율 ' + n2(M.bcr) + '%)</span><strong>' + m2p(M.foot) + '</strong></div>' +
      '<div class="vs-kpi"><span>연면적 (지상+지하)</span><strong>' + m2p(M.total) + '</strong></div>' +
      '<div class="vs-kpi ' + farCls + '"><span>용적률 / 상한 ' + n2(M.farLimit) + '%</span><strong>' + n2(M.far) + '%</strong></div>' +
      '<div class="vs-kpi"><span>규모</span><strong>지상 ' + S.params.floors + '층 · 지하 ' + S.params.basement + '층</strong></div>' +
      '<div class="vs-kpi ' + (M.short > 0 ? "warn" : "") + '"><span>주차 계획 / 필요</span><strong>' + M.planTotal + ' / ' + M.need + '대</strong></div>';
  }

  function renderParamsSummary() {
    var M = S.M;
    if (!M) return;
    $("#vs-params-sum").textContent = esc(profileOf().short) + " · 지상 " + S.params.floors + "F · 지하 " + S.params.basement + "F · " + n2(M.far) + "%";
  }

  /* ---- 상단 용도 바 · 경고 ---- */
  function renderUsebar() {
    var sel = $("#vs-mainuse");
    var meta = $("#vs-usebar-meta");
    if (!sel || !meta) return;
    if (!sel.options.length) {
      sel.innerHTML = MAIN_USE_ORDER.map(function (k) {
        return '<option value="' + k + '">' + esc(MAIN_USE[k].label) + '</option>';
      }).join("");
    }
    var p = S.params;
    sel.disabled = !S.ready;
    if (p) sel.value = p.mainUse || "mixed";
    if (!p || !S.ready) {
      meta.innerHTML = '<span>용도를 고르면 층고·코어·매스·주차·단가가 함께 바뀝니다</span>';
      return;
    }
    var prof = profileOf();
    var audit = useAudit();
    var fitCls = audit.level === "no" ? "no" : audit.level === "cond" ? "cond" : "ok";
    var fitTxt = audit.level === "no" ? "용도 불가" : audit.level === "cond" ? "조건부 허용" : "용도 적합";
    meta.innerHTML =
      '<span class="vs-fit ' + fitCls + '">' + fitTxt + '</span>' +
      '<span>' + esc(prof.short) + ' 기준</span>' +
      '<span>1F ' + n1(p.f1Height) + 'm · 기준층 ' + n1(p.floorHeight) + 'm</span>' +
      '<span>코어 ' + n1(prof.core * 100) + '%</span>' +
      '<span>' + esc(prof.park) + '</span>' +
      '<span>지상 ' + p.floors + 'F (최대 ' + floorCeiling(p) + 'F)</span>';
    var sw = $("#vs-legend-floor");
    if (sw) sw.style.background = "#" + ("000000" + prof.c3d.toString(16)).slice(-6);
  }

  function useZoneWarnings() {
    var p = S.params;
    if (!p || !S.ready) return [];
    var out = [];
    var pz = primaryZone();
    if (S.dgu && dguInside().length) out.push("지구단위계획구역 지정 필지입니다. 기준·허용·상한 용적률과 건폐율을 [법규] 탭의 ‘지구단위 직접입력’에 넣어 확인하세요.");
    else if (dguNear()) out.push("지구단위계획구역 경계에 접한(접함) 필지입니다. 구역 편입·저촉 여부와 건폐율·용적률을 토지이용계획에서 확인하세요.");
    if (/녹지지역|관리지역|농림지역|자연환경보전지역/.test(pz)) out.push("녹지·관리지역은 건축 가능 용도와 규모가 크게 제한됩니다. 토지이용계획을 먼저 확인하세요.");
    if (/상업지역|준주거지역/.test(pz) && (p.mainUse === "housing" || p.mainUse === "detached")) out.push("상업·준주거지역의 공동주택은 주거외 용도 20%(심의 시 10%) 이상을 섞은 주거복합으로만 가능합니다.");
    return out;
  }

  function renderNotices() {
    var box = $("#vs-notice");
    if (!box) return;
    var list = useZoneWarnings();
    if (!S.ready) { box.hidden = true; box.innerHTML = ""; return; }
    var di = dguInside();
    var dguHtml = di.length
      ? '<span class="vs-flag">지구단위계획구역 지정</span>'
      : (dguNear() ? '<span class="vs-flag soft">지구단위계획구역 인접</span>' : '');
    var prof = profileOf();
    box.hidden = false;
    box.innerHTML =
      '<div class="vs-notice-line">' + dguHtml + '<span class="vs-flag soft">' + esc(prof.label) + '</span><span class="vs-flag soft">' + esc(basisLabel()) + ' ' + n2(S.params.farLimit) + '%</span></div>' +
      (list.length ? '<ul class="vs-notice-list">' + list.map(function (t) {
        return '<li><b>확인</b> ' + esc(t) + '</li>';
      }).join("") + '</ul>' : '');
  }

  /* ---- 용도지역 적합성 배너 (상단) ---- */
  function hasBatchim(word) {
    var s = String(word || "");
    if (!s) return false;
    var c = s.charCodeAt(s.length - 1);
    if (c < 0xac00 || c > 0xd7a3) return false;
    return (c - 0xac00) % 28 !== 0;
  }

  function alternativeUseKey() {
    var pz = primaryZone();
    var order = ["retail", "mixed", "office", "housing", "officetel", "sales", "hotel", "detached"];
    var i, lv;
    for (i = 0; i < order.length; i++) {
      lv = useRuleAt(order[i], pz).lv;
      if (lv === "ok") return order[i];
    }
    for (i = 0; i < order.length; i++) {
      lv = useRuleAt(order[i], pz).lv;
      if (lv !== "no") return order[i];
    }
    return "";
  }

  function renderLawBanner() {
    var box = $("#vs-lawbanner");
    if (!box) return;
    if (!S.ready || !S.params) { box.hidden = true; box.innerHTML = ""; box.className = "vs-lawbanner"; return; }
    var a = useAudit();
    var prof = profileOf();
    var msgs = [];
    if (a.level === "no" || a.level === "cond") {
      a.items.forEach(function (it) {
        var same = msgs.some(function (m) { return m.why === it.why; });
        if (!same) msgs.push(it);
      });
    }
    if (!msgs.length) { box.hidden = true; box.innerHTML = ""; box.className = "vs-lawbanner"; return; }
    var isNo = a.level === "no";
    var alt = alternativeUseKey();
    var title = isNo
      ? (a.primary || "이 용도지역") + "에서는 \u201c" + prof.short + "\u201d" + (hasBatchim(prof.short) ? "은" : "는") + " 건축할 수 없습니다"
      : (a.primary || "이 용도지역") + "에서 \u201c" + prof.short + "\u201d" + (hasBatchim(prof.short) ? "은" : "는") + " 조건부 허용입니다";
    var evid = isNo
      ? "근거: 국토계획법 시행령 제71조 별표 · 서울특별시 도시계획 조례 제27~35조"
      : "규모·입지 요건을 충족해야 하며, 지구단위계획이 있으면 그 결정이 우선합니다";
    box.hidden = false;
    box.className = "vs-lawbanner " + (isNo ? "no" : "cond");
    box.innerHTML =
      '<div class="vs-lb-badge">' + (isNo ? "건축 불가" : "조건부") + '</div>' +
      '<div class="vs-lb-body">' +
        '<b>' + esc(title) + '</b>' +
        '<ul>' + msgs.map(function (m) {
          return '<li><em>' + esc(m.zone) + '</em> ' + esc(m.why) + '</li>';
        }).join("") + '</ul>' +
        '<p>' + esc(evid) + '</p>' +
      '</div>' +
      (isNo && alt ? '<button type="button" class="vs-lb-btn" data-fixuse="' + alt + '">' + esc(MAIN_USE[alt].label) + '로 변경</button>' : '');
    var btn = box.querySelector('[data-fixuse]');
    if (btn) btn.onclick = function () {
      var k = btn.getAttribute("data-fixuse");
      applyProfile(k);
      S.floor = 1;
      renderControls();
      renderAll(true);
      setStatus(profileOf().label + " 기준으로 다시 계산했습니다. 지상 " + S.params.floors + "층 · 용적률 " + n2(S.M.far) + "%", "ok");
    };
  }

  function syncBizInputs() {
    var b = S.params && S.params.biz;
    if (!b) return;
    var u = $("#biz-unit");
    if (u && document.activeElement !== u) u.value = b.unit;
    var s = $("#biz-sell");
    if (s && document.activeElement !== s) s.value = (b.sell || "");
  }

  function renderLand() {
    var box = $("#vs-panel-land");
    var cs = checkedParcels();
    var rows = [
      ["지번", esc(S.addr || "-")],
      ["PNU (필지 고유번호)", esc(S.pnu)],
      ["공부 대지면적 (대장상 면적)", m2p(S.la)],
      ["지목", esc(S.jimok || "-")],
      ["개별공시지가", S.jiga ? n0(S.jiga) + "원/㎡" + (S.jigaYear ? " (" + S.jigaYear + ")" : "") : "-"],
      ["공시지가 기준 평가액", S.jiga ? eok(S.jiga * S.la / 10000) : "-"],
      ["기존 건물", S.bldg ? [S.bldg.ba ? m2p(S.bldg.ba) : null, S.bldg.yb ? S.bldg.yb + "년" : null, S.bldg.fl && S.bldg.fl !== "0/0" ? (function () { var a = S.bldg.fl.split("/"); return "지상 " + a[1] + "층·지하 " + a[0] + "층"; })() : null].filter(Boolean).join(" · ") || "-" : "-"]
    ];
    var zoneHtml = zoneLimits().map(function (d) {
      return '<div class="vs-zone"><em>' + n1(pyeong(d.area)) + '평</em><b>' + esc(d.name) + '</b>' +
        '<span>' + n0(d.area) + '㎡ · 건폐율 ' + d.bcr + '% · 용적률 ' + d.far + '% (' + esc(basisLabel()) + ')</span></div>';
    }).join("") || '<div class="vs-note">용도지역 정보를 확인하지 못했습니다.</div>';

    var desig = (S.designations || []).filter(function (d) {
      return d.name && !/^도시지역$/.test(d.name);
    }).map(function (d) {
      var cls = d.flag === "저촉" ? "touch" : "in";
      return '<div class="vs-desig"><div><b>' + esc(d.name) + '</b> <span>' + esc(d.date) + '</span></div>' +
        '<span class="vs-pill ' + cls + '">' + esc(d.flag || "-") + '</span></div>';
    }).join("");

    box.innerHTML =
      '<div class="vs-parcel-box">' +
        '<div class="vs-parcel-head"><b>선택한 토지</b><span>' + cs.length + '필지 · 대장상 ' + m2p(S.la) + '</span></div>' +
        '<div class="vs-row" style="margin-bottom:7px">' +
          '<button type="button" class="dc-btn" id="vs-parcel-add" style="height:30px;font-size:11px;padding:0 6px">＋ 필지 추가</button>' +
          '<button type="button" class="dc-btn" id="vs-parcel-auto" style="height:30px;font-size:11px;padding:0 6px">자동 구성 복원</button>' +
          '<button type="button" class="dc-btn" id="vs-parcel-clear" style="height:30px;font-size:11px;padding:0 6px">선택 초기화</button>' +
        '</div>' +
        '<div class="vs-parcel-list">' +
          ((S.parcels || []).map(function (p, i) {
            return '<label class="vs-parcel-item' + (p.checked ? ' on' : '') + '">' +
              '<input type="checkbox" data-parcel="' + i + '" ' + (p.checked ? 'checked' : '') + ' />' +
              '<span><b>' + esc(p.addr || "-") + '</b><small>' + (p.la ? m2p(p.la) : '면적 미확인') + '</small></span></label>';
          }).join("") || '<div class="vs-note">선택한 필지가 없습니다. 지도에서 필지를 클릭하세요.</div>') +
        '</div>' +
        '<p class="vs-note">체크한 필지 전체의 용도지역 편입 면적으로 계산합니다. 2필지 이상이면 하나의 건축 대지로 합쳐 봅니다.</p>' +
      '</div>' +
      '<div class="vs-sec-title">선택한 토지 기본정보</div>' +
      '<div class="vs-def"><dt>구성 필지</dt><dd>' + cs.length + '필지</dd></div>' +
      rows.map(function (r, i) {
        return '<div class="vs-def"><dt>' + r[0] + '</dt><dd class="' + (i === 1 ? "sm" : "") + '">' + r[1] + '</dd></div>';
      }).join("") +
      '<div class="vs-def"><dt>지구단위계획</dt><dd>' + (dguInside().length ? '포함 · ' + esc(dguInside().map(function (d) { return d.name; }).join(", ")) : (dguNear() ? '접함(경계 인접)' : '해당 없음')) + '</dd></div>' +
      '<div class="vs-def"><dt>지구단위계획(지단) 기준 용적률</dt><dd>' + (S.dgu.length ? "확인 필요(직접입력)" : ' 해당 없음') + '</dd></div>' +
      '<div class="vs-def"><dt>지구단위계획(지단) 허용 용적률</dt><dd>' + (S.dgu.length ? "확인 필요(직접입력)" : ' 해당 없음') + '</dd></div>' +
      '<div class="vs-def"><dt>지구단위계획(지단) 상한 용적률</dt><dd>' + (S.dgu.length ? "법정용적률의 2배 이하" : ' 해당 없음') + '</dd></div>' +
      (S.dgu.length ? '<div class="vs-dgu-line"><b>지구단위계획 적용 범위 확인</b><span>' + esc(dguInside().map(function (d) { return d.name; }).join(", ")) + ' 포함/접함 여부에 따라 건폐율·용적률·높이 기준이 달라집니다. [법규] 탭의 ‘지구단위 직접입력’에서 기준·허용·상한을 넣어 비교하세요.</span></div>' : '') +
      '<div class="vs-sec-title">용도지역 · 편입 면적</div>' + zoneHtml +
      (S.districtApprox ? '<p class="vs-note">용도지역별 면적 배분을 확인하지 못해 전체 대지를 대표 용도지역으로 계산했습니다.</p>' :
        '<p class="vs-note">용도지역별 면적은 VWorld 용도지역 도형과 필지 경계의 교차 면적입니다. 건폐율·용적률은 ' + esc(basisLabel()) +
        ' 기준 면적 가중평균이며, 지구단위계획·정비구역이 더 낮게 정하면 [법규] 탭에서 바꾸세요.</p>') +
      '<div class="vs-sec-title">용도지구 · 구역 · 기타 지정</div>' +
      (desig || '<div class="vs-note">지정 내역이 없습니다.</div>') +
      '<p class="vs-note">출처: VWorld 토지이용계획 속성 · ‘포함/저촉’은 원문 표기 그대로입니다.</p>' +
      '<button type="button" class="vs-linkbtn" id="vs-go-history">검토 이력 보기 →</button>';

    var addBtn = $("#vs-parcel-add");
    if (addBtn) addBtn.onclick = function () {
      openPromptModal("필지 추가", "추가할 필지 주소(지번·도로명)", function (v) { if (v) addParcel(v); });
    };
    var autoBtn = $("#vs-parcel-auto");
    if (autoBtn) autoBtn.onclick = function () {
      if (!S.baseParcel) { setStatus("기본 필지 정보가 없습니다. 먼저 주소를 검색해 주세요.", "err"); return; }
      S.parcels = [S.baseParcel];
      applyParcelChange();
    };
    var clearBtn = $("#vs-parcel-clear");
    if (clearBtn) clearBtn.onclick = function () {
      (S.parcels || []).forEach(function (p) { p.checked = false; });
      renderLand();
      setStatus("필지 선택을 초기화했습니다. 목록에서 다시 체크하거나 [자동 구성 복원]을 누르세요.", "ok");
    };
    $$("#vs-panel-land [data-parcel]").forEach(function (el) {
      el.onchange = function () {
        var i = parseInt(el.getAttribute("data-parcel"), 10);
        if (!S.parcels[i]) return;
        S.parcels[i].checked = el.checked;
        if (checkedParcels().length) applyParcelChange();
        else {
          renderLand();
          setStatus("필지가 모두 해지되었습니다. 하나 이상 체크해 주세요.", "err");
        }
      };
    });
    var hb = $("#vs-go-history");
    if (hb) hb.onclick = function () {
      var el = $("#vs-history-card");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }

  function renderBuilding() {
    var M = S.M, box = $("#vs-panel-building");
    if (!M) return;
    var coreName = (CORE_TYPES[S.params.coreType] || CORE_TYPES.normal);
    var useTxt = Object.keys(M.useAreas).map(function (u) {
      return u + " " + n0(pyeong(M.useAreas[u])) + "평";
    }).join(" · ");
    box.innerHTML =
      '<div class="vs-eyebrow">BUILDING</div>' +
      '<div class="vs-sec-title" style="margin-top:4px">신축 계획 개요</div>' +
      '<div class="vs-def"><dt>계획 용도</dt><dd>' + esc(profileOf().label) + '</dd></div>' +
      '<div class="vs-def"><dt>전용률(가정)</dt><dd>' + Math.round(profileOf().eff * 100) + '% · 코어율 ' + n1(profileOf().core * 100) + '%</dd></div>' +
      '<div class="vs-def"><dt>계획 상태</dt><dd>' + (M.warnings.length ? "확인 필요 " + M.warnings.length + "건" : "상한 이내") + '</dd></div>' +
      '<div class="vs-def"><dt>층수</dt><dd>지상 ' + S.params.floors + '층 / 지하 ' + S.params.basement + '층</dd></div>' +
      '<div class="vs-def"><dt>건축면적</dt><dd>' + m2p(M.foot) + '</dd></div>' +
      '<div class="vs-def"><dt>용적률 산정면적</dt><dd>' + m2p(M.farArea) + '</dd></div>' +
      '<div class="vs-def"><dt>전체 연면적</dt><dd>' + m2p(M.total) + '</dd></div>' +
      '<div class="vs-def"><dt>전용(추정)</dt><dd>' + m2p(M.netGround) + '</dd></div>' +
      '<div class="vs-def"><dt>지상 코어</dt><dd>' + m2p(M.coreTotal) + ' (층당 ' + n0(M.core) + '㎡)</dd></div>' +
      '<div class="vs-def"><dt>건폐율 / 용적률</dt><dd>' + n2(M.bcr) + '% / ' + n2(M.far) + '%</dd></div>' +
      '<div class="vs-def"><dt>높이</dt><dd>' + n1(M.hTop) + 'm / 지하 ' + n1(M.hBot) + 'm</dd></div>' +
      '<div class="vs-def"><dt>주차</dt><dd>지상 ' + M.groundStalls + ' / 지하 ' + M.underCap + ' · 총 ' + M.planTotal + '대</dd></div>' +
      '<div class="vs-def"><dt>코어 구성</dt><dd>' + esc(coreName.name) + '</dd></div>' +
      '<div class="vs-sec-title">계획 용도 구성</div>' +
      '<p class="vs-note" style="margin-top:0">' + esc(useTxt || "-") + '</p>' +
      '<p class="vs-note">전용·공용 구분은 코어와 주차 배치를 반영한 개략값이며 구조·설비는 미정입니다.</p>';
  }

  function renderReason() {
    var M = S.M, box = $("#vs-panel-reason");
    if (!M) return;
    var gap = M.farGap;
    var list = [];
    list.push((gap > 0.5
      ? "용적률 상한까지 " + n0(gap / 100 * M.A) + "㎡(" + n1(pyeong(gap / 100 * M.A)) + "평) 여유가 있습니다."
      : gap < -0.5
        ? "상한을 " + n0(-gap / 100 * M.A) + "㎡(" + n1(pyeong(-gap / 100 * M.A)) + "평) 초과했습니다. 층수·기준층 면적을 줄이세요."
        : "상한과 거의 같습니다."));
    list.push("1층 층고 " + n1(S.params.f1Height) + "m·일반층 " + n1(S.params.floorHeight) + "m → 지상 높이 " + n1(M.hTop) + "m.");
    if (M.daylight && M.daylight.applies) {
      list.push("일조권(건축법 제61조): 필지 남북깊이 " + n1(M.daylight.siteNS) + "m 중 건축면 최소 깊이 " + n1(M.daylight.footNS) +
        "m → 정북 이격 여유 " + n1(M.daylight.room) + "m, 현재 높이 " + n1(M.hTop) + "m에서 필요 이격 " + n1(M.daylightNeed || M.daylight.need) +
        "m" + (M.daylightGap != null ? " (배치 확보 " + n1(M.daylightGap) + "m)" : "") + ".");
    }
    if (M.footRaw && M.footRaw - M.foot > 0.5) {
      list.push("일조권 이격을 위해 건축면적을 " + n0(M.footRaw - M.foot) + "㎡ 줄였습니다(건폐율 " + n2(M.bcr) + "%).");
    }
    list.push("코어 " + n0(M.core) + "㎡/층 (기준층 바닥의 " + Math.round((M.coreRatio || 0) * 100) + "%).");
    list.push("지하 바닥 비율 " + S.params.basementRatio + "% → 지하 층당 " + n0(M.bAreas[0] || 0) + "㎡.");
    if (M.warnings.length) {
      list = list.concat(M.warnings);
    } else {
      list.push("입력 조건 기준 상한·주차를 모두 충족합니다.");
    }
    box.innerHTML =
      '<div class="vs-eyebrow">PROPOSAL</div>' +
      '<div class="vs-sec-title" style="margin-top:4px">산정 근거</div>' +
      '<div class="vs-gauge">' +
        '<div><span>용적률 상한</span><strong>' + n2(M.farLimit) + '%</strong><em>현재 ' + n2(M.far) + '%</em>' +
          '<div class="vs-meter"><i class="' + (M.far > M.farLimit + .05 ? "over" : M.far > M.farLimit - 1 ? "warn" : "") + '" style="width:' + clamp(M.far / Math.max(1, M.farLimit) * 100, 0, 100) + '%"></i></div></div>' +
        '<div><span>건폐율 상한</span><strong>' + n2(M.bcrLimit) + '%</strong><em>현재 ' + n2(M.bcr) + '%</em>' +
          '<div class="vs-meter"><i style="width:' + clamp(M.bcr / Math.max(1, M.bcrLimit) * 100, 0, 100) + '%"></i></div></div>' +
      '</div>' +
      '<div class="vs-sec-title">검토 메모</div>' +
      '<ul style="margin:0;padding-left:16px;font-size:11.5px;line-height:1.65;color:var(--fc-label)">' +
        list.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join("") +
      '</ul>' +
      '<div class="vs-sec-title">주차 산정 내역</div>' +
      '<div class="vs-table-wrap"><table class="vs-table" style="min-width:0"><thead><tr><th>용도</th><th>면적(㎡)</th><th>기준</th><th>필요(대)</th></tr></thead><tbody>' +
        M.needDetail.map(function (d) {
          return '<tr><td>' + esc(d.use) + '</td><td>' + n0(d.area) + '</td><td>' + esc(d.rateTxt || (d.rate + "㎡")) + '</td><td>' + n1(d.count) + '</td></tr>';
        }).join("") +
        '<tr class="sum"><td>합계</td><td>' + n0(M.needDetail.reduce(function (s, d) { return s + d.area; }, 0)) + '</td><td>-</td><td>' + M.need + '</td></tr>' +
      '</tbody></table></div>' +
      '<p class="vs-note">주차대수는 서울시 주차장 설치 및 관리 조례 별표2 기준입니다. 소수점 0.5 이상을 1대로 보고(합계 ' + n1(M.needRaw) + '대 → ' + M.need + '대), 주거는 세대·호실 기준으로 산정했습니다. 설치제한지역·역세권 완화·주차상한제·기계식 인정특례는 별도 확인이 필요합니다.</p>';
  }

  /* ---- 시뮬레이션 조건 ---- */
  function renderControls() {
    var p = S.params, M = S.M || { floorAreas: [], foot: 0, core: 0, hTop: 0, hBot: 0, planTotal: 0, groundStalls: 0, underCap: 0, need: 0, short: 0, park: { stalls: [] } };
    /* 규모 */
    var capF = floorCeiling(p);
    var dl = S.daylight || daylightContext(p);
    var capWhy = ["용적률 상한 " + n2(p.farLimit) + "%"];
    var zcap = zoneFloorCap(p.mainUse);
    if (zcap) capWhy.push(ZONE_GROUP_LABEL[zoneGroupOf(primaryZone())] + " " + zcap + "층 이하");
    if (dl.applies) capWhy.push("일조권 높이 " + n1(dl.maxH) + "m(약 " + floorsByHeight(dl.maxH, p) + "층)");
    var farMax = S.basis === "district" ? 1500 : Math.max(50, Math.round(p.farBase * 100) / 100);
    var bcrMax = S.basis === "district" ? 90 : Math.max(10, Math.round(p.bcrBase * 100) / 100);
    $("#vs-panel-scale").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지상 층수</span><b id="lbl-floors">' + p.floors + '층</b></div>' +
        '<input type="range" class="vs-range" id="in-floors" min="1" max="' + capF + '" value="' + p.floors + '">' +
        '<div class="vs-ctl-hint">법정 한도 안에서 최대 <b>' + capF + '층</b>까지 조절됩니다 (' + esc(capWhy.join(" · ")) + ').</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하 층수</span><b id="lbl-basement">' + p.basement + '층</b></div>' +
        '<input type="range" class="vs-range" id="in-basement" min="0" max="6" value="' + p.basement + '"></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>용적률 상한</span><b><span id="lbl-far">' + n2(p.farLimit) + '</span>%</b></div>' +
        '<input type="range" class="vs-range" id="in-far" min="50" max="' + farMax + '" step="0.01" value="' + p.farLimit + '">' +
        '<div class="vs-ctl-hint">기본값은 ' + esc(basisLabel()) + ' 용도지역 상한의 면적 가중평균(' + n2(p.farBase) + '%)입니다. 조례·법정 상한을 넘겨 입력할 수 없습니다. 지구단위계획 완화값은 [법규] 탭에서 직접 입력하세요.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>건폐율 상한</span><b><span id="lbl-bcr">' + n2(p.bcrLimit) + '</span>%</b></div>' +
        '<input type="range" class="vs-range" id="in-bcr" min="10" max="' + bcrMax + '" step="0.01" value="' + p.bcrLimit + '">' +
        '<div class="vs-ctl-hint">기본값은 ' + esc(basisLabel()) + ' 상한 가중평균(' + n2(p.bcrBase) + '%)입니다. 건폐율을 바꾸면 도달 가능 층수가 다시 계산됩니다.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>저층 넓게 쓰기</span></div>' +
        '<div class="vs-seg" data-seg="lowZone">' +
          [1, 2, 3].map(function (n) { return '<button type="button" data-v="' + n + '" class="' + (p.lowZone === n ? "on" : "") + '">' + (n === 1 ? "1층만" : "1~" + n + "층") + '</button>'; }).join("") +
        '</div>' +
        '<div class="vs-ctl-hint">선택한 층까지 건폐율만큼 넓게(리테일 등) 쓰고, 그 위층은 아래 비율을 적용합니다.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>위층 바닥 비율</span><b id="lbl-upper">' + p.upperRatio + '%</b></div>' +
        '<input type="range" class="vs-range" id="in-upper" min="40" max="100" step="1" value="' + p.upperRatio + '">' +
        '<div class="vs-ctl-hint">1층 바닥 대비 위층 면적입니다. 100%면 전 층 동일 면적입니다.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하 바닥 비율</span><b id="lbl-bratio">' + p.basementRatio + '%</b></div>' +
        '<input type="range" class="vs-range" id="in-bratio" min="50" max="100" step="1" value="' + p.basementRatio + '">' +
        '<div class="vs-ctl-hint">지하 층당 바닥면적을 대지면적 대비로 정합니다.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>빠른 비교</span></div>' +
        '<div class="vs-seg"><button type="button" data-preset="max">용적률 최대</button>' +
          '<button type="button" data-preset="minbase">지하 최소화</button>' +
          '<button type="button" data-preset="park">주차 우선</button></div>' +
        '<div class="vs-ctl-hint">조건을 고른 뒤 ‘적용’을 누르면 계산합니다.</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>첫 제안</span>' +
        '<button type="button" class="dc-btn" data-preset="reset" style="height:26px;font-size:11px;padding:0 9px">첫 제안으로 복원</button></div>' +
        '<div class="vs-ctl-hint">필지를 처음 불러왔을 때의 기본 안으로 돌아갑니다.</div></div>';

    /* 용도 */
    var prof = profileOf();
    var floorRows = [];
    for (var f = S.params.floors; f >= 1; f--) {
      var cur = p.uses[f - 1] || "업무시설(사무소)";
      floorRows.push('<div class="vs-def"><dt>' + f + 'F · ' + n1(pyeong(M.floorAreas[f - 1] || 0)) + '평</dt>' +
        '<dd style="flex:1;text-align:right"><select data-use="' + f + '" class="vs-use-sel" style="height:28px;border:1px solid var(--line);border-radius:6px;font-size:11px;max-width:150px">' +
        USE_LIST.map(function (u) { return '<option value="' + esc(u.k) + '"' + (u.k === cur ? " selected" : "") + '>' + esc(u.k) + '</option>'; }).join("") +
        '</select></dd></div>');
    }
    $("#vs-panel-use").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>주 용도</span><b>' + esc(prof.short) + '</b></div>' +
        '<select id="in-mainuse" class="vs-bigsel">' +
          MAIN_USE_ORDER.map(function (k) {
            return '<option value="' + k + '"' + ((p.mainUse || "mixed") === k ? " selected" : "") + '>' + esc(MAIN_USE[k].label) + '</option>';
          }).join("") +
        '</select>' +
        '<div class="vs-ctl-hint">용도를 바꾸면 층고·코어율·위층 바닥비율·주차기준·공사비·매각단가가 함께 바뀌고 층수를 상한에 맞춰 다시 계산합니다.</div></div>' +
      useAuditHtml() +
      '<div class="vs-use-kv">' +
        '<div><span>1F 층고</span><b>' + n1(p.f1Height) + 'm</b></div>' +
        '<div><span>기준층 층고</span><b>' + n1(p.floorHeight) + 'm</b></div>' +
        '<div><span>코어율</span><b>' + n1(prof.core * 100) + '%</b></div>' +
        '<div><span>위층 바닥비</span><b>' + p.upperRatio + '%</b></div>' +
        '<div><span>전용률</span><b>' + Math.round(prof.eff * 100) + '%</b></div>' +
        '<div><span>주차기준</span><b style="font-size:10px">' + esc(prof.park) + '</b></div>' +
      '</div>' +
      '<p class="vs-note" style="margin-top:0">기본 가정: 공사비 ' + n0(prof.cost) + '만원/평 · 매각 ' + n0(prof.sale) + '만원/평 · 임대 ' + esc(prof.rent) + ' (사업수지에서 수정)</p>' +
      '<div class="vs-sec-title">층별 용도</div>' + floorRows.join("") +
      '<p class="vs-note">용도는 임대·분양 가정입니다. 실제 허용 용도는 용도지역·지구단위계획에서 확인하세요.</p>';

    /* 법규 */
    var zl = zoneLimits();
    var dguList = dguInside();
    var dguNearOnly = !dguList.length && dguNear();
    var planFields = S.basis === "district" ? (
      '<div class="vs-row" style="margin-top:6px">' +
        '<div class="vs-field"><label>기준용적률 <span class="unit">%</span></label><input type="number" id="in-plan-base" step="1" value="' + (S.plan.base || "") + '" placeholder="예 350"></div>' +
        '<div class="vs-field"><label>허용용적률 <span class="unit">%</span></label><input type="number" id="in-plan-allow" step="1" value="' + (S.plan.allow || "") + '" placeholder="예 400"></div>' +
        '<div class="vs-field"><label>상한용적률 <span class="unit">%</span></label><input type="number" id="in-plan-cap" step="1" value="' + (S.plan.cap || "") + '" placeholder="예 440"></div>' +
      '</div>' +
      '<div class="vs-row" style="margin-top:6px">' +
        '<div class="vs-field"><label>건폐율 <span class="unit">%</span></label><input type="number" id="in-plan-bcr" step="0.5" value="' + (S.plan.bcr || "") + '" placeholder="예 52.46"></div>' +
      '</div>' +
      '<div class="vs-ctl-hint">지구단위계획 결정값을 입력하면 즉시 적용됩니다. 상한이 없으면 허용 → 기준 순서로 적용합니다.</div>'
    ) : "";
    $("#vs-panel-law").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>적용 기준</span><b>' + esc(basisLabel()) + '</b></div>' +
        '<div class="vs-seg" data-seg="basis">' +
          '<button type="button" data-v="seoul" class="' + (S.basis === "seoul" ? "on" : "") + '">서울시 조례 기본</button>' +
          '<button type="button" data-v="legal" class="' + (S.basis === "legal" ? "on" : "") + '">국토법 법정 상한</button>' +
          '<button type="button" data-v="district" class="' + (S.basis === "district" ? "on" : "") + '">지구단위 직접입력</button>' +
        '</div>' +
        (dguList.length ? '<div class="vs-dgu-line"><b>지구단위계획구역 지정 필지</b><span>' + dguList.map(function (d) { return esc(d.name) + ' · ' + esc(d.flag || "-") + ' · ' + esc(d.date || ""); }).join(" / ") + '</span></div>' : (dguNearOnly ? '<div class="vs-dgu-line"><b>지구단위계획구역 인접(접함)</b><span>필지가 구역 경계에 닿아 있습니다. 구역 편입 여부를 확인하세요.</span></div>' : '')) +
        planFields +
      '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>적용 상한</span><b id="lbl-applied">' + n2(p.farLimit) + '% / ' + n2(p.bcrLimit) + '%</b></div>' +
        '<div class="vs-row">' +
          '<div class="vs-field"><label>용적률 <span class="unit">%</span></label><input type="number" id="in-far-n" value="' + p.farLimit + '" step="0.5"></div>' +
          '<div class="vs-field"><label>건폐율 <span class="unit">%</span></label><input type="number" id="in-bcr-n" value="' + p.bcrLimit + '" step="0.5"></div>' +
        '</div>' +
        '<div class="vs-ctl-hint" id="lbl-law-hint">' + lawHintText() + '</div></div>' +
      (function () {
        var dl2 = S.daylight || daylightContext(p);
        var body = dl2.applies
          ? ('필지 남북깊이 ' + n1(dl2.siteNS) + 'm · 건축면 최소 깊이 ' + n1(dl2.footNS) + 'm → 정북 이격 여유 ' + n1(dl2.room) + 'm<br>' +
            '높이 ' + n1(dl2.maxH) + 'm 이하(약 ' + floorsByHeight(dl2.maxH, p) + '층), 필요 이격 ' + n1(dl2.need) + 'm')
          : '주거지역(전용·일반)에서만 적용됩니다.';
        return '<div class="vs-ctl"><div class="vs-ctl-head"><span>일조권 사선제한</span><b>' +
          (dl2.applies ? (p.daylight === false ? "해제" : "적용 중") : "미적용") + '</b></div>' +
          '<label class="vs-check"><input type="checkbox" id="in-daylight" ' + (p.daylight === false ? "" : "checked") + ' /> 정북 인접대지가 주거지역인 경우 적용</label>' +
          '<div class="vs-ctl-hint">건축법 제61조(2026. 11. 12. 시행): 높이 10m 이하 1.5m, 10~17m 5m, 17m 초과는 높이의 1/2 이상 정북방향 이격.<br>' + body + '</div>' +
          '<div class="vs-ctl-hint">정북에 도로·공원·하천 등 건축이 급지된 공지가 있거나 인접대지 소유자와 합의한 경우에는 적용되지 않습니다.' +
          (dl2.skipped === "mixed" ? '<br>이 필지는 주거지역 비율이 ' + Math.round((dl2.resShare || 0) * 100) + '%로 낮아 일조권을 자동 적용하지 않았습니다. 주거지역 부분에 건축할 때는 직접 확인하세요.' : '') +
          '</div></div>';
      })() +
      '<div class="vs-sec-title">용도지역별 상한</div>' +
      '<div class="vs-table-wrap"><table class="vs-table vs-table-sm" style="min-width:0"><thead><tr><th>용도지역</th><th>면적(㎡)</th><th>서울조례<br>건폐/용적</th><th>법정<br>건폐/용적</th></tr></thead><tbody>' +
        zl.map(function (d) {
          var sl = SEOUL_ZONE[d.name] || { bcr: 0, far: 0 };
          var lg = ZONE[d.name] || { bcr: 0, far: 0 };
          return '<tr><td>' + esc(d.name) + '</td><td>' + n0(d.area) + '</td><td>' + sl.bcr + '% / ' + n0(sl.far) + '%</td><td>' + lg.bcr + '% / ' + n0(lg.far) + '%</td></tr>';
        }).join("") + '</tbody></table></div>' +
      '<div class="vs-sec-title">확인 항목</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-hint" style="font-size:11px">' +
        '· 가로구역별 최고높이 제한 · 정북 일조 · 건축선 후퇴<br>' +
        '· 제2종일반주거지역 7층 이하 지정구역·경관지구·고도지구 여부<br>' +
        '· 용도지역별 허용 용도(국토계획법 시행령 제71조 별표) · 지구단위계획(건폐·용적·높이·용도)<br>' +
        '· 상업지역 주거복합 주거외 용도비율 · 지공원·녹지·학교 이적지 여부<br>' +
        '· 대공방어협조구역·과밀억제권역 등 중과·부담금 · 토지거래허가구역 여부' +
      '</div></div>' +
      '<div class="vs-sec-title">지정 내역</div>' +
      (S.designations.filter(function (d) { return !/^도시지역$/.test(d.name); }).map(function (d) {
        return '<div class="vs-desig"><b>' + esc(d.name) + '</b><span class="vs-pill ' + (d.flag === "저촉" ? "touch" : "in") + '">' + esc(d.flag || "-") + '</span></div>';
      }).join("") || '<div class="vs-note">지정 내역이 없습니다.</div>');

    /* 주차 */
    $("#vs-panel-park").innerHTML =
      '<div class="vs-gauge" style="margin-bottom:10px">' +
        '<div><span>계획 주차</span><strong>' + M.planTotal + '대</strong><em>지상 ' + M.groundStalls + ' · 지하 ' + M.underCap + '</em></div>' +
        '<div><span>법정 필요(간이)</span><strong class="' + (M.short > 0 ? "up" : "") + '">' + M.need + '대</strong><em>' + (M.short > 0 ? M.short + '대 부족' : "충족") + '</em></div>' +
      '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>주차 방식</span></div>' +
        '<div class="seg-wrap"><select id="in-parkmode" style="width:100%;height:32px;border:1px solid var(--line);border-radius:7px;font-size:12px;font-weight:600;padding:0 8px">' +
          '<option value="auto"' + (p.parkMode === "auto" ? " selected" : "") + '>자동 (지상 자주식 + 지하 자주식)</option>' +
          '<option value="ground"' + (p.parkMode === "ground" ? " selected" : "") + '>지상 자주식</option>' +
          '<option value="under"' + (p.parkMode === "under" ? " selected" : "") + '>지하 자주식</option>' +
          '<option value="machine"' + (p.parkMode === "machine" ? " selected" : "") + '>지하 기계식(2단)</option>' +
        '</select></div>' +
        '<div class="vs-ctl-hint">기계식은 24㎡/대, 자주식은 40㎡/대(차로 포함)로 지하 수용대수를 계산합니다.</div></div>' +
      '<div class="vs-sec-title">산정 기준</div>' +
      '<div class="vs-ctl-hint" style="font-size:11px">시설면적 ÷ 용도별 기준면적(㎡/대)의 합계를 올림합니다. 서울시 조례 별표2 축약값이며, 근생·판매·업무는 지구단위계획에서 완화·강화될 수 있습니다.</div>' +
      '<div class="vs-sec-title">배치 요약</div>' +
      '<div class="vs-def"><dt>지상 구획</dt><dd>' + M.groundStalls + '면</dd></div>' +
      '<div class="vs-def"><dt>장애인 구획</dt><dd>' + M.park.stalls.filter(function (s) { return s.dis; }).length + '면 (3.3×5.0m)</dd></div>' +
      '<div class="vs-def"><dt>일반 구획</dt><dd>2.5×5.0m</dd></div>' +
      '<div class="vs-def"><dt>지하 수용</dt><dd>' + M.underCap + '대 (' + (p.parkMode === "machine" ? "기계식" : "자주식") + ')</dd></div>' +
      '<p class="vs-note">지상 배치는 대지 경계 여유공간에 구획을 나열한 개략도입니다. 회차·차로 폭·경사·소방 진입은 실제 설계에서 확인해야 합니다.</p>' +
      (M.rampNote ? '<p class="vs-note" style="color:#8f2b21">ⓘ ' + esc(M.rampNote) + '</p>' : '');

    /* 층고·코어 */
    $("#vs-panel-core").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>1층 층고</span><b id="lbl-f1h">' + n1(p.f1Height) + 'm</b></div>' +
        '<input type="range" class="vs-range" id="in-f1h" min="3" max="7" step="0.1" value="' + p.f1Height + '"></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>일반층 층고</span><b id="lbl-fh">' + n1(p.floorHeight) + 'm</b></div>' +
        '<input type="range" class="vs-range" id="in-fh" min="2.8" max="5" step="0.1" value="' + p.floorHeight + '">' +
        '<div class="vs-ctl-hint">지상 높이 ' + n1(M.hTop) + 'm (1F ' + n1(p.f1Height) + ' + ' + (p.floors > 1 ? (p.floors - 1) + "×" + n1(p.floorHeight) : "0") + ')</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하층고 B1 / B2</span><b>' + n1(p.b1Height) + ' / ' + n1(p.b2Height) + 'm</b></div>' +
        '<div class="vs-row">' +
          '<input type="range" class="vs-range" id="in-b1h" min="2.8" max="5" step="0.1" value="' + p.b1Height + '">' +
          '<input type="range" class="vs-range" id="in-b2h" min="2.8" max="5" step="0.1" value="' + p.b2Height + '">' +
        '</div>' +
        '<div class="vs-ctl-hint">지하 깊이 ' + n1(M.hBot) + 'm</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>코어 구성</span><b>층당 ' + n0(M.core) + '㎡</b></div>' +
        '<select id="in-coretype" style="width:100%;height:32px;border:1px solid var(--line);border-radius:7px;font-size:12px;font-weight:600;padding:0 8px">' +
          Object.keys(CORE_TYPES).map(function (k) {
            return '<option value="' + k + '"' + (p.coreType === k ? " selected" : "") + '>' + esc(CORE_TYPES[k].label) + '</option>';
          }).join("") +
        '</select>' +
        '<div class="vs-ctl-hint">' + esc(profileOf().short) + ' 코어율 ' + n1(profileOf().core * 100) + '% · ' + esc((CORE_TYPES[p.coreType] || CORE_TYPES.normal).name) + ' 가정 · 자동 산정 ' + n0(M.foot * profileOf().core) + '㎡</div>' +
        '<div class="vs-row" style="margin-top:6px"><div class="vs-field"><label>코어 면적 직접입력 <span class="unit">㎡/층</span></label><input type="number" id="in-corearea" min="0" step="1" value="' + (p.coreOverride || "") + '" placeholder="자동"></div></div>' +
      '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>코어 위치</span></div>' +
        '<div class="vs-seg" data-seg="corePos">' +
          [["NW", "북서"], ["N", "북"], ["NE", "북동"], ["W", "서"], ["E", "동"], ["SW", "남서"], ["S", "남"], ["SE", "남동"]].map(function (x) {
            return '<button type="button" data-v="' + x[0] + '" class="' + (p.corePos === x[0] ? "on" : "") + '">' + x[1] + '</button>';
          }).join("") +
        '</div>' +
        '<div class="vs-ctl-hint">2D·3D 매스에서 코어 위치를 바꿔 일조·접도 조건을 비교합니다.</div></div>';

    /* AI 외관 */
    var ext = S.ext || (S.ext = { mat: "석재", color: "짙은 색감", q: "표준 · 미리보기" });
    var hasKey = !!getOpenAIKey();
    $("#vs-panel-ext").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>외장 재료</span></div>' +
        '<select id="in-ext-mat" class="vs-bigsel">' +
          EXT_MATERIALS.map(function (x) { return '<option value="' + esc(x) + '"' + (ext.mat === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join("") +
        '</select></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>색감</span></div>' +
        '<select id="in-ext-color" class="vs-bigsel">' +
          EXT_COLORS.map(function (x) { return '<option value="' + esc(x) + '"' + (ext.color === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join("") +
        '</select></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>화질</span></div>' +
        '<select id="in-ext-q" class="vs-bigsel">' +
          ['표준 · 미리보기', '고화질'].map(function (x) { return '<option value="' + esc(x) + '"' + (ext.q === x ? ' selected' : '') + '>' + esc(x) + (x === '표준 · 미리보기' ? ' (1024)' : ' (1280)') + '</option>'; }).join("") +
        '</select></div>' +
      '<button type="button" class="dc-btn dc-btn-navy" id="vs-ext-gen" style="width:100%;height:42px;font-size:13.5px;font-weight:800;margin-top:2px">AI 외관 생성 · 1장</button>' +
      '<div class="vs-ctl-hint" id="vs-ext-hint" style="margin-top:6px">버튼을 누르면 현재 매스에 맞춘 AI 외관 참고 이미지를 만들어 3D 매스와 함께 보여줍니다. 별도 키 입력 없이 바로 생성됩니다.</div>' +
      '<details class="vs-detail vs-noprint" style="margin-top:10px"><summary>고급 · 3D 재질 미리보기 · 프롬프트</summary>' +
        '<div class="vs-ctl-hint" style="margin:6px 0">외관 이미지는 현재 매스·재료·색감 조건으로 만들어집니다. 1장에 45초 안팎이 걸립니다.</div>' +
        '<div class="vs-row" style="margin-top:8px">' +
          '<button type="button" class="dc-btn" id="vs-ext-preview" style="height:32px;font-size:11.5px">3D 재질 미리보기</button>' +
          '<button type="button" class="dc-btn" id="vs-ext-copy" style="height:32px;font-size:11.5px">프롬프트 복사</button>' +
        '</div>' +
        '<div class="vs-ctl-hint" style="margin-top:6px">이미지는 참고용이며 실제 설계·인허가 결과와 다를 수 있습니다.</div>' +
      '</details>';
    bindExtControls();
    bindControls();
  }

  function useAuditHtml() {
    var a = useAudit();
    if (!a.primary) return "";
    var cls = a.level === "no" ? "no" : a.level === "cond" ? "cond" : "ok";
    var head = a.level === "no" ? "이 용도지역에서는 건축 불가"
      : a.level === "cond" ? "조건부 허용 — 요건 확인"
        : "용도지역 허용 용도";
    var lines = a.items.slice(0, 4).map(function (it) {
      return '<li><em>' + esc(it.zone) + '</em> ' + esc(it.why) + '</li>';
    }).join("");
    if (!lines && a.rule && a.rule.why) lines = '<li><em>' + esc(a.primary) + '</em> ' + esc(a.rule.why) + '</li>';
    var evid = "근거: 국토계획법 시행령 제71조 별표 · 서울시 도시계획 조례";
    return '<div class="vs-use-audit ' + cls + '">' +
      '<div class="vs-ua-head"><b>' + esc(head) + '</b><span>' + esc(a.primary) + '</span></div>' +
      (lines ? '<ul>' + lines + '</ul>' : '') +
      '<p>' + esc(evid) + '</p></div>';
  }

  function resetFirstProposal() {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    S.params = defaultParams();
    S.floor = 1;
    S.applied = JSON.parse(JSON.stringify(S.params));
    renderControls();
    renderAll(true);
    setStatus("첫 제안(기본 안)으로 복원했습니다.", "ok");
  }

  function bindControls() {
    var p = S.params;
    function live(id, key, label, fmt, after) {
      var el = $("#" + id);
      if (!el) return;
      el.addEventListener("input", function () {
        p[key] = parseFloat(el.value);
        if (label) { var lb = $("#" + label); if (lb) lb.textContent = fmt ? fmt(p[key]) : p[key]; }
        if (after) after();
        refreshLive();
      });
    }
    var flEl = $("#in-floors");
    if (flEl) flEl.addEventListener("input", function () {
      var cap = floorCeiling(p);
      var raw = parseFloat(flEl.value) || 1;
      if (raw > cap) {
        flEl.value = String(cap);
        setStatus("법정 한도(용적률·층수제한·일조권) 때문에 최대 " + cap + "층까지 검토할 수 있습니다.", "err");
      }
      p.floors = clamp(raw, 1, cap);
      var lb = $("#lbl-floors"); if (lb) lb.textContent = p.floors + "층";
      fixUses();
      refreshLive();
    });
    live("in-basement", "basement", "lbl-basement", function (v) { return v + "층"; });
    var farEl = $("#in-far");
    if (farEl) farEl.addEventListener("input", function () {
      var maxFar = S.basis === "district" ? 1500 : p.farBase;
      var v = parseFloat(farEl.value) || p.farLimit;
      if (v > maxFar + 0.001) {
        v = maxFar; farEl.value = String(maxFar);
        setStatus("용도지역 법정 상한 " + n2(maxFar) + "%를 넘길 수 없습니다. 지구단위계획 완화값은 [법규] 탭에서 입력하세요.", "err");
      }
      p.farLimit = v;
      var l = $("#lbl-far"); if (l) l.textContent = n2(p.farLimit);
      var nf = $("#in-far-n"); if (nf) nf.value = p.farLimit;
      var ap = $("#lbl-applied"); if (ap) ap.textContent = n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%";
      refreshLive();
    });
    var bcrEl = $("#in-bcr");
    if (bcrEl) bcrEl.addEventListener("input", function () {
      var maxB = S.basis === "district" ? 90 : p.bcrBase;
      var v = parseFloat(bcrEl.value) || p.bcrLimit;
      if (v > maxB + 0.001) {
        v = maxB; bcrEl.value = String(maxB);
        setStatus("용도지역 건폐율 상한 " + n2(maxB) + "%를 넘길 수 없습니다.", "err");
      }
      p.bcrLimit = v;
      var l = $("#lbl-bcr"); if (l) l.textContent = n2(p.bcrLimit);
      var nb = $("#in-bcr-n"); if (nb) nb.value = p.bcrLimit;
      var ap = $("#lbl-applied"); if (ap) ap.textContent = n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%";
      refreshLive();
    });
    live("in-upper", "upperRatio", "lbl-upper", function (v) { return v + "%"; });
    live("in-bratio", "basementRatio", "lbl-bratio", function (v) { return v + "%"; });
    live("in-f1h", "f1Height", "lbl-f1h", function (v) { return n1(v) + "m"; });
    live("in-fh", "floorHeight", "lbl-fh", function (v) { return n1(v) + "m"; });
    live("in-b1h", "b1Height");
    live("in-b2h", "b2Height");
    live("in-corearea", "coreOverride");

    var farN = $("#in-far-n"), bcrN = $("#in-bcr-n");
    if (farN) farN.addEventListener("input", function () {
      var maxFar = S.basis === "district" ? 1500 : p.farBase;
      var v = parseFloat(farN.value) || p.farLimit;
      if (v > maxFar + 0.001) {
        v = maxFar; farN.value = String(maxFar);
        setStatus("용도지역 법정 상한 " + n2(maxFar) + "%를 넘길 수 없습니다. 지구단위계획 완화값은 [법규] 탭의 ‘지구단위 직접입력’을 쓰세요.", "err");
      }
      p.farLimit = v;
      fitFloors(p);
      p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
      var r = $("#in-far"); if (r) r.value = p.farLimit;
      var l = $("#lbl-far"); if (l) l.textContent = n2(p.farLimit);
      var ap = $("#lbl-applied"); if (ap) ap.textContent = n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%";
      refreshLive();
    });
    if (bcrN) bcrN.addEventListener("input", function () {
      var maxB = S.basis === "district" ? 90 : p.bcrBase;
      var v = parseFloat(bcrN.value) || p.bcrLimit;
      if (v > maxB + 0.001) { v = maxB; bcrN.value = String(maxB); }
      p.bcrLimit = v;
      fitFloors(p);
      p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
      var r = $("#in-bcr"); if (r) r.value = p.bcrLimit;
      var l = $("#lbl-bcr"); if (l) l.textContent = n2(p.bcrLimit);
      var ap = $("#lbl-applied"); if (ap) ap.textContent = n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%";
      refreshLive();
    });

    $$("#vs-panel-scale [data-seg=lowZone] button").forEach(function (b) {
      b.addEventListener("click", function () {
        p.lowZone = parseInt(b.getAttribute("data-v"), 10);
        $$("#vs-panel-scale [data-seg=lowZone] button").forEach(function (x) { x.classList.toggle("on", x === b); });
        refreshLive();
      });
    });
    $$("#vs-panel-scale [data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-preset");
        if (k === "max") { p.farLimit = p.farBase; p.bcrLimit = p.bcrBase; fitFloors(p); p.uses = floorUsesFor(p.mainUse || "mixed", p.floors); }
        if (k === "minbase") { p.basement = 1; }
        if (k === "park") { p.basement = Math.max(2, p.basement); p.parkMode = "under"; }
        if (k === "reset") { resetFirstProposal(); return; }
        renderControls(); refreshLive();
      });
    });
    $$("#vs-panel-use .vs-use-sel").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var f = parseInt(sel.getAttribute("data-use"), 10);
        p.uses[f - 1] = sel.value;
        refreshLive();
      });
    });
    $$("#vs-panel-use [data-seg=usePreset] button").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-v");
        applyProfile(k === "office" ? "office" : "mixed");
        renderControls(); refreshLive(); renderUsebar();
      });
    });
    var mu = $("#in-mainuse");
    if (mu) mu.addEventListener("change", function () {
      applyProfile(mu.value);
      S.floor = 1;
      renderControls();
      refreshLive();
      renderUsebar();
      setStatus(profileOf().label + " 기준으로 층고·코어율·매스·주차·단가를 바꿨습니다. 지상 " + p.floors + "층 · 용적률 상한 " + n2(p.farLimit) + "%", "ok");
    });
    $$("#vs-panel-law [data-seg=basis] button").forEach(function (b) {
      b.addEventListener("click", function () {
        applyBasis(b.getAttribute("data-v"));
        renderControls();
        refreshLive();
        setStatus(basisLabel() + " 기준을 적용했습니다. 상한 " + n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%", "ok");
      });
    });
    var planMap = { "in-plan-base": "base", "in-plan-allow": "allow", "in-plan-cap": "cap", "in-plan-bcr": "bcr" };
    Object.keys(planMap).forEach(function (id) {
      var el = $("#" + id);
      if (!el) return;
      el.addEventListener("input", function () {
        var v = parseFloat(el.value) || 0;
        S.plan[planMap[id]] = v;
        if (planMap[id] !== "bcr") {
          if (S.plan.cap > 0) p.farLimit = S.plan.cap;
          else if (S.plan.allow > 0) p.farLimit = S.plan.allow;
          else if (S.plan.base > 0) p.farLimit = S.plan.base;
          if (S.plan.base > 0) p.farBase = S.plan.base;
          var r = $("#in-far"); if (r) r.value = p.farLimit;
          var l = $("#lbl-far"); if (l) l.textContent = n2(p.farLimit);
          var n = $("#in-far-n"); if (n) n.value = p.farLimit;
        } else if (v > 0) {
          p.bcrLimit = v; p.bcrBase = v;
          var rb = $("#in-bcr"); if (rb) rb.value = p.bcrLimit;
          var lb = $("#lbl-bcr"); if (lb) lb.textContent = n2(p.bcrLimit);
          var nb = $("#in-bcr-n"); if (nb) nb.value = p.bcrLimit;
        }
        fitFloors(p);
        p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
        var ap = $("#lbl-applied"); if (ap) ap.textContent = n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%";
        var lh = $("#lbl-law-hint"); if (lh) lh.textContent = lawHintText();
        setStatus("지구단위계획 기준 " + n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%를 적용했습니다.", "ok");
        refreshLive();
      });
      el.addEventListener("change", function () { renderControls(); });
    });
    var dlChk = $("#in-daylight");
    if (dlChk) dlChk.addEventListener("change", function () {
      p.daylight = !!dlChk.checked;
      fitFloors(p);
      p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
      renderControls();
      renderAll(true);
      setStatus(p.daylight ? "일조권 사선제한을 적용해 층수를 다시 계산했습니다." : "일조권 사선제한을 해제했습니다. 실제 인허가에서는 다시 확인해야 합니다.", "ok");
    });
    var pm = $("#in-parkmode");
    if (pm) pm.addEventListener("change", function () { p.parkMode = pm.value; refreshLive(); });
    var ct = $("#in-coretype");
    if (ct) ct.addEventListener("change", function () { p.coreType = ct.value; refreshLive(); });
    $$("#vs-panel-core [data-seg=corePos] button").forEach(function (b) {
      b.addEventListener("click", function () {
        p.corePos = b.getAttribute("data-v");
        $$("#vs-panel-core [data-seg=corePos] button").forEach(function (x) { x.classList.toggle("on", x === b); });
        refreshLive();
      });
    });
  }

  function fixUses() {
    var p = S.params;
    var base = floorUsesFor(p.mainUse || "mixed", p.floors);
    var next = [];
    for (var i = 0; i < p.floors; i++) next.push(p.uses[i] || base[i]);
    p.uses = next;
  }

  var liveTimer = null;
  function refreshLive() {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () {
      var cap = floorCeiling(S.params);
      if (S.params.floors > cap) { S.params.floors = cap; S.params.uses = floorUsesFor(S.params.mainUse || "mixed", S.params.floors); }
      S.floor = Math.min(S.floor, S.params.floors) || 1;
      var fs = $("#vs-floor");
      if (fs) { fs.max = S.params.floors; fs.value = S.floor; }
      S.M = compute();
      renderKpis();
      renderViewer();
      renderAreaTable();
      renderBiz();
      renderParamsSummary();
      renderPrintSummary();
      renderBuilding();
      renderUsebar();
      renderNotices();
      renderLawBanner();
      syncBizInputs();
      var b = $("#vs-panel-reason");
      if (b) renderReason();
      var cf = $("#in-floors");
      if (cf) { cf.max = String(cap); if (parseFloat(cf.value) > cap) cf.value = String(cap); }
      var lf = $("#lbl-floors");
      if (lf) lf.textContent = S.params.floors + "층";
    }, 60);
  }

  /* ---------------- 뷰어 ---------------- */
  function showEl(el, on) {
    if (!el) return;
    if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
  }

  function setView(v) {
    S.view = v;
    $$("#vs-views button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-view") === v); });
    showEl($("#vs-map"), v === "map");
    showEl($("#vs-svg"), v === "plan" || v === "parking");
    showEl($("#vs-3d"), v === "3d");
    showEl($("#vs-3d-hint"), v === "3d");
    $("#vs-floor-wrap").style.display = (v === "plan" || v === "parking" || v === "3d") ? "" : "none";
    if (v === "map") {
      renderMap();
      setTimeout(function () {
        if (MAP.map && window.naver && naver.maps) {
          try { naver.maps.Event.trigger(MAP.map, "resize"); } catch (e) {}
          if (S.lat && S.lng) MAP.map.morph(new naver.maps.LatLng(S.lat, S.lng), 17);
        }
      }, 120);
    }
    if (v === "3d") {
      render3D();
      setTimeout(function () {
        if (R3.renderer) {
          var host = $("#vs-3d");
          R3.renderer.setSize(host.clientWidth, host.clientHeight, false);
          R3.camera.aspect = host.clientWidth / host.clientHeight;
          R3.camera.updateProjectionMatrix();
          updateCamera();
          R3.renderer.render(R3.scene, R3.camera);
        }
      }, 80);
    }
    if (v === "plan" || v === "parking") renderSvg();
  }

  function renderViewer() {
    if (!S.ready) return;
    if (S.view === "map") { renderMap(); return; }
    if (S.view === "3d") { render3D(); return; }
    renderSvg();
  }

  function renderSvg() {
    var M = S.M;
    var svg = $("#vs-svg");
    if (!M || !S.localPoly.length) return;
    var parking = S.view === "parking";
    var W = 800, H = 520, pad = 46;
    var poly = S.localPoly;
    var b = bbox(poly);
    var w = Math.max(1, b[2] - b[0]), h = Math.max(1, b[3] - b[1]);
    var scale = Math.min((W - pad * 2) / w, (H - pad * 2) / h) * S.zoom;
    var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    function tx(pt) {
      return [(pt[0] - cx) * scale + W / 2 + S.panX, -(pt[1] - cy) * scale + H / 2 + S.panY];
    }
    function pathOf(pl) {
      return pl.map(function (p, i) {
        var q = tx(p);
        return (i === 0 ? "M" : "L") + q[0].toFixed(1) + " " + q[1].toFixed(1);
      }).join(" ") + " Z";
    }
    var out = [];
    out.push('<rect width="' + W + '" height="' + H + '" fill="#0e211b"/>');
    // 그리드
    var step = scale > 4 ? 5 : scale > 1.6 ? 10 : scale > 0.7 ? 20 : 50;
    out.push('<g stroke="#1b3a30" stroke-width="0.7">');
    for (var gx = Math.floor((cx - W / 2 / scale) / step) * step; gx < cx + W / 2 / scale; gx += step) {
      var x1 = tx([gx, 0])[0];
      out.push('<line x1="' + x1.toFixed(1) + '" y1="0" x2="' + x1.toFixed(1) + '" y2="' + H + '"/>');
    }
    for (var gy = Math.floor((cy - H / 2 / scale) / step) * step; gy < cy + H / 2 / scale; gy += step) {
      var y1 = tx([0, gy])[1];
      out.push('<line x1="0" y1="' + y1.toFixed(1) + '" x2="' + W + '" y2="' + y1.toFixed(1) + '"/>');
    }
    out.push('</g>');

    // 대지
    out.push('<path d="' + pathOf(poly) + '" fill="rgba(126,201,162,0.10)" stroke="#7ec9a2" stroke-width="2.2"/>');

    // 일조권 사선제한 이격선 (건축법 제61조)
    if (M.daylight && M.daylight.applies) {
      var dY = b[3] - (M.daylightNeed || M.daylight.need);
      var dp1 = tx([b[0], dY]), dp2 = tx([b[2], dY]);
      out.push('<line x1="' + dp1[0].toFixed(1) + '" y1="' + dp1[1].toFixed(1) + '" x2="' + dp2[0].toFixed(1) + '" y2="' + dp2[1].toFixed(1) + '" stroke="#e8b24d" stroke-width="1.4" stroke-dasharray="7 5"/>');
      out.push('<text x="' + ((dp1[0] + dp2[0]) / 2).toFixed(1) + '" y="' + (dp1[1] - 4).toFixed(1) + '" fill="#f0c877" font-size="9.5" font-weight="700" text-anchor="middle">일조권 이격 ' + n1(M.daylightNeed || M.daylight.need) + 'm</text>');
    }

    // 건축 바닥 (선택 층) — 용도별 색조
    var fIdx = clamp(S.floor, 1, S.params.floors) - 1;
    var fArea = M.floorAreas[fIdx] || M.foot;
    var footPoly = (M.floorPolys && M.floorPolys[fIdx]) || M.footPoly || scalePoly(poly, 0.7);
    out.push('<path d="' + pathOf(footPoly) + '" fill="rgba(' + profileOf().rgb + ',0.60)" stroke="#eaf3ee" stroke-width="1.6"/>');

    // 코어
    var coreRect = M.corePoly || coreRectOf(footPoly, M.core);
    if (M.coreBasePoly && M.coreBasePoly !== footPoly && M.coreBasePoly.length > 2) {
      out.push('<path d="' + pathOf(M.coreBasePoly) + '" fill="none" stroke="#9fd0ff" stroke-width="1" stroke-dasharray="5 4" opacity="0.5"/>');
    }
    if (coreRect) {
      var cp = coreRect.map(tx);
      out.push('<path d="' + cp.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" ") + ' Z" fill="#2f7fd0" stroke="#9fd0ff" stroke-width="1.1"/>');
      var cc = tx(centroid(coreRect));
      var cxs = cp.map(function (q) { return q[0]; }), cys = cp.map(function (q) { return q[1]; });
      var cw = Math.max.apply(null, cxs) - Math.min.apply(null, cxs);
      var ch = Math.max.apply(null, cys) - Math.min.apply(null, cys);
      var coreLbl = "코어 " + n0(M.core) + "㎡";
      // 코어 사각형 크기에 맞춰 글자 크기를 줄여 라벨이 사각형 밖으로 삐져나오지 않게 한다
      var fpx = clamp(cw / 5.2, 5.5, 10);
      if (ch < fpx + 1.5) fpx = clamp(ch - 1.5, 4.5, 10);
      out.push('<text x="' + cc[0].toFixed(1) + '" y="' + (cc[1] + fpx * 0.36).toFixed(1) + '" fill="#eaf4ff"' +
        ' font-size="' + fpx.toFixed(1) + '" font-weight="700" text-anchor="middle" paint-order="stroke"' +
        ' stroke="rgba(6,22,17,.8)" stroke-width="' + (fpx * 0.26).toFixed(1) + '" stroke-linejoin="round">' + coreLbl + '</text>');
    }

    if (parking) {
      // 주차 구획
      M.park.stalls.forEach(function (st) {
        var local = rectCorners(st);
        var pts = local.map(tx);
        out.push('<path d="' + pts.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" ") +
          ' Z" fill="' + (st.dis ? "#c07c3c" : "#d9a441") + '" stroke="#f6dfae" stroke-width="0.8"/>');
        if (scale > 1.1) {
          var c0 = tx([st.x, st.y]);
          out.push('<text x="' + c0[0].toFixed(1) + '" y="' + (c0[1] + 3).toFixed(1) + '" fill="#2b1b06" font-size="7.5" font-weight="700" text-anchor="middle">' + (st.dis ? "♿" : st.n) + '</text>');
        }
      });
      // 차로
      M.park.rows.forEach(function (r) {
        var a = tx(r.aisleA), bb = tx(r.aisleB);
        out.push('<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + bb[0].toFixed(1) + '" y2="' + bb[1].toFixed(1) + '" stroke="#8fb9a4" stroke-width="5" stroke-opacity="0.25" stroke-linecap="round"/>');
      });
      var badge = "주차 배치 · 지상 " + M.groundStalls + "면 / 필요 " + M.need + "대";
      $("#vs-stage-badge").textContent = badge;
    } else {
      $("#vs-stage-badge").textContent = (fIdx + 1) + "F · " + esc(S.params.uses[fIdx] || "") + " · 높이 " + n1((fIdx === 0 ? S.params.f1Height : S.params.f1Height + fIdx * S.params.floorHeight)) +
        "m · " + n0(fArea) + "㎡";
    }

    // 경계 치수
    for (var i = 0; i < poly.length; i++) {
      var a2 = poly[i], b2 = poly[(i + 1) % poly.length];
      var len = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
      if (len < 6) continue;
      var mid = [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2];
      var mp = tx(mid);
      out.push('<text x="' + mp[0].toFixed(1) + '" y="' + (mp[1] - 4).toFixed(1) + '" fill="#8fd6b1" font-size="9.5" font-weight="700" text-anchor="middle">' + n1(len) + 'm</text>');
    }

    // 스케일바
    var barM = step * 2;
    var barPx = barM * scale;
    out.push('<g transform="translate(' + (W - 24 - barPx) + ',' + (H - 24) + ')">' +
      '<line x1="0" y1="0" x2="' + barPx + '" y2="0" stroke="#cfe6da" stroke-width="2"/>' +
      '<line x1="0" y1="-3" x2="0" y2="3" stroke="#cfe6da" stroke-width="2"/>' +
      '<line x1="' + barPx + '" y1="-3" x2="' + barPx + '" y2="3" stroke="#cfe6da" stroke-width="2"/>' +
      '<text x="' + (barPx / 2) + '" y="-6" fill="#cfe6da" font-size="9" text-anchor="middle">' + barM + 'm</text></g>');

    if (!parking) {
      // 배지와 중복되지 않도록 도면 안 라벨은 생략
    }
    svg.innerHTML = out.join("");
  }

  function rectCorners(st) {
    var halfW = st.w / 2, halfD = st.d / 2;
    var ang = st.ang * Math.PI / 180;
    var cos = Math.cos(ang), sin = Math.sin(ang);
    return [[-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD]].map(function (p) {
      return [st.x + p[0] * cos - p[1] * sin, st.y + p[0] * sin + p[1] * cos];
    });
  }

  /* ---- 코어 배치 ----
     건축 바닥 폴리곤의 최소 면적 외접 사각형 방향(주축)을 먼저 구하고, 코어 사각형을 그 축에
     평행하게 놓는다. 축정렬 사각형을 그대로 쓰면 필지가 틀어진 만큼 코어만 사선으로 어긋나
     보이므로, 주축 좌표계(u=주축, v=직교)에서 배치를 계산한 뒤 다시 실좌표로 돌린다. */
  function coreFrameOf(poly) {
    var best = null, bestArea = Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      var eu = [dx / len, dy / len], ev = [-eu[1], eu[0]];
      var minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (var j = 0; j < poly.length; j++) {
        var u = poly[j][0] * eu[0] + poly[j][1] * eu[1];
        var v = poly[j][0] * ev[0] + poly[j][1] * ev[1];
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      var area = (maxU - minU) * (maxV - minV);
      if (area < bestArea - 1e-6) {
        bestArea = area;
        best = { eu: eu, ev: ev, minU: minU, maxU: maxU, minV: minV, maxV: maxV };
      }
    }
    return best;
  }

  function coreRectOf(footPoly, coreArea) {
    if (!footPoly || footPoly.length < 3) return null;
    var fr = coreFrameOf(footPoly);
    if (!fr) return null;
    var eu = fr.eu, ev = fr.ev;
    function toUV(p) { return [p[0] * eu[0] + p[1] * eu[1], p[0] * ev[0] + p[1] * ev[1]]; }
    function toXY(u, v) { return [u * eu[0] + v * ev[0], u * eu[1] + v * ev[1]]; }
    var uvPoly = footPoly.map(toUV);
    var spanU = fr.maxU - fr.minU, spanV = fr.maxV - fr.minV;
    if (spanU < 1.2 || spanV < 1.2) return null;
    var wall = 0.35;                                   // 외벽 안쪽 여유 — 코어는 외벽에 붙인다
    var area = Math.max(9, coreArea || 0);
    var side = Math.sqrt(area);
    // 코어 면적이 크면 주축 방향으로 늘리고, 그래도 모자라면 직교 방향 깊이를 늘린다
    var dBase = Math.min(spanV * 0.55, side * 0.9);
    var wBase = area / Math.max(1, dBase);
    var wMax = Math.max(1.5, spanU * 0.9), dMax = Math.max(1.5, spanV * 0.9);
    if (wBase > wMax) { wBase = wMax; dBase = Math.min(dMax, area / wBase); }
    if (dBase > dMax) { dBase = dMax; wBase = Math.min(wMax, area / dBase); }

    // 요청한 코어 위치(N/S/E/W 코너·벽면)를 주축 좌표계의 방향 벡터로
    var pos = String(S.params.corePos || "SE").toUpperCase();
    var dirE = pos.indexOf("E") >= 0 ? 1 : pos.indexOf("W") >= 0 ? -1 : 0;
    var dirN = pos.indexOf("N") >= 0 ? 1 : pos.indexOf("S") >= 0 ? -1 : 0;
    var wantLen = Math.hypot(dirE, dirN) || 1;
    function insideRect(u, v, w, d) {
      var pts = [
        [u, v], [u + w, v], [u + w, v + d], [u, v + d],
        [u + w / 2, v], [u + w, v + d / 2], [u + w / 2, v + d], [u, v + d / 2],
        [u + w / 2, v + d / 2]
      ];
      for (var i = 0; i < pts.length; i++) if (!pointInPoly(pts[i], uvPoly)) return false;
      return true;
    }
    // 요청 방향과 가장 가까운 모서리·벽면부터 시도한다(코어는 항상 외벽에 붙는다)
    var isCorner = dirE !== 0 && dirN !== 0;
    function attempt(w, d, onlyPreferred) {
      var uc = (fr.minU + fr.maxU - w) / 2, vc = (fr.minV + fr.maxV - d) / 2;
      var uMin = fr.minU + wall, uMax = Math.max(uMin, fr.maxU - wall - w);
      var vMin = fr.minV + wall, vMax = Math.max(vMin, fr.maxV - wall - d);
      var corners = [
        { corner: 1, du: 1, dv: -1, u: uMax, v: vMin }, { corner: 1, du: -1, dv: -1, u: uMin, v: vMin },
        { corner: 1, du: 1, dv: 1, u: uMax, v: vMax }, { corner: 1, du: -1, dv: 1, u: uMin, v: vMax }
      ];
      var sides = [
        { corner: 0, du: 0, dv: -1, u: uc, v: vMin }, { corner: 0, du: 0, dv: 1, u: uc, v: vMax },
        { corner: 0, du: -1, dv: 0, u: uMin, v: vc }, { corner: 0, du: 1, dv: 0, u: uMax, v: vc }
      ];
      var cands = onlyPreferred ? (isCorner ? corners : sides) : corners.concat(sides);
      cands.forEach(function (c) {
        // 모서리는 중심에서 모서리까지의 실제 방향, 벽면은 그 벽의 법선 방향으로 따진다
        var ox = c.du * ((c.corner ? (fr.maxU - fr.minU) / 2 - w / 2 : 1) * eu[0]) +
                 c.dv * ((c.corner ? (fr.maxV - fr.minV) / 2 - d / 2 : 1) * ev[0]);
        var oy = c.du * ((c.corner ? (fr.maxU - fr.minU) / 2 - w / 2 : 1) * eu[1]) +
                 c.dv * ((c.corner ? (fr.maxV - fr.minV) / 2 - d / 2 : 1) * ev[1]);
        var len = Math.hypot(ox, oy) || 1;
        c.score = 1 - (ox * dirE + oy * dirN) / (len * wantLen);   // 0에 가까울수록 요청 방향
      });
      cands.sort(function (A, B) { return A.score - B.score; });
      // 점수가 좋은 후보부터, 그 앵커에 가장 가까운 자리부터 탐색(앵커가 막힌 만큼만 안쪽으로 밀린다)
      var N = 14, lim = onlyPreferred ? cands.length : Math.max(4, cands.length);
      for (var c2 = 0; c2 < lim && c2 < cands.length; c2++) {
        var it = cands[c2];
        var pu2 = clamp(it.u, uMin, uMax), pv2 = clamp(it.v, vMin, vMax);
        var pts = [[pu2, pv2]];
        for (var i4 = 0; i4 <= N; i4++) {
          for (var j4 = 0; j4 <= N; j4++) {
            pts.push([uMin + (uMax - uMin) * (i4 / N), vMin + (vMax - vMin) * (j4 / N)]);
          }
        }
        pts.sort(function (A, B) {
          return Math.hypot(A[0] - pu2, A[1] - pv2) - Math.hypot(B[0] - pu2, B[1] - pv2);
        });
        for (var k = 0; k < pts.length; k++) {
          if (insideRect(pts[k][0], pts[k][1], w, d)) return pts[k];
        }
      }
      return null;
    }
    var rectOf = function (u0, v0, w, d) {
      return [toXY(u0, v0), toXY(u0 + w, v0), toXY(u0 + w, v0 + d), toXY(u0, v0 + d)];
    };
    // 1) 벽면·모서리 밀착 배치 (요청 방향 우선) — 안 들어가면 조금씩 줄여 재시도
    for (var s = 1; s >= 0.3; s *= 0.9) {
      var w1 = Math.min(Math.max(1.5, wBase * s), Math.max(1.5, spanU - 2 * wall));
      var d1 = Math.min(Math.max(1.5, dBase * s), Math.max(1.5, spanV - 2 * wall));
      var hit = attempt(w1, d1, true) || attempt(w1, d1, false);
      if (hit) return rectOf(hit[0], hit[1], w1, d1);    }
    // 2) 마지막 수단: 바닥 안에서 요청 위치에 가장 가까운 자리
    var pu = dirE >= 0 ? fr.maxU - wall - wBase : fr.minU + wall;
    var pv = dirN >= 0 ? fr.maxV - wall - dBase : fr.minV + wall;
    var puC = clamp(pu, fr.minU + wall, Math.max(fr.minU + wall, fr.maxU - wall - wBase));
    var pvC = clamp(pv, fr.minV + wall, Math.max(fr.minV + wall, fr.maxV - wall - dBase));
    for (var s2 = 1; s2 >= 0.3; s2 *= 0.9) {
      var w2 = Math.min(Math.max(1.5, wBase * s2), Math.max(1.5, spanU - 2 * wall));
      var d2 = Math.min(Math.max(1.5, dBase * s2), Math.max(1.5, spanV - 2 * wall));
      var uMin2 = fr.minU + wall, uMax2 = Math.max(uMin2, fr.maxU - wall - w2);
      var vMin2 = fr.minV + wall, vMax2 = Math.max(vMin2, fr.maxV - wall - d2);
      var cands2 = [[clamp(puC, uMin2, uMax2), clamp(pvC, vMin2, vMax2)]], N = 14;
      for (var i3 = 0; i3 <= N; i3++) {
        for (var j3 = 0; j3 <= N; j3++) {
          cands2.push([uMin2 + (uMax2 - uMin2) * (i3 / N), vMin2 + (vMax2 - vMin2) * (j3 / N)]);
        }
      }
      cands2.sort(function (A, B) {
        return Math.hypot(A[0] - puC, A[1] - pvC) - Math.hypot(B[0] - puC, B[1] - pvC);
      });
      for (var k2 = 0; k2 < cands2.length; k2++) {
        if (insideRect(cands2[k2][0], cands2[k2][1], w2, d2)) return rectOf(cands2[k2][0], cands2[k2][1], w2, d2);
      }
    }
    return null;
  }

  /* ---- 지적도 ---- */
  var MAP = { map: null, cad: null, poly: null, polys: null, marker: null, inited: false };
  function renderMap() {
    if (!S.ring.length) return;
    DC.loadNaverMaps(function () {
      if (!window.naver || !naver.maps) return;
      var center = new naver.maps.LatLng(S.lat || S.ring[0][1], S.lng || S.ring[0][0]);
      if (!MAP.map) {
        MAP.map = new naver.maps.Map("vs-map", {
          center: center, zoom: 17, scrollWheel: false, disableDoubleTapZoom: false,
          mapTypeControl: false, scaleControl: true, logoControl: true,
          zoomControl: false
        });
        try { MAP.cad = new naver.maps.CadastralLayer(); MAP.cad.setMap(MAP.map); } catch (e) {}
      } else {
        MAP.map.setCenter(center);
        MAP.map.setZoom(17);
      }
      if (MAP.poly) { MAP.poly.setMap(null); MAP.poly = null; }
      if (MAP.polys) { MAP.polys.forEach(function (p) { p.setMap(null); }); MAP.polys = null; }
      if (MAP.marker) { MAP.marker.setMap(null); MAP.marker = null; }
      MAP.polys = [];
      var rings = (S.mapRings && S.mapRings.length) ? S.mapRings : [S.ring];
      rings.forEach(function (rg) {
        var path = rg.map(function (p) { return new naver.maps.LatLng(p[1], p[0]); });
        if (!path.length) return;
        MAP.polys.push(new naver.maps.Polygon({
          map: MAP.map, paths: [path],
          fillColor: "#006839", fillOpacity: 0.22,
          strokeColor: "#112b23", strokeOpacity: 0.95, strokeWeight: 2
        }));
      });
      var bd = $("#vs-stage-badge");
      if (bd) bd.textContent = "지적도 · " + (checkedParcels().length > 1 ? checkedParcels().length + "필지 " : "") + (S.addr || "필지 경계");
    });
  }

  /* 우측 줌 도구가 지적도 탭에서는 네이버 지도를 직접 확대·축소·맞춤한다 */
  function mapZoom(delta) {
    if (!MAP.map || !window.naver || !naver.maps) return;
    try { MAP.map.setZoom(clamp(MAP.map.getZoom() + delta, 6, 21)); } catch (e) {}
  }
  function mapFit() {
    if (!MAP.map || !window.naver || !naver.maps) return;
    try {
      var rings = (S.mapRings && S.mapRings.length) ? S.mapRings : [S.ring];
      var bounds = null;
      rings.forEach(function (rg) {
        rg.forEach(function (p) {
          var ll = new naver.maps.LatLng(p[1], p[0]);
          if (!bounds) bounds = new naver.maps.LatLngBounds(ll, ll);
          else bounds.extend(ll);
        });
      });
      if (bounds) {
        MAP.map.fitBounds(bounds, { top: 46, right: 58, bottom: 46, left: 46 });
        if (MAP.map.getZoom() > 19) MAP.map.setZoom(19);
      } else if (S.lat && S.lng) {
        MAP.map.morph(new naver.maps.LatLng(S.lat, S.lng), 18);
      }
    } catch (e) {
      try { if (S.lat && S.lng) MAP.map.morph(new naver.maps.LatLng(S.lat, S.lng), 18); } catch (e2) {}
    }
  }

  /* ---- 3D ---- */
  var T3 = { ready: false, loading: false, queue: false };
  function loadThree(cb) {
    if (window.THREE) { cb(); return; }
    if (T3.loading) { T3.queue = cb; return; }
    T3.loading = true;
    var sc = document.createElement("script");
    sc.src = "https://cdn.jsdelivr.net/npm/three@0.152.2/build/three.min.js";
    sc.onload = function () { T3.loading = false; cb(); if (T3.queue) T3.queue(); };
    sc.onerror = function () {
      T3.loading = false;
      $("#vs-3d").innerHTML = '<div style="padding:24px;color:#cfe6da;font-size:12px">3D 라이브러리를 불러오지 못했습니다. 2D 배치로 확인해 주세요.</div>';
    };
    document.head.appendChild(sc);
  }

  var R3 = { renderer: null, scene: null, camera: null, group: null, theta: Math.PI + 0.55, phi: 1.0, radius: 190, target: [0, 6, 0] };

  function render3D() {
    if (!S.localPoly.length) return;
    loadThree(function () {
      var host = $("#vs-3d");
      var THREE = window.THREE;
      if (!THREE) return;
      var w = host.clientWidth || 600, h = host.clientHeight || 420;
      if (!R3.renderer) {
        R3.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
        R3.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        host.appendChild(R3.renderer.domElement);
        R3.scene = new THREE.Scene();
        R3.scene.background = new THREE.Color(0x0e211b);
        R3.scene.fog = new THREE.Fog(0x0e211b, 260, 620);
        R3.camera = new THREE.PerspectiveCamera(45, w / h, 1, 2000);
        R3.scene.add(new THREE.HemisphereLight(0xdff0e7, 0x14261f, 0.95));
        var dir = new THREE.DirectionalLight(0xffffff, 1.05);
        dir.position.set(120, 180, 90);
        R3.scene.add(dir);
        var grid = new THREE.GridHelper(240, 24, 0x3a6d59, 0x23493b);
        grid.position.y = -0.02;
        grid.material.transparent = true;
        grid.material.opacity = 0.4;
        R3.scene.add(grid);
        R3.group = new THREE.Group();
        R3.scene.add(R3.group);
        bindOrbit(R3.renderer.domElement);
      }
      R3.renderer.setSize(w, h, false);
      R3.camera.aspect = w / h;
      R3.camera.updateProjectionMatrix();
      buildScene(THREE);
      updateCamera();
      R3.renderer.render(R3.scene, R3.camera);
      var badge3 = $("#vs-stage-badge");
      if (badge3) badge3.textContent = profileOf().label + " · 지상 " + S.params.floors + "F · 높이 " + n1(S.M.hTop) + "m";
    });
  }

  function buildScene(THREE) {
    while (R3.group.children.length) {
      var c = R3.group.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) { if (Array.isArray(c.material)) c.material.forEach(function (m) { m.dispose(); }); else c.material.dispose(); }
    }
    var M = S.M, p = S.params;
    var prof3 = profileOf();
    var poly = S.localPoly;
    var c = centroid(poly);
    function v(pt) { return new THREE.Vector3(pt[0] - c[0], 0, pt[1] - c[1]); }
    function shapeOf(pl) {
      var s = new THREE.Shape();
      pl.forEach(function (pt, i) {
        var q = [pt[0] - c[0], pt[1] - c[1]];
        if (i === 0) s.moveTo(q[0], q[1]); else s.lineTo(q[0], q[1]);
      });
      s.closePath();
      return s;
    }
    // 대지
    var siteShape = shapeOf(poly);
    var siteGeo = new THREE.ShapeGeometry(siteShape);
    siteGeo.rotateX(Math.PI / 2);
    var siteMesh = new THREE.Mesh(siteGeo, new THREE.MeshBasicMaterial({ color: 0x24503f, side: THREE.DoubleSide }));
    siteMesh.position.y = 0.06;
    R3.group.add(siteMesh);
    // 대지 경계선 (닫힌 루프)
    var pts = poly.map(function (pt) { return new THREE.Vector3(pt[0] - c[0], 0.55, pt[1] - c[1]); });
    pts.push(pts[0]);
    R3.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x7ec9a2, linewidth: 2 })));

    // 층별 매스
    var y = 0;
    for (var i = 1; i <= p.floors; i++) {
      var fh = i === 1 ? p.f1Height : p.floorHeight;
      var fArea = M.floorAreas[i - 1] || M.foot;
      var fp = (M.floorPolys && M.floorPolys[i - 1]) || scalePoly(poly, Math.sqrt(fArea / Math.max(1, M.A)) * 0.985);
      var geo = new THREE.ExtrudeGeometry(shapeOf(fp), { depth: fh - 0.18, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      var isSel = i === S.floor;
      var em = extMaterial(THREE, isSel, prof3);
      var mat = new THREE.MeshStandardMaterial(em);
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = y + fh;
      R3.group.add(mesh);
      // 층 테두리
      var ring = fp.map(function (pt) { return new THREE.Vector3(pt[0] - c[0], y + fh, pt[1] - c[1]); });
      ring.push(ring[0]);
      R3.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring),
        new THREE.LineBasicMaterial({ color: isSel ? 0xffffff : 0x7ec9a2, transparent: true, opacity: isSel ? 0.95 : 0.55 })));
      y += fh;
    }

    // 코어 — 2D와 같은 회전 사각형을 그대로 압출해 3D에서도 건물 벽면에 밀착시킨다
    var corePoly = M.corePoly || coreRectOf((M.floorPolys && M.floorPolys[0]) || M.footPoly || poly, M.core);
    if (corePoly) {
      var coreTop = y + 1.2;
      var coreGeo = new THREE.ExtrudeGeometry(shapeOf(corePoly), { depth: coreTop, bevelEnabled: false });
      coreGeo.rotateX(Math.PI / 2);
      var coreMesh = new THREE.Mesh(coreGeo, new THREE.MeshStandardMaterial({ color: 0x2f7fd0, roughness: 0.45, metalness: 0.15 }));
      coreMesh.position.y = coreTop;
      R3.group.add(coreMesh);
    }

    // 지하 매스(반투명)
    for (var b2 = 1; b2 <= p.basement; b2++) {
      var bh = b2 === 1 ? p.b1Height : p.b2Height;
      var bp = scalePoly(poly, Math.sqrt((M.bAreas[b2 - 1] || 0) / Math.max(1, M.A)) * 0.985);
      var bg = new THREE.ExtrudeGeometry(shapeOf(bp), { depth: bh - 0.15, bevelEnabled: false });
      bg.rotateX(Math.PI / 2);
      var bm = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0x244a5a, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
      bm.position.y = -((b2 - 1) * 3.6);
      R3.group.add(bm);
    }

    // 주변 도로 표시 (대지 외곽 여유)
    var outer = scalePoly(poly, 1.14);
    var roadPts = outer.map(function (pt) { return new THREE.Vector3(pt[0] - c[0], 0.12, pt[1] - c[1]); });
    roadPts.push(roadPts[0]);
    R3.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(roadPts),
      new THREE.LineBasicMaterial({ color: 0x4f7a68, transparent: true, opacity: 0.6 })));

    var bb = bbox(poly);
    var span = Math.max(bb[2] - bb[0], bb[3] - bb[1]);
    R3.target = [0, Math.min(y * 0.45, 16), 0];
    R3.radius = clamp(Math.max(span * 1.7, y * 2.1, 36), 36, 600);
    R3.panLimit = Math.max(span, 24);
    R3.topLimit = Math.max(y, 10);
    R3.phi = 0.98;
    R3.home = { target: R3.target.slice(), radius: R3.radius, phi: R3.phi, theta: Math.PI + 0.55 };
  }

  function updateCamera() {
    if (!R3.camera) return;
    var r = R3.radius;
    var x = r * Math.sin(R3.phi) * Math.sin(R3.theta);
    var y = r * Math.cos(R3.phi);
    var z = r * Math.sin(R3.phi) * Math.cos(R3.theta);
    R3.camera.position.set(R3.target[0] + x, R3.target[1] + y, R3.target[2] + z);
    R3.camera.lookAt(R3.target[0], R3.target[1], R3.target[2]);
  }

  function zoom3D(f) {
    if (!R3.renderer) return;
    R3.radius = clamp(R3.radius * f, 18, 1200);
    updateCamera();
    R3.renderer.render(R3.scene, R3.camera);
  }
  function reset3D() {
    if (!R3.renderer) return;
    var h = R3.home;
    if (h) { R3.target = h.target.slice(); R3.radius = h.radius; R3.phi = h.phi; R3.theta = h.theta; }
    updateCamera();
    R3.renderer.render(R3.scene, R3.camera);
  }

  /* 3D 조작 — 한 손가락(마우스 왼쪽) 회전, 두 손가락(Shift·오른쪽 버튼) 이동, 휠·핀치 확대.
     터치의 경우 두 손가락의 중점 이동을 카메라 target 패닝으로 직접 계산한다(페이지 스크롤 간섭 없음). */
  function bindOrbit(el) {
    el.style.cursor = "grab";
    el.style.touchAction = "none";
    var pointers = {}, start = null;
    var THREE = window.THREE;
    function ids() { return Object.keys(pointers); }
    function count() { return ids().length; }
    function mid() {
      var k = ids(), a = pointers[k[0]], b = pointers[k[1]];
      return [(a.x + b.x) / 2, (a.y + b.y) / 2];
    }
    function spread() {
      var k = ids(), a = pointers[k[0]], b = pointers[k[1]];
      return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    }
    function render() {
      if (!R3.renderer || !R3.scene) return;
      updateCamera();
      R3.renderer.render(R3.scene, R3.camera);
    }
    function clampTarget() {
      var lim = R3.panLimit || 120, top = R3.topLimit || 40;
      R3.target[0] = clamp(R3.target[0], -lim, lim);
      R3.target[1] = clamp(R3.target[1], 0, top + 10);
      R3.target[2] = clamp(R3.target[2], -lim, lim);
    }
    // 화면 이동량(px) → 카메라 기준 target 이동(끌은 지점이 손가락을 따라오게)
    function panBy(dxPx, dyPx) {
      if (!R3.camera || !THREE) return;
      var m = R3.camera.matrixWorld.elements;
      var k = R3.radius * 0.0018;
      R3.target[0] += (-dxPx * m[0] + dyPx * m[4]) * k;
      R3.target[1] += (-dxPx * m[1] + dyPx * m[5]) * k;
      R3.target[2] += (-dxPx * m[2] + dyPx * m[6]) * k;
      clampTarget();
    }
    function startRotate(x, y) {
      start = { mode: "rotate", x: x, y: y, theta: R3.theta, phi: R3.phi };
    }
    function startPinch() {
      start = { mode: "pinch", dist: spread(), mid: mid() };
    }
    el.addEventListener("pointerdown", function (e) {
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
      if (count() === 1) {
        var isPan = e.button === 2 || e.button === 1 || e.shiftKey;
        if (isPan) start = { mode: "pan", x: e.clientX, y: e.clientY };
        else startRotate(e.clientX, e.clientY);
        el.style.cursor = "grabbing";
      } else if (count() === 2) {
        startPinch();
      }
      e.preventDefault();
    });
    el.addEventListener("pointermove", function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (!start) return;
      if (count() >= 2) {
        if (start.mode !== "pinch") startPinch();
        var d = spread(), mi = mid();
        if (start.dist > 0) R3.radius = clamp(R3.radius * (start.dist / d), 18, 1200);
        panBy(mi[0] - start.mid[0], mi[1] - start.mid[1]);
        start.dist = d; start.mid = mi;
        e.preventDefault();
        render();
        return;
      }
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (start.mode === "pan") {
        panBy(dx, dy);
        start.x = e.clientX; start.y = e.clientY;
      } else {
        R3.theta = start.theta - dx * 0.008;
        R3.phi = clamp(start.phi - dy * 0.006, 0.18, 1.48);
        start.x = e.clientX; start.y = e.clientY;
        start.theta = R3.theta; start.phi = R3.phi;
      }
      e.preventDefault();
      render();
    });
    function release(e) {
      if (pointers[e.pointerId]) delete pointers[e.pointerId];
      var n = count();
      if (n === 1) {
        var k = ids()[0];
        startRotate(pointers[k].x, pointers[k].y);   // 남은 손가락으로 계속 조작
      } else if (n === 0) {
        start = null;
        el.style.cursor = "grab";
      } else {
        startPinch();
      }
    }
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", function (e) { if (!el.hasPointerCapture || !el.hasPointerCapture(e.pointerId)) release(e); });
    el.addEventListener("wheel", function (e) {
      e.preventDefault();
      if (e.shiftKey) panBy(-e.deltaY * 1.2, 0);
      else R3.radius = clamp(R3.radius * (1 + Math.sign(e.deltaY) * 0.09), 18, 1200);
      render();
    }, { passive: false });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    el.addEventListener("dblclick", function () { R3.target = [0, (R3.topLimit || 20) * 0.45, 0]; R3.phi = 0.98; render(); });
  }

  /* ---------------- 면적표 ---------------- */
  function renderAreaTable() {
    var M = S.M, box = $("#vs-area-table");
    if (!M || !S.ready) return;
    var p = S.params;
    var rows = [];
    for (var f = p.floors; f >= 1; f--) {
      var area = M.floorAreas[f - 1];
      var hAt = p.f1Height + (f - 1) * p.floorHeight;
      rows.push('<tr><td>' + f + 'F</td><td class="lbl" style="text-align:left">' + esc(S.params.uses[f - 1] || "-") + '</td>' +
        '<td>' + n1(hAt) + 'm</td><td>' + n0(Math.max(0, area - M.core)) + '</td><td>' + n0(M.core) + '</td>' +
        '<td>0</td><td>' + n0(area) + '</td></tr>');
    }
    for (var b = 1; b <= p.basement; b++) {
      var barea = M.bAreas[b - 1];
      var bcore = Math.round(M.core * 0.6);
      var park = Math.max(0, barea - bcore - (b === 1 ? barea * 0.06 : 0));
      var bDepth = p.b1Height + (b - 1) * p.b2Height;   // 지표면 기준 누적 깊이
      rows.push('<tr><td>B' + b + '</td><td class="lbl" style="text-align:left">' + (b === 1 ? (profileOf().dwellLabel === "공동주택" ? "부대시설 + 주차" : "근생·업무 + 주차") : "주차장") + '</td>' +
        '<td>-' + n1(bDepth) + 'm</td><td>' + n0(Math.max(0, barea - bcore - park)) + '</td>' +
        '<td>' + n0(bcore) + '</td><td>' + n0(park) + '</td><td>' + n0(barea) + '</td></tr>');
    }
    box.innerHTML =
      '<table class="vs-table"><thead><tr><th>층</th><th>계획 용도</th><th>높이</th><th>전용(추정)</th><th>층공용</th><th>주차·설비</th><th>층전체</th></tr></thead>' +
      '<tbody>' + rows.join("") +
      '<tr class="sum"><td>지상 소계</td><td></td><td></td><td>' + n0(M.netGround) + '</td><td>' + n0(M.coreTotal) + '</td><td>0</td><td>' + n0(M.farArea) + '</td></tr>' +
      '<tr class="sum"><td>지하 소계</td><td></td><td></td><td>-</td><td>-</td><td>' + n0(M.bTotal) + '</td><td>' + n0(M.bTotal) + '</td></tr>' +
      '<tr class="total"><td>전체 합계</td><td></td><td></td><td>' + n0(M.netGround) + '</td><td>' + n0(M.coreTotal) + '</td><td>' + n0(M.bTotal) + '</td><td>' + n0(M.total) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="vs-note">면적은 ㎡ 기준입니다. 전용(추정) + 층공용(코어) = 지상 층전체 · 지하는 주차·설비 면적으로 구분했습니다. 높이의 지상 값은 지표면 기준 누적 높이, 지하 값(B1 -4.0m, B2 -7.6m 등)은 지표면 기준 누적 깊이입니다.</p>';
    $("#vs-area-sum").textContent = "지상 " + n0(pyeong(M.farArea)) + "평 · 지하 " + n0(pyeong(M.bTotal)) + "평 · 합계 " + n0(pyeong(M.total)) + "평";
  }

  /* ---------------- 사업수지 ---------------- */
  function bizCalc() {
    var M = S.M, p = S.params.biz;
    if (!M) return null;
    var groundP = pyeong(M.farArea);
    var underP = pyeong(M.bTotal) * 0.85;   // 지하 굴착 환산(층고 4m 기준 근사)
    var totalP = groundP + underP;
    var buildCost = totalP * (p.unit || 0);   // 만원
    var buy = (p.buy || 0) * 10000;           // 억원→만원
    var taxBuy = p.useTaxBuy ? buy * (p.taxBuy / 100) : 0;
    var broker = p.useBroker ? buy * (p.broker / 100) : 0;
    var newTax = p.useTaxNew ? (buildCost + (p.lift || 0) * 10000) * (p.taxNew / 100) : 0;
    var reserve = buildCost * (p.reserve / 100);
    var lift = (p.lift || 0) * 10000;
    var loan = (p.loan || 0) * 10000;
    var interest = loan * (p.rate / 100) * ((p.months || 0) / 12);
    var total = buy + taxBuy + broker + buildCost + lift + newTax + reserve + interest;
    var self = total - loan;
    var sell = (p.sell || 0) * 10000;
    var sellCost = sell * (p.sellCost / 100);
    var hasBuy = buy > 0;
    // 매입가가 없으면 사업이익·수익률을 산정하지 않는다 (총투자만으로 계산하면 의미 없는 수익률이 나옴)
    var profit = (sell > 0 && hasBuy) ? sell - sellCost - total : null;
    var roi = (profit != null && total > 0) ? profit / total * 100 : null;
    var roe = (profit != null && self > 0) ? profit / self * 100 : null;
    var bep = total / (1 - (p.sellCost || 0) / 100);
    return {
      hasBuy: hasBuy,
      groundP: groundP, underP: underP, totalP: totalP, buildCost: buildCost,
      buy: buy, taxBuy: taxBuy, broker: broker, newTax: newTax, reserve: reserve,
      lift: lift, loan: loan, interest: interest, total: total, self: self,
      sell: sell, sellCost: sellCost, profit: profit, roi: roi, roe: roe, bep: bep,
      unit: p.unit || 0, taxBuyRate: p.taxBuy, brokerRate: p.broker, taxNewRate: p.taxNew
    };
  }

  function renderBiz() {
    var B = bizCalc();
    if (!B) return;
    var M = S.M;
    var kp = $("#vs-biz-kpis");
    kp.innerHTML =
      '<div class="vs-biz-kpi"><span>총사업비</span><strong>' + eok(B.total) + '</strong></div>' +
      '<div class="vs-biz-kpi"><span>필요 자기자금</span><strong>' + eok(B.self) + '</strong></div>' +
      '<div class="vs-biz-kpi dark ' + (B.profit != null && B.profit < 0 ? "neg" : "") + '"><span>예상 사업이익</span><strong>' +
        (B.profit == null ? "—" : eok(B.profit)) + '</strong></div>' +
      (B.hasBuy ? '' : '<div style="grid-column:1/-1;font-size:11px;font-weight:700;color:#7a4d00;background:#fdf1d8;border:1px solid #eddcb0;border-radius:8px;padding:6px 9px;line-height:1.45">매입가(억원)를 입력하면 사업이익·수익률이 계산됩니다.</div>');

    var rows = [
      ["대상지 매입", "토지·건물 매입", B.buy || null, B.buy ? "직접 입력" : "미입력"],
      ["", "매입 취득세 등", B.taxBuy || null, B.buy ? "매입가 × " + B.taxBuyRate + "%" : "-"],
      ["", "매입 중개·법무", B.broker || null, B.buy ? "매입가 × " + B.brokerRate + "%" : "-"],
      ["건축비용", "건축공사비", B.buildCost, n0(B.totalP) + "평 × " + n0(B.unit) + "만원"],
      ["", "주차설비(리프트)", B.lift || null, "-"],
      ["", "신축 원시취득세 등", B.newTax, "(공사비+설비) × " + B.taxNewRate + "%"],
      ["", "공사 예비비", B.reserve, "공사비 × " + S.params.biz.reserve + "%"],
      ["금융", "대출 이자", B.interest || null, B.loan ? eok(B.loan) + " × " + S.params.biz.rate + "% × " + (S.params.biz.months / 12).toFixed(1) + "년" : "무차입"],
      ["총사업비", "총사업비", B.total, "비용 합계"],
      ["매각", "예상 매각대금", B.sell || null, B.sell ? (S.params.biz.sellAuto ? "용도 기준 자동" : "직접 입력") : "미입력"],
      ["", "매각 비용", B.sellCost || null, B.sell ? "매각가 × " + S.params.biz.sellCost + "%" : "-"],
      ["손익", "예상 사업이익", B.profit, "세전"]
    ];
    $("#vs-biz-table").innerHTML =
      '<table class="vs-table" style="min-width:0"><thead><tr><th>구분</th><th>항목</th><th>금액</th><th>산출 근거</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="lbl">' + (r[0] || "") + '</td><td class="lbl" style="color:var(--ink)">' + r[1] + '</td><td>' +
          (r[2] == null ? "—" : eok(r[2])) + '</td><td class="lbl">' + esc(r[3]) + '</td></tr>';
      }).join("") +
      '</tbody></table>' +
      '<div class="vs-def" style="margin-top:6px"><dt>손익분기 매각가</dt><dd>' + eok(B.bep) + '</dd></div>' +
      '<div class="vs-def"><dt>총투자 대비 수익률</dt><dd>' + (B.roi == null ? (B.hasBuy ? "—" : "매입가 입력 필요") : n1(B.roi) + "%") + '</dd></div>' +
      '<div class="vs-def"><dt>자기자본 수익률</dt><dd>' + (B.roe == null ? (B.hasBuy ? "—" : "매입가 입력 필요") : n1(B.roe) + "%") + '</dd></div>';

    $("#vs-biz-note").textContent = "공사비 산정 " + n0(B.totalP) + "평 (지상 " + n0(B.groundP) + "평 " + n0(M.farArea) +
      "㎡ / 지하 굴착 환산 " + n0(B.underP) + "평). 매입가·매각가는 억원 단위 입력이며, 부가세·소득·법인세는 반영하지 않았습니다.";
  }

  function bindBiz() {
    var ids = ["buy", "unit", "sell", "loan", "rate", "months"];
    ids.forEach(function (k) {
      var el = $("#biz-" + k);
      if (!el) return;
      el.addEventListener("input", function () {
        S.params.biz[k] = parseFloat(el.value) || 0;
        if (k === "sell") S.params.biz.sellAuto = false;
        renderBiz();
      });
    });
    var map = { "biz-tax-buy": "taxBuy", "biz-rate-broker": "broker", "biz-tax-new": "taxNew", "biz-reserve": "reserve", "biz-sellcost": "sellCost", "biz-lift": "lift" };
    Object.keys(map).forEach(function (id) {
      var el = $("#" + id);
      if (!el) return;
      el.addEventListener("input", function () {
        S.params.biz[map[id]] = parseFloat(el.value) || 0;
        renderBiz();
      });
    });
    var chk = { "biz-vat": "useTaxBuy", "biz-fee": "useTaxNew", "biz-broker": "useBroker" };
    Object.keys(chk).forEach(function (id) {
      var el = $("#" + id);
      if (!el) return;
      el.addEventListener("change", function () {
        S.params.biz[chk[id]] = el.checked;
        renderBiz();
      });
    });
  }

  /* ---------------- 검토 이력 ---------------- */
  function loadHist() {
    try { return JSON.parse(localStorage.getItem(LS_HIST) || "[]") || []; } catch (e) { return []; }
  }
  function saveHist(list) {
    try { localStorage.setItem(LS_HIST, JSON.stringify(list.slice(0, 30))); } catch (e) {}
  }
  function renderHistory() {
    var box = $("#vs-history");
    if (!box) return;
    var list = loadHist();
    if (!list.length) {
      box.innerHTML = '<div class="vs-empty">저장된 검토안이 없습니다. 상단 [검토안 저장]으로 현재 조건을 남길 수 있습니다.</div>';
      return;
    }
    box.innerHTML = list.map(function (h, i) {
      return '<div class="vs-hist-row"><div style="min-width:0"><b>' + esc(h.addr || "-") + '</b>' +
        '<small>' + esc(h.when) + ' · 지상 ' + h.floors + 'F · ' + n2(h.far) + '% · ' + n0(pyeong(h.la)) + '평</small></div>' +
        '<div class="vs-hist-act"><button type="button" data-hload="' + i + '">불러오기</button>' +
        '<button type="button" data-hdel="' + i + '">삭제</button></div></div>';
    }).join("");
    $$("[data-hload]", box).forEach(function (b) {
      b.addEventListener("click", function () { loadHistAt(parseInt(b.getAttribute("data-hload"), 10)); });
    });
    $$("[data-hdel]", box).forEach(function (b) {
      b.addEventListener("click", function () {
        var list2 = loadHist();
        list2.splice(parseInt(b.getAttribute("data-hdel"), 10), 1);
        saveHist(list2);
        renderHistory();
      });
    });
  }
  function loadHistAt(i) {
    var h = loadHist()[i];
    if (!h) return;
    if (h.params) {
      S.params = JSON.parse(JSON.stringify(h.params));
      if (!S.params.biz) S.params.biz = defaultParams().biz;
      if (S.params.mainUse) S.mainUse = S.params.mainUse;
      S.applied = JSON.parse(JSON.stringify(S.params));
      if (h.addr && h.addr !== S.addr) {
        loadParcel(h.addr, h.lat, h.lng);
        return;
      }
      renderControls();
      renderAll(true);
      setStatus("저장된 검토안을 불러왔습니다. (" + h.when + ")", "ok");
    }
  }

  /* ---------------- 인쇄 요약 ---------------- */
  function renderPrintSummary() {
    var M = S.M;
    var box = $("#vs-print-summary");
    if (!M || !box) return;
    var B = bizCalc();
    var areaTbl = $("#vs-area-table") ? $("#vs-area-table").querySelector("table") : null;
    var bizTbl = $("#vs-biz-table") ? $("#vs-biz-table").querySelector("table") : null;
    var svgEl = $("#vs-svg");
    var planHtml = "";
    if (svgEl) {
      var clone = svgEl.cloneNode(true);
      // 복제본이 id를 그대로 가지면 #vs-svg 조회가 인쇄용 복제본을 먼저 잡아
      // 탭 전환(숨김)·도면 갱신이 엉뚱한 요소에 적용된다.
      clone.removeAttribute("id");
      clone.removeAttribute("style");
      clone.setAttribute("width", "100%");
      clone.removeAttribute("height");
      clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
      clone.style.maxHeight = "88mm";
      planHtml = '<div class="vs-print-plan">' + clone.outerHTML + '</div>';
    }
    var bizKpis = B ? [[ "총사업비", eok(B.total) ], [ "필요 자기자금", eok(B.self) ], [ "예상 사업이익", B.profit == null ? "미산정" : eok(B.profit) ]] : [];
    box.innerHTML =
      '<div class="vs-print-head">' +
        '<div class="vs-print-brand"><img src="assets/review-icon.svg" alt="" /> <b>RE<span>view</span></b> <em>알이뷰</em></div>' +
        '<h2>규모검토 요약</h2>' +
        '<p class="vs-print-sub">' + esc(S.addr) + ' · ' + new Date().toLocaleDateString("ko-KR") + '</p>' +
      '</div>' +
      '<table class="vs-table vs-print-tbl"><tbody>' +
      [[ "대지면적", m2p(M.A)], [ "용도지역", S.districts.map(function (d) { return d.name + " " + n0(pyeong(d.area)) + "평"; }).join(" / ")],
       [ "계획 용도", profileOf().label + " (" + esc(basisLabel()) + " 기준)"],
       [ "건축면적", m2p(M.foot)], [ "연면적", m2p(M.total)], [ "용적률", n2(M.far) + "% (상한 " + n2(M.farLimit) + "%)"],
       [ "건폐율", n2(M.bcr) + "% (상한 " + n2(M.bcrLimit) + "%)"], [ "규모", "지상 " + S.params.floors + "층 / 지하 " + S.params.basement + "층"],
       [ "높이", n1(M.hTop) + "m"], [ "주차", "계획 " + M.planTotal + "대 / 필요 " + M.need + "대"],
       [ "총사업비", eok(B.total)], [ "예상 사업이익", B.profit == null ? "미산정" : eok(B.profit)]]
      .map(function (r) { return '<tr><th style="text-align:left;width:120px">' + r[0] + '</th><td style="text-align:left">' + r[1] + '</td></tr>'; }).join("") +
      '</tbody></table>' +
      (planHtml
        ? '<div class="vs-print-sec"><h3>2D 배치도</h3>' + planHtml +
          '<p class="vs-print-note">대지 경계·건축 바닥·코어 위치를 1층 기준으로 표시했습니다.</p></div>'
        : '') +
      (areaTbl
        ? '<div class="vs-print-sec vs-print-break"><h3>층별 면적표</h3><div class="vs-print-tbl-wrap">' + areaTbl.outerHTML +
          '<p class="vs-print-note">면적은 ㎡ 기준입니다. 전용 + 층공용 + 주차·설비 = 층전체.</p></div></div>'
        : '') +
      (bizTbl
        ? '<div class="vs-print-sec"><h3>간단 사업수지</h3>' +
          '<div class="vs-print-kpis">' + bizKpis.map(function (k) { return '<div><span>' + k[0] + '</span><b>' + k[1] + '</b></div>'; }).join("") + '</div>' +
          '<div class="vs-print-tbl-wrap">' + bizTbl.outerHTML + '</div>' +
          (B ? '<p class="vs-print-note">손익분기 매각가 ' + eok(B.bep) + ' · 총투자 대비 수익률 ' + (B.roi == null ? "미산정" : n1(B.roi) + "%") + ' · 자기자본 수익률 ' + (B.roe == null ? "미산정" : n1(B.roe) + "%") + '</p>' : '') +
          '</div>'
        : '') +
      '<p class="vs-print-note" style="margin-top:8px">본 검토는 공개 데이터와 입력 조건에 따른 개략 검토이며, 인허가 가능성·설계 적정성을 확정하지 않습니다. · 알이뷰 REview</p>';
  }

  /* ---------------- 이벤트 ---------------- */
  function bindStatic() {
    var mub = $("#vs-mainuse");
    if (mub) mub.addEventListener("change", function () {
      if (!S.ready) { mub.value = S.mainUse; return; }
      applyProfile(mub.value);
      S.floor = 1;
      renderControls();
      renderAll(true);
      setStatus(profileOf().label + " 기준으로 층고·코어율·매스·주차·단가를 바꿨습니다. 지상 " + S.params.floors + "층 · 용적률 상한 " + n2(S.params.farLimit) + "%", "ok");
    });
    $("#vs-search-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = $("#vs-search-input").value.trim();
      if (!v) return;
      S.floor = 1;
      loadParcel(v, 0, 0);
    });
    $$("#vs-examples [data-addr]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("#vs-search-input").value = b.getAttribute("data-addr");
        S.floor = 1;
        loadParcel(b.getAttribute("data-addr"), 0, 0);
      });
    });
    $$(".vs-tabs").forEach(function (bar) {
      bar.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-tab]");
        if (!btn) return;
        var name = btn.getAttribute("data-tab");
        $$("button", bar).forEach(function (x) { x.classList.toggle("on", x === btn); });
        var scope = bar.parentNode;
        $$(".vs-panel", scope).forEach(function (p) { p.classList.toggle("on", p.getAttribute("data-panel") === name); });
        if (bar.getAttribute("data-tabs") === "sim" && S.ready) renderControls();
      });
    });
    $$("#vs-views button").forEach(function (b) {
      b.addEventListener("click", function () { setView(b.getAttribute("data-view")); });
    });
    $("#vs-floor").addEventListener("input", function () {
      S.floor = parseInt(this.value, 10) || 1;
      $("#vs-floor-lbl").textContent = S.floor + "F";
      if (S.view === "3d") {
        if (window.THREE && R3.renderer && R3.group) {
          buildScene(window.THREE);
          updateCamera();
          R3.renderer.render(R3.scene, R3.camera);
        }
      } else renderSvg();
    });
    $("#vs-zoom-in").addEventListener("click", function () {
      if (S.view === "map") { mapZoom(1); return; }
      if (S.view === "3d") zoom3D(1 / 1.2); else { S.zoom = clamp(S.zoom * 1.25, 0.3, 6); renderSvg(); }
    });
    $("#vs-zoom-out").addEventListener("click", function () {
      if (S.view === "map") { mapZoom(-1); return; }
      if (S.view === "3d") zoom3D(1.2); else { S.zoom = clamp(S.zoom / 1.25, 0.3, 6); renderSvg(); }
    });
    $("#vs-zoom-fit").addEventListener("click", function () {
      if (S.view === "map") { mapFit(); return; }
      if (S.view === "3d") reset3D(); else { S.zoom = 1; S.panX = 0; S.panY = 0; renderSvg(); }
    });
    $("#vs-print").addEventListener("click", function () { window.print(); });
    $("#vs-save").addEventListener("click", function () { saveStudy(); });
    var resetBtn = $("#vs-reset");
    if (resetBtn) resetBtn.addEventListener("click", function () { resetFirstProposal(); });
    var revertBtn = $("#vs-revert");
    if (revertBtn) revertBtn.addEventListener("click", function () {
      if (!S.ready) return;
      if (!S.applied) { setStatus("되돌릴 적용본이 없습니다.", "err"); return; }
      S.params = JSON.parse(JSON.stringify(S.applied));
      S.mainUse = S.params.mainUse || "mixed";
      S.floor = Math.min(S.floor, S.params.floors) || 1;
      renderControls();
      renderAll(true);
      setStatus("적용 전 조건으로 되돌렸습니다.", "ok");
    });
    $("#vs-apply").addEventListener("click", function () {
      if (!S.ready) return;
      S.floor = Math.min(S.floor, S.params.floors);
      S.applied = JSON.parse(JSON.stringify(S.params));
      renderAll(true);
      setStatus("조건을 적용했습니다. 지상 " + S.params.floors + "층 · 용적률 " + n2(S.M.far) + "%", "ok");
    });
    bindBiz();
    var loadTop = $("#vs-load-top");
    if (loadTop) loadTop.addEventListener("click", function () { openLoadModal(); });

    // 하단 도구 바 (저장·불러오기·PDF·브리핑 영상·토지·3D·조건·면적표·수지표)
    $$("#vs-bottombar button").forEach(function (b) {
      b.onclick = function () {
        var act = b.getAttribute("data-act");
        $$("#vs-bottombar button").forEach(function (x) { x.classList.toggle("on", x === b); });
        if (act === "save") { saveStudy(); }
        else if (act === "load") { openLoadModal(); }
        else if (act === "pdf") { window.print(); }
        else if (act === "brief") { openBriefModal(); }
        else if (act === "land") {
          var bar = $('.vs-tabs[data-tabs="land"]');
          if (bar) { var btn = bar.querySelector('button[data-tab="land"]'); if (btn) btn.click(); }
          var card = $("#vs-panel-land");
          if (card && card.closest) card.closest(".vs-card").scrollIntoView({ behavior: "smooth", block: "start" });
        }
        else if (act === "3d") { setView("3d"); var st = $("#vs-stage"); if (st) st.scrollIntoView({ behavior: "smooth", block: "center" }); }
        else if (act === "cond") { scrollToPanel("scale"); }
        else if (act === "area") { var a = $("#vs-area-card"); if (a) a.scrollIntoView({ behavior: "smooth", block: "start" }); }
        else if (act === "biz") { var z = $("#vs-biz-card"); if (z) z.scrollIntoView({ behavior: "smooth", block: "start" }); }
        setTimeout(function () { $$("#vs-bottombar button").forEach(function (x) { x.classList.remove("on"); }); }, 900);
      };
    });

    // 지도 클릭으로 필지 선택
    window.addEventListener("resize", function () {
      if (S.view === "3d" && R3.renderer) {
        var host = $("#vs-3d");
        R3.renderer.setSize(host.clientWidth, host.clientHeight, false);
        R3.camera.aspect = host.clientWidth / host.clientHeight;
        R3.camera.updateProjectionMatrix();
        R3.renderer.render(R3.scene, R3.camera);
      }
      if (S.view === "plan" || S.view === "parking") renderSvg();
    });
  }

  /* ================= 모달 · 저장/불러오기 ================= */
  function modal(html, cls) {
    var back = document.createElement("div");
    back.className = "vs-modal-back";
    back.innerHTML = '<div class="vs-modal ' + (cls || "") + '">' + html + '</div>';
    document.body.appendChild(back);
    function close() { back.remove(); document.body.style.overflow = ""; }
    document.body.style.overflow = "hidden";
    back.addEventListener("click", function (e) {
      if (e.target === back || (e.target.closest && e.target.closest("[data-close]"))) close();
    });
    return { el: back, body: back.querySelector(".vs-modal"), close: close };
  }

  function openPromptModal(title, placeholder, cb) {
    var m = modal(
      '<div class="vs-modal-head"><h3>' + esc(title) + '</h3><button type="button" class="vs-modal-x" data-close>닫기 ✕</button></div>' +
      '<input id="vs-prompt-input" class="vs-bigsel" style="margin-top:10px" placeholder="' + esc(placeholder) + '" autocomplete="off" />' +
      '<div class="vs-row" style="margin-top:10px"><button type="button" class="dc-btn" data-close>취소</button>' +
      '<button type="button" class="dc-btn dc-btn-navy" id="vs-prompt-ok">확인</button></div>'
    );
    var inp = m.el.querySelector("#vs-prompt-input");
    setTimeout(function () { inp.focus(); }, 60);
    function ok() { var v = (inp.value || "").trim(); if (!v) { inp.focus(); return; } m.close(); cb(v); }
    m.el.querySelector("#vs-prompt-ok").onclick = ok;
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") ok(); });
  }

  function saveStudy() {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    var list = loadHist();
    var now = new Date();
    list.unshift({
      addr: S.addr, lat: S.lat, lng: S.lng, la: S.la,
      floors: S.params.floors, far: S.M.far, when:
        now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0") +
        " " + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"),
      params: JSON.parse(JSON.stringify(S.params))
    });
    saveHist(list);
    renderHistory();
    setStatus("검토안을 저장했습니다. (" + list.length + "건)", "ok");
  }

  function openLoadModal() {
    var list = loadHist();
    var rows = list.length
      ? list.map(function (h, i) {
        return '<div class="vs-load-row"><div style="min-width:0"><b>' + esc(h.addr || "-") + '</b>' +
          '<small>' + esc(h.when) + ' · 지상 ' + h.floors + 'F · ' + n2(h.far) + '% · ' + n0(pyeong(h.la)) + '평</small></div>' +
          '<div class="vs-load-act"><button type="button" class="dc-btn" data-load="' + i + '">불러오기</button>' +
          '<button type="button" class="dc-btn" data-del="' + i + '">삭제</button></div></div>';
      }).join("")
      : '<div class="vs-empty">저장된 검토안이 없습니다. 아래 [현재 검토안 저장]으로 남길 수 있습니다.</div>';
    var m = modal(
      '<div class="vs-modal-head"><h3>검토안 불러오기</h3><button type="button" class="vs-modal-x" data-close>닫기 ✕</button></div>' +
      '<div class="vs-modal-list">' + rows + '</div>' +
      '<div class="vs-row" style="margin-top:10px"><button type="button" class="dc-btn dc-btn-navy" id="vs-load-save" style="width:100%;height:36px">현재 검토안 저장</button></div>'
    );
    m.body.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.id === "vs-load-save") { saveStudy(); m.close(); return; }
      var li = b.getAttribute("data-load");
      if (li != null) { m.close(); loadHistAt(parseInt(li, 10)); return; }
      var di = b.getAttribute("data-del");
      if (di != null) {
        var l2 = loadHist(); l2.splice(parseInt(di, 10), 1); saveHist(l2); m.close(); openLoadModal();
      }
    });
  }

  /* ================= AI 외관 ================= */
  var LS_OPENAI = "dc_openai_key_v1";
  var LS_EXTFREE = "dc_ext_free_ts_v1";
  var EXT_FREE_GAP = 45; /* 무료 AI(Pollinations) 최소 생성 간격(초) */
  var EXT_MATERIALS = ["석재", "벽돌", "금속 패널", "유리·금속 프레임", "커튼월", "노출콘크리트"];
  var EXT_COLORS = ["짙은 색감", "밝은 색감", "따뜻한 색감", "차가운 색감", "중성 톤"];
  var EXT_STYLE = {
    "석재": { c: 0xd8d3c8, r: 0.82, m: 0.02 },
    "벽돌": { c: 0xb06a4e, r: 0.94, m: 0.0 },
    "금속 패널": { c: 0x9aa6ad, r: 0.34, m: 0.72 },
    "유리·금속 프레임": { c: 0x8fb7c9, r: 0.22, m: 0.34 },
    "커튼월": { c: 0x7fa6bd, r: 0.12, m: 0.46 },
    "노출콘크리트": { c: 0xb9b7b0, r: 0.9, m: 0.0 }
  };
  var EXT_TONE = {
    "짙은 색감": [0.72, 0.72, 0.74],
    "밝은 색감": [1.16, 1.15, 1.12],
    "따뜻한 색감": [1.08, 0.99, 0.9],
    "차가운 색감": [0.92, 0.99, 1.1],
    "중성 톤": [1, 1, 1]
  };
  var EXT = { busy: false, lastUrl: "", tick: null };

  function getOpenAIKey() {
    try { return (localStorage.getItem(LS_OPENAI) || "").trim(); } catch (e) { return ""; }
  }
  function setOpenAIKey(k) { try { localStorage.setItem(LS_OPENAI, (k || "").trim()); } catch (e) {} }

  /* 무료 AI 생성 간격(45초) 추적 */
  function freeWaitLeft() {
    var t = 0;
    try { t = parseInt(localStorage.getItem(LS_EXTFREE) || "0", 10) || 0; } catch (e) {}
    if (!t) return 0;
    return Math.max(0, EXT_FREE_GAP - Math.floor((Date.now() - t) / 1000));
  }
  function freeMarkUsed() { try { localStorage.setItem(LS_EXTFREE, String(Date.now())); } catch (e) {} }

  function refreshGenBtn() {
    var btn = $("#vs-ext-gen");
    if (!btn) return;
    var hasKey = !!getOpenAIKey();
    var w = hasKey ? 0 : freeWaitLeft();
    if (EXT.busy) { btn.disabled = true; btn.textContent = "AI 외관 생성 중…"; }
    else if (w > 0) { btn.disabled = true; btn.textContent = "AI 외관 생성 · " + w + "초 후 가능"; }
    else { btn.disabled = false; btn.textContent = "AI 외관 생성 · 1장"; }
  }
  function startGenTick() {
    if (EXT.tick) return;
    EXT.tick = setInterval(function () {
      var btn = $("#vs-ext-gen");
      if (!btn) { clearInterval(EXT.tick); EXT.tick = null; return; }
      refreshGenBtn();
    }, 1000);
  }

  function extMaterial(THREE, isSel, prof3) {
    var st = EXT_STYLE[(S.ext && S.ext.mat) || "석재"] || EXT_STYLE["석재"];
    var tone = EXT_TONE[(S.ext && S.ext.color) || "짙은 색감"] || [1, 1, 1];
    var c = new THREE.Color(st.c);
    c.r = Math.min(1, c.r * tone[0]); c.g = Math.min(1, c.g * tone[1]); c.b = Math.min(1, c.b * tone[2]);
    if (isSel) c.lerp(new THREE.Color(0xffffff), 0.22);
    return {
      color: c, transparent: true, opacity: isSel ? 0.97 : 0.62,
      roughness: st.r, metalness: st.m, side: THREE.DoubleSide
    };
  }

  function extPrompt() {
    var M = S.M, p = S.params;
    var matEn = {
      "석재": "large cut stone (limestone) panels with punched window openings",
      "벽돌": "brick masonry with punched window openings",
      "금속 패널": "anodized metal panels with vertical joints",
      "유리·금속 프레임": "glass windows with slim dark metal frames",
      "커튼월": "a full glass curtain wall with slim mullions",
      "노출콘크리트": "exposed board-formed concrete"
    }[(S.ext && S.ext.mat) || "석재"] || "cut stone panels";
    var toneEn = { "짙은 색감": "deep dark tones", "밝은 색감": "light bright tones", "따뜻한 색감": "warm beige tones", "차가운 색감": "cool grey-blue tones", "중성 톤": "neutral grey tones" }[(S.ext && S.ext.color) || "짙은 색감"] || "neutral tones";
    return "Photorealistic architectural exterior rendering of a newly built " + p.floors +
      "-storey commercial building, " + Math.round(M.hTop) + " m tall, " + Math.round(M.far) +
      "% FAR, on a " + Math.round(pyeong(M.A)) + " pyeong urban site in Seoul, South Korea. " +
      "The facade is " + matEn + ", in " + toneEn +
      ", large ground-floor glazing with recessed entrance, slim rooftop parapet, clean facade grid, " +
      "neighboring low-rise buildings and street trees, parked cars and a few pedestrians at street level, " +
      "clear daylight with soft shadows, three-quarter eye-level view, 35mm lens, high detail, " +
      "architectural photography, no text, no watermark, no logo, no bird's-eye view.";
  }

  function drawMassFallback(size) {
    var S0 = size || 1024;
    var cv = document.createElement("canvas");
    cv.width = S0; cv.height = S0;
    var g = cv.getContext("2d");
    var bg = g.createLinearGradient(0, 0, 0, S0);
    bg.addColorStop(0, "#0e211b"); bg.addColorStop(1, "#16352a");
    g.fillStyle = bg; g.fillRect(0, 0, S0, S0);
    if (!S.localPoly || !S.localPoly.length) return cv.toDataURL("image/png");
    var b = bbox(S.localPoly);
    var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    var span = Math.max(b[2] - b[0], b[3] - b[1], 1);
    var k = S0 * 0.6 / span;
    function iso(p, z) { return [S0 / 2 + (p[0] - cx - (p[1] - cy)) * k * 0.7, S0 * 0.72 + (p[0] - cx + (p[1] - cy)) * k * 0.35 - (z || 0) * k]; }
    var floors = S.params.floors, fh = S.params.f1Height, fhh = S.params.floorHeight;
    var st = EXT_STYLE[(S.ext && S.ext.mat) || "석재"];
    for (var f = 1; f <= floors; f++) {
      var z0 = (f === 1 ? 0 : fh + (f - 2) * fhh);
      var z1 = z0 + (f === 1 ? fh : fhh) * 0.92;
      var ring = S.localPoly.map(function (p) { return [p[0] * 0.94, p[1] * 0.94]; });
      var top = ring.map(function (p) { return iso(p, z1); });
      var bot = ring.map(function (p) { return iso(p, z0); });
      g.beginPath();
      g.moveTo(bot[0][0], bot[0][1]);
      for (var i = 1; i < bot.length; i++) g.lineTo(bot[i][0], bot[i][1]);
      g.lineTo(top[top.length - 1][0], top[top.length - 1][1]);
      for (var j = top.length - 2; j >= 0; j--) g.lineTo(top[j][0], top[j][1]);
      g.closePath();
      var shade = 0.55 + 0.4 * (f / floors);
      g.fillStyle = "rgba(" + Math.round(((st.c >> 16) & 255) * shade) + "," + Math.round(((st.c >> 8) & 255) * shade) + "," + Math.round((st.c & 255) * shade) + ",0.95)";
      g.fill();
      g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 2; g.stroke();
    }
    g.fillStyle = "#dff0e7"; g.font = "600 " + Math.round(S0 * 0.028) + "px sans-serif"; g.textAlign = "center";
    g.fillText("검토안 3D 매스 · 지상 " + floors + "F", S0 / 2, S0 * 0.9);
    return cv.toDataURL("image/png");
  }

  function massSnapshot() {
    if (R3.renderer && R3.renderer.domElement) {
      try {
        var u = R3.renderer.domElement.toDataURL("image/png");
        if (u && u.length > 3000) return u;
      } catch (e) {}
    }
    return drawMassFallback(1024);
  }

  function withMassSnapshot(cb) {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    setView("3d");
    setTimeout(function () {
      render3D();
      setTimeout(function () {
        var url = massSnapshot();
        cb(url);
      }, 420);
    }, 120);
  }

  function callOpenAI(key, prompt, size, quality) {
    return fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({ model: "gpt-image-1", prompt: prompt, n: 1, size: size || "1024x1024", quality: quality || "medium" })
    }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) {
          var msg = "API " + r.status;
          try { var j = JSON.parse(t); if (j.error && j.error.message) msg += " · " + j.error.message; } catch (e) {}
          var err = new Error(msg); err.status = r.status; throw err;
        });
      }
      return r.json();
    }).then(function (j) {
      var d = j && j.data && j.data[0];
      if (d && d.b64_json) return "data:image/png;base64," + d.b64_json;
      if (d && d.url) return d.url;
      throw new Error("이미지 응답이 없습니다.");
    });
  }

  /* 키 없이 쓰는 무료 AI 이미지 생성 (image.pollinations.ai) */
  function callPollinations(prompt, size) {
    var w = size || 1024;
    /* seed 는 2147483647 이하여야 한다(초 단위 시각 사용) */
    var seed = Math.floor(Date.now() / 1000) % 2147483647;
    var url = "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) +
      "?width=" + w + "&height=" + w + "&nologo=true&seed=" + seed;
    var opts = { cache: "no-store", mode: "cors" };
    var ctl = null;
    try { ctl = new AbortController(); opts.signal = ctl.signal; } catch (e) {}
    var timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) {} }, 120000);

    function readErr(r) {
      return r.text().then(function (t) {
        var code = "", msg = "";
        try { var j = JSON.parse(t); code = (j && j.error && j.error.code) || ""; msg = (j && j.error && j.error.message) || ""; } catch (e) {}
        var err = new Error(msg || ("이미지 응답이 아닙니다 (HTTP " + r.status + ")"));
        err.status = r.status; err.code = code;
        err.retry = parseInt(r.headers.get("retry-after") || "0", 10) || 0;
        throw err;
      }, function () {
        var err = new Error("이미지 응답을 읽지 못했습니다 (HTTP " + r.status + ")"); err.status = r.status; throw err;
      });
    }

    return fetch(url, opts).then(function (r) {
      if (!r.ok) return readErr(r);
      var ct = (r.headers.get("content-type") || "").toLowerCase();
      if (ct.indexOf("json") >= 0) return readErr(r);
      return r.blob().then(function (b) {
        if (!b || b.size < 1024) { var err = new Error("이미지 응답이 비어 있습니다."); err.status = 0; throw err; }
        return URL.createObjectURL(b);
      });
    }).then(function (u) {
      clearTimeout(timer);
      return u;
    }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }

  function safeFileName(base) {
    return ((base || "검토안") + "").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60);
  }

  function showExtModal(massUrl, opts) {
    opts = opts || {};
    var M = S.M, p = S.params;
    var mode = opts.mode || "free";
    var mat = (S.ext && S.ext.mat) || "석재";
    var tone = (S.ext && S.ext.color) || "짙은 색감";
    var srcLabel = mode === "preview" ? "3D 재질 프리뷰" : "AI 외관 이미지(참고)";
    var body =
      '<div class="vs-modal-head"><h3>AI 외관 이미지</h3><button type="button" class="vs-modal-x" data-close>닫기 ✕</button></div>' +
      '<div class="vs-modal-sub">' + esc(S.addr || "선택 필지") + ' · 지상 ' + p.floors + '층 · 높이 ' + n1(M.hTop) + 'm · ' + esc(mat) + ' · ' + esc(tone) + ' · ' + esc(srcLabel) + '</div>' +
      '<div class="vs-modal-sec">검토안 3D 매스</div>' +
      '<img class="vs-modal-img" src="' + massUrl + '" alt="검토안 3D 매스" />' +
      '<div class="vs-modal-sec">AI 외관 참고 이미지</div>' +
      '<div id="vs-ext-ai">' + (opts.state === "loading"
        ? '<div class="vs-ext-load"><span class="vs-spin"></span><b>AI 외관 참고 이미지를 생성하는 중…</b><i>보통 5~25초 걸립니다. 창을 닫지 마세요.</i></div>'
        : '') + '</div>' +
      '<div id="vs-ext-warn" class="vs-ext-warn"></div>' +
      '<div id="vs-ext-note"></div>' +
      '<div class="vs-modal-acts">' +
        '<button type="button" class="dc-btn" id="vs-ext-regen">다시 생성</button>' +
        '<a class="dc-btn dc-btn-navy" id="vs-ext-save" hidden>AI 이미지 저장</a>' +
      '</div>';
    var m = modal(body);
    var api = {
      el: m.el, close: m.close,
      ai: m.el.querySelector("#vs-ext-ai"),
      warn: m.el.querySelector("#vs-ext-warn"),
      note: m.el.querySelector("#vs-ext-note"),
      save: m.el.querySelector("#vs-ext-save"),
      regen: m.el.querySelector("#vs-ext-regen"),
      mode: mode,
      state: opts.state || "",
      _t: null
    };
    api.regen.onclick = function () {
      if (EXT.busy) return;
      var w = getOpenAIKey() ? 0 : freeWaitLeft();
      if (w > 0) { api.warn.textContent = "무료 AI 생성은 45초 간격으로 가능합니다. " + w + "초 후 다시 눌러 주세요."; startModalCountdown(api); return; }
      m.close();
      setTimeout(generateExt, 100);
    };
    if (mode === "free") startModalCountdown(api);
    return api;
  }

  function startModalCountdown(api) {
    if (api._t) return;
    api._t = setInterval(function () {
      if (!api.el.parentNode) { clearInterval(api._t); api._t = null; return; }
      var w = getOpenAIKey() ? 0 : freeWaitLeft();
      if (w <= 0) {
        api.warn.textContent = "";
        api.regen.disabled = false; api.regen.textContent = "다시 생성";
        clearInterval(api._t); api._t = null;
        return;
      }
      if (api.state !== "ok") api.warn.textContent = "무료 AI 생성은 45초 간격으로 가능합니다. " + w + "초 후 다시 눌러 주세요.";
      api.regen.disabled = true; api.regen.textContent = "다시 생성 (" + w + "초)";
    }, 500);
  }

  function fillExtAI(api, url, o) {
    o = o || {};
    var secs = Math.max(1, Math.round((o.ms || 0) / 1000));
    api.ai.innerHTML = '<img class="vs-modal-img" src="' + url + '" alt="AI 외관 참고 이미지" style="background:#eef3ef" />';
    api.warn.textContent = "";
    api.state = "ok";
    api.note.innerHTML =
      '<p class="vs-note">AI 이미지의 층수·후퇴선·차량 진입은 3D 매스·면적표와 대조해 주세요. 계산의 기준은 3D 매스와 면적표입니다.</p>' +
      '<p class="vs-note">' + esc(o.mode === "openai"
        ? "AI 외관 이미지 생성 · 약 " + secs + "초"
        : "AI 외관 이미지 생성 · 약 " + secs + "초 · 45초에 1장") + '</p>';
    api.save.hidden = false;
    api.save.href = url;
    api.save.setAttribute("download", "AI외관_" + safeFileName(S.addr) + (o.mode === "openai" ? ".png" : ".jpg"));
  }

  function fillExtFallback(api, msg) {
    var fb = drawMassFallback(1024);
    api.ai.innerHTML = '<img class="vs-modal-img" src="' + fb + '" alt="3D 재질 프리뷰" />' +
      '<div class="vs-alert err" style="margin-top:8px"><div>' + esc(msg) + '</div></div>';
    api.note.innerHTML = '<p class="vs-note">지금은 대신 3D 재질 프리뷰를 보여드립니다. 위 버튼으로 잠시 후 다시 생성하면 실제 AI 외관 이미지가 나옵니다.</p>';
    api.save.hidden = false;
    api.save.href = fb;
    api.save.setAttribute("download", "3D재질_" + safeFileName(S.addr) + ".png");
  }

  function copyText(text, btn) {
    function done() { if (btn) { var o = btn.textContent; btn.textContent = "복사됨"; setTimeout(function () { btn.textContent = o; }, 1400); } }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      ta.remove();
    }
  }

  function bindExtControls() {
    var save = $("#vs-ext-savekey");
    if (save) save.onclick = function () {
      var el = $("#in-openai-key");
      var v = (el && el.value || "").trim();
      if (!v) { setStatus("OpenAI 키를 입력해 주세요.", "err"); return; }
      setOpenAIKey(v);
      if (el) el.value = "";
      setStatus("OpenAI 키를 이 브라우저에 저장했습니다. 다음 생성부터 키가 우선 사용됩니다.", "ok");
      renderControls();
      return;
    };
    var del = $("#vs-ext-delkey");
    if (del) del.onclick = function () { setOpenAIKey(""); setStatus("저장된 OpenAI 키를 삭제했습니다. 무료 AI로 생성합니다.", "ok"); renderControls(); };
    var mat = $("#in-ext-mat");
    if (mat) mat.onchange = function () { S.ext.mat = mat.value; if (S.view === "3d") render3D(); };
    var col = $("#in-ext-color");
    if (col) col.onchange = function () { S.ext.color = col.value; if (S.view === "3d") render3D(); };
    var qq = $("#in-ext-q");
    if (qq) qq.onchange = function () { S.ext.q = qq.value; };
    var gen = $("#vs-ext-gen");
    if (gen) gen.onclick = generateExt;
    var prev = $("#vs-ext-preview");
    if (prev) prev.onclick = function () { withMassSnapshot(function (u) { showExtModal(u, { mode: "preview" }); }); };
    var cp = $("#vs-ext-copy");
    if (cp) cp.onclick = function () { copyText(extPrompt(), cp); };
    refreshGenBtn();
    startGenTick();
  }

  function generateExt() {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    if (EXT.busy) { setStatus("이미 생성 중입니다. 조금만 기다려 주세요.", "ok"); return; }
    var key = getOpenAIKey();
    if (!key) {
      var w = freeWaitLeft();
      if (w > 0) { setStatus("무료 AI 생성은 45초 간격으로 가능합니다. " + w + "초 후에 다시 눌러 주세요.", "err"); refreshGenBtn(); return; }
      freeMarkUsed();
    }
    EXT.busy = true;
    refreshGenBtn();
    if (EXT.lastUrl && EXT.lastUrl.indexOf("blob:") === 0) {
      try { URL.revokeObjectURL(EXT.lastUrl); } catch (e) {}
    }
    EXT.lastUrl = "";
    var mode = key ? "openai" : "free";
    withMassSnapshot(function (massUrl) {
      var api = showExtModal(massUrl, { mode: mode, state: "loading" });
      setStatus("AI 외관 이미지를 생성하는 중입니다… (보통 5~25초)");
      var t0 = Date.now();
      var job = key
        ? callOpenAI(key, extPrompt(), "1024x1024", (S.ext.q === "고화질") ? "high" : "medium")
        : callPollinations(extPrompt(), (S.ext.q === "고화질") ? 1280 : 1024);
      job.then(function (url) {
        EXT.busy = false;
        EXT.lastUrl = url;
        fillExtAI(api, url, { mode: mode, ms: Date.now() - t0 });
        setStatus("AI 외관 이미지를 만들었습니다. 3D 매스·면적표와 대조해 보세요.", "ok");
        refreshGenBtn();
      }).catch(function (e) {
        EXT.busy = false;
        var st = (e && e.status) || 0, code = (e && e.code) || "";
        var msg;
        if (st === 402 || code === "FREE_LIMIT") msg = "무료 AI 생성은 45초 간격으로 가능합니다. 잠시 후 다시 눌러 주세요.";
        else if (code === "BAD_REQUEST") msg = "AI 생성 요청이 거부되었습니다. 잠시 후 다시 눌러 주세요. (" + ((e && e.message) || "요청 형식") + ")";
        else if (st === 429) msg = "요청이 몰려 잠시 제한되었습니다. 1분 뒤 다시 눌러 주세요.";
        else if (st === 502 || st === 503 || st === 504) msg = "AI 생성 서버가 잠시 혼잡합니다. 10~20초 뒤 다시 눌러 주세요.";
        else if (!st && e && e.name === "AbortError") msg = "AI 생성 응답이 너무 늦어 중단했습니다. 1분 뒤 다시 눌러 주세요.";
        else msg = "AI 외관 생성에 실패했습니다 — " + ((e && e.message) || "알 수 없는 오류");
        setStatus(msg, "err");
        fillExtFallback(api, msg);
        refreshGenBtn();
      });
    });
  }

  /* ================= 브리핑 영상 ================= */
  var BRIEF_THEMES = {
    "크림": { bg: "#f6f1e7", ink: "#191919", accent: "#d13a1f", sub: "#6b6459", card: "#fffdf8", line: "#e2d9c8", dark: false },
    "블루프린트": { bg: "#0e2233", ink: "#e8f3ff", accent: "#54c6ff", sub: "#8fb3c9", card: "#12293c", line: "#22415a", dark: true },
    "스위스": { bg: "#ffffff", ink: "#111111", accent: "#e2231a", sub: "#666666", card: "#f6f6f6", line: "#dddddd", dark: false },
    "테라코타": { bg: "#f4e7dd", ink: "#2a1a12", accent: "#c0562f", sub: "#7a5c4b", card: "#fff8f2", line: "#e6cfc0", dark: false }
  };

  function openBriefModal() {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    var body =
      '<div class="vs-modal-head"><h3>브리핑 영상 만들기</h3></div>' +
      '<p class="vs-modal-sub" style="white-space:normal;line-height:1.5">현재 검토안의 대지 개요·3D 매스·층별 면적·개략 공사비·체크포인트를 30초 영상으로 만듭니다. 30fps · WebM/MP4 · 최대 10MB.</p>' +
      '<div class="vs-brief-opt"><b>비율</b>' +
        '<label><input type="radio" name="brief-orient" value="portrait" checked /> 세로 9:16</label>' +
        '<label><input type="radio" name="brief-orient" value="landscape" /> 가로 16:9</label></div>' +
      '<div class="vs-brief-opt"><b>테마</b>' +
        Object.keys(BRIEF_THEMES).map(function (k, i) { return '<label><input type="radio" name="brief-theme" value="' + esc(k) + '"' + (i === 0 ? ' checked' : '') + ' /> ' + esc(k) + '</label>'; }).join("") + '</div>' +
      '<div class="vs-brief-opt"><b>사운드</b><label><input type="checkbox" id="brief-sound" checked /> 배경음과 효과음</label></div>' +
      '<div class="vs-row" style="margin-top:14px"><button type="button" class="dc-btn" data-close style="height:38px">닫기</button>' +
      '<button type="button" class="dc-btn dc-btn-navy" id="vs-brief-go" style="height:38px">만들기</button></div>' +
      '<p class="vs-note" style="margin-top:8px">영상은 브라우저 안에서만 만들어지며 서버로 전송되지 않습니다. 만들기 버튼을 누르면 30초 뒤 파일이 저장됩니다.</p>';
    var m = modal(body);
    m.el.querySelector("#vs-brief-go").onclick = function () {
      var orient = m.el.querySelector('input[name="brief-orient"]:checked').value;
      var theme = m.el.querySelector('input[name="brief-theme"]:checked').value;
      var sound = m.el.querySelector("#brief-sound").checked;
      m.close();
      makeBriefing({ landscape: orient === "landscape", theme: theme, sound: sound });
    };
  }

  function briefData() {
    var M = S.M, p = S.params, B = bizCalc();
    var groups = [];
    var byUse = {};
    for (var f = 1; f <= p.floors; f++) {
      var u = (p.uses[f - 1] || "-");
      byUse[u] = (byUse[u] || 0) + (M.floorAreas[f - 1] || 0);
    }
    Object.keys(byUse).forEach(function (u) { groups.push({ u: u, a: byUse[u] }); });
    groups.sort(function (a, b) { return b.a - a.a; });
    return {
      addr: S.addr, short: (S.addr || "").replace(/^(서울특별시|경기도|인천광역시|서울|경기|인천)\s+/, ""),
      zones: (S.districts || []).map(function (d) { return d.name; }).join(" · "),
      la: M.A, laPy: pyeong(M.A), floors: p.floors, basement: p.basement,
      far: M.far, farLimit: M.farLimit, bcr: M.bcr, bcrLimit: M.bcrLimit,
      totalM2: M.total, totalPy: pyeong(M.total), groundM2: M.farArea, underM2: M.bTotal,
      hTop: M.hTop, hBot: M.hBot, need: M.need, planTotal: M.planTotal,
      groups: groups, buildCost: B.buildCost, newTax: B.newTax, lift: B.lift, reserve: B.reserve,
      costTotal: B.buildCost + B.newTax + B.lift + B.reserve, warnings: M.warnings.slice(0, 3),
      basis: basisLabel(), mainUse: profileOf().label
    };
  }

  function makeBriefing(opt) {
    var D = briefData();
    var W = opt.landscape ? 1920 : 1080, H = opt.landscape ? 1080 : 1920;
    var theme = BRIEF_THEMES[opt.theme] || BRIEF_THEMES["크림"];
    var qs = new URLSearchParams(location.search);
    var DUR = Math.max(6, Math.min(60, parseInt(qs.get("briefSec") || "30", 10) || 30));
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d");
    var slides = 5;
    var per = DUR / slides;

    var actx = null, audioDest = null;
    if (opt.sound) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        actx = new AC();
        audioDest = actx.createMediaStreamDestination();
        var pad = actx.createGain(); pad.gain.value = 0.045; pad.connect(audioDest); pad.connect(actx.destination);
        [196, 246.94, 293.66].forEach(function (fr) {
          var o = actx.createOscillator(); o.type = "sine"; o.frequency.value = fr; o.connect(pad); o.start();
        });
        for (var si = 0; si < slides; si++) {
          (function (idx) {
            setTimeout(function () {
              if (!actx) return;
              var o = actx.createOscillator(), g = actx.createGain();
              o.type = "triangle"; o.frequency.value = 660 + idx * 40;
              g.gain.setValueAtTime(0.0001, actx.currentTime);
              g.gain.exponentialRampToValueAtTime(0.12, actx.currentTime + 0.02);
              g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.35);
              o.connect(g); g.connect(audioDest); o.start(); o.stop(actx.currentTime + 0.4);
            }, Math.round(idx * per * 1000));
          })(si);
        }
      } catch (e) { actx = null; }
    }

    var mime = null;
    if (window.MediaRecorder) {
      ["video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].some(function (m) {
        if (MediaRecorder.isTypeSupported(m)) { mime = m; return true; }
        return false;
      });
    }
    if (!mime) { setStatus("이 브라우저에서는 영상 녹화(MediaRecorder)를 지원하지 않습니다.", "err"); return; }

    var stream = cv.captureStream(30);
    var tracks = stream.getVideoTracks().slice();
    if (audioDest) tracks = tracks.concat(audioDest.stream.getAudioTracks());
    var rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 2200000 });
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      try { if (actx) actx.close(); } catch (e) {}
      var blob = new Blob(chunks, { type: mime.split(";")[0] });
      var ext = mime.indexOf("mp4") >= 0 ? "mp4" : "webm";
      var now2 = new Date();
      var ymd = now2.getFullYear() + "-" + String(now2.getMonth() + 1).padStart(2, "0") + "-" + String(now2.getDate()).padStart(2, "0");
      var fname = "RE-View_브리핑_" + (D.short || "검토안").replace(/[\\/:*?"<>|\s]/g, "_") + "_" + ymd + "." + ext;
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = fname;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      setStatus("브리핑 영상을 만들었습니다 (" + Math.round(blob.size / 1024 / 1024 * 10) / 10 + "MB · " + fname + ")", "ok");
    };

    // 진행 표시 모달
    var pm = modal(
      '<div class="vs-modal-head"><h3>브리핑 영상 만드는 중</h3></div>' +
      '<p class="vs-modal-sub" id="vs-brief-prog">0%</p>' +
      '<div class="vs-brief-bar"><i id="vs-brief-bar" style="width:0%"></i></div>' +
      '<div class="vs-brief-preview"><canvas id="vs-brief-canvas" width="' + W + '" height="' + H + '"></canvas></div>'
    );
    var pv = pm.el.querySelector("#vs-brief-canvas");
    pv.style.width = "100%"; pv.style.maxWidth = opt.landscape ? "520px" : "300px";

    var t0 = performance.now();
    rec.start(200);
    function frame() {
      var el = (performance.now() - t0) / 1000;
      var p = Math.min(1, el / DUR);
      drawBriefSlide(ctx, W, H, theme, D, p, DUR);
      var pvctx = pv.getContext("2d");
      pvctx.drawImage(cv, 0, 0, pv.width, pv.height);
      var prog = pm.el.querySelector("#vs-brief-prog");
      var bar = pm.el.querySelector("#vs-brief-bar");
      if (prog) prog.textContent = Math.round(p * 100) + "% · 남은 " + Math.max(0, Math.ceil(DUR - el)) + "초";
      if (bar) bar.style.width = Math.round(p * 100) + "%";
      if (el < DUR) requestAnimationFrame(frame);
      else { try { rec.stop(); } catch (e) {} pm.close(); }
    }
    requestAnimationFrame(frame);
  }

  function drawBriefSlide(g, W, H, th, D, prog, DUR) {
    var slide = Math.min(4, Math.floor(prog * 5));
    var local = (prog * 5) - slide;
    var ease = Math.min(1, local * 4);
    var pad = W * 0.07;
    g.fillStyle = th.bg; g.fillRect(0, 0, W, H);
    if (th.dark) {
      g.strokeStyle = "rgba(120,190,255,.10)"; g.lineWidth = 1;
      for (var gx = 0; gx < W; gx += W / 24) { g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, H); g.stroke(); }
      for (var gy = 0; gy < H; gy += W / 24) { g.beginPath(); g.moveTo(0, gy); g.lineTo(W, gy); g.stroke(); }
    }
    g.textBaseline = "alphabetic";
    // header
    g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.024) + "px sans-serif";
    g.textAlign = "left"; g.fillText("DEALCHECKER · VOLUME BRIEFING", pad, pad * 0.75);
    g.textAlign = "right"; g.fillStyle = th.accent;
    g.fillText(D.short.length > 18 ? D.short.slice(0, 18) + "…" : D.short, W - pad, pad * 0.75);
    // body card
    var top = H * 0.10, cardH = H * 0.78;
    g.fillStyle = th.card;
    roundRect(g, pad, top, W - pad * 2, cardH, W * 0.02); g.fill();
    g.strokeStyle = th.line; g.lineWidth = 2; g.stroke();

    var x = pad + W * 0.045, y = top + H * 0.055, cw = W - pad * 2 - W * 0.09;
    g.textAlign = "left";
    if (slide === 0) {
      tag(g, th, "01 · SITE BRIEFING", x, y, W);
      g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.072) + "px sans-serif";
      wrapText(g, D.short, x, y + H * 0.075, cw, W * 0.072 * 1.22);
      g.fillStyle = th.sub; g.font = "500 " + Math.round(W * 0.026) + "px sans-serif";
      var sub = (D.zones || "용도지역 미확인") + " · " + n0(D.laPy) + "평 대지에 " + D.floors + "층 신축 빌딩을 올린다면?";
      wrapText(g, sub, x, y + H * 0.165, cw, W * 0.026 * 1.5);
      var rows = [["계획 규모", "지상 " + D.floors + "층 · 지하 " + D.basement + "층"], ["전체 연면적", n0(D.totalPy) + "평 (" + n0(D.totalM2) + "㎡)"], ["용적률", n2(D.far) + "% / 상한 " + n2(D.farLimit) + "%"], ["대장상 대지면적", n0(D.laPy) + "평 (" + n0(D.la) + "㎡)"]];
      var ry = y + H * 0.235;
      rows.forEach(function (r) {
        g.strokeStyle = th.line; g.lineWidth = 1; g.beginPath(); g.moveTo(x, ry); g.lineTo(x + cw, ry); g.stroke();
        g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.024) + "px sans-serif"; g.textAlign = "left";
        g.fillText(r[0], x, ry + H * 0.036);
        g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.03) + "px sans-serif"; g.textAlign = "right";
        g.fillText(r[1], x + cw, ry + H * 0.036);
        ry += H * 0.058;
      });
    } else if (slide === 1) {
      tag(g, th, "02 · 3D MASS STUDY", x, y, W);
      g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.056) + "px sans-serif";
      wrapText(g, "지상 " + D.floors + "층 · 지하 " + D.basement + "층  \n높이 " + n1(D.hTop) + "m 입체 볼륨", x, y + H * 0.065, cw, W * 0.058 * 1.2);
      // isometric mass
      var cxm = W / 2, cym = top + cardH * 0.55, sc = Math.min(cw / 2.6, H * 0.06) * 0.9;
      var floors = D.floors, fh = 0.9;
      for (var f = floors; f >= 1; f--) {
        var yy = cym - (f - 1) * sc * 0.42;
        var shrink = 1 - (floors - f) * 0.008;
        g.beginPath();
        var wl = sc * 1.55 * shrink, wr = sc * 1.55 * shrink, hd = sc * 1.15 * shrink, hh = sc * 0.42;
        // top face
        g.moveTo(cxm, yy - hh); g.lineTo(cxm + wl, yy - hh * 0.45); g.lineTo(cxm, yy); g.lineTo(cxm - wr, yy - hh * 0.45); g.closePath();
        g.fillStyle = f === floors ? (th.dark ? "#dbe9f5" : "#ffffff") : (th.dark ? "#cfe0ee" : "#f2f4f6");
        g.fill(); g.strokeStyle = th.line; g.lineWidth = 1.2; g.stroke();
        // left face
        g.beginPath(); g.moveTo(cxm - wr, yy - hh * 0.45); g.lineTo(cxm, yy); g.lineTo(cxm, yy + hd); g.lineTo(cxm - wr, yy + hd - hh * 0.45); g.closePath();
        g.fillStyle = th.dark ? "#9db8d0" : "#d7dde3"; g.fill(); g.stroke();
        // right face
        g.beginPath(); g.moveTo(cxm + wl, yy - hh * 0.45); g.lineTo(cxm, yy); g.lineTo(cxm, yy + hd); g.lineTo(cxm + wl, yy + hd - hh * 0.45); g.closePath();
        g.fillStyle = th.dark ? "#7f9cb8" : "#c3ccd4"; g.fill(); g.stroke();
      }
      g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.024) + "px sans-serif"; g.textAlign = "center";
      g.fillText("지상 " + D.floors + "F · GL ±0.0", cxm, cym + H * 0.095);
      var boxes = [["지상 높이", n1(D.hTop) + "m"], ["지하 깊이", n1(D.hBot) + "m"], ["연면적", n0(D.totalPy) + "평"]];
      var bw = cw / 3 - W * 0.01, by = top + cardH - H * 0.16;
      boxes.forEach(function (b, i) {
        var bx = x + i * (bw + W * 0.015);
        g.fillStyle = th.bg; roundRect(g, bx, by, bw, H * 0.12, W * 0.012); g.fill();
        g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.02) + "px sans-serif"; g.textAlign = "left";
        g.fillText(b[0], bx + W * 0.015, by + H * 0.035);
        g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.034) + "px sans-serif";
        g.fillText(b[1], bx + W * 0.015, by + H * 0.088);
      });
    } else if (slide === 2) {
      tag(g, th, "03 · FLOOR BREAKDOWN", x, y, W);
      g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.052) + "px sans-serif";
      g.fillText("층별 면적과 용도 구성", x, y + H * 0.06);
      g.fillStyle = th.accent; g.font = "700 " + Math.round(W * 0.024) + "px sans-serif";
      g.fillText("지상 " + n0(pyeong(D.groundM2)) + "평 · 지하 " + n0(pyeong(D.underM2)) + "평", x, y + H * 0.095);
      var gy2 = y + H * 0.14, maxA = Math.max.apply(null, D.groups.map(function (q) { return q.a; }).concat([1]));
      D.groups.slice(0, 6).forEach(function (q) {
        g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.022) + "px sans-serif"; g.textAlign = "left";
        g.fillText(q.u, x, gy2 + H * 0.022);
        g.fillStyle = th.ink; g.font = "700 " + Math.round(W * 0.022) + "px sans-serif"; g.textAlign = "right";
        g.fillText(n0(pyeong(q.a)) + "평", x + cw, gy2 + H * 0.022);
        g.fillStyle = th.line; roundRect(g, x, gy2 + H * 0.03, cw, H * 0.018, H * 0.009); g.fill();
        g.fillStyle = th.accent; roundRect(g, x, gy2 + H * 0.03, cw * (q.a / maxA), H * 0.018, H * 0.009); g.fill();
        gy2 += H * 0.075;
      });
      g.fillStyle = th.ink; roundRect(g, x, top + cardH - H * 0.16, cw, H * 0.11, W * 0.012); g.fill();
      g.fillStyle = th.card; g.font = "700 " + Math.round(W * 0.024) + "px sans-serif"; g.textAlign = "left";
      g.fillText("전체 연면적 합계", x + W * 0.02, top + cardH - H * 0.09);
      g.textAlign = "right"; g.font = "800 " + Math.round(W * 0.036) + "px sans-serif";
      g.fillText(n0(D.totalM2) + "㎡", x + cw - W * 0.02, top + cardH - H * 0.088);
      g.textAlign = "right"; g.font = "600 " + Math.round(W * 0.02) + "px sans-serif";
      g.fillStyle = "rgba(255,255,255,.72)";
      g.fillText("(" + n0(D.totalPy) + "평)", x + cw - W * 0.02, top + cardH - H * 0.052);
    } else if (slide === 3) {
      tag(g, th, "04 · COST RECEIPT", x, y, W);
      g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.052) + "px sans-serif";
      g.fillText("개략 신축 공사비 영수증", x, y + H * 0.06);
      g.fillStyle = th.sub; g.font = "600 " + Math.round(W * 0.022) + "px sans-serif";
      g.fillText("건축공사비 · 신축 취득세 · 리프트 · 예비비 합계 (매입가 제외)", x, y + H * 0.095);
      var ry2 = y + H * 0.16;
      [["건축공사비", D.buildCost], ["신축 원시취득세 등", D.newTax], ["주차설비(리프트)", D.lift], ["공사 예비비", D.reserve]].forEach(function (r) {
        g.strokeStyle = th.line; g.lineWidth = 1; g.beginPath(); g.moveTo(x, ry2); g.lineTo(x + cw, ry2); g.stroke();
        g.fillStyle = th.ink; g.font = "600 " + Math.round(W * 0.024) + "px sans-serif"; g.textAlign = "left";
        g.fillText(r[0], x, ry2 + H * 0.038);
        g.textAlign = "right"; g.font = "800 " + Math.round(W * 0.026) + "px sans-serif";
        g.fillText(eok(r[1]), x + cw, ry2 + H * 0.038);
        ry2 += H * 0.055;
      });
      g.fillStyle = th.accent; roundRect(g, x, ry2 + H * 0.02, cw, H * 0.085, W * 0.012); g.fill();
      g.fillStyle = "#fff"; g.font = "800 " + Math.round(W * 0.036) + "px sans-serif"; g.textAlign = "left";
      g.fillText("개략 공사비", x + W * 0.02, ry2 + H * 0.075);
      g.textAlign = "right";
      g.fillText(eok(D.costTotal), x + cw - W * 0.02, ry2 + H * 0.075);
      g.fillStyle = th.sub; g.font = "500 " + Math.round(W * 0.019) + "px sans-serif"; g.textAlign = "left";
      wrapText(g, "* 공사비 평단 가정 · 토지·건물 매입가 미포함 · 금융비용 제외. 참고용 개략 검토입니다.", x, ry2 + H * 0.14, cw, H * 0.028);
    } else {
      tag(g, th, "05 · CHECKPOINTS", x, y, W);
      g.fillStyle = th.ink; g.font = "800 " + Math.round(W * 0.052) + "px sans-serif";
      g.fillText("확인해야 할 체크포인트", x, y + H * 0.06);
      var cy2 = y + H * 0.15;
      var pts = (D.warnings.length ? D.warnings : ["입력 조건 기준 용적률·주차 기준을 충족합니다."]).slice(0, 3)
        .concat([
          "지구단위계획 " + (D.zones.indexOf("지구단위") >= 0 ? "포함 여부" : "해당 여부") + "와 건폐·용적·높이 기준 확인",
          "가로구역별 최고높이 · 정북 일조 · 건축선 후퇴",
          "주차 " + D.planTotal + "대 / 필요 " + D.need + "대 — 실제 설계에서 재검토"
        ]);
      pts.slice(0, 5).forEach(function (t, i) {
        g.fillStyle = th.accent; g.font = "800 " + Math.round(W * 0.022) + "px sans-serif"; g.textAlign = "left";
        g.fillText(String(i + 1).padStart(2, "0"), x, cy2);
        g.fillStyle = th.ink; g.font = "500 " + Math.round(W * 0.022) + "px sans-serif";
        var lines = wrapText(g, t, x + W * 0.05, cy2, cw - W * 0.05, H * 0.032);
        cy2 += H * 0.032 * lines + H * 0.028;
      });
      g.fillStyle = th.sub; g.font = "500 " + Math.round(W * 0.019) + "px sans-serif"; g.textAlign = "left";
      wrapText(g, "본 검토는 공개 데이터와 입력 조건에 따른 개략 검토이며, 인허가·설계 적정성을 확정하지 않습니다. (" + D.basis + ")", x, top + cardH - H * 0.05, cw, H * 0.026);
    }
    // footer progress
    var fy = H - H * 0.045;
    g.fillStyle = th.line; g.fillRect(pad, fy, W - pad * 2, 3);
    g.fillStyle = th.accent; g.fillRect(pad, fy, (W - pad * 2) * prog, 3);
    g.fillStyle = th.sub; g.font = "500 " + Math.round(W * 0.017) + "px sans-serif"; g.textAlign = "left";
    g.fillText("알이뷰 REview 규모검토 모형 · 인허가/시공 확정 안내 아님", pad, fy + H * 0.028);
    g.textAlign = "right";
    g.fillText(String(Math.round(prog * DUR)).padStart(2, "0") + " / " + DUR + "s", W - pad, fy + H * 0.028);
    // slide fade-in
    if (ease < 1) { g.fillStyle = "rgba(" + (th.dark ? "14,34,51" : "246,241,231") + "," + (0.9 * (1 - ease)) + ")"; g.fillRect(0, 0, W, H); }
  }

  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function wrapText(g, text, x, y, maxW, lh) {
    var parts = String(text).split("\n");
    var lines = 0;
    parts.forEach(function (pt) {
      var words = pt.split(" ");
      var line = "";
      words.forEach(function (w) {
        var t = line ? line + " " + w : w;
        if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + lines * lh); lines++; line = w; }
        else line = t;
      });
      if (line) { g.fillText(line, x, y + lines * lh); lines++; }
    });
    return lines;
  }
  function tag(g, th, text, x, y, W) {
    g.fillStyle = th.accent; g.font = "800 " + Math.round(W * 0.021) + "px sans-serif"; g.textAlign = "left";
    g.fillText(text, x, y);
    g.fillStyle = th.line; g.fillRect(x, y + W * 0.012, W * 0.12, 3);
  }

  function scrollToPanel(name) {
    var card = $("#vs-card-cond");
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(function () {
      var bar = $('.vs-tabs[data-tabs="sim"]');
      if (!bar) return;
      var btn = bar.querySelector('button[data-tab="' + name + '"]');
      if (btn) btn.click();
    }, 220);
  }

  function init() {
    DC.renderNav("volume");
    S.params = null;
    bindStatic();

    var q = new URLSearchParams(location.search);
    var addr = (q.get("address") || "").trim();
    var lat = parseFloat(q.get("lat")) || 0;
    var lng = parseFloat(q.get("lng")) || 0;
    if (addr) {
      $("#vs-search-input").value = addr;
      loadParcel(addr, lat, lng);
    } else {
      $("#vs-panel-land").innerHTML = '<div class="vs-note">주소를 검색하거나 지도에서 필지를 선택하세요. 예: 서울특별시 강남구 신사동 548-5</div>';
      $("#vs-panel-building").innerHTML = '<div class="vs-note">필지를 선택하면 건축 개요를 계산합니다.</div>';
      $("#vs-panel-reason").innerHTML = '<div class="vs-note">필지를 선택하면 산정 근거를 보여줍니다.</div>';
      $("#vs-panel-scale").innerHTML = '<div class="vs-note">필지를 선택하면 규모 조건을 조정할 수 있습니다.</div>';
      $("#vs-panel-use").innerHTML = '<div class="vs-note">필지를 선택하면 용도 구성을 지정할 수 있습니다.</div>';
      $("#vs-panel-law").innerHTML = '<div class="vs-note">필지를 선택하면 적용 기준과 지정 내역을 보여줍니다.</div>';
      $("#vs-panel-park").innerHTML = '<div class="vs-note">필지를 선택하면 주차 계획을 보여줍니다.</div>';
      $("#vs-panel-core").innerHTML = '<div class="vs-note">필지를 선택하면 층고·코어를 조정할 수 있습니다.</div>';
      $("#vs-notice").hidden = true;
      renderUsebar();
      setView("map");
      DC.loadNaverMaps(function () {
        if (!window.naver || !naver.maps) return;
        MAP.map = new naver.maps.Map("vs-map", {
          center: new naver.maps.LatLng(37.5205, 127.0205), zoom: 16, scrollWheel: false,
          mapTypeControl: false, scaleControl: true, logoControl: true, zoomControl: false
        });
        try { MAP.cad = new naver.maps.CadastralLayer(); MAP.cad.setMap(MAP.map); } catch (e) {}
        naver.maps.Event.addListener(MAP.map, "click", function (e) {
          var latlng = e.coord;
          S.lat = latlng.lat(); S.lng = latlng.lng();
          loadParcel("", S.lat, S.lng);
        });
      });
    }
    // 로컬 저장 파라미터 (마지막 사업수지 가정)
    try {
      var saved = JSON.parse(localStorage.getItem(LS_PARAM) || "null");
      if (saved && saved.biz && saved.addr === (q.get("address") || "")) S.savedParams = saved;
    } catch (e) {}
  }

  window.addEventListener("DOMContentLoaded", init);
})(window, document);
