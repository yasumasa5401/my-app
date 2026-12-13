/* 学習結果画面の補完実装。既存 app.js の renderStudyResults API に対応。 */
(function () {
  'use strict';
  function el(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = String(value);
    return node;
  }
  function btn(label, handler, className) {
    const node = el('button', className || 'sr-btn', label);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }
  window.renderStudyResults = function renderStudyResults({container, questions, scores, onRetry, moveToQuestion}) {
    if (!(container instanceof Element)) throw new Error('結果表示先が見つかりません');
    const items = Array.isArray(questions) ? questions : [];
    const isCorrect = index => scores instanceof Map ? scores.get(index) === true : Boolean(scores && scores[index]);
    const count = items.filter((_, i) => isCorrect(i)).length;
    const root = el('section', 'study-results');
    root.setAttribute('aria-label', '今回の結果');
    root.appendChild(el('h2', 'sr-page-title', '今回の結果'));
    const hero = el('div', 'sr-hero');
    hero.append(el('div', 'sr-hero-label', 'おつかれさま！'));
    const score = el('div', 'sr-score');
    score.append(el('strong', '', count), el('span', '', ' / ' + items.length + '問 正解'));
    hero.append(score);
    hero.append(el('p', 'sr-msg', count === items.length ? '全問正解！ よくがんばったね。' : 'できたところを確認して、次につなげよう。'));
    root.append(hero);
    const section = el('section', 'sr-review');
    section.append(el('h3', '', '問題をふりかえる'));
    items.forEach((item, index) => {
      const details = el('details', 'sr-question');
      const summary = el('summary', '');
      const marker = el('span', isCorrect(index) ? 'sr-correct' : 'sr-wrong', isCorrect(index) ? '○ 正解' : '× 不正解');
      summary.append(el('span', '', '問題 ' + (index + 1)), marker);
      const content = el('div', 'sr-answer');
      content.append(el('p', 'sr-problem', item.problem || ''));
      content.append(el('p', '', '正解：' + (item.answer || '')));
      if (item.explanation) content.append(el('p', '', '解説：' + item.explanation));
      if (item.unit) content.append(el('p', 'sr-unit', '学習内容：' + item.unit));
      details.append(summary, content);
      section.append(details);
    });
    root.append(section);
    const actions = el('div', 'sr-actions');
    if (typeof onRetry === 'function') actions.append(btn('もう一度解く', onRetry, 'sr-btn sr-primary'));
    if (typeof moveToQuestion === 'function') {
      actions.append(btn('結果の先頭へ', () => {
        root.scrollIntoView({behavior: 'smooth', block: 'start'});
      }, 'sr-btn'));
    }
    root.append(actions);
    container.replaceChildren(root);
    return root;
  };
})();
