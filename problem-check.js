"use strict";
// 育つテスト（フェーズ2-2a）：問題の品質をプログラムで確認する。AIは使わない（費用はかからない）。
// ・結果は 合格（pass）／不合格（fail）／注意（warn）／未確認（unverified：人の確認が必要）／対象外（na）。
// ・不合格が1つでもあれば「修正必要」の候補。合格だけでは「利用可能」にしない（人の最終承認が必要）。
// ・ルールを変えたら RULE_VERSION を上げる。記録にはルールのバージョンを残す。
const RULE_VERSION = "math-2026-12-20.1";
const ITEMS = ["problem_text", "answer", "explanation", "unit_match", "grade_match", "rights_privacy", "diagram"];

// 将来の自動承認：厳しい条件（全項目が合格で、未確認が1つもない）を満たすものだけを候補にする。現段階では無効。
const AUTO_APPROVAL = { enabled: false };

// 「m²」「㎡」は文字の正規化（NFKC）で「m2」になるので、正規化の後で「㎡」にそろえる（cm²→c㎡、km²→k㎡）。
const norm = value => String(value ?? "").replace(/²/g, "\u0001").replace(/³/g, "\u0002").normalize("NFKC")
  .replace(/m[\u00012](?![0-9])/g, "㎡").replace(/m[\u00023](?![0-9])/g, "㎥").replace(/[\u0001\u0002]/g, "").replace(/\s+/g, " ").trim();

// 四則計算だけを読む小さな計算機（式として読めなければ null）。
function evaluate(expr) {
  const s = expr.replace(/\s+/g, "").replace(/[×*]/g, "*").replace(/[÷/]/g, "/").replace(/[−]/g, "-");
  if (!/^[0-9.()+\-*/]+$/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];
  function num() {
    if (peek() === "(") { i++; const v = add(); if (s[i++] !== ")") throw 0; return v; }
    const m = /^[0-9]+(\.[0-9]+)?/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return Number(m[0]);
  }
  function mul() { let v = num(); while (peek() === "*" || peek() === "/") { const op = s[i++]; const r = num(); v = op === "*" ? v * r : v / r; } return v; }
  function add() { let v = mul(); while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = mul(); v = op === "+" ? v + r : v - r; } return v; }
  try { const v = add(); return i === s.length && Number.isFinite(v) ? v : null; } catch { return null; }
}
const same = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

// 「8×8=64」「8m×8m=64m²」のような式を取り出して計算し直す。演算記号のない「1m=100cm」などは対象にしない。
// 式の中で数のすぐ後ろにある単位（m・cm・㎡ など）は外して計算する。
const UNIT_IN_EXPR = /([0-9])\s*(k㎡|c㎡|㎡|c㎥|㎥|km|cm|mm|m|kg|g|kL|dL|mL|L)(?=\s*[+\-−×÷*/=)])/g;
function equations(textValue) {
  const found = [];
  for (const m of norm(textValue).replace(UNIT_IN_EXPR, "$1").matchAll(/((?:[0-9.]+|[()+\-−×÷*/ ])+)=\s*([0-9]+(?:\.[0-9]+)?)/g)) {
    const left = m[1].trim().replace(/^[)+\-−×÷*/ ]+/, "");
    if (!/[0-9][^0-9.]*[+\-−×÷*/][^0-9]*[0-9]/.test(left)) continue;
    const value = evaluate(left);
    if (value === null) continue;
    found.push({ expr: left, stated: Number(m[2]), value, ok: same(value, Number(m[2])) });
  }
  return found;
}

const numbersIn = textValue => (norm(textValue).match(/[0-9]+(?:\.[0-9]+)?/g) || []).map(Number);
const UNIT_WORDS = ["k㎡", "km", "㎡", "c㎡", "㎥", "c㎥", "cm", "mm", "m", "kL", "dL", "mL", "L", "kg", "g", "t", "円", "こ", "個", "本", "人", "まい", "枚", "さつ", "冊", "ひき", "匹", "分", "秒", "時間", "度", "倍", "回", "日", "週間", "か月", "年"];
// 問題文が求めている単位（「何㎡ですか」「㎡をつけて答え」）。
function askedUnit(problem) {
  const p = norm(problem);
  const attach = /([^\s0-9、。]{1,3})をつけて答え/.exec(p);
  const words = [...UNIT_WORDS].sort((a, b) => b.length - a.length);
  if (attach) { const w = words.find(u => attach[1].endsWith(u)); if (w) return w; }
  const what = /何((?:k|c)?㎡|c?㎥|[a-zA-Z]+|円|こ|個|本|人|まい|枚|さつ|冊|ひき|匹|分|秒|時間|度|倍|回|日|週間|か月|年)/.exec(p);
  return what ? what[1] : null;
}
const unitOfAnswer = answer => { const m = /^[0-9]+(?:\.[0-9]+)?\s*(.*)$/.exec(norm(answer)); return m ? m[1].trim() : null; };

// 単元名やキーワードを調べる前に、別の意味の言葉の一部になっている文字を隠す（文字列の部分一致だけで判定しない）。
// 例：「四角形」「三角形」「多角形」「角柱」「対角線」の「角」は角の大きさの単元ではない。「高さ」「深さ」の「かさ」はかさ（容量）ではない。
const COMPOUND_WORDS = /[三四五六七八九十多]?角(?:形|柱|すい|錐)|[三四五六七八九十多]角|対角線|[高深]さ|[たふ]かさ/g;
const maskCompounds = value => norm(value).replace(COMPOUND_WORDS, m => "■".repeat(m.length));

// 単元名ごとのキーワード（参考の確認）。単元名がどれにも当てはまらなければ「未確認」。
// 3番目が true の単元（量と単位）は言葉が決まっているので、見つからなければ不合格。計算の単元は言い回しが多いので「注意」にとどめる。
const UNIT_KEYWORDS = [
  [/面積/, /面積|平方|広さ|広い|㎡|アール|ヘクタール|[0-9]ha/, true],
  [/体積|容積/, /体積|容積|立方|㎥|リットル|[0-9](k|d|m)?L/, true],
  [/長さ/, /長さ|[0-9](k|c|m)?m(?![²㎡])|メートル|キロ/, true],
  [/重さ/, /重さ|[0-9](k)?g|グラム|[0-9]t/, true],
  [/かさ/, /かさ|リットル|[0-9](d|m)?L/, true],
  [/時刻|時間/, /時|分|秒/, true],
  [/角/, /角|[0-9]度|角度|分度器/, true],
  [/分数/, /[0-9]+\/[0-9]+|分の/],
  [/小数/, /[0-9]+\.[0-9]+/],
  [/たし算/, /\+|たす|たし|あわせ|合わせ|ぜんぶで|全部で|ふえ|増え|もらう|もらい|くると|来ると|みんなで/],
  [/ひき算/, /-|−|ひく|ひき|のこり|残り|ちがい|違い|少な/],
  [/かけ算/, /×|かけ|ずつ|倍/],
  [/わり算/, /÷|わる|わり|分け|ずつ|等分/]
];

const result = (item, value, note = "") => ({ item, result: value, note });

// 1問を確認する。problem：{ subject, format, unit, gradeStatus, shareReasons, body }
function checkProblem({ subject, format, unit, gradeStatus, shareReasons = [], body }) {
  const b = body || {};
  const problem = norm(b.problem), answer = norm(b.answer), explanation = norm(b.explanation);
  const choices = (b.choices || []).map(norm);
  const math = subject === "math";
  const out = [];

  // 問題文：形の確認（空・途中で切れている・かっこの不一致・選択肢の数）。意味は人が確認する。
  const shape = [];
  if (!problem) shape.push("問題文が空");
  if (problem && !/[。?？か」)]$/.test(problem)) shape.push("問題文が途中で終わっている可能性");
  for (const [o, c] of [["(", ")"], ["「", "」"]]) if (problem.split(o).length !== problem.split(c).length) shape.push(`「${o}${c}」の数が合わない`);
  if (format === "choice" && choices.length < 2) shape.push("選択肢が2つ未満");
  out.push(shape.length ? result("problem_text", "fail", shape.join("・")) : result("problem_text", "unverified", "形に問題なし。内容は人の確認が必要"));

  // 正解
  const answerNotes = [];
  let answerFail = false, answerProved = false;
  if (!answer) { answerFail = true; answerNotes.push("正解が空"); }
  if (format === "choice") {
    if (!choices.includes(answer)) { answerFail = true; answerNotes.push("正解が選択肢にない"); }
    if (new Set(choices).size !== choices.length) { answerFail = true; answerNotes.push("同じ選択肢がある"); }
  }
  const eqs = math ? [...equations(b.explanation), ...equations(b.problem)] : [];
  if (math && answer) {
    const asked = askedUnit(b.problem);
    const answerUnit = unitOfAnswer(b.answer);
    if (/数だけで答え/.test(problem) && answerUnit) { answerFail = true; answerNotes.push("数だけで答える問題なのに正解に単位がある"); }
    // 単位のない数（「21」）は、聞き方の単位を省いた答えとして認める。違う単位が付いているときだけ不合格。
    else if (asked && answerUnit && answerUnit !== asked && !/数だけで/.test(problem)) {
      answerFail = true; answerNotes.push(`問題は「${asked}」で聞いているが、正解の単位は「${answerUnit || "なし"}」`);
    }
    const n = numbersIn(b.answer);
    if (n.length === 1 && eqs.some(e => e.ok && same(e.value, n[0]))) { answerProved = true; answerNotes.push(`正解の数（${n[0]}）を式で確認`); }
  }
  out.push(result("answer", answerFail ? "fail" : answerProved ? "pass" : "unverified",
    answerNotes.join("・") || (math ? "式で確かめられないため人の確認が必要" : "算数以外は人の確認が必要")));

  // 解説：中の式を計算し直す。文章の意味は人が確認する。
  if (!explanation) out.push(result("explanation", "fail", "解説が空"));
  else {
    const wrong = equations(b.explanation).filter(e => !e.ok);
    const all = equations(b.explanation);
    if (wrong.length) out.push(result("explanation", "fail", "計算が合わない式：" + wrong.map(e => `${e.expr}=${e.stated}（正しくは${e.value}）`).join("、")));
    else out.push(result("explanation", "unverified", (all.length ? `式${all.length}個は正しい。` : "") + "文章の内容は人の確認が必要"));
  }

  // 単元との一致（キーワードによる参考の確認）
  const rule = math ? UNIT_KEYWORDS.find(([name]) => name.test(maskCompounds(unit))) : null;
  if (!rule) out.push(result("unit_match", "unverified", math ? "この単元のキーワードが未登録" : "算数以外は人の確認が必要"));
  else {
    const all = maskCompounds([problem, ...choices, answer, explanation].join(" "));
    out.push(rule[1].test(all) ? result("unit_match", "pass", "単元のキーワードあり（参考）")
      : result("unit_match", rule[2] ? "fail" : "warn", `単元「${unit}」に関係する言葉が問題・正解・解説にない`));
  }

  // 学年との一致：教材の対象学年が確認済みのときだけ合格。
  out.push(gradeStatus === "confirmed" ? result("grade_match", "pass", "学年は確認済み")
    : result("grade_match", "unverified", gradeStatus === "unconfirmed" ? "利用者の学年だけで、教材の対象学年は未確認" : "学年が未登録"));

  // 個人情報・著作権（保存時の自動確認の結果を使う。個人情報を含む問題は保存していない）
  const materialBound = shareReasons.filter(r => ["material", "long_text", "japanese"].includes(r));
  const people = shareReasons.filter(r => ["person", "school"].includes(r));
  out.push(materialBound.length ? result("rights_privacy", "fail", "教材固有の内容に依存：" + materialBound.join("・"))
    : people.length ? result("rights_privacy", "unverified", "人名・学校などを含む：" + people.join("・"))
    : result("rights_privacy", "pass", "個人情報・教材の本文への依存は見つからない"));

  // 図と問題文
  const d = b.diagram;
  const hasDiagram = Boolean(d && ((d.lines || []).length || (d.circles || []).length || (d.labels || []).length));
  if (!hasDiagram) {
    out.push(/(上|下|左|右|次|この)の?(図|表|絵|グラフ)|図は|図の/.test(problem)
      ? result("diagram", "fail", "問題文が図を参照しているが図がない") : result("diagram", "na"));
  } else {
    const inProblem = numbersIn(b.problem);
    const labelNumbers = (d.labels || []).flatMap(l => numbersIn(l.text));
    const missing = labelNumbers.filter(n => !inProblem.some(m => same(m, n)));
    const notes = [];
    if (missing.length) notes.push("図の数が問題文にない：" + missing.join("、"));
    const ratio = rectangleRatio(d);
    if (ratio && !missing.length) notes.push(ratio);
    out.push(missing.length ? result("diagram", "fail", notes.join("・"))
      : ratio && ratio.startsWith("注意") ? result("diagram", "warn", ratio)
      : result("diagram", "pass", "図の数と問題文が一致" + (ratio ? "・" + ratio : "")));
  }
  return out;
}

// 長方形の図：辺の長さの比が、辺に書いた数の比とおおむね合っているか（図は正確な縮尺でないこともあるので注意にとどめる）。
function rectangleRatio(d) {
  const lines = d.lines || [];
  if (lines.length !== 4) return null;
  const xs = lines.flatMap(l => [l.x1, l.x2]), ys = lines.flatMap(l => [l.y1, l.y2]);
  if (!lines.every(l => l.x1 === l.x2 || l.y1 === l.y2)) return null;
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const w = right - left, h = bottom - top;
  if (!w || !h) return null;
  const labels = (d.labels || []).map(l => ({ ...l, n: numbersIn(l.text)[0] })).filter(l => l.n);
  const horizontal = labels.find(l => (l.y < top || l.y > bottom) && l.x > left && l.x < right);
  const vertical = labels.find(l => (l.x < left || l.x > right) && l.y > top && l.y < bottom);
  if (!horizontal || !vertical) return null;
  const drawn = w / h, stated = horizontal.n / vertical.n;
  return Math.abs(drawn / stated - 1) <= 0.25 ? "縦横の比も合っている" : `注意：図の縦横の比（${drawn.toFixed(2)}）が数の比（${stated.toFixed(2)}）と違う`;
}

// 結果のまとめ：不合格の項目、人の確認が必要な項目、将来の自動承認の候補か。
function summarize(results) {
  const failed = results.filter(r => r.result === "fail").map(r => r.item);
  const open = results.filter(r => ["unverified", "warn"].includes(r.result)).map(r => r.item);
  return { failed, open, autoApprovalCandidate: !failed.length && !open.length };
}

module.exports = { RULE_VERSION, ITEMS, AUTO_APPROVAL, checkProblem, summarize, equations, evaluate, askedUnit, norm, maskCompounds };
