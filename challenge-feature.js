/* 追加機能: 今日のチャレンジ。既存のホーム・じゃんけんを変更しない。 */
(()=>{
 'use strict';
 const WRONG='manabi.wrongUnits.v1', RESULTS='manabi.challengeResults.v1';
 const get=(key)=>{try{const v=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(v)?v:[]}catch{return []}};
 const put=(key,items)=>{localStorage.setItem(key,JSON.stringify(items));};
 const day=ts=>{const d=new Date(ts);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // 既存アプリの採点確定処理で、間違えた時に呼ぶ。
 window.studyChallengeRecordWrong = function({subject,unit,learningContent,question,correctAnswer,explanation,studentId='local',timestamp=Date.now()}={}){
  if(!subject || !(unit||learningContent)) return false;
  const all=get(WRONG);all.push({id:crypto.randomUUID?.()||String(Date.now()+Math.random()),studentId,subject:String(subject),unit:String(unit||learningContent),learningContent:String(learningContent||unit),question:String(question||''),correctAnswer:String(correctAnswer||''),explanation:String(explanation||''),timestamp:new Date(timestamp).toISOString()});put(WRONG,all);return true;
 };
 window.studyChallengeGetResults=()=>get(RESULTS);
 window.studyChallengeGetWrongUnits=()=>get(WRONG);
 const entry=document.getElementById('challengeEntry');
 const overlay=document.getElementById('miniGameOverlay'),frame=document.getElementById('miniGameFrame'),heading=document.getElementById('miniGameTitle');
 if(!entry||!overlay||!frame)return;
 const go=entry.querySelector('.go');if(go)go.textContent='1問 ▶';
 entry.setAttribute('aria-label','今日のチャレンジ：前日までの苦手な単元から新しい1問');
 const sub=entry.querySelector('.sub');if(sub)sub.textContent='前日までの苦手な学習内容から、新しい1問に挑戦！';
 const mount=(body)=>{
  frame.onload=null;
  frame.srcdoc=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#223750;font-family:system-ui,-apple-system,sans-serif;line-height:1.65;padding:24px 17px}h1{font-size:24px;margin:8px 0 4px}p{margin:10px 0}.muted{color:#667689;font-size:13px}.card{padding:22px 17px;background:#f9fbff;border:1px solid #d8e7f5;margin:16px 0}.btn{display:block;width:100%;min-height:50px;text-align:left;background:white;color:#233c58;border:1px solid #cbdce9;margin:9px 0;padding:12px;font-size:16px;cursor:pointer}.primary{background:#ed7195;color:white;border:0;text-align:center;font-weight:800}.good{color:#16834d}.bad{color:#b54b67}.btn:disabled{opacity:.58}</style><body>${body}</body></html>`;
 };
 const display=(html)=>{heading.textContent='今日のチャレンジ！';overlay.classList.add('is-open');document.body.style.overflow='hidden';mount(html)};
 const close=()=>document.getElementById('miniGameClose')?.click();
 const save=(record)=>{const list=get(RESULTS);list.push(record);put(RESULTS,list);window.dispatchEvent(new CustomEvent('study-challenge-recorded',{detail:record}))};
 const choose=()=>{
  const today=day(Date.now());
  const candidates=get(WRONG).filter(x=>x&&x.subject&&x.unit&&x.timestamp&&day(x.timestamp)<today);
  // 複数の誤答がある同一学習内容は重複抽選しない。
  const byUnit=new Map();for(const x of candidates)byUnit.set(`${x.studentId||'local'}|${x.subject}|${x.unit}`,x);
  const arr=[...byUnit.values()];return arr.length?arr[Math.floor(Math.random()*arr.length)]:null;
 };
 const normalize=(raw)=>{
  let a=raw?.questions||raw?.data?.questions||raw?.result?.questions||raw?.question;
  if(!Array.isArray(a))a=a?[a]:[];if(!a.length)return null;
  const q=a[0],options=q.options||q.choices||q.answers;
  if(!Array.isArray(options)||options.length<2)return null;
  const opts=options.map(x=>typeof x==='string'?x:(x.text||x.label||String(x)));
  let idx=q.correctIndex??q.correct_index??q.correct??q.answerIndex;
  if(typeof idx==='string'&&/^\d+$/.test(idx))idx=Number(idx);
  if(!Number.isInteger(idx)){
   const answer=q.answer||q.correctAnswer||q.correct_answer;
   idx=opts.findIndex(s=>s===answer);
  }
  if(idx<0||idx>=opts.length)return null;
  return {q:String(q.question||q.q||q.text||''),options:opts,correct:idx,explain:String(q.explanation||q.explain||'')};
 };
 async function start(){
  const unit=choose();
  if(!unit){display(`<h1>🐰 今日のチャレンジ！</h1><div class="card">前日までの不正解の学習内容が、まだありません。<p class="muted">通常の問題で間違えた学習内容が保存されると、翌日からここに新しい問題が出ます。</p></div><button class="btn primary" id="done">ホームにもどる</button>`);frame.onload=()=>frame.contentDocument.getElementById('done')?.addEventListener('click',close);return;}
  display(`<h1>🐰 今日のチャレンジ！</h1><p>${esc(unit.subject)} ／ ${esc(unit.learningContent)}</p><div class="card">新しい問題を作成しています…</div>`);
  const prompt=`今日のチャレンジ専用。前日までに不正解だった学習内容「${unit.learningContent}」の理解を確かめる、新しい日本語の4択問題を1問だけ作成してください。前に出た問題「${unit.question||'なし'}」と同じ文面は使わないでください。正解1つと短い説明を含めてください。`;
  try{
   const res=await fetch('/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subject:unit.subject,hobby:prompt,images:[],questionCount:1,count:1,challenge:true,learningContent:unit.learningContent})});
   if(!res.ok)throw new Error(`問題生成API: ${res.status}`);
   const q=normalize(await res.json());if(!q||!q.q)throw new Error('1問の選択式データを取得できませんでした');
   const body=`<p class="muted">${esc(unit.subject)} ／ ${esc(unit.learningContent)}</p><h1>きょうの1問</h1><div class="card"><strong>${esc(q.q)}</strong></div><div id="choices">${q.options.map((x,i)=>`<button class="btn" data-choice="${i}">${i+1}. ${esc(x)}</button>`).join('')}</div><div id="answer" aria-live="polite"></div><button class="btn primary" id="done" style="display:none">ホームにもどる</button>`;
   mount(body);
   frame.onload=()=>{
    const doc=frame.contentDocument; if(!doc)return;
    const buttons=[...doc.querySelectorAll('[data-choice]')];
    buttons.forEach(b=>b.addEventListener('click',()=>{
     buttons.forEach(el=>el.disabled=true);
     const chosen=Number(b.dataset.choice),correct=chosen===q.correct;
     const record={id:crypto.randomUUID?.()||String(Date.now()+Math.random()),date:new Date().toISOString(),subject:unit.subject,unit:unit.unit,learningContent:unit.learningContent,sourceWrongId:unit.id,question:q.q,options:q.options,selectedAnswer:q.options[chosen],correctAnswer:q.options[q.correct],isCorrect:correct,explanation:q.explain};
     try{save(record);doc.getElementById('answer').innerHTML=`<p class="${correct?'good':'bad'}">${correct?'🎉 正解！':'🌱 おしい！ 正解は '+esc(q.options[q.correct])}</p><p>${esc(q.explain)}</p><p class="muted">チャレンジの記録を保存しました。</p>`}catch(e){doc.getElementById('answer').textContent='結果を保存できませんでした。ブラウザの保存設定を確認してください。'}
     doc.getElementById('done').style.display='block';
    }));
    doc.getElementById('done')?.addEventListener('click',close);
   };
  }catch(err){mount(`<h1>問題を作れませんでした</h1><div class="card">${esc(unit.learningContent)}の新しい問題を生成できませんでした。<p class="muted">${esc(err.message)}。サーバーの /generate が画像なし・1問生成に対応しているか確認してください。</p></div><button class="btn primary" id="done">ホームにもどる</button>`);frame.onload=()=>frame.contentDocument.getElementById('done')?.addEventListener('click',close)}
 }
 // 既存のデモ用クリック処理より先に割り込む。じゃんけんには触れない。
 entry.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();start()},true);
})();
