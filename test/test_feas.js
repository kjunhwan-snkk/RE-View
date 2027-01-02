/* node test/test_feas.js — 땅값 한도 칸: 두 화면이 같은 값인지, 빠진 비용이 없는지, 빈 값과 이상한 저장값 */
const fs=require('fs'),a=require('assert'),vm=require('vm'),R=__dirname+'/../',p=f=>JSON.parse(fs.readFileSync(R+'data/'+f)),H=p('hbu.json'),D=p('hbu_regions_v15.json'),A=H.assump,C=require(R+'hbu-calc.js').REcalc2,G=require(R+'hbu-regions.js').REregion,PY=C.PY;
let n=0;const ok=(x,m)=>{a(x,m);n++},near=(x,y,m,t=.01)=>ok(Math.abs(x-y)<t,m+' '+x+' '+y);
const store={},w={DC:{}};vm.runInNewContext(fs.readFileSync(R+'feas.js','utf8'),{window:w,localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v}}});const DC=w.DC;
const env=c=>{const reg=D.regions[c];return{C,G,A,plan:G.plan(reg),reg}},S=H.site,run=(c,s,id,far,P,drawn)=>DC.feas(env(c),s,id,far,DC.feasOpt(P,id,drawn,{}));
// 1. 손 계산과 대조(강남구 46-20, 임차인 12곳 예시): 완공 가치에서 비용을 하나씩 빼서 나눈 값
let F=run('11680',S,'T12',400,{tenants:12}),d=F.deal,T=d.area.total/PY,b=T*1250/1e4,base=b*1.13;
near(d.unit,1250,'단가');near(d.other.build,b,'공사비');near(d.other.evict,7.2,'명도');near(d.land,1+.055+.5*(.06*28/12+.01)+.004*21/12,'땅 계수',1e-9);
const N=base+b*.03+base*.0316+d.other.demo+7.2+.5+base*.6*(.055*16/24+.01);near(d.limit,(d.value*.991-N)/d.land,'한도');near(d.target,(d.value*.991/1.1-N)/d.land,'목표');
// 2. 비용 줄을 다 더하면 총사업비: 한도에 사면 남는 돈이 0, 목표에 사면 이익이 총사업비의 10%
for(const [c,z] of [['11680','준주거지역'],['11680','제3종일반주거지역'],['11710','제3종일반주거지역'],['11650','일반상업지역'],['11440','준주거지역'],['11140','일반상업지역']])for(const area of [200,420,800])for(const id of ['T12','T13','T01','T11','T07']){
  const r=D.regions[c],L=G.limits(c,r,z),s={gu:r.name,zone:z,area,gj:15e6,bcr:L.bcr,old:{area:500,floors:4},blocked:{}},f=run(c,s,id,L.far,{tenants:3});if(!f.deal.ok)continue;
  for(const q of [f.deal,f.inc])if(q){const m=(q.value-q.sellCost-q.cost)/q.land,sum=DC.feasRows(f,q,m).reduce((x,y)=>x+y[1],m);near(sum,q.value-q.sellCost,c+id+area,1e-6);if(q.limit!=null){near(q.limit,m,'한도',1e-6);const t=q.target,tc=DC.feasRows(f,q,t).reduce((x,y)=>x+y[1],t);near((q.value-q.sellCost)/tc,1.1,'이익 10%',1e-6)}}
  const h=DC.feasHtml(f,{from:'',open:{}});ok(!/NaN|undefined|null|Infinity/.test(h),c+id+h.slice(0,200));
  // 3. 같은 면적을 넣으면 그린 쪽과 계산한 쪽이 같다
  const g=run(c,s,id,L.far,{tenants:3,above:f.deal.area.above,under:f.deal.area.under},true);near(g.deal.value,f.deal.value,'완공 가치',1e-6);near(g.deal.cost,f.deal.cost,'비용',1e-6);
  ok(f.deal.area.total<1000*PY?Math.abs(f.deal.unit/(r.name==='강남구'?A.costK.v:A.costSize.v))>600:true)}
// 4. 규모: 강남구 밖 1,000평 아래는 단가가 15% 높다. 강남 가산과 겹치지 않는다
const s5={...S,area:400},u=run('11680',s5,'T12',400,{}).deal;ok(u.area.total<1000*PY);near(u.unit,1250,'강남은 강남 가산만');near(run('11710',{gu:'송파구',zone:'제3종일반주거지역',area:400,gj:12e6,bcr:50,old:{},blocked:{}},'T12',250,{}).deal.unit,1038*1.15,'1,000평 미만');
// 5. 강남 가산은 강남구에만
ok(run('11710',{gu:'송파구',zone:'제3종일반주거지역',area:900,gj:12e6,bcr:50,old:{},blocked:{}},'T12',300,{}).deal.unit===1038);
// 6. 임대수익: 수익률에 위험 가산을 더하고, 준공 뒤 6개월 이자와 임대 대행료를 더 낸다
F=run('11680',S,'T12',400,{});near(F.cap,.0236+.003,'수익률',1e-9);near(F.inc.value,F.noi/F.cap,'임대 가치');ok(F.inc.cost>F.deal.cost&&F.inc.land>F.deal.land&&F.inc.limit<F.deal.limit);ok(/명도비가 더해짐/.test(DC.feasHtml(F,{from:'',open:{}})));
ok(/오피스만/.test(run('11680',S,'T13',400,{}).noInc));
// 7. 고친 값, 이상한 저장값
ok(run('11680',S,'T12',400,{cost_T12:1038}).deal.limit>F.deal.limit);ok(run('11680',S,'T12',400,{cost_T13:9999}).deal.limit===F.deal.limit,'다른 용도의 단가는 안 씀');ok(run('11680',S,'T12',400,{over:{rateLand:.08}}).deal.limit<F.deal.limit);
for(const bad of [{tenants:'<b>'},{tenants:-3},{above:'x'},{over:'x'},{over:{rateLand:'a',zz:1}},{cost_T12:-5},null])near(run('11680',S,'T12',400,bad,true).deal.limit,F.deal.limit,JSON.stringify(bad));
store['rv-plan-청담동 46-20']='{깨진';ok(DC.feasPlan('서울 강남구 청담동 46-20')==null);DC.feasPlan('서울특별시 강남구 청담동 46-20',{tenants:5});ok(DC.feasPlan('강남구 청담동 46-20').tenants===5,'주소 앞부분이 달라도 같은 땅');DC.feasPlan('청담동 46-20',{above:10});ok(DC.feasPlan('청담동 46-20').tenants===5);
ok(!/tenants|임차인 수/.test(JSON.stringify(H.site)),'공개 자료에 임대차 정보를 넣지 않음');
// 8. 자료가 없는 지역과 막힌 땅은 금액을 만들지 않는다
ok(!run('26350',{gu:'해운대구',zone:'준주거지역',area:600,gj:5e6,bcr:60,old:{},blocked:{}},'T12',400,{}).deal.ok);
console.log(n+'개 통과');
