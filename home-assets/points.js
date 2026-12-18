// おうちポイント：ポイント台帳（獲得・使用の記録を追加するだけで、書き換えない）とルール。
// 試作段階のため端末内（localStorage）に保存する。本番公開前にサーバー側の管理（SQLite の point_ledger）へ移す。
// 台帳の1件は、そのままサーバーの1行にできる形にしている（id・attemptId で重複なく移せる）。
(() => {
  const LEDGER_KEY = "ouchiPointLedger";
  const RULES_KEY = "ouchiPointRules";   // 将来、保護者の設定で上書きする値（無ければ既定値）
  const HISTORY_KEY = "studyHistory";
  const SUBJECTS = ["japanese", "math", "science", "social", "english"];

  // 付与条件と花の成長条件（設定値）。数値は2026年12月19日に承認された値。
  const DEFAULT_RULES = {
    version: 1,
    timeZone: "Asia/Tokyo",
    test: { perCorrect: 1, bonus: [{ minRate: 100, points: 5 }, { minRate: 80, points: 3 }, { minRate: 60, points: 1 }] },
    practice: { perQuestion: 1 },
    retry: { ratio: 0.5, dailyLimitPerSet: 2 },
    flower: { stages: [
      { name: "種", from: 0 }, { name: "芽", from: 10 }, { name: "葉", from: 30 },
      { name: "つぼみ", from: 60 }, { name: "開花", from: 100 }
    ] }
  };

  const isObject = value => value && typeof value === "object" && !Array.isArray(value);
  const nonNegative = value => Number.isFinite(value) && value >= 0;

  // 保存された設定は、形が正しい項目だけ既定値に重ねる（壊れた設定で付与が止まらないように）
  function rules() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(RULES_KEY) || "null"); } catch { saved = null; }
    const r = structuredClone(DEFAULT_RULES);
    if (!isObject(saved)) return r;
    if (nonNegative(saved.test?.perCorrect)) r.test.perCorrect = saved.test.perCorrect;
    if (Array.isArray(saved.test?.bonus) && saved.test.bonus.every(b => nonNegative(b?.minRate) && nonNegative(b?.points))) r.test.bonus = saved.test.bonus;
    if (nonNegative(saved.practice?.perQuestion)) r.practice.perQuestion = saved.practice.perQuestion;
    if (nonNegative(saved.retry?.ratio)) r.retry.ratio = saved.retry.ratio;
    if (Number.isInteger(saved.retry?.dailyLimitPerSet) && saved.retry.dailyLimitPerSet >= 0) r.retry.dailyLimitPerSet = saved.retry.dailyLimitPerSet;
    const stages = saved.flower?.stages;
    if (Array.isArray(stages) && stages.length === 5 && stages.every((s, i) => typeof s?.name === "string" && nonNegative(s.from) && (i === 0 ? s.from === 0 : s.from > stages[i - 1].from))) r.flower.stages = stages;
    if (Number.isInteger(saved.version)) r.version = saved.version;
    return r;
  }

  // 日本時間の日付（YYYY-MM-DD）
  function localDay(iso, timeZone = DEFAULT_RULES.timeZone) {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  }

  function newAttemptId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }

  // 同じ問題セットを見分けるID（問題文・選択肢・正解から作る。並び順も含む）
  function problemSetId(questions) {
    const text = JSON.stringify((Array.isArray(questions) ? questions : []).map(q => [
      String(q?.problem || "").normalize("NFKC").trim(),
      (Array.isArray(q?.choices) ? q.choices : []).map(c => String(c).normalize("NFKC").trim()),
      String(q?.answer || "").normalize("NFKC").trim()
    ]));
    // FNV-1a（32bit）を2通りの初期値で計算して64bit相当にする
    const fnv = seed => {
      let h = seed >>> 0;
      for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      return h.toString(16).padStart(8, "0");
    };
    return "ps-" + fnv(2166136261) + fnv(0x9e3779b9);
  }

  function readLedger() {
    try {
      const list = JSON.parse(localStorage.getItem(LEDGER_KEY) || "[]");
      return Array.isArray(list) ? list.filter(e => isObject(e) && typeof e.id === "string" && Number.isFinite(e.points)) : [];
    } catch { return []; }
  }

  function readHistory() {
    try {
      const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  // 1回分の学習記録から、付与するポイントを計算する（台帳には書かない）
  function calculate(record, ledger = readLedger(), r = rules()) {
    const total = Math.max(0, Math.floor(Number(record.total) || 0));
    const correct = Math.min(total, Math.max(0, Math.floor(Number(record.correct) || 0)));
    const rate = total ? Math.round(correct / total * 100) : 0;
    const kind = record.mode === "test" ? "test" : "practice";
    let base = 0;
    if (kind === "test") {
      const bonus = [...r.test.bonus].sort((a, b) => b.minRate - a.minRate).find(b => rate >= b.minRate);
      base = correct * r.test.perCorrect + (total && bonus ? bonus.points : 0);
    } else {
      base = total * r.practice.perQuestion;
    }
    const retry = record.attemptType === "retry";
    let points = base, capped = false;
    if (retry) {
      // 同じ問題セットの解き直しでポイントが付いた回数（日本時間の同じ日）
      const day = localDay(record.date, r.timeZone);
      const used = ledger.filter(e => e.type === "earn" && e.reason === "retry" && e.points > 0 &&
        e.detail?.problemSetId === record.problemSetId && localDay(e.detail?.studiedAt, r.timeZone) === day).length;
      capped = used >= r.retry.dailyLimitPerSet;
      points = capped ? 0 : Math.ceil(base * r.retry.ratio);
    }
    return { points, reason: retry ? "retry" : kind, kind, rate, correct, total, capped };
  }

  // 学習記録を保存したあとに呼ぶ。同じ attemptId は二度と加算しない。
  function award(record) {
    const subject = record?.subject;
    if (!SUBJECTS.includes(subject)) return { points: 0, skipped: "subject" };
    if (typeof record.attemptId !== "string" || !record.attemptId) return { points: 0, skipped: "attempt" };
    const ledger = readLedger();
    const existing = ledger.find(e => e.attemptId === record.attemptId);
    if (existing) return { points: existing.points, entry: existing, duplicate: true, saved: true };
    const r = rules();
    const result = calculate(record, ledger, r);
    const units = [...new Set((Array.isArray(record.units) ? record.units : []).map(u => u?.name).filter(Boolean))].slice(0, 6);
    const entry = {
      id: newAttemptId(),
      learner: "local",
      subject,
      type: "earn",
      reason: result.reason,
      points: result.points,
      attemptId: record.attemptId,
      detail: {
        mode: result.kind, correct: result.correct, total: result.total, rate: result.rate,
        units, problemSetId: record.problemSetId || "", studiedAt: record.date, ...(result.capped ? { capped: true } : {})
      },
      ruleVersion: r.version,
      createdAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(LEDGER_KEY, JSON.stringify([...ledger, entry]));
      return { points: entry.points, entry, saved: true };
    } catch (error) {
      // 保存できなかった分は、次に開いたとき reconcile() で学習記録から復旧する
      console.error("おうちポイントを保存できませんでした", error);
      return { points: entry.points, entry, saved: false };
    }
  }

  // 学習記録は保存できたのにポイントが無い回を、記録の日時順に追加する（attemptId で重複しない）
  function reconcile() {
    const ledger = readLedger();
    const have = new Set(ledger.map(e => e.attemptId));
    const missing = readHistory()
      .filter(rec => rec && typeof rec.attemptId === "string" && rec.attemptId && !have.has(rec.attemptId) && SUBJECTS.includes(rec.subject))
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    let added = 0;
    for (const rec of missing) { if (award(rec).saved) added++; else break; }
    return added;
  }

  function stageIndex(points, r = rules()) {
    let index = 0;
    r.flower.stages.forEach((stage, i) => { if (points >= stage.from) index = i; });
    return index;
  }

  // トップ画面用：利用可能ポイント（獲得−使用）と、教科ごとの累計獲得ポイント
  function summary() {
    const ledger = readLedger();
    const subjects = Object.fromEntries(SUBJECTS.map(s => [s, 0]));
    let earned = 0, spent = 0;
    for (const e of ledger) {
      if (e.type === "earn") { earned += e.points; if (e.subject in subjects) subjects[e.subject] += e.points; }
      if (e.type === "spend") spent += e.points;
    }
    return { available: Math.max(0, earned - spent), cumulative: earned, subjects };
  }

  function historyFor(subject) {
    return readLedger()
      .filter(e => e.type === "earn" && e.subject === subject)
      .sort((a, b) => Date.parse(b.detail?.studiedAt || b.createdAt) - Date.parse(a.detail?.studiedAt || a.createdAt));
  }

  window.OuchiPoints = { SUBJECTS, DEFAULT_RULES, rules, localDay, newAttemptId, problemSetId, calculate, award, reconcile, stageIndex, summary, historyFor, readLedger };
})();
