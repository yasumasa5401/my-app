"use strict";
// 数字変更で作った問題の検証（フェーズ2-3a）。AIは使わない。
// ・生成処理（problem-template.js）は読み込まない。生成時の数字も使わない。
//   できあがった問題文と選択肢から数字を読み取り、答えを計算し直して、正解・選択肢・別解・解説・図がすべて合っているかを確かめる。
// ・答えの単位は問題の内容で決める：面積を求める問題はm²、長さを求める問題はm、個数を求める問題は「こ・個」または数だけ、
//   比べる問題や式を選ぶ問題は選択肢のとおり。すべての問題にm²を求めることはしない。
// ・既存の品質確認（problem-check.js）でも不合格がないことを確かめる。
// ・1つでも通らない項目があれば、その問題は配信しない。
const quality = require("./problem-check");

const CHECKER_VERSION = "template-check-2026-12-20.1";
// この検証が認める範囲（基本レベル）：辺は1〜12m（1辺1mの単位の正方形を含む）、面積は100m²以下、割り算は九九の範囲。
const HARD = { side: 12, area: 100, kuku: 9 };
// 図を描いてよい範囲（横360×縦280の描画領域のうち、余白を除いた部分）。図の縦横の比のずれは2%まで。
const CANVAS = { x: [25, 335], y: [25, 245] };
const RATIO_TOLERANCE = 0.02;

const n = quality.norm;
// 画面（app.js）の答えのそろえ方と同じ：NFKC・前後の空白・空白を除き、小文字にする。m²・㎡・m2 は同じ答えになる。
const appKey = value => String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, "").toLowerCase();
const num = s => Number(s);
const mul = (a, b) => "mul:" + (a < b ? `${a}x${b}` : `${b}x${a}`);

// 選択肢を読む：「1辺が4mの正方形」「たて3m、よこ5mの長方形」の面積、「6㎡」「6m」の数と単位、「6×4」のような式の値。
function readChoice(choice) {
  const c = n(choice);
  let m = /^1辺が([0-9]+)mの正方形$/.exec(c);
  if (m) return { shape: "square", area: num(m[1]) * num(m[1]), sides: [num(m[1])], calc: [mul(num(m[1]), num(m[1]))] };
  m = /^たて([0-9]+)m、よこ([0-9]+)mの長方形$/.exec(c);
  if (m) return { shape: "rect", area: num(m[1]) * num(m[2]), sides: [num(m[1]), num(m[2])], calc: [mul(num(m[1]), num(m[2]))] };
  m = /^([0-9]+)\s*(㎡|m)$/.exec(c);
  if (m) return { value: num(m[1]), unit: m[2] };
  if (/^[0-9()+×]+$/.test(c)) { const v = quality.evaluate(c); if (v !== null) return { value: v, unit: "式" }; }
  return null;
}

// 問題文を読んで、何を求める問題か・正しい答えの値・使われている数を決める。読めなければ null。
function solve(body) {
  const p = n(body.problem);
  const choices = (body.choices || []).map(n);
  // 「1辺が1mの正方形のタイルを」「1辺が1mの正方形を」は、しきつめる単位の正方形なので図形として数えない。
  const squares = [...p.matchAll(/1辺が([0-9]+)mの正方形(?!のタイルを|を)/g)].map(m => num(m[1]));
  const rects = [...p.matchAll(/たて([0-9]+)m、よこ([0-9]+)mの長方形/g)].map(m => [num(m[1]), num(m[2])]);
  const tiles = /1辺が1mの正方形(?:のタイル)?を、たてに([0-9]+)(?:まい|こ)、よこに([0-9]+)(?:まい|こ)/.exec(p);
  const inverse = /面積が([0-9]+)㎡で、たてが([0-9]+)mの長方形/.exec(p);
  const usesUnitSquares = /1辺が1mの正方形をすきまなくならべ/.test(p);

  if (inverse) {
    const A = num(inverse[1]), t = num(inverse[2]);
    const y = A / t;
    return { what: "よこの長さ", kind: "length", value: y, exact: Number.isInteger(y), sides: [t, y], areas: [A], calc: Number.isInteger(y) ? [mul(t, y)] : [],
      division: { A, t, y }, choice: /どれですか/.test(p) };
  }
  if (tiles && /全体の面積は何㎡/.test(p)) {
    const t = num(tiles[1]), y = num(tiles[2]);
    return { what: "タイル全体の面積", kind: "area", value: t * y, sides: [t, y], areas: [t * y], calc: [mul(t, y)], choice: false };
  }
  if (usesUnitSquares && rects.length === 1 && /何こならびますか/.test(p)) {
    const [t, y] = rects[0];
    return { what: "ならぶ正方形の数", kind: "count", value: t * y, sides: [t, y], areas: [t * y], calc: [mul(t, y)], choice: false };
  }
  if (rects.length === 2 && /あわせると何㎡/.test(p)) {
    const areas = rects.map(([a, b]) => a * b);
    return { what: "2つの面積の合計", kind: "area", value: areas[0] + areas[1], sides: rects.flat(), areas: [...areas, areas[0] + areas[1]],
      calc: rects.map(([a, b]) => mul(a, b)), choice: false };
  }
  if (rects.length === 1 && squares.length === 1 && /どちらが広いですか/.test(p)) {
    const R = rects[0][0] * rects[0][1], Q = squares[0] * squares[0];
    // 面積が同じなら「同じ広さ」、違えば広いほうの図形の名前が正解。
    const isCorrect = R === Q ? c => c.includes("同じ") : c => c.includes(R > Q ? "長方形" : "正方形") && !c.includes("同じ");
    return { what: "広さくらべ", kind: "choice", sides: [...rects[0], squares[0]], areas: [R, Q], calc: [mul(...rects[0]), mul(squares[0], squares[0])], choice: true,
      isCorrect, rects: [rects[0]] };
  }
  if (/いちばん広いもの/.test(p)) {
    const read = choices.map(readChoice);
    if (read.length < 2 || read.some(r => !r || !r.area)) return null;
    const areas = read.map(r => r.area);
    const max = Math.max(...areas);
    return { what: "いちばん広い図形", kind: "choice", sides: read.flatMap(r => r.sides), areas, calc: read.flatMap(r => r.calc), choice: true,
      isCorrect: c => readChoice(c)?.area === max, uniqueMax: areas.filter(a => a === max).length === 1 };
  }
  if (rects.length === 1 && /式はどれですか/.test(p)) {
    const [t, y] = rects[0];
    return { what: "面積を求める式", kind: "choice", sides: [t, y], areas: [t * y], calc: [mul(t, y)], choice: true,
      isCorrect: c => { const r = readChoice(c); return Boolean(r && r.unit === "式" && r.value === t * y && /×/.test(c) && !/\+/.test(c)); } };
  }
  if (rects.length === 1 && squares.length === 0 && /面積(?:は何㎡|はどれですか)/.test(p)) {
    const [t, y] = rects[0];
    return { what: "長方形の面積", kind: /どれですか/.test(p) ? "choice" : "area", value: t * y, sides: [t, y], areas: [t * y], calc: [mul(t, y)],
      choice: /どれですか/.test(p), figure: /図は/.test(p) ? { tate: t, yoko: y } : null };
  }
  if (squares.length === 1 && rects.length === 0 && /面積(?:は何㎡|はどれですか)/.test(p)) {
    const a = squares[0];
    return { what: "正方形の面積", kind: /どれですか/.test(p) ? "choice" : "area", value: a * a, sides: [a], areas: [a * a], calc: [mul(a, a)], choice: /どれですか/.test(p) };
  }
  return null;
}

// 答えの読み取り：数と単位。面積は「㎡・平方メートル」、長さは「m・メートル」、個数は「こ・個」または数だけを認める。
const UNITS = { area: ["㎡", "平方メートル"], length: ["m", "メートル"], count: ["", "こ", "個"] };
function readAnswer(answer) {
  const m = /^([0-9]+)\s*(.*)$/.exec(n(answer));
  return m ? { value: num(m[1]), unit: m[2].trim() } : null;
}
// 問題文が求めている答えの種類（問題の内容で判定する）。
function askedKind(problem) {
  const p = n(problem);
  if (/何㎡/.test(p)) return "area";
  if (/何こ/.test(p) && /数だけで答え/.test(p)) return "count";
  if (/何m(?![²㎡])/.test(p)) return "length";
  if (/どれですか|どちらが/.test(p)) return "choice";
  return null;
}

// 図：4本の線で閉じた長方形、2つのラベルが問題文のたてとよこ、縦横の比が数の比と同じ、描画範囲の中。
function checkFigure(diagram, tate, yoko) {
  const notes = [];
  const lines = diagram?.lines || [], labels = diagram?.labels || [];
  if (lines.length !== 4 || !lines.every(l => (l.x1 === l.x2) !== (l.y1 === l.y2))) return ["図が長方形の4本の線になっていない"];
  const xs = lines.flatMap(l => [l.x1, l.x2]), ys = lines.flatMap(l => [l.y1, l.y2]);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const corners = new Set(lines.flatMap(l => [`${l.x1},${l.y1}`, `${l.x2},${l.y2}`]));
  if (corners.size !== 4 || ![`${left},${top}`, `${right},${top}`, `${right},${bottom}`, `${left},${bottom}`].every(c => corners.has(c))) notes.push("図の線が閉じた長方形になっていない");
  const w = right - left, h = bottom - top;
  if (!w || !h || Math.abs((w / h) / (yoko / tate) - 1) > RATIO_TOLERANCE) notes.push(`図の縦横の比（${(w / h).toFixed(3)}）が数の比（${(yoko / tate).toFixed(3)}）と合わない`);
  const inside = (x, y) => x >= CANVAS.x[0] && x <= CANVAS.x[1] && y >= CANVAS.y[0] && y <= CANVAS.y[1];
  if (![...lines.flatMap(l => [[l.x1, l.y1], [l.x2, l.y2]]), ...labels.map(l => [l.x, l.y])].every(([x, y]) => inside(x, y))) notes.push("図が描画範囲からはみ出している");
  if (labels.length !== 2) notes.push("図のラベルが2つでない");
  const top_ = labels.find(l => l.y < top && l.x > left && l.x < right);
  const side = labels.find(l => l.x < left && l.y > top && l.y < bottom);
  if (!top_ || n(top_.text) !== `${yoko}m`) notes.push("上の辺のラベルが問題文のよこの長さと違う");
  if (!side || n(side.text) !== `${tate}m`) notes.push("左の辺のラベルが問題文のたての長さと違う");
  if (!n(diagram.description).includes(`たて${tate}m、よこ${yoko}m`)) notes.push("図の説明が問題文と違う");
  return notes;
}

const item = (name, ok, note = "") => ({ item: name, ok: Boolean(ok), note });

// 1問を検証する。input：{ body, format, unit（単元名）, subject }。結果：{ ok, items, solved（読み取った内容） }
function validate({ body, format, unit = "大きな面積の単位", subject = "math" }) {
  const items = [];
  const b = body || {};
  const textAll = [b.problem, b.answer, b.explanation, ...(b.choices || []), ...(b.acceptedAnswers || [])].join(" ");
  items.push(item("text", b.problem && b.answer && b.explanation && !/undefined|NaN|null|\$\{/.test(textAll), "問題文・正解・解説がそろい、作りかけの文字がない"));

  const s = solve(b);
  items.push(item("read", s && !s.unreadable, s?.unreadable || (s ? `「${s.what}」の問題として読めた` : "問題文から求めるものを読み取れない")));
  if (!s || s.unreadable) return { ok: false, items, solved: null, checkerVersion: CHECKER_VERSION };

  // 数の範囲：辺は12m以下、面積は100m²以下、割り算は九九の範囲で割り切れる。
  const rangeNotes = [];
  // 「長方形」と書いた図形のたてとよこ（問題文と選択肢）：同じ長さなら正方形なので表現の誤り。11m・12mを使うときは、もう一方の辺が5m以下。
  const allRects = [n(b.problem), ...(b.choices || []).map(n)].flatMap(t => [...t.matchAll(/たて([0-9]+)m、よこ([0-9]+)mの長方形/g)].map(m => [num(m[1]), num(m[2])]));
  if (allRects.some(([a, c]) => a === c)) rangeNotes.push("たてとよこが同じ長さなのに「長方形」と書いている");
  if (allRects.some(([a, c]) => Math.max(a, c) >= 11 && Math.min(a, c) > 5)) rangeNotes.push("11m・12mを使う長方形で、もう一方の辺が5mをこえる");
  if (s.sides.some(x => !Number.isInteger(x) || x < 1 || x > HARD.side)) rangeNotes.push("辺の長さが範囲外");
  if (s.areas.some(a => a > HARD.area)) rangeNotes.push("面積が100m²をこえる");
  if (s.division && (!s.exact || s.division.t > HARD.kuku || s.division.y > HARD.kuku)) rangeNotes.push("割り算が九九の範囲で割り切れない");
  items.push(item("range", !rangeNotes.length, rangeNotes.join("・") || "数は範囲内（辺12m以下・面積100m²以下・割り算は九九で割り切れる）"));

  // 形式と、問題文が求めている答えの種類が合っているか。
  const asked = askedKind(b.problem);
  const expectFormat = s.choice ? "choice" : "text";
  items.push(item("format", format === expectFormat && (s.choice ? asked === "choice" : asked === s.kind),
    `形式：${format}／問題文から読んだ答えの種類：${asked || "不明"}`));

  // 正解と選択肢
  const choices = (b.choices || []).map(n);
  if (s.choice) {
    // 数で答える選択肢は、値と単位（長さはm、面積は㎡）の両方が合うものだけを正しいとする。
    const unitOf = s.kind === "length" ? "m" : "㎡";
    const correct = choices.filter(c => s.isCorrect ? s.isCorrect(c) : (() => { const r = readChoice(c); return Boolean(r && r.value === s.value && r.unit === unitOf); })());
    const choiceNotes = [];
    if (choices.length !== 3) choiceNotes.push("選択肢が3つでない");
    if (new Set(choices).size !== choices.length) choiceNotes.push("同じ選択肢がある");
    const values = choices.map(readChoice).filter(r => r && r.value !== undefined).map(r => `${r.value}${r.unit}`);
    if (new Set(values).size !== values.length) choiceNotes.push("値が同じ選択肢がある");
    if (correct.length !== 1) choiceNotes.push(`正しい選択肢が${correct.length}個`);
    if (s.uniqueMax === false) choiceNotes.push("いちばん広い図形が1つに決まらない");
    items.push(item("choices", !choiceNotes.length, choiceNotes.join("・") || "選択肢はすべて違い、正しいものはちょうど1つ"));
    items.push(item("answer", correct.length === 1 && n(b.answer) === correct[0] && !(b.acceptedAnswers || []).length,
      `正解：${b.answer}／計算し直した正しい選択肢：${correct.join("、") || "なし"}`));
  } else {
    const a = readAnswer(b.answer);
    const allowed = UNITS[s.kind];
    const okAnswer = a && a.value === s.value && allowed.includes(a.unit) && (s.kind !== "count" || a.unit === "");
    items.push(item("answer", okAnswer, `正解：${b.answer}／計算し直した答え：${s.value}（${{ area: "m²", length: "m", count: "数だけ" }[s.kind]}）`));
    const accepted = b.acceptedAnswers || [];
    const bad = accepted.filter(x => { const r = readAnswer(x); return !r || r.value !== s.value || !allowed.includes(r.unit); });
    // 画面のそろえ方で正解と同じになる別解、別解どうしで同じになるものは入れない（重複）。
    const keys = accepted.map(appKey);
    const dup = accepted.filter((x, i) => keys[i] === appKey(b.answer) || keys.indexOf(keys[i]) !== i);
    const notes = [...(bad.length ? ["別解が正解と違う：" + bad.join("、")] : []), ...(dup.length ? ["正解や他の別解と同じになる別解：" + dup.join("、")] : [])];
    items.push(item("accepted", !notes.length, notes.join("・") || `別解${accepted.length}個はすべて正解と同じ数・正しい単位で、重複なし`));
    items.push(item("choices", !choices.length, choices.length ? "文字で答える問題に選択肢がある" : "選択肢なし（文字で答える）"));
  }

  // 解説：式がすべて正しく、計算し直した答えを求める式があり、答えを書いている。
  const eqs = quality.equations(b.explanation);
  const explNotes = [];
  if (!eqs.length) explNotes.push("解説に式がない");
  if (eqs.some(e => !e.ok)) explNotes.push("計算が合わない式：" + eqs.filter(e => !e.ok).map(e => `${e.expr}=${e.stated}`).join("、"));
  const target = s.choice ? (s.value ?? null) : s.value;
  if (target !== null && target !== undefined && !eqs.some(e => e.ok && e.value === target)) explNotes.push(`答え（${target}）を求める式がない`);
  if (s.areas.length > 1 && !s.areas.every(x => eqs.some(e => e.ok && e.value === x))) explNotes.push("それぞれの面積を求める式がそろっていない");
  if (s.choice && s.what === "面積を求める式" && !eqs.some(e => e.ok && e.value === s.areas[0])) explNotes.push("面積の式がない");
  // 答えが解説に書かれているか（「22㎡」「22(㎡)」「12こ」、選択肢の問題は正解の選択肢の文字）。
  const e = n(b.explanation);
  const unitText = { area: "㎡", length: "m", count: "こ" }[s.kind] || (s.choice && s.value !== undefined ? (s.kind === "length" ? "m" : "㎡") : "");
  const stated = s.value !== undefined && !(s.choice && s.isCorrect)
    ? e.includes(`${s.value}${unitText}`) || e.includes(`${s.value}(${unitText})`)
    : e.includes(n(b.answer));
  if (!stated) explNotes.push("解説に答えが書かれていない");
  items.push(item("explanation", !explNotes.length, explNotes.join("・") || `式${eqs.length}個はすべて正しく、答えを求める式と答えがある`));

  // 図
  const hasFigure = Boolean(b.diagram && ((b.diagram.lines || []).length || (b.diagram.labels || []).length));
  if (s.figure) {
    const notes = hasFigure ? checkFigure(b.diagram, s.figure.tate, s.figure.yoko) : ["問題文が図を参照しているが図がない"];
    items.push(item("diagram", !notes.length, notes.join("・") || "図は問題文の数と同じで、縦横の比も同じ"));
  } else {
    items.push(item("diagram", !hasFigure && !/図は|図の|この図/.test(n(b.problem)), hasFigure ? "図を使わない問題に図がある" : "図なし"));
  }

  // 既存の品質確認（problem-check.js）：不合格が1つもないこと。図は「注意」もだめ。
  const existing = quality.checkProblem({ subject, format, unit, gradeStatus: "confirmed", shareReasons: [], body: b });
  const failed = existing.filter(r => r.result === "fail" || (r.item === "diagram" && r.result === "warn"));
  items.push(item("existing_check", !failed.length, failed.length ? "既存の確認で不合格：" + failed.map(r => `${r.item}（${r.note}）`).join("、") : "既存の品質確認で不合格なし"));

  return { ok: items.every(i => i.ok), items, solved: { what: s.what, kind: s.kind, value: s.value ?? null, calcKeys: [...new Set(s.calc)].sort() }, checkerVersion: CHECKER_VERSION };
}

module.exports = { CHECKER_VERSION, HARD, validate, solve, readChoice };
