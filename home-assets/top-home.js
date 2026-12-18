// 新しいトップ画面：おうちポイント・教科ごとの花・「勉強する」ボタン。
// 表示だけを担当する。ポイントの計算・保存は home-assets/points.js（おうちポイントの台帳）。
(() => {
  const SUBJECTS = [
    { id: "japanese", name: "国語", color: "#e0565b" },
    { id: "math", name: "算数", color: "#3b7ddd" },
    { id: "science", name: "理科", color: "#ee8a1f" },
    { id: "social", name: "社会", color: "#9a62d8" },
    { id: "english", name: "英語", color: "#e2558f" }
  ];
  const points = () => window.OuchiPoints;
  // 花の段階（種・芽・葉・つぼみ・開花）。条件は設定値（points.js の rules().flower）
  const stages = () => points()?.rules().flower.stages || [{ name: "種", from: 0 }];

  // トップ画面の数字：大きな数字は利用可能ポイント、花と教科別の数字は累計獲得ポイント。
  // 開くたびに、学習記録にあってポイントが無い回を復旧する（二重には加算しない）。
  function readPoints() {
    const p = points();
    if (!p) return { total: 0, subjects: {} };
    try { p.reconcile(); } catch (error) { console.error(error); }
    const sum = p.summary();
    return { total: sum.available, subjects: sum.subjects };
  }

  function stageIndex(value) {
    let index = 0;
    stages().forEach((stage, i) => { if (value >= stage.from) index = i; });
    return index;
  }

  // 鉢植えのアイコン（シンプルな平面の図形のみ）
  function plantSvg(stage, color) {
    const leaf = (x, y, flip, size = 1) =>
      `<path d="M${x} ${y}c${flip * 7 * size} ${-1 * size} ${flip * 11 * size} ${-6 * size} ${flip * 12 * size} ${-11 * size}c${flip * -7 * size} ${-1 * size} ${flip * -12 * size} ${3 * size} ${flip * -12 * size} ${11 * size}z" fill="#4caf6a"/>`;
    const stem = top => `<path d="M32 50V${top}" stroke="#3d9a5a" stroke-width="3" stroke-linecap="round"/>`;
    let plant = "";
    if (stage === 0) plant = `<ellipse cx="32" cy="48.5" rx="4" ry="2.6" fill="#8a5a36"/>`;
    if (stage === 1) plant = stem(41) + leaf(32, 43, 1, .75) + leaf(32, 43, -1, .75);
    if (stage >= 2) plant = stem(stage === 2 ? 30 : 22) + leaf(32, 44, 1) + leaf(32, 44, -1) + leaf(32, 35, 1, .8) + leaf(32, 35, -1, .8);
    if (stage === 3) plant += `<path d="M32 12c5 3 6 9 0 13c-6-4-5-10 0-13z" fill="${color}"/><path d="M28 22c2 2 6 2 8 0l-4 4z" fill="#4caf6a"/>`;
    if (stage === 4) {
      const petals = [0, 72, 144, 216, 288].map(a =>
        `<ellipse cx="32" cy="10" rx="4.6" ry="6.4" fill="${color}" transform="rotate(${a} 32 17)"/>`).join("");
      plant += petals + `<circle cx="32" cy="17" r="4" fill="#f6c445"/>`;
    }
    return `<svg viewBox="0 0 64 72" aria-hidden="true" focusable="false">${plant}` +
      `<rect x="14" y="50" width="36" height="6" rx="2" fill="#c98a55"/><rect x="16" y="50" width="32" height="2.2" rx="1.1" fill="#7a5132"/>` +
      `<path d="M17 56h30l-3.5 14h-23z" fill="#dba06a"/></svg>`;
  }

  function render() {
    const root = document.getElementById("topHome");
    if (!root) return;
    const data = TopHome.readPoints();
    root.querySelector(".th-total-value").textContent = Number(data.total || 0).toLocaleString("ja-JP");
    root.querySelector(".th-flowers").replaceChildren(...SUBJECTS.map(subject => {
      const value = Number(data.subjects?.[subject.id] || 0);
      const stage = stageIndex(value);
      const item = document.createElement("li");
      item.className = "th-flower";
      item.dataset.subject = subject.id;
      item.dataset.stage = String(stage + 1);
      // 押すと、その教科の獲得履歴を開く
      const button = document.createElement("button");
      button.type = "button";
      button.className = "th-flower-btn";
      button.setAttribute("aria-label", `${subject.name}：${value}ポイント（${stages()[stage].name}）。獲得履歴を見る`);
      button.innerHTML = `<span class="th-plant">${plantSvg(stage, subject.color)}</span>` +
        `<span class="th-subject" aria-hidden="true">${subject.name}</span>` +
        `<span class="th-points" aria-hidden="true">${value.toLocaleString("ja-JP")}<small>pt</small></span>`;
      button.addEventListener("click", () => openHistory(subject, value));
      item.append(button);
      return item;
    }));
    // 解いている途中・結果を見ていない・作成中のときは、ボタンに「つづきから」を出す
    const resume = typeof learningStage !== "undefined" && (learningStage !== "empty" || busy);
    root.querySelector(".th-study-sub").hidden = !resume;
  }

  // 教科別の獲得履歴（日付・テスト／練習／解き直し・単元名・正解数・獲得ポイント）
  const REASONS = { test: "テスト", practice: "練習", retry: "解き直し" };
  const dayFormat = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" });
  function openHistory(subject, value) {
    const dialog = document.getElementById("pointHistory");
    if (!dialog) return;
    dialog.querySelector(".ph-title").textContent = subject.name;
    dialog.querySelector(".ph-total").textContent = `${value.toLocaleString("ja-JP")} pt`;
    const list = dialog.querySelector(".ph-list");
    // 0ptの記録は台帳には残す（二重加算防止・回数制限に使う）が、獲得履歴には表示しない
    const entries = (points()?.historyFor(subject.id) || []).filter(entry => entry.points > 0);
    list.replaceChildren(...entries.map(entry => {
      const d = entry.detail || {};
      const li = document.createElement("li");
      const when = new Date(d.studiedAt || entry.createdAt);
      const head = document.createElement("div");
      head.className = "ph-head";
      const date = document.createElement("span");
      date.className = "ph-date";
      date.textContent = Number.isFinite(when.getTime()) ? dayFormat.format(when) : "";
      const kind = document.createElement("span");
      kind.className = "ph-kind";
      kind.dataset.reason = entry.reason;
      kind.textContent = REASONS[entry.reason] || "";
      const gain = document.createElement("strong");
      gain.className = "ph-gain";
      gain.textContent = `＋${entry.points} pt`;
      head.append(date, kind, gain);
      const unit = document.createElement("p");
      unit.className = "ph-unit";
      const count = document.createElement("span");
      count.className = "ph-count";
      count.textContent = d.mode === "test" ? `${d.correct}／${d.total}問正解` : `${d.total}問`;
      unit.append((Array.isArray(d.units) && d.units.length ? d.units.join("・") : "単元未設定") + "　", count);
      li.append(head, unit);
      return li;
    }));
    dialog.querySelector(".ph-empty").hidden = entries.length > 0;
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
  }

  function study() {
    const resume = typeof learningStage !== "undefined" && (learningStage !== "empty" || busy);
    if (resume) document.getElementById("begin").click();   // 既存の「続きから解く」と同じ処理
    else showView("home");                                  // 既存のトップ（学習の選択）
  }

  function init() {
    const root = document.getElementById("topHome");
    if (!root) return;
    // ヘッダーの画像は既存のトップと同じものを使う（画像を二重に持たない）
    const brand = document.querySelector("#home .rebook-header > .icon");
    if (brand) root.querySelector(".th-brand-icon").src = brand.src;
    root.querySelector(".th-settings").addEventListener("click", () => document.getElementById("navSettings").click());
    root.querySelector(".th-study").addEventListener("click", study);
    const dialog = document.getElementById("pointHistory");
    dialog?.querySelector(".ph-close").addEventListener("click", () => dialog.close());
    dialog?.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    render();
  }

  window.TopHome = { render, readPoints, stageIndex, SUBJECTS, openHistory };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
