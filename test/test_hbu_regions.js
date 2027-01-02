/* node test/test_hbu_regions.js [자료 파일] */
const fs=require('fs'),a=require('assert'),R='../',C=require('../hbu-calc.js').REcalc2,G=require('../hbu-regions.js').REregion,p=f=>JSON.parse(fs.readFileSync(f)),H=p(__dirname+'/../data/hbu.json'),D=p(process.argv[2]||__dirname+'/../data/hbu_regions_v15.json'),A=H.assump,S=H.site;let n=0;const ok=(x,m)=>{a(x,m);n++},eq=(x,y,m)=>{a.equal(x,y,m);n++};
const er=G.check(D);if(er.length)console.log('자료에서 고칠 곳',er.length,'\n - '+er.join('\n - '));
// 1. 강남구 46-20: 2027-01-02 통합 기준(강남 공사비 1,250만원, 법무·보유세 포함, 임차인 수는 미입력). 손 계산과 대조한 값
const g=D.regions['11680'],P=G.plan(g);eq(P.grade,'A');eq(P.value,'point');
for(const [id,f,t,l] of [['T12',400,430,492],['T12',440,424,488],['T13',400,410,472],['T04',400,61,87],['T04',440,68,96]]){const r=G.one(C,A,P,g,S,id,f);eq(Math.round(r.target),t,id);eq(Math.round(r.limit),l,id);const o=C.one(A,H.model,S,id,f);eq(o.target,r.target)}
const ld=G.land(C,P,g,S);eq(Math.round(ld.low),525);eq(Math.round(ld.high),564);
eq(Math.round(G.one(C,A,P,g,S,'T12',400,{equity:.06}).target),402);
// 2. 모든 지역 × 모든 용도: B·C·D에는 금액 칸이 아예 없고, A 범위형에는 한 숫자가 없다
const kind={};let cells=0;
for(const c in D.regions){const r=D.regions[c],q=G.plan(r);kind[q.grade+' 땅:'+q.land+' 매입가:'+q.value]=(kind[q.grade+' 땅:'+q.land+' 매입가:'+q.value]||0)+1;
 for(const z of G.ZONES){const L=G.limits(c,r,z);a(L&&L.bcr>0&&L.far>0);const s={gu:r.name,zone:z,area:600,gj:12e6,bcr:L.bcr,height:null,old:{area:900,floors:3},blocked:G.blocked(c,z)};
  for(const id of H.order){const x=G.one(C,A,q,r,s,id,L.far);cells++;const j=JSON.stringify(x);a(!/null,null|NaN/.test(j),c+z+id+j);
   if(q.value==='none')a(!('target' in x)&&!('limit' in x)&&!x.range&&!('value' in x),c+id);
   if(q.value==='range'&&x.ok){a(!('target' in x)&&x.range.target[0]<=x.range.target[1]);a(x.range.limit[0]<x.range.limit[1])}
   if(c!=='11680'&&A.uses[id]&&A.uses[id].mode!=='식'&&!(r.sale&&r.sale[id]))a(!x.ok,'강남구 단가를 다른 곳에 씀 '+c+id)}
  const l=G.land(C,q,r,s);if(q.grade==='C'||q.grade==='D')a(l.kind==='ppp'||l.kind==='none');if(/녹지|관리/.test(z))a(l.kind==='none'||l.kind==='ppp');if(l.low!=null)a(l.low>0&&l.low<=l.high)}}
n+=cells;console.log(kind);
// 3. 등급 경계와 거짓 등급
eq(G.gradeOf({n:100,gjShare:.8,mape:19.9}),'A');eq(G.gradeOf({n:100,gjShare:.8,mape:20}),'B');eq(G.gradeOf({n:99,gjShare:1,mape:10}),'B');eq(G.gradeOf({n:20,gjShare:.49}),'C');eq(G.gradeOf({n:10,gjShare:0}),'C');eq(G.gradeOf({n:9,gjShare:1}),'D');eq(G.gradeOf(null),'D');eq(G.gradeOf({n:500,gjShare:1}),'B','오차가 없으면 A가 아님');
eq(G.plan({grade:'A',stats:{n:30,gjShare:.9,mape:30},gjMultiple:{p25:1,p50:2,p75:3}}).grade,'B');eq(G.plan({grade:'C',stats:g.stats}).grade,'C');eq(G.plan(null).value,'none');
// 4. PNU → 지역
eq(G.codeOf(D,'1168010400100460020'),'11680');eq(G.codeOf(D,'4113510300100000000'),'41130');eq(G.codeOf(D,'2635010500100000000'),'26350');eq(G.codeOf(D,'2811010100'),null);
// 5. 용도지역
eq(G.zoneName('준주거'),'준주거지역');eq(G.zoneName('제2종일반주거'),'제2종일반주거지역');eq(G.limits('11680',null,'준주거').far,400);eq(G.limits('26350',null,'준주거').far,500);ok(!G.limits('26350',null,'준주거').sure);ok(G.blocked('11680','제3종일반주거지역').T09);ok(!G.blocked('26350','제3종일반주거지역').T09);
// 6. 거래된 땅보다 큰 땅은 강남구 밖에서 매입가를 막는다
for(const c in D.regions){const r=D.regions[c],q=G.plan(r);if(q.value!=='range')continue;const s={gu:r.name,zone:'준주거지역',area:r.model.value[0].siteMax*1.1,gj:12e6,bcr:60,old:{area:900,floors:3},blocked:{}};ok(!G.one(C,A,q,r,s,'T12',400).ok,c);ok(G.land(C,q,r,s).kind==='multiple',c)}
console.log(n+'개 통과');
