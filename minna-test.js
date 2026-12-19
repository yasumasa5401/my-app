'use strict';
(()=>{
const $=id=>document.getElementById(id), main=$('main'), status=$('status'), title=$('title');
const STAMPS=['得意かも！','できたよ！','難しかった！','また挑戦する！'], AVATARS=['🐰','🐻','🐱','🐶','🐼','🐨'];
const labels={japanese:'国語',math:'算数',science:'理科',social:'社会',english:'英語',unknown:'その他'};const subject=s=>labels[s]||s||'その他';
let token=localStorage.getItem('minnaToken')||'',state=null,page='home',pending=false,qrURL='',returnPage='home';
function read(key){try{const x=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(x)?x:[]}catch{return []}}
function el(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x}
function add(parent,...children){parent.append(...children.filter(Boolean));return parent}
function card(heading,...children){return add(el('section',undefined,'card stack'),heading?el('h2',heading):null,...children)}
function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.addEventListener('click',()=>run(fn));return b}
function input(type,value='',placeholder=''){const x=document.createElement('input');x.type=type;x.value=value;x.placeholder=placeholder;return x}
function select(options){const x=document.createElement('select');for(const [v,t] of options){const o=el('option',t);o.value=v;x.append(o)}return x}
function date(v){return v?new Date(v).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):''}
async function api(action,data={}){const r=await fetch('/api/minna',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'X-Minna-Token':token}:{})},body:JSON.stringify({action,...data})});let j;try{j=await r.json()}catch{throw Error('共有サーバーを確認してね。')}if(!r.ok)throw Error(j.error||'通信に失敗しました。');return j}
async function run(fn){if(pending)return;pending=true;status.textContent='';try{await fn()}catch(e){status.textContent=e.message||'もう一度試してね。'}finally{pending=false}}
async function refresh(){state=await api('state')}
function screen(name,label){page=name;title.textContent=label;main.replaceChildren();if(qrURL){URL.revokeObjectURL(qrURL);qrURL=''}window.scrollTo(0,0)}
const inviteCode=()=>new URLSearchParams(location.hash.slice(1)).get('invite')||'';
function profile(register=false){screen(register?'register':'profile',register?'みんなでテストをはじめよう':'プロフィール');const name=input('text',state?.user.name||'','ニックネーム');name.maxLength=24;const avatar=select(AVATARS.map(x=>[x,x]));avatar.value=state?.user.avatar||'🐰';main.append(card('ニックネームを決めよう',el('p','本名や学校名は入れないでね。','muted'),add(el('label','ニックネーム'),name),add(el('label','キャラクター'),avatar),button('保存する',async()=>{const j=await api(register?'register':'profile',{name:name.value,avatar:avatar.value});if(j.token){token=j.token;localStorage.setItem('minnaToken',token)}await refresh();if(inviteCode())manage();else home()},'primary')));}
function today(v){return new Date(v).toDateString()===new Date().toDateString()}
function home(){screen('home','みんなでテスト');const hist=read('studyHistory').filter(x=>today(x.date)),shared=state.ownAttempts.filter(x=>today(x.date));const durations=read('minnaStudyTimes').filter(x=>today(x.date));const total=hist.reduce((a,x)=>a+(Number(x.total)||0),0)+shared.reduce((a,x)=>a+x.total,0);const units=new Set(hist.flatMap(x=>(x.units||[]).map(u=>u.name)).filter(x=>x&&x!=='単元未設定'));shared.forEach(x=>units.add(x.title));const secs=durations.reduce((a,x)=>a+(Number(x.seconds)||0),0)+shared.reduce((a,x)=>a+x.seconds,0);const stats=el('div',undefined,'stats');for(const [n,l] of [[durations.length||shared.length?Math.floor(secs/60)+'分':'未記録','学習時間'],[total+'問','解いた問題数'],[units.size+'項目','学習項目']])stats.append(add(el('div'),el('strong',n),el('small',l)));main.append(add(el('section',undefined,'card pink'),el('h2','🐰 今日の自分のがんばり'),stats,el('p',[...units].join('・'),'muted'),el('p','学習時間は対応後に完了した学習の記録のみ。','muted')));const tiles=el('div',undefined,'tiles');for(const [icon,name,sub,fn] of [['✈','テストを送る','友達や家族に送る',send],['📝','テストに挑戦する','届いたテストを解く',received],['👥','みんなのチャレンジ','挑戦した人を確認',challenges],['⭐','みんなのおもしろ問題集','友達の問題で学ぶ',interesting]]){const b=button('',fn,'tile');b.append(el('span',icon),el('strong',name),el('small',sub));tiles.append(b)}main.append(tiles,button('👥 友達・家族の管理　›',manage),button('最新の情報に更新',async()=>{await refresh();home()}));}
// 端末内のテスト一覧。削除したテスト（minnaHiddenTests に入れた学習記録の回）は、学習記録が残っていても自動では出さない。
function sameTest(a,b){return a.questions?.[0]?.problem===b.questions?.[0]?.problem&&a.questions?.length===b.questions?.length}
function library(){const tests=read('minnaCreatedTests').map(t=>({...t,local:'created'}));const hidden=new Set(read('minnaHiddenTests'));const older=read('studyHistory').filter(x=>Array.isArray(x.review)&&x.review.length&&!hidden.has(x.date)).map(x=>({id:x.date,title:subject(x.subject)+'の問題 '+date(x.date),subject:x.subject,date:x.date,questions:x.review,local:'history'}));return [...tests,...older.filter(x=>!tests.some(t=>sameTest(t,x)))].filter(x=>x.questions?.length&&x.questions.every(q=>q.problem&&q.answer));}
// 端末内のテストを1件削除する（送ったテスト・学習記録・おうちポイントには触れない）。削除できなかったときは一覧を変えない。
function removeLocalTest(t){const created=read('minnaCreatedTests'),hidden=read('minnaHiddenTests');const nextCreated=t.local==='created'?created.filter(x=>x.id!==t.id):created;const again=read('studyHistory').filter(x=>Array.isArray(x.review)&&x.review.length&&(t.local==='history'?x.date===t.id:sameTest(t,{questions:x.review}))).map(x=>x.date);const nextHidden=[...new Set([...hidden,...again])].slice(-500);const before={c:localStorage.getItem('minnaCreatedTests'),h:localStorage.getItem('minnaHiddenTests')};try{localStorage.setItem('minnaHiddenTests',JSON.stringify(nextHidden));localStorage.setItem('minnaCreatedTests',JSON.stringify(nextCreated))}catch{try{for(const [k,v] of [['minnaCreatedTests',before.c],['minnaHiddenTests',before.h]])v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{}throw Error('削除できませんでした。もう一度試してね。')}}
function send(){screen('send','テストを送る');const lib=library(), list=el('fieldset',undefined,'stack');list.append(el('legend','送るテストを選ぶ'));let chosen=lib[0];for(const [i,t] of lib.entries()){const radio=input('radio',String(i));radio.name='test';radio.checked=i===0;radio.addEventListener('change',()=>chosen=t);const name=t.title||subject(t.subject)+'の問題';const remove=button('削除',async()=>{if(!confirm(`「${name}」をこの端末から削除しますか？\n送ったテストは相手に残ります。学習記録とおうちポイントは消えません。`))return;removeLocalTest(t);send();status.textContent='削除したよ。'},'danger test-delete');remove.setAttribute('aria-label',`「${name}」を削除`);list.append(add(el('label',undefined,'option'),radio,el('span',`${name}（${t.questions.length}問）`),remove))}if(!lib.length)list.append(el('p','まずは問題を作ってみよう。'));const targets=el('fieldset',undefined,'stack');targets.append(el('legend','送る相手を選ぶ'));for(const c of state.contacts){const x=input('checkbox',c.id);targets.append(add(el('label',undefined,'option'),x,el('span',`${c.avatar} ${c.name}（${c.kind==='family'?'家族':'友達'}）`)))}if(!state.contacts.length)targets.append(el('p','友達・家族を登録してね。'));const scope=select([['none','公開しない'],['friend','承認済みの友達'],['family','承認済みの家族'],['all','承認済みの友達・家族']]);const ack=input('checkbox');const confirmLabel=add(el('label',undefined,'option'),ack,el('span','問題文・解説に名前、学校名などの個人情報や、共有できない内容がないことを確認した'));const sendBtn=button('テストを共有する',async()=>{if(!chosen||!ack.checked)throw Error('テストと確認欄を確認してね。');await api('send',{title:chosen.title||subject(chosen.subject)+'の問題',subject:chosen.subject,questions:chosen.questions.map(({problem,choices,answer,acceptedAnswers,explanation,audioText,diagram})=>({problem,choices,answer,acceptedAnswers,explanation,audioText,diagram})),recipients:[...targets.querySelectorAll('input:checked')].map(x=>x.value),scope:scope.value});await refresh();sent();status.textContent='共有したよ！'},'primary');main.append(card(null,list,targets,add(el('label','おもしろ問題集への公開範囲'),scope),confirmLabel,sendBtn),button('送ったテストの一覧',sent));}
function testRow(t,fn){return card(null,el('strong',`${t.title}（${t.count}問）`),el('p',`${t.owner.avatar} ${t.owner.name}　${date(t.created)}`,'muted'),el('p',t.done?'✓ 回答済み':'未回答','tag'),button(t.done?'もう一度挑戦する':'挑戦する',fn,'primary'))}
function sent(){screen('sent','送ったテストの一覧');for(const t of state.sent)main.append(card(t.title,el('p',`${t.count}問　${date(t.created)}`,'muted'),el('p','送信先：'+(t.recipients.map(c=>c.name).join('、')||'個別送信なし')),button('みんなのチャレンジ',()=>challenge(t)),button('共有を停止する',async()=>{if(!confirm('このテストの共有を停止しますか？'))return;await api('withdraw',{id:t.id});await refresh();sent()},'danger')));if(!state.sent.length)main.append(card(null,el('p','まだ送ったテストはないよ。')));}
function received(){screen('received','テストに挑戦する');const tabs=el('div',undefined,'row'), list=el('div',undefined,'stack');function draw(done){list.replaceChildren();for(const t of state.received.filter(x=>x.done===done))list.append(testRow(t,()=>quiz(t,'received')));if(!list.children.length)list.append(el('p','テストはまだないよ。'));for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.done===String(done)))}for(const [d,l] of [[false,'未回答'],[true,'回答済み']]){const b=button(l,()=>draw(d));b.dataset.done=String(d);tabs.append(b)}main.append(tabs,list);draw(false)}
function challenges(){screen('challenges','みんなのチャレンジ');for(const t of state.sent)main.append(card(t.title,button('挑戦した人を見る',()=>challenge(t))));if(!state.sent.length)main.append(el('p','テストを送ると、ここで確認できるよ。'));}
async function challenge(t){const data=await api('challenge',{id:t.id}),likes=await api('likes',{id:t.id});screen('challenge','みんなのチャレンジ');main.append(card(data.title,el('p',`おもしろかった！ ${likes.count}件`)));for(const p of data.participants)main.append(card(null,el('strong',p.avatar+' '+p.name),el('p',p.done?`✓ 挑戦済み ${date(p.date)}　${p.stamp}`:'まだ挑戦していない')));if(!data.participants.length)main.append(el('p','まだ挑戦した人はいないよ。'));}
function interesting(){screen('interesting','みんなのおもしろ問題集');main.append(button('別の問題を見る',async()=>{await refresh();interesting()}));for(const t of state.interesting)main.append(testRow(t,()=>quiz(t,'interesting')));if(!state.interesting.length)main.append(el('p','公開された問題はまだないよ。'));}
function createDiagram(diagram) {
  if (!diagram) return null;
  const lines = diagram.lines || [];
  const circles = diagram.circles || [];
  const labels = diagram.labels || [];
  if (!lines.length && !circles.length && !labels.length) {
    return null;
  }
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 360 280");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    diagram.description || "問題の図形"
  );
  svg.style.cssText =
    "display:block;width:100%;max-width:420px;" +
    "height:auto;margin:12px 0;background:white;" +
    "border:1px solid #ddd;border-radius:8px;";
  function addElement(name, attributes) {
    const element = document.createElementNS(ns, name);
    Object.entries(attributes).forEach(([key, value]) => {
      element.setAttribute(key, String(value));
    });
    svg.appendChild(element);
    return element;
  }
  lines.forEach(line => {
    if (![line.x1, line.y1, line.x2, line.y2]
      .every(Number.isFinite)) return;
    addElement("line", {
      x1: line.x1,
      y1: line.y1,
      x2: line.x2,
      y2: line.y2,
      stroke: "#243b53",
      "stroke-width": 2,
      "stroke-dasharray": line.dashed ? "6 4" : "none"
    });
  });
  circles.forEach(circle => {
    if (
      ![circle.cx, circle.cy, circle.r].every(Number.isFinite) ||
      circle.r <= 0
    ) return;
    addElement("circle", {
      cx: circle.cx,
      cy: circle.cy,
      r: circle.r,
      fill: "none",
      stroke: "#243b53",
      "stroke-width": 2
    });
  });
  labels.forEach(label => {
    if (
      ![label.x, label.y].every(Number.isFinite) ||
      typeof label.text !== "string"
    ) return;
    const text = addElement("text", {
      x: label.x,
      y: label.y,
      "text-anchor": "middle",
      "dominant-baseline": "middle",
      "font-size": 15,
      "font-family": "sans-serif",
      fill: "#172b4d",
      stroke: "white",
      "stroke-width": 4,
      "stroke-linejoin": "round",
      "paint-order": "stroke"
    });
    text.textContent = label.text;
  });
  const note = addElement("text", {
    x: 180,
    y: 266,
    "text-anchor": "middle",
    "font-size": 11,
    fill: "#666"
  });
  note.textContent = "図は模式図です。長さ・角度は表示された条件を使ってね。";
  return svg;
}

async function quiz(t,from){const data=await api('quiz',{id:t.id});returnPage=from;screen('quiz',data.title);let i=0;const answers=[],start=Date.now();function draw(){main.replaceChildren();const q=data.questions[i];const controls=el('fieldset',undefined,'stack');controls.append(el('legend',`問題 ${i+1} / ${data.count}`),el('p',q.problem,'question'));const art=createDiagram(q.diagram);if(art)controls.append(art);let value='';if(q.audioText)controls.append(button('英文を聞く',()=>{if(!window.speechSynthesis)throw Error('音声機能がありません。');const utter=new SpeechSynthesisUtterance(q.audioText);utter.lang='en-US';speechSynthesis.speak(utter)}));if(q.choices.length){for(const c of q.choices){const x=input('radio',c);x.name='answer';x.addEventListener('change',()=>value=c);controls.append(add(el('label',undefined,'option'),x,el('span',c)))}}else{const x=input('text','','答えを入力');x.maxLength=1000;x.addEventListener('input',()=>value=x.value);controls.append(x)}main.append(card(null,controls,button(i===data.count-1?'回答を終える':'次の問題',()=>{if(!value.trim())throw Error('答えを選んでね。');answers.push(value);i++;if(i<data.count)draw();else stamps()},'primary')))}function stamps(){main.replaceChildren();const s=select(STAMPS.map(x=>[x,x]));main.append(card('どんな手応えだった？',el('p','点数は本人だけに表示されるよ。'),s,button('結果を見る',async()=>{const r=await api('finish',{id:t.id,answers,stamp:s.value,seconds:(Date.now()-start)/1000});await refresh();screen('result','おつかれさま！');main.append(card('自分だけの結果',el('strong',`${r.correct} / ${r.total}問 正解`)));r.result.forEach((v,j)=>main.append(card(`問題 ${j+1}　${v.correct?'○':'もう一度確認'}`,el('p',data.questions[j].problem),el('p','答え：'+v.answer),el('p',v.explanation))));if(from==='interesting')main.append(button('おもしろかった！',async()=>{await api('like',{id:t.id});status.textContent='送ったよ！'}));main.append(button('一覧へ戻る',()=>from==='interesting'?interesting():received(),'primary'))},'primary')))}draw();}
function manage(){screen('manage','友達・家族の管理');const code=input('text',inviteCode(),'招待コード');code.maxLength=12;const kind=select([['friend','友達'],['family','家族']]);const output=el('div',undefined,'stack');main.append(card('友達・家族を追加',kind,button('招待コード・QRを作る',async()=>{const r=await api('invite',{kind:kind.value});output.replaceChildren(el('strong',r.code,'code'),el('p','有効期限：'+date(r.until),'muted'));const qr=await fetch('/api/minna/qr?code='+encodeURIComponent(r.code),{headers:{'X-Minna-Token':token}});if(qr.ok){if(qrURL)URL.revokeObjectURL(qrURL);qrURL=URL.createObjectURL(await qr.blob());const img=el('img');img.className='qr';img.alt='招待用QRコード';img.src=qrURL;output.append(img)}else output.append(el('p','QRを使うにはサーバーにqrcodeを追加してね。','muted'))}),output,add(el('label','相手の招待コード'),code),button('承認をお願いする',async()=>{await api('request',{code:code.value});history.replaceState(null,'',location.pathname);await refresh();manage();status.textContent='承認をお願いしたよ。'},'primary')));const requests=card('承認待ち');for(const p of state.incoming)requests.append(add(el('div',undefined,'row'),el('strong',p.from.avatar+' '+p.from.name+'（'+(p.kind==='family'?'家族':'友達')+'）'),button('承認',async()=>{await api('approve',{id:p.id});await refresh();manage()}),button('拒否',async()=>{await api('reject',{id:p.id});await refresh();manage()})));for(const p of state.outgoing)requests.append(el('p',p.to.name+'：承認待ち'));if(!state.incoming.length&&!state.outgoing.length)requests.append(el('p','承認待ちはないよ。'));main.append(requests);for(const [k,l] of [['family','家族グループ'],['friend','友達']]){const c=card(l);for(const p of state.contacts.filter(x=>x.kind===k))c.append(add(el('div',undefined,'row'),el('strong',p.avatar+' '+p.name),button('解除',async()=>{if(confirm('登録を解除する？')){await api('remove',{target:p.id});await refresh();manage()}}),button('ブロック',async()=>{if(confirm('共有を停止する？')){await api('block',{target:p.id});await refresh();manage()}},'danger')));if(c.children.length===1)c.append(el('p','まだ登録されていないよ。'));main.append(c)}const blocks=card('ブロック中');for(const p of state.blocks)blocks.append(add(el('div',undefined,'row'),el('strong',p.name),button('解除',async()=>{await api('unblock',{target:p.id});await refresh();manage()})));main.append(blocks,button('プロフィールを変更',()=>profile()),card('共有の設定',el('p','テストごとに共有相手と公開範囲を選びます。点数と教材の元写真は共有しません。','muted')));}
$('back').addEventListener('click',()=>run(async()=>{if(page==='home'||page==='register'){if(window.parent!==window)window.parent.postMessage({type:'minna-close'},location.origin);else location.href='/';return}if(page==='quiz'&&!confirm('回答を終了して戻りますか？'))return;if(page==='quiz'||page==='result'){returnPage==='interesting'?interesting():received();return}await refresh();home()}));
run(async()=>{if(!token){profile(true);return}try{await refresh()}catch(e){if(e.message==='プロフィールを登録してね。'){token='';localStorage.removeItem('minnaToken');profile(true);return}throw e}if(inviteCode())manage();else home()});
})();
