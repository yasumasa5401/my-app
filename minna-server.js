'use strict';
// Mount once, before any catch-all route: require('./minna-server')(app);
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const uid=()=>crypto.randomUUID(), secret=()=>crypto.randomBytes(32).toString('hex'), hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const STAMPS=['得意かも！','できたよ！','難しかった！','また挑戦する！'];
const AVATARS=['🐰','🐻','🐱','🐶','🐼','🐨'];
const norm=s=>String(s).normalize('NFKC').trim().toLowerCase().replace(/\s+/g,'');
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
function diagram(d){
 if(!d||typeof d!=='object')return null;
 const nums=(o,keys)=>keys.every(k=>Number.isFinite(o?.[k])&&Math.abs(o[k])<=10000);
 const list=(key,keys,extra)=>Array.isArray(d[key])?d[key].slice(0,100).filter(o=>nums(o,keys)).map(o=>({...Object.fromEntries(keys.map(k=>[k,o[k]])),...extra(o)})):[];
 const lines=list('lines',['x1','y1','x2','y2'],o=>({dashed:!!o.dashed}));
 const circles=list('circles',['cx','cy','r'],()=>({})).filter(o=>o.r>0);
 const labels=list('labels',['x','y'],o=>({text:clean(o.text,100)}));
 return lines.length||circles.length||labels.length?{lines,circles,labels,description:clean(d.description,200)}:null;
}
module.exports=function mount(app, options={}){
 const dir=options.dir||process.env.MINNA_DATA_DIR||path.join(__dirname,'.minna-private'); fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const file=path.join(dir,'data.json'); let db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{users:[],invites:[],requests:[],links:[],blocks:[],tests:[],attempts:[],likes:[]};
 const save=()=>{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(db),{mode:0o600});fs.renameSync(tmp,file)};
 const person=id=>db.users.find(u=>u.id===id); const pub=u=>({id:u.id,name:u.name,avatar:u.avatar});
 const blocked=(a,b)=>db.blocks.some(x=>(x.from===a&&x.to===b)||(x.from===b&&x.to===a));
 const link=(a,b)=>!blocked(a,b)&&db.links.find(x=>(x.a===a&&x.b===b)||(x.b===a&&x.a===b));
 const contacts=id=>db.links.filter(x=>x.a===id||x.b===id).map(x=>({id:x.a===id?x.b:x.a,kind:x.kind})).filter(x=>person(x.id)&&!blocked(id,x.id)).map(x=>({...pub(person(x.id)),kind:x.kind}));
 const can=(u,t)=>t.owner===u.id||Boolean(link(u.id,t.owner)&& (t.recipients.includes(u.id)||(t.scope==='all'||t.scope===link(u.id,t.owner).kind)));
 const meta=(t,u)=>({id:t.id,title:t.title,subject:t.subject,count:t.questions.length,created:t.created,owner:pub(person(t.owner)),done:db.attempts.some(a=>a.test===t.id&&a.user===u.id),liked:db.likes.some(a=>a.test===t.id&&a.user===u.id)});
 const own=(req)=>{/* Authorization は家族パスワード用に空ける */const token=req.get('x-minna-token')||(req.headers.authorization||'').replace(/^Bearer /,'');return /^[a-f0-9]{64}$/.test(token)?db.users.find(u=>u.token===hash(token)):null};
 const fail=(res,code,msg)=>res.status(code).json({error:msg});
 const rates=new Map(); const now=()=>Date.now();
 // Routes serve only explicitly named public files. Never expose the data directory.
 for(const [url,name] of [['/minna-test','minna-test.html'],['/minna-test.js','minna-test.js'],['/minna-test.css','minna-test.css']]) app.get(url,(req,res)=>res.sendFile(path.join(__dirname,name)));
 const json=require('express').json({limit:'512kb'});
 app.post('/api/minna',json,(req,res)=>{
  res.set('Cache-Control','no-store');
  const origin=req.get('origin'); if(origin){try{if(new URL(origin).host!==req.get('host'))return fail(res,403,'同じサイトから操作してください。')}catch{return fail(res,403,'接続を確認してください。')}}
  const key=req.ip||'local', time=now(); if(rates.size>10000)for(const [k,v] of rates)if(v.until<time)rates.delete(k);
  let r=rates.get(key);if(!r||r.until<time){r={n:0,until:time+60000};rates.set(key,r)}if(++r.n>180)return fail(res,429,'少し待ってから操作してね。');
  const b=req.body||{}, action=b.action; let u=own(req);
  try{
   if(action==='register'){
    if(u)return res.json({user:pub(u)}); const name=clean(b.name,24);if(!name||!AVATARS.includes(b.avatar))return fail(res,400,'ニックネームとキャラクターを選んでね。');
    const token=secret();u={id:uid(),token:hash(token),name,avatar:b.avatar};db.users.push(u);save();return res.json({token,user:pub(u)});
   }
   if(!u)return fail(res,401,'プロフィールを登録してね。');
   const cs=contacts(u.id); const t=db.tests.find(t=>t.id===b.id); const target=person(b.target);
   switch(action){
    case 'state':{
     const sent=db.tests.filter(t=>t.owner===u.id).map(t=>({...meta(t,u),recipients:t.recipients.filter(id=>link(u.id,id)).map(id=>pub(person(id))),scope:t.scope}));
     const received=db.tests.filter(t=>t.owner!==u.id&&t.recipients.includes(u.id)&&can(u,t)).map(t=>meta(t,u));
     const interesting=db.tests.filter(t=>t.owner!==u.id&&t.scope!=='none'&&can(u,t)&&(t.scope==='all'||t.scope===link(u.id,t.owner).kind)).map(t=>meta(t,u));
     for(let i=interesting.length-1;i>0;i--){const j=crypto.randomInt(i+1);[interesting[i],interesting[j]]=[interesting[j],interesting[i]]}
     const incoming=db.requests.filter(x=>x.to===u.id&&!blocked(x.from,u.id)).map(x=>({id:x.id,from:pub(person(x.from)),kind:x.kind}));
     const outgoing=db.requests.filter(x=>x.from===u.id&&!blocked(x.to,u.id)).map(x=>({id:x.id,to:pub(person(x.to)),kind:x.kind}));
     return res.json({user:pub(u),contacts:cs,sent:sent.reverse(),received:received.reverse(),interesting,incoming,outgoing,blocks:db.blocks.filter(x=>x.from===u.id).map(x=>pub(person(x.to))),ownAttempts:db.attempts.filter(a=>a.user===u.id).map(({date,total,seconds,subject,title,correct})=>({date,total,seconds,subject,title,correct}))});
    }
    case 'profile':{const n=clean(b.name,24);if(!n||!AVATARS.includes(b.avatar))return fail(res,400,'入力を確認してね。');u.name=n;u.avatar=b.avatar;break;}
    case 'invite':{const kind=b.kind==='family'?'family':'friend';db.invites=db.invites.filter(x=>x.until>time&&!(x.owner===u.id&&x.kind===kind));const code=crypto.randomBytes(6).toString('hex').toUpperCase();db.invites.push({code,owner:u.id,kind,until:time+3*86400000});save();return res.json({code,until:time+3*86400000});}
    case 'request':{const inv=db.invites.find(x=>x.code===clean(b.code,12).toUpperCase()&&x.until>time);if(!inv||inv.owner===u.id||blocked(u.id,inv.owner))return fail(res,400,'招待コードを確認してね。');if(link(u.id,inv.owner)||db.requests.some(x=>(x.from===u.id&&x.to===inv.owner)||(x.from===inv.owner&&x.to===u.id)))return fail(res,409,'すでに登録済み、または承認待ちです。');db.requests.push({id:uid(),from:u.id,to:inv.owner,kind:inv.kind});break;}
    case 'approve':case 'reject':{const q=db.requests.find(x=>x.id===b.id&&x.to===u.id);if(!q||blocked(q.from,u.id))return fail(res,404,'申請がありません。');if(action==='approve'&&!link(q.from,u.id))db.links.push({a:q.from,b:u.id,kind:q.kind});db.requests=db.requests.filter(x=>x.id!==q.id);break;}
    case 'remove':case 'block':case 'unblock':{if(!target||target.id===u.id)return fail(res,400,'相手を確認してね。');if(action==='unblock'){db.blocks=db.blocks.filter(x=>!(x.from===u.id&&x.to===target.id));break;}db.links=db.links.filter(x=>!((x.a===u.id&&x.b===target.id)||(x.b===u.id&&x.a===target.id)));db.requests=db.requests.filter(x=>!((x.from===u.id&&x.to===target.id)||(x.to===u.id&&x.from===target.id)));for(const x of db.tests){if(x.owner===u.id)x.recipients=x.recipients.filter(id=>id!==target.id);if(x.owner===target.id)x.recipients=x.recipients.filter(id=>id!==u.id);}if(action==='block'&&!db.blocks.some(x=>x.from===u.id&&x.to===target.id))db.blocks.push({from:u.id,to:target.id});break;}
    case 'send':{
     const title=clean(b.title,80), scope=['none','friend','family','all'].includes(b.scope)?b.scope:'none';const recipients=Array.isArray(b.recipients)?[...new Set(b.recipients)].filter(id=>cs.some(c=>c.id===id)):[];
     if(!title||(!recipients.length&&scope==='none')||!Array.isArray(b.questions)||!b.questions.length||b.questions.length>30)return fail(res,400,'テストと共有先を選んでね。');
     const questions=b.questions.map(q=>({problem:clean(q.problem,5000),choices:Array.isArray(q.choices)?q.choices.slice(0,6).map(c=>clean(c,1000)):[],answer:clean(q.answer,1000),accepted:Array.isArray(q.acceptedAnswers)?q.acceptedAnswers.slice(0,10).map(c=>clean(c,1000)).filter(Boolean):[],explanation:clean(q.explanation,3000),audioText:clean(q.audioText,3000),diagram:diagram(q.diagram)}));
     if(questions.some(q=>!q.problem||!q.answer||(q.choices.length&&(!q.choices.every(Boolean)||!q.choices.includes(q.answer)))))return fail(res,400,'問題の形式を確認してね。');
     // No source images, original教材, or local score data are accepted. Only sanitized vector diagrams.
     db.tests.push({id:uid(),owner:u.id,title,subject:clean(b.subject,24),questions,recipients,scope,created:new Date().toISOString()});break;
    }
    case 'quiz':{if(!t||!can(u,t))return fail(res,404,'テストが見つかりません。');return res.json({...meta(t,u),questions:t.questions.map(({problem,choices,audioText,diagram})=>({problem,choices,audioText,diagram}))});}
    case 'finish':{if(!t||!can(u,t)||!Array.isArray(b.answers)||b.answers.length!==t.questions.length||!STAMPS.includes(b.stamp))return fail(res,400,'回答とスタンプを確認してね。');const result=t.questions.map((q,i)=>({correct:[q.answer,...q.accepted].some(a=>norm(a)===norm(clean(b.answers[i],1000))),answer:q.answer,explanation:q.explanation}));const correct=result.filter(x=>x.correct).length;db.attempts.push({id:uid(),test:t.id,user:u.id,date:new Date().toISOString(),stamp:b.stamp,total:result.length,correct,seconds:Math.max(0,Math.min(86400,Math.floor(Number(b.seconds)||0))),subject:t.subject,title:t.title});save();return res.json({correct,total:result.length,result});}
    case 'challenge':{if(!t||t.owner!==u.id)return fail(res,404,'テストが見つかりません。');const participants=cs.filter(c=>t.recipients.includes(c.id)||db.attempts.some(a=>a.test===t.id&&a.user===c.id)).map(c=>{const a=db.attempts.filter(a=>a.test===t.id&&a.user===c.id).at(-1);return {...c,done:!!a,date:a?.date||null,stamp:a?.stamp||null}});return res.json({title:t.title,participants});}
    case 'like':{if(!t||t.owner===u.id||!can(u,t)||t.scope==='none')return fail(res,404,'問題が見つかりません。');if(!db.likes.some(x=>x.test===t.id&&x.user===u.id))db.likes.push({test:t.id,user:u.id});break;}
    case 'likes':{if(!t||t.owner!==u.id)return fail(res,404,'問題が見つかりません。');return res.json({count:db.likes.filter(x=>x.test===t.id&&link(u.id,x.user)).length});}
    case 'withdraw':{if(!t||t.owner!==u.id)return fail(res,404,'問題が見つかりません。');t.scope='none';t.recipients=[];break;}
    default:return fail(res,400,'操作を確認してね。');
   }save();res.json({ok:true});
  }catch(e){console.error('minna:',e.message);return fail(res,500,'共有の保存に失敗しました。もう一度試してね。')}
 });
 // QR contains only the invite code in an app URL; generated locally, no external service.
 app.get('/api/minna/qr',(req,res)=>{const u=own(req);const code=clean(req.query.code,12);if(!u||!db.invites.some(x=>x.owner===u.id&&x.code===code&&x.until>now()))return fail(res,403,'招待コードを確認してね。');let QR;try{QR=require('qrcode')}catch{return fail(res,503,'QR機能には npm install qrcode が必要です。')}const base=process.env.MINNA_PUBLIC_URL||`${req.protocol}://${req.get('host')}`;QR.toBuffer(`${base.replace(/\/$/,'')}/minna-test#invite=${code}`,{width:220,margin:2}).then(buf=>res.type('png').set('Cache-Control','no-store').send(buf)).catch(()=>fail(res,500,'QRコードを作れませんでした。'));});
};
