/* 結果画面。教材の文字は textContent で描画する。 */
window.renderStudyResults = function ({ container, questions, scores, onRetry, moveToQuestion }) {
  function make(tag, cls, text) { const e=document.createElement(tag); if(cls)e.className=cls; if(text!==undefined)e.textContent=text; return e; }
  const root=make('section','study-results');root.setAttribute('aria-label','今回の結果');
  const title=make('h2','sr-page-title','今回の結果');root.append(title);
  const main=make('div','cr-main');root.append(main);
  const hero=make('div','cr-hero');
  const bunny=make('div','cr-bunny');bunny.setAttribute('role','img');bunny.setAttribute('aria-label','手を上げて喜ぶピンクのウサギ');
  bunny.innerHTML='<div class="cr-mascot cr-cheer" aria-hidden="true"><div class="cr-arm cr-arm-left"></div><div class="cr-arm cr-arm-right"></div><div class="cr-body"></div><div class="cr-face">•ᴗ•</div><div class="cr-foot cr-foot-left"></div><div class="cr-foot cr-foot-right"></div></div><div class="cr-sticker" aria-hidden="true">🥕</div>';
  hero.append(bunny,make('h3','sr-challenge',questions.length+'問にチャレンジできた！'));main.append(hero);
  const correct=questions.reduce((n,_,i)=>n+(scores.get(i)===true?1:0),0);
  const score=make('div','cr-score');
  for(const [label,value,unit] of [['正解した数',correct,'／'+questions.length+'問'],['正解率',Math.round(correct/questions.length*100),'％']]){
    const box=make('div');box.append(make('span','cr-label',label));const number=make('span','cr-number',String(value));number.append(make('small','',unit));box.append(number);score.append(box);
  }
  main.append(score);
  function button(cls,text,action){const b=make('button',cls,text);b.type='button';b.onclick=action;return b;}
  const review=make('section','sr-review');review.hidden=true;review.setAttribute('aria-label','答えと解説');
  const explain=button('cr-primary','答えと解説を見る',()=>{review.hidden=!review.hidden;explain.setAttribute('aria-expanded',String(!review.hidden));explain.textContent=review.hidden?'答えと解説を見る':'答えと解説を閉じる';});explain.setAttribute('aria-expanded','false');
  main.append(explain,button('cr-secondary','もう一度解く',onRetry));
  questions.forEach((q,i)=>{const card=make('article','sr-review-item');card.append(make('h4','', '問題 '+(i+1)),make('p','',q.problem));if(q.diagram){const diagram=createDiagram(q.diagram);if(diagram)card.append(diagram);}if(q.type==='choice')card.append(make('p','',q.choices.join(' ／ ')));card.append(make('p','', '答え：'+q.answer),make('p','', '解説：'+q.explanation));review.append(card);});main.append(review);
  const learning=make('section','cr-learning');learning.append(make('h3','','学習の結果'));
  const units=new Map();questions.forEach((q,i)=>{const name=q.unit||'学習内容';const stat=units.get(name)||{total:0,correct:0};stat.total++;if(scores.get(i)===true)stat.correct++;units.set(name,stat);});
  units.forEach((stat,name)=>{const row=make('div','cr-row');row.append(make('span','',name),make('span','',stat.correct+'／'+stat.total+'問正解 · '+Math.round(stat.correct/stat.total*100)+'％'));learning.append(row);});main.append(learning);
  container.replaceChildren(root);moveToQuestion();
};
