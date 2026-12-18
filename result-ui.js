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
  window.renderStudyResults = function renderStudyResults({container, questions, scores, answers, info, onRetry, onHome, moveToQuestion}) {
    if (!(container instanceof Element)) throw new Error('結果表示先が見つかりません');
    const items = Array.isArray(questions) ? questions : [];
    const isCorrect = index => scores instanceof Map ? scores.get(index) === true : Boolean(scores && scores[index]);
    const answerOf = index => answers instanceof Map ? answers.get(index) || '' : '';
    const count = items.filter((_, i) => isCorrect(i)).length;
    const rate = items.length ? Math.round(count / items.length * 100) : 0;
    const root = el('section', 'study-results');
    root.setAttribute('aria-label', '今回の結果');
    root.appendChild(el('h2', 'sr-page-title', '今回の結果'));
    const meta = [info?.subject, info?.difficulty, info?.mode].filter(Boolean).join('・');
    if (meta) root.appendChild(el('p', 'sr-meta', meta));

    // 点数・正解数・不正解数・正解率
    const hero = el('div', 'sr-hero');
    hero.append(el('div', 'sr-hero-label', 'おつかれさま！'));
    const score = el('div', 'sr-score');
    score.append(el('strong', '', rate), el('span', '', ' 点'));
    hero.append(score);
    const stats = el('dl', 'sr-stats');
    [['正解', count + '問'], ['不正解', (items.length - count) + '問'], ['正解率', rate + '%']].forEach(([label, value]) => {
      const box = el('div', '');
      box.append(el('dt', '', label), el('dd', '', value));
      stats.append(box);
    });
    hero.append(stats);
    hero.append(el('p', 'sr-msg', count === items.length ? '全問正解！ よくがんばったね。' : 'できたところを確認して、次につなげよう。'));
    root.append(hero);

    // 単元ごとの結果
    const units = [];
    items.forEach((item, index) => {
      const name = item.unit || '単元未設定';
      let unit = units.find(u => u.name === name);
      if (!unit) units.push(unit = { name, total: 0, correct: 0 });
      unit.total++;
      if (isCorrect(index)) unit.correct++;
    });
    const unitSection = el('section', 'sr-units');
    unitSection.append(el('h3', '', '単元ごとの結果'));
    const unitList = el('ul', 'sr-unit-list');
    units.forEach(u => {
      const li = el('li', '');
      li.append(el('span', 'sr-unit-name', u.name), el('span', 'sr-unit-score', `${u.correct} / ${u.total}問（${Math.round(u.correct / u.total * 100)}%）`));
      unitList.append(li);
    });
    unitSection.append(unitList);
    root.append(unitSection);

    // 問題ごとの解答・解説
    const section = el('section', 'sr-review');
    section.append(el('h3', '', '問題ごとの答えと解説'));
    items.forEach((item, index) => {
      const details = el('details', 'sr-question');
      const summary = el('summary', '');
      const marker = el('span', isCorrect(index) ? 'sr-correct' : 'sr-wrong', isCorrect(index) ? '○ 正解' : '× 不正解');
      summary.append(el('span', '', '問題 ' + (index + 1)), marker);
      const content = el('div', 'sr-answer');
      content.append(el('p', 'sr-problem', item.problem || ''));
      content.append(el('p', '', 'あなたの答え：' + (answerOf(index) || '（未回答）')));
      content.append(el('p', '', '正解：' + (item.answer || '')));
      if (item.explanation) content.append(el('p', '', '解説：' + item.explanation));
      if (item.unit) content.append(el('p', 'sr-unit', '学習内容：' + item.unit));
      details.append(summary, content);
      section.append(details);
    });
    root.append(section);

    const actions = el('div', 'sr-actions');
    if (typeof onRetry === 'function') actions.append(btn('もう一度とく', onRetry, 'sr-btn sr-primary'));
    if (typeof onHome === 'function') actions.append(btn('トップ画面へ戻る', onHome, 'sr-btn'));
    root.append(actions);
    container.replaceChildren(root);
    return root;
  };
})();
