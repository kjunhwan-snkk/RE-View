/* =========================================================================
   규모검토 — 필지 건축규모 사전검토
   구성: VWorld 조회 → 용도지역 상한(서울시 조례·법정·지구단위) → 용도 프리셋
        → 규모·층별면적 계산 → 2D/3D/주차 도면 → 사업수지 → 검토이력 → 인쇄
   ========================================================================= */
(function (window, document) {
  "use strict";

  var PY = 3.305785;
  var FONT_STACK = '"OneShinhan", "Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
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
    "농림지역": { bcr: 20, far: 80 },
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
    "농림지역": { bcr: 20, far: 80 },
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
      officetel: { lv: "no", why: "서울시 도시계획 조례상 오피스텔은 건축할 수 없습니다" },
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

  /* ---- 주차상한제 (같은 조례 제21조·별표3 <개정 2025. 3. 27.>, 조례 제10187호 2026-10-01 시행본에서 확인) ----
     10개 지역 안의 상업·준주거지역에만 적용. 지역 경계 도형이 없어 자동 판정하지 않고 사용자가 켠다 */
  var CAP_RATE = {
    "근생(소매)": 268, "근생(음식점)": 268, "근생(의원)": 268, "숙박시설": 268,
    "업무시설(사무소)": 122, "판매시설": 122, "문화집회시설": 122, "의료시설": 122,
    "공장": 466, "창고시설": 534, "교육연구시설": 400
  };
  var CAP_AREAS = [
    ["4대문 주변", "종로구|중구|서대문구", "사직로·율곡로·종로·난계로·퇴계로·통일로"],
    ["신촌", "서대문구|마포구", "경의선철도·이화여대길·대흥로·구 용산선철도·양화로·연희로"],
    ["영등포", "영등포구|구로구", "여의도 및 경인로·도림로·선유로·노들로"],
    ["강남·서초", "강남구|서초구", "반포대로·올림픽대로·분당수서로·남부순환로"],
    ["잠실", "송파구", "올림픽로·석촌호수로·삼학사로·잠실로·송파대로·신천로·오금로·위례성대로·백제고분로"],
    ["천호", "강동구|송파구", "올림픽로·상암로·양재대로·풍성로"],
    ["청량리", "동대문구", "제기로·전농로·서울시립대로·천호대로·정릉천"],
    ["용산·마포", "용산구|마포구|중구|서대문구", "강변북로·마포대로·충정로·통일로·한강대로"],
    ["미아", "강북구|성북구|도봉구", "도봉로·오현로·오패산로·정릉로·삼양로·솔샘로"],
    ["목동", "양천구", "목동동로·목동서로·안양천로"]
  ];
  function needTxt(M) { return M.capOn ? '최소 ' + M.need + '대 · 상한 ' + M.parkMax + '대' : '필요 ' + M.need + '대'; }
  // 이 땅이 상한 지역일 수 있으면 살펴볼 지역 목록, 아니면 빈 목록
  function capAreas() {
    if (!/^서울/.test(S.addr || "") || zoneShare(/상업지역|준주거지역/) <= 0.5) return [];
    return CAP_AREAS.filter(function (a) { return new RegExp(" (" + a[1] + ") ").test(S.addr + " "); });
  }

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
  // 평을 앞에: "70.0평 (232㎡)"
  function p2m(m2) { return n1(pyeong(m2)) + "평 (" + n0(m2) + "㎡)"; }
  // 접는 줄: 왼쪽 제목 · 오른쪽 요약
  function fold(title, side, body, cls) { return '<details class="vf ' + (cls || "") + '"><summary><b>' + title + '</b><span>' + (side || "") + '</span>' + DC.icoChev + '</summary><div class="vf-b">' + body + '</div></details>'; }
  function notes(list) { return '<ul class="vs-notes">' + list.filter(Boolean).map(function (t) { return '<li>' + t + '</li>'; }).join("") + '</ul>'; }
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
  /* 한 필지에 건물이 여러 동 조회되면 가장 최근에 사용승인된 건물을 쓴다(address.html pickLatestBldg 와 같은 규칙).
     사용승인일이 없는 건물은 맨 뒤, 같은 날이면 연면적이 큰 건물이 먼저. */
  function pickLatestBldg(features) {
    function day(f) {
      var d = String((f.properties && f.properties.useapr_day) || "").replace(/\D/g, "");
      return parseInt(d.slice(0, 4), 10) > 0 ? parseInt((d + "0000").slice(0, 8), 10) : 0;
    }
    function area(f) { return parseFloat((f.properties && f.properties.totalarea) || 0) || 0; }
    var arr = (features || []).slice().sort(function (a, b) { return (day(b) - day(a)) || (area(b) - area(a)); });
    if (!arr.length) return null;
    // 최신 건물이 가장 큰 건물의 30%도 안 되면 딸린 건물(창고·경비실 등)로 보고, 가장 큰 건물의 연도·용도에 연면적을 더해 쓴다
    var big = arr.reduce(function (m, f) { return area(f) > area(m) ? f : m; }, arr[0]);
    if (arr.length > 1 && area(arr[0]) < area(big) * 0.3) {
      var sum = Math.round(arr.reduce(function (s, f) { return s + area(f); }, 0) * 100) / 100, by = Math.floor(day(big) / 10000);
      return { p: Object.assign({}, big.properties, { totalarea: sum }), yb: by, note: "건물 " + arr.length + "동 합산, 가장 큰 건물" + (by ? " " + by + "년" : "") + " 기준" };
    }
    var y = Math.floor(day(arr[0]) / 10000);
    return {
      p: arr[0].properties || {}, yb: y,
      note: arr.length < 2 ? "" : "건물 " + arr.length + "동 조회, " + (y ? "최신 " + y + "년 기준" : "사용승인일 없음")
    };
  }
  // 도형을 폴리곤 단위 목록으로 돌려준다. 폴리곤 하나 = [바깥선, 구멍1, 구멍2 …]
  // 구멍을 버리면 그 안에 든 다른 용도지역 필지가 두 지역에 걸친 것으로 잘못 계산된다.
  function polyRingsOf(feature) {
    var g = feature && feature.geometry;
    if (!g || !g.coordinates) return [];
    var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return polys.filter(function (rings) { return rings && rings[0] && rings[0].length >= 3; });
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
        var pick = pickLatestBldg(feats(r));
        if (pick) {
          var p = pick.p;
          S.bldg = {
            ba: parseFloat(p.totalarea) || 0,
            yb: pick.yb, note: pick.note,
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
      return loadDistricts().then(loadRoads);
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

  // 다필지 구성은 가격검토로 그대로 넘긴다 (address.html?addresses=)
  function parcelQuery() {
    var list = (S.parcels || []).map(function (p) { return p.addr; }).filter(Boolean);
    return list.length > 1 ? "&addresses=" + encodeURIComponent(list.join(",")) : "";
  }
  function updatePriceLink() {
    var ref = $("#vs-sell-ref");
    if (ref) ref.href = S.addr ? "address.html?address=" + encodeURIComponent(S.addr) + "&tab=dealcheck" + parcelQuery() : "address.html?tab=dealcheck";
    var a = $("#vs-price-link");
    if (!a) return;
    if (S.addr) {
      a.href = "address.html?address=" + encodeURIComponent(S.addr) + "&tab=dealcheck" + parcelQuery();
      a.textContent = (S.parcels && S.parcels.length > 1)
        ? S.parcels.length + "필지 가격검토 →"
        : "가격검토 →";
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
        // 떨어진 조각(MultiPolygon)은 조각마다 따로 쌓는다. 한 배열로 합치면 두 번째 조각부터 구멍으로 읽힌다
        polyRingsOf(f).forEach(function (rings) {
          (byName[nm] = byName[nm] || []).push(rings.map(function (ring) { return project(ring, lat0, lng0); }));
        });
      });
      var acc = [];
      Object.keys(byName).forEach(function (nm) {
        var polys = byName[nm];
        var merged;
        try {
          merged = polys.length > 1 ? window.polygonClipping.union.apply(null, polys) : polys[0];
        } catch (e) { merged = polys; }   // 합치기에 실패해도 조각을 버리지 않는다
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

  /* ---------------- 건축선 후퇴 (건축법 제46조 제1항 단서 · 시행령 제31조) ----------------
     도로 폭이 모자라면 중심선에서 소요 너비의 절반만큼 물러난 선이 건축선이 되고, 그 바깥은 대지면적에서 빠진다(시행령 제119조).
     도로 폭은 이웃한 '도' 지목 필지의 도형으로 재므로 지적도 기준 추정값이다. 사용자가 고칠 수 있다. */
  function defaultSb() { return { on: true, need: 4, corner: true, w: {}, opp: {} }; }
  function buildSides(poly) {
    var ccw = ringArea(poly) > 0, P = [];
    poly.forEach(function (p, i) { var q = poly[(i + 1) % poly.length]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) P.push(p); });
    if (!ccw) P.reverse();
    var n = P.length, E = P.map(function (p, i) { var q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return { a: p, b: q, len: l, ang: Math.atan2(q[1] - p[1], q[0] - p[0]) }; });
    function turn(x, y) { var d = Math.abs(x.ang - y.ang) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; }
    var st = 0;
    for (var i = 0; i < n; i++) if (turn(E[(i + n - 1) % n], E[i]) > 0.21) { st = i; break; }
    var out = [];
    for (var k = 0; k < n; k++) {
      var e = E[(st + k) % n], s = out[out.length - 1];
      if (s && turn(s.edges[s.edges.length - 1], e) <= 0.21) { s.edges.push(e); s.b = e.b; s.len += e.len; } else out.push({ edges: [e], a: e.a, b: e.b, len: e.len });
    }
    out.forEach(function (s2) {
      var dx = s2.b[0] - s2.a[0], dy = s2.b[1] - s2.a[1], l = Math.hypot(dx, dy) || 1;
      s2.d = [dx / l, dy / l]; s2.out = [dy / l, -dx / l];
      s2.dir = ["동", "북동", "북", "북서", "서", "남서", "남", "남동"][((Math.round(Math.atan2(s2.out[1], s2.out[0]) / (Math.PI / 4)) % 8) + 8) % 8];
    });
    return out;
  }
  function roadWidthAt(side, roads) {
    var w = [];
    [0.12, 0.3, 0.5, 0.7, 0.88].forEach(function (t) {
      var x = [side.a[0] + (side.b[0] - side.a[0]) * t, side.a[1] + (side.b[1] - side.a[1]) * t], last = 0;
      for (var s = 0.05; s < 60; s += 0.05) {
        var q = [x[0] + side.out[0] * s, x[1] + side.out[1] * s];
        if (roads.some(function (r) { return pointInPoly(q, r); })) last = s; else if (s - last > 0.6) break;
      }
      if (last > 0.5) w.push(last + 0.025);
    });
    if (w.length < 3) return 0;
    w.sort(function (a, b) { return a - b; });
    return Math.round(w[w.length > 3 ? 1 : 0] * 10) / 10;   // 모퉁이로 새어 길게 잰 값과 가장 짧은 튀는 값을 피한다
  }
  function loadRoads() {
    S.la0 = S.la; S.localPoly0 = S.localPoly; S.sb = S.sbNext || defaultSb(); S.sbNext = null;
    S.sides = buildSides(S.localPoly0); S.roadState = "fail";
    var o = S.origin || [S.ring[0][1], S.ring[0][0]], b = [1e9, 1e9, -1e9, -1e9];
    ((S.mapRings && S.mapRings.length) ? S.mapRings : [S.ring]).forEach(function (r) { var c = bbox(r); b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])]; });
    var g = 0.00006;
    return vwData({ data: "LP_PA_CBND_BUBUN", geomFilter: "BOX(" + (b[0] - g) + "," + (b[1] - g) + "," + (b[2] + g) + "," + (b[3] + g) + ")", size: 1000, page: 1, geometry: "true", attribute: "true" }).then(function (r) {
      var fs = feats(r), tot = Number(((r.response || r).record || {}).total) || 0; if (!fs.length || tot > fs.length) return;   // 큰 땅에서 목록이 잘리면 재지 않고 직접 넣게 한다
      var roads = [];
      fs.forEach(function (f) { if (/도\s*$/.test((f.properties || {}).jibun || "")) polyRingsOf(f).forEach(function (rs) { roads.push(project(rs[0], o[0], o[1])); }); });
      // 교차로에서 길게 재는 일이 있어 20m에서 멈춘다
      S.sides.forEach(function (s) { s.auto = s.len >= 2 ? Math.min(20, roadWidthAt(s, roads)) : 0; });
      S.roadState = roads.length ? "ok" : "none";
    }).catch(function () {}).then(applySetback);
  }
  function sideW(i) { var u = S.sb.w[i]; return u != null ? u : (S.sides[i].auto || 0); }
  function applySetback() {
    var P = S.localPoly0, sb = S.sb; S.la = S.la0; S.localPoly = P; FOOT_CACHE = {};
    var R = S.sbOut = { cut: 0, rows: [], corners: 0 };
    if (!P || P.length < 3 || !S.sides) return;
    var need = sb.need, cuts = [], off = {};
    S.sides.forEach(function (s, i) {
      var w = sideW(i); if (!(w > 0)) return;
      var d = w < need ? (sb.opp[i] ? need - w : (need - w) / 2) : 0;
      off[i] = d; R.rows.push({ i: i, dir: s.dir, len: s.len, w: w, d: d, auto: sb.w[i] == null });
      if (sb.on && d > 0.01) s.edges.forEach(function (e) {
        var u = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len], o = [u[1], -u[0]], a = e.a, b = e.b;
        cuts.push([[a[0] + o[0], a[1] + o[1]], [b[0] + o[0], b[1] + o[1]], [b[0] - o[0] * d, b[1] - o[1] * d], [a[0] - o[0] * d, a[1] - o[1] * d]]);
      });
    });
    // 모퉁이: 폭 8m 미만 도로 둘이 120도보다 작게 만나면 시행령 제31조 표의 거리만큼 자른다
    if (sb.on && sb.corner) S.sides.forEach(function (s, i) {
      var n = S.sides.length, j = (i + 1) % n; if (n < 3) return;
      if (S.sides[j].len < 6 && !(sideW(j) > 0 && S.sides[j].len >= 5)) j = (j + 1) % n;
      if (j === i || off[i] == null || off[j] == null) return;
      var t = S.sides[j], w1 = Math.max(sideW(i), need), w2 = Math.max(sideW(j), need);
      if (w1 < 4 || w2 < 4 || w1 >= 8 || w2 >= 8) return;
      var cr = s.d[0] * t.d[1] - s.d[1] * t.d[0]; if (cr < 0.05) return;
      var ang = Math.acos(clamp(-(s.d[0] * t.d[0] + s.d[1] * t.d[1]), -1, 1)) * 180 / Math.PI; if (ang >= 120) return;
      var wide = (w1 >= 6 ? 1 : 0) + (w2 >= 6 ? 1 : 0), L = ang < 90 - 0.5 ? [2, 3, 4][wide] : [2, 2, 3][wide];
      var a = [s.b[0] - s.out[0] * off[i], s.b[1] - s.out[1] * off[i]], c = [t.a[0] - t.out[0] * off[j], t.a[1] - t.out[1] * off[j]];
      var k = ((c[0] - a[0]) * t.d[1] - (c[1] - a[1]) * t.d[0]) / cr, X = [a[0] + s.d[0] * k, a[1] + s.d[1] * k];
      if (Math.abs(k) > 15) return;
      cuts.push([[X[0] - s.d[0] * L, X[1] - s.d[1] * L], [X[0] + s.out[0] + t.out[0], X[1] + s.out[1] + t.out[1]], [X[0] + t.d[0] * L, X[1] + t.d[1] * L]]);
      R.corners++; R.cornerL = L;
    });
    if (!cuts.length || !window.polygonClipping) return;
    var A0 = areaOf(P), res = null;
    try { res = window.polygonClipping.difference.apply(null, [[P]].concat(cuts.map(function (c) { return [c]; }))); } catch (e) { return; }
    var ring = res && biggestRing(res); if (!ring || ring.length < 3) return;
    var A1 = areaOf(ring); if (A1 < A0 * 0.3 || A0 - A1 < 0.05) return;
    S.localPoly = ring; S.la = S.la0 * A1 / A0; R.cut = S.la0 - S.la;
  }
  function setbackHtml() {
    var sb = S.sb, R = S.sbOut; if (!sb || !R || !S.sides) return "";
    var hit = R.rows.filter(function (r) { return r.d > 0.01; });
    var state = !sb.on ? "해제" : R.cut > 0 ? "대지 −" + n1(R.cut) + "㎡" : R.rows.length ? "후퇴 없음" : "도로 확인 필요";
    var opt = [[4, "4m (보통 도로)"], [2, "2m (막다른 도로 10m 미만)"], [3, "3m (막다른 도로 10~35m)"], [6, "6m (막다른 도로 35m 이상)"]];
    return '<div class="vs-ctl"><div class="vs-ctl-head"><span>건축선 후퇴</span><b>' + state + '</b></div>' +
      '<label class="vs-check"><input type="checkbox" id="in-sb" ' + (sb.on ? "checked" : "") + ' /> 좁은 도로·모퉁이만큼 대지에서 빼고 계산</label>' +
      (hit.length || R.corners ? '<div class="vs-ctl-hint">' + hit.map(function (r) { return r.dir + "쪽 도로 " + n1(r.w) + "m → " + n2(r.d) + "m 후퇴"; }).concat(R.corners ? ["모퉁이 " + R.corners + "곳 " + R.cornerL + "m씩 자름"] : []).join(" · ") + '</div>' : '') +
      (S.roadState !== "ok" ? '<div class="vs-ctl-hint">맞닿은 도로 폭을 재지 못했습니다. 아래에 직접 넣어 주세요.</div>' : '') +
      '<details class="vf" id="vs-sb-f"' + (S.sbOpen ? " open" : "") + '><summary><b>도로 폭 확인·고치기</b><span>지적도 추정</span>' + DC.icoChev + '</summary><div class="vf-b">' +
        S.sides.map(function (s, i) {
          if (s.len < 2) return "";
          var w = sideW(i);
          return '<div class="vs-sb-r"><span>' + s.dir + '쪽 ' + n1(s.len) + 'm</span><label>도로 폭 <input type="number" min="0" max="60" step="0.1" inputmode="decimal" data-sbw="' + i + '" value="' + (w || "") + '" placeholder="없음" /> m' + (S.sb.w[i] == null && s.auto >= 20 ? " 이상" : "") + '</label>' +
            (w > 0 && w < sb.need ? '<label class="vs-check"><input type="checkbox" data-sbo="' + i + '"' + (sb.opp[i] ? " checked" : "") + ' /> 건너편이 하천·철도·경사지</label>' : "") + '</div>';
        }).join("") +
        '<div class="vs-sb-r"><span>필요한 폭</span><select id="in-sbneed">' + opt.map(function (o) { return '<option value="' + o[0] + '"' + (sb.need === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select></div>' +
        '<label class="vs-check"><input type="checkbox" id="in-sbc" ' + (sb.corner ? "checked" : "") + ' /> 모퉁이 자르기 적용</label>' +
        notes(["건축법 제46조·시행령 제31조 기준입니다. 물러난 부분은 대지면적에서 빠집니다.", "도로 폭은 지목이 도로인 땅의 지적도 도형으로 잰 값입니다. 실제 도로인데 지목이 다르면 ‘없음’으로 나옵니다. 현황측량과 구청 도로대장으로 확인하세요.", "폭 4m 미만 도로의 모퉁이는 시행령 표에 없어 4m로 넓힌 것으로 보고 계산합니다.", "지구단위계획의 건축한계선은 여기 들어 있지 않습니다. 한계선은 건물 위치만 제한하고 대지면적은 줄이지 않습니다."]) +
      '</div></details></div>';
  }

  /* ---------------- 용적률 인센티브 ----------------
     인증: 건축물의 에너지절약설계기준 별표9(합산 15%까지) · 공개공지: 서울시 건축조례 제26조 산식(1+공개공지/대지, 1.2배까지) */
  var INC_ZEB = [[0, "없음"], [11, "5등급 +11%"], [12, "4등급 +12%"], [13, "3등급 +13%"], [14, "2등급 +14%"], [15, "1등급 +15%"]];
  var INC_GREEN = [[0, "없음"], [3, "우수 +3%"], [6, "최우수 +6%"]];
  var INC_OPEN = [[0, "없음"], [5, "대지의 5%"], [10, "대지의 10%"]];
  function openOk() { return /일반주거|준주거|상업|준공업/.test(primaryZone()); }
  // 서울시 건축조례 제26조 제1항: 업무·판매·숙박·의료 등으로 쓰는 바닥면적 합계 5천㎡ 이상
  function openDuty() { var u = (S.M && S.M.useAreas) || {}; return Object.keys(u).reduce(function (s, k) { return s + (/업무|판매|숙박|의료|문화|집회|종교|운동|위락/.test(k) ? u[k] : 0); }, 0) >= 5000; }
  function incOf(p) {
    var c = p.inc || {}, cert = Math.min(15, (c.zeb || 0) + (c.green || 0)), open = openOk() ? (c.open || 0) : 0;
    var leg = 0, A = 0; (S.districts || []).forEach(function (d) { leg += (ZONE[d.name] || { far: 250 }).far * (d.area || 0); A += d.area || 0; });
    var cap = A > 0 ? leg / A * 1.2 : Infinity, want = p.farBase * (1 + cert / 100 + open / 100), far = Math.max(p.farBase, Math.min(want, cap));
    return { cert: cert, open: open, leg: A > 0 ? leg / A : Infinity, on: cert + open > 0, want: want, cap: cap, far: Math.round(far * 100) / 100, capped: want > cap + 0.01 };
  }
  function farTop(p) { return S.basis === "district" ? 1500 : incOf(p).far; }
  function incHtml() {
    var p = S.params, c = p.inc || {}, I = incOf(p);
    var head = '<div class="vs-ctl"><div class="vs-ctl-head"><span>용적률 인센티브</span><b>';
    if (S.basis === "district") return head + '계획 값 사용</b></div><div class="vs-ctl-hint">지구단위계획의 허용·상한 용적률을 직접 넣는 중이라 따로 더하지 않습니다.</div></div>';
    function sel(id, name, list, v, dis) { return '<div class="vs-field"><label>' + name + '</label><select id="' + id + '"' + (dis ? " disabled" : "") + '>' + list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (v || 0) ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select></div>'; }
    return head + (I.on ? n1(p.farBase) + "% → " + n1(I.far) + "%" : "적용 안 함") + '</b></div>' +
      '<div class="vs-inc">' + sel("in-zeb", "제로에너지 인증", INC_ZEB, c.zeb) + sel("in-green", "녹색건축 인증", INC_GREEN, c.green) + sel("in-open", "공개공지", INC_OPEN, openOk() ? c.open : 0, !openOk()) + '</div>' +
      (I.on ? '<div class="vs-ctl-hint">지상 연면적 최대 <b>+' + n0((I.far - p.farBase) / 100 * S.la) + '㎡</b> (' + n1(pyeong((I.far - p.farBase) / 100 * S.la)) + '평)' + (I.capped ? ' · 법정 상한의 1.2배에서 멈춤' : '') + '. 인증 공사비와 공개공지로 줄어드는 1층·주차 자리는 계산에 안 들어갑니다.</div>' : '') +
      (I.on && I.far > I.leg + 0.01 ? '<div class="vs-ctl-hint warn">법정 상한 ' + n1(I.leg) + '%를 넘어 건축·도시계획위원회 공동 심의가 필요합니다.</div>' : '') +
      (I.open === 5 && openDuty() ? '<div class="vs-ctl-hint warn">업무·판매 등으로 쓰는 바닥이 5,000㎡ 이상이라 공개공지가 의무일 수 있습니다. 의무면 대지의 10% 이상이어야 합니다.</div>' : '') +
      (dguInside().length ? '<div class="vs-ctl-hint warn">지구단위계획구역이라 그 계획의 인센티브 항목이 먼저입니다. 이 값은 참고로만 보세요.</div>' : '') +
      fold("계산 기준", "", notes(["인증은 제로에너지와 녹색건축을 더해 15%까지입니다(건축물의 에너지절약설계기준 별표9).", "공개공지는 서울시 건축조례 제26조 산식, 조례 용적률 × (1 + 공개공지 ÷ 대지면적)입니다. 인증과 겹쳐 받을 수 있습니다(국토계획법 제78조 제7항).", "지구단위계획구역 밖에서는 법정 상한의 1.2배까지입니다.", "완화는 심의와 인증을 거쳐야 확정됩니다. 층수·일조·높이 제한은 그대로 걸립니다."])) + '</div>';
  }

  /* ---------------- 법규 점검표: 조회·계산으로 확인한 것과 사람이 더 볼 것을 나눈다 ---------------- */
  function lawChecks() {
    var ok = [], todo = [], p = S.params, M = S.M, a = useAudit(), R = S.sbOut || { rows: [] }, D = (S.designations || []).filter(function (d) { return d.flag !== "접함"; });
    function has(re) { return D.filter(function (d) { return re.test(d.name); }).map(function (d) { return d.name; }).filter(function (x, i, r) { return r.indexOf(x) === i; }); }
    var zs = (S.districts || []).map(function (d) { return d.name; }).join(", ");
    (S.districtApprox ? todo : ok).push(["용도지역", S.districtApprox ? zs + " · 지역별 면적을 확인하지 못함" : zs]);
    ok.push(["용적률·건폐율", basisLabel() + " " + n1(p.farBase) + "% / " + n1(p.bcrBase) + "%"]);
    if (p.inc && incOf(p).on && S.basis !== "district") todo.push(["용적률 인센티브", n1(incOf(p).far) + "%로 계산함. 인증·심의를 거쳐야 확정"]);
    (a.level === "ok" ? ok : todo).push(["건축 용도", profileOf().short + " " + (a.level === "ok" ? "허용" : a.levelLabel + (a.items[0] ? ". " + a.items[0].why : ""))]);
    var nar = R.rows.filter(function (r) { return r.d > 0.01; });
    if (!R.rows.length) todo.push(["접한 도로", "도로 폭을 재지 못함. 폭 4m 이상 도로에 2m 이상 접하는지 확인"]);
    else if (nar.length || R.corners) todo.push(["건축선 후퇴", (S.sb.on ? "대지 " + n1(R.cut) + "㎡를 뺌. " : "계산에서 뺌 해제됨. ") + "지적도 추정이라 현황측량 필요"]);
    else ok.push(["건축선 후퇴", "지적도상 도로 폭 " + n1(Math.min.apply(null, R.rows.map(function (r) { return r.w; }))) + "m 이상, 후퇴 없음"]);
    var dl = M.daylight || {};
    if (dl.applies) (hOver() ? todo : ok).push(["일조 높이 제한", hOver() ? "한도 " + n1(dl.maxH) + "m를 넘음" : "한도 " + n1(dl.maxH) + "m 안"]);
    else if (p.daylight === false && isDaylightZone(primaryZone())) todo.push(["일조 높이 제한", "계산에서 해제함"]);
    else if (dl.skipped) todo.push(["일조 높이 제한", "일부만 주거지역이라 적용하지 않음"]);
    else ok.push(["일조 높이 제한", "적용 지역 아님"]);
    function hOver() { return M.hTop > dl.maxH + 0.5; }
    (M.short > 0 || (M.capOn && M.planTotal > M.parkMax) ? todo : ok).push(["주차", "계획 " + M.planTotal + "대 · " + needTxt(M) + (M.short > 0 ? ", " + M.short + "대 부족" : M.capOn && M.planTotal > M.parkMax ? ", 상한 넘음" : "")]);
    if (openOk() && openDuty()) todo.push(["공개공지", "대상 용도 바닥이 5,000㎡ 이상. 대지의 10% 이상 확보 대상인지 확인"]);
    if (!M.capOn && capAreas().length) todo.push(["주차상한제", capAreas().map(function (x) { return x[0]; }).join("·") + " 지역 안인지 확인"]);
    if (!(S.designations || []).length) todo.push(["토지이용계획", "조회하지 못함. 토지이음에서 직접 확인"]);
    else {
      var pm = has(/토지거래.*허가구역/); (pm.length ? todo : ok).push(["토지거래허가구역", pm.length ? "포함. 계약 전 구청 허가 대상인지 확인" : "조회된 지정 없음"]);
      dguInside().length ? todo.push(["지구단위계획", "포함. 기준·허용·상한 용적률, 건축한계선, 불허용도를 결정도서에서 확인"]) : ok.push(["지구단위계획", dguNear() ? "구역 경계에 접함" : "조회된 지정 없음"]);
      [["도시계획시설 저촉", /^(광로|대로|중로|소로)|도시.?군?계획.*(도로|시설)|공원$|주차장$/, "저촉된 면적은 대지에서 빠질 수 있음", true],
       ["높이·경관", /고도지구|경관지구|가로구역별|최고높이/, "높이 제한 수치 확인"], ["방화·방재지구", /방화지구|방재지구/, "내화구조·외장재 기준 확인"],
       ["문화유산", /문화|국가유산|유적|보존지역/, "주변 공사 허용기준·매장유산 조사 확인"], ["교육환경보호구역", /교육환경|절대보호|상대보호/, "숙박·유흥 용도 제한 확인"],
       ["정비·재정비", /정비구역|재정비|재개발|재건축|도시재생/, "신축 제한과 조합원 자격 확인"], ["군사·항공", /군사|비행안전|대공방어|장애물/, "높이 협의 대상 확인"],
       ["철도보호지구", /철도보호/, "굴착 전 협의"], ["과밀억제권역", /과밀억제/, "법인 취득세 중과·과밀부담금 확인"]].forEach(function (c) {
        var h = c[3] ? D.filter(function (d) { return c[1].test(d.name) && d.flag === "저촉"; }).map(function (d) { return d.name; }) : has(c[1]);
        if (h.length) todo.push([c[0], h.slice(0, 2).join(", ") + ". " + c[2]]);
      });
    }
    if (!has(/최고높이|가로구역별/).length) todo.push(["가로구역별 최고높이", "자료 없음. 구청 건축과에 확인"]);
    todo.push(["조경·대지 안의 공지", "계산에 안 들어감. 건축조례 기준 확인"]);
    return { ok: ok, todo: todo };
  }
  function renderChecks() {
    var box = $("#vs-checks"); if (!box) return;
    if (!S.ready || !S.params || !S.M || !S.M.A) { box.hidden = true; return; }
    var c = lawChecks(), was = box.querySelector("details"), open = was && was.open;
    function li(r) { return '<li><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></li>'; }
    box.hidden = false;
    box.innerHTML = '<details' + (open ? " open" : "") + '><summary><b>법규 점검표</b><span>확인함 ' + c.ok.length + ' · <em>더 확인할 것 ' + c.todo.length + '</em></span>' + DC.icoChev + '</summary>' +
      '<div class="vs-ck"><div><h3 class="todo">더 확인할 것</h3><ul>' + c.todo.map(li).join("") + '</ul></div><div><h3>확인함</h3><ul>' + c.ok.map(li).join("") + '</ul></div></div>' +
      '<p class="vs-note">공개 자료 조회와 이 화면의 계산으로 나눈 것입니다. ‘확인함’도 인허가 판단을 대신하지 않습니다.</p></details>';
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
    S.sbNext = null;
    loadDistricts().then(loadRoads).then(function () {
      if (!S.params || S.paramsAddr !== S.addr) { S.params = defaultParams(); S.paramsAddr = S.addr; }
      S.ready = true;
      updatePriceLink();
      renderAll(true);
      setStatus("필지 구성을 반영했습니다. 구성 필지 " + checkedParcels().length + "개 · 대장상 대지 " + m2p(S.la0), "ok");
    });
  }
  // 필지 1개 조회(PNU·경계·대장면적) — 재계산은 호출한 쪽에서 한 번만 한다
  function addParcelAsync(addr) {
    return lookupPnu(addr, 0, 0).then(function (base) {
      return vwData({
        data: "LP_PA_CBND_BUBUN", geomFilter: "POINT(" + base.lng + " " + base.lat + ")",
        size: 1, page: 1, geometry: "true", attribute: "true"
      }).then(function (r) {
        var f = feats(r)[0];
        var ring = f ? ringOf(f) : [];
        if (!ring.length) { var e = new Error("ring"); e.kind = "ring"; throw e; }
        return vwNed("ladfrlList", { pnu: base.pnu, numOfRows: 1, pageNo: 1 }).then(function (lr) {
          var lf = lr && lr.ladfrlVOList && lr.ladfrlVOList.ladfrlVOList && lr.ladfrlVOList.ladfrlVOList[0];
          return lf ? (parseFloat(lf.lndpclAr) || 0) : 0;
        }).catch(function () { return 0; }).then(function (la) {
          if ((S.parcels || []).some(function (p) { return p.pnu === base.pnu; })) {
            var e2 = new Error("dup"); e2.kind = "dup"; throw e2;
          }
          S.parcels.push({ pnu: base.pnu, addr: base.addr, la: la, ring: ring, checked: true });
          return true;
        });
      });
    });
  }
  function addParcel(addr) {
    setStatus("필지를 추가하는 중입니다…");
    return addParcelAsync(addr).then(function () {
      applyParcelChange();
    }).catch(function (e) {
      var kind = e && e.kind;
      if (kind === "dup") setStatus("이미 추가된 필지입니다.", "err");
      else if (kind === "ring") setStatus("필지 경계를 찾지 못했습니다. 다른 번지로 시도해 주세요.", "err");
      else setStatus("필지를 추가하지 못했습니다. 주소를 확인해 주세요.", "err");
    });
  }
  // ?addresses= 로 넘어온 추가 필지를 순서대로 붙이고 마지막에 한 번만 재계산한다
  function addParcelsFromUrl(list) {
    var rest = (list || []).slice();
    var added = 0;
    (function next() {
      var a = rest.shift();
      if (!a) { if (added) applyParcelChange(); return; }
      setStatus("추가 필지(" + a + ")를 확인하는 중입니다…");
      addParcelAsync(a).then(function () { added++; }).catch(function () {}).then(next);
    })();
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
    var A = S.la0 || S.la || 0, far = 0, bcr = 0;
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
  /* ---------------- 예상 매각대금 자동 산식 (지역 실거래 반영 · 2026-12-15 개정) -------------
     예상 매각대금(자동) = 대지면적(평) × 지역 토지 평당가 + 건축공사비 × 신축 프리미엄(1.10)
       · 지역 토지 평당가 결정 순서
         ① 동일 법정동 토지 실거래(최근 3년) 3건 이상 → 절사 중위
         ② 반경 500m(3건)·1km(5건)·1.5km(7건) 안 법정동 토지 표본 합산 중위 (대상 동 표본은 거리와 무관하게 포함)
         ③ 동일 시군구 토지 실거래 5건 이상 중위
         ④ 동일 시군구 전체 거래(건물 포함) 대지 평당가 5건 이상 중위
         ⑤ 시·도 토지 실거래 8건 이상 중위
         ⑥ 개별공시지가 평당가 × 지역 배수(구 → 시·도 → 전국 기본값)
         ⑦ 자료 없음 → 종전 용도별 기본단가(연면적 × 단가)
       · 지역 배수 = 구별 토지 실거래 평당가 ÷ 같은 필지 개별공시지가 평당가의 중위 (data/land_ppp.json > jigaFactor)
       · ①~⑤ 지역 실거래 값과 ⑥ 공시지가×배수 값이 30% 이상 벌어지면 자동 재검토로 두 값의 기하평균을 적용하고,
         화면·리포트에 `[괴리 30%↑ 자동 재검토]`와 두 값·사유를 함께 적는다.
       · 하한 = 개별공시지가 평가액 + 건축공사비 (어떤 경우에도 이보다 낮게 역전되지 않게)
     ※ 2026-12-31부터 이 자동 산식은 화면·리포트 어디에도 쓰지 않는다(공사비가 오르면 매각가도 오르는 순서 오류).
       매각가는 직접 넣은 값만 쓰고, 비우면 미입력이다. 아래 함수는 산식을 바꿀 때까지 호출하지 않고 남겨 둔다.
     실거래 좌표는 국토부 공개자료에 필지 좌표가 없어 법정동 중심으로 제공되므로, 반경 검색은
     ‘법정동 중심까지의 거리’로 근사한다(표시 문구에도 근거를 그대로 적는다). */
  var SELL_PREMIUM = 1.10;      // 신축 프리미엄(공사비 대비)
  var SELL_JIGA_FACTOR = 2.1;   // 지역 배수를 못 쓸 때의 전국 기본 배수
  var REVIEW_GAP = 0.30;        // 지역 실거래값 ↔ 공시지가×배수 괴리 자동 재검토 기준
  var LAND = null, LAND_P = null;   // data/land_ppp.json (지역 토지 평당가 지수)

  function loadLandIndex() {
    if (LAND_P) return LAND_P;
    LAND_P = DC.fetchData("land_ppp.json")
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) {
        LAND = j;
        return j;
      });
    return LAND_P;
  }

  // 표본 5건 이상이면 상·하위 10%를 절사한 중위값 (scripts/build_land_ppp.py 와 같은 규칙)
  function trimMedian(vals) {
    var a = (vals || []).filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; });
    var n = a.length;
    if (!n) return 0;
    var k = Math.floor(n * 0.1);
    if (n >= 5 && k >= 1) a = a.slice(k, n - k);
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function sidoOf(addr, sgEntry) {
    if (sgEntry && sgEntry[1]) return sgEntry[1];
    var a = String(addr || "");
    if (/서울/.test(a)) return "서울";
    if (/인천/.test(a)) return "인천";
    if (/경기/.test(a)) return "경기";
    return "";
  }

  // 대상지의 법정동·시군구를 지수에서 찾는다 (PNU 우선, 없으면 주소 문자열)
  function landScope() {
    var out = { dong: "", dongEntry: null, sg: "", sgEntry: null };
    if (!LAND) return out;
    var addr = String(S.addr || "");
    var code = (S.pnu && String(S.pnu).length >= 10) ? String(S.pnu).slice(0, 10) : "";
    if (code && LAND.dongs[code]) {
      out.dong = code; out.dongEntry = LAND.dongs[code];
    } else {
      // 주소에 동명이 있으면 그 동으로 (같은 시군구 우선)
      var keys = Object.keys(LAND.dongs);
      for (var i = 0; i < keys.length && !out.dongEntry; i++) {
        var e = LAND.dongs[keys[i]];
        var sgN = (LAND.sgg[e[1]] || [])[0] || "";
        if (e[0] && addr.indexOf(e[0]) >= 0 && (!sgN || addr.indexOf(sgN) >= 0)) {
          out.dong = keys[i]; out.dongEntry = e;
        }
      }
    }
    if (out.dongEntry) out.sg = out.dongEntry[1];
    else if (code.length >= 5 && LAND.sgg[code.slice(0, 5)]) out.sg = code.slice(0, 5);
    if (!out.sg || !LAND.sgg[out.sg]) {
      // 시군구명으로 보정
      var sk = Object.keys(LAND.sgg);
      for (var j = 0; j < sk.length && !LAND.sgg[out.sg]; j++) {
        if (LAND.sgg[sk[j]][0] && addr.indexOf(LAND.sgg[sk[j]][0]) >= 0) out.sg = sk[j];
      }
    }
    out.sgEntry = (out.sg && LAND.sgg[out.sg]) || null;
    return out;
  }

  // 지역 토지 평당가(만원/평)와 그 근거
  function landLevel() {
    if (!LAND) return null;
    var sc = landScope(), d = sc.dongEntry;
    // ① 동일 법정동 토지 3건 이상
    if (d && d[4] && d[4].length >= 3) {
      return { ppp: trimMedian(d[4]), tier: "dong", n: d[4].length, label: d[0] + " 토지 " + d[4].length + "건" };
    }
    // ② 반경 확장 (대상 동 표본은 거리와 무관하게 포함)
    if (S.lat && S.lng) {
      var ladder = [[500, 3], [1000, 5], [1500, 7]];
      for (var i = 0; i < ladder.length; i++) {
        var R = ladder[i][0], need = ladder[i][1];
        var pool = (d && d[4]) ? d[4].slice() : [], cnt = pool.length ? 1 : 0;
        Object.keys(LAND.dongs).forEach(function (k) {
          if (k === sc.dong) return;
          var e = LAND.dongs[k];
          if (!e[4] || !e[4].length) return;
          if (DC.haversine(S.lat, S.lng, e[2], e[3]) <= R) { pool = pool.concat(e[4]); cnt++; }
        });
        if (pool.length >= need) {
          return {
            ppp: trimMedian(pool), tier: "radius", n: pool.length, radius: R, dongs: cnt,
            label: "반경 " + (R < 1000 ? R + "m" : (R / 1000) + "km") + " 내 법정동 " + cnt + "곳 토지 " + pool.length + "건"
          };
        }
      }
    }
    // ③ 시군구 토지
    if (sc.sgEntry && sc.sgEntry[2] >= 5) {
      return { ppp: sc.sgEntry[3], tier: "sgg", n: sc.sgEntry[2], label: sc.sgEntry[0] + " 토지 " + sc.sgEntry[2] + "건" };
    }
    // ④ 시군구 전체 거래(건물 포함) 대지 평당가
    if (sc.sgEntry && sc.sgEntry[4] >= 5) {
      return { ppp: sc.sgEntry[5], tier: "sggAll", n: sc.sgEntry[4], label: sc.sgEntry[0] + " 전체 거래 " + sc.sgEntry[4] + "건" };
    }
    // ⑤ 시·도 토지
    var sido = sidoOf(S.addr, sc.sgEntry);
    var sd = (sido && LAND.sido[sido]) || null;
    if (sd && sd[0] >= 8) {
      return { ppp: sd[1], tier: "sido", n: sd[0], label: sido + " 토지 " + sd[0] + "건" };
    }
    return null;
  }

  // 공시지가 → 시세 환산 배수 (구 → 시·도 → 전국 기본값)
  function jigaFactor(sc) {
    var jf = (LAND && LAND.jigaFactor) || null;
    var dflt = (jf && jf.default) || SELL_JIGA_FACTOR;
    if (!jf) return { f: dflt, scope: "all", n: 0, label: "전국 기본" };
    var sg = sc && sc.sg;
    if (sg && jf.sgg && jf.sgg[sg]) {
      return { f: jf.sgg[sg][0], n: jf.sgg[sg][1], scope: "sgg",
               label: ((LAND.sgg[sg] || [])[0] || "해당 구") + " 배수" + (jf.sgg[sg][1] ? " " + jf.sgg[sg][1] + "건" : "") };
    }
    var sido = sidoOf(S.addr, sc && sc.sgEntry);
    if (sido && jf.sido && jf.sido[sido]) {
      return { f: jf.sido[sido][0], n: jf.sido[sido][1], scope: "sido", label: sido + " 배수 " + jf.sido[sido][1] + "건" };
    }
    return { f: dflt, scope: "all", n: 0, label: "전국 기본" };
  }

  // 자동 매각대금 계산 (S.M·S.params 필요). 만원 단위로 계산하고 억원으로 반올림해 돌려준다.
  function autoSaleParts() {
    var M = S.M, p = S.params;
    if (!M || !p || !p.biz) return null;
    var prof = MAIN_USE[p.mainUse] || MAIN_USE.mixed;
    var groundP = pyeong(M.farArea || 0);
    var underP = pyeong(M.bTotal || 0) * 0.85;    // 지하 굴착 환산(층고 4m 기준 근사) — 사업수지 공사비와 같은 기준
    var totalP = groundP + underP;
    var buildMan = totalP * (p.biz.unit || 0);    // 만원
    var landP = pyeong(M.A || S.la || 0);         // 평
    var jigaPpp = (S.jiga && S.la) ? (S.jiga * PY / 10000) : 0;   // 만원/평
    var out = {
      groundP: groundP, underP: underP, totalP: totalP, buildMan: buildMan, landP: landP,
      jigaPpp: jigaPpp, premium: SELL_PREMIUM, tier: "", label: "", n: 0, radius: 0, dongs: 0,
      landValue: 0, buildValue: 0, floorLand: (S.jiga && S.la) ? (S.jiga * S.la / 1e4) : 0
    };
    var lv = landLevel();
    var jf = jigaFactor(landScope());
    out.jf = jf;
    var rPpp = (lv && lv.ppp > 0) ? lv.ppp : 0;          // 지역 실거래 기반 평당가
    var jPpp = jigaPpp > 0 ? jigaPpp * jf.f : 0;          // 공시지가 × 지역 배수
    var usePpp = 0;
    if (rPpp && jPpp) {
      var gap = Math.abs(rPpp - jPpp) / Math.max(rPpp, jPpp);
      if (gap >= REVIEW_GAP) {
        // 재검토: 두 기준이 30% 이상 벌어지면 어느 한쪽도 신뢰하기 어려우므로
        //       두 값의 기하평균(비율의 중간)으로 보정한다. 낮은 쪽에 가깝게 붙어 보수적이다.
        var ratio = Math.max(rPpp, jPpp) / Math.min(rPpp, jPpp);
        usePpp = Math.sqrt(rPpp * jPpp);
        out.tier = "review";
        out.review = { gap: gap, region: rPpp, jiga: jPpp, factor: jf.f, scope: jf.label, base: lv.tier, n: lv.n, ratio: ratio };
        out.label = "지역 실거래 " + pppText(rPpp) + " · 공시지가×" + jf.f + " " + pppText(jPpp);
        out.n = lv.n; out.radius = lv.radius || 0; out.dongs = lv.dongs || 0;
      } else {
        usePpp = rPpp;
        out.tier = lv.tier; out.label = lv.label; out.n = lv.n; out.radius = lv.radius || 0; out.dongs = lv.dongs || 0;
      }
    } else if (rPpp) {
      usePpp = rPpp;
      out.tier = lv.tier; out.label = lv.label; out.n = lv.n; out.radius = lv.radius || 0; out.dongs = lv.dongs || 0;
    } else if (jPpp) {
      usePpp = jPpp;
      out.tier = "jiga";
      out.label = "공시지가 " + DC.fmtPpp(jigaPpp) + " × " + jf.f;
    }
    if (usePpp > 0 && landP > 0) {
      out.lppp = usePpp;
      out.landValue = landP * usePpp;
      out.buildValue = buildMan * SELL_PREMIUM;
      out.auto = Math.round((out.landValue + out.buildValue) / 1e4);   // 억원
      out.mode = "region";
    } else {
      out.areaP = pyeong(plannedFarArea(p));
      out.byUse = Math.round(out.areaP * prof.sale / 1e4);
      out.auto = out.byUse;
      out.mode = "use";
      out.tier = "use";
      out.label = "용도별 기본단가";
    }
    out.floor = Math.round((out.floorLand + buildMan) / 1e4);
    out.floorApplied = out.floor > out.auto;
    out.sell = out.floorApplied ? out.floor : out.auto;
    return out;
  }

  // 평당가 표기 — 억 단위는 소수 둘째 자리까지 (자동 산식 근거용)
  function pppText(v) {
    if (!v || isNaN(v) || v <= 0) return "-";
    if (v >= 10000) return (v / 10000).toFixed(2) + "억/평";
    return n0(v) + "만/평";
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
    p.biz.sellAuto = true;   // 용도가 바뀌면 매각가는 미입력으로 되돌린다
    p.biz.sell = 0;
    fitFloors(p);
    p.uses = floorUsesFor(key, p.floors);
  }
  function applyBasis(b) {
    S.basis = b;
    var p = S.params;
    if (!p) return;
    p.inc = null;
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
    // 주차상한제: 주택·오피스텔은 별표2 그대로, 나머지는 별표3 최고한도. 용도별 첫째 자리까지 구해 더한다(별표3 비고 5·7)
    out.capOn = !!(p.parkCap && capAreas().length);
    if (out.capOn) {
      var capNon = 0, dwellN = 0;
      needDetail.forEach(function (d) {
        if (!d.rate) { dwellN += d.count; return; }
        d.capRate = CAP_RATE[d.use] || 268;   // 지하 근생·업무(추정)는 일반 기준과 같이 근생으로 본다
        d.cap = Math.floor(d.area / d.capRate * 10) / 10; capNon += d.cap;
      });
      var capRaw = capNon + Math.floor(dwellN * 10) / 10;
      out.parkMax = capRaw < 1 ? 0 : Math.floor(capRaw + 0.5);
      out.needGeneral = need;
      need = Math.min(out.parkMax, Math.floor(dwellN + 0.5) + (capNon >= 1 ? 1 : 0));   // 최소: 주택분 + 교통약자·긴급·화물 구획 1대(비고 10)
    }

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
    if (out.capOn && planTotal > out.parkMax) out.warnings.push("주차상한 " + out.parkMax + "대를 " + (planTotal - out.parkMax) + "대 넘습니다. 지하 주차 면적을 줄일 수 있습니다.");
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
        " · 대지 " + m2p(S.la0) + (S.jimok ? " · 지목 " + S.jimok : "");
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
    renderChecks();
    syncBizInputs();
  }

  function renderKpis() {
    var M = S.M, box = $("#vs-kpis");
    var emptyCard = $("#vs-empty-card");
    var headActions = $("#vs-head-actions");
    if (headActions) headActions.classList.toggle("is-empty", !S.ready);
    if (!M || !S.ready) {
      if (box) { box.hidden = true; box.innerHTML = ""; }
      if (emptyCard) emptyCard.hidden = false;
      return;
    }
    if (emptyCard) emptyCard.hidden = true;
    if (box) box.hidden = false;
    var farCls = M.far > M.farLimit + 0.05 ? "warn" : "";
    var sb = $("#vs-searchbox");
    if (sb && !S.findOpen) sb.hidden = true;
    box.innerHTML =
      '<div class="vs-sum-top"><span>연면적 (지상+지하)</span><strong class="num">' + n1(pyeong(M.total)) + '평</strong><em class="num">' + n0(M.total) + '㎡</em></div>' +
      '<div><span>대지면적</span><strong class="num">' + n1(pyeong(M.A)) + '평</strong><em class="num">' + n0(M.A) + '㎡' + (S.sbOut && S.sbOut.cut > 0 ? ' · 후퇴 −' + n1(S.sbOut.cut) + '㎡' : '') + '</em></div>' +
      '<div><span>건축면적 · 건폐율 ' + DC.fmtPct(M.bcr) + '</span><strong class="num">' + n1(pyeong(M.foot)) + '평</strong><em class="num">' + n0(M.foot) + '㎡</em></div>' +
      '<div class="' + farCls + '"><span>용적률 (상한 ' + DC.fmtPct(M.farLimit) + ')</span><strong class="num">' + DC.fmtPct(M.far) + '</strong></div>' +
      '<div class="' + (M.short > 0 || (M.capOn && M.planTotal > M.parkMax) ? "warn" : "") + '"><span>주차 (계획 / ' + (M.capOn ? "상한" : "법정") + ')</span><strong class="num">' + M.planTotal + ' / ' + (M.capOn ? M.parkMax : M.need) + '대</strong></div>';
  }

  // 면적 단위 토글 (평 ↔ ㎡)
  function areaUnit() { return S.areaUnit === "m2" ? "m2" : "pyeong"; }
  function areaTxt(m2) {
    if (m2 == null || isNaN(m2)) return "-";
    if (areaUnit() === "m2") return n0(m2) + "㎡";
    return n1(pyeong(m2)) + "평";
  }
  function bindAreaUnit() {
    var box = $("#vs-area-unit");
    if (!box) return;
    $$("#vs-area-unit button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-u") === areaUnit());
      b.onclick = function () {
        S.areaUnit = b.getAttribute("data-u");
        renderAreaTable();
      };
    });
  }

  function renderParamsSummary() {
    // 카드 헤드의 요약줄(지상·지하 층수·용적률)은 바로 아래 조절값과 같은 숫자라 걱정었다 — 섹션 이름만 둔다
    var M = S.M;
    if (!M) return;
    var ps = $("#vs-params-sum");
    if (ps) ps.textContent = "";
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
    var fit = '<span class="vs-fit ' + fitCls + '">' + fitTxt + '</span>';
    meta.innerHTML =
      '<div class="vs-ub-line">' + (audit.level === "ok" ? '' : fit) + '<em>' + esc(prof.short) + ' 기준 · 지상 ' + p.floors + 'F · 1F ' + n1(p.f1Height) + 'm</em>' +
        '<button type="button" id="vs-ub-more" aria-expanded="' + !!S.ubOpen + '">조건 ' + DC.icoChev + '</button></div>' +
      '<div class="vs-ub-all"' + (S.ubOpen ? '' : ' hidden') + '>' + (audit.level === "ok" ? fit : '') +
        '<span>기준층 ' + n1(p.floorHeight) + 'm</span>' +
        '<span>코어 ' + n1(prof.core * 100) + '%</span>' +
        '<span>' + esc(prof.park) + '</span>' +
        '<span>최대 ' + floorCeiling(p) + 'F</span></div>';
    $("#vs-ub-more").onclick = function () { S.ubOpen = !S.ubOpen; renderUsebar(); $("#vs-ub-more").focus(); };
    var sw = $("#vs-legend-floor");
    if (sw) sw.style.background = "#" + ("000000" + prof.c3d.toString(16)).slice(-6);
  }

  function useZoneWarnings() {
    var p = S.params;
    if (!p || !S.ready) return [];
    var out = [];
    var pz = primaryZone();
    if (S.dgu && dguInside().length) out.push("지구단위계획구역 지정 필지입니다. 기준·허용·상한 용적률과 건폐율을 [법규] 탭의 ‘지구단위 입력’에 넣어 확인하세요.");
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
    var di = dguInside(), dguTxt = di.length ? "지구단위계획구역" : dguNear() ? "지구단위계획구역 인접" : "";
    var rest = list.filter(function (t) { return !/^지구단위계획구역/.test(t); });
    box.hidden = !dguTxt && !rest.length;
    box.innerHTML = (dguTxt ? '<button type="button" class="vs-dl" id="vs-go-dgu"><span><b>' + dguTxt + '</b> · ' + (di.length ? (S.basis === "district" ? '직접 입력한 용적률 ' + DC.fmtPct(S.params.farLimit) + ' 적용' : '용적률 직접 입력 필요') : '편입 여부 확인 필요') + '</span><em>' + (S.basis === "district" ? '수정' : '입력') + ' ›</em></button>' : '') +
      (rest.length ? '<ul class="vs-notice-list">' + rest.map(function (t) { return '<li><b>확인</b> ' + esc(t) + '</li>'; }).join("") + '</ul>' : '');
    var go = $("#vs-go-dgu");
    if (go) go.onclick = function () {
      if (S.basis !== "district") { applyBasis("district"); renderControls(); refreshLive(); renderNotices(); }
      scrollToPanel("law");
    };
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
    var want = hasDirectSell(b) ? b.sell : 0;
    // 칸에 커서가 있어도 계산에 쓰는 값과 다르면 맞춘다(용도 변경·저장안 불러오기 뒤 예전 숫자가 남지 않게)
    if (s && (document.activeElement !== s || (parseFloat(s.value) || 0) !== want)) s.value = want || "";
  }

  function renderLand() {
    var box = $("#vs-panel-land");
    var cs = checkedParcels();
    var rows = [
      ["지번", esc(S.addr || "-")],
      ["공부 대지면적 (대장상 면적)", m2p(S.la0)],
      S.sbOut && S.sbOut.cut > 0 ? ["건축선 후퇴 뒤 대지면적", m2p(S.la)] : null,
      ["지목", esc(S.jimok || "-")],
      ["개별공시지가", S.jiga ? (function () {
        var ppp = S.jiga * PY / 10000;   // 만원/평
        return DC.fmtPpp(ppp) + ' <small class="m2-sub">(' + n0(S.jiga) + '원/㎡' + (S.jigaYear ? ' · ' + S.jigaYear : '') + ')</small>';
      })() : "-"],
      ["공시지가 기준 평가액", S.jiga ? eok(S.jiga * S.la0 / 10000) : "-"],
      ["기존 건물", S.bldg ? [S.bldg.ba ? m2p(S.bldg.ba) : null, S.bldg.yb ? S.bldg.yb + "년" : null, S.bldg.fl && S.bldg.fl !== "0/0" ? (function () { var a = S.bldg.fl.split("/"); return "지상 " + a[1] + "층·지하 " + a[0] + "층"; })() : null, S.bldg.note || null].filter(Boolean).join(" · ") || "-" : "-"]
    ].filter(Boolean);
    var zoneHtml = zoneLimits().map(function (d) {
      return '<div class="vs-zone"><em>' + n1(pyeong(d.area)) + '평</em><b>' + esc(d.name) + '</b>' +
        '<span>' + n0(d.area) + '㎡ · 건폐율 ' + d.bcr + '% · 용적률 ' + d.far + '% (' + esc(basisLabel()) + ')</span></div>';
    }).join("") || '<div class="vs-note">용도지역 정보를 확인하지 못했습니다.</div>';

    // 같은 지정은 이름으로 묶고, '포함'만 기본 노출 · '접함/저촉'은 접어서 보여준다
    var dGroups = {};
    var dOrder = [];
    (S.designations || []).filter(function (x) {
      return x.name && !/^도시지역$/.test(x.name);
    }).forEach(function (x) {
      var base = String(x.name).replace(/\s*(포함|접함|저촉)\s*$/, "").trim();
      var g = dGroups[base];
      if (!g) { g = dGroups[base] = { name: base, flags: {}, dates: {}, hasInside: false }; dOrder.push(base); }
      g.flags[x.flag || "-"] = true;
      if (x.date) g.dates[x.date] = true;
      if (x.flag === "포함") g.hasInside = true;
    });
    var dBaseDates = [];
    function desigRow(g) {
      var flags = Object.keys(g.flags).map(function (f) {
        var cls = f === "저촉" ? "touch" : (f === "포함" ? "in" : "near");
        return '<span class="vs-pill ' + cls + '">' + esc(f) + '</span>';
      }).join("");
      Object.keys(g.dates).forEach(function (d) { if (dBaseDates.indexOf(d) < 0) dBaseDates.push(d); });
      return '<div class="vs-desig-group"><b>' + esc(g.name) + '</b><span class="vs-desig-flags">' + flags + '</span></div>';
    }
    var insideG = dOrder.filter(function (k) { return dGroups[k].hasInside; });
    var nearG = dOrder.filter(function (k) { return !dGroups[k].hasInside; });
    var desig = insideG.map(function (k) { return desigRow(dGroups[k]); }).join("") ||
      '<div class="vs-note">포함 지정 내역이 없습니다.</div>';
    if (nearG.length) {
      desig += fold("인접 지정 " + nearG.length + "건 보기", "", nearG.map(function (k) { return desigRow(dGroups[k]); }).join(""));
    }

    box.innerHTML =
      '<div class="vs-parcel-box">' +
        '<div class="vs-parcel-head"><b>선택한 토지</b><span>' + cs.length + '필지 · 대장상 ' + m2p(S.la0) + '</span></div>' +
        '<div class="vs-parcel-list">' +
          ((S.parcels || []).map(function (p, i) {
            return '<label class="vs-parcel-item' + (p.checked ? ' on' : '') + '">' +
              '<input type="checkbox" data-parcel="' + i + '" ' + (p.checked ? 'checked' : '') + ' />' +
              '<span><b>' + esc(p.addr || "-") + '</b><small>' + (p.la ? m2p(p.la) : '면적 미확인') + '</small></span></label>';
          }).join("") || '<div class="vs-note">선택한 필지가 없습니다. 지도에서 필지를 클릭하세요.</div>') +
        '</div>' +
        '<div class="vs-pl-act"><button type="button" id="vs-parcel-add">＋ 필지 추가</button>' +
          ((S.parcels || []).length > 1 || cs.length !== (S.parcels || []).length ? '<button type="button" id="vs-parcel-auto">처음 필지로</button><button type="button" id="vs-parcel-clear">모두 해제</button>' : '') + '</div>' +
      '</div>' +
      '<div class="vs-sec-title">선택한 토지 기본정보</div>' +
      '<div class="vs-def"><dt>구성 필지</dt><dd>' + cs.length + '필지</dd></div>' +
      rows.map(function (r, i) {
        return '<div class="vs-def"><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>';
      }).join("") +
      '<div class="vs-def"><dt>지구단위계획</dt><dd>' + (dguInside().length ? '포함 · ' + esc(dguInside().map(function (d) { return d.name; }).join(", ")) : (dguNear() ? '접함(경계 인접)' : '해당 없음')) + '</dd></div>' +
      (S.dgu.length ? '<div class="vs-def"><dt>지구단위계획 상한 용적률</dt><dd>법정용적률의 2배 이하</dd></div>' : '') +
      (zoneLimits().length > 1 || S.districtApprox ? '<div class="vs-sec-title">용도지역 · 편입 면적</div>' + zoneHtml : '') +
      '<div class="vs-sec-title">용도지구 · 구역 · 기타 지정</div>' +
      (desig || '<div class="vs-note">지정 내역이 없습니다.</div>') +
      fold("기준·출처 보기", dBaseDates.length ? "기준일 " + esc(DC.fmtDate(dBaseDates.sort().slice(-1)[0])) : "",
        '<div class="vs-def"><dt>PNU (필지 고유번호)</dt><dd>' + esc(S.pnu) + '</dd></div>' +
        (S.dgu.length ? '<div class="vs-def"><dt>지구단위계획 기준·허용 용적률</dt><dd>확인 필요(직접 입력)</dd></div>' : '') +
        notes([
          S.dgu.length ? "지구단위계획구역 포함·접함 여부에 따라 건폐율·용적률·높이 기준이 달라집니다. [법규] 탭의 ‘지구단위 입력’에 기준·허용·상한을 넣어 비교하세요." : "",
          "2필지 이상을 체크하면 하나의 건축 대지로 합쳐 용도지역 편입 면적으로 계산합니다.",
          S.districtApprox ? "용도지역별 면적 배분을 확인하지 못해 전체 대지를 대표 용도지역으로 계산했습니다." : "용도지역별 면적은 VWorld 용도지역 도형과 필지 경계의 교차 면적이고, 건폐율·용적률은 " + esc(basisLabel()) + " 기준 면적 가중평균입니다.",
          "출처: VWorld 토지이용계획 속성. ‘포함·저촉’은 원문 표기 그대로입니다."
        ]));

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
  }

  function renderBuilding() {
    var M = S.M, box = $("#vs-panel-building");
    if (!M) return;
    var coreName = (CORE_TYPES[S.params.coreType] || CORE_TYPES.normal);
    var useTxt = Object.keys(M.useAreas).map(function (u) {
      return u + " " + n0(pyeong(M.useAreas[u])) + "평";
    }).join(" · ");
    box.innerHTML =
      '<div class="vs-sec-title">신축 계획 개요</div>' +
      '<div class="vs-def"><dt>계획 용도</dt><dd>' + esc(profileOf().label) + '</dd></div>' +
      '<div class="vs-def"><dt>층수</dt><dd>지상 ' + S.params.floors + '층 / 지하 ' + S.params.basement + '층</dd></div>' +
      (M.warnings.length ? '<div class="vs-def"><dt>계획 상태</dt><dd class="wn">확인 필요 ' + M.warnings.length + '건</dd></div>' : '') +
      fold("상세 항목 더 보기", "면적·주차·높이",
        (M.warnings.length ? '' : '<div class="vs-def"><dt>계획 상태</dt><dd>상한 이내</dd></div>') +
        '<div class="vs-def"><dt>건축면적</dt><dd>' + p2m(M.foot) + '</dd></div>' +
        '<div class="vs-def"><dt>전체 연면적</dt><dd>' + p2m(M.total) + '</dd></div>' +
        '<div class="vs-def"><dt>건폐율 / 용적률</dt><dd>' + n2(M.bcr) + '% / ' + n2(M.far) + '%</dd></div>' +
        '<div class="vs-def"><dt>주차</dt><dd>지상 ' + M.groundStalls + ' / 지하 ' + M.underCap + ' · 총 ' + M.planTotal + '대</dd></div>' +
        '<div class="vs-def"><dt>전용률(가정)</dt><dd>' + Math.round(profileOf().eff * 100) + '% · 코어율 ' + n1(profileOf().core * 100) + '%</dd></div>' +
        '<div class="vs-def"><dt>용적률 산정면적</dt><dd>' + p2m(M.farArea) + '</dd></div>' +
        '<div class="vs-def"><dt>전용(추정)</dt><dd>' + p2m(M.netGround) + '</dd></div>' +
        '<div class="vs-def"><dt>지상 코어</dt><dd>' + p2m(M.coreTotal) + ' · 층당 ' + n0(M.core) + '㎡</dd></div>' +
        '<div class="vs-def"><dt>높이</dt><dd>' + n1(M.hTop) + 'm / 지하 ' + n1(M.hBot) + 'm</dd></div>' +
        '<div class="vs-def"><dt>코어 구성</dt><dd>' + esc(coreName.name) + '</dd></div>' +
        notes(["전용·공용 구분은 코어와 주차 배치를 반영한 개략값이며 구조·설비는 정해지지 않았습니다."])) +
      '<div class="vs-sec-title">계획 용도 구성</div>' +
      '<p class="vs-note" style="margin-top:0">' + esc(useTxt || "-") + '</p>';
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
      '<div class="vs-sec-title">산정 근거</div>' +
      '<div class="vs-gauge">' +
        '<div><span>용적률 상한</span><strong>' + DC.fmtPct(M.farLimit) + '</strong><em>현재 ' + DC.fmtPct(M.far, 0) + ' · ' + (M.farLimit - M.far >= -0.05 ? '여유 ' + n0(Math.max(0, M.farLimit - M.far)) : '초과 ' + n0(M.far - M.farLimit)) + '%p</em>' +
          '<div class="vs-meter"><i class="' + (M.far > M.farLimit + .05 ? "over" : M.far > M.farLimit - 1 ? "warn" : "") + '" style="width:' + clamp(M.far / Math.max(1, M.farLimit) * 100, 0, 100) + '%"></i></div></div>' +
        '<div><span>건폐율 상한</span><strong>' + DC.fmtPct(M.bcrLimit) + '</strong><em>현재 ' + DC.fmtPct(M.bcr) + ' · ' + (M.bcrLimit - M.bcr >= -0.05 ? '여유 ' + n1(Math.max(0, M.bcrLimit - M.bcr)) : '초과 ' + n1(M.bcr - M.bcrLimit)) + '%p</em>' +
          '<div class="vs-meter"><i style="width:' + clamp(M.bcr / Math.max(1, M.bcrLimit) * 100, 0, 100) + '%"></i></div></div>' +
      '</div>' +
      '<div class="vs-sec-title">검토 메모</div>' +
      notes(list.slice(0, 3).map(esc)) +
      (list.length > 3 ? fold("메모 " + (list.length - 3) + "개 더 보기", "일조권·코어·지하주차", notes(list.slice(3).map(esc))) : '') +
      fold("주차 산정 내역", M.capOn ? "상한 " + M.parkMax + "대" : "법정 " + M.need + "대",
        '<div class="vs-table-wrap"><table class="vs-table" style="min-width:0"><thead><tr><th>용도</th><th>면적(㎡)</th><th>기준</th><th>필요(대)</th></tr></thead><tbody>' +
        M.needDetail.map(function (d) {
          return '<tr><td>' + esc(d.use) + '</td><td>' + n0(d.area) + '</td><td>' + esc(d.cap != null ? d.capRate + "㎡" : d.rateTxt || (d.rate + "㎡")) + '</td><td>' + n1(d.cap != null ? d.cap : d.count) + '</td></tr>';
        }).join("") +
        '<tr class="sum"><td>합계</td><td>' + n0(M.needDetail.reduce(function (s, d) { return s + d.area; }, 0)) + '</td><td>-</td><td>' + (M.capOn ? M.parkMax : M.need) + '</td></tr>' +
        '</tbody></table></div>' +
        notes(M.capOn ? ["서울시 주차장 설치 및 관리 조례 제21조·별표3의 최고한도입니다. 주거는 별표2 기준을 그대로 더했습니다.", "지역 경계, 역사·환승센터 특례, 지구단위계획 완화는 별도 확인이 필요합니다."] : ["서울시 주차장 설치 및 관리 조례 별표2 기준입니다. 소수점 0.5 이상을 1대로 봅니다(합계 " + n1(M.needRaw) + "대 → " + M.need + "대). 주거는 세대·호실 기준입니다.", "설치제한지역·역세권 완화·주차상한제·기계식 인정특례는 별도 확인이 필요합니다."]));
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
    var farMax = Math.max(50, Math.round(farTop(p) * 100) / 100);
    var bcrMax = S.basis === "district" ? 90 : Math.max(10, Math.round(p.bcrBase * 100) / 100);
    $("#vs-panel-scale").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지상 층수</span><b id="lbl-floors">' + p.floors + '층</b></div>' +
        '<input type="range" class="vs-range" id="in-floors" min="1" max="' + capF + '" value="' + p.floors + '">' +
        '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하 층수</span><b id="lbl-basement">' + p.basement + '층</b></div>' +
        '<input type="range" class="vs-range" id="in-basement" min="0" max="6" value="' + p.basement + '"></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>용적률 상한</span><b><span id="lbl-far">' + n2(p.farLimit) + '</span>%</b></div>' +
        '<input type="range" class="vs-range" id="in-far" min="50" max="' + farMax + '" step="0.01" value="' + p.farLimit + '">' +
        '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>건폐율 상한</span><b><span id="lbl-bcr">' + n2(p.bcrLimit) + '</span>%</b></div>' +
        '<input type="range" class="vs-range" id="in-bcr" min="10" max="' + bcrMax + '" step="0.01" value="' + p.bcrLimit + '">' +
        '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>저층 넓게 쓰기</span></div>' +
        '<div class="vs-seg" data-seg="lowZone">' +
          [1, 2, 3].map(function (n) { return '<button type="button" data-v="' + n + '" class="' + (p.lowZone === n ? "on" : "") + '">' + (n === 1 ? "1층만" : "1~" + n + "층") + '</button>'; }).join("") +
        '</div>' +
        '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>위층 바닥 비율</span><b id="lbl-upper">' + p.upperRatio + '%</b></div>' +
        '<input type="range" class="vs-range" id="in-upper" min="40" max="100" step="1" value="' + p.upperRatio + '">' +
        '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하 바닥 비율</span><b id="lbl-bratio">' + p.basementRatio + '%</b></div>' +
        '<input type="range" class="vs-range" id="in-bratio" min="50" max="100" step="1" value="' + p.basementRatio + '">' +
        '</div>' +
      fold("빠른 비교 · 기준 보기", "최대 " + capF + "층",
        '<div class="vs-seg"><button type="button" data-preset="max">용적률 최대</button>' +
          '<button type="button" data-preset="minbase">지하 최소화</button>' +
          '<button type="button" data-preset="park">주차 우선</button>' +
          '<button type="button" data-preset="reset">첫 제안으로</button></div>' +
        notes([
          "법정 한도 안에서 최대 <b>" + capF + "층</b>까지 조절됩니다 (" + esc(capWhy.join(" · ")) + ").",
          "용적률·건폐율 기본값은 " + esc(basisLabel()) + " 상한의 면적 가중평균(" + n2(p.farBase) + "% / " + n2(p.bcrBase) + "%)이고 이 값을 넘길 수 없습니다. 지구단위계획 완화값은 [법규] 탭에서 입력하세요.",
          "저층 넓게 쓰기는 고른 층까지 건폐율만큼 넓게 쓰고, 그 위층은 1층 바닥 대비 ‘위층 바닥 비율’을 적용합니다. 지하 바닥 비율은 대지면적 대비입니다."
        ]));

    /* 용도 */
    var prof = profileOf();
    var floorRows = [];
    for (var f = S.params.floors; f >= 1; f--) {
      var cur = p.uses[f - 1] || "업무시설(사무소)";
      floorRows.push('<div class="vs-def"><dt>' + f + 'F · ' + n1(pyeong(M.floorAreas[f - 1] || 0)) + '평</dt>' +
        '<dd style="flex:1;text-align:right"><select data-use="' + f + '" class="vs-use-sel fs-label" style="height:28px; border:1px solid var(--line); border-radius:6px; max-width:150px">' +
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
        '</div>' +
      useAuditHtml() +
      '<div class="vs-use-kv">' +
        '<div><span>1F 층고</span><b>' + n1(p.f1Height) + 'm</b></div>' +
        '<div><span>기준층 층고</span><b>' + n1(p.floorHeight) + 'm</b></div>' +
        '<div><span>코어율</span><b>' + n1(prof.core * 100) + '%</b></div>' +
        '<div><span>위층 바닥비</span><b>' + p.upperRatio + '%</b></div>' +
        '<div><span>전용률</span><b>' + Math.round(prof.eff * 100) + '%</b></div>' +
        '<div><span>주차기준</span><b>' + esc(prof.park) + '</b></div>' +
      '</div>' +
      '<div class="vs-sec-title">층별 용도</div>' + floorRows.join("") +
      fold("기본 가정 보기", "공사비 " + n0(prof.cost) + "만원/평", notes([
        "공사비 " + n0(prof.cost) + "만원/평 · 매각 " + n0(prof.sale) + "만원/평 · 임대 " + esc(prof.rent) + ". 사업수지에서 바꿀 수 있습니다.",
        "용도를 바꾸면 층고·코어율·위층 바닥비율·주차기준·공사비·매각단가가 함께 바뀌고 층수를 상한에 맞춰 다시 계산합니다.",
        "용도는 임대·분양 가정입니다. 실제 허용 용도는 용도지역·지구단위계획에서 확인하세요."]));
    var ua = $("#vs-ua-i"); if (ua) ua.onclick = function () { var t = $("#vs-ua-t"); t.hidden = !t.hidden; ua.setAttribute("aria-expanded", !t.hidden); };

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
        '<div class="vs-seg soft" data-seg="basis">' +
          '<button type="button" data-v="seoul" class="' + (S.basis === "seoul" ? "on" : "") + '">서울시 조례</button>' +
          '<button type="button" data-v="legal" class="' + (S.basis === "legal" ? "on" : "") + '">국토법 상한</button>' +
          '<button type="button" data-v="district" class="' + (S.basis === "district" ? "on" : "") + '">지구단위 입력</button>' +
        '</div>' +
        (dguList.length ? '' : (dguNearOnly ? '<div class="vs-dgu-line"><b>지구단위계획구역 인접(접함)</b><span>필지가 구역 경계에 닿아 있습니다. 구역 편입 여부를 확인하세요.</span></div>' : '')) +
        planFields +
      '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>적용 상한</span><b id="lbl-applied">' + DC.fmtPct(p.farLimit, 2) + ' / ' + DC.fmtPct(p.bcrLimit, 2) + '</b></div>' +
        '<div class="vs-row">' +
          '<div class="vs-field"><label>용적률 <span class="unit">%</span></label><input type="number" id="in-far-n" value="' + p.farLimit + '" step="0.5"></div>' +
          '<div class="vs-field"><label>건폐율 <span class="unit">%</span></label><input type="number" id="in-bcr-n" value="' + p.bcrLimit + '" step="0.5"></div>' +
        '</div>' +
        '</div>' +
      (function () {
        var dl2 = S.daylight || daylightContext(p);
        var body = dl2.applies
          ? ('필지 남북깊이 ' + n1(dl2.siteNS) + 'm · 건축면 최소 깊이 ' + n1(dl2.footNS) + 'm → 정북 이격 여유 ' + n1(dl2.room) + 'm<br>' +
            '높이 ' + n1(dl2.maxH) + 'm 이하(약 ' + floorsByHeight(dl2.maxH, p) + '층), 필요 이격 ' + n1(dl2.need) + 'm')
          : '주거지역(전용·일반)에서만 적용됩니다.';
        return '<div class="vs-ctl"><div class="vs-ctl-head"><span>일조권 사선제한</span><b>' +
          (dl2.applies ? (p.daylight === false ? "해제" : "적용 중") : "미적용") + '</b></div>' +
          '<label class="vs-check"><input type="checkbox" id="in-daylight" ' + (p.daylight === false ? "" : "checked") + ' /> 정북 인접대지가 주거지역인 경우 적용</label>' +
          (dl2.applies && p.daylight !== false ? '<details class="vs-dlaw"><summary><span class="num">정북 이격 필요 ' + n1(M.daylightNeed || dl2.need) + 'm · 여유 ' + n1(dl2.room) + 'm · 높이 한도 ' + n1(dl2.maxH) + 'm</span> <b>근거 ›</b></summary>' : '<details class="vs-dlaw"><summary><span>' + (dl2.applies ? '일조권을 적용하지 않은 계산' : '주거지역(전용·일반)에서만 적용') + '</span> <b>근거 ›</b></summary>') +
          notes(["건축법 제61조(2026. 11. 12. 시행): 높이 10m 이하 1.5m, 10~17m 5m, 17m 초과는 높이의 1/2 이상 정북방향 이격.", body,
            "정북에 도로·공원·하천 등 건축이 금지된 공지가 있거나 인접대지 소유자와 합의한 경우에는 적용되지 않습니다.",
            dl2.skipped === "mixed" ? "이 필지는 주거지역 비율이 " + Math.round((dl2.resShare || 0) * 100) + "%로 낮아 일조권을 자동 적용하지 않았습니다. 주거지역 부분에 건축할 때는 직접 확인하세요." : ""]) +
          '</details></div>';
      })() +
      setbackHtml() + incHtml() +
      '<div class="vs-sec-title">용도지역별 상한</div>' +
      '<div class="vs-table-wrap"><table class="vs-table vs-table-sm" style="min-width:0"><thead><tr><th>용도지역</th><th>면적(㎡)</th><th>서울조례<br>건폐/용적</th><th>법정<br>건폐/용적</th></tr></thead><tbody>' +
        zl.map(function (d) {
          var sl = SEOUL_ZONE[d.name] || { bcr: 0, far: 0 };
          var lg = ZONE[d.name] || { bcr: 0, far: 0 };
          return '<tr><td>' + esc(d.name) + '</td><td>' + n0(d.area) + '</td><td>' + sl.bcr + '% / ' + n0(sl.far) + '%</td><td>' + lg.bcr + '% / ' + n0(lg.far) + '%</td></tr>';
        }).join("") + '</tbody></table></div>' +
      fold("추가 확인 항목 5개", "최고높이·경관지구 등", notes([
        '<span id="lbl-law-hint">' + lawHintText() + '</span>',
        "가로구역별 최고높이 제한 · 정북 일조 · 건축선 후퇴",
        "제2종일반주거지역 7층 이하 지정구역·경관지구·고도지구 여부",
        "용도지역별 허용 용도(국토계획법 시행령 제71조 별표) · 지구단위계획(건폐·용적·높이·용도)",
        "상업지역 주거복합 주거외 용도비율 · 지공원·녹지·학교 이적지 여부",
        "대공방어협조구역·과밀억제권역 등 중과·부담금 · 토지거래허가구역 여부"])) +
      '<div class="vs-sec-title">지정 내역</div>' + (function () {
        var all = S.designations.filter(function (d) { return !/^도시지역$/.test(d.name); }), main = [], rest = [], dt = "";
        function row(d) { return '<div class="vs-desig"><b>' + esc(d.name) + '</b><span class="vs-pill ' + (d.flag === "저촉" ? "touch" : d.flag === "포함" ? "in" : "near") + '">' + esc(d.flag || "-") + '</span></div>'; }
        // 같은 이름은 저촉을 먼저 보여 주고, 접함과 중복은 접어 둔다
        all.forEach(function (d) {
          if (d.date && d.date > dt) dt = d.date;
          var k = -1; main.forEach(function (m, i) { if (m.name === d.name) k = i; });
          if (d.flag !== "포함" && d.flag !== "저촉") rest.push(d);
          else if (k < 0) main.push(d);
          else if (d.flag === "저촉" && main[k].flag !== "저촉") { rest.push(main[k]); main[k] = d; }
          else rest.push(d);
        });
        if (!all.length) return '<div class="vs-note">지정 내역이 없습니다.</div>';
        return main.map(row).join("") + (rest.length ? fold("인접·중복 " + rest.length + "건 보기", dt ? "기준일 " + esc(DC.fmtDate(dt)) : "", rest.map(row).join("")) : '');
      })();

    /* 주차 */
    $("#vs-panel-park").innerHTML =
      '<div class="vs-gauge" style="margin-bottom:10px">' +
        '<div><span>계획 주차</span><strong>' + M.planTotal + '대</strong></div>' +
        (M.capOn ? '<div><span>설치 상한</span><strong class="' + (M.planTotal > M.parkMax ? "up" : "") + '">' + M.parkMax + '대</strong><em>' + (M.planTotal > M.parkMax ? (M.planTotal - M.parkMax) + '대 넘음' : '상한 안') + ' · 최소 ' + M.need + '대 · 일반 기준 ' + M.needGeneral + '대</em></div>' : '<div><span>법정 필요(간이)</span><strong class="' + (M.short > 0 ? "up" : "") + '">' + M.need + '대</strong><em>' + (M.short > 0 ? M.short + '대 부족' : "충족") + '</em></div>') +
      '</div>' +
      (function () {
        var c = capAreas(); if (!c.length) return "";
        return '<div class="vs-ctl"><label class="vs-check"><input type="checkbox" id="in-parkcap"' + (p.parkCap ? " checked" : "") + ' /> 주차상한제 지역으로 계산</label>' +
          '<div class="vs-ctl-hint">상업·준주거지역이 아래 도로 안쪽이거나 그 도로에 바로 접하면 해당합니다. 경계는 직접 확인하세요.' +
          c.map(function (a) { return "<br><b>" + a[0] + "</b> " + a[2]; }).join("") + '</div></div>';
      })() +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>주차 방식</span></div>' +
        '<div class="seg-wrap"><select class="fs-label" id="in-parkmode" style="width:100%; height:32px; border:1px solid var(--line); border-radius:7px; font-weight:600; padding:0 8px">' +
          '<option value="auto"' + (p.parkMode === "auto" ? " selected" : "") + '>자동 (지상 자주식 + 지하 자주식)</option>' +
          '<option value="ground"' + (p.parkMode === "ground" ? " selected" : "") + '>지상 자주식</option>' +
          '<option value="under"' + (p.parkMode === "under" ? " selected" : "") + '>지하 자주식</option>' +
          '<option value="machine"' + (p.parkMode === "machine" ? " selected" : "") + '>지하 기계식(2단)</option>' +
        '</select></div>' +
        '</div>' +
      '<div class="vs-sec-title">배치 요약</div>' +
      '<div class="vs-def"><dt>지상 구획</dt><dd>' + M.groundStalls + '면</dd></div>' +
      '<div class="vs-def"><dt>장애인 구획</dt><dd>' + M.park.stalls.filter(function (s) { return s.dis; }).length + '면 (3.3×5.0m)</dd></div>' +
      '<div class="vs-def"><dt>일반 구획</dt><dd>2.5×5.0m</dd></div>' +
      '<div class="vs-def"><dt>지하 수용</dt><dd>' + M.underCap + '대 (' + (p.parkMode === "machine" ? "기계식" : "자주식") + ')</dd></div>' +
      fold("산정 근거 · 램프 검토 보기", M.rampNote ? '<em class="wn">램프 확인 필요</em>' : "", notes([
        M.rampNote ? '<span class="wn">' + esc(M.rampNote) + '</span>' : "",
        "시설면적 ÷ 용도별 기준면적(㎡/대)의 합계를 올림합니다. 서울시 조례 별표2 축약값이며, 근생·판매·업무는 지구단위계획에서 완화·강화될 수 있습니다.",
        "지하 수용대수는 기계식 24㎡/대, 자주식 40㎡/대(차로 포함)로 계산합니다.",
        "지상 배치는 대지 경계 여유공간에 구획을 나열한 개략도입니다. 회차·차로 폭·경사·소방 진입은 실제 설계에서 확인해야 합니다."]));

    /* 층고·코어 */
    $("#vs-panel-core").innerHTML =
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>1층 층고</span><b id="lbl-f1h">' + n1(p.f1Height) + 'm</b></div>' +
        '<input type="range" class="vs-range" id="in-f1h" min="3" max="7" step="0.1" value="' + p.f1Height + '"></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>일반층 층고</span><b id="lbl-fh">' + n1(p.floorHeight) + 'm</b></div>' +
        '<input type="range" class="vs-range" id="in-fh" min="2.8" max="5" step="0.1" value="' + p.floorHeight + '">' +
        '<div class="vs-ctl-hint num">지상 높이 ' + n1(M.hTop) + 'm</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>지하층고 B1 / B2</span><b>' + n1(p.b1Height) + ' / ' + n1(p.b2Height) + 'm</b></div>' +
        '<div class="vs-row">' +
          '<input type="range" class="vs-range" id="in-b1h" min="2.8" max="5" step="0.1" value="' + p.b1Height + '">' +
          '<input type="range" class="vs-range" id="in-b2h" min="2.8" max="5" step="0.1" value="' + p.b2Height + '">' +
        '</div>' +
        '<div class="vs-ctl-hint">지하 깊이 ' + n1(M.hBot) + 'm</div></div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>코어 구성</span><b>층당 ' + n0(M.core) + '㎡</b></div>' +
        '<select class="fs-label" id="in-coretype" style="width:100%; height:32px; border:1px solid var(--line); border-radius:7px; font-weight:600; padding:0 8px">' +
          Object.keys(CORE_TYPES).map(function (k) {
            return '<option value="' + k + '"' + (p.coreType === k ? " selected" : "") + '>' + esc(CORE_TYPES[k].label) + '</option>';
          }).join("") +
        '</select>' +
        '<div class="vs-row" style="margin-top:6px"><div class="vs-field"><label>코어 면적 직접입력 <span class="unit">㎡/층</span></label><input type="number" id="in-corearea" min="0" step="1" value="' + (p.coreOverride || "") + '" placeholder="자동"></div></div>' +
      '</div>' +
      '<div class="vs-ctl"><div class="vs-ctl-head"><span>코어 위치</span></div>' +
        (function () {
          var P = { N: "북", E: "동", W: "서", S: "남", NW: "북서", NE: "북동", SW: "남서", SE: "남동" }, cur = String(p.corePos || "SE").toUpperCase();
          var top = ["N", "E", "W", cur.length === 2 ? cur : "S"], rest = Object.keys(P).filter(function (k) { return top.indexOf(k) < 0; });
          function bt(k) { return '<button type="button" data-v="' + k + '" class="' + (cur === k ? "on" : "") + '">' + P[k] + '</button>'; }
          return '<div data-seg="corePos"><div class="vs-seg soft">' + top.map(bt).join("") + '<button type="button" id="vs-core-etc" aria-expanded="' + !!S.coreEtc + '">기타 ' + DC.icoChev + '</button></div>' +
            '<div class="vs-seg soft sub" id="vs-core-rest"' + (S.coreEtc ? '' : ' hidden') + '>' + rest.map(bt).join("") + '</div></div>';
        })() +
        '</div>';
    $("#vs-core-etc").onclick = function () { S.coreEtc = !S.coreEtc; $("#vs-core-rest").hidden = !S.coreEtc; this.setAttribute("aria-expanded", S.coreEtc); };

    /* AI 외관 */
    var ext = S.ext || (S.ext = { mat: "석재", color: "짙은 색감", q: "표준 · 미리보기" });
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
      '<button type="button" class="dc-btn dc-btn-navy fs-body" id="vs-ext-gen" style="width:100%; height:42px; font-weight:800; margin-top:2px">AI 외관 생성 · 1장</button>' +
      '<div class="vs-ctl-hint" id="vs-ext-hint"></div>' +
      '<details class="vs-detail vs-noprint" style="margin-top:10px"><summary>고급 · 3D 재질 미리보기 · 프롬프트</summary>' +
        '<div class="vs-ctl-hint" style="margin:6px 0">외관 이미지는 현재 매스·재료·색감 조건으로 만들어집니다. 1장에 45초 안팎이 걸립니다.</div>' +
        '<div class="vs-row" style="margin-top:8px">' +
          '<button type="button" class="dc-btn fs-label" id="vs-ext-preview" style="height:32px">3D 재질 미리보기</button>' +
          '<button type="button" class="dc-btn fs-label" id="vs-ext-copy" style="height:32px">프롬프트 복사</button>' +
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
    if (cls === "ok") return '<div class="vs-use-audit ok"><div class="vs-ua-head"><b>' + esc(head) + ' <button type="button" class="ic-i" id="vs-ua-i" aria-expanded="false" aria-label="허용 용도 근거">' + DC.icoInfo + '</button></b><span>' + esc(a.primary) + '</span></div>' +
      '<div id="vs-ua-t" hidden>' + (lines ? '<ul>' + lines + '</ul>' : '') + '<p>' + esc(evid) + '</p></div></div>';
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
      var maxFar = farTop(p);
      var v = parseFloat(farEl.value) || p.farLimit;
      if (v > maxFar + 0.001) {
        v = maxFar; farEl.value = String(maxFar);
        setStatus("용도지역 법정 상한 " + n2(maxFar) + "%를 넘길 수 없습니다. 지구단위계획 완화값은 [법규] 탭에서 입력하세요.", "err");
      }
      p.farLimit = v;
      var l = $("#lbl-far"); if (l) l.textContent = n2(p.farLimit);
      var nf = $("#in-far-n"); if (nf) nf.value = p.farLimit;
      var ap = $("#lbl-applied"); if (ap) ap.textContent = DC.fmtPct(p.farLimit, 2) + " / " + DC.fmtPct(p.bcrLimit, 2);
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
      var ap = $("#lbl-applied"); if (ap) ap.textContent = DC.fmtPct(p.farLimit, 2) + " / " + DC.fmtPct(p.bcrLimit, 2);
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
        setStatus("용도지역 법정 상한 " + n2(maxFar) + "%를 넘길 수 없습니다. 지구단위계획 완화값은 [법규] 탭의 ‘지구단위 입력’을 쓰세요.", "err");
      }
      p.farLimit = v;
      fitFloors(p);
      p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
      var r = $("#in-far"); if (r) r.value = p.farLimit;
      var l = $("#lbl-far"); if (l) l.textContent = n2(p.farLimit);
      var ap = $("#lbl-applied"); if (ap) ap.textContent = DC.fmtPct(p.farLimit, 2) + " / " + DC.fmtPct(p.bcrLimit, 2);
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
      var ap = $("#lbl-applied"); if (ap) ap.textContent = DC.fmtPct(p.farLimit, 2) + " / " + DC.fmtPct(p.bcrLimit, 2);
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
        var ap = $("#lbl-applied"); if (ap) ap.textContent = DC.fmtPct(p.farLimit, 2) + " / " + DC.fmtPct(p.bcrLimit, 2);
        var lh = $("#lbl-law-hint"); if (lh) lh.textContent = lawHintText();
        setStatus("지구단위계획 기준 " + n2(p.farLimit) + "% / " + n2(p.bcrLimit) + "%를 적용했습니다.", "ok");
        refreshLive();
      });
      // 다음 입력칸으로 옮겨 갈 때는 다시 그리지 않는다(그리면 초점과 입력이 끊김)
      el.addEventListener("change", function () { setTimeout(function () { if (!planMap[(document.activeElement || {}).id]) renderControls(); }, 0); });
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
    var pc = $("#in-parkcap");
    if (pc) pc.addEventListener("change", function () {
      p.parkCap = !!pc.checked; renderControls(); renderAll(true);
      setStatus(p.parkCap ? "주차상한제 최고한도로 계산했습니다." : "일반 주차 기준으로 계산했습니다.", "ok");
    });
    function sbDo() { var d = $("#vs-sb-f"); S.sbOpen = !!(d && d.open); applySetback(); renderAll(true); setStatus(S.sbOut.cut > 0 ? "건축선 후퇴로 대지 " + n1(S.sbOut.cut) + "㎡를 빼고 다시 계산했습니다." : "대지 전체로 다시 계산했습니다.", "ok"); }
    var sbf = $("#vs-sb-f"); if (sbf) sbf.addEventListener("toggle", function () { S.sbOpen = sbf.open; });
    var sbe = $("#in-sb"); if (sbe) sbe.addEventListener("change", function () { S.sb.on = sbe.checked; sbDo(); });
    var sbc = $("#in-sbc"); if (sbc) sbc.addEventListener("change", function () { S.sb.corner = sbc.checked; sbDo(); });
    var sbn = $("#in-sbneed"); if (sbn) sbn.addEventListener("change", function () { S.sb.need = Number(sbn.value); sbDo(); });
    $$("[data-sbw]").forEach(function (e) { e.addEventListener("change", function () { S.sb.w[e.getAttribute("data-sbw")] = clamp(parseFloat(e.value) || 0, 0, 60); sbDo(); }); });
    $$("[data-sbo]").forEach(function (e) { e.addEventListener("change", function () { S.sb.opp[e.getAttribute("data-sbo")] = e.checked; sbDo(); }); });
    [["in-zeb", "zeb"], ["in-green", "green"], ["in-open", "open"]].forEach(function (x) {
      var e = $("#" + x[0]); if (!e) return;
      e.addEventListener("change", function () {
        p.inc = p.inc || {}; p.inc[x[1]] = Number(e.value); p.farLimit = farTop(p); fitFloors(p); p.uses = floorUsesFor(p.mainUse || "mixed", p.floors);
        renderAll(true); setStatus("용적률 " + n1(p.farLimit) + "%로 다시 계산했습니다. 지상 " + p.floors + "층", "ok");
      });
    });
    var pm = $("#in-parkmode");
    if (pm) pm.addEventListener("change", function () { p.parkMode = pm.value; refreshLive(); });
    var ct = $("#in-coretype");
    if (ct) ct.addEventListener("change", function () { p.coreType = ct.value; refreshLive(); });
    $$("#vs-panel-core [data-seg=corePos] [data-v]").forEach(function (b) {
      b.addEventListener("click", function () {
        p.corePos = b.getAttribute("data-v");
        $$("#vs-panel-core [data-seg=corePos] [data-v]").forEach(function (x) { x.classList.toggle("on", x === b); });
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
      renderChecks();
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
    var viewOrder = ["map", "plan", "parking", "3d"], oldView = S.view;
    S.view = v;
    $("#vs-card-viewer").setAttribute("data-view", v);
    $$("#vs-views button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-view") === v); });
    showEl($("#vs-map"), v === "map");
    showEl($("#vs-svg"), v === "plan" || v === "parking");
    showEl($("#vs-3d"), v === "3d");
    showEl($("#vs-3d-hint"), v === "3d");
    if (DC.slideSync) { var vbar = $("#vs-views"); if (vbar) DC.slideSync(vbar); }
    var vi0 = viewOrder.indexOf(oldView), vi1 = viewOrder.indexOf(v);
    if (vi0 >= 0 && vi1 >= 0 && vi0 !== vi1 && DC.slideIn) DC.slideIn(v === "map" ? $("#vs-map") : v === "3d" ? $("#vs-3d") : $("#vs-svg"), vi1 - vi0, { dist: 12, dur: 170 });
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
    if (v !== "3d") turnNorth(0);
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

    // 건축선 후퇴 전 대지 경계
    if (S.sbOut && S.sbOut.cut > 0) out.push('<path fill-rule="evenodd" d="' + pathOf(S.localPoly0) + ' ' + pathOf(poly) + '" fill="rgba(232,178,77,.35)" stroke="#e8b24d" stroke-width="1.2" stroke-dasharray="5 4"/>');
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
      $("#vs-3d").innerHTML = '<div class="fs-label" style="padding:24px; color:#cfe6da">3D 라이브러리를 불러오지 못했습니다. 2D 배치로 확인해 주세요.</div>';
    };
    document.head.appendChild(sc);
  }

  var R3 = { renderer: null, scene: null, camera: null, group: null, theta: -0.55, phi: 1.0, radius: 190, target: [0, 6, 0] };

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
        // 그림 좌표는 y가 북쪽인데 3D에서는 z가 남쪽이어야 동·서가 바뀌지 않는다. 묶음 전체를 z로 뒤집어 맞춘다
        R3.group = new THREE.Group();
        R3.group.scale.z = -1;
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
    R3.home = { target: R3.target.slice(), radius: R3.radius, phi: R3.phi, theta: -0.55 };
  }

  /* 방위표: 3D에서는 보는 방향에 맞춰 돌고, 2D와 지적도에서는 위가 북쪽 */
  function turnNorth(a) {
    var v = $(".vs-north svg");
    if (v) v.style.transform = a ? "rotate(" + (a * 180 / Math.PI).toFixed(1) + "deg)" : "";
  }

  function updateCamera() {
    if (!R3.camera) return;
    var r = R3.radius;
    var x = r * Math.sin(R3.phi) * Math.sin(R3.theta);
    var y = r * Math.cos(R3.phi);
    var z = r * Math.sin(R3.phi) * Math.cos(R3.theta);
    R3.camera.position.set(R3.target[0] + x, R3.target[1] + y, R3.target[2] + z);
    R3.camera.lookAt(R3.target[0], R3.target[1], R3.target[2]);
    turnNorth(R3.theta);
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
    bindAreaUnit();
    if (!M || !S.ready) return;
    var p = S.params;
    var u = areaUnit();
    var U = function (m2) { return areaTxt(m2); };
    var rows = [];
    var bNotes = [];
    for (var f = p.floors; f >= 1; f--) {
      var area = M.floorAreas[f - 1];
      var hAt = p.f1Height + (f - 1) * p.floorHeight;
      rows.push('<tr><td>' + f + 'F</td><td class="lbl" style="text-align:left">' + esc(S.params.uses[f - 1] || "-") + '</td>' +
        '<td>' + n1(hAt) + 'm</td><td>' + U(Math.max(0, area - M.core)) + '</td><td>' + U(M.core) + '</td>' +
        '<td>0</td><td>' + U(area) + '</td></tr>');
    }
    for (var b = 1; b <= p.basement; b++) {
      var barea = M.bAreas[b - 1];
      var bcore = Math.round(M.core * 0.6);
      var park = Math.max(0, barea - bcore - (b === 1 ? barea * 0.06 : 0));
      var bDepth = p.b1Height + (b - 1) * p.b2Height;   // 지표면 기준 누적 깊이
      bNotes.push("B" + b + " -" + n1(bDepth) + "m");
      rows.push('<tr><td>B' + b + '</td><td class="lbl" style="text-align:left">' + (b === 1 ? (profileOf().dwellLabel === "공동주택" ? "부대시설 + 주차" : "근생·업무 + 주차") : "주차장") + '</td>' +
        '<td>-' + n1(bDepth) + 'm</td><td>' + U(Math.max(0, barea - bcore - park)) + '</td>' +
        '<td>' + U(bcore) + '</td><td>' + U(park) + '</td><td>' + U(barea) + '</td></tr>');
    }
    box.innerHTML =
      '<table class="vs-table"><thead><tr><th>층</th><th>계획 용도</th><th>높이</th><th>전용(추정)</th><th>층공용</th><th>주차·설비</th><th>층전체</th></tr></thead>' +
      '<tbody>' + rows.join("") +
      '<tr class="sum"><td>지상 소계</td><td></td><td></td><td>' + U(M.netGround) + '</td><td>' + U(M.coreTotal) + '</td><td>0</td><td>' + U(M.farArea) + '</td></tr>' +
      '<tr class="sum"><td>지하 소계</td><td></td><td></td><td>-</td><td>-</td><td>' + U(M.bTotal) + '</td><td>' + U(M.bTotal) + '</td></tr>' +
      '<tr class="total"><td>전체 합계</td><td></td><td></td><td>' + U(M.netGround) + '</td><td>' + U(M.coreTotal) + '</td><td>' + U(M.bTotal) + '</td><td>' + U(M.total) + '</td></tr>' +
      '</tbody></table>' +
      // 표 아래 안내는 ⊕ 버튼 뒤에 접어 둔다(기본 닫힘)
      '<div class="vs-area-foot"><button type="button" class="dc-info-toggle" aria-expanded="false" aria-controls="vs-area-note" aria-label="층별 면적표 안내 보기"></button><span class="dc-info-lbl">면적표 안내</span>' +
      '<div class="dc-info-body" id="vs-area-note" hidden><p>면적 단위: ' + (u === "m2" ? "㎡" : "평") + ' (위 토글로 전환). 전용(추정) + 층공용(코어) = 지상 층전체 · 지하는 주차·설비 면적으로 구분했습니다. ' +
      (bNotes.length ? '지하 깊이는 표의 높이 열과 같은 값(지표면 기준 누적, ' + bNotes.join(" · ") + ')입니다.' : '') + '</p></div></div>';
    // 상단 요약 문구(지상·지하·합계)는 표 아래 소계 행과 겹쳐 제거했다 — 헤더에는 제목과 평/㎡ 토글만 둔다
  }

  /* ---------------- 사업수지 ---------------- */
  // 매각가는 직접 넣은 값만 쓴다. sellAuto 가 false 가 아니면(예전 저장안 포함) 미입력으로 본다
  function hasDirectSell(biz) { return !!biz && biz.sellAuto === false && biz.sell > 0; }
  var NO_SELL = "— (매각가 미입력)";
  var BEP_NOTE = "가정: 기존 규모검토 단가 · 철거비 미포함";
  var SELL_NOTICE = "예상 매각가 자동 계산은 계산 순서 오류가 있어 잠시 가려 두었습니다. 직접 넣은 값으로 계산합니다.";
  // 이익·수익률을 낼 수 없을 때 그 이유. 0 이나 0% 로 적지 않는다
  function bizNa(B) { return !B.hasSell ? NO_SELL : !B.hasBuy ? "— (매입가 미입력)" : "—"; }

  /* 최적용도와 같은 계산(hbu-calc.js + hbu-regions.js). 여기서 그린 면적을 넣는다. 금액을 낼 수 없는 지역·용도면 null이고 예전 직접 입력 방식을 쓴다 */
  var FZ = null, feasOpen = {}, FEAS_USE = { retail: "T13", office: "T12", mixed: "T12", housing: "T01", officetel: "T11", hotel: "T07" };
  function loadFeas() {
    if (FZ) return; FZ = { ok: false };
    Promise.all(["hbu.json", "hbu_regions_v15.json"].map(function (f) { return DC.fetchData(f).then(function (r) { if (!r.ok) throw new Error(f); return r.json(); }); })).then(function (x) { FZ = { ok: true, A: x[0].assump, Z: x[1] }; renderBiz(); }).catch(function () {});
  }
  function feasNow() {
    loadFeas(); var M = S.M, id = FEAS_USE[(S.params && S.params.mainUse) || S.mainUse || "mixed"]; if (!FZ.ok || !M || !(M.farArea > 0) || !(S.jiga > 0) || !id) return null;
    var G = RE.REregion, c = G.codeOf(FZ.Z, S.pnu), reg = c && FZ.Z.regions[c], z = (S.designations || []).filter(function (d) { return d.flag !== "접함" && G.ZONES.indexOf(d.name) >= 0; }).map(function (d) { return d.name; })[0] || "";
    if (!reg || G.blocked(c, z)[id]) return null;
    var b = S.bldg || {}, n = (S.parcels || []).length, site = { gu: reg.name, zone: z, area: M.A, gj: S.jiga, bcr: M.bcrLimit, old: n > 1 ? {} : { area: b.ba || 0, floors: +String(b.fl || "").split("/")[1] || 0 }, blocked: {} };
    var P = DC.feasPlan(S.addr, { use: id, area: M.A, far: M.far, above: M.farArea, under: M.bTotal }) || { use: id, far: M.far, above: M.farArea, under: M.bTotal };
    var F = DC.feas({ C: RE.REcalc2, G: G, A: FZ.A, plan: G.plan(reg), reg: reg }, site, id, M.far, DC.feasOpt(P, id, true, {}));
    return F.deal.ok ? F : null;
  }
  // 수지 표의 줄. 화면과 보고서가 같이 쓴다: [구분, 항목, 금액(만원), 근거, 없을 때 글]
  function bizRows(B) {
    var p = S.params.biz, F = B.F;
    if (!F) return [
      ["대상지 매입", "토지·건물 매입", B.buy || null, B.buy ? "직접 입력" : "미입력"],
      ["", "매입 취득세 등", B.taxBuy || null, B.buy ? "매입가 × " + B.taxBuyRate + "%" : "-"],
      ["", "매입 중개·법무", B.broker || null, B.buy ? "매입가 × " + B.brokerRate + "%" : "-"],
      ["건축비용", "건축공사비", B.buildCost, n0(B.totalP) + "평 × " + n0(B.unit) + "만원"],
      ["", "주차설비(리프트)", B.lift || null, "-"],
      ["", "신축 원시취득세 등", B.newTax, "(공사비+설비) × " + B.taxNewRate + "%"],
      ["", "공사 예비비", B.reserve, "공사비 × " + p.reserve + "%"],
      ["금융", "대출 이자", B.interest || null, B.loan ? eok(B.loan) + " × " + p.rate + "% × " + (p.months / 12).toFixed(1) + "년" : "무차입"],
      ["총사업비", "총사업비", B.total, "비용 합계"],
      ["매각", "예상 매각대금", B.sell, B.hasSell ? "직접 입력" : "미입력", NO_SELL],
      ["", "매각 비용", B.sellCost, B.hasSell ? "매각가 × " + p.sellCost + "%" : "-", NO_SELL],
      ["손익", "예상 사업이익", B.profit, "세전", bizNa(B)]
    ];
    var g = { "공사비": "건축비용", "명도": "명도", "공사 대출 이자·수수료": "금융" };
    return [["땅", "토지·건물 매입", B.buy || null, B.buy ? "직접 입력" : "미입력"]].concat(DC.feasRows(F, F.deal, B.buy / 1e4).map(function (x) { return [g[x[0]] || "", x[0], x[1] * 1e4 || null, x[2]]; }), [
      ["총사업비", "총사업비", B.total, "비용 합계"],
      ["매각", "예상 매각대금", B.sell, B.direct ? "직접 입력" : "거래 사례로 본 완공 가치"],
      ["", "매각 비용", B.sellCost, "매각가 × " + n1(B.sellRate) + "%"],
      ["손익", "예상 사업이익", B.profit, "세전", bizNa(B)]]);
  }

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
    var F = feasNow(), direct = hasDirectSell(p), sellRate = p.sellCost || 0;
    if (F) {   // 같은 계산: 금액은 억원이라 만원으로 바꾼다
      var f = F.deal, o = f.other; totalP = pyeong(f.area.total); groundP = pyeong(f.area.above); underP = pyeong(f.area.under);
      buildCost = o.build * 1e4; newTax = o.newTax * 1e4; reserve = o.reserve * 1e4; lift = 0; interest = (o.interest + o.fee) * 1e4 + buy * F.landFin; taxBuy = buy * F.acq; broker = 0;
      loan = buy * F.ltvLand + (o.build + o.soft) * F.ltvBuild * 1e4; total = buy * f.land + f.cost * 1e4; sellRate = F.sellFee * 100;
    }
    var self = total - loan;
    var hasSell = direct || !!F;
    var sell = hasSell ? (direct ? p.sell * 10000 : F.deal.value * 1e4) : null;
    var sellCost = hasSell ? sell * (sellRate / 100) : null;
    var hasBuy = buy > 0;
    // 매입가가 없으면 사업이익·수익률을 산정하지 않는다 (총투자만으로 계산하면 의미 없는 수익률이 나옴)
    var profit = (hasSell && hasBuy) ? sell - sellCost - total : null;
    var roi = (profit != null && total > 0) ? profit / total * 100 : null;
    var roe = (profit != null && self > 0) ? profit / self * 100 : null;
    var bep = total / (1 - sellRate / 100);
    return {
      F: F, direct: direct, sellRate: sellRate,
      hasBuy: hasBuy, hasSell: hasSell,
      groundP: groundP, underP: underP, totalP: totalP, buildCost: buildCost,
      buy: buy, taxBuy: taxBuy, broker: broker, newTax: newTax, reserve: reserve,
      lift: lift, loan: loan, interest: interest, total: total, self: self,
      sell: sell, sellCost: sellCost, profit: profit, roi: roi, roe: roe, bep: bep,
      unit: F ? F.deal.unit : p.unit || 0, taxBuyRate: p.taxBuy, brokerRate: p.broker, taxNewRate: p.taxNew
    };
  }

  function renderBiz() {
    var B = bizCalc();
    if (!B) return;
    DC.feasDraw($("#vs-feas"), B.F, { addr: S.addr, open: feasOpen, from: "이 화면에서 그린 연면적" }, renderBiz);
    $("#vs-biz-card").classList.toggle("uni", !!B.F);
    var M = S.M;
    var kp = $("#vs-biz-kpis");
    kp.innerHTML =
      '<div class="vs-biz-kpi"><span>총사업비</span><strong id="vs-biz-total">' + eok(B.total) + '</strong></div>' +
      (B.loan ? '<div class="vs-biz-kpi"><span>필요 자기자금</span><strong id="vs-biz-self">' + eok(B.self) + '</strong></div>' : '') +
      '<div class="vs-biz-kpi dark ' + (B.profit != null && B.profit < 0 ? "neg" : "") + '"><span>예상 사업이익' + (B.F && !B.direct ? " (거래 사례 기준)" : "") + '</span><strong id="vs-biz-profit">' +
        (B.profit == null ? bizNa(B) : eok(B.profit)) + '</strong></div>' +
      (B.hasBuy && B.hasSell || B.F ? '' : '<div class="fs-label" style="grid-column:1/-1; font-weight:700; color:#7a4d00; background:#fdf1d8; border:1px solid #eddcb0; border-radius:8px; padding:6px 9px; line-height:1.45">매입가와 매각가(억원)를 입력하면 사업이익·수익률이 계산됩니다.</div>');

    // 주요 수지는 바뀔 때만 짧게 카운트한다(형식은 eok 그대로)
    if (DC.countChange) {
      if (isFinite(B.total)) DC.countChange($("#vs-biz-total"), B.total, eok, { key: "vol.biz.total" });
      if (B.loan && isFinite(B.self)) DC.countChange($("#vs-biz-self"), B.self, eok, { key: "vol.biz.self" });
      if (B.profit != null && isFinite(B.profit)) DC.countChange($("#vs-biz-profit"), B.profit, eok, { key: "vol.biz.profit" });
    }

    var rows = bizRows(B);
    $("#vs-biz-table").innerHTML =
      '<table class="vs-table" style="min-width:0"><thead><tr><th>구분</th><th>항목</th><th>금액</th><th>산출 근거</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="lbl">' + (r[0] || "") + '</td><td class="lbl" style="color:var(--ink)">' + r[1] + '</td><td>' +
          (r[2] == null ? (r[4] || "—") : eok(r[2])) + '</td><td class="lbl">' + esc(r[3]) + '</td></tr>';
      }).join("") +
      '</tbody></table>';
    $("#vs-biz-cnt").textContent = "항목 " + rows.length + "개";
    $("#vs-biz-ret").innerHTML =
      '<div class="vs-def"><dt>손익분기 매각가<small class="vs-bep-note">' + (B.F ? "위 비용을 모두 넣은 값" : BEP_NOTE) + '</small></dt><dd>' + eok(B.bep) + '</dd></div>' +
      '<div class="vs-def"><dt>총투자 대비 수익률</dt><dd>' + (B.roi == null ? bizNa(B) : n1(B.roi) + "%") + '</dd></div>' +
      '<div class="vs-def"><dt>자기자본 수익률</dt><dd>' + (B.roe == null ? bizNa(B) : n1(B.roe) + "%") + '</dd></div>';

    $("#vs-biz-note").textContent = B.F ? "공사비 단가는 지하를 포함한 연면적 " + n0(B.totalP) + "평 기준입니다. 매입가·매각가는 억원 단위이며, 부가세·소득·법인세는 반영하지 않았습니다. 매각가를 비우면 거래 사례로 본 완공 가치를 씁니다." : "공사비 산정 " + n0(B.totalP) + "평 (지상 " + n0(B.groundP) + "평 " + n0(M.farArea) +
      "㎡ / 지하 굴착 환산 " + n0(B.underP) + "평). 매입가·매각가는 억원 단위 입력이며, 부가세·소득·법인세는 반영하지 않았습니다." +
      " 예상 매각대금은 직접 넣은 값만 쓰고, 비워 두면 미입력으로 봅니다.";

    var basisEl = $("#biz-sell-basis");
    if (basisEl) basisEl.textContent = "예상 매각대금: " + (B.direct ? "직접 입력" : B.F ? "거래 사례로 본 완공 가치" : "미입력");
  }

  function bindBiz() {
    var ids = ["buy", "unit", "sell", "loan", "rate", "months"];
    ids.forEach(function (k) {
      var el = $("#biz-" + k);
      if (!el) return;
      el.addEventListener("input", function () {
        var raw = String(el.value || "").trim();
        S.params.biz[k] = parseFloat(el.value) || 0;
        if (k === "sell") S.params.biz.sellAuto = raw === "";   // 비우면 미입력
        renderBiz();
      });
    });
    var sellEl = $("#biz-sell");
    if (sellEl) sellEl.addEventListener("blur", function () { syncBizInputs(); });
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
  // 비교 표에 쓸 결과값. 나중에 계산식이 바뀌어도 저장할 때 본 숫자를 그대로 보여 준다
  function histM() {
    var M = S.M, B = bizCalc() || {};
    return { use: profileOf().label, A: M.A, far: M.far, farL: M.farLimit, bcr: M.bcr, total: M.total, ground: M.farArea, h: M.hTop, plan: M.planTotal, park: needTxt(M), build: B.buildCost, cost: B.total, buy: B.hasBuy ? B.buy : null, profit: B.profit, roi: B.roi };
  }
  var CMP = [];
  function compareHtml(list) {
    var P = CMP.map(function (i) { return list[i]; }).filter(Boolean);
    if (P.length < 2) return '<div class="vs-note">‘비교’를 두세 개 고르면 나란히 보여 줍니다.</div>';
    function v(h, f) { try { var x = f(h, h.m || {}); return x == null || x === "" || /NaN|undefined/.test(x) ? "—" : x; } catch (e) { return "—"; } }
    var rows = [["용도", function (h, m) { return esc(m.use || (MAIN_USE[h.params.mainUse] || {}).label); }], ["대지", function (h, m) { return n0(pyeong(m.A || h.la)) + "평"; }], ["층수", function (h) { return "지상 " + h.floors + " · 지하 " + h.params.basement; }],
      ["용적률", function (h) { return n1(h.far) + "%"; }], ["지상 연면적", function (h, m) { return m.ground ? n0(pyeong(m.ground)) + "평" : ""; }], ["전체 연면적", function (h, m) { return m.total ? n0(pyeong(m.total)) + "평" : ""; }],
      ["높이", function (h, m) { return m.h ? n1(m.h) + "m" : ""; }], ["주차", function (h, m) { return m.park ? m.plan + "대<small>" + esc(m.park) + "</small>" : ""; }], ["공사비", function (h, m) { return m.build ? eok(m.build) : ""; }],
      ["매입가", function (h, m) { return m.buy != null ? eok(m.buy) : ""; }], ["총사업비", function (h, m) { return m.cost && m.buy != null ? eok(m.cost) : ""; }], ["사업이익", function (h, m) { return m.profit != null ? eok(m.profit) : ""; }], ["수익률", function (h, m) { return m.roi != null ? n1(m.roi) + "%" : ""; }]];
    return '<div class="vs-table-wrap"><table class="vs-table vs-cmp"><thead><tr><th>항목</th>' + P.map(function (h, i) { return '<th>' + "가나다"[i] + '안<small>' + esc(String(h.addr || "").split(" ").slice(-2).join(" ")) + '<br>' + esc(String(h.when).slice(5)) + '</small></th>'; }).join("") + '</tr></thead><tbody>' +
      rows.map(function (r) { var c = P.map(function (h) { return v(h, r[1]); }); return c.every(function (x) { return x === "—"; }) ? "" : '<tr' + (c.some(function (x) { return x !== c[0]; }) ? ' class="df"' : "") + '><td>' + r[0] + '</td>' + c.map(function (x) { return '<td>' + x + '</td>'; }).join("") + '</tr>'; }).join("") + '</tbody></table></div>' +
      '<div class="vs-note">굵은 줄은 서로 다른 항목입니다.' + (P.some(function (h) { return !h.m; }) ? ' 예전에 저장한 안은 일부 값이 없어, 불러와 다시 저장하면 채워집니다.' : '') + '</div>';
  }
  function renderHistory() {
    var box = $("#vs-history");
    if (!box) return;
    var list = loadHist();
    if (!list.length) {
      $("#vs-history-card").hidden = true;
      box.innerHTML = '<div class="vs-empty">저장된 검토안이 없습니다. 상단 [검토안 저장]으로 현재 조건을 남길 수 있습니다.</div>';
      return;
    }
    $("#vs-history-card").hidden = false;
    box.innerHTML = list.map(function (h, i) {
      return '<div class="vs-hist-row"><div style="min-width:0"><b>' + esc(h.addr || "-") + '</b>' +
        '<small>' + esc(h.when) + ' · 지상 ' + h.floors + 'F · ' + n2(h.far) + '% · ' + n0(pyeong(h.la)) + '평</small></div>' +
        '<div class="vs-hist-act"><label class="vs-check"><input type="checkbox" data-hcmp="' + i + '"' + (CMP.indexOf(i) >= 0 ? " checked" : "") + ' /> 비교</label><button type="button" data-hload="' + i + '">불러오기</button>' +
        '<button type="button" data-hdel="' + i + '">삭제</button></div></div>';
    }).join("") + (list.length > 1 ? '<div id="vs-cmp">' + compareHtml(list) + '</div>' : '');
    $$("[data-hcmp]", box).forEach(function (b) {
      b.addEventListener("change", function () {
        var i = parseInt(b.getAttribute("data-hcmp"), 10); CMP = CMP.filter(function (x) { return x !== i; }); if (b.checked) CMP.push(i);
        if (CMP.length > 3) CMP.shift();
        renderHistory();
      });
    });
    $$("[data-hload]", box).forEach(function (b) {
      b.addEventListener("click", function () { loadHistAt(parseInt(b.getAttribute("data-hload"), 10)); });
    });
    $$("[data-hdel]", box).forEach(function (b) {
      b.addEventListener("click", function () {
        var list2 = loadHist();
        list2.splice(parseInt(b.getAttribute("data-hdel"), 10), 1); CMP = [];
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
        S.sbNext = h.sb || null; S.paramsAddr = h.addr;   // 다른 땅의 검토안도 저장한 조건 그대로 연다
        loadParcel(h.addr, h.lat, h.lng);
        return;
      }
      if (h.sb && S.sides) { S.sb = JSON.parse(JSON.stringify(h.sb)); applySetback(); }
      renderControls();
      renderAll(true);
      setStatus("저장된 검토안을 불러왔습니다. (" + h.when + ")", "ok");
    }
  }

  /* ---------------- 인쇄 리포트 (A4 · 7장) ----------------
     상업용 부동산 규모검토 리포트의 표준 구성을 따르되, 알이뷰의 딥 포레스트 그린·아로마티카 그린·
     민트 포인트로 다시 그렸습니다. 표지는 3D 매스, 본문은 라이트 톤 도면을 사용해 인쇄에서 읽히게 했습니다. */

  var RP_MASS = {
    dark: {
      bg1: "#0e251d", bg2: "#1d4a39", ground: "rgba(126,201,162,.07)", groundLine: "rgba(126,201,162,.5)",
      top: "#6dbd9b", wallA: "#3a8567", wallB: "#27614c", wallC: "#2b6a53",
      core: "#7ec9a2", coreTop: "#b7e6cd", edge: "rgba(8,28,21,.48)",
      label: "#eaf5ef", sub: "#a9cdba", accent: "#7ec9a2", shadow: "rgba(0,0,0,.35)"
    },
    light: {
      bg1: "#ffffff", bg2: "#f2f8f4", ground: "#e8f2ec", groundLine: "rgba(17,43,35,.28)",
      top: "#cbe4d7", wallA: "#a6cbb9", wallB: "#8bb8a3", wallC: "#9cc3b0",
      core: "#112b23", coreTop: "#2e7d5b", edge: "rgba(17,43,35,.42)",
      label: "#112b23", sub: "#4c6b5e", accent: "#006839", shadow: "rgba(17,43,35,.20)"
    }
  };

  /* 대지·층 폴리곤을 회전 투영해 매스를 그립니다 (영상·표지 공용)
     면 단위로 깊이를 계산해 먼 것부터 그리는 화가 알고리즘입니다. */
  function drawMassScene(g, W, H, o) {
    var M = S.M;
    if (!M || !S.localPoly || !S.localPoly.length) return null;
    var pal = RP_MASS[o.pal || "dark"];
    var yaw = o.yaw == null ? -0.62 : o.yaw;
    var tilt = (o.tilt == null ? 56 : o.tilt) * Math.PI / 180;
    var explode = o.explode || 0;
    var gap = explode * (S.params.floorHeight * 0.36);
    var floors = S.params.floors, f1 = S.params.f1Height, fh = S.params.floorHeight;
    // 화면은 아래로 갈수록 값이 커지므로 북쪽(y)을 뒤집어 넣는다. 안 뒤집으면 동·서가 바뀐다
    var south = function (pl) { return pl.map(function (p) { return [p[0], -p[1]]; }); };
    var site = south(S.localPoly);
    var polys = ((M.floorPolys && M.floorPolys.length) ? M.floorPolys : [S.localPoly]).map(south);
    var c = centroid(site);
    var cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    var sinT = Math.sin(tilt), cosT = Math.cos(tilt);

    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var i = 0; i < polys.length; i++) {
      for (var j = 0; j < polys[i].length; j++) {
        var px = polys[i][j][0] - c[0], py = polys[i][j][1] - c[1];
        var rx = px * cosY - py * sinY, ry = px * sinY + py * cosY;
        if (rx < minX) minX = rx; if (rx > maxX) maxX = rx;
        if (ry < minY) minY = ry; if (ry > maxY) maxY = ry;
      }
    }
    var zTop = f1 + (floors - 1) * fh + gap * floors + 2.6;
    var zBot = -((S.params.basement >= 1 ? S.params.b1Height : 0) + (S.params.basement > 1 ? (S.params.basement - 1) * S.params.b2Height : 0));
    var spanW = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    var spanH = spanY * sinT + (zTop - zBot) * cosT;
    var scale = Math.min((W * (o.fillX || 0.74)) / spanW, (H * (o.fillY || 0.66)) / spanH);
    var cx = W * (o.cx == null ? 0.5 : o.cx);
    var cy = H * (o.cy == null ? 0.56 : o.cy) + ((zTop + zBot) / 2) * scale * cosT;

    function pr(p, z) {
      var qx = p[0] - c[0], qy = p[1] - c[1];
      var rx = qx * cosY - qy * sinY, ry = qx * sinY + qy * cosY;
      return [cx + rx * scale, cy + ry * scale * sinT - z * scale * cosT, ry];
    }
    function path(pts) {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (var k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
      g.closePath();
    }
    function area2(pl) {
      var s = 0;
      for (var k = 0; k < pl.length; k++) {
        var a = pl[k], b = pl[(k + 1) % pl.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      return s;
    }
    var lightDir = [-0.6, -0.8];

    /* 지면 */
    if (o.ground !== false) {
      var sitePts = site.map(function (p) { return pr(p, 0); });
      if (o.shadow) {
        g.save();
        g.globalAlpha = 0.35;
        g.translate(W * 0.012, H * 0.016);
        g.fillStyle = pal.shadow;
        path(sitePts); g.fill();
        g.restore();
      }
      g.fillStyle = pal.ground; path(sitePts); g.fill();
      g.strokeStyle = pal.groundLine; g.lineWidth = Math.max(1.2, scale * 0.05);
      g.setLineDash([Math.max(6, scale * 0.6), Math.max(4, scale * 0.35)]); g.stroke(); g.setLineDash([]);
      if (o.grid !== false) {
        g.save(); g.beginPath(); path(sitePts); g.clip();
        var bb = bbox(site);
        g.strokeStyle = pal.groundLine; g.globalAlpha = 0.28; g.lineWidth = 1;
        for (var gx = Math.ceil(bb[0] / 10) * 10; gx < bb[2]; gx += 10) {
          var p1 = pr([gx, bb[1]], 0), p2 = pr([gx, bb[3]], 0);
          g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke();
        }
        for (var gy = Math.ceil(bb[1] / 10) * 10; gy < bb[3]; gy += 10) {
          var q1 = pr([bb[0], gy], 0), q2 = pr([bb[2], gy], 0);
          g.beginPath(); g.moveTo(q1[0], q1[1]); g.lineTo(q2[0], q2[1]); g.stroke();
        }
        g.restore();
      }
    }

    var faces = [];
    function box(pl, z0, z1, topCol, wallA, wallB, isCore) {
      var sign = area2(pl) > 0 ? 1 : -1;
      var depthAcc = 0;
      for (var k = 0; k < pl.length; k++) {
        var a = pl[k], b2 = pl[(k + 1) % pl.length];
        var q0 = pr(a, z0), q1 = pr(b2, z0), q2 = pr(b2, z1), q3 = pr(a, z1);
        depthAcc += (q0[2] + q1[2]) / 2;
        var dx = q1[0] - q0[0], dy = q1[1] - q0[1];
        var len = Math.hypot(dx, dy) || 1;
        var nx = (dy / len) * sign, ny = (-dx / len) * sign;
        var lam = Math.max(0, nx * lightDir[0] + ny * lightDir[1]);
        var shade = 0.68 + 0.34 * lam;
        faces.push({
          depth: (q0[2] + q1[2]) / 2,
          pts: [q0, q1, q2, q3],
          col: mixHex(lam > 0.5 ? wallA : wallB, shade),
          top: false, core: !!isCore
        });
      }
      var top = pl.map(function (p) { return pr(p, z1); });
      faces.push({ depth: depthAcc / Math.max(1, pl.length) + 0.02, pts: top, col: topCol, top: true, core: !!isCore });
    }

    // 지하 매스 — 지상 매스 뒤에 가려지므로 기본은 그리지 않는다(단면 표현 opt.under 일 때만)
    if (o.under && S.params.basement >= 1) {
      var bPoly = scalePoly(site, Math.sqrt(Math.min(1, S.params.basementRatio / 100)) * 0.995);
      box(bPoly, zBot, 0, mixHex(pal.wallB, 0.86), mixHex(pal.wallA, 0.72), mixHex(pal.wallB, 0.66), false);
    }
    // 지상 층
    for (var f = 1; f <= floors; f++) {
      var z0 = (f === 1 ? 0 : f1 + (f - 2) * fh) + (f - 1) * gap;
      var thick = (f === 1 ? f1 : fh) * (explode ? 0.8 : 0.985);
      var pl = polys[f - 1] || polys[polys.length - 1];
      var hi = o.highlight === f;
      box(pl, z0, z0 + thick,
        mixHex(pal.top, hi ? 1.14 : 1),
        mixHex(pal.wallA, hi ? 1.18 : 1),
        mixHex(pal.wallB, hi ? 1.14 : 1), false);
    }
    // 옥탑 코어 (계단·EV 실)
    var corePoly = o.core && M.corePoly ? south(M.corePoly) : null;
    var roofZ = (f1 + (floors - 1) * fh) + (floors - 1) * gap + (floors === 1 ? f1 : fh) * (explode ? 0.8 : 0.985);
    if (corePoly && corePoly.length > 2) {
      box(corePoly, roofZ, roofZ + Math.max(2.0, f1 * 0.5), mixHex(pal.coreTop, 1), pal.core, mixHex(pal.core, 0.86), true);
    }

    faces.sort(function (a, b2) { return a.depth - b2.depth; });
    faces.forEach(function (fc) {
      g.fillStyle = fc.col;
      path(fc.pts); g.fill();
      g.strokeStyle = pal.edge; g.lineWidth = Math.max(1, scale * 0.03); g.stroke();
      if (fc.top && !fc.core) {
        g.strokeStyle = mixHex(pal.top, 1.2); g.lineWidth = Math.max(1.4, scale * 0.05);
        path(fc.pts); g.stroke();
      }
    });

    /* 창호 띠 — 벽면에 얇은 밝은 선을 넣어 스케일을 읽게 한다 */
    g.save();
    g.globalAlpha = o.pal === "light" ? 0.5 : 0.3;
    g.strokeStyle = o.pal === "light" ? "#ffffff" : "#d6f0e2";
    g.lineWidth = Math.max(1, scale * 0.018);
    for (var ff = 1; ff <= floors; ff++) {
      var zz0 = (ff === 1 ? 0 : f1 + (ff - 2) * fh) + (ff - 1) * gap;
      var zz1 = zz0 + (ff === 1 ? f1 : fh) * (explode ? 0.8 : 0.985);
      var plf = polys[ff - 1] || polys[polys.length - 1];
      var zz = zz0 + (zz1 - zz0) * 0.58;
      g.beginPath();
      for (var q = 0; q < plf.length; q++) {
        var r0 = pr(plf[q], zz), r1 = pr(plf[(q + 1) % plf.length], zz);
        g.moveTo(r0[0], r0[1]); g.lineTo(r1[0], r1[1]);
      }
      g.stroke();
    }
    g.restore();

    /* 층 라벨 (분해도) */
    if (o.labels && explode) {
      g.font = "700 " + Math.round(W * (o.labelSize || 0.019)) + "px " + FONT_STACK;
      g.textAlign = "left"; g.textBaseline = "middle";
      var shown = 0;
      for (var lf = floors; lf >= 1 && shown < (o.maxLabels || 6); lf--, shown++) {
        var lz0 = (lf === 1 ? 0 : f1 + (lf - 2) * fh) + (lf - 1) * gap;
        var lz1 = lz0 + (lf === 1 ? f1 : fh) * 0.8;
        var pll = polys[lf - 1] || polys[polys.length - 1];
        var mid = (lz0 + lz1) / 2;
        var best = null, maxRx = -1e9;
        for (var m = 0; m < pll.length; m++) {
          var rrr = pr(pll[m], mid);
          if (rrr[0] > maxRx) { maxRx = rrr[0]; best = rrr; }
        }
        var lx = maxRx + W * 0.022, ly = best[1];
        var txt = (lf === 1 ? "1F" : lf + "F") + "  " + (S.params.uses[lf - 1] || "") + " · " + n0(pyeong(M.floorAreas[lf - 1] || 0)) + "평";
        g.strokeStyle = pal.accent; g.globalAlpha = 0.5; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(maxRx + 2, ly); g.lineTo(lx - 7, ly); g.stroke();
        g.globalAlpha = 1;
        var tw = g.measureText(txt).width;
        if (lx + tw > W - W * 0.02) lx = W - W * 0.02 - tw;
        g.fillStyle = pal.bg1; g.globalAlpha = 0.55;
        g.fillRect(lx - 5, ly - W * 0.014, tw + 10, W * 0.028);
        g.globalAlpha = 1;
        g.fillStyle = pal.label;
        g.fillText(txt, lx, ly);
      }
    }

    /* 높이 치수선 */
    if (o.dims) {
      var dimX = cx + minX * scale - W * 0.055;
      var edge = (minY + maxY) / 2 * scale * sinT * 0.25;
      var pTop = [dimX, cy + edge - zTop * scale * cosT];
      var pBot = [dimX, cy + edge];
      g.strokeStyle = pal.sub; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(pTop[0], pTop[1]); g.lineTo(pBot[0], pBot[1]); g.stroke();
      [pTop, pBot].forEach(function (p) {
        g.beginPath(); g.moveTo(p[0] - 4, p[1] + 4); g.lineTo(p[0] + 4, p[1] - 4); g.stroke();
      });
      g.save();
      g.translate(dimX - W * 0.012, (pTop[1] + pBot[1]) / 2);
      g.rotate(-Math.PI / 2);
      g.fillStyle = pal.sub; g.font = "700 " + Math.round(W * 0.017) + "px " + FONT_STACK;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("지상 " + n1(M.hTop) + "m", 0, 0);
      g.restore();
      var siteLeft = pr(site[0], 0);
      for (var si = 1; si < site.length; si++) {
        var sp = pr(site[si], 0);
        if (sp[0] < siteLeft[0]) siteLeft = sp;
      }
      g.strokeStyle = pal.accent; g.globalAlpha = 0.45; g.setLineDash([6, 5]);
      g.beginPath(); g.moveTo(dimX - 4, pBot[1]); g.lineTo(siteLeft[0] - 2, pBot[1]); g.stroke();
      g.setLineDash([]); g.globalAlpha = 1;
      g.fillStyle = pal.accent; g.font = "700 " + Math.round(W * 0.015) + "px " + FONT_STACK;
      g.textAlign = "left"; g.textBaseline = "alphabetic";
      g.fillText("GL ±0.0", dimX + 5, pBot[1] + W * 0.026);
    }
    return { scale: scale, cx: cx, cy: cy };
  }

  function hexToRgb(h) {
    h = String(h).replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function mixHex(hex, k) {
    var c = hexToRgb(hex);
    return "rgb(" + c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v * k))); }).join(",") + ")";
  }

  function massImage(W, H, pal, opt) {
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var g = cv.getContext("2d");
    var o = opt || {};
    var grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, RP_MASS[pal].bg1); grad.addColorStop(1, RP_MASS[pal].bg2);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    drawMassScene(g, W, H, {
      pal: pal, yaw: o.yaw, tilt: o.tilt, explode: o.explode, dims: o.dims,
      labels: o.labels, highlight: o.highlight, fillX: o.fillX, fillY: o.fillY, cy: o.cy, grid: o.grid
    });
    return cv.toDataURL("image/png");
  }

  /* 라이트 톤 인쇄 도면 (배치/주차) */
  function printPlanSvg(kind) {
    var M = S.M;
    if (!M || !S.localPoly.length) return "";
    var parking = kind === "parking";
    var W = 1160, H = 720, pad = 74;
    var poly = S.localPoly, b = bbox(poly);
    var w = Math.max(1, b[2] - b[0]), h = Math.max(1, b[3] - b[1]);
    var scale = Math.min((W - pad * 2) / w, (H - pad * 2) / h);
    var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    function tx(p) { return [(p[0] - cx) * scale + W / 2, -(p[1] - cy) * scale + H / 2]; }
    function d(pl) {
      return pl.map(function (p, i) { var q = tx(p); return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" ") + " Z";
    }
    function polyline(pl) {
      return pl.map(function (p, i) { var q = tx(p); return (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" ");
    }
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" class="rp-plan-svg">');
    out.push('<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>');
    // 10m 그리드
    out.push('<g stroke="#dbe9e1" stroke-width="1">');
    for (var gx = Math.floor(b[0] / 10) * 10; gx <= b[2]; gx += 10) {
      var p1 = tx([gx, b[1] - 4]), p2 = tx([gx, b[3] + 4]);
      out.push('<line x1="' + p1[0].toFixed(1) + '" y1="' + p1[1].toFixed(1) + '" x2="' + p2[0].toFixed(1) + '" y2="' + p2[1].toFixed(1) + '"/>');
    }
    for (var gy = Math.floor(b[1] / 10) * 10; gy <= b[3]; gy += 10) {
      var q1 = tx([b[0] - 4, gy]), q2 = tx([b[2] + 4, gy]);
      out.push('<line x1="' + q1[0].toFixed(1) + '" y1="' + q1[1].toFixed(1) + '" x2="' + q2[0].toFixed(1) + '" y2="' + q2[1].toFixed(1) + '"/>');
    }
    out.push('</g>');
    // 대지
    out.push('<path d="' + d(poly) + '" fill="#eef7f1" stroke="#112b23" stroke-width="2.4"/>');
    // 건축 바닥(1층 기준) — 대각 해치로 대지와 구분
    var footPoly = (M.floorPolys && M.floorPolys[0]) || M.footPoly || scalePoly(poly, 0.7);
    out.push('<defs><pattern id="rp-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<rect width="9" height="9" fill="#ffffff" fill-opacity="0"/><rect width="9" height="9" fill="#2e7d5b" fill-opacity=".10"/>' +
      '<line x1="0" y1="0" x2="0" y2="9" stroke="#2e7d5b" stroke-width="1.1" stroke-opacity=".35"/></pattern></defs>');
    out.push('<path d="' + d(footPoly) + '" fill="#e8f4ed"/>');
    out.push('<path d="' + d(footPoly) + '" fill="url(#rp-hatch)" stroke="#1f6a4c" stroke-width="2.6"/>');
    if (!parking) {
      var fxs = footPoly.map(tx);
      var fw = Math.max.apply(null, fxs.map(function (p) { return p[0]; })) - Math.min.apply(null, fxs.map(function (p) { return p[0]; }));
      var fh2 = Math.max.apply(null, fxs.map(function (p) { return p[1]; })) - Math.min.apply(null, fxs.map(function (p) { return p[1]; }));
      var fsz = clamp(Math.min(fw / 9, fh2 / 7), 12, 21);
      var fcx = (Math.max.apply(null, fxs.map(function (p) { return p[0]; })) + Math.min.apply(null, fxs.map(function (p) { return p[0]; }))) / 2;
      var fcy = Math.min.apply(null, fxs.map(function (p) { return p[1]; })) + fsz * 1.35;
      out.push('<text x="' + fcx.toFixed(1) + '" y="' + fcy.toFixed(1) + '" fill="#134a35" font-size="' + fsz.toFixed(1) + '" font-weight="800" text-anchor="middle">건축면적 ' + n0(M.foot) + '㎡</text>');
      out.push('<text x="' + fcx.toFixed(1) + '" y="' + (fcy + fsz * 1.05).toFixed(1) + '" fill="#3d5a4e" font-size="' + (fsz * 0.78).toFixed(1) + '" font-weight="700" text-anchor="middle">' + n1(pyeong(M.foot)) + '평 · 건폐율 ' + n2(M.bcr) + '%</text>');
    }
    // 코어
    if (M.corePoly) {
      out.push('<path d="' + d(M.corePoly) + '" fill="#112b23" stroke="#0b1d17" stroke-width="1.2"/>');
      var cc = tx(centroid(M.corePoly));
      var xs = M.corePoly.map(tx);
      var cw = Math.max.apply(null, xs.map(function (p) { return p[0]; })) - Math.min.apply(null, xs.map(function (p) { return p[0]; }));
      var fs = clamp(cw / 5.6, 15, 26);
      out.push('<text x="' + cc[0].toFixed(1) + '" y="' + (cc[1] + fs * 0.36).toFixed(1) + '" fill=\"#ffffff\" font-size="' + fs.toFixed(1) + '" font-weight="700" text-anchor="middle">코어 ' + n0(M.core) + '㎡</text>');
    }
    // 주차
    if (parking) {
      M.park.stalls.forEach(function (st) {
        var q = rectCorners(st).map(tx);
        out.push('<path d="' + q.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ") + ' Z" fill="' + (st.dis ? "#f6e3bd" : "#f2e2c0") + '" stroke="#b9903f" stroke-width="1.1"/>');
        var c0 = tx([st.x, st.y]);
        out.push('<text x="' + c0[0].toFixed(1) + '" y="' + (c0[1] + 5).toFixed(1) + '" fill="#5c4413" font-size="15" font-weight="700" text-anchor="middle">' + (st.dis ? "♿" : st.n) + '</text>');
      });
      M.park.rows.forEach(function (r) {
        var a = tx(r.aisleA), bb = tx(r.aisleB);
        out.push('<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + bb[0].toFixed(1) + '" y2="' + bb[1].toFixed(1) + '" stroke="#a8c6b6" stroke-width="16" stroke-opacity="0.30" stroke-linecap="round"/>');
        out.push('<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + bb[0].toFixed(1) + '" y2="' + bb[1].toFixed(1) + '" stroke="#7fa392" stroke-width="1.6" stroke-dasharray="10 8" stroke-opacity="0.75"/>');
      });
    }
    // 경계 치수 — 같은 길이가 반복되면 한 번만 표기
    var seenLen = {};
    for (var i = 0; i < poly.length; i++) {
      var e1 = poly[i], e2 = poly[(i + 1) % poly.length];
      var len = Math.hypot(e2[0] - e1[0], e2[1] - e1[1]);
      if (len < 6) continue;
      var key = len.toFixed(1);
      if (seenLen[key]) continue;
      seenLen[key] = true;
      var mid = tx([(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2]);
      var ox = mid[0] - W / 2, oy = mid[1] - H / 2;
      var on = Math.hypot(ox, oy) || 1;
      var lx2 = mid[0] + ox / on * 44, ly2 = mid[1] + oy / on * 44;
      out.push('<text x="' + lx2.toFixed(1) + '" y="' + (ly2 + 5).toFixed(1) + '" fill="#3d5a4e" font-size="19" font-weight="700" text-anchor="middle">' + n1(len) + 'm</text>');
    }
    // 일조권 이격선 (건축 바닥 위에 표기)
    if (M.daylight && M.daylight.applies) {
      var dY = b[3] - (M.daylightNeed || M.daylight.need);
      var a1 = tx([b[0], dY]), a2 = tx([b[2], dY]);
      out.push('<line x1="' + a1[0].toFixed(1) + '" y1="' + a1[1].toFixed(1) + '" x2="' + a2[0].toFixed(1) + '" y2="' + a2[1].toFixed(1) + '" stroke="#b8862a" stroke-width="1.6" stroke-dasharray="9 6"/>');
      out.push('<text x="' + ((a1[0] + a2[0]) / 2).toFixed(1) + '" y="' + (a1[1] + 24).toFixed(1) + '" fill="#8a6418" font-size="20" font-weight="700" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="5" stroke-linejoin="round">일조권 이격 ' + n1(M.daylightNeed || M.daylight.need) + 'm</text>');
    }
    // 스케일바·북쪽
    var barM = (b[2] - b[0] > 60) ? 20 : 10, barPx = barM * scale;
    var bx = 34, by = H - 34;
    out.push('<g><line x1="' + bx + '" y1="' + by + '" x2="' + (bx + barPx).toFixed(1) + '" y2="' + by + '" stroke="#112b23" stroke-width="2.4"/>' +
      '<line x1="' + bx + '" y1="' + (by - 5) + '" x2="' + bx + '" y2="' + (by + 5) + '" stroke="#112b23" stroke-width="2.4"/>' +
      '<line x1="' + (bx + barPx).toFixed(1) + '" y1="' + (by - 5) + '" x2="' + (bx + barPx).toFixed(1) + '" y2="' + (by + 5) + '" stroke="#112b23" stroke-width="2.4"/>' +
      '<text x="' + (bx + barPx / 2).toFixed(1) + '" y="' + (by - 9) + '" fill="#112b23" font-size="17" font-weight="700" text-anchor="middle">' + barM + 'm</text></g>');
    out.push('<g transform="translate(' + (W - 52) + ',44)"><path d="M0 26 L10 0 L20 26 L10 19 Z" fill="#112b23"/><text x="10" y="44" fill="#112b23" font-size="18" font-weight="700" text-anchor="middle">N</text></g>');
    out.push('</svg>');
    return out.join("");
  }

  function rpDef(label, val) {
    return '<div class="rp-def"><dt>' + label + '</dt><dd>' + val + '</dd></div>';
  }
  function rpTd(v, cls) { return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</td>'; }
  function rpPageHead(no, title, addr) {
    return '<div class="rp-head">' +
      '<div class="rp-brand"><img src="assets/review-icon.svg" alt="" /><b>RE<span>view</span></b><em>알이뷰</em>' +
      '<span class="rp-brand-line">' + esc(addr) + '</span></div>' +
      '<div class="rp-num"><b>' + no + '</b><span>' + esc(title) + '</span></div>' +
      '</div>';
  }
  function rpPageFoot(n, total) {
    return '<div class="rp-foot"><span>알이뷰 REview · 건축규모 검토서</span>' +
      '<span>' + esc(S.addr) + '</span><span>' + n + ' / ' + total + '</span></div>';
  }

  function buildReport() {
    var M = S.M;
    if (!M || !S.ready) return "";
    var p = S.params, B = bizCalc(), prof = profileOf();
    var today = new Date();
    var dateStr = today.getFullYear() + ". " + (today.getMonth() + 1) + ". " + today.getDate() + ".";
    var total = 8;
    var zones = zoneLimits();
    var massUrl = massImage(900, 1240, "dark", { yaw: -0.62, tilt: 56, fillX: 0.82, fillY: 0.74, cy: 0.54, dims: true });
    var pages = [];

    /* ---- 1. 표지 ---- */
    pages.push(
      '<section class="rp-page rp-cover">' +
        '<div class="rp-cover-top">' +
          '<div class="rp-brand rp-brand-lg"><img src="assets/review-icon-dark.svg" alt="" /><b>RE<span>view</span></b><em>알이뷰</em></div>' +
          '<div class="rp-cover-kicker">건축 규모 사전검토 · VOLUME STUDY</div>' +
          '<h1>건축규모 검토서</h1>' +
          '<p class="rp-cover-addr">' + esc(S.addr) + '</p>' +
          '<p class="rp-cover-meta">' + esc(zones.map(function (z) { return z.name; }).join(" · ") || "용도지역 미확인") + ' · ' + esc(prof.label) + '</p>' +
          '<div class="rp-cover-facts">' +
            '<div><span>대지면적</span><b>' + n1(pyeong(M.A)) + '평</b><em>' + n0(M.A) + '㎡</em></div>' +
            '<div><span>계획 규모</span><b>지상 ' + p.floors + '층</b><em>지하 ' + p.basement + '층</em></div>' +
            '<div><span>연면적</span><b>' + n1(pyeong(M.total)) + '평</b><em>' + n0(M.total) + '㎡</em></div>' +
            '<div><span>용적률</span><b>' + n2(M.far) + '%</b><em>상한 ' + n2(M.farLimit) + '%</em></div>' +
            '<div><span>건폐율</span><b>' + n2(M.bcr) + '%</b><em>상한 ' + n2(M.bcrLimit) + '%</em></div>' +
            '<div><span>계획 주차</span><b>' + M.planTotal + '대</b><em>' + needTxt(M) + '</em></div>' +
          '</div>' +
          '<p class="rp-cover-sum">' + esc(prof.label) + ' 기준 지상 ' + p.floors + '층·지하 ' + p.basement + '층, 연면적 ' + n1(pyeong(M.total)) + '평 규모가 가능합니다. ' +
            '용적률 ' + n2(M.far) + '%로 ' + (M.farGap > 0 ? '상한 ' + n2(M.farLimit) + '% 대비 ' + n2(M.farGap) + '%p 여유' : '상한 ' + n2(M.farLimit) + '% 초과') + '가 있고, 법정 주차 ' + M.need + '대에 대해 ' + M.planTotal + '대를 계획했습니다.</p>' +
        '</div>' +
        '<div class="rp-cover-band">' +
          '<img src="' + massImage(1500, 860, "dark", { yaw: -0.58, tilt: 50, fillX: 0.46, fillY: 0.82, cy: 0.6, dims: true, grid: false }) + '" alt="" />' +
          '<div class="rp-cover-band-fade"></div>' +
          '<div class="rp-cover-foot">' +
            '<div><span>작성</span><b>신한투자증권 부동산팀 수석 김준환</b></div>' +
            '<div><span>작성일</span><b>' + dateStr + '</b></div>' +
            '<p>본 검토서는 공개 데이터(VWorld·국토교통부)와 입력 조건에 따른 개략 검토이며, 인허가 가능성·설계 적정성을 확정하지 않습니다.</p>' +
          '</div>' +
        '</div>' +
      '</section>');

    /* ---- 2. 대상지 개요 ---- */
    var desigHtml = (S.designations || []).filter(function (d) { return d.name && !/^도시지역$/.test(d.name); })
      .map(function (d) {
        return '<span class="rp-chip' + (d.flag === "저촉" ? " touch" : "") + '">' + esc(d.name) + '<i>' + esc(d.flag || "") + '</i></span>';
      }).join("");
    var zoneRows = zones.map(function (z) {
      return '<tr>' + rpTd(esc(z.name), "l") + rpTd(n0(z.area) + ' (' + n1(pyeong(z.area)) + ')') + rpTd(z.bcr + '%') + rpTd(z.far + '%') + '</tr>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("01", "대상지 개요", S.addr) +
        '<div class="rp-fig rp-fig-wide">' + printPlanSvg("plan") +
          '<p class="rp-cap">1층 기준 배치도 · 대지 경계(진한 선) · 건축 바닥(해치) · 코어(검정) · 일조권 이격(점선)</p></div>' +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">토지 기본정보</h3>' +
            '<div class="rp-defs">' +
              rpDef("지번", esc(S.addr)) +
              rpDef("PNU", esc(S.pnu || "-")) +
              rpDef("지목", esc(S.jimok || "-")) +
              rpDef("대장상 대지면적", m2p(S.la0)) +
              (S.sbOut && S.sbOut.cut > 0 ? rpDef("건축선 후퇴 뒤", m2p(S.la)) : "") +
              rpDef("개별공시지가", S.jiga ? n0(S.jiga) + "원/㎡" + (S.jigaYear ? " (" + S.jigaYear + ")" : "") : "-") +
              rpDef("공시지가 기준 평가액", S.jiga ? eok(S.jiga * S.la0 / 10000) : "-") +
              rpDef("기존 건물", S.bldg ? ([S.bldg.ba ? m2p(S.bldg.ba) : null, S.bldg.yb ? S.bldg.yb + "년" : null, S.bldg.note || null].filter(Boolean).join(" · ") || "-") : "-") +
              rpDef("지구단위계획", dguInside().length ? "포함 · " + esc(dguInside().map(function (d) { return d.name; }).join(", ")) : (dguNear() ? "접함(경계 인접)" : "해당 없음")) +
            '</div>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">용도지역 편입 면적</h3>' +
            '<table class="rp-tbl"><thead><tr><th>용도지역</th><th>면적(㎡ · 평)</th><th>건폐율</th><th>용적률</th></tr></thead><tbody>' + zoneRows + '</tbody>' +
            '<tfoot><tr><td>합계</td><td>' + n0(S.la0) + ' (' + n1(pyeong(S.la0)) + ')</td><td colspan="2">' + esc(basisLabel()) + ' 기준 가중평균</td></tr></tfoot></table>' +
            '<p class="rp-note">용도지역별 면적은 VWorld 용도지역 도형과 필지 경계의 교차 면적입니다. 건폐율·용적률은 면적 가중평균이며, 지구단위계획·정비구역이 더 낮게 정하면 그 기준이 우선합니다.</p>' +
            '<h3 class="rp-h3">용도지구 · 구역 · 기타 지정</h3>' +
            '<div class="rp-chips">' + (desigHtml || '<span class="rp-note">지정 내역이 없습니다.</span>') + '</div>' +
            '<p class="rp-note">출처: VWorld 토지이용계획 속성 · ‘포함/저촉’은 원문 표기 그대로입니다.</p>' +
            (S.dgu && S.dgu.length ? '<div class="rp-callout"><b>지구단위계획 확인</b><span>' + esc(S.dgu.map(function (d) { return d.name; }).join(", ")) + ' 구역입니다. 건폐율·용적률·높이 기준이 조례와 다를 수 있어 원문 확인이 필요합니다.</span></div>' : '') +
          '</div>' +
        '</div>' +
        '<h3 class="rp-h3">이 대지에서 가능한 규모</h3>' +
        '<div class="rp-kpis5">' +
          '<div><span>건축면적</span><b>' + n1(pyeong(M.foot)) + '평</b><em>' + n0(M.foot) + '㎡ · 건폐율 ' + n2(M.bcr) + '%</em></div>' +
          '<div><span>연면적</span><b>' + n1(pyeong(M.total)) + '평</b><em>' + n0(M.total) + '㎡ (지하 포함)</em></div>' +
          '<div><span>규모</span><b>지상 ' + p.floors + '층</b><em>지하 ' + p.basement + '층</em></div>' +
          '<div><span>높이</span><b>' + n1(M.hTop) + 'm</b><em>1층 ' + n1(p.f1Height) + 'm 기준</em></div>' +
          '<div><span>주차</span><b>' + M.planTotal + '대</b><em>법정 ' + needTxt(M) + '</em></div>' +
        '</div>' +
        rpPageFoot(2, total) + '</section>');

    /* ---- 3. 계획 개요 ---- */
    var useList = Object.keys(M.useAreas).sort(function (a, b) { return M.useAreas[b] - M.useAreas[a]; });
    var useMax = Math.max.apply(null, useList.map(function (u) { return M.useAreas[u]; }).concat([1]));
    var useBars = useList.map(function (u) {
      return '<div class="rp-bar"><span class="rp-bar-l">' + esc(u) + '</span>' +
        '<span class="rp-bar-t"><i style="width:' + (M.useAreas[u] / useMax * 100).toFixed(1) + '%;background:#2e7d5b"></i></span>' +
        '<b>' + n0(pyeong(M.useAreas[u])) + '평</b></div>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("02", "신축 계획 개요", S.addr) +
        '<div class="rp-cols rp-cols-wide">' +
          '<div class="rp-col">' +
            '<div class="rp-fig rp-fig-mass"><img src="' + massImage(820, 980, "dark", { yaw: -0.58, tilt: 50, fillX: 0.9, fillY: 0.82, labels: false, dims: false, cy: 0.52, grid: false, ground: false }) + '" alt="" />' +
            '<p class="rp-cap">검토안 3D 매스 · 지상 ' + p.floors + 'F / 지하 ' + p.basement + 'F · 높이 ' + n1(M.hTop) + 'm</p></div>' +
            '<div class="rp-kpis4">' +
              '<div><span>건축면적</span><b>' + n1(pyeong(M.foot)) + '평</b></div>' +
              '<div><span>연면적</span><b>' + n1(pyeong(M.total)) + '평</b></div>' +
              '<div><span>지상 높이</span><b>' + n1(M.hTop) + 'm</b></div>' +
              '<div><span>지하 깊이</span><b>' + n1(M.hBot) + 'm</b></div>' +
            '</div>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">계획 규모와 상한 비교</h3>' +
            '<table class="rp-tbl rp-tbl-kv"><tbody>' +
              '<tr><th>계획 용도</th><td>' + esc(prof.label) + '</td></tr>' +
              '<tr><th>층수</th><td>지상 ' + p.floors + '층 · 지하 ' + p.basement + '층</td></tr>' +
              '<tr><th>건축면적</th><td>' + m2p(M.foot) + '</td></tr>' +
              '<tr><th>용적률 산정면적</th><td>' + m2p(M.farArea) + '</td></tr>' +
              '<tr><th>전체 연면적</th><td>' + m2p(M.total) + '</td></tr>' +
              '<tr><th>건폐율</th><td><b>' + n2(M.bcr) + '%</b> / 상한 ' + n2(M.bcrLimit) + '% <em class="rp-em">' + (M.bcrLimit - M.bcr > 0.05 ? '여유 ' + n2(M.bcrLimit - M.bcr) + '%p' : (M.bcrLimit - M.bcr < -0.05 ? '초과 ' + n2(M.bcr - M.bcrLimit) + '%p' : '상한과 동일')) + '</em></td></tr>' +
              '<tr><th>용적률</th><td><b>' + n2(M.far) + '%</b> / 상한 ' + n2(M.farLimit) + '% <em class="rp-em">' + (M.farGap > 0.5 ? '여유 ' + n2(M.farGap) + '%p' : M.farGap < -0.5 ? '초과 ' + n2(-M.farGap) + '%p' : '상한 근접') + '</em></td></tr>' +
              '<tr><th>높이</th><td>지상 ' + n1(M.hTop) + 'm · 지하 ' + n1(M.hBot) + 'm <em class="rp-em">1층 ' + n1(p.f1Height) + 'm · 기준층 ' + n1(p.floorHeight) + 'm</em></td></tr>' +
              '<tr><th>기준층 바닥</th><td>' + n0(M.foot) + '㎡ <em class="rp-em">상층부 ' + n0(M.upperF) + '㎡ (1층의 ' + p.upperRatio + '%)</em></td></tr>' +
              '<tr><th>코어</th><td>' + n0(M.core) + '㎡/층 <em class="rp-em">바닥의 ' + Math.round((M.coreRatio || 0) * 100) + '% · ' + esc((CORE_TYPES[p.coreType] || CORE_TYPES.normal).name) + '</em></td></tr>' +
              '<tr><th>전용(추정)</th><td>' + m2p(M.netGround) + ' <em class="rp-em">전용률 ' + Math.round(prof.eff * 100) + '%</em></td></tr>' +
              '<tr><th>주차</th><td>계획 ' + M.planTotal + '대 <em class="rp-em">지상 ' + M.groundStalls + ' · 지하 ' + M.underCap + ' · ' + needTxt(M) + '</em></td></tr>' +
            '</tbody></table>' +
          '</div>' +
        '</div>' +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">계획 전제</h3>' +
            '<table class="rp-tbl rp-tbl-kv"><tbody>' +
              '<tr><th>기준층·상층부</th><td>기준층 ' + n0(M.foot) + '㎡ · 상층부 ' + n0(M.upperF) + '㎡ (' + p.upperRatio + '%)</td></tr>' +
              '<tr><th>지하 규모</th><td>지하 ' + p.basement + '층 · 층당 ' + n0(M.bAreas[0] || 0) + '㎡ (대지의 ' + p.basementRatio + '%)</td></tr>' +
              '<tr><th>층고</th><td>1층 ' + n1(p.f1Height) + 'm · 2층 이상 ' + n1(p.floorHeight) + 'm · 지하 ' + n1(p.b1Height) + 'm</td></tr>' +
              '<tr><th>코어 구성</th><td>' + esc((CORE_TYPES[p.coreType] || CORE_TYPES.normal).label) + ' · ' + n0(M.core) + '㎡/층</td></tr>' +
              '<tr><th>주차 방식</th><td>' + (p.parkMode === "machine" ? "기계식(2단)" : p.parkMode === "under" ? "지하 자주식" : "지상 + 지하 자주식") + '</td></tr>' +
            '</tbody></table>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">계획 용도 구성</h3>' +
            '<div class="rp-bars">' + useBars + '</div>' +
            '<p class="rp-note">전용·공용 구분은 코어와 주차 배치를 반영한 개략값이며, 구조·설비 방식은 미정입니다.</p>' +
          '</div>' +
        '</div>' +
        (function () {
          var A2 = useAudit();
          var rows = (A2.items && A2.items.length ? A2.items : [{ zone: (A2.primary || "-"), lv: "ok", why: "선택한 용도가 이 용도지역에서 허용됩니다." }]).map(function (it) {
            var cls = it.lv === "no" ? "no" : it.lv === "cond" ? "cond" : "ok";
            var lbl = it.lv === "no" ? "불가" : it.lv === "cond" ? "조건부" : "허용";
            return '<tr><td class="l">' + esc(it.zone) + '</td><td class="c"><span class="rp-tag ' + cls + '">' + lbl + '</span></td><td class="l">' + esc(it.why || "-") + '</td></tr>';
          }).join("");
          return '<h3 class="rp-h3">용도 적합성 검토</h3>' +
            '<table class="rp-tbl rp-tbl-audit"><thead><tr><th>용도지역</th><th>판정</th><th>근거</th></tr></thead><tbody>' + rows + '</tbody></table>' +
            '<p class="rp-note">판정은 국토계획법 시행령 별표(용도지역 안에서의 건축제한)와 서울특별시 도시계획 조례를 기준으로 한 개략 판정입니다. 조건부 허용은 규모·입지 요건을 충족해야 합니다.</p>';
        })() +
        rpPageFoot(3, total) + '</section>');

    /* ---- 4. 층별 면적표 ---- */
    var areaRows = [];
    var floorBars = [];
    var floorMax = Math.max.apply(null, M.floorAreas.concat(M.bAreas).concat([1]));
    for (var f = p.floors; f >= 1; f--) {
      var a = M.floorAreas[f - 1] || 0;
      var net = Math.max(0, a - M.core);
      areaRows.push('<tr><td class="c">' + f + 'F</td><td class="l">' + esc(p.uses[f - 1] || "-") + '</td><td class="c">' + n1(p.f1Height + (f - 1) * p.floorHeight) + '</td>' +
        '<td>' + n0(net) + '</td><td>' + n0(M.core) + '</td><td>0</td><td class="b">' + n0(a) + '</td><td class="s">' + n1(pyeong(a)) + '</td></tr>');
      floorBars.push({ l: f + "F", net: net, core: M.core, total: a });
    }
    for (var bk = 1; bk <= p.basement; bk++) {
      var ba = M.bAreas[bk - 1] || 0, bcore = Math.round(M.core * 0.6);
      var bpark = Math.max(0, ba - bcore - (bk === 1 ? ba * 0.06 : 0));
      areaRows.push('<tr class="b-row"><td class="c">B' + bk + '</td><td class="l">' + (bk === 1 ? (prof.dwellLabel === "공동주택" ? "부대시설 + 주차" : "근생·업무 + 주차") : "주차장") + '</td><td class="c">-' + n1(p.b1Height + (bk - 1) * p.b2Height) + '</td>' +
        '<td>' + n0(Math.max(0, ba - bcore - bpark)) + '</td><td>' + n0(bcore) + '</td><td>' + n0(bpark) + '</td><td class="b">' + n0(ba) + '</td><td class="s">' + n1(pyeong(ba)) + '</td></tr>');
      floorBars.push({ l: "B" + bk, net: Math.max(0, ba - bcore - bpark), core: bcore, total: ba, under: true });
    }
    var stackHtml = floorBars.map(function (r) {
      return '<div class="rp-bar"><span class="rp-bar-l">' + r.l + '</span>' +
        '<span class="rp-bar-t">' +
          '<i style="width:' + (r.net / floorMax * 100).toFixed(1) + '%;background:' + (r.under ? "#9fc4b2" : "#2e7d5b") + '"></i>' +
          '<i style="width:' + (r.core / floorMax * 100).toFixed(1) + '%;background:#b9d9c8"></i>' +
        '</span>' +
        '<b>' + n0(r.total) + '㎡</b></div>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("03", "층별 면적표", S.addr) +
        '<p class="rp-lead">면적은 ㎡와 평을 함께 표기했습니다. 전용(추정) + 층공용(코어) + 주차·설비 = 층 전체이며, 높이는 지표면(GL) 기준 누적값입니다.</p>' +
        '<table class="rp-tbl rp-tbl-area"><thead><tr><th>층</th><th>계획 용도</th><th>높이(m)</th><th>전용(㎡)</th><th>층공용(㎡)</th><th>주차·설비(㎡)</th><th>층 전체(㎡)</th><th>평</th></tr></thead>' +
        '<tbody>' + areaRows.join("") +
        '<tr class="sum"><td class="c">지상 소계</td><td></td><td></td><td>' + n0(M.netGround) + '</td><td>' + n0(M.coreTotal) + '</td><td>0</td><td>' + n0(M.farArea) + '</td><td class="s">' + n1(pyeong(M.farArea)) + '</td></tr>' +
        '<tr class="sum"><td class="c">지하 소계</td><td></td><td></td><td>-</td><td>-</td><td>' + n0(M.bTotal) + '</td><td>' + n0(M.bTotal) + '</td><td class="s">' + n1(pyeong(M.bTotal)) + '</td></tr>' +
        '<tr class="total"><td class="c">전체 합계</td><td></td><td></td><td>' + n0(M.netGround) + '</td><td>' + n0(M.coreTotal) + '</td><td>' + n0(M.bTotal) + '</td><td>' + n0(M.total) + '</td><td class="s">' + n1(pyeong(M.total)) + '</td></tr>' +
        '</tbody></table>' +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">층별 면적 구성</h3>' +
            '<div class="rp-bars rp-bars-sm">' + stackHtml + '</div>' +
            '<div class="rp-legend"><span><i style="background:#2e7d5b"></i>전용(추정)</span><span><i style="background:#b9d9c8"></i>층공용(코어)</span><span><i style="background:#9fc4b2"></i>지하 전용</span></div>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">면적 해석</h3>' +
            '<div class="rp-kpis4">' +
              '<div><span>지상 연면적</span><b>' + n1(pyeong(M.farArea)) + '평</b></div>' +
              '<div><span>지하 연면적</span><b>' + n1(pyeong(M.bTotal)) + '평</b></div>' +
              '<div><span>전용 비율</span><b>' + Math.round(M.netGround / Math.max(1, M.total) * 100) + '%</b></div>' +
              '<div><span>코어 비율</span><b>' + Math.round(M.coreTotal / Math.max(1, M.farArea) * 100) + '%</b></div>' +
            '</div>' +
            '<div class="rp-callout"><b>용적률 계산</b><span>지상 층 전체 면적 ' + n0(M.farArea) + '㎡ ÷ 대지면적 ' + n0(M.A) + '㎡ × 100 = <b>' + n2(M.far) + '%</b>. 지하 면적(' + n0(M.bTotal) + '㎡)은 용적률에 포함되지 않습니다.</span></div>' +
            '<p class="rp-note">전용(추정)은 코어·주차·설비를 뺀 값으로 실제 설계의 전용률과 차이가 날 수 있습니다. 지하 1층은 근생·업무(추정)와 주차가 섞여 있어 두 항목으로 나눠 표기했습니다.</p>' +
          '</div>' +
        '</div>' +
        (function () {
          var byUse = {}, order = [];
          for (var q = 1; q <= p.floors; q++) {
            var u = p.uses[q - 1] || "-";
            if (!byUse[u]) { byUse[u] = { area: 0, floors: [] }; order.push(u); }
            byUse[u].area += M.floorAreas[q - 1] || 0;
            byUse[u].floors.push(q + "F");
          }
          var rows = order.sort(function (a, b2) { return byUse[b2].area - byUse[a].area; }).map(function (u) {
            return '<tr><td class="l">' + esc(u) + '</td><td class="l">' + esc(byUse[u].floors.join(" · ")) + '</td><td>' + n0(byUse[u].area) + '</td><td class="s">' + n1(pyeong(byUse[u].area)) + '</td><td class="b">' + Math.round(byUse[u].area / Math.max(1, M.farArea) * 100) + '%</td></tr>';
          }).join("");
          return '<h3 class="rp-h3">층별 용도 배분</h3>' +
            '<table class="rp-tbl"><thead><tr><th>용도</th><th>해당 층</th><th>면적(㎡)</th><th>평</th><th>비중</th></tr></thead><tbody>' + rows + '</tbody></table>';
        })() +
        rpPageFoot(4, total) + '</section>');

    /* ---- 5. 사업수지 ---- */
    var bizHtml = bizRows(B).map(function (r) {
      return '<tr><td class="g">' + (r[0] || "") + '</td><td class="l">' + r[1] + '</td><td class="b">' + (r[2] == null ? (r[4] || "—") : eok(r[2])) + '</td><td class="l note">' + esc(r[3]) + '</td></tr>';
    }).join("");
    var costItems = [
      { l: "건축공사비", v: B.buildCost, c: "#2e7d5b" },
      { l: "신축 취득세", v: B.newTax, c: "#4f9f7b" },
      { l: "공사 예비비", v: B.reserve, c: "#7ec9a2" },
      { l: "주차설비", v: B.lift, c: "#9fc4b2" },
      { l: "설계·명도·철거 등", v: B.F ? B.total - B.buildCost - B.newTax - B.reserve - B.interest - B.buy - B.taxBuy : 0, c: "#9fc4b2" },
      { l: "매입가·부대비", v: (B.buy + B.taxBuy + B.broker), c: "#b8862a" },
      { l: "대출 이자", v: B.interest, c: "#c9a86a" }
    ].filter(function (x) { return x.v > 0; });
    var costMax = Math.max.apply(null, costItems.map(function (x) { return x.v; }).concat([1]));
    var costBars = costItems.map(function (x) {
      return '<div class="rp-bar"><span class="rp-bar-l">' + x.l + '</span>' +
        '<span class="rp-bar-t"><i style="width:' + (x.v / costMax * 100).toFixed(1) + '%;background:' + x.c + '"></i></span>' +
        '<b>' + eok(x.v) + '</b></div>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("04", "개략 사업수지", S.addr) +
        '<div class="rp-kpis4 rp-kpis4-lg">' +
          '<div><span>총사업비</span><b>' + eok(B.total) + '</b></div>' +
          '<div><span>필요 자기자금</span><b>' + eok(B.self) + '</b></div>' +
          '<div class="acc"><span>예상 사업이익</span><b>' + (B.profit == null ? bizNa(B) : eok(B.profit)) + '</b></div>' +
          '<div><span>손익분기 매각가</span><b>' + eok(B.bep) + '</b><em>' + (B.F ? "모든 비용 포함" : BEP_NOTE) + '</em></div>' +
        '</div>' +
        '<table class="rp-tbl rp-tbl-biz"><thead><tr><th>구분</th><th>항목</th><th>금액</th><th>산출 근거</th></tr></thead><tbody>' + bizHtml + '</tbody></table>' +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">비용 구성</h3>' +
            '<div class="rp-bars">' + (costBars || '<p class="rp-note">입력된 비용이 없습니다.</p>') + '</div>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">수익성 가정</h3>' +
            '<table class="rp-tbl rp-tbl-kv"><tbody>' +
              (B.F ? DC.feasAssume(B.F).map(function (x) { return '<tr><th>' + x[0] + '</th><td>' + x[1] + (x[2] ? ' <em class="rp-em">바꾼 값</em>' : '') + '</td></tr>'; }).join("") :
              '<tr><th>공사비 단가</th><td>' + n0(B.unit) + '만원/평 · 산정 ' + n0(B.totalP) + '평</td></tr>' +
              '<tr><th>매입 취득세율</th><td>' + B.taxBuyRate + '% (취득세 4% + 지방교육세 0.4% + 농특세 0.2%)</td></tr>' +
              '<tr><th>신축 취득세율</th><td>' + B.taxNewRate + '%</td></tr>' +
              '<tr><th>매입 중개·법무</th><td>' + B.brokerRate + '%</td></tr>' +
              '<tr><th>공사 예비비</th><td>' + p.biz.reserve + '%</td></tr>' +
              '<tr><th>대출</th><td>' + eok(B.loan) + ' · 금리 ' + p.biz.rate + '% · ' + (p.biz.months / 12).toFixed(1) + '년</td></tr>' +
              '<tr><th>매각 비용</th><td>' + p.biz.sellCost + '%</td></tr>') +
              '<tr><th>예상 매각대금</th><td>' + (B.hasSell ? (B.direct ? '직접 입력 ' : '거래 사례 ') + eok(B.sell) : NO_SELL) + '</td></tr>' +
              '<tr><th>수익률</th><td>' + (B.roi == null ? bizNa(B) : '총투자 ' + n1(B.roi) + '% · 자기자본 ' + (B.roe == null ? "—" : n1(B.roe) + "%")) + '</td></tr>' +
            '</tbody></table>' +
          '</div>' +
        '</div>' +
        (B.F ? '<p class="rp-note">땅값 한도(이익 0%): 거래 사례 ' + DC.feasLimit(B.F.deal) + (B.F.inc ? ' · 임대수익 ' + DC.feasLimit(B.F.inc) : '') + '. 공사비는 지하를 포함한 연면적 ' + n0(B.totalP) + '평에 평당 ' + n0(B.unit) + '만원을 적용했습니다. 법인 중과·감면, 부가세 정산, 소득·법인세는 반영하지 않았습니다.</p>' :
        '<p class="rp-note">공사비는 지상 연면적 ' + n0(B.groundP) + '평과 지하 굴착 환산 ' + n0(B.underP) + '평(층고 4m 기준 근사)에 평단 ' + n0(B.unit) + '만원을 적용했습니다. 법인 중과·감면, 부가세 정산, 소득·법인세는 반영하지 않았습니다. ' + SELL_NOTICE + ' 매입가와 매각가를 함께 넣으면 사업이익·수익률이 계산됩니다.</p>') +
        rpPageFoot(5, total) + '</section>');

    /* ---- 6. 적용 기준 ---- */
    var zoneCmp = zones.map(function (z) {
      var legal = ZONE[z.name] || { bcr: "-", far: "-" };
      return '<tr>' + rpTd(esc(z.name), "l") + rpTd(n0(z.area) + ' (' + n1(pyeong(z.area)) + ')') +
        rpTd(legal.bcr + '% / ' + legal.far + '%') + rpTd(z.bcr + '% / ' + z.far + '%') + '</tr>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("05", "적용 기준과 검토 전제", S.addr) +
        '<h3 class="rp-h3">이번 검토에 적용한 기준</h3>' +
        '<table class="rp-tbl rp-tbl-kv"><tbody>' +
          '<tr><th>적용 용도지역</th><td>' + esc(zones.map(function (z) { return z.name; }).join(" · ")) + '</td></tr>' +
          '<tr><th>건폐율 상한</th><td>' + n2(M.bcrLimit) + '% <em class="rp-em">' + (M.bcrLimit >= M.bcr ? "계획 " + n2(M.bcr) + "%" : "") + ' · ' + esc(basisLabel()) + '</em></td></tr>' +
          '<tr><th>용적률 상한</th><td>' + n2(M.farLimit) + '% <em class="rp-em">계획 ' + n2(M.far) + '%</em></td></tr>' +
          '<tr><th>법적 근거</th><td>국토의 계획 및 이용에 관한 법률 시행령 제84조·제85조, 서울특별시 도시계획 조례 제44조·제48조</td></tr>' +
          '<tr><th>높이 제한</th><td>' + (M.daylight && M.daylight.applies ? '일조권 사선제한 적용 · 필요 이격 ' + n1(M.daylightNeed || M.daylight.need) + 'm <em class="rp-em">확보 ' + n1(M.daylightGap == null ? 0 : M.daylightGap) + 'm</em>' : '용도지역 높이 제한 없음 · 가로구역별 최고높이 별도 확인') + '</td></tr>' +
          '<tr><th>일조권</th><td>건축법 제61조 (정북방향 이격거리 9m 이하 구간의 높이 제한)</td></tr>' +
          '<tr><th>주차 기준</th><td>서울특별시 주차장 설치 및 관리 조례 별표 2 · 건축법 시행령 제27조</td></tr>' +
          '<tr><th>예상 매각대금 산출</th><td>' + (B.direct ? '직접 입력' : B.F ? '거래 사례로 본 완공 가치(최적용도와 같은 식)' : NO_SELL) + '</td></tr>' +
        '</tbody></table>' +
        '<h3 class="rp-h3">용도지역별 상한 비교</h3>' +
        '<table class="rp-tbl"><thead><tr><th>용도지역</th><th>편입 면적(㎡ · 평)</th><th>법정 상한 (건폐/용적)</th><th>이번 적용 (건폐/용적)</th></tr></thead><tbody>' + zoneCmp + '</tbody></table>' +
        '<p class="rp-note">법정 상한은 국토계획법 시행령 제84·85조, 이번 적용값은 서울특별시 도시계획 조례 기준입니다. 지구단위계획구역은 계획이 정한 값이 조례보다 우선할 수 있습니다.</p>' +
        (M.daylight && M.daylight.applies ? '<h3 class="rp-h3">일조권 사선제한 계산</h3>' +
          '<table class="rp-tbl"><thead><tr><th>항목</th><th>값</th><th>항목</th><th>값</th></tr></thead><tbody>' +
            '<tr><td class="l">필지 남북 깊이</td><td>' + n1(M.daylight.siteNS) + 'm</td><td class="l">건축면 남북 깊이</td><td>' + n1(M.daylight.footNS) + 'm</td></tr>' +
            '<tr><td class="l">정북 이격 여유</td><td>' + n1(M.daylight.room) + 'm</td><td class="l">현재 높이에서 필요 이격</td><td>' + n1(M.daylightNeed || M.daylight.need) + 'm</td></tr>' +
            '<tr><td class="l">배치로 확보한 이격</td><td>' + n1(M.daylightGap == null ? 0 : M.daylightGap) + 'm</td><td class="l">사선제한상 최대 높이</td><td>' + n1(M.daylight.maxH) + 'm</td></tr>' +
          '</tbody></table>' +
          '<p class="rp-note">건축법 제61조·시행령 제86조: 정북방향 대지경계선으로부터 9m 이하인 부분은 높이 4m 이하 또는 정북 이격거리의 2배 이하로 제한됩니다. 인접 대지가 주거지역이 아닌 경우 적용이 달라질 수 있습니다.</p>' : '') +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">검토 전제</h3>' +
            '<ul class="rp-dots">' +
              '<li>대지면적은 공부상 면적(' + n0(S.la0) + '㎡)' + (S.sbOut && S.sbOut.cut > 0 ? '에서 건축선 후퇴 ' + n1(S.sbOut.cut) + '㎡(지적도 추정)를 뺀 값을' : '을') + ' 기준으로 하며, 지적도 형상과의 차이는 반영하지 않았습니다.</li>' +
              '<li>예상 매각대금의 지역 토지 평당가는 국토교통부 상업·업무용 토지 실거래(최근 3년) 중위값이고, 실거래 좌표는 법정동 단위로만 공개되어 반경은 법정동 중심까지의 거리로 근사했습니다.</li>' +
              '<li>용도지역별 면적 배분은 VWorld 도형과 필지 경계의 교차 면적입니다.</li>' +
              '<li>건폐율·용적률은 대표 용도지역 면적 가중평균이며, 지구단위계획·정비구역 기준은 별도 확인이 필요합니다.</li>' +
              '<li>높이는 1층 ' + n1(p.f1Height) + 'm·기준층 ' + n1(p.floorHeight) + 'm 가정이며, 옥탑·설비층은 제외했습니다.</li>' +
              (S.M && S.M.capOn ? '<li>주차는 서울시 조례 별표 3(주차상한제)의 최고한도 기준이며, 지역 경계는 사용자가 고른 값입니다.</li>' : '<li>주차는 서울시 조례 별표 2 기준이며, 설치제한지역·역세권 완화·기계식 인정특례는 반영하지 않았습니다.</li>') +
            '</ul>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">규모 산정 근거</h3>' +
            '<ul class="rp-dots">' +
              '<li>건축면적 = 대지면적 × 건폐율 상한 = ' + n0(M.A) + '㎡ × ' + n2(M.bcrLimit) + '% = ' + n0(M.footRaw || M.foot) + '㎡' + (M.footRaw && M.footRaw - M.foot > 0.5 ? ' → 일조권 이격으로 ' + n0(M.foot) + '㎡로 축소' : '') + '</li>' +
              '<li>연면적 = 기준층 ' + n0(M.foot) + '㎡ × ' + p.floors + '층 (상층부 ' + p.upperRatio + '%) = ' + n0(M.farArea) + '㎡</li>' +
              '<li>용적률 = ' + n0(M.farArea) + '㎡ ÷ ' + n0(M.A) + '㎡ × 100 = ' + n2(M.far) + '% (상한 ' + n2(M.farLimit) + '%)</li>' +
              '<li>지상 높이 = 1층 ' + n1(p.f1Height) + 'm + (' + p.floors + '−1) × ' + n1(p.floorHeight) + 'm = ' + n1(M.hTop) + 'm</li>' +
              '<li>코어 = 기준층 바닥의 ' + Math.round((M.coreRatio || 0) * 100) + '% (' + n0(M.core) + '㎡/층), 전 층 동일 위치</li>' +
            '</ul>' +
          '</div>' +
        '</div>' +
        rpPageFoot(6, total) + '</section>');

    /* ---- 7. 주차 계획 ---- */
    var parkRows = M.needDetail.map(function (d) {
      return '<tr><td class="l">' + esc(d.use) + '</td><td>' + n0(d.area) + '</td><td class="l">' + esc(d.rateTxt || (d.rate + "㎡")) + '</td><td class="b">' + n1(d.count) + '</td></tr>';
    }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("06", "주차 계획과 산정 근거", S.addr) +
        '<div class="rp-fig rp-fig-wide rp-fig-park">' + printPlanSvg("parking") +
          '<p class="rp-cap">지상 주차 배치 · 계획 ' + M.planTotal + '면(지상 ' + M.groundStalls + '면 · 지하 ' + M.underCap + '면) / 법정 ' + needTxt(M) + '</p></div>' +
        '<div class="rp-cols rp-cols-top">' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">주차 산정 내역</h3>' +
            '<table class="rp-tbl"><thead><tr><th>용도</th><th>면적(㎡)</th><th>기준</th><th>필요(대)</th></tr></thead><tbody>' + parkRows +
              '<tr class="total"><td class="l">합계</td><td>' + n0(M.needDetail.reduce(function (s, d) { return s + d.area; }, 0)) + '</td><td></td><td class="b">' + (M.capOn ? M.needGeneral : M.need) + '</td></tr>' +
            '</tbody></table>' +
            '<p class="rp-note">소수점 0.5 이상을 1대로 올려 합계 ' + n1(M.needRaw) + '대 → ' + (M.capOn ? M.needGeneral : M.need) + '대로 산정했습니다. 주거는 세대·호실 기준입니다.' + (M.capOn ? ' 이 표는 주차상한제를 적용하기 전 일반 기준입니다.' : '') + '</p>' +
          '</div>' +
          '<div class="rp-col">' +
            '<h3 class="rp-h3">계획 요약</h3>' +
            '<div class="rp-kpis4">' +
              '<div><span>계획 주차</span><b>' + M.planTotal + '대</b></div>' +
              '<div><span>' + (M.capOn ? '설치 상한' : '법정 필요') + '</span><b>' + (M.capOn ? M.parkMax : M.need) + '대</b></div>' +
              '<div><span>지상</span><b>' + M.groundStalls + '면</b></div>' +
              '<div><span>지하</span><b>' + M.underCap + '면</b></div>' +
            '</div>' +
            '<div class="rp-callout' + (M.short > 0 || (M.capOn && M.planTotal > M.parkMax) ? ' warn' : '') + '"><b>' + (M.short > 0 ? '주차 부족' : M.capOn && M.planTotal > M.parkMax ? '주차 상한 초과' : '주차 확보') + '</b><span>' +
              (M.capOn && M.planTotal > M.parkMax ? '상한 ' + M.parkMax + '대보다 ' + (M.planTotal - M.parkMax) + '대 많습니다. 지하 주차 면적을 줄여 다시 계산하세요.' : M.short > 0 ? '법정 ' + M.need + '대 중 ' + M.short + '대가 부족합니다. 기계식 주차·인근 주차장 확보를 검토하세요.' : '법정 ' + needTxt(M) + '를 ' + M.planTotal + '대로 확보했습니다' + (M.excess ? ' (여유 ' + M.excess + '대)' : '') + '.') + '</span></div>' +
            (M.rampNote ? '<div class="rp-callout warn"><b>램프 여유</b><span>' + esc(M.rampNote) + '</span></div>' : '') +
            '<p class="rp-note">' + (M.capOn ? '주차상한제 지역으로 고른 결과입니다. 지역 경계와 완화 규정은 별도 확인이 필요합니다.' : '설치제한지역·역세권 완화·주차상한제·기계식 인정특례는 별도 확인이 필요합니다.') + ' 지하 주차는 층당 바닥면적으로 산정한 개략값입니다.</p>' +
            '<h3 class="rp-h3">주차 계획 상세</h3>' +
            '<table class="rp-tbl rp-tbl-detail"><thead><tr><th>구분</th><th>위치·방식</th><th>면수</th><th>산정 근거</th></tr></thead><tbody>' +
              '<tr><td class="l">지상 주차</td><td class="l">대지 여유공간 · 자주식</td><td class="b">' + M.groundStalls + '면</td><td class="l note">2.5 × 5.0m 구획 · 6m 차로</td></tr>' +
              '<tr><td class="l">지하 주차</td><td class="l">지하 ' + p.basement + '층 · ' + (p.parkMode === "machine" ? "기계식(2단)" : "자주식") + '</td><td class="b">' + M.underCap + '면</td><td class="l note">층당 ' + n0(M.bAreas[0] || 0) + '㎡ ÷ ' + (p.parkMode === "machine" ? "24" : "40") + '㎡/면</td></tr>' +
              '<tr class="total"><td class="l">합계</td><td class="l">계획 주차</td><td class="b">' + M.planTotal + '면</td><td class="l note">법정 ' + needTxt(M) + '</td></tr>' +
            '</tbody></table>' +
          '</div>' +
        '</div>' +
        rpPageFoot(7, total) + '</section>');

    /* ---- 8. 확인 사항 ---- */
    var checks = (M.warnings.length ? M.warnings.slice() : ["입력 조건 기준 용적률·건폐율·주차 기준을 충족합니다."]).map(function (t) {
      return '<li><span class="rp-badge ' + (M.warnings.length ? "chk" : "ok") + '">' + (M.warnings.length ? "CHECK" : "OK") + '</span><b>' + esc(t) + '</b></li>';
    }).join("");
    var fixed = [
      "지구단위계획·정비구역의 건폐율·용적률·높이 기준 원문 확인",
      "건축선 후퇴·가각·대지 안의 공지, 도로 접도 요건 확인",
      "주차 실제 배치와 진출입 동선, 인접 대지 경계 이격",
      "가로구역별 최고높이·경관 심의·일조권 협의 대상 여부",
      "구조·설비·소방 방식 확정 후 공사비와 공기 재산정"
    ].map(function (t) { return '<li><span class="rp-badge">CHECK</span><b>' + t + '</b></li>'; }).join("");
    pages.push(
      '<section class="rp-page">' + rpPageHead("07", "검토 결과와 확인할 사항", S.addr) +
        '<div class="rp-summary">' +
          '<b>검토 요지</b>' +
          '<p>' + esc(S.addr) + ' (' + esc(zones.map(function (z) { return z.name; }).join(" · ")) + ', ' + n1(pyeong(M.A)) + '평)에 ' +
            esc(prof.label) + ' 기준 지상 ' + p.floors + '층·지하 ' + p.basement + '층, 연면적 ' + n1(pyeong(M.total)) + '평 규모를 검토했습니다. ' +
            '용적률 ' + n2(M.far) + '%로 상한 ' + n2(M.farLimit) + '% 대비 ' + (M.farGap > 0 ? n2(M.farGap) + '%p 여유' : '상한 초과') + ', ' +
            '주차 기준 ' + needTxt(M) + '에 대해 ' + M.planTotal + '대를 계획했습니다.</p>' +
        '</div>' +
        '<h3 class="rp-h3">계산 결과에서 확인된 사항</h3>' +
        '<ul class="rp-checks">' + checks + '</ul>' +
        '<h3 class="rp-h3">실제 인허가·설계 전 확인</h3>' +
        '<ul class="rp-checks">' + fixed + '</ul>' +
        '<h3 class="rp-h3">검토 조건 요약</h3>' +
        '<table class="rp-tbl rp-tbl-kv rp-tbl-cond"><tbody>' +
          '<tr><th>계획 용도</th><td>' + esc(prof.label) + '</td><th>층수</th><td>지상 ' + p.floors + '층 · 지하 ' + p.basement + '층</td></tr>' +
          '<tr><th>층고</th><td>1층 ' + n1(p.f1Height) + 'm · 기준층 ' + n1(p.floorHeight) + 'm</td><th>코어</th><td>' + esc((CORE_TYPES[p.coreType] || CORE_TYPES.normal).name) + ' · ' + n0(M.core) + '㎡</td></tr>' +
          '<tr><th>상층부 비율</th><td>1층의 ' + p.upperRatio + '%</td><th>지하 바닥</th><td>대지의 ' + p.basementRatio + '%</td></tr>' +
          '<tr><th>주차 방식</th><td>' + (p.parkMode === "machine" ? "기계식(2단)" : p.parkMode === "under" ? "지하 자주식" : "지상 + 지하 자주식") + '</td><th>공사비 단가</th><td>' + n0(B.unit) + '만원/평</td></tr>' +
          '<tr><th>매입가</th><td>' + (B.buy ? eok(B.buy) : "미입력") + '</td><th>매각가</th><td>' + (B.hasSell ? eok(B.sell) : "미입력") + '</td></tr>' +
          '<tr><th>대출</th><td>' + (B.F ? eok(B.loan) : B.loan ? eok(B.loan) + " · " + p.biz.rate + "% · " + (p.biz.months / 12).toFixed(1) + "년" : "무차입") + '</td><th>작성 기준일</th><td>' + dateStr + '</td></tr>' +
        '</tbody></table>' +
        '<h3 class="rp-h3">근거 자료</h3>' +
        '<div class="rp-src">' +
          '<div><b>필지·용도지역·공시지가</b><span>VWorld 연속지적도(LP_PA_CBND_BUBUN) · 토지이용계획 · 개별공시지가 (조회 ' + dateStr + ')</span></div>' +
          '<div><b>건폐율·용적률</b><span>국토의 계획 및 이용에 관한 법률 시행령 제84·85조 · 서울특별시 도시계획 조례 제44·48조</span></div>' +
          '<div><b>주차</b><span>서울특별시 주차장 설치 및 관리 조례 별표 2 · 건축법 시행령 제27조</span></div>' +
          '<div><b>일조권·높이</b><span>건축법 제61조 · 같은 법 시행령 제86조</span></div>' +
          '<div><b>실거래·시장</b><span>국토교통부 상업·업무용 부동산 매매 실거래가 공개자료</span></div>' +
        '</div>' +
        '<h3 class="rp-h3">이용 한계와 면책</h3>' +
        '<p class="rp-note rp-note-lg">본 검토서는 공개 데이터와 입력 조건에 따른 개략 검토로, 확정된 인허가 가능성이나 설계·시공 적정성을 보증하지 않습니다. 공고·자료의 갱신 시점, 도로·정비구역·건축선 등 현황 차이에 따라 실제 결과가 달라질 수 있습니다. 투자 판단과 계약 전에는 최신 공부와 관할 관청의 확인이 필요합니다. 이 자료는 검토를 돕는 참고용이며, 감정평가나 투자 권유가 아닙니다. 최종 판단은 본인이 확인 후 결정하셔야 합니다.</p>' +
        rpPageFoot(8, total) + '</section>');

    return '<div class="rp-doc">' + pages.join("") + '</div>';
  }

  function renderPrintSummary() {
    // 화면에서는 숨겨 두고, 인쇄 직전에 새로 만듭니다.
    S.reportDirty = true;
  }

  function printReport() {
    if (!S.ready || !S.M) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    var box = $("#vs-print-summary");
    if (!box) return;
    box.innerHTML = buildReport();
    S.reportDirty = false;
    var imgs = Array.prototype.slice.call(box.querySelectorAll("img"));
    var wait = imgs.map(function (im) {
      if (im.complete) return Promise.resolve();
      return new Promise(function (res) { im.onload = res; im.onerror = res; });
    });
    Promise.all(wait).then(function () {
      setTimeout(function () { window.print(); }, 90);
    });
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
      S.findOpen = false;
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
        var name = btn.getAttribute("data-tab"), btns = $$("button", bar);
        var oldIdx = -1, newIdx = -1;
        btns.forEach(function (x, i) { if (x.classList.contains("on")) oldIdx = i; if (x === btn) newIdx = i; });
        btns.forEach(function (x) { x.classList.toggle("on", x === btn); });
        var scope = bar.parentNode, shownPanel = null;
        $$(".vs-panel", scope).forEach(function (p) {
          var on = p.getAttribute("data-panel") === name;
          p.classList.toggle("on", on);
          if (on) shownPanel = p;
        });
        if (DC.slideSync) DC.slideSync(bar);
        if (shownPanel && oldIdx >= 0 && newIdx >= 0 && oldIdx !== newIdx && DC.slideIn) DC.slideIn(shownPanel, newIdx - oldIdx, { dist: 14 });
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
    $("#vs-print").addEventListener("click", function () { printReport(); });
    var briefBtn = $("#vs-brief");
    if (briefBtn) briefBtn.addEventListener("click", function () { openBriefModal(); });
    window.addEventListener("beforeprint", function () {
      var box = $("#vs-print-summary");
      if (box && (S.reportDirty || !box.firstChild)) { box.innerHTML = buildReport(); S.reportDirty = false; }
    });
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

    // ⋯ 메뉴 두 곳
    function menu(b, m) {
      b = $(b); m = $(m);
      function set(v) { m.hidden = !v; b.setAttribute("aria-expanded", v ? "true" : "false"); }
      b.addEventListener("click", function (e) { e.stopPropagation(); set(m.hidden); });
      m.addEventListener("click", function () { set(false); });
      document.addEventListener("click", function (e) { if (!m.contains(e.target)) set(false); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !m.hidden) { set(false); b.focus(); } });
    }
    menu("#vs-more-b", "#vs-more-menu"); menu("#vs-bm-b", "#vs-bm-menu");
    $("#vs-find").addEventListener("click", function () {
      S.findOpen = true; $("#vs-searchbox").hidden = false; $("#vs-search-input").select(); $("#vs-search-input").focus();
    });
    $("#vs-biz-fold .chv").outerHTML = DC.icoChev;
    if (window.innerWidth >= 900) $("#vs-biz-fold").open = true;

    // 하단 도구 바 (저장·불러오기·PDF·브리핑 영상·토지·3D·조건·면적표·수지표)
    $$("#vs-bottombar [data-act]").forEach(function (b) {
      b.onclick = function () {
        var act = b.getAttribute("data-act");
        $$("#vs-bottombar button").forEach(function (x) { x.classList.toggle("on", x === b); });
        if (act === "save") { saveStudy(); }
        else if (act === "load") { openLoadModal(); }
        else if (act === "pdf") { printReport(); }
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
      addr: S.addr, lat: S.lat, lng: S.lng, la: S.la0,
      floors: S.params.floors, far: S.M.far, when:
        now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0") +
        " " + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"),
      params: JSON.parse(JSON.stringify(S.params)), sb: JSON.parse(JSON.stringify(S.sb || null)), m: histM()
    });
    saveHist(list); CMP = CMP.map(function (i) { return i + 1; });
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
    var w = freeWaitLeft();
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
      "neighboring low-rise buildings and street trees, " +
      "clear daylight with soft shadows, straight-on front view at eye level, 35mm lens, high detail, " +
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
    function iso(p, z) { return [S0 / 2 + (p[0] - cx + (p[1] - cy)) * k * 0.7, S0 * 0.72 + (p[0] - cx - (p[1] - cy)) * k * 0.35 - (z || 0) * k]; }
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
      var w = freeWaitLeft();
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
      var w = freeWaitLeft();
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
      '<div class="vs-area-foot"><button type="button" class="dc-info-toggle" aria-expanded="false" aria-controls="vs-ext-note" aria-label="AI 외관 이미지 안내 보기"></button><span class="dc-info-lbl">이미지 안내</span>' +
      '<div class="dc-info-body" id="vs-ext-note" hidden>' +
        '<p><b>주변 도로와 건물은 실제와 다를 수 있음</b></p>' +
        '<p>AI 이미지의 층수·후퇴선·차량 진입은 3D 매스·면적표와 대조해 주세요. 계산의 기준은 3D 매스와 면적표입니다.</p>' +
        '<p>' + "AI 외관 이미지 생성 · 약 " + secs + "초 · 45초에 1장" + '</p>' +
      '</div></div>';
    api.save.hidden = false;
    api.save.href = url;
    api.save.setAttribute("download", "AI외관_" + safeFileName(S.addr) + ".jpg");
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
    // 종료된 gpt-image-1 은 쓰지 않는다. 브라우저에 예전 키가 남아 있어도 읽거나 보내지 않고 무료 생성만 쓴다
    var w = freeWaitLeft();
    if (w > 0) { setStatus("무료 AI 생성은 45초 간격으로 가능합니다. " + w + "초 후에 다시 눌러 주세요.", "err"); refreshGenBtn(); return; }
    freeMarkUsed();
    EXT.busy = true;
    refreshGenBtn();
    if (EXT.lastUrl && EXT.lastUrl.indexOf("blob:") === 0) {
      try { URL.revokeObjectURL(EXT.lastUrl); } catch (e) {}
    }
    EXT.lastUrl = "";
    var mode = "free";
    withMassSnapshot(function (massUrl) {
      var api = showExtModal(massUrl, { mode: mode, state: "loading" });
      setStatus("AI 외관 이미지를 생성하는 중입니다… (보통 5~25초)");
      var t0 = Date.now();
      var job = callPollinations(extPrompt(), (S.ext.q === "고화질") ? 1280 : 1024);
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

  /* ================= 브리핑 영상 =================
     6개 장면 · 30초 · 30fps. 알이뷰 그린 톤으로 통일하고 3D 매스 회전·도면 리빌·
     값 카운트업으로 장면마다 움직임을 넣었습니다. */
  var BRIEF_THEMES = {
    "포레스트": {
      bg: "#0a1d16", bg2: "#17402f", card: "#123126", cardSolid: "#123126",
      ink: "#eef7f2", sub: "#a6c9b7", faint: "#7ba18d", line: "rgba(126,201,162,.22)",
      accent: "#7ec9a2", accent2: "#e8b56b", dark: true
    },
    "아이보리": {
      bg: "#f7f4ec", bg2: "#eee9dc", card: "#ffffff", cardSolid: "#ffffff",
      ink: "#122a1f", sub: "#5a7266", faint: "#8b9d92", line: "#dfe6dd",
      accent: "#006839", accent2: "#b8862a", dark: false
    },
    "세이지": {
      bg: "#e7f0ea", bg2: "#d6e6db", card: "#ffffff", cardSolid: "#ffffff",
      ink: "#102a1f", sub: "#4f6a5d", faint: "#7f9789", line: "#c9dccf",
      accent: "#2e7d5b", accent2: "#a97a22", dark: false
    }
  };

  function openBriefModal() {
    if (!S.ready) { setStatus("먼저 필지를 선택해 주세요.", "err"); return; }
    var body =
      '<div class="vs-modal-head"><h3>브리핑 영상 만들기</h3></div>' +
      '<p class="vs-modal-sub" style="white-space:normal;line-height:1.5">대지 개요 · 1층 배치 · 3D 매스 · 층별 면적 · 사업수지 · 체크포인트를 6개 장면 30초 영상으로 만듭니다. 1080×1920 · 30fps · 알이뷰 그린 톤.</p>' +
      '<div class="vs-brief-opt"><b>비율</b>' +
        '<label><input type="radio" name="brief-orient" value="portrait" checked /> 세로 9:16</label>' +
        '<label><input type="radio" name="brief-orient" value="landscape" /> 가로 16:9</label></div>' +
      '<div class="vs-brief-opt"><b>테마</b>' +
        Object.keys(BRIEF_THEMES).map(function (k, i) { return '<label><input type="radio" name="brief-theme" value="' + esc(k) + '"' + (i === 0 ? ' checked' : '') + ' /> ' + esc(k) + '</label>'; }).join("") + '</div>' +
      '<div class="vs-brief-opt"><b>사운드</b><label><input type="checkbox" id="brief-sound" checked /> 잔잔한 배경음과 장면 전환음</label></div>' +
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
      footM2: M.foot, footPy: pyeong(M.foot), core: M.core,
      hTop: M.hTop, hBot: M.hBot, need: M.need, needTxt: needTxt(M), planTotal: M.planTotal,
      groups: groups, buildCost: B.buildCost, newTax: B.newTax, lift: B.lift, reserve: B.reserve,
      costTotal: B.buildCost + B.newTax + B.lift + B.reserve, warnings: M.warnings.slice(0, 3),
      basis: basisLabel(), mainUse: profileOf().label
    };
  }

  /* ---- 브리핑 전용 드로잉 도구 ---- */
  var BRIEF_SF = 1;
  function bFont(g, w, size) { g.font = w + " " + Math.round(size * BRIEF_SF) + "px " + FONT_STACK; }
  function bText(g, txt, x, y, color, w, size, align) {
    g.fillStyle = color; bFont(g, w, size); g.textAlign = align || "left"; g.textBaseline = "alphabetic";
    g.fillText(txt, x, y);
  }
  function bRound(g, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function bNum(v) { return (v == null || isNaN(v)) ? "-" : Math.round(v).toLocaleString("ko-KR"); }
  function bPyeong(v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function bPct(v) { return (Math.round(v * 100) / 100).toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var EASE = {
    out: function (x) { return 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3); },
    inOut: function (x) { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; },
    back: function (x) { x = Math.min(1, Math.max(0, x)); var c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  };
  function seg(p, a, b) { return Math.min(1, Math.max(0, (p - a) / Math.max(0.0001, b - a))); }

  /* 두 사선 타워 + 상승 커브 — 알이뷰 심볼을 캔버스로 */
  function drawReviewMark(g, x, y, h, col, accent) {
    var k = h / 240;
    g.save(); g.translate(x, y); g.scale(k, k);
    g.fillStyle = col;
    g.beginPath(); g.moveTo(45, 38); g.lineTo(99, 2); g.lineTo(99, 232); g.lineTo(45, 232); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(128, 47); g.lineTo(193, 84); g.lineTo(193, 232); g.lineTo(128, 232); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(25, 226); g.lineTo(211, 226); g.lineTo(211, 233); g.lineTo(25, 233); g.closePath(); g.fill();
    g.strokeStyle = accent; g.lineWidth = 15; g.lineCap = "round";
    g.beginPath(); g.moveTo(5, 214); g.bezierCurveTo(95, 215, 190, 170, 232, 82); g.stroke();
    g.restore();
  }
  function drawWordmark(g, x, y, size, th) {
    bFont(g, "800", size);
    g.fillStyle = th.ink; g.textAlign = "left"; g.textBaseline = "alphabetic";
    g.fillText("RE", x, y);
    var w1 = g.measureText("RE").width;
    bFont(g, "300", size);
    g.fillStyle = th.dark ? "#cfe6d9" : "#3c574a";
    g.fillText("view", x + w1, y);
    var w2 = g.measureText("view").width;
    bFont(g, "600", size * 0.46);
    g.fillStyle = th.sub;
    g.fillText("알이뷰", x + w1 + w2 + size * 0.24, y);
  }

  function makeBriefing(opt) {
    var D = briefData();
    var W = opt.landscape ? 1920 : 1080, H = opt.landscape ? 1080 : 1920;
    var th = BRIEF_THEMES[opt.theme] || BRIEF_THEMES["포레스트"];
    var qs = new URLSearchParams(location.search);
    var DUR = Math.max(12, Math.min(60, parseInt(qs.get("briefSec") || "30", 10) || 30));
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d");

    var ACTX = null, audioDest = null;
    if (opt.sound) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        ACTX = new AC();
        audioDest = ACTX.createMediaStreamDestination();
        var master = ACTX.createGain(); master.gain.value = 0.9;
        master.connect(audioDest);
        try { master.connect(ACTX.destination); } catch (e) {}
        var padGain = ACTX.createGain(); padGain.gain.value = 0.035; padGain.connect(master);
        var filt = ACTX.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 900; filt.connect(padGain);
        [146.83, 196.0, 293.66, 369.99].forEach(function (fr, i) {
          var o = ACTX.createOscillator(); o.type = i % 2 ? "sine" : "triangle";
          o.frequency.value = fr; o.detune.value = (i - 1.5) * 6;
          var og = ACTX.createGain(); og.gain.value = i === 0 ? 0.5 : 0.28;
          o.connect(og); og.connect(filt); o.start();
        });
        var scenes6 = 6;
        for (var si = 0; si < scenes6; si++) {
          (function (idx) {
            setTimeout(function () {
              if (!ACTX) return;
              [523.25, 659.25, 783.99].forEach(function (f, j) {
                var o = ACTX.createOscillator(), gn = ACTX.createGain();
                o.type = "sine"; o.frequency.value = f * (1 + idx * 0.01);
                var t0 = ACTX.currentTime + j * 0.06;
                gn.gain.setValueAtTime(0.0001, t0);
                gn.gain.exponentialRampToValueAtTime(0.05 - j * 0.012, t0 + 0.03);
                gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
                o.connect(gn); gn.connect(master); o.start(t0); o.stop(t0 + 0.7);
              });
            }, Math.round(idx * (DUR / scenes6) * 1000) + 60);
          })(si);
        }
      } catch (e) { ACTX = null; audioDest = null; }
    }

    var mime = null, ext = "webm";
    if (window.MediaRecorder) {
      ["video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].some(function (m) {
        if (MediaRecorder.isTypeSupported(m)) { mime = m; return true; }
        return false;
      });
    }
    if (!mime) { setStatus("이 브라우저에서는 영상 녹화(MediaRecorder)를 지원하지 않습니다.", "err"); return; }

    // 10MB 이하로 맞추기 위한 비트레이트 (초당 0.3MB 안팎)
    var bps = Math.round(Math.min(8000000, Math.max(3200000, 12 * 8 * 1000000 / DUR)));
    var stream = cv.captureStream(30);
    var tracks = stream.getVideoTracks().slice();
    if (audioDest) tracks = tracks.concat(audioDest.stream.getAudioTracks());
    var rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: bps, audioBitsPerSecond: 96000 });
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      try { if (ACTX) ACTX.close(); } catch (e) {}
      var blob = new Blob(chunks, { type: mime.split(";")[0] });
      var ex = mime.indexOf("mp4") >= 0 ? "mp4" : "webm";
      var now2 = new Date();
      var ymd = now2.getFullYear() + "-" + String(now2.getMonth() + 1).padStart(2, "0") + "-" + String(now2.getDate()).padStart(2, "0");
      var fname = "RE-View_브리핑_" + (S.addr || "검토안").replace(/[\\/:*?"<>|\s]/g, "_") + "_" + ymd + "." + ex;
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = fname;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      setStatus("브리핑 영상을 만들었습니다 (" + (Math.round(blob.size / 1024 / 1024 * 10) / 10) + "MB · " + fname + ")", "ok");
    };

    var pm = modal(
      '<div class="vs-modal-head"><h3>브리핑 영상 만드는 중</h3></div>' +
      '<p class="vs-modal-sub" id="vs-brief-prog">0%</p>' +
      '<div class="vs-brief-bar"><i id="vs-brief-bar" style="width:0%"></i></div>' +
      '<div class="vs-brief-preview"><canvas id="vs-brief-canvas" width="' + W + '" height="' + H + '"></canvas></div>'
    );
    var pv = pm.el.querySelector("#vs-brief-canvas");
    pv.style.width = "100%"; pv.style.maxWidth = opt.landscape ? "560px" : "300px";
    var pvctx = pv.getContext("2d");

    function start() {
      var t0 = performance.now();
      rec.start(250);
      function frame() {
        var el = (performance.now() - t0) / 1000;
        var p = Math.min(1, el / DUR);
        drawBriefFrame(ctx, W, H, th, D, p, DUR);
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

    // 폰트·이미지 준비 후 시작
    var ready = [];
    if (document.fonts && document.fonts.load) {
      ready.push(document.fonts.load('800 64px OneShinhan').catch(function () {}));
      ready.push(document.fonts.load('400 40px OneShinhan').catch(function () {}));
      ready.push(document.fonts.load('300 40px OneShinhan').catch(function () {}));
    }
    Promise.all(ready).then(function () { setTimeout(start, 120); });
  }

  /* ---- 프레임 ---- */
  function drawBriefFrame(g, W, H, th, D, prog, DUR) {
    var SC = 6;
    BRIEF_SF = (W > H) ? 0.62 : 1;
    var scene = Math.min(SC - 1, Math.floor(prog * SC));
    var local = (prog * SC) - scene;
    var pad = W * (W > H ? 0.055 : 0.075);
    var L = { pad: pad, x: pad, w: W - pad * 2 };

    // 배경
    var bg = g.createLinearGradient(0, 0, W * 0.4, H);
    bg.addColorStop(0, th.bg); bg.addColorStop(1, th.bg2);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // 그리드
    g.strokeStyle = th.dark ? "rgba(126,201,162,.055)" : "rgba(17,43,35,.05)";
    g.lineWidth = 1;
    for (var gx = pad * 0.5; gx < W; gx += W / 16) { g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, H); g.stroke(); }
    for (var gy = pad * 0.5; gy < H; gy += W / 16) { g.beginPath(); g.moveTo(0, gy); g.lineTo(W, gy); g.stroke(); }

    // 상단 브랜드 라인
    var headY = pad * 0.9;
    drawReviewMark(g, L.x, headY - W * 0.029, W * 0.030, th.dark ? "#dcebe3" : "#0f271e", th.accent2);
    drawWordmark(g, L.x + W * 0.039, headY, W * 0.0205, th);
    bText(g, "규모검토 브리핑", W - L.x, headY, th.faint, "600", W * 0.018, "right");
    g.strokeStyle = th.line; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(L.x, headY + W * 0.028); g.lineTo(W - L.x, headY + W * 0.028); g.stroke();

    // 푸터 진행바
    var fy = H - pad * 0.9;
    g.fillStyle = th.line; g.fillRect(L.x, fy, L.w, Math.max(3, W * 0.0035));
    g.fillStyle = th.accent; g.fillRect(L.x, fy, L.w * prog, Math.max(3, W * 0.0035));
    bText(g, "알이뷰 REview · " + String(scene + 1).padStart(2, "0") + " / 0" + SC, L.x, fy + W * 0.036, th.faint, "600", W * 0.016);
    bText(g, Math.round(prog * DUR) + "s / " + DUR + "s", W - L.x, fy + W * 0.036, th.faint, "600", W * 0.016, "right");

    var ctx0 = { g: g, W: W, H: H, th: th, D: D, p: local, pad: pad, x: L.x, w: L.w, prog: prog };
    if (scene === 0) briefSceneIntro(ctx0);
    else if (scene === 1) briefScenePlan(ctx0);
    else if (scene === 2) briefSceneMass(ctx0);
    else if (scene === 3) briefSceneArea(ctx0);
    else if (scene === 4) briefSceneCost(ctx0);
    else briefSceneCheck(ctx0);

    // 장면 전환 (배경 커튼 + 살짝 밀림)
    var tr = 0.10;
    if (local < tr) {
      g.fillStyle = th.bg; g.globalAlpha = 1 - EASE.out(local / tr);
      g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    }
  }

  function briefSceneTag(c, no, label) {
    var g = c.g, W = c.W, H = c.H, th = c.th;
    var land = W > H;
    var e = EASE.out(seg(c.p, 0, 0.22));
    var pillH = W * (land ? 0.036 : 0.042);
    var ty = H * (land ? 0.10 : 0.135);
    g.globalAlpha = e;
    bFont(g, "800", W * (land ? 0.015 : 0.018));
    var txt = "0" + no + "  " + label;
    var tw = g.measureText(txt).width;
    g.fillStyle = th.accent; bRound(g, c.x, ty, tw + W * (land ? 0.04 : 0.05), pillH, pillH / 2); g.fill();
    bText(g, txt, c.x + W * (land ? 0.02 : 0.025), ty + pillH * 0.72, th.dark ? "#0b211a" : "#ffffff", "800", W * (land ? 0.015 : 0.018));
    g.globalAlpha = 1;
    c.headTop = ty + pillH;
  }

  function briefSceneIntro(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p;
    briefSceneTag(c, 1, "대지");
    var y = (c.headTop || H * 0.2) + H * 0.03;
    var e1 = EASE.out(seg(p, 0.05, 0.38));
    g.globalAlpha = e1;
    bText(g, "이 땅에 몇 층까지 지을까", c.x, y + H * 0.055, th.accent, "800", W * 0.031);
    g.globalAlpha = 1;
    var e2 = EASE.out(seg(p, 0.12, 0.45));
    g.save();
    g.globalAlpha = e2;
    g.translate(0, (1 - e2) * H * 0.02);
    bFont(g, "800", W * (D.short.length > 20 ? 0.058 : 0.068));
    g.fillStyle = th.ink;
    var lines = briefWrap(g, D.short, c.w);
    lines.forEach(function (ln, i) { g.fillText(ln, c.x, y + H * 0.135 + i * W * 0.072); });
    g.restore();
    var subY = y + H * 0.135 + Math.max(1, lines.length) * W * 0.072 + H * 0.012;
    var e3 = EASE.out(seg(p, 0.3, 0.6));
    g.globalAlpha = e3;
    bText(g, (D.zones || "용도지역 미확인") + " · " + D.mainUse, c.x, subY, th.sub, "500", W * 0.022);
    g.globalAlpha = 1;

    // KPI 2×2
    var tileW = (c.w - W * 0.022) / 2, tileH = H * (W > H ? 0.17 : 0.115);
    var top = subY + H * 0.05;
    var items = [
      ["대지면적", bPyeong(D.laPy), "평", bNum(D.la) + "㎡"],
      ["연면적", bPyeong(D.totalPy), "평", bNum(D.totalM2) + "㎡"],
      ["계획 규모", "지상 " + D.floors + "층", "", "지하 " + D.basement + "층"],
      ["용적률", bPct(D.far), "%", "상한 " + bPct(D.farLimit) + "%"]
    ];
    items.forEach(function (it, i) {
      var st = 0.34 + i * 0.075;
      var e = EASE.out(seg(p, st, st + 0.3));
      if (e <= 0) return;
      var cx = c.x + (i % 2) * (tileW + W * 0.022);
      var cy = top + Math.floor(i / 2) * (tileH + H * 0.018);
      g.save(); g.globalAlpha = e; g.translate(0, (1 - e) * H * 0.02);
      g.fillStyle = th.card; bRound(g, cx, cy, tileW, tileH, W * 0.02); g.fill();
      g.strokeStyle = th.line; g.lineWidth = 1.2; g.stroke();
      bText(g, it[0], cx + W * 0.028, cy + tileH * 0.3, th.sub, "600", W * 0.019);
      var numTxt = it[1];
      g.save();
      g.beginPath(); g.rect(cx, cy + tileH * 0.36, tileW, tileH * 0.42); g.clip();
      bText(g, numTxt, cx + W * 0.028, cy + tileH * 0.74, th.ink, "800", W * (numTxt.length > 6 ? 0.045 : 0.052));
      g.restore();
      if (it[2]) {
        bFont(g, "800", W * (numTxt.length > 6 ? 0.045 : 0.052));
        var nw = g.measureText(numTxt).width;
        bText(g, it[2], cx + W * 0.028 + nw + W * 0.008, cy + tileH * 0.74, th.sub, "700", W * 0.022);
      }
      bText(g, it[3], cx + W * 0.028, cy + tileH * 0.9, th.faint, "600", W * 0.0165);
      g.restore();
    });

    // 하단 요지
    var se = EASE.out(seg(p, 0.62, 0.92));
    if (se > 0) {
      var sy = top + 2 * (tileH + H * 0.018) + H * 0.02;
      g.globalAlpha = se;
      g.strokeStyle = th.line; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(c.x, sy); g.lineTo(c.x + c.w, sy); g.stroke();
      var lines2 = [
        "용적률 상한 " + bPct(D.farLimit) + "% 대비 " + (D.farLimit - D.far > 0 ? bPct(D.farLimit - D.far) + "%p 여유" : "상한 초과"),
        "주차 " + D.needTxt + " → 계획 " + D.planTotal + "대"
      ];
      lines2.forEach(function (t, i) {
        var yy = sy + H * 0.045 + i * H * 0.032;
        g.fillStyle = th.accent;
        g.beginPath(); g.arc(c.x + W * 0.008, yy - W * 0.006, W * 0.006, 0, Math.PI * 2); g.fill();
        bText(g, t, c.x + W * 0.026, yy, th.ink, "600", W * 0.021);
      });
      g.globalAlpha = 1;
    }
  }

  function briefScenePlan(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p, M = S.M;
    briefSceneTag(c, 2, "1층 배치");
    var top = (c.headTop || H * 0.2) + H * 0.02;
    bText(g, "대지 " + bPyeong(D.laPy) + "평 위 1층 배치", c.x, top + H * 0.035, th.ink, "800", W * 0.036);
    bText(g, "건축면적 " + bPyeong(D.footPy) + "평 · 건폐율 " + bPct(D.bcr) + "%",
      c.x, top + H * 0.075, th.sub, "500", W * 0.020);

    var boxY = top + H * 0.088;
    var footTop = H - c.pad * 1.55;
    var boxH = Math.min(H * (W > H ? 0.52 : 0.47), footTop - boxY - H * 0.085);
    g.fillStyle = th.card; bRound(g, c.x, boxY, c.w, boxH, W * 0.022); g.fill();
    g.strokeStyle = th.line; g.lineWidth = 1.2; g.stroke();

    if (!S.localPoly || !S.localPoly.length) return;
    var planW = c.w * (W > H ? 0.62 : 0.60), planH = boxH;
    var b = bbox(S.localPoly);
    var inner = W * 0.038;
    var iw = planW - inner * 2, ih = planH - inner * 2;
    var sc = Math.min(iw / Math.max(1, b[2] - b[0]), ih / Math.max(1, b[3] - b[1]));
    var ccx = (b[0] + b[2]) / 2, ccy = (b[1] + b[3]) / 2;
    function tp(pt) { return [c.x + planW / 2 + (pt[0] - ccx) * sc, boxY + planH / 2 - (pt[1] - ccy) * sc]; }
    function pathOf(pl) {
      g.beginPath();
      pl.forEach(function (pt, i) { var q = tp(pt); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
      g.closePath();
    }
    var perim = 0;
    for (var i = 0; i < S.localPoly.length; i++) {
      var a = tp(S.localPoly[i]), b2 = tp(S.localPoly[(i + 1) % S.localPoly.length]);
      perim += Math.hypot(b2[0] - a[0], b2[1] - a[1]);
    }
    // 대지
    var pe = EASE.inOut(seg(p, 0.05, 0.34));
    g.save();
    g.fillStyle = th.dark ? "rgba(126,201,162,.06)" : "rgba(0,104,57,.05)";
    pathOf(S.localPoly); g.fill();
    g.setLineDash([perim * pe, perim * 1.2]);
    g.strokeStyle = th.dark ? "#9fd6b8" : "#0f271e"; g.lineWidth = Math.max(2, W * 0.0035);
    pathOf(S.localPoly); g.stroke();
    g.restore();

    // 건축 바닥
    var fe = EASE.out(seg(p, 0.26, 0.52));
    if (fe > 0) {
      var footPoly = (M.floorPolys && M.floorPolys[0]) || M.footPoly || scalePoly(S.localPoly, 0.7);
      g.save(); g.globalAlpha = fe;
      pathOf(footPoly);
      g.fillStyle = th.dark ? "rgba(126,201,162,.32)" : "rgba(46,125,91,.22)"; g.fill();
      g.strokeStyle = th.accent; g.lineWidth = Math.max(2, W * 0.004); g.stroke();
      // 창호선 대신 규모 라벨
      g.restore();
    }
    // 일조권 이격선
    if (M.daylight && M.daylight.applies) {
      var de0 = EASE.out(seg(p, 0.4, 0.6));
      g.save(); g.globalAlpha = de0;
      var dY = b[3] - (M.daylightNeed || M.daylight.need);
      var l1 = tp([b[0], dY]), l2 = tp([b[2], dY]);
      g.setLineDash([W * 0.012, W * 0.008]);
      g.strokeStyle = th.accent2; g.lineWidth = Math.max(1.5, W * 0.0025);
      g.beginPath(); g.moveTo(l1[0], l1[1]); g.lineTo(l2[0], l2[1]); g.stroke();
      g.setLineDash([]);
      bText(g, "일조권 이격 " + (Math.round((M.daylightNeed || M.daylight.need) * 10) / 10) + "m", (l1[0] + l2[0]) / 2, l1[1] - W * 0.012, th.accent2, "700", W * 0.0155, "center");
      g.restore();
    }
    // 코어
    var ce = EASE.back(seg(p, 0.46, 0.66));
    if (ce > 0 && M.corePoly) {
      g.save(); g.globalAlpha = Math.min(1, ce);
      var cp = M.corePoly.map(tp);
      var mx = 0, my = 0;
      cp.forEach(function (q) { mx += q[0]; my += q[1]; });
      mx /= cp.length; my /= cp.length;
      g.beginPath();
      cp.forEach(function (q, i2) {
        var x = mx + (q[0] - mx) * ce, y = my + (q[1] - my) * ce;
        if (i2) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.closePath();
      g.fillStyle = th.dark ? "#eaf5ef" : "#0f271e"; g.fill();
      if (ce > 0.85) bText(g, "코어 " + bNum(D.core) + "㎡", mx, my + W * 0.006, th.dark ? "#0f271e" : "#ffffff", "800", Math.min(W * 0.016, sc * 2.4), "center");
      g.restore();
    }
    // 대지 치수
    var de = EASE.out(seg(p, 0.5, 0.78));
    if (de > 0) {
      g.globalAlpha = de;
      bText(g, bNum(D.la) + "㎡", c.x + planW / 2, boxY + planH - W * 0.018, th.accent, "700", W * 0.018, "center");
      g.globalAlpha = 1;
    }

    // 오른쪽 지표
    var infoX = c.x + planW + W * 0.012;
    var infoW = c.w - planW - W * 0.012;
    var rows = [
      ["건축면적", bNum(D.footM2) + "㎡", bPyeong(D.footPy) + "평"],
      ["건폐율", bPct(D.bcr) + "%", "상한 " + bPct(D.bcrLimit) + "%"],
      ["코어", bNum(D.core) + "㎡", "층당"],
      ["계획 주차", D.planTotal + "대", D.needTxt]
    ];
    var rowH = Math.min(H * 0.085, (boxH - W * 0.05) / rows.length);
    rows.forEach(function (r, i3) {
      var e = EASE.out(seg(p, 0.42 + i3 * 0.06, 0.7 + i3 * 0.06));
      if (e <= 0) return;
      var y = boxY + W * 0.03 + i3 * rowH;
      g.save(); g.globalAlpha = e;
      g.strokeStyle = th.line; g.lineWidth = 1;
      g.beginPath(); g.moveTo(infoX, y); g.lineTo(infoX + infoW - W * 0.02, y); g.stroke();
      bText(g, r[0], infoX, y + rowH * 0.3, th.sub, "600", W * 0.0165);
      bText(g, r[1], infoX, y + rowH * 0.72, th.ink, "800", W * 0.027);
      bText(g, r[2], infoX + infoW - W * 0.02, y + rowH * 0.72, th.faint, "600", W * 0.0145, "right");
      g.restore();
    });

    // 범례
    var le = EASE.out(seg(p, 0.7, 0.95));
    if (le > 0) {
      g.globalAlpha = le;
      var ly = Math.min(boxY + boxH + H * 0.028, footTop - H * 0.012);
      var leg = [["대지 경계", th.dark ? "#9fd6b8" : "#0f271e"], ["건축 바닥", th.accent], ["코어", th.dark ? "#eaf5ef" : "#0f271e"], ["일조권 이격", th.accent2]];
      var lx = c.x;
      leg.forEach(function (it) {
        g.fillStyle = it[1];
        bRound(g, lx, ly - W * 0.010, W * 0.028, W * 0.008, W * 0.004); g.fill();
        var tw = W * 0.052 + (g.measureText(it[0]).width * 0);
        bText(g, it[0], lx + W * 0.036, ly, th.sub, "600", W * 0.016);
        bFont(g, "600", W * 0.016);
        lx += W * 0.036 + g.measureText(it[0]).width + W * 0.03;
        void tw;
      });
      bText(g, "1층 기준 · 지상 " + D.floors + "층 / 지하 " + D.basement + "층", c.x, ly + H * 0.035, th.faint, "500", W * 0.016);
      g.globalAlpha = 1;
    }
  }

  function briefSceneMass(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p;
    briefSceneTag(c, 3, "3D 매스");
    var top = (c.headTop || H * 0.2) + H * 0.02;
    bText(g, "지상 " + D.floors + "층 · 높이 " + (Math.round(D.hTop * 10) / 10) + "m", c.x, top + H * 0.035, th.ink, "800", W * 0.036);
    bText(g, "층별 매스를 분해해 규모를 확인합니다", c.x, top + H * 0.075, th.sub, "500", W * 0.020);

    var areaY = top + H * 0.088;
    var areaH = Math.min(H * (W > H ? 0.54 : 0.50), (H - c.pad * 1.55) - areaY - H * 0.115);
    g.fillStyle = th.card; bRound(g, c.x, areaY, c.w, areaH, W * 0.022); g.fill();
    g.strokeStyle = th.line; g.lineWidth = 1.2; g.stroke();

    var open = EASE.inOut(seg(p, 0.1, 0.46)) * (1 - 0.3 * EASE.inOut(seg(p, 0.9, 1)));
    g.save();
    g.beginPath(); bRound(g, c.x, areaY, c.w, areaH, W * 0.022); g.clip();
    g.translate(c.x, areaY);
    drawMassScene(g, c.w, areaH, {
      pal: th.dark ? "dark" : "light",
      yaw: -0.95 + 0.6 * EASE.inOut(seg(p, 0, 1)),
      tilt: 50,
      explode: open * (W > H ? 0.75 : 1),
      labels: true,
      labelSize: 0.0155,
      maxLabels: 6,
      fillX: 0.74, fillY: 0.86, cx: 0.46, cy: 0.5,
      ground: false, grid: false
    });
    g.restore();

    var ky = areaY + areaH + H * 0.02;
    var items = [["지상 높이", (Math.round(D.hTop * 10) / 10) + "m"], ["지하 깊이", (Math.round(D.hBot * 10) / 10) + "m"], ["연면적", bPyeong(D.totalPy) + "평"]];
    var iw = (c.w - W * 0.02 * 2) / 3;
    items.forEach(function (it, i) {
      var e = EASE.out(seg(p, 0.45 + i * 0.07, 0.72 + i * 0.07));
      if (e <= 0) return;
      var x = c.x + i * (iw + W * 0.02);
      g.save(); g.globalAlpha = e;
      g.fillStyle = th.card; bRound(g, x, ky, iw, H * 0.075, W * 0.016); g.fill();
      g.strokeStyle = th.line; g.lineWidth = 1; g.stroke();
      bText(g, it[0], x + W * 0.02, ky + H * 0.026, th.sub, "600", W * 0.0165);
      bText(g, it[1], x + W * 0.02, ky + H * 0.062, th.ink, "800", W * 0.029);
      g.restore();
    });
  }

  function briefSceneArea(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p, M = S.M;
    briefSceneTag(c, 4, "층별 면적");
    var top = (c.headTop || H * 0.2) + H * 0.02;
    bText(g, "층별 면적과 용도", c.x, top + H * 0.035, th.ink, "800", W * 0.036);
    bText(g, "지상 " + bPyeong(pyeong(D.groundM2)) + "평 · 지하 " + bPyeong(pyeong(D.underM2)) + "평",
      c.x, top + H * 0.075, th.sub, "500", W * 0.020);

    var rows = [];
    for (var f = D.floors; f >= 1; f--) rows.push({ l: f + "F", u: (S.params.uses[f - 1] || ""), v: M.floorAreas[f - 1] || 0, under: false });
    for (var bk = 1; bk <= D.basement; bk++) rows.push({ l: "B" + bk, u: bk === 1 ? "주차·부대" : "주차", v: M.bAreas[bk - 1] || 0, under: true });
    var maxV = 1;
    rows.forEach(function (r) { if (r.v > maxV) maxV = r.v; });

    var listY = top + H * 0.1;
    var avail = H * (W > H ? 0.42 : 0.44);
    var rowH = Math.min(H * 0.072, avail / rows.length);
    rows.forEach(function (r, i) {
      var e = EASE.out(seg(p, 0.06 + i * 0.05, 0.34 + i * 0.05));
      var y = listY + i * rowH;
      g.globalAlpha = Math.min(1, e * 1.6);
      bText(g, r.l, c.x, y + rowH * 0.56, r.under ? th.faint : th.ink, "800", W * 0.024);
      bText(g, r.u, c.x + W * 0.068, y + rowH * 0.56, th.sub, "500", W * 0.0175);
      var trackX = c.x + W * 0.29, trackW = c.w - W * 0.40;
      g.fillStyle = th.dark ? "rgba(255,255,255,.06)" : "rgba(17,43,35,.06)";
      bRound(g, trackX, y + rowH * 0.34, trackW, rowH * 0.32, rowH * 0.1); g.fill();
      var bw = trackW * (r.v / maxV) * EASE.out(seg(p, 0.06 + i * 0.05, 0.42 + i * 0.05));
      g.fillStyle = r.under ? (th.dark ? "rgba(126,201,162,.42)" : "#b7d5c6") : th.accent;
      bRound(g, trackX, y + rowH * 0.34, Math.max(2, bw), rowH * 0.32, rowH * 0.1); g.fill();
      bText(g, bNum(r.v) + "㎡", c.x + c.w, y + rowH * 0.56, th.ink, "700", W * 0.0185, "right");
      g.globalAlpha = 1;
    });

    var ty = listY + rows.length * rowH + H * 0.026;
    var e2 = EASE.out(seg(p, 0.5, 0.8));
    g.globalAlpha = e2;
    g.fillStyle = th.dark ? "#eaf5ef" : "#0f271e";
    bRound(g, c.x, ty, c.w, H * 0.08, W * 0.018); g.fill();
    bText(g, "전체 연면적", c.x + W * 0.03, ty + H * 0.049, th.dark ? "#0f271e" : "#ffffff", "700", W * 0.022);
    bText(g, bNum(D.totalM2) + "㎡ · " + bPyeong(D.totalPy) + "평", c.x + c.w - W * 0.03, ty + H * 0.049,
      th.dark ? "#0f271e" : "#ffffff", "800", W * 0.027, "right");
    g.globalAlpha = 1;
  }

  function briefSceneCost(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p;
    briefSceneTag(c, 5, "사업수지");
    var top = (c.headTop || H * 0.2) + H * 0.02;
    bText(g, "개략 사업수지", c.x, top + H * 0.03, th.ink, "800", W * 0.036);
    bText(g, "매입가 제외 · 건축비용 기준", c.x, top + H * 0.062, th.sub, "500", W * 0.020);

    var rows = [["건축공사비", D.buildCost], ["신축 원시취득세 등", D.newTax], ["주차설비(리프트)", D.lift], ["공사 예비비", D.reserve]];
    var listY = top + H * 0.115;
    var rowH = H * (W > H ? 0.082 : 0.085);
    rows.forEach(function (r, i) {
      var e = EASE.out(seg(p, 0.08 + i * 0.07, 0.34 + i * 0.07));
      var y = listY + i * rowH;
      g.globalAlpha = e;
      g.strokeStyle = th.line; g.lineWidth = 1;
      g.beginPath(); g.moveTo(c.x, y); g.lineTo(c.x + c.w, y); g.stroke();
      bText(g, r[0], c.x, y + rowH * 0.62, th.ink, "600", W * 0.021);
      bText(g, eok(r[1]), c.x + c.w, y + rowH * 0.62, th.ink, "800", W * 0.024, "right");
      g.globalAlpha = 1;
    });
    var ty = listY + rows.length * rowH + H * 0.026;
    var e2 = EASE.out(seg(p, 0.4, 0.7));
    g.globalAlpha = e2;
    g.fillStyle = th.dark ? "#eaf5ef" : "#0f271e";
    bRound(g, c.x, ty, c.w, H * 0.105, W * 0.02); g.fill();
    bText(g, "개략 공사비", c.x + W * 0.035, ty + H * 0.066, th.dark ? "#0f271e" : "#ffffff", "700", W * 0.024);
    bText(g, eok(D.costTotal), c.x + c.w - W * 0.035, ty + H * 0.066, th.dark ? "#0f271e" : "#ffffff", "800", W * 0.034, "right");
    g.globalAlpha = 1;

    var ny = ty + H * 0.135;
    var e3 = EASE.out(seg(p, 0.6, 0.9));
    g.globalAlpha = e3;
    bText(g, "공사비 평단 가정 · 토지·건물 매입가와 금융비용은 제외한 개략값입니다.",
      c.x, ny, th.faint, "500", W * 0.017);
    bText(g, "정밀 수지는 사업수지 탭에서 매입가·매출가를 넣어 확인하세요.",
      c.x, ny + W * 0.026, th.faint, "500", W * 0.017);
    g.globalAlpha = 1;
  }

  function briefSceneCheck(c) {
    var g = c.g, W = c.W, H = c.H, th = c.th, D = c.D, p = c.p;
    briefSceneTag(c, 6, "체크포인트");
    var top = (c.headTop || H * 0.2) + H * 0.02;
    bText(g, "확인해야 할 체크포인트", c.x, top + H * 0.035, th.ink, "800", W * 0.036);

    var pts = (D.warnings.length ? D.warnings : ["입력 조건 기준 용적률·주차 기준을 충족합니다."]).slice(0, 2)
      .concat(["지구단위계획·정비구역 기준과 건축선 후퇴 확인",
        "주차 " + D.planTotal + "대 / " + D.needTxt + " — 실제 설계에서 재검토"]);
    var y = top + H * 0.09;
    var cardH = H * (W > H ? 0.095 : 0.075);
    pts.slice(0, 3).forEach(function (t, i) {
      var e = EASE.out(seg(p, 0.1 + i * 0.08, 0.36 + i * 0.08));
      g.globalAlpha = e;
      g.translate(0, (1 - e) * H * 0.015);
      g.fillStyle = th.card; bRound(g, c.x, y + i * (cardH + H * 0.016), c.w, cardH, W * 0.016); g.fill();
      g.strokeStyle = th.line; g.lineWidth = 1; g.stroke();
      g.fillStyle = th.accent;
      bRound(g, c.x + W * 0.026, y + i * (cardH + H * 0.016) + cardH * 0.26, W * 0.075, cardH * 0.48, W * 0.012); g.fill();
      bText(g, String(i + 1).padStart(2, "0"), c.x + W * 0.026 + W * 0.0375, y + i * (cardH + H * 0.016) + cardH * 0.62,
        th.dark ? "#0b211a" : "#ffffff", "800", W * 0.019, "center");
      bFont(g, "600", W * 0.019);
      briefWrapLimit(g, t, c.x + W * 0.125, y + i * (cardH + H * 0.016) + cardH * 0.42, c.w - W * 0.155, W * 0.027, th.ink, 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
    });

    // 브랜드 엔딩
    var be = EASE.out(seg(p, 0.55, 0.9));
    if (be > 0) {
      var by = H * (W > H ? 0.60 : 0.655);
      g.globalAlpha = be;
      g.strokeStyle = th.line; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(c.x, by - H * 0.028); g.lineTo(c.x + c.w, by - H * 0.028); g.stroke();
      drawReviewMark(g, c.x, by, W * 0.075, th.dark ? "#dcebe3" : "#0f271e", th.accent2);
      bFont(g, "800", W * 0.05);
      g.fillStyle = th.ink; g.textAlign = "left";
      g.fillText("RE", c.x + W * 0.1, by + W * 0.062);
      var w1 = g.measureText("RE").width;
      bFont(g, "300", W * 0.05);
      g.fillStyle = th.dark ? "#cfe6d9" : "#3c574a";
      g.fillText("view", c.x + W * 0.1 + w1, by + W * 0.062);
      bText(g, "알이뷰 · 건축규모 검토", c.x + W * 0.1, by + W * 0.095, th.sub, "600", W * 0.021);
      bText(g, "신한투자증권 부동산팀 수석 김준환", c.x, by + W * 0.15, th.sub, "600", W * 0.017);
      bText(g, "공개 데이터와 입력 조건에 따른 개략 검토입니다. 인허가·설계 확정 자료가 아닙니다.",
        c.x, by + W * 0.185, th.faint, "500", W * 0.0155);
      g.globalAlpha = 1;
    }
  }

  function briefWrap(g, text, maxW) {
    var words = String(text).split(" ");
    var lines = [], line = "";
    words.forEach(function (w) {
      var t = line ? line + " " + w : w;
      if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; }
      else line = t;
    });
    if (line) lines.push(line);
    return lines.slice(0, 3);
  }
  function briefWrapLimit(g, text, x, y, maxW, lh, color, maxLines) {
    g.fillStyle = color; g.textAlign = "left"; g.textBaseline = "alphabetic";
    var lines = briefWrap(g, text, maxW);
    lines.slice(0, maxLines || 2).forEach(function (ln, i) { g.fillText(ln, x, y + i * lh); });
    return Math.min(lines.length, maxLines || 2);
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
    // 지도(미리보기) 아래 ㅡ 높이 조절 손잡이: 무대 높이만 바꾸고 지도 중심·줌은 그대로 둔다
    if (DC.initMapResize) {
      DC.initMapResize($("#vs-stage"), {
        key: "volume", mq: "(max-width: 820px)", grip: $("#vs-grip"),
        onChange: function () {
          if (MAP.map && window.naver && naver.maps) { try { naver.maps.Event.trigger(MAP.map, "resize"); } catch (e) {} }
          if (S.view === "3d" && R3.renderer) {
            var host = $("#vs-3d");
            R3.renderer.setSize(host.clientWidth, host.clientHeight, false);
            R3.camera.aspect = host.clientWidth / host.clientHeight;
            R3.camera.updateProjectionMatrix();
            R3.renderer.render(R3.scene, R3.camera);
          }
          if (S.view === "plan" || S.view === "parking") renderSvg();
        }
      });
    }
    renderKpis();          // 주소 입력 전: KPI 대신 안내 카드, 상단 저장/출력 버튼 숨김

    var q = new URLSearchParams(location.search);
    if (q.get("preview") === "report") {
      document.body.classList.add("rp-preview");
      var pt = setInterval(function () {
        if (S.ready && S.M) {
          clearInterval(pt);
          var pb = $("#vs-print-summary");
          if (pb) pb.innerHTML = buildReport();
        }
      }, 350);
    }
    var addr = (q.get("address") || "").trim();
    var extraAddrs = String(q.get("addresses") || "").split(",")
      .map(function (v) { return v.trim(); }).filter(Boolean);
    var lat = parseFloat(q.get("lat")) || 0;
    var lng = parseFloat(q.get("lng")) || 0;
    if (!addr && extraAddrs.length) addr = extraAddrs[0];
    if (addr) {
      $("#vs-search-input").value = addr;
      loadParcel(addr, lat, lng).then(function () {
        if (!S.pnu || !S.ready) return;   // 대표 필지를 못 찾으면 추가 필지도 붙이지 않는다
        var rest = extraAddrs.filter(function (a) { return a !== addr; });
        if (rest.length) addParcelsFromUrl(rest);
      });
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
