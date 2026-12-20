"use strict";
const photo = document.getElementById("photo");
const cameraPhoto = document.getElementById("cameraPhoto");
const preview = document.getElementById("preview");
const question = document.getElementById("question");
const generate = document.getElementById("generate");
const hobbyInput = document.getElementById("hobby");
const displayMode = document.getElementById("displayMode");
const modeHelp = document.getElementById("modeHelp");
const MODE_HELP = {
  lower: "ひらがな中心・短くやさしい言葉で表示します。",
  upper: "ふだんの漢字や自然な文章で表示します。"
};
function updateModeHelp() {
  modeHelp.textContent = MODE_HELP[displayMode.value] || MODE_HELP.lower;
}
try {
  const savedMode = localStorage.getItem("manabiDisplayMode");
  if (savedMode === "lower" || savedMode === "upper") displayMode.value = savedMode;
} catch {
  // ブラウザが保存を制限していても、この画面では選択できる。
}
updateModeHelp();
displayMode.addEventListener("change", () => {
  updateModeHelp();
  try { localStorage.setItem("manabiDisplayMode", displayMode.value); } catch { }
});
const loading = document.getElementById("loading");
const photoMessage = document.getElementById("photoMessage");
let selectedFiles = [];
let previewUrls = [];
let busy = false;
let learningStage = "empty";
let currentLearningSubject = null;
function updateHomeAction() {
  const labels = { empty: "問題を作る", active: "続きから解く", complete: "結果を見る" };
  document.getElementById("beginLabel").textContent = busy ? "作成中の画面へ" : labels[learningStage];
  document.getElementById("newProblem").hidden = learningStage === "empty" || busy;
  // 問題を解いている間・結果表示中は、問題作成画面を「問題画面」に切り替える（他の表示を隠す）。
  document.getElementById("builder").classList.toggle("quiz-mode", learningStage !== "empty");
  const quit = document.getElementById("quizMenuQuit");
  if (quit) {
    quit.hidden = learningStage !== "active";
    quit.textContent = currentStudyMode === "test" ? "テストを終了する" : "問題をやめる";
  }
  const resume = document.querySelector('[data-home-action="resume"]');
  if (resume) {
    document.querySelector('[data-home-action="new"]').hidden = document.getElementById("newProblem").hidden;
    resume.hidden = learningStage === "empty" && !busy;
    resume.textContent = document.getElementById("beginLabel").textContent;
  }
}
function getPhotoFiles(files = selectedFiles) {
  if (!files.length) throw new Error("写真を撮るか、アルバムから選んでください。");
  if (files.length > 5) throw new Error("写真は最大5枚までです。不要な写真を削除してください。");
  if (files.some(file => !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)))
    throw new Error("JPEG・PNG・GIF・WebPの写真を選んでください。HEICの場合はJPEGに変換してください。");
  if (files.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024)
    throw new Error("写真の合計を10MB以下にしてください。");
  return files;
}
function renderPhotos() {
  // 新しい写真と保存した教材は、共通の「選んだ教材」欄にまとめて表示する（materialBuilder 内）。
  previewUrls.forEach(url => URL.revokeObjectURL(url));
  previewUrls = [];
  preview.replaceChildren();
  window.renderMaterialSelection?.();
}
// 写真ファイルの同一判定（同じ写真の重複選択を防ぐ）
function photoKey(file) {
  return file && typeof file.name === "string" ? [file.name, file.size, file.lastModified, file.type].join("|") : null;
}
// 写真の中身から作る識別子（同じ写真の重複登録を防ぐ）。写真そのものは読み取るだけで変更しない。
// iPhoneの写真は選ぶたびにファイル名・日時が変わることがあるため、中身で比べる。
const photoHashCache = new WeakMap();
function photoHash(file) {
  if (!photoHashCache.has(file)) {
    photoHashCache.set(file, file.arrayBuffer().then(buffer => {
      const bytes = new Uint8Array(buffer);
      let h1 = 0x811c9dc5, h2 = 0x9e3779b9 ^ bytes.length;
      for (let i = 0; i < bytes.length; i++) {
        h1 = Math.imul(h1 ^ bytes[i], 16777619);
        h2 = Math.imul(h2 ^ bytes[i], 2246822519); h2 ^= h2 >>> 13;
      }
      return `${bytes.length}-${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
    }).catch(() => `name:${photoKey(file)}`));
  }
  return photoHashCache.get(file);
}
// 撮影日（JPEGのEXIF）。取得できなければ null。写真は読み取るだけ。
async function photoTakenAt(file) {
  try {
    if (file.type !== "image/jpeg") return null;
    const view = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (view.getUint16(0) !== 0xFFD8) return null;
    let p = 2;
    while (p + 10 <= view.byteLength) {
      const marker = view.getUint16(p), size = view.getUint16(p + 2);
      if (marker === 0xFFE1 && view.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = view.getUint16(t) === 0x4949;
        const u16 = o => view.getUint16(t + o, le), u32 = o => view.getUint32(t + o, le);
        const find = (ifd, tag) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e; } return -1; };
        const text = e => {
          if (e < 0) return null;
          const count = u32(e + 4), start = count > 4 ? u32(e + 8) : e + 8;
          let out = ""; for (let i = 0; i < Math.min(count, 19); i++) out += String.fromCharCode(view.getUint8(t + start + i));
          return out;
        };
        const ifd0 = u32(4), exif = find(ifd0, 0x8769);
        const value = (exif >= 0 ? text(find(u32(exif + 8), 0x9003)) : null) || text(find(ifd0, 0x0132));
        const m = value && value.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
        return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : null;
      }
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;
      p += 2 + size;
    }
  } catch { /* 撮影日が読めない写真もそのまま使う */ }
  return null;
}
for (const input of [photo, cameraPhoto]) {
  input.addEventListener("change", async () => {
    if (!input.files.length || busy) return;
    const picked = Array.from(input.files);
    input.value = "";
    try {
      // 保存した教材と合わせて合計5枚まで。同じ写真は追加しない。
      const current = [...materialBuilder.selectedSavedFiles(), ...selectedFiles];
      const keys = new Set(current.map(photoKey).filter(Boolean));
      const hashes = new Set(await Promise.all(current.map(photoHash)));
      const incoming = [];
      let skipped = 0, reused = 0;
      for (const file of picked) {
        const key = photoKey(file), hash = await photoHash(file);
        if ((key && keys.has(key)) || hashes.has(hash)) { skipped++; continue; }
        hashes.add(hash);
        // 保存済みの写真と同じなら新しく登録せず、保存した教材の写真（タグ付き）として選ぶ。
        const found = await materialBuilder.findSavedPhoto(hash);
        if (found) {
          if (!materialBuilder.pickSavedPhoto(found.record, found.index)) throw new Error("写真は最大5枚までです。不要な写真を削除してください。");
          reused++;
          continue;
        }
        if (key) keys.add(key);
        incoming.push(file);
      }
      const files = [...selectedFiles, ...incoming];
      getPhotoFiles([...materialBuilder.selectedSavedFiles(), ...files]);
      selectedFiles = files;
      const warning = materialBuilder.subjectWarning();
      photoMessage.textContent = [
        skipped ? `同じ写真が選ばれていたので、${skipped}枚は追加しなかったよ。` : "",
        reused ? `保存済みの写真${reused}枚は、保存した教材の写真として選んだよ（重複して登録しません）。` : "",
        warning
      ].filter(Boolean).join("");
      renderPhotos();
    } catch (error) { photoMessage.textContent = error.message; }
  });
}
const subjectSelect = document.getElementById("subject");
const materialSubjectButtons = document.querySelectorAll("[data-material-subject]");
function syncMaterialSubject() {
  materialSubjectButtons.forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.materialSubject === subjectSelect.value));
  });
}
subjectSelect.addEventListener("change", syncMaterialSubject);
materialSubjectButtons.forEach(button => button.addEventListener("click", () => {
  if (busy) return;
  subjectSelect.value = button.dataset.materialSubject;
  subjectSelect.dispatchEvent(new Event("change", { bubbles: true }));
}));
syncMaterialSubject();
// 難易度（今回作る全単元・全問題に適用する）。前回の選択を覚えておく。
const DIFFICULTY_LABELS = Object.freeze({ basic: "基礎", applied: "応用", challenge: "チャレンジ" });
const difficultyLabel = value => Object.hasOwn(DIFFICULTY_LABELS, value || "") ? DIFFICULTY_LABELS[value] : "";
// 問題・記録の「単元：〇〇　難易度：基礎」の表示文。情報が無い古い記録では空文字。
const questionMetaText = item => [
  item?.unit && "単元：" + item.unit,
  difficultyLabel(item?.difficulty) && "難易度：" + difficultyLabel(item.difficulty)
].filter(Boolean).join("　");
const difficultyButtons = document.querySelectorAll("[data-difficulty]");
let selectedDifficulty = null;
try {
  const savedDifficulty = localStorage.getItem("manabiDifficulty");
  if (Object.hasOwn(DIFFICULTY_LABELS, savedDifficulty || "")) selectedDifficulty = savedDifficulty;
} catch { /* 保存できなくても選択はできる */ }
function syncDifficulty() {
  difficultyButtons.forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.difficulty === selectedDifficulty));
  });
}
difficultyButtons.forEach(button => button.addEventListener("click", () => {
  if (busy) return;
  selectedDifficulty = button.dataset.difficulty;
  try { localStorage.setItem("manabiDifficulty", selectedDifficulty); } catch { }
  photoMessage.textContent = "";
  syncDifficulty();
}));
syncDifficulty();
// 学習方法（学習モード：1問ずつ答え合わせ／テストモード：最後にまとめて答え合わせ）。初期選択は学習モード。
const STUDY_MODE_LABELS = Object.freeze({ learning: "学習モード", test: "テストモード" });
const studyModeButtons = document.querySelectorAll("[data-study-mode]");
let selectedStudyMode = "learning";
let currentStudyMode = "learning";
function syncStudyMode() {
  studyModeButtons.forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.studyMode === selectedStudyMode));
  });
}
studyModeButtons.forEach(button => button.addEventListener("click", () => {
  if (busy || !Object.hasOwn(STUDY_MODE_LABELS, button.dataset.studyMode)) return;
  selectedStudyMode = button.dataset.studyMode;
  syncStudyMode();
}));
syncStudyMode();
// 単元ごとの出題数をできるだけ均等に配分する（例：10問・3単元 → 3・3・4）。
function allocateQuestions(unitCount, total = 10) {
  if (!Number.isInteger(unitCount) || unitCount < 1) return [];
  const base = Math.floor(total / unitCount), extra = total % unitCount;
  return Array.from({ length: unitCount }, (_, i) => base + (i >= unitCount - extra ? 1 : 0));
}
function setBusy(value) {
  busy = value;
  updateHomeAction();
  for (const el of [generate, photo, cameraPhoto, hobbyInput, displayMode,
    document.getElementById("takePhoto"), document.getElementById("choosePhoto"),
    ...preview.querySelectorAll("button")]) el.disabled = value;
  generate.textContent = value ? "作っています…" : "この教材で問題を作る";
  materialBuilder.controls();
  loading.hidden = !value;
  generate.setAttribute("aria-busy", String(value));
}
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
function normalizeAnswer(value) {
  return String(value)
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, "")
    .toLowerCase();
}
function makeEnglishAudioButton(text) {
  const player = document.createElement("div");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "▶ 英語を聞く";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  button.addEventListener("click", () => {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      status.textContent = "このブラウザでは音声を再生できません。";
      return;
    }
    window.speechSynthesis.cancel();
    status.textContent = "";
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.9;
    utterance.onerror = ({ error }) => {
      if (error !== "canceled" && error !== "interrupted") {
        status.textContent = "音声を再生できませんでした。音声の設定を確認してね。";
      }
    };
    window.speechSynthesis.speak(utterance);
  });
  player.append(button, status);
  return player;
}
function showQuestions(result, listening = false, subject = "unknown", options = {}) {
  if (!result || !Array.isArray(result.questions)) {
    throw new Error("問題の形式を確認できませんでした");
  }
  const choiceCount = listening ? 4 : 3;
  // 全問の形式を先に確認する
  result.questions.forEach((item) => {
    if (
      !item ||
      !["choice", "text"].includes(item.type) ||
      (listening && (item.type !== "choice" || typeof item.audioText !== "string" || !item.audioText.trim())) ||
      typeof item.problem !== "string" ||
      typeof item.answer !== "string" ||
      !item.answer.trim() ||
      typeof item.explanation !== "string" ||
      !Array.isArray(item.acceptedAnswers) ||
      !item.acceptedAnswers.every((answer) =>
        typeof answer === "string" && answer.trim()
      )
    ) {
      throw new Error(
        "問題の形式が不完全です。もう一度作成してください"
      );
    }
    if (
      item.type === "choice" &&
      (
        !Array.isArray(item.choices) ||
        item.choices.length !== choiceCount ||
        !item.choices.every((choice) =>
          typeof choice === "string" && choice.trim()
        ) ||
        new Set(item.choices.map(normalizeAnswer)).size !== choiceCount ||
        !item.choices.includes(item.answer)
      )
    ) {
      throw new Error(
        "選択肢の形式を確認できません。もう一度作成してください"
      );
    }
  });
  question.replaceChildren();
  if (!result.questions.length) {
    question.textContent = result.notice ||
      "問題を作成できませんでした。写真を確認してください。";
    return;
  }
  learningStage = "active";
  currentLearningSubject = subject;
  // 学習方法：learning（1問ずつ答え合わせ）／test（全問解答後にまとめて採点）
  const studyMode = options.mode === "test" ? "test" : "learning";
  currentStudyMode = studyMode;
  // おうちポイント：1回ごとの解答ID（二重加算の防止）と、解き直しの判定に使う問題セットのID
  const points = window.OuchiPoints;
  let attemptId = points ? points.newAttemptId() : "";
  let attemptType = "first";
  const problemSetId = points ? points.problemSetId(result.questions) : "";
  let pointResult = null;
  updateHomeAction();
  let currentIndex = 0;
  const scores = new Map();
  const answers = new Map();
  // リスニング：問題ごとの再生回数（再生できなかった回は数えない）
  const playCounts = new Map();
  let player = null;
  const stopListening = () => { player?.stop(); window.ListeningPlayer?.stopAll(); window.speechSynthesis?.cancel(); };
  const LISTEN_TYPES = { word: "単語を聞いて答える", sentence: "英文を聞いて答える", dialogue: "会話を聞いて答える" };
  const audioLines = item => Array.isArray(item.audio) && item.audio.length
    ? item.audio.filter(line => line && typeof line.text === "string" && line.text.trim())
    : [{ speaker: "", text: item.audioText }];
  // 答え合わせのあとに出す「聞いた英文・日本語訳」
  const transcriptText = item => "聞いた英文：\n" + audioLines(item).map(line => (line.speaker ? line.speaker + "：" : "") + line.text).join("\n") +
    (item.translation ? "\n\n日本語訳：\n" + item.translation : "");
  function makeBlock(text) {
    const element = document.createElement("span");
    element.textContent = text;
    element.style.cssText =
      "display:block;white-space:pre-wrap;margin:12px 0;";
    return element;
  }
  function styleButton(button) {
    button.style.cssText =
      "display:block;width:100%;padding:14px;" +
      "margin-top:16px;font-size:16px;" +
      "box-sizing:border-box;";
  }
  function moveToQuestion() {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }
  function isCorrectAnswer(item, userAnswer) {
    if (!userAnswer) return false;
    return item.type === "choice"
      ? userAnswer === item.answer
      : [item.answer, ...item.acceptedAnswers].some((answer) =>
        normalizeAnswer(answer) === normalizeAnswer(userAnswer)
      );
  }
  // みんなでテスト専用: 作成した問題と学習時間を端末内に記録する。
  let minnaStarted = Date.now();
  try {
    const created = JSON.parse(localStorage.getItem('minnaCreatedTests') || '[]');
    const questions = result.questions.map(({problem,diagram,choices,answer,acceptedAnswers,explanation,audioText}) => ({problem,diagram,choices,answer,acceptedAnswers,explanation,audioText}));
    const names = [...new Set(result.questions.map(q=>q.unit).filter(Boolean))];
    const entry = {id: String(Date.now()), subject, title: names.join('・').slice(0,80) || '', date: new Date().toISOString(), questions};
    localStorage.setItem('minnaCreatedTests', JSON.stringify([entry,...(Array.isArray(created)?created:[])].slice(0,40)));
  } catch (_) { /* 共有用記録の失敗は既存学習に影響させない */ }
  let attemptSaved = false;
  function showSummary() {
    // 結果の二重保存を防ぐ（結果表示を何度呼んでも1回だけ保存する）。
    if (learningStage === "complete" && attemptSaved) return;
    learningStage = "complete";
    updateHomeAction();
    // 教科・単元・難易度・学習方法を記録に引き継ぐ（既存の項目名は変えず、項目を追加するだけ）。
    const levels = [...new Set(result.questions.map(item => item.difficulty).filter(difficultyLabel))];
    const studyRecord = {
      subject: normalizeReportSubject(subject),
      date: new Date().toISOString(),
      total: result.questions.length,
      correct: [...scores.values()].filter(Boolean).length,
      ...(levels.length === 1 ? { difficulty: levels[0] } : {}),
      mode: studyMode,
      ...(options.skill ? { skill: options.skill } : {}),
      review: result.questions.map(({ problem, diagram, choices, answer, explanation, audioText, unit, difficulty, audio, translation, listenType }) => ({
        problem, diagram, choices, answer, explanation, audioText,
        ...(Array.isArray(audio) && audio.length ? { audio } : {}), ...(translation ? { translation } : {}), ...(listenType ? { listenType } : {}),
        ...(unit ? { unit } : {}),
        ...(difficultyLabel(difficulty) ? { difficulty } : {})
      })),
      units: result.questions.map((item, index) => ({
        name: item.unit || "単元未設定",
        correct: scores.get(index) === true,
        ...(item.purpose ? { purpose: item.purpose } : {}),
        ...(difficultyLabel(item.difficulty) ? { difficulty: item.difficulty } : {})
      })),
      ...(attemptId ? { attemptId, attemptType, problemSetId } : {})
    };
    if (!attemptSaved) try {
      const history = JSON.parse(
        localStorage.getItem("studyHistory") || "[]"
      );
      if (!Array.isArray(history)) throw new Error("学習履歴の形式を確認してください");
      history.push(studyRecord);
      localStorage.setItem(
        "studyHistory",
        JSON.stringify(history)
      );
      attemptSaved = true;
      // 学習記録を保存できたときだけ、おうちポイントを付ける（失敗しても学習記録には影響させない）
      try { pointResult = points ? points.award(studyRecord) : null; }
      catch (error) { pointResult = null; console.error("おうちポイントを付けられませんでした", error); }
      try {
        const times=JSON.parse(localStorage.getItem('minnaStudyTimes') || '[]');
        localStorage.setItem('minnaStudyTimes',JSON.stringify([...(Array.isArray(times)?times:[]),{date:studyRecord.date,seconds:Math.max(0,Math.floor((Date.now()-minnaStarted)/1000))}].slice(-1000)));
      } catch (_) { /* 既存の成績保存はそのまま */ }
    } catch (error) {
      console.error("成績を保存できませんでした", error);
    }
    const resultRoot = renderStudyResults({
      container: question,
      questions: listening ? result.questions.map(item => ({
        ...item, explanation: transcriptText(item) + "\n\n" + item.explanation
      })) : result.questions,
      scores, answers, moveToQuestion,
      info: {
        subject: SUBJECT_LABELS[subject] || "",
        difficulty: levels.length === 1 ? difficultyLabel(levels[0]) : "",
        mode: STUDY_MODE_LABELS[studyMode]
      },
      onHome: () => showView("topHome"),
      onRetry: () => {
        // 今回の問題をそのまま解き直す（AIの問題生成は行わない）。前回の記録は残し、新しい記録として保存する。
        currentIndex = 0;
        scores.clear();
        answers.clear();
        playCounts.clear();
        attemptSaved = false;
        // 解き直しは新しい解答ID（同じ問題セットID）で記録する
        attemptId = points ? points.newAttemptId() : "";
        attemptType = "retry";
        pointResult = null;
        minnaStarted = Date.now();
        learningStage = "active";
        updateHomeAction();
        showCurrentQuestion();
        moveToQuestion();
      }
    });
    // 獲得したおうちポイント（例：＋11 pt）を点数の下に表示する（0ptのときは表示しない）
    if (pointResult && !pointResult.skipped && pointResult.points > 0 && resultRoot) {
      const badge = document.createElement("p");
      badge.className = "sr-points";
      badge.textContent = `＋${pointResult.points} pt`;
      resultRoot.querySelector(".sr-score")?.after(badge);
    }
    moveToQuestion();
  }
  // テストモード：全問解答後にまとめて採点する。
  function gradeAll() {
    scores.clear();
    result.questions.forEach((item, index) => scores.set(index, isCorrectAnswer(item, answers.get(index) || "")));
    showSummary();
  }
  function showCurrentQuestion() {
    question.replaceChildren();
    const item = result.questions[currentIndex];
    const isLast = currentIndex === result.questions.length - 1;
    if (result.notice) {
      question.appendChild(makeBlock(result.notice));
    }
    // 問題画面の上部：教科・単元・難易度、問題番号と進捗
    const status = document.createElement("div");
    status.className = "qz-status";
    const tags = document.createElement("div");
    tags.className = "qz-tags";
    [SUBJECT_LABELS[subject], item.unit, difficultyLabel(item.difficulty)].filter(Boolean).forEach(text => {
      tags.append(Object.assign(document.createElement("span"), { textContent: text }));
    });
    const row = document.createElement("div");
    row.className = "qz-progress-row";
    row.append(
      Object.assign(document.createElement("strong"), { textContent: `問題 ${currentIndex + 1} / ${result.questions.length}` }),
      Object.assign(document.createElement("span"), { textContent: STUDY_MODE_LABELS[studyMode] })
    );
    const bar = document.createElement("div");
    bar.className = "qz-bar";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "進み具合");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(result.questions.length));
    bar.setAttribute("aria-valuenow", String(currentIndex + 1));
    const fill = document.createElement("i");
    fill.style.width = ((currentIndex + 1) / result.questions.length * 100) + "%";
    bar.append(fill);
    status.append(tags, row, bar);
    question.append(status);
    const card = document.createElement("span");
    card.style.cssText =
      "display:block;margin:12px 0 20px;padding:16px;" +
      "border:1px solid #ccc;border-radius:8px;" +
      "overflow-wrap:anywhere;";
    const title = document.createElement("strong");
    title.className = "qz-type";
    title.textContent =
      listening ? (LISTEN_TYPES[item.listenType] ? "リスニング・" + LISTEN_TYPES[item.listenType] : "リスニング・四択") : item.type === "choice" ? "三択" : "文字入力";
    title.style.display = "block";
    card.append(title);
    if (listening) {
      // 音声 → 質問 → 選択肢 の順。英文は答え合わせまで表示しない。
      const index = currentIndex;
      player?.stop();
      player = window.ListeningPlayer
        ? ListeningPlayer.create({ lines: audioLines(item), mode: studyMode, plays: playCounts.get(index) || 0, onPlayed: n => playCounts.set(index, n) })
        : null;
      if (player) card.append(player.element);
      else card.append(makeEnglishAudioButton(item.audioText));
    }
    card.append(makeBlock(item.problem));
    const diagram = createDiagram(item.diagram);
    if (diagram) {
      card.appendChild(diagram);
    }
    const answerArea = document.createElement("span");
    answerArea.style.display = "block";
    const controls = [];
    let getAnswer;
    const saved = answers.get(currentIndex) || "";
    if (item.type === "choice") {
      const radios = [];
      item.choices.forEach((choice) => {
        const label = document.createElement("label");
        label.style.cssText =
          "display:block;padding:14px 8px;margin:8px 0;" +
          "border:1px solid #ddd;border-radius:8px;";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "answer-" + currentIndex;
        radio.value = choice;
        radio.checked = choice === saved;
        label.append(radio, document.createTextNode(" " + choice));
        answerArea.appendChild(label);
        radios.push(radio);
        controls.push(radio);
      });
      getAnswer = () => {
        const selected = radios.find((radio) => radio.checked);
        return selected ? selected.value : "";
      };
    } else {
      const label = document.createElement("label");
      label.textContent = "あなたの答え（必要な単位も入力してね）";
      label.style.display = "block";
      const input = document.createElement("input");
      input.type = "text";
      input.placeholder = "ここに答えを入力";
      input.value = saved;
      input.style.cssText =
        "display:block;width:100%;margin:8px 0;padding:12px;" +
        "font-size:16px;box-sizing:border-box;";
      label.appendChild(input);
      answerArea.appendChild(label);
      controls.push(input);
      getAnswer = () => input.value.trim();
    }
    const feedback = makeBlock("");
    feedback.setAttribute("aria-live", "polite");
    const emptyMessage = item.type === "choice" ? "答えを一つ選んでね。" : "先に答えを入力してね。";
    if (studyMode === "test") {
      // テストモード：正解・解説は出さずに次へ進む。最後の問題でまとめて採点する。
      const next = document.createElement("button");
      next.type = "button";
      next.textContent = isLast ? "採点する" : "次の問題へ";
      styleButton(next);
      next.addEventListener("click", () => {
        if (learningStage !== "active") return;
        const userAnswer = getAnswer();
        if (!userAnswer) { feedback.textContent = emptyMessage; return; }
        answers.set(currentIndex, userAnswer);
        if (listening) stopListening();
        if (isLast) { next.disabled = true; gradeAll(); return; }
        currentIndex++;
        showCurrentQuestion();
        moveToQuestion();
      });
      card.append(answerArea, feedback, next);
      question.appendChild(card);
      return;
    }
    const check = document.createElement("button");
    check.type = "button";
    check.textContent = "答え合わせ";
    styleButton(check);
    const next = document.createElement("button");
    next.type = "button";
    next.textContent = isLast ? "結果を見る" : "次の問題へ";
    styleButton(next);
    next.hidden = true;
    next.style.display = "none";
    check.addEventListener("click", () => {
      if (scores.has(currentIndex)) return;
      const userAnswer = getAnswer();
      if (!userAnswer) {
        feedback.textContent = emptyMessage;
        return;
      }
      const correct = isCorrectAnswer(item, userAnswer);
      scores.set(currentIndex, correct);
      answers.set(currentIndex, userAnswer);
      feedback.textContent =
        (correct ? "○ 正解！" : "× 不正解") +
        "\n\nあなたの答え：" + userAnswer +
        "\n\n正解：" + item.answer +
        (listening ? "\n\n" + transcriptText(item) : "") +
        "\n\n解説：" + item.explanation;
      controls.forEach((control) => {
        control.disabled = true;
      });
      check.disabled = true;
      next.hidden = false;
      next.style.display = "block";
      next.focus();
    });
    next.addEventListener("click", () => {
      if (!scores.has(currentIndex)) return;
      if (isLast) {
        if (listening) stopListening();
        next.disabled = true;
        showSummary();
        return;
      }
      if (listening) stopListening();
      currentIndex++;
      showCurrentQuestion();
      moveToQuestion();
    });
    card.append(answerArea, check, feedback, next);
    question.appendChild(card);
  }
  showCurrentQuestion();
  showView("builder");
  moveToQuestion();
}

// 教科確認（単独モジュール）。予期しない応答で教科を自動変更しない。
const SUBJECT_LABELS = Object.freeze({japanese:'国語',math:'算数',science:'理科',social:'社会',english:'英語'});
async function askSubjectChoice(selected, detected) {
  const dialog = document.getElementById('subjectCheckDialog');
  if (!dialog || typeof dialog.showModal !== 'function') {
    // 古いブラウザでは自動切替せず、利用者に確認する。
    return window.confirm('教科が違うかもしれません。\n選択: '+SUBJECT_LABELS[selected]+'\nAI判定: '+SUBJECT_LABELS[detected]+'\nOKでAI判定を使う／キャンセルで元の画面に戻る') ? detected : null;
  }
  document.getElementById('scSelected').textContent=SUBJECT_LABELS[selected];
  document.getElementById('scDetected').textContent=SUBJECT_LABELS[detected];
  return new Promise(resolve=>{
    let finished=false;
    const done=value=>{if(finished)return;finished=true;dialog.close();resolve(value);};
    const ai=document.getElementById('scUseDetected');
    const own=document.getElementById('scUseSelected');
    const cancel=document.getElementById('scCancel');
    ai.onclick=()=>done(detected);
    own.onclick=()=>done(selected);
    cancel.onclick=()=>done(null);
    dialog.oncancel=event=>{event.preventDefault();done(null)};
    dialog.showModal();
  });
}
async function verifyMaterialSubject(images, selected) {
  if (!SUBJECT_LABELS[selected]) return selected;
  const resp = await fetch('/detect-subject',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({images})});
  if(!resp.ok) throw new Error(resp.status===404?'教科確認機能がサーバーに未設定です。':'教科確認に失敗しました。');
  const data=await resp.json();
  const detected=data.subject;
  if(!SUBJECT_LABELS[detected] || detected===selected || data.confidence!=='high')return selected;
  return askSubjectChoice(selected,detected);
}

// 写真をAPIに送る形式（data URL）に読み込む。
function readImagesAsDataUrls(files) {
  return Promise.all(files.map(file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("写真を読み込めませんでした。もう一度写真を選んでください。"));
    reader.onabort = () => reject(new Error("写真の読み込みが中断されました。"));
    reader.readAsDataURL(file);
  })));
}
// 読み込み中の表示（経過時間）。止める関数を返す。
const loadingStatus = document.querySelector("#loading p[role='status']");
const LOADING_DEFAULT_TEXT = loadingStatus.textContent;
function startElapsed(message = LOADING_DEFAULT_TEXT) {
  loadingStatus.textContent = message;
  const started = Date.now();
  const elapsed = document.getElementById("elapsed");
  const slow = document.getElementById("loadingSlow");
  elapsed.textContent = "経過時間：0秒";
  slow.hidden = true;
  const timer = setInterval(() => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    elapsed.textContent = "経過時間：" + seconds + "秒";
    slow.hidden = seconds < 60;
  }, 1000);
  return () => { clearInterval(timer); slow.hidden = true; loadingStatus.textContent = LOADING_DEFAULT_TEXT; };
}
// 問題作成（教材判定・問題生成）の中止とタイムアウト。中止した回の結果は、遅れて届いても使わない。
const GENERATION_CANCELLED_MESSAGE = "問題作成を中止しました。選んだ写真や設定はそのまま残っています。";
const generationRun = (() => {
  let current = null;
  const cancelButton = document.getElementById("cancelGenerate");
  function start(timeoutMs) {
    const run = { controller: new AbortController(), cancelled: false, timedOut: false };
    run.timer = setTimeout(() => { run.timedOut = true; run.controller.abort(); }, timeoutMs);
    current = run;
    cancelButton.disabled = false;
    // 画面下のメニューに重ならない位置に固定して表示する。
    const footer = document.querySelector(".footer-tabs");
    const footerHeight = footer && getComputedStyle(footer).display !== "none" ? footer.getBoundingClientRect().height : 0;
    loading.style.setProperty("--loading-bottom", Math.ceil(footerHeight + 8) + "px");
    return run;
  }
  function finish(run) {
    clearTimeout(run.timer);
    if (current === run) current = null;
  }
  // 中止した・時間切れになった回は、ここで止める（以降の表示・保存をしない）。
  function check(run) {
    if (run.cancelled || run.timedOut) throw new DOMException("問題作成を中止しました", "AbortError");
  }
  cancelButton.addEventListener("click", () => {
    const run = current;
    if (!run || run.cancelled) return;
    if (!window.confirm("問題作成を中止しますか？\n選んだ写真や設定はそのまま残ります。")) return;
    if (current !== run) return; // 確認している間に作成が終わった
    run.cancelled = true;
    cancelButton.disabled = true;
    run.controller.abort();
  });
  return { start, finish, check };
})();
// 通信エラーの案内（中止・時間切れ以外）
function generationErrorText(run, error) {
  if (run.timedOut) return "時間がかかりすぎたため、問題作成を止めました。";
  if (error?.name === "TypeError") return "通信できませんでした。インターネット接続を確認してください。";
  return "エラー：" + error.message;
}
async function readJsonResponse(response, fallback) {
  let data;
  try { data = await response.json(); }
  catch { throw new Error("サーバーの応答を読めませんでした。少し待って、もう一度お試しください。"); }
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

// 単元確認画面。教材ごとのAI判定から単元をまとめ、出題数を配分してから問題を作る。
const unitReview = (() => {
  const el = id => document.getElementById(id);
  const section = el("unitReview");
  const workspace = el("materialWorkspace");
  const unitsBox = el("urUnits");
  const excludedBox = el("urExcluded");
  const message = el("urMessage");
  const generateButton = el("urGenerate");
  let state = null;
  let urls = [];
  const unitKey = name => String(name).normalize("NFKC").replace(/\s+/g, "").toLowerCase();

  function show(visible) {
    section.hidden = !visible;
    workspace.hidden = visible;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (visible) el("unitReviewTitle").focus({ preventScroll: true });
  }
  function reset() {
    urls.forEach(url => URL.revokeObjectURL(url)); urls = [];
    state = null;
    message.textContent = "";
  }
  function close() {
    reset();
    show(false);
  }
  // 選んだ教科と違う教材を知らせる。続けるなら true、選び直すなら false。
  function confirmExcluded(items, remaining) {
    // ダイアログは app.js より後ろにあるため、表示するときに取得する。
    const alertDialog = el("materialSubjectAlert");
    const list = el("msaList");
    list.replaceChildren(...items.map(m => {
      const li = document.createElement("li");
      li.textContent = `写真${m.index}枚目：${SUBJECT_LABELS[m.subject] || "別の教科"}の教材のようです`;
      return li;
    }));
    el("msaDescription").textContent = `選んだ教科（${SUBJECT_LABELS[state.subject]}）と違う教材は、今回の問題に使わないよ。`;
    el("msaNext").textContent = remaining
      ? "このまま除外して続けるか、写真をえらび直してね。"
      : "使える教材が残っていないよ。写真をえらび直してね。";
    el("msaContinue").hidden = !remaining;
    if (typeof alertDialog.showModal !== "function") {
      return Promise.resolve(remaining && window.confirm(el("msaDescription").textContent + "\n除外して続けますか？"));
    }
    return new Promise(resolve => {
      const done = value => { alertDialog.close(); resolve(value); };
      el("msaContinue").onclick = () => done(true);
      el("msaReselect").onclick = () => done(false);
      alertDialog.oncancel = event => { event.preventDefault(); done(false); };
      alertDialog.showModal();
    });
  }
  function groups() {
    const map = new Map();
    for (const m of state.materials) {
      if (m.status === "excluded") continue;
      if (!map.has(m.unitKey)) map.set(m.unitKey, { key: m.unitKey, name: state.names.get(m.unitKey), items: [] });
      map.get(m.unitKey).items.push(m);
    }
    // 最初の教材の順に並べる。
    return [...map.values()].sort((a, b) => a.items[0].index - b.items[0].index);
  }
  // ===== 英語：教材の学習目的の確認（教科書・単元番号・重要単語・重要表現・学習目的・判定の根拠）=====
  const SOURCE_LABELS = { material: "教材に記載", toc: "目次に記載", inferred: "AIの推定", user: "確認・修正済み" };
  const isEnglishReview = () => state?.subject === "english";
  // 単元にまとめた写真の分析結果を合わせる。教材に書いてある情報を優先する。
  function mergeEnglish(items) {
    const list = items.map(m => m.english).filter(Boolean);
    const rank = e => (e.purposeConfidence === "high" ? 2 : 0) + (e.purposeSource === "material" ? 1 : 0);
    const best = [...list].sort((a, b) => rank(b) - rank(a))[0] || {};
    const pick = key => list.find(e => e[key])?.[key] || "";
    const sourceOf = (key, value) => list.find(e => e[key] === value)?.[key + "Source"] || "";
    const union = (key, max) => {
      const seen = new Set(), out = [];
      for (const e of list) for (const x of e[key] || []) {
        const k = String(x.text).toLowerCase();
        if (!seen.has(k) && out.length < max) { seen.add(k); out.push(x); }
      }
      return out;
    };
    const words = union("words", 12), expressions = union("expressions", 8);
    const unitNo = pick("unitNo");
    const pages = [...new Set(list.map(e => e.pages).filter(Boolean))].join("、");
    const listSource = xs => xs.length ? (xs.every(x => x.source === "material" || x.source === "toc") ? "material" : xs.some(x => x.source === "material" || x.source === "toc") ? "mixed" : "inferred") : "";
    return {
      analyzed: list.length > 0,
      fromTag: items.some(m => m.englishFromTag),
      textbookId: pick("textbookId"),
      unitNo, pages,
      words: words.map(x => x.text).join(", "),
      expressions: expressions.map(x => x.text).join("\n"),
      purpose: best.purpose || "",
      evidence: [...new Set(list.map(e => e.evidence).filter(Boolean))].join(" ／ "),
      confidence: list.length && best.purposeConfidence === "high" ? "high" : "low",
      sources: {
        unitNo: sourceOf("unitNo", unitNo), pages: list.find(e => e.pages)?.pagesSource || "",
        words: listSource(words), expressions: listSource(expressions), purpose: best.purposeSource || ""
      }
    };
  }
  function groupInfo(g) {
    if (!state.info.has(g.key)) state.info.set(g.key, mergeEnglish(g.items));
    return state.info.get(g.key);
  }
  const sourceText = value => value === "mixed" ? "教材に記載＋AIの推定" : SOURCE_LABELS[value] || "";
  // 入力欄（変更したら「確認・修正済み」にする。画面は描き直さず、入力中の文字を保つ）
  function englishField(info, key, label, { multiline = false, max = 160, placeholder = "" } = {}) {
    const wrap = document.createElement("label");
    wrap.className = "ur-en-field ur-en-" + key;
    const head = document.createElement("span");
    head.className = "ur-en-label";
    head.textContent = label;
    const badge = document.createElement("small");
    badge.className = "ur-en-source";
    const showSource = () => { badge.textContent = sourceText(info.sources[key]); badge.dataset.source = info.sources[key] || ""; };
    showSource();
    head.append(badge);
    const input = document.createElement(multiline ? "textarea" : "input");
    if (!multiline) input.type = "text";
    else input.rows = 2;
    input.maxLength = max; input.value = info[key] || ""; input.placeholder = placeholder; input.disabled = busy;
    input.setAttribute("enterkeyhint", "done");
    input.addEventListener("input", () => { info[key] = input.value; info.sources[key] = "user"; showSource(); });
    wrap.append(head, input);
    return wrap;
  }
  function englishTop(info) {
    const box = document.createElement("div");
    box.className = "ur-en ur-en-top";
    const bookLabel = document.createElement("label");
    bookLabel.className = "ur-en-field ur-en-textbook";
    bookLabel.append(Object.assign(document.createElement("span"), { className: "ur-en-label", textContent: "教科書" }));
    const select = document.createElement("select");
    const books = window.LearnerProfile ? LearnerProfile.textbooks() : [];
    select.append(new Option(books.length ? "（選ばない）" : "（目次は未登録）", ""), ...books.map(b => new Option(b.name, b.id)));
    select.value = books.some(b => b.id === info.textbookId) ? info.textbookId : "";
    select.disabled = busy || !books.length;
    select.addEventListener("change", () => { info.textbookId = select.value; });
    bookLabel.append(select);
    box.append(bookLabel, englishField(info, "unitNo", "単元番号", { max: 20, placeholder: "例：Unit 3" }), englishField(info, "pages", "ページ", { max: 40, placeholder: "例：30-35" }));
    return box;
  }
  function englishBottom(info) {
    const box = document.createElement("div");
    box.className = "ur-en ur-en-bottom";
    box.append(
      englishField(info, "words", "重要単語", { multiline: true, max: 400, placeholder: "例：apple, soccer, music" }),
      englishField(info, "expressions", "重要表現・文法", { multiline: true, max: 600, placeholder: "例：I like 〜." }),
      englishField(info, "purpose", "学習目的", { multiline: true, max: 160, placeholder: "例：好きなものを I like 〜. で伝え合えるようにする" })
    );
    const evidence = document.createElement("p");
    evidence.className = "ur-en-evidence";
    evidence.textContent = "判定の根拠：" + (info.evidence || (info.analyzed ? "（AIの説明なし）" : "まだ分析していません")) + (info.fromTag ? "（保存した分析）" : "");
    box.append(evidence);
    if (!info.analyzed || info.confidence !== "high" || !info.purpose) {
      const warn = document.createElement("p");
      warn.className = "ur-en-warn";
      warn.textContent = "⚠ 学習目的をはっきり判定できませんでした。単元名やページ番号、目次が写った写真を追加するか、撮り直すと正確になります。内容を確認・修正すれば、このまま作ることもできます。";
      box.append(warn);
    }
    return box;
  }
  // 問題作成に送る分析（参考データ）と、写真のタグに保存する分析
  function englishPlanData(info) {
    const book = window.LearnerProfile?.textbookById(info.textbookId);
    const split = (value, re) => String(value || "").split(re).map(x => x.normalize("NFKC").trim()).filter(Boolean);
    return {
      textbookId: book ? book.id : "", textbook: book ? book.name : "",
      unitNo: String(info.unitNo || "").trim().slice(0, 20), pages: String(info.pages || "").trim().slice(0, 40),
      words: split(info.words, /[,、，\n]/).slice(0, 12), expressions: split(info.expressions, /\n/).slice(0, 8),
      purpose: String(info.purpose || "").trim().slice(0, 160), evidence: String(info.evidence || "").slice(0, 200),
      purposeConfidence: info.confidence, sources: { ...info.sources }, confirmedAt: Date.now()
    };
  }
  function plan() {
    const active = groups().filter(g => g.items.some(m => m.status === "use"));
    const counts = allocateQuestions(active.length);
    return active.map((g, i) => ({ ...g, count: counts[i], use: g.items.filter(m => m.status === "use") }));
  }
  function render() {
    if (!state) return;
    urls.forEach(url => URL.revokeObjectURL(url)); urls = [];
    const thumb = m => { const img = document.createElement("img"); img.src = URL.createObjectURL(m.file); urls.push(img.src); img.alt = `写真${m.index}枚目`; return img; };
    const button = (label, handler, className) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = label;
      if (className) b.className = className;
      b.disabled = busy; b.addEventListener("click", () => { if (!busy) handler(); }); return b;
    };
    const planned = plan();
    const countByKey = new Map(planned.map(p => [p.key, p.count]));
    const total = planned.reduce((n, p) => n + p.count, 0);
    el("urSubject").textContent = SUBJECT_LABELS[state.subject] || "—";
    el("urDifficulty").textContent = difficultyLabel(state.difficulty) || "—";
    el("urMode").textContent = STUDY_MODE_LABELS[state.studyMode] || "—";
    el("urTotal").textContent = total + "問";
    el("urSkillRow").hidden = !state.skill;
    el("urSkill").textContent = state.skill === "listening" ? "聞く（リスニング）" : "";

    const excluded = state.materials.filter(m => m.status === "excluded");
    excludedBox.hidden = !excluded.length;
    excludedBox.replaceChildren();
    if (excluded.length) {
      excludedBox.append(Object.assign(document.createElement("strong"), { textContent: "今回は使わない教材" }));
      const ul = document.createElement("ul");
      for (const m of excluded) {
        const li = document.createElement("li");
        li.append(`写真${m.index}枚目：${m.reason}`);
        if (m.restorable) li.append(" ", button("元に戻す", () => { m.status = m.restoreTo; render(); }, "ur-restore"));
        ul.append(li);
      }
      excludedBox.append(ul);
    }

    unitsBox.replaceChildren();
    groups().forEach((g, gi) => {
      const card = document.createElement("section"); card.className = "ur-unit";
      const head = document.createElement("div"); head.className = "ur-unit-head";
      const label = document.createElement("label");
      label.append(`単元${gi + 1}の名前`);
      const input = document.createElement("input");
      input.type = "text"; input.maxLength = 40; input.value = g.name; input.disabled = busy;
      input.setAttribute("enterkeyhint", "done");
      input.addEventListener("change", () => rename(g.key, input.value));
      label.append(input);
      const count = document.createElement("div"); count.className = "ur-count";
      count.append(`${countByKey.get(g.key) || 0}問`);
      count.append(Object.assign(document.createElement("small"), { textContent: "出題数" }));
      head.append(label, count);
      const list = document.createElement("div"); list.className = "ur-materials";
      for (const m of g.items) {
        const box = document.createElement("div"); box.className = "ur-material";
        box.dataset.uncertain = String(m.status === "pending");
        const note = document.createElement("p");
        note.textContent = m.status === "pending" ? `写真${m.index}枚目：AIが判定しにくい教材です。使うか選んでね。` : `写真${m.index}枚目${m.fromTag ? "（保存したタグ）" : ""}`;
        box.append(thumb(m), note);
        if (m.status === "pending") box.append(button("この単元で使う", () => { m.status = "use"; render(); }, "ur-use"));
        box.append(button("除外する", () => {
          Object.assign(m, { restoreTo: m.status, status: "excluded", reason: "除外しました", restorable: true });
          render();
        }));
        list.append(box);
      }
      if (isEnglishReview()) {
        const info = groupInfo(g);
        const target = Object.assign(document.createElement("p"), { className: "ur-en-label ur-en-target", textContent: "対象の教材" });
        card.append(head, englishTop(info), target, list, englishBottom(info));
      } else card.append(head, list);
      unitsBox.append(card);
    });

    const pending = state.materials.some(m => m.status === "pending");
    message.textContent = state.error || (pending
      ? "確認が必要な教材があるよ。「この単元で使う」か「除外する」を選んでね。"
      : planned.length ? "" : "使える教材がないよ。教材をえらび直してね。");
    generateButton.disabled = busy || pending || !planned.length;
    el("unitReviewBack").disabled = busy;
    el("urBackBottom").disabled = busy;
  }
  // 単元名の修正。ほかの単元と同じ名前にしたら、一つの単元にまとめる。
  function rename(key, value) {
    if (!state) return;
    const name = value.normalize("NFKC").trim().slice(0, 40);
    if (!name) { state.error = "単元名を入れてね。"; render(); state.error = ""; return; }
    const next = unitKey(name);
    for (const m of state.materials) if (m.unitKey === key) m.unitKey = next;
    // 英語の確認内容は、まとめた先の単元にまだ無いときだけ引き継ぐ。
    if (state.info.has(key) && next !== key) { if (!state.info.has(next)) state.info.set(next, state.info.get(key)); state.info.delete(key); }
    if (!state.names.has(next) || next === key) state.names.set(next, name);
    state.error = "";
    render();
  }
  async function open({ snapshot, images, materials, difficulty }) {
    state = {
      snapshot, images, difficulty, subject: snapshot.subject, names: new Map(), error: "", studyMode: selectedStudyMode,
      info: new Map(),
      skill: snapshot.subject === "english" && document.querySelector('[data-english-skill="listen"][aria-pressed="true"]') ? "listening" : "",
      materials: snapshot.files.map((file, i) => {
        const a = materials[i] || {};
        const m = { index: i + 1, file, subject: a.subject, restorable: false, fromTag: Boolean(a.fromTag),
          ...(a.english ? { english: a.english, englishFromTag: Boolean(a.englishFromTag) } : {}) };
        const unit = a.readable && a.unit ? a.unit : `教材${i + 1}の単元`;
        m.unitKey = unitKey(unit);
        m.unitName = unit;
        if (!a.readable) Object.assign(m, { status: "excluded", reason: "文字を読み取れませんでした。撮り直してね。" });
        else if (a.subject !== snapshot.subject && a.subject !== "unknown" && a.subjectConfidence === "high") {
          Object.assign(m, { status: "excluded", reason: `${SUBJECT_LABELS[a.subject] || "別の教科"}の教材のため除外しました${a.fromTag ? "（保存したタグ）" : ""}`, differentSubject: true });
        } else if ((a.subject !== snapshot.subject && a.subjectConfidence !== "high") || a.unitConfidence !== "high" || !a.unit) {
          m.status = "pending";
        } else m.status = "use";
        return m;
      })
    };
    // 同じ単元はAIが付けた最初の名前でまとめる。
    for (const m of state.materials) if (!state.names.has(m.unitKey)) state.names.set(m.unitKey, m.unitName);
    const different = state.materials.filter(m => m.differentSubject);
    const remaining = state.materials.some(m => m.status !== "excluded");
    if (different.length && !(await confirmExcluded(different, remaining))) {
      close();
      photoMessage.textContent = "選んだ教科の教材の写真をえらび直してね。";
      return;
    }
    render();
    show(true);
  }
  async function generateQuestions() {
    if (!state || busy) return;
    const planned = plan();
    if (!planned.length || state.materials.some(m => m.status === "pending")) return;
    const { snapshot, subject, difficulty, studyMode, skill } = state;
    // 英語：確認・修正した教材分析（学習目的など）を、問題作成の参考データにし、写真のタグにも保存する。
    const enData = subject === "english" ? new Map(planned.map(p => [p.key, englishPlanData(groupInfo(p))])) : null;
    // 単元の順に写真を並べ、各単元が何枚目の写真を使うかを送る。
    const images = [], usedFiles = [];
    const unitPlan = planned.map(p => ({
      unit: p.name, count: p.count,
      ...(enData ? { analysis: (({ textbook, unitNo, pages, words, expressions, purpose }) => ({ textbook, unitNo, pages, words, expressions, purpose }))(enData.get(p.key)) } : {}),
      images: p.use.sort((a, b) => a.index - b.index).map(m => { images.push(state.images[m.index - 1]); usedFiles.push(m.file); return images.length; })
    }));
    const previous = (snapshot.problems || []).slice(-20).map(p => p.slice(0, 200));
    const hobby = snapshot.hobby + (previous.length ? "\n前回と違う問題を、同じ教材の範囲で作ってください。既出の問題：" + JSON.stringify(previous) : "");
    const englishFormats = subject === "english"
      ? [...document.querySelectorAll('[name="englishFormat"]:checked')].map(input => input.value)
      : [];
    const listening = subject === "english" &&
      Boolean(document.querySelector('[data-english-skill="listen"][aria-pressed="true"]'));
    // 確認・修正した教科と単元を、写真ごとの正式なタグとして保存する（写真そのものは変更しない）。
    materialBuilder.confirmTags(planned.flatMap(p => p.use.map(m => ({ file: m.file, subject, unit: p.name, ...(enData ? { english: enData.get(p.key) } : {}) }))));
    show(false);
    question.replaceChildren();
    setBusy(true);
    const run = generationRun.start(300000);
    const stop = startElapsed();
    try {
      const response = await fetch("/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hobby, images, displayMode: displayMode.value, subject, englishFormats, listening, difficulty, plan: unitPlan,
          // 学年（設定画面の学年）はすべての教科で送る。英語では教材分析の参考に、ほかの教科では問題の整理（記録）だけに使う。
          ...(window.LearnerProfile?.grade() ? { grade: LearnerProfile.grade() } : {}) }),
        signal: run.controller.signal
      });
      const data = await readJsonResponse(response, "問題を作成できませんでした。");
      generationRun.check(run);
      let result;
      try { result = JSON.parse(data.question); }
      catch { throw new Error("問題の形式を読めませんでした。もう一度作成してください。"); }
      // 単元ごとの問題数と合計数が指定どおりかを画面側でも確認する。
      if (Array.isArray(result.questions) && result.questions.length) {
        const mismatch = unitPlan.filter(u => result.questions.filter(q => q.unit === u.unit).length !== u.count);
        if (mismatch.length && !String(result.notice || "").includes("問題数")) {
          result.notice = [result.notice, "単元ごとの問題数が指定と一致しませんでした（" +
            mismatch.map(u => `${u.unit}：${result.questions.filter(q => q.unit === u.unit).length}／${u.count}問`).join("、") + "）。"].filter(Boolean).join("\n");
        }
      }
      showQuestions(result, listening, subject, { mode: studyMode, skill: listening ? "listening" : skill });
      // 新しい教材は使った写真だけを保存する。保存済みの教材は写真を変えない。
      const saved = { ...snapshot, subject, files: snapshot.id ? snapshot.files : usedFiles };
      reset(); // 問題へのスクロールを保つため、画面は切り替え済みのまま状態だけ消す
      await materialBuilder.remember(saved, result);
    } catch (error) {
      stop();
      setBusy(false);
      if (run.cancelled) {
        // 中止：教材選択画面に戻る（写真・教科・難易度・学習方法はそのまま）。
        close();
        photoMessage.textContent = GENERATION_CANCELLED_MESSAGE;
        photoMessage.scrollIntoView({ block: "center", behavior: "instant" });
        return;
      }
      state.error = generationErrorText(run, error) + " もう一度「この内容で問題を作る」を押してね。";
      render();
      show(true);
      state.error = "";
      return;
    } finally {
      generationRun.finish(run);
      stop();
      if (busy) setBusy(false);
    }
  }
  generateButton.addEventListener("click", generateQuestions);
  el("unitReviewBack").addEventListener("click", () => { if (!busy) close(); });
  el("urBackBottom").addEventListener("click", () => { if (!busy) close(); });
  window.closeUnitReview = () => { if (state) close(); };
  return { open, close, render, isOpen: () => Boolean(state) };
})();

let generateStarting = false;
generate.addEventListener("click", async () => {
  // 二重送信を防ぐ（作成中・準備中は受け付けない）。
  if (busy || generateStarting) return;
  if (!selectedDifficulty) {
    photoMessage.textContent = "むずかしさ（基礎・応用・チャレンジ）を選んでね。";
    document.getElementById("difficultySection").scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  let snapshot;
  generateStarting = true;
  try { snapshot = await materialBuilder.request(); }
  catch (error) { photoMessage.textContent = error.message; return; }
  finally { generateStarting = false; }
  // request() の待機中に重複クリックされた場合は一度だけ送信する。
  if (busy) return;
  // 学習記録に必ず教科が残るよう、教科がわからない教材は選んでいる教科で作る（どちらも無ければ作らない）。
  if (normalizeReportSubject(snapshot.subject) === "unknown") {
    const chosen = document.getElementById("subject").value;
    if (normalizeReportSubject(chosen) === "unknown") { photoMessage.textContent = "はじめに教科を選んでね。"; return; }
    snapshot = { ...snapshot, subject: chosen };
  }
  photoMessage.textContent = "";
  question.replaceChildren();
  setBusy(true);
  const run = generationRun.start(120000);
  const stop = startElapsed("教材の教科と単元を確認しています…");
  let analysis;
  try {
    const images = await readImagesAsDataUrls(snapshot.files);
    generationRun.check(run);
    // 確認済みのタグがある写真は保存した教科・単元を使い、タグのない写真だけをAIで判定する。
    const tagged = snapshot.files.map(file => materialBuilder.tagOf(file));
    // 英語では、教材分析（学習目的・重要単語など）が保存されていない英語の写真も分析する。
    const english = snapshot.subject === "english";
    const needs = tagged.map(tag => !tag || (english && tag.subject === "english" && !tag.english));
    const unknown = images.filter((_, i) => needs[i]);
    let judged = [];
    if (unknown.length) {
      // タグのない教材の教科・単元を1回のAPI呼び出しでまとめて判定する（英語は学年と登録した目次を補助情報にする）。
      const profile = english && window.LearnerProfile ? { subject: "english", grade: LearnerProfile.grade(), textbooks: LearnerProfile.forAnalysis() } : {};
      const response = await fetch("/analyze-materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: unknown, ...profile }),
        signal: run.controller.signal
      });
      const data = await readJsonResponse(response, "教材を判定できませんでした。");
      generationRun.check(run);
      if (!Array.isArray(data.materials) || data.materials.length !== unknown.length) throw new Error("教材の判定結果を確認できませんでした。");
      judged = data.materials;
    }
    let next = 0;
    const materials = tagged.map((tag, i) => {
      const judgedItem = needs[i] ? judged[next++] : null;
      if (!tag) return judgedItem;
      // 確認済みのタグの教科・単元を優先し、英語の分析だけを新しい結果から使う。
      const englishInfo = tag.english || judgedItem?.english;
      return { readable: true, subject: tag.subject, subjectConfidence: "high", unit: tag.unit, unitConfidence: "high", fromTag: true,
        ...(englishInfo ? { english: englishInfo, englishFromTag: Boolean(tag.english) } : {}) };
    });
    analysis = { snapshot, images, materials, difficulty: selectedDifficulty };
  } catch (error) {
    photoMessage.textContent = run.cancelled ? GENERATION_CANCELLED_MESSAGE
      : generationErrorText(run, error) + " 写真と入力内容は残っています。もう一度お試しください。";
  } finally {
    generationRun.finish(run);
    stop();
    setBusy(false);
  }
  if (analysis && !run.cancelled && !run.timedOut) await unitReview.open(analysis);
});
// 学習レポートを開く
// topHome：新しいトップ画面。home：既存のトップ（「勉強する」から開く学習の選択）
const VIEWS = ["topHome", "home", "builder", "report", "pastProblems", "settingsPanel", "studyAdvice"];
const NAV_IDS = { topHome: "navHome", home: "navHome", builder: "navBuild", report: "navReport", studyAdvice: "navReport", pastProblems: "navReport", settingsPanel: "navSettings" };
function showView(which) {
  VIEWS.forEach(id => { document.getElementById(id).hidden = id !== which; });
  new Set(Object.values(NAV_IDS)).forEach(id => {
    const btn = document.getElementById(id);
    if (id === NAV_IDS[which]) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (which === "home") { refreshDashboard(); updateHomeAction(); }
  if (which === "topHome") { updateHomeAction(); window.TopHome?.render(); }
  if (which === "report") refreshReport();
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}
function readHistory() {
  try { const h = JSON.parse(localStorage.getItem("studyHistory") || "[]"); return Array.isArray(h) ? h : []; }
  catch { return []; }
}
const pastProblemsList = document.getElementById("pastProblemsList");
// 学習記録を1件削除する。おうちポイントの台帳には触れない（ポイント・花・二重加算の防止・解き直しの回数制限はそのまま）。
// 削除できなかったときは、削除したように表示しない。
function deleteStudyRecord(record, label) {
  if (!window.confirm(`${label}の記録を削除しますか？\n解いた問題と結果が消えます。おうちポイントと花はそのままです。`)) return;
  let history;
  try {
    history = JSON.parse(localStorage.getItem("studyHistory") || "[]");
    if (!Array.isArray(history)) throw new Error("format");
  } catch {
    window.alert("削除できませんでした。もう一度試してください。");
    return;
  }
  const index = history.findIndex(item => item && item.date === record.date && (item.attemptId || "") === (record.attemptId || "") &&
    item.total === record.total && item.correct === record.correct);
  if (index < 0) {
    window.alert("この記録は見つかりませんでした。");
    renderPastProblems();
    return;
  }
  history.splice(index, 1);
  try {
    localStorage.setItem("studyHistory", JSON.stringify(history));
  } catch {
    window.alert("削除できませんでした。もう一度試してください。");
    return;
  }
  renderPastProblems();
  document.getElementById("pastProblemsTitle").focus({ preventScroll: true });
}
function renderPastProblems() {
  const records = readHistory()
    .filter(record => record && Number.isFinite(Date.parse(record.date)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  pastProblemsList.replaceChildren();
  if (!records.length) {
    pastProblemsList.textContent = "まだ学習の記録がないよ。問題を解くとここに表示されるよ。";
    return;
  }
  const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });
  records.forEach(record => {
    const attempt = document.createElement("details");
    attempt.className = "panel";
    const title = document.createElement("summary");
    title.textContent = `${dateFormat.format(new Date(record.date))}　${record.correct}／${record.total}問 正解` +
      (difficultyLabel(record.difficulty) ? `　${difficultyLabel(record.difficulty)}` : "");
    attempt.append(title);
    // 開いた中の一番下に「この記録を削除」を置く
    const addDelete = () => {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tb-delete history-delete";
      remove.textContent = "この記録を削除";
      remove.addEventListener("click", () => deleteStudyRecord(record, dateFormat.format(new Date(record.date))));
      attempt.append(remove);
    };
    // 問題文や図は、その回を開いたときに表示する。
    attempt.addEventListener("toggle", function loadReview() {
      if (!attempt.open) return;
      attempt.removeEventListener("toggle", loadReview);
      if (!Array.isArray(record.review) || !record.review.length) {
        const note = document.createElement("p");
        note.textContent = "この回は成績のみ保存されています。";
        attempt.append(note);
        addDelete();
        return;
      }
      record.review.forEach((item, index) => {
        const card = document.createElement("section");
        const heading = document.createElement("h3");
        const correct = record.units?.[index]?.correct;
        heading.textContent = `問題 ${index + 1}` + (correct === false ? "　要復習" : correct === true ? "　正解" : "");
        if (correct === false) heading.className = "review-missed";
        const problem = document.createElement("p");
        problem.textContent = item.problem;
        card.append(heading);
        const metaText = questionMetaText(item);
        if (metaText) {
          const meta = document.createElement("p");
          meta.className = "review-meta";
          meta.textContent = metaText;
          card.append(meta);
        }
        card.append(problem);
        const diagram = createDiagram(item.diagram);
        if (diagram) card.append(diagram);
        if (item.choices?.length) {
          const choices = document.createElement("ol");
          item.choices.forEach(choice => {
            const option = document.createElement("li");
            option.textContent = choice;
            choices.append(option);
          });
          card.append(choices);
        }
        const answer = document.createElement("p");
        answer.textContent = "正解　" + item.answer;
        const explanation = document.createElement("p");
        explanation.textContent = item.explanation;
        if (item.audioText) {
          const transcript = document.createElement("p");
          transcript.textContent = "聞いた英文　" + item.audioText;
          card.append(transcript, makeEnglishAudioButton(item.audioText));
        }
        card.append(answer, explanation);
        attempt.append(card);
      });
      addDelete();
    });
    pastProblemsList.append(attempt);
  });
}
document.getElementById("pastProblemsBack").addEventListener("click", () => {
  showView("report");
  document.getElementById("reportTitle").focus({ preventScroll: true });
});
let dashboardPeriod = "day";
let periodOffset = 0;
function getPeriodWindow() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(today), end = new Date(today);
  const label = { day: "今日", week: "今週", month: "今月", all: "すべての期間" };
  if (dashboardPeriod === "all") return { start: null, end: null, name: label.all };
  if (dashboardPeriod === "day") {
    start.setDate(start.getDate() + periodOffset); end.setTime(start.getTime()); end.setDate(end.getDate() + 1);
    return { start, end, name: periodOffset === 0 ? label.day : `${start.getMonth() + 1}月${start.getDate()}日` };
  }
  if (dashboardPeriod === "week") {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + periodOffset * 7);
    end.setTime(start.getTime()); end.setDate(end.getDate() + 7);
    return { start, end, name: periodOffset === 0 ? label.week : `${start.getMonth() + 1}/${start.getDate()}〜${new Date(end.getTime() - 86400000).getMonth() + 1}/${new Date(end.getTime() - 86400000).getDate()}` };
  }
  start.setDate(1); start.setMonth(start.getMonth() + periodOffset);
  end.setTime(start.getTime()); end.setMonth(end.getMonth() + 1);
  return { start, end, name: periodOffset === 0 ? label.month : `${start.getFullYear()}年${start.getMonth() + 1}月` };
}
function selectedHistory() {
  const period = getPeriodWindow();
  return readHistory().filter(r => {
    const date = new Date(r.date);
    return Number.isFinite(date.getTime()) && (!period.start || (date >= period.start && date < period.end));
  });
}
function calculateStats(records) {
  const total = records.reduce((n, r) => n + (Number(r.total) || 0), 0);
  const correct = records.reduce((n, r) => n + (Number(r.correct) || 0), 0);
  const units = new Map();
  records.forEach(r => (Array.isArray(r.units) ? r.units : []).forEach(u => {
    const name = String(u.name || "単元未設定"); const value = units.get(name) || { total: 0, correct: 0 };
    value.total++; if (u.correct === true) value.correct++; units.set(name, value);
  }));
  return { total, correct, rate: total ? Math.round(correct / total * 100) : null, units };
}
function refreshDashboard() {
  const stats = calculateStats(selectedHistory());
  document.getElementById("homeCount").textContent = stats.total;
  document.getElementById("homeRate").textContent = stats.rate === null ? "—" : stats.rate;
  document.getElementById("rateUnit").textContent = stats.rate === null ? "" : " %";
  document.getElementById("periodLabel").textContent = getPeriodWindow().name;
  document.getElementById("periodNext").disabled = periodOffset === 0 || dashboardPeriod === "all";
  document.getElementById("periodPrev").disabled = dashboardPeriod === "all";
  document.querySelectorAll(".period-btn").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.period === dashboardPeriod)));
  const target = document.getElementById("homeUnits"); target.replaceChildren();
  if (!stats.units.size) { const p = document.createElement("p"); p.className = "empty-record"; p.textContent = "この期間の単元別記録はまだないよ。問題にチャレンジしよう！"; target.append(p); return; }
  [...stats.units.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 5).forEach(([name, v]) => {
    const rate = Math.round(v.correct / v.total * 100);
    const card = document.createElement("div"); card.className = "unit-row";
    const left = document.createElement("div"), title = document.createElement("div"), track = document.createElement("div"), fill = document.createElement("div"), info = document.createElement("div");
    title.className = "unit-title"; title.textContent = name;
    track.className = "progress-track"; fill.className = "progress-fill"; fill.style.width = rate + "%"; track.append(fill); left.append(title, track);
    info.className = "unit-info"; info.textContent = `${rate}%　${v.correct}/${v.total}問`;
    card.append(left, info); target.append(card);
  });
}
function refreshReport() {
  const data = calculateStats(selectedHistory());
  const panel = document.querySelector("#report .panel");
  if (!panel) return;
  const ps = panel.querySelectorAll("p");
  if (ps[0]) ps[0].textContent = `${getPeriodWindow().name}の問題数：${data.total}問`;
  if (ps[1]) ps[1].textContent = `正解率：${data.rate === null ? "記録なし" : data.rate + "％"}`;
}
document.querySelectorAll(".period-btn").forEach(b => b.addEventListener("click", () => { dashboardPeriod = b.dataset.period; periodOffset = 0; refreshDashboard(); }));
document.getElementById("periodPrev").addEventListener("click", () => { periodOffset--; refreshDashboard(); });
document.getElementById("periodNext").addEventListener("click", () => { periodOffset = Math.min(0, periodOffset + 1); refreshDashboard(); });
document.getElementById("settingsOpen").addEventListener("click", () => showView("settingsPanel"));
document.getElementById("settingsClose").addEventListener("click", () => showView("topHome"));
document.getElementById("navHome").addEventListener("click", () => showView("topHome"));
// 問題画面・結果画面の共通メニュー（右上）。画面を移っても解答途中の内容はそのまま残る。
{
  const menu = document.getElementById("quizMenu");
  const close = () => { if (menu.open) menu.close(); };
  const go = {
    home: () => showView("topHome"),
    report: () => document.getElementById("navReport").click(),
    unitAnalysis: () => showView("unitAnalysis"),
    pastProblems: () => document.getElementById("openPastProblems").click(),
    studyAdvice: () => document.getElementById("openStudyAdvice").click(),
    settings: () => document.getElementById("navSettings").click()
  };
  document.getElementById("quizMenuOpen").addEventListener("click", () => {
    // リスニングの再生・カウントダウン中なら止める（再生回数には数えない）
    window.ListeningPlayer?.stopAll();
    if (typeof menu.showModal === "function") menu.showModal(); else menu.setAttribute("open", "");
  });
  document.getElementById("quizMenuClose").addEventListener("click", close);
  menu.querySelectorAll("[data-quiz-go]").forEach(button => button.addEventListener("click", () => {
    close();
    go[button.dataset.quizGo]?.();
  }));
  document.getElementById("quizMenuQuit").addEventListener("click", () => {
    if (learningStage !== "active") return close();
    const label = currentStudyMode === "test" ? "テストを終了しますか？" : "問題をやめますか？";
    if (!window.confirm(label + "\n途中の答えは保存されません。")) return;
    close();
    window.speechSynthesis?.cancel();
    learningStage = "empty";
    question.replaceChildren();
    updateHomeAction();
    showView("topHome");
  });
}
document.getElementById("navBuild").addEventListener("click", () => {
  // 結果を見終えたあとは、新しい問題を作る画面に戻す（記録は保存済み）。解答途中なら問題画面に戻る。
  if (learningStage === "complete" && !busy) {
    learningStage = "empty";
    question.replaceChildren();
    updateHomeAction();
  }
  showView("builder");
});
document.getElementById("navReport").addEventListener("click", () => showView("report"));
document.getElementById("navSettings").addEventListener("click", () => showView("settingsPanel"));
// 既存の画面遷移とナビ状態をそろえる
// 過去のクリック処理が実行された後、同じ画面を有効にする
document.getElementById("goHome").addEventListener("click", () => showView("topHome"));
document.getElementById("reportHome").addEventListener("click", () => showView("topHome"));
document.getElementById("studyReport").addEventListener("click", () => showView("report"));
refreshDashboard();
// 学習内容ごとの履歴を使い、最新の学習日の正解率で画像を選ぶ。
const reportState = { period: 'day', subject: 'all', offset: 0, topic: null };
const reportSubjectAliases = new Map([
  ['japanese', 'japanese'], ['国語', 'japanese'],
  ['math', 'math'], ['算数', 'math'], ['数学', 'math'], ['算数・数学', 'math'],
  ['science', 'science'], ['理科', 'science'],
  ['social', 'social'], ['社会', 'social'],
  ['english', 'english'], ['英語', 'english']
]);

function normalizeReportSubject(subject) {
  const name = typeof subject === 'string' ? subject.normalize('NFKC').trim().toLowerCase() : '';
  return reportSubjectAliases.get(name) ?? 'unknown';
}
const reportDateFormat = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric' });

function reportBucket(date, period) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  if (period === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  if (period === 'month') start.setDate(1);
  return start;
}

function reportMoveBucket(date, period, count) {
  const next = new Date(date);
  if (period === 'month') next.setMonth(next.getMonth() + count);
  else next.setDate(next.getDate() + (period === 'week' ? 7 : 1) * count);
  return next;
}

function reportTopics(history, selectedSubject) {
  const topics = new Map();
  for (const record of history) {
    if (!record?.date) continue;
    const date = new Date(record.date);
    if (!Number.isFinite(+date)) continue;
    const subject = normalizeReportSubject(record.subject);
    if (selectedSubject !== 'all' && selectedSubject !== subject) continue;
    function add(name, total, correct) {
      const key = JSON.stringify([subject, name]);
      const topic = topics.get(key) ?? { key, name, subject, latest: 0, days: new Map() };
      const day = +reportBucket(date, 'day');
      const bucket = topic.days.get(day) ?? { total: 0, correct: 0 };
      bucket.total += total;
      bucket.correct += correct;
      topic.days.set(day, bucket);
      topic.latest = Math.max(topic.latest, +date);
      topics.set(key, topic);
    }
    const details = Array.isArray(record.units) ? record.units.filter(unit => typeof unit?.correct === 'boolean') : [];
    for (const unit of details) {
      const name = typeof unit.name === 'string' ? unit.name.trim() : '';
      add(!name || name === '単元未設定' ? '学習内容未設定' : name, 1, Number(unit.correct));
    }
    const remainder = Number(record.total) - details.length;
    if (Number.isSafeInteger(remainder) && remainder > 0) {
      const correct = (Number(record.correct) || 0) - details.filter(unit => unit.correct).length;
      add('学習内容未設定', remainder, Math.min(remainder, Math.max(0, correct)));
    }
  }
  return [...topics.values()].sort((a, b) => b.latest - a.latest || a.name.localeCompare(b.name, 'ja'));
}

const reportRatings = ['GOOD', 'VERY GOOD', 'GREAT'];
function reportRating(correct, total) {
  return total > 0 ? Math.min(4, Math.floor(correct * 5 / total)) : null;
}

function reportSeries(topic, period, offset) {
  const grouping = period === 'all' ? 'day' : period;
  const buckets = new Map();
  for (const [day, data] of topic.days) {
    const key = +reportBucket(new Date(day), grouping);
    const bucket = buckets.get(key) ?? { total: 0, correct: 0 };
    bucket.total += data.total;
    bucket.correct += data.correct;
    buckets.set(key, bucket);
  }
  const keys = [...buckets.keys()].sort((a, b) => a - b);
  if (period === 'all') return { dates: keys.map(key => new Date(key)), buckets, canGoBack: false };
  const last = reportMoveBucket(new Date(keys.at(-1)), grouping, offset * 7);
  const dates = Array.from({ length: 7 }, (_, index) => reportMoveBucket(last, grouping, index - 6));
  return { dates, buckets, canGoBack: +dates[0] > keys[0] };
}

const reportTopicButtons = document.getElementById('reportTopics');
const reportCard = document.getElementById('reportTrend');
const reportChart = document.getElementById('reportChart');
const reportDateControls = document.getElementById('reportDateControls');

function drawReportChart(dates, buckets, period) {
  const namespace = 'http://www.w3.org/2000/svg';
  const chart = document.createElementNS(namespace, 'svg');
  const width = Math.max(340, dates.length * 48 + 73);
  const left = 37, right = width - 36, top = 31, bottom = 258;
  const step = (right - left) / dates.length;
  const maximum = dates.reduce((max, date) => Math.max(max, buckets.get(+date)?.total ?? 0), 0);
  const scale = Math.max(4, Math.ceil(maximum / 4) * 4);
  const description = [];
  function shape(name, attrs, label) {
    const node = document.createElementNS(namespace, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (label !== undefined) node.textContent = label;
    chart.append(node);
    return node;
  }
  function text(x, y, label, attrs = {}) {
    shape('text', { x, y, 'text-anchor': 'middle', fill: '#415878', 'font-size': 11, ...attrs }, label);
  }
  chart.setAttribute('viewBox', `0 0 ${width} ${bottom + 35}`);
  chart.setAttribute('role', 'img');
  if (period === 'all') chart.style.minWidth = width + 'px';
  for (let i = 0; i <= 4; i++) {
    const y = bottom - i * (bottom - top) / 4;
    shape('line', { x1: left, x2: right, y1: y, y2: y, stroke: '#cfe3ef' });
    text(left - 6, y + 4, scale * i / 4, { 'text-anchor': 'end' });
    text(right + 4, y + 4, i * 25 + '%', { 'text-anchor': 'start' });
  }
  const points = [];
  dates.forEach((date, index) => {
    const x = left + (index + .5) * step;
    const label = period === 'month' ? (date.getMonth() + 1) + '月' : reportDateFormat.format(date);
    text(x, bottom + 19, label);
    const bucket = buckets.get(+date);
    if (!bucket) {
      points.push(null);
      return;
    }
    const rate = 100 * bucket.correct / bucket.total;
    const height = (bottom - top) * bucket.total / scale;
    const barWidth = Math.min(30, step * .64);
    shape('rect', { x: x - barWidth / 2, y: bottom - height, width: barWidth, height, rx: 5, fill: '#fa7461' });
    text(x, bottom - height / 2 + 4, bucket.total, { fill: '#222047', 'font-weight': 700 });
    points.push({ x, y: bottom - rate * (bottom - top) / 100, rate });
    description.push(`${label}、${bucket.total}問、正解率${Math.round(rate)}%`);
  });
  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (!point || !previous) return;
    if (period === 'all' && +reportMoveBucket(dates[index - 1], 'day', 1) !== +dates[index]) return;
    shape('line', { x1: previous.x, y1: previous.y, x2: point.x, y2: point.y, stroke: '#0079cc', 'stroke-width': 2.5 });
  });
  for (const point of points) {
    if (!point) continue;
    shape('circle', { cx: point.x, cy: point.y, r: 3.5, fill: 'white', stroke: '#0079cc', 'stroke-width': 2 });
    text(point.x, point.y - 8, Math.round(point.rate) + '%', { fill: '#006eb9', 'font-weight': 750 });
  }
  chart.setAttribute('aria-label', description.join('。') || 'この期間の記録はありません');
  reportChart.replaceChildren(chart);
  reportChart.scrollLeft = period === 'all' ? reportChart.scrollWidth : 0;
}

function renderStudyReport() {
  const topics = reportTopics(readHistory(), reportState.subject);
  const topic = topics.find(item => item.key === reportState.topic) ?? topics[0];
  reportState.topic = topic?.key ?? null;
  document.querySelectorAll('[data-report-period], [data-report-subject]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.reportPeriod === reportState.period || button.dataset.reportSubject === reportState.subject));
  });
  const previousScroll = reportTopicButtons.scrollLeft;
  const selectedButton = document.activeElement?.dataset.reportTopic;
  reportTopicButtons.replaceChildren(...topics.map(item => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.reportTopic = item.key;
    const duplicate = topics.some(other => other.name === item.name && other.key !== item.key);
    const subjectLabel = document.querySelector(`[data-report-subject="${item.subject}"]`)?.textContent.trim();
    button.textContent = duplicate && subjectLabel ? `${item.name}（${subjectLabel}）` : item.name;
    button.setAttribute('aria-pressed', String(item === topic));
    return button;
  }));
  reportTopicButtons.scrollLeft = previousScroll;
  if (selectedButton) [...reportTopicButtons.children].find(button => button.dataset.reportTopic === selectedButton)?.focus({ preventScroll: true });
  reportCard.hidden = !topic;
  document.getElementById('reportEmpty').hidden = Boolean(topic);
  if (!topic) return;
  const latest = topic.days.get(+reportBucket(new Date(topic.latest), 'day'));
  const index = reportRating(latest.correct, latest.total);
  const badge = document.getElementById('reportRating');
  const needsHelp = index < 2;
  badge.toggleAttribute('data-help', needsHelp);
  badge.src = document.getElementById(`report-rating-${needsHelp ? 'help' : index}`).dataset.src;
  badge.alt = needsHelp ? 'わからないところは先生に聞いてみよう。' : reportRatings[index - 2];
  badge.title = `直近の学習日の正解率 ${(100 * latest.correct / latest.total).toFixed(1).replace(/\.0$/, '')}%`;
  document.getElementById('reportTrendTitle').textContent = `「${topic.name}」の学習の変化`;
  const { dates, buckets, canGoBack } = reportSeries(topic, reportState.period, reportState.offset);
  reportDateControls.hidden = reportState.period === 'all';
  const format = date => reportState.period === 'month' ? `${date.getFullYear()}年${date.getMonth() + 1}月` : reportDateFormat.format(date);
  document.getElementById('reportDate').textContent = `${format(dates[0])}〜${format(dates.at(-1))}`;
  document.getElementById('reportPrevious').disabled = !canGoBack;
  document.getElementById('reportNext').disabled = reportState.offset === 0;
  drawReportChart(dates, buckets, reportState.period);
}

reportTopicButtons.addEventListener('click', event => {
  const button = event.target.closest('[data-report-topic]');
  if (!button) return;
  reportState.topic = button.dataset.reportTopic;
  reportState.offset = 0;
  renderStudyReport();
});
document.querySelectorAll('[data-report-period]').forEach(button => button.addEventListener('click', () => {
  reportState.period = button.dataset.reportPeriod;
  reportState.offset = 0;
  renderStudyReport();
}));
document.querySelectorAll('[data-report-subject]').forEach(button => button.addEventListener('click', () => {
  reportState.subject = button.dataset.reportSubject;
  reportState.topic = null;
  reportState.offset = 0;
  reportTopicButtons.scrollLeft = 0;
  renderStudyReport();
}));
document.getElementById('reportPrevious').addEventListener('click', () => {
  reportState.offset--;
  renderStudyReport();
});
document.getElementById('reportNext').addEventListener('click', () => {
  reportState.offset++;
  renderStudyReport();
});
// 既存の showView を保持しつつ、レポート表示時だけグラフを更新
const originalShowViewForReport = showView;
showView = function (which) { originalShowViewForReport(which); if (which === 'report') renderStudyReport(); if (which === 'studyAdvice') renderStudyAdvice(); };
// 単元分析の追加。既存の問題生成・学習レポートの処理は変更しない。
const uaState = { period: 'day' };
function uaRecordWindow(period) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (period === 'all') return null;
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period === 'month') start.setDate(1);
  return start;
}
function uaSelectedRecords() {
  const start = uaRecordWindow(uaState.period);
  return readHistory().filter(record => {
    const d = new Date(record.date);
    return Number.isFinite(d.getTime()) && (!start || d >= start);
  });
}
function uaUnitTotals(records) {
  // 記録の units 配列を基準に集計する。異なる単元名は混ぜない。
  const map = new Map();
  records.forEach(record => {
    if (!Array.isArray(record.units)) return;
    record.units.forEach(u => {
      const name = (typeof u.name === 'string' && u.name.trim()) ? u.name.trim() : '単元未設定';
      const stat = map.get(name) || { name, total: 0, correct: 0 };
      stat.total += 1;
      if (u.correct === true) stat.correct += 1;
      // 難易度ごとの問題数（難易度の記録がある問題だけ数える）
      if (difficultyLabel(u.difficulty)) {
        stat.levels = stat.levels || {};
        stat.levels[u.difficulty] = (stat.levels[u.difficulty] || 0) + 1;
      }
      map.set(name, stat);
    });
  });
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ja'));
}
function uaSvg(units) {
  const count = Math.max(1, units.length), slot = 85, left = 43, top = 26, height = 230, bottom = 48;
  const width = Math.max(350, left + count * slot + 28), maxVal = Math.max(5, ...units.map(u => u.total));
  const max = Math.ceil(maxVal / 5) * 5;
  const yCount = n => top + height - (n / max) * height;
  const yRate = n => top + height - (n / 100) * height;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const p = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${top + height + bottom}" viewBox="0 0 ${width} ${top + height + bottom}" aria-hidden="true">`];
  for (let i = 0; i <= 4; i++) {
    const v = max * i / 4, y = yCount(v);
    p.push(`<line x1="${left}" y1="${y}" x2="${width - 13}" y2="${y}" stroke="#d5e6f4"/>`);
    p.push(`<text x="${left - 8}" y="${y + 4}" text-anchor="end" fill="#435b75" font-size="11">${Number.isInteger(v) ? v : v.toFixed(1)}</text>`);
  }
  let line = '';
  units.forEach((u, i) => {
    const x = left + slot * i + slot / 2, y = yCount(u.total), rate = Math.round(u.correct / u.total * 100);
    p.push(`<rect x="${x - 18}" y="${y}" width="36" height="${top + height - y}" rx="5" fill="#f76595"/>`);
    p.push(`<text x="${x}" y="${top + height + 23}" font-size="12" fill="#243c59" text-anchor="middle">${esc(u.name.length > 6 ? u.name.slice(0, 5) + '…' : u.name)}</text>`);
    const point = `${x},${yRate(rate)}`; line += (line ? ' ' : '') + point;
  });
  if (units.length) {
    p.push(`<polyline points="${line}" fill="none" stroke="#36adea" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`);
    units.forEach((u, i) => {
      const x = left + slot * i + slot / 2, rate = u.correct / u.total * 100, y = yRate(rate);
      p.push(`<circle cx="${x}" cy="${y}" r="5" fill="white" stroke="#36adea" stroke-width="3"/>`);
    });
  }
  p.push('</svg>'); return p.join('');
}
function uaAdvice(units) {
  if (!units.length) return 'まだこの期間の学習記録がないよ。問題にチャレンジして記録を増やそう！';
  const total = units.reduce((a, u) => a + u.total, 0);
  const eligible = units.filter(u => u.total >= 3);
  if (!eligible.length) return `${total}問にチャレンジしたね！ もう少し解くと、単元の得意・苦手が見えてくるよ。`;
  const low = [...eligible].sort((a, b) => a.correct / a.total - b.correct / b.total)[0];
  const high = [...eligible].sort((a, b) => b.correct / b.total - a.correct / a.total)[0];
  if (low === high) return `「${low.name}」にチャレンジできたね！ 解いた問題を見返して、少しずつ理解を深めよう。`;
  return `「${high.name}」は正解が多いね！ 「${low.name}」は解説を見直して、またチャレンジしてみよう。`;
}
async function requestStudyAdvice(units) {
  const response = await fetch('/study-advice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ units })
  });
  if (!response.ok) throw new Error('Advice request failed');
  const { advice } = await response.json();
  if (typeof advice !== 'string' || !advice.trim()) throw new Error('Empty advice');
  return advice;
}
function adviceProfile(history) {
  const units = reportTopics(history, 'all')
    .filter(topic => topic.name !== '学習内容未設定')
    .map(topic => {
      let total = 0, correct = 0;
      for (const day of topic.days.values()) {
        total += day.total;
        correct += day.correct;
      }
      return { name: topic.name, subject: topic.subject, total, correct, rate: correct / total };
    });
  const eligible = units.filter(unit => unit.total >= 3);
  const strengths = eligible.filter(unit => unit.rate >= .8).sort((a, b) => b.rate - a.rate || b.total - a.total);
  const weaknesses = eligible.filter(unit => unit.rate < .6).sort((a, b) => a.rate - b.rate || b.total - a.total);
  const practice = eligible.filter(unit => unit.rate >= .6 && unit.rate < .8).sort((a, b) => a.rate - b.rate);
  return { units, strengths, weaknesses, practice };
}

function adviceUnitName(unit) {
  const subject = document.querySelector(`[data-report-subject="${unit.subject}"]`)?.textContent.trim();
  if (!subject) return unit.name;
  return `${subject}・${unit.name}`;
}

const adviceButton = document.getElementById('studyAdviceGenerate');
const adviceStatus = document.getElementById('studyAdviceStatus');
const adviceAnswer = document.getElementById('studyAdviceAnswer');
let adviceInput = '';
let adviceInProgress = false;
let savedStudyAdvice;

function renderStudyAdvice() {
  const { units, strengths, weaknesses, practice } = adviceProfile(readHistory());
  const evidence = document.getElementById('studyAdviceEvidence');
  evidence.hidden = units.length === 0;
  function setCard(side, topic, reason, action) {
    document.getElementById(`studyAdvice${side}Topic`).textContent = topic;
    document.getElementById(`studyAdvice${side}Reason`).textContent = reason;
    document.getElementById(`studyAdvice${side}Action`).textContent = action;
  }
  const good = strengths[0];
  const review = weaknesses[0];
  if (good) {
    setCard('Good', adviceUnitName(good),
      `${good.total}問中${good.correct}問正解。よくできています！`,
      '少し応用した問題に挑戦。答えが出た理由も説明してみよう。');
  } else {
    setCard('Good', 'できたことを見つけよう',
      units.length ? '問題にチャレンジできたね。' : '問題を解くと、ここに学習のヒントが出るよ。',
      '同じ学習内容を3問解いてみよう。');
  }
  if (review) {
    setCard('Review', adviceUnitName(review),
      `${review.total}問中${review.correct}問正解。まちがえた問題を見返してみよう。`,
      '解説で迷った手順を確かめてから、同じタイプを3問。');
  } else if (practice.length) {
    const next = practice[0];
    setCard('Review', adviceUnitName(next),
      `${next.total}問中${next.correct}問正解。あと少し練習してみよう。`,
      '前の問題の解説を1つ見て、似た問題を解こう。');
  } else {
    setCard('Review', '次の練習を見つけよう',
      strengths.length ? '今の記録では、見直しを優先する内容はありません。' : '問題を解くと、見直すポイントが見えてくるよ。',
      strengths.length ? '別の学習内容にも挑戦してみよう。' : '解いたら、答えと解説を見てみよう。');
  }
  function fillList(id, items, emptyText) {
    document.getElementById(id).replaceChildren(...(items.length ? items.map(unit => {
      const item = document.createElement('li');
      item.textContent = `${adviceUnitName(unit)}　${unit.total}問中${unit.correct}問正解（${(unit.rate * 100).toFixed(1).replace(/\.0$/, '')}%）`;
      return item;
    }) : [Object.assign(document.createElement('li'), { textContent: emptyText })]));
  }
  fillList('studyAdviceStrengths', strengths, 'まだ、この条件に当てはまる学習内容はありません。');
  fillList('studyAdviceWeaknesses', weaknesses, 'まだ、この条件に当てはまる学習内容はありません。');
  const input = [...new Set([...weaknesses, ...strengths, ...practice, ...units])].slice(0, 20)
    .map(unit => ({ name: adviceUnitName(unit).slice(0, 80), total: unit.total, correct: unit.correct }));
  adviceInput = input.length ? JSON.stringify(input) : '';
  adviceButton.disabled = adviceInProgress || !adviceInput;
  adviceStatus.textContent = adviceInProgress ? '学習記録からアドバイスを作っています…' : '';
  adviceAnswer.textContent = savedStudyAdvice?.key === adviceInput ? savedStudyAdvice.text : '';
  adviceAnswer.hidden = !adviceAnswer.textContent;
}

adviceButton.addEventListener('click', async () => {
  if (adviceButton.disabled) return;
  const key = adviceInput;
  adviceInProgress = true;
  adviceButton.disabled = true;
  adviceStatus.textContent = '学習記録からアドバイスを作っています…';
  let failed = false;
  try {
    savedStudyAdvice = { key, text: await requestStudyAdvice(JSON.parse(key)) };
  } catch {
    failed = true;
  } finally {
    adviceInProgress = false;
    renderStudyAdvice();
    if (failed && key === adviceInput) adviceStatus.textContent = 'AIコメントを取得できませんでした。時間をおいてもう一度試してください。';
  }
});

document.getElementById('openStudyAdvice').addEventListener('click', () => {
  showView('studyAdvice');
  document.getElementById('studyAdviceTitle').focus({ preventScroll: true });
});
document.getElementById('studyAdviceBack').addEventListener('click', () => {
  showView('home');
  document.querySelector('[data-rebook-open="openStudyAdvice"]').focus({ preventScroll: true });
});
document.getElementById('openPastProblems').addEventListener('click', () => {
  renderPastProblems();
  showView('pastProblems');
  document.getElementById('pastProblemsTitle').focus({ preventScroll: true });
});

const uaGenerateAdvice = document.getElementById('uaGenerateAdvice');
const uaAdviceStatus = document.getElementById('uaAdviceStatus');
let uaAdviceUnits = [];
let uaAdviceKey = '';
let uaAdvicePending = false;
let uaAdviceHint = '';
let uaLastAdvice;
function displayUnitAdvice() {
  const generated = uaLastAdvice?.key === uaAdviceKey ? uaLastAdvice.text : '';
  const text = generated || uaAdviceHint;
  document.getElementById('uaAdvice').textContent = text;
  document.getElementById('uaAdvicePreview').textContent = text;
  uaGenerateAdvice.disabled = uaAdvicePending || !uaAdviceUnits.length || Boolean(generated);
}
uaGenerateAdvice.addEventListener('click', async () => {
  if (uaGenerateAdvice.disabled) return;
  const key = uaAdviceKey;
  uaAdvicePending = true;
  uaGenerateAdvice.disabled = true;
  uaAdviceStatus.textContent = '学習記録を見ながらコメントを作っています…';
  try {
    const advice = await requestStudyAdvice(uaAdviceUnits);
    uaLastAdvice = { key, text: advice };
    if (key === uaAdviceKey) uaAdviceStatus.textContent = 'AIコメントができました。';
  } catch {
    if (key === uaAdviceKey) uaAdviceStatus.textContent = 'コメントを作れなかったよ。もう一度試してね。';
  } finally {
    uaAdvicePending = false;
    displayUnitAdvice();
  }
});
function renderUnitAnalysis() {
  const records = uaSelectedRecords(), units = uaUnitTotals(records);
  // 古い形式の履歴に単元情報がない場合、全体数は回答数から表示する。
  const total = records.reduce((sum, r) => sum + (Number(r.total) || 0), 0);
  const correct = records.reduce((sum, r) => sum + (Number(r.correct) || 0), 0);
  const rate = total ? Math.round(correct / total * 100) : null;
  document.querySelectorAll('[data-ua-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.uaPeriod === uaState.period)));
  document.getElementById('uaRateText').textContent = rate === null ? '—' : rate + '%';
  document.getElementById('uaCount').textContent = total + '問';
  document.getElementById('uaCorrect').textContent = correct + '問';
  renderUnitResults('', units, rate);
  uaAdviceUnits = units.slice(0, 20).map(unit => ({ ...unit, name: unit.name.slice(0, 80) }));
  uaAdviceKey = JSON.stringify([uaState.period, uaAdviceUnits]);
  uaAdviceStatus.textContent = units.length ? '' : '学習内容の記録がたまると、AIコメントを作れるよ。';
  uaAdviceHint = uaAdvice(units);
  displayUnitAdvice();
}

function renderUnitResults(prefix, units, rate) {
  document.getElementById(prefix + 'uaRate').textContent = rate === null ? '—' : rate + '%';
  document.getElementById(prefix + 'uaDonut').style.setProperty('--rate', (rate || 0) + '%');
  const chart = document.getElementById(prefix + 'uaChart');
  chart.innerHTML = uaSvg(units);
  chart.setAttribute('aria-label', units.length ? units.map(u => `${u.name}、${u.total}問、正解率${Math.round(u.correct / u.total * 100)}%`).join('。') : 'この期間の単元記録はまだありません');
  const list = document.getElementById(prefix + 'uaDetails'); list.replaceChildren();
  if (!units.length) { const p = document.createElement('p'); p.className = 'ua-empty'; p.textContent = 'この期間の単元記録はまだないよ。'; list.append(p); }
  units.forEach(u => {
    const rate = Math.round(u.correct / u.total * 100);
    const group = document.createElement('div');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ua-unit'; btn.setAttribute('aria-expanded', 'false');
    const title = document.createElement('div'); title.className = 'ua-unit-name'; title.textContent = u.name;
    const track = document.createElement('div'); track.className = 'ua-progress'; const fill = document.createElement('i'); fill.style.width = rate + '%'; track.append(fill); title.append(track);
    const score = document.createElement('div'); score.className = 'ua-unit-score'; score.innerHTML = `${u.total}問 <strong>${rate}%</strong>`;
    const arrow = document.createElement('span'); arrow.textContent = '›'; arrow.setAttribute('aria-hidden', 'true');
    btn.append(title, score, arrow);
    const detail = document.createElement('div'); detail.className = 'ua-unit-detail'; detail.hidden = true;
    const levelText = u.levels ? Object.keys(DIFFICULTY_LABELS).filter(key => u.levels[key])
      .map(key => `${DIFFICULTY_LABELS[key]}${u.levels[key]}問`).join("・") : "";
    detail.textContent = `正解 ${u.correct}問 ／ 復習したい問題 ${u.total - u.correct}問` +
      (levelText ? ` ／ 難易度：${levelText}` : "");
    btn.addEventListener('click', () => { detail.hidden = !detail.hidden; btn.setAttribute('aria-expanded', String(!detail.hidden)); });
    group.append(btn, detail); list.append(group);
  });
}
document.querySelectorAll('[data-ua-period]').forEach(btn => btn.addEventListener('click', () => { uaState.period = btn.dataset.uaPeriod; renderUnitAnalysis(); }));
document.getElementById('uaBack').addEventListener('click', () => showView('home'));
document.getElementById('unitAnalysisLink').addEventListener('click', () => showView('unitAnalysis'));
// 単元分析は独立画面。下部メニュー構成と既存画面は変えない。
const showViewBeforeUnits = showView;
showView = function (which) {
  document.getElementById('unitAnalysis').hidden = which !== 'unitAnalysis';
  showViewBeforeUnits(which);
  if (which === 'unitAnalysis') {
    document.getElementById('navReport').setAttribute('aria-current', 'page');
    renderUnitAnalysis();
  }
};
// 単元分析ページの展開・戻り操作。ほかの画面の処理は変更しない。
const uaExpandBtn = document.getElementById('uaAdviceExpand');
const uaMore = document.getElementById('uaAdviceMore');
uaExpandBtn.addEventListener('click', () => {
  const opening = uaMore.hidden;
  uaMore.hidden = !opening;
  uaExpandBtn.setAttribute('aria-expanded', String(opening));
  uaExpandBtn.innerHTML = opening ? '閉じる <span aria-hidden="true">⌃</span>' : 'くわしく見る <span aria-hidden="true">›</span>';
});
document.getElementById('uaNavHome').addEventListener('click', () => showView('home'));
document.getElementById('uaNavReport').addEventListener('click', () => showView('report'));
document.getElementById('uaNavSettings').addEventListener('click', () => showView('settingsPanel'));
// 画面の切り替えでは問題と入力欄を作り直さず、そのまま再開する。
document.getElementById("newProblem").addEventListener("click", () => {
  if (busy) return;
  if (learningStage === "active" && !window.confirm("途中の問題を終了して、新しい問題を作りますか？")) return;
  materialBuilder.reset();
  learningStage = "empty";
  question.replaceChildren();
  selectedFiles = [];
  renderPhotos();
  photo.value = "";
  cameraPhoto.value = "";
  hobbyInput.value = "";
  photoMessage.textContent = "";
  updateHomeAction();
  showView("builder");
  document.getElementById("builderTitle").focus({ preventScroll: true });
});
updateHomeAction();
document.getElementById("begin").addEventListener("click", () => {
  showView("builder");
  document.getElementById("builderTitle").focus({ preventScroll: true });
  if (learningStage !== "empty") question.scrollIntoView({ block: "start", behavior: "instant" });
});
{
  const dialog = document.getElementById("speakingDialog");
  const title = document.getElementById("speakingTitle");
  const modes = document.getElementById("speakingModes");
  const form = document.getElementById("speakingForm");
  const image = document.getElementById("speakingImage");
  const text = document.getElementById("speakingText");
  const status = document.getElementById("speakingStatus");
  const practice = document.getElementById("speakingPractice");
  const choice = document.getElementById("speakingChoice");
  const tip = document.getElementById("speakingTip");
  const english = document.getElementById("speakingEnglish");
  const beat = document.getElementById("speakingBeat");
  const start = document.getElementById("speakingStart");
  const done = document.getElementById("speakingDone");
  let mode;
  let phrases = [];
  let request;
  let playback = 0;
  let timer;
  function stopGuide() {
    playback++;
    clearTimeout(timer);
    window.speechSynthesis?.cancel();
  }
  function say(value, language, onEnd) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      status.textContent = "読み上げを使えないため、画面の文を見て練習してね。";
      onEnd?.();
      return;
    }
    const current = playback;
    const speech = new SpeechSynthesisUtterance(value);
    speech.lang = language;
    speech.rate = 0.9;
    speech.onend = () => { if (current === playback) onEnd?.(); };
    speech.onerror = () => {
      if (current !== playback) return;
      status.textContent = "音声を再生できませんでした。画面の文を見て練習してね。";
      onEnd?.();
    };
    window.speechSynthesis.speak(speech);
  }
  function renderPhrase(highlight = false) {
    const item = phrases[Number(choice.value)];
    tip.textContent = item.tip;
    english.textContent = item.english;
    const index = item.focus ? item.english.indexOf(item.focus) : -1;
    if (!highlight || index < 0) return;
    const mark = document.createElement("mark");
    mark.textContent = item.focus;
    english.replaceChildren(item.english.slice(0, index), mark, item.english.slice(index + item.focus.length));
  }
  function resetAttempt() {
    stopGuide();
    beat.textContent = "";
    status.textContent = "";
    done.hidden = true;
    start.textContent = "練習をはじめる";
    renderPhrase();
  }
  function countDown(number) {
    beat.textContent = number ? String(number) : "声に出してみよう！";
    if (number) {
      say(["", "いち", "に", "さん"][number], "ja-JP");
      timer = setTimeout(() => countDown(number - 1), 1000);
      return;
    }
    renderPhrase(true);
    done.hidden = false;
    start.textContent = "もう一回";
  }
  document.getElementById("speakingClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    request?.abort();
    stopGuide();
  });
  modes.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    mode = button.dataset.speakingMode;
    title.textContent = button.querySelector("strong").textContent;
    document.getElementById("speakingTextLabel").textContent =
      mode === "phrase" ? "または、英語の一行を入力" : "または、日本語のセリフを入力";
    form.reset();
    status.textContent = "";
    practice.hidden = true;
    form.hidden = false;
    dialog.showModal();
    image.focus();
  }));
  image.addEventListener("change", () => { if (image.files.length) text.value = ""; });
  text.addEventListener("input", () => { if (text.value.trim()) image.value = ""; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (request) return;
    const file = image.files[0];
    const line = text.value.trim();
    if (!file && !line) {
      status.textContent = "写真を選ぶか、一行を入力してね。";
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      status.textContent = "写真は5MB以下にしてね。";
      return;
    }
    stopGuide();
    practice.hidden = true;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    const controller = new AbortController();
    request = controller;
    status.textContent = "練習を作っています…";
    try {
      const payload = { mode };
      if (file) {
        payload.image = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("写真を読み込めませんでした。"));
          reader.readAsDataURL(file);
        });
      } else {
        payload.text = line;
      }
      const response = await fetch("/speaking-practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "練習を作れませんでした。");
      if (!dialog.open || controller.signal.aborted) return;
      if (!data.phrases?.length) {
        status.textContent = "練習できる一行が見つからなかったよ。別の写真や文で試してね。";
        return;
      }
      phrases = data.phrases;
      choice.replaceChildren(...phrases.map(({ english }, index) => new Option(english, index)));
      resetAttempt();
      practice.hidden = false;
      choice.focus();
    } catch (error) {
      if (dialog.open && !controller.signal.aborted) status.textContent = error.message;
    } finally {
      request = undefined;
      submit.disabled = false;
    }
  });
  choice.addEventListener("change", resetAttempt);
  document.getElementById("speakingTipReplay").addEventListener("click", () => {
    resetAttempt();
    say(phrases[Number(choice.value)].tip, "ja-JP");
  });
  document.getElementById("speakingExampleReplay").addEventListener("click", () => {
    resetAttempt();
    say(phrases[Number(choice.value)].english, "en-US");
  });
  start.addEventListener("click", () => {
    resetAttempt();
    const item = phrases[Number(choice.value)];
    beat.textContent = "コツを聞こう";
    say(item.tip, "ja-JP", () => {
      beat.textContent = "お手本を聞こう";
      say(item.english, "en-US", () => countDown(3));
    });
  });
  done.addEventListener("click", () => {
    stopGuide();
    done.hidden = true;
    beat.textContent = "Very good！ 声に出せたね！";
    say("Very good!", "en-US");
    start.focus();
  });
}

// 教材の原本はこのブラウザ内に保存する。学習履歴とは別に管理する。
const materialBuilder = (() => {
  const el = id => document.getElementById(id);
  const subject = el('subject');
  const subjects = { japanese: '国語', math: '算数', science: '理科', social: '社会', english: '英語' };
  let records = [], chosen = null, tab = 'new', archive = false, urls = [];
  let db;
  let subjectFilter = null;
  // 選んだ保存済み教材（選んだ順）。新しい写真（selectedFiles）と合わせて、共通の選択として扱う。
  let savedSelection = [];
  // 保存した教材の写真ごとの選択（教材ID → 選んだ写真の番号）。登録の無い教材は、全部の写真を選んだ扱い。
  // 選択を外しても今回の出題対象から外すだけで、保存した写真は消さない。
  let savedPhotoPick = new Map();
  let selectionUrls = [];
  const pickedIndexes = record => {
    const pick = savedPhotoPick.get(record.id);
    return record.files.map((_, index) => index).filter(index => !pick || pick.has(index));
  };
  const pickedFiles = record => pickedIndexes(record).map(index => record.files[index]);
  const selectedRecords = () => savedSelection.map(id => records.find(r => r.id === id)).filter(r => r?.files?.length && pickedIndexes(r).length);
  const selectedSavedFiles = () => selectedRecords().flatMap(pickedFiles);
  const selectedTotal = () => selectedSavedFiles().length + selectedFiles.length;
  // 写真ごとのタグ（教科・単元・撮影日・登録日）。写真の並びと同じ順で photoInfo に持つ。写真そのものは変更しない。
  // 新しい写真に単元確認画面で付けたタグは、教材として保存するまでここに置く。
  const pendingTags = new WeakMap();
  const infoAt = (record, index) => record.photoInfo?.[index] || null;
  const isTagged = info => Boolean(info?.confirmed && subjects[info.subject] && info.unit);
  // 英語の教材分析（学習目的・重要単語など）。確認したときと同じ教科・単元のタグのときだけ再利用する。
  const englishOf = info => isTagged(info) && info.subject === 'english' && info.english?.unit === info.unit ? info.english : null;
  async function buildInfo(files, now) {
    return Promise.all(files.map(async file => {
      const tag = pendingTags.get(file);
      return { ...(tag ? { subject: tag.subject, unit: tag.unit, confirmed: true, ...(tag.english ? { english: tag.english } : {}) } : {}), takenAt: await photoTakenAt(file), addedAt: now };
    }));
  }
  function putRecords(items) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('materials','readwrite');
      items.forEach(item => tx.objectStore('materials').put(item));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  }
  function deleteRecord(id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('materials','readwrite');
      tx.objectStore('materials').delete(id);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  }
  // 教材を削除する（この端末の保存データだけ。学習記録・おうちポイント・問題データベースには触れない）。
  // ask=false は、写真の削除で確認済みのとき。削除できなかったときは、削除したように表示しない。
  async function deleteMaterial(item, ask = true) {
    if (busy || !item) return false;
    if (ask && !window.confirm(`「${item.name}」を削除しますか？\n写真${item.files.length}枚が消えます。学習記録とおうちポイントは消えません。`)) return false;
    try {
      await ready;
      await deleteRecord(item.id);
    } catch {
      window.alert('削除できませんでした。もう一度試してください。');
      return false;
    }
    records = records.filter(r => r.id !== item.id);
    savedSelection = savedSelection.filter(id => id !== item.id);
    savedPhotoPick.delete(item.id);
    if (chosen === item.id) chosen = null;
    if (zoomDialog.open) zoomDialog.close();
    render();
    el('materialStatus').textContent = `「${item.name}」を削除したよ。`;
    return true;
  }
  // 教材の写真を1枚削除する。最後の1枚なら教材ごと削除する。
  async function deletePhoto(item, index) {
    if (busy || !item?.files?.[index]) return;
    if (item.files.length === 1) {
      if (window.confirm(`最後の1枚です。「${item.name}」ごと削除しますか？\n学習記録とおうちポイントは消えません。`)) await deleteMaterial(item, false);
      return;
    }
    if (!window.confirm(`「${item.name}」の${index + 1}枚目の写真を削除しますか？\n学習記録とおうちポイントは消えません。`)) return;
    const without = list => Array.isArray(list) ? list.filter((_, i) => i !== index) : list;
    const updated = { ...item, files: without(item.files), ...(Array.isArray(item.photoInfo) ? { photoInfo: without(item.photoInfo) } : {}) };
    try {
      await ready;
      await putRecords([updated]);
    } catch {
      window.alert('削除できませんでした。もう一度試してください。');
      return;
    }
    records = records.map(r => r.id === updated.id ? updated : r);
    // 写真ごとの選択は、消した写真を外して番号を詰める
    const pick = savedPhotoPick.get(item.id);
    if (pick) {
      const next = new Set([...pick].filter(i => i !== index).map(i => i > index ? i - 1 : i));
      if (next.size) savedPhotoPick.set(item.id, next);
      else { savedPhotoPick.delete(item.id); savedSelection = savedSelection.filter(id => id !== item.id); }
    }
    if (zoomDialog.open && zoomItem?.id === item.id) {
      zoomItem = updated; zoomFiles = updated.files; zoomIndex = Math.min(index, zoomFiles.length - 1);
      updateZoomPhoto();
    }
    render();
    el('materialStatus').textContent = `「${item.name}」の写真を1枚削除したよ。`;
  }
  // 選んでいる教科と、選んだ写真のタグの教科が違うときの警告文。
  function subjectWarning() {
    if (!subjects[subject.value]) return '';
    const other = selectedRecords().flatMap(record => pickedIndexes(record)
      .map(index => ({ record, index, info: infoAt(record, index) }))
      .filter(x => isTagged(x.info) && x.info.subject !== subject.value));
    if (!other.length) return '';
    const names = other.slice(0, 3).map(x => `「${x.record.name}」${x.index + 1}枚目（${subjects[x.info.subject]}）`).join('、');
    return `⚠ ${names}は、選んだ教科（${subjects[subject.value]}）と違うタグが付いているよ。このまま作ると今回の問題から外れるよ。`;
  }
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  const dayNumber = value => {
    const [y,m,d] = value.split('-').map(Number);
    return Date.UTC(y,m-1,d)/86400000;
  };
  const expired = item => Boolean(item.goal && item.goal < today());
  const ready = new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('このブラウザでは教材を保存できません。')); return; }
    const request = indexedDB.open('rebook-materials', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('materials', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onblocked = () => { el('materialStatus').textContent = '別のタブを閉じると教材を読み込めます。'; };
    request.onsuccess = () => {
      db = request.result;
      db.onversionchange = () => db.close();
      const read = db.transaction('materials').objectStore('materials').getAll();
      read.onsuccess = () => { records = read.result; resolve(); };
      read.onerror = () => reject(read.error);
    };
  });
  // 初回表示時の拒否も処理し、写真からの作成は続けられるようにする。
  ready.then(() => { render(); }).catch(() => {
    el('materialStatus').textContent = '教材を保存できません。このまま写真から問題を作れます。';
    render();
  });
  // options（英語ページから開くとき）：materialId＝この保存教材を選ぶ、source＝'new' なら写真から選ぶ画面
  async function openSubject(value, options = {}) {
    if (busy || !['japanese', 'math', 'science', 'social', 'english'].includes(value)) return;
    let readable = true;
    try { await ready; } catch { readable = false; }
    if (busy) return;
    if (learningStage === 'active' && currentLearningSubject === value) {
      subjectFilter = value;
      subject.value = value;
      render();
      document.getElementById('begin').click();
      return;
    }
    if (learningStage === 'active' && !window.confirm('途中の問題を終了して、別の教科を開きますか？')) return;
    window.closeUnitReview?.();
    learningStage = 'empty';
    currentLearningSubject = null;
    question.replaceChildren();
    selectedFiles = [];
    renderPhotos();
    photo.value = '';
    cameraPhoto.value = '';
    hobbyInput.value = '';
    photoMessage.textContent = '';
    el('materialGoal').value = '';
    el('materialName').value = '';
    const requested = options.materialId ? records.find(item => item.id === options.materialId && item.files?.length) : null;
    const latest = options.source === 'new' ? null : requested || records.filter(item => item.subject === value && item.files?.length)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    subjectFilter = value;
    chosen = latest?.id || null;
    savedSelection = latest ? [latest.id] : [];
    savedPhotoPick = new Map();
    tab = latest ? 'saved' : 'new';
    archive = false;
    subject.value = value;
    subject.dispatchEvent(new Event('change', { bubbles:true }));
    render();
    el('materialStatus').textContent = readable ? '' : '保存した教材を読み込めません。写真から問題を作れます。';
    updateHomeAction();
    showView('builder');
    el(latest ? 'savedPhotoSection' : 'newPhotoSection').querySelector('h2').focus({ preventScroll:true });
  }
  el('saveMaterialDraft').addEventListener('click', async () => {
    if (busy) return;
    let snapshot;
    try { snapshot = await materialBuilder.request({ newOnly: true }); }
    catch (error) { photoMessage.textContent = error.message; return; }
    try {
      await ready;
      const stored = snapshot.id ? records.find(r => r.id === snapshot.id) : null;
      const now = Date.now();
      const item = { ...snapshot,
        id: snapshot.id || (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
        name: snapshot.name || `${subjects[snapshot.subject]}の教材`,
        createdAt: stored?.createdAt || now, updatedAt: now,
        photoInfo: stored?.photoInfo || await buildInfo(snapshot.files, now),
        problems: snapshot.problems || []
      };
      await new Promise((resolve, reject) => {
        const tx = db.transaction('materials','readwrite');
        tx.objectStore('materials').put(item);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      records = [item, ...records.filter(r => r.id !== item.id)];
      chosen = item.id; tab = 'saved'; archive = false;
      // 保存した写真は「保存した教材」として選択を引き継ぐ（同じ写真を二重に選ばない）。
      savedSelection = [...savedSelection.filter(id => id !== item.id), item.id];
      savedPhotoPick.delete(item.id);
      selectedFiles = [];
      renderPhotos();
      photoMessage.textContent = '';
      render();
      el('materialStatus').textContent = '写真と目標日を保存しました。次回から「保存した教材」で続けられるよ。';
    } catch (error) {
      el('materialStatus').textContent = '保存できませんでした。ブラウザの空き容量や設定を確認してください。';
    }
  });
  function controls() {
    el('materialWorkspace').querySelectorAll('button,input,select').forEach(input => { if (input.id !== 'cancelGenerate') input.disabled = busy; });
  }
  let zoomFiles = [], zoomIndex = 0, zoomUrl = null, zoomItem = null;
  const zoomDialog = el('materialPhotoZoom');
  function updateZoomPhoto() {
    if (zoomUrl) URL.revokeObjectURL(zoomUrl);
    zoomUrl = URL.createObjectURL(zoomFiles[zoomIndex]);
    el('materialZoomImage').src = zoomUrl;
    el('materialZoomCount').textContent = `${zoomIndex + 1} / ${zoomFiles.length}`;
    el('materialZoomNav').hidden = zoomFiles.length < 2;
    el('materialZoomPrev').disabled = zoomIndex === 0;
    el('materialZoomNext').disabled = zoomIndex === zoomFiles.length - 1;
  }
  function openPhotoZoom(item) {
    if (busy || !item.files?.length || zoomDialog.open) return;
    zoomItem = item; zoomFiles = item.files; zoomIndex = 0;
    el('materialZoomTitle').textContent = item.name;
    updateZoomPhoto(); zoomDialog.showModal();
  }
  el('materialZoomClose').addEventListener('click', () => zoomDialog.close());
  el('materialZoomDelete').addEventListener('click', () => deletePhoto(zoomItem, zoomIndex));
  el('materialZoomPrev').addEventListener('click', () => { if (zoomIndex > 0) { zoomIndex--; updateZoomPhoto(); } });
  el('materialZoomNext').addEventListener('click', () => { if (zoomIndex + 1 < zoomFiles.length) { zoomIndex++; updateZoomPhoto(); } });
  zoomDialog.addEventListener('click', event => { if (event.target === zoomDialog) {
    const r = zoomDialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) zoomDialog.close();
  } });
  zoomDialog.addEventListener('close', () => {
    el('materialZoomImage').removeAttribute('src');
    if (zoomUrl) URL.revokeObjectURL(zoomUrl);
    zoomUrl = null; zoomFiles = []; zoomItem = null;
  });
  function updateCompactHeight() {
    const workspace = el('materialWorkspace');
    if (!workspace.classList.contains('mb-saved-compact') || el('builder').hidden) return;
    const top = workspace.getBoundingClientRect().top + window.scrollY;
    const footer = document.querySelector('.footer-tabs');
    workspace.style.setProperty('--mb-screen-offset', `${Math.ceil(top + (footer?.getBoundingClientRect().height || 0) + 5)}px`);
  }
  window.addEventListener('resize', updateCompactHeight);
  window.visualViewport?.addEventListener('resize', updateCompactHeight);
  function toggleSaved(item) {
    if (busy) return;
    if (savedSelection.includes(item.id)) {
      savedSelection = savedSelection.filter(id => id !== item.id);
      savedPhotoPick.delete(item.id);
      el('materialStatus').textContent = `「${item.name}」の選択を外したよ。`;
    } else {
      const keys = new Set([...selectedSavedFiles(), ...selectedFiles].map(photoKey).filter(Boolean));
      if (item.files.some(file => keys.has(photoKey(file)))) {
        photoMessage.textContent = `「${item.name}」と同じ写真が、もう選ばれているよ。`;
        return;
      }
      if (selectedTotal() + item.files.length > 5) {
        photoMessage.textContent = `写真は合計5枚までだよ（いま${selectedTotal()}枚・この教材は${item.files.length}枚）。選んだ教材を外してから選んでね。`;
        return;
      }
      savedSelection = [...savedSelection, item.id];
      savedPhotoPick.delete(item.id);
      chosen = item.id;
      el('materialStatus').textContent = `「${item.name}」で、別の問題を作れるよ。`;
    }
    photoMessage.textContent = subjectWarning(); render();
  }
  // 保存した教材の写真を1枚ずつ選ぶ・外す（外した写真は今回の出題対象から外すだけ）。
  function togglePhoto(item, index) {
    if (busy) return;
    const selected = savedSelection.includes(item.id);
    const picked = selected ? pickedIndexes(item) : [];
    if (picked.includes(index)) {
      const rest = new Set(picked); rest.delete(index);
      if (rest.size) savedPhotoPick.set(item.id, rest);
      else { savedSelection = savedSelection.filter(id => id !== item.id); savedPhotoPick.delete(item.id); }
      el('materialStatus').textContent = `「${item.name}」の${index + 1}枚目を今回の問題から外したよ。`;
    } else {
      const keys = new Set([...selectedSavedFiles(), ...selectedFiles].map(photoKey).filter(Boolean));
      if (keys.has(photoKey(item.files[index]))) {
        photoMessage.textContent = 'この写真は、もう選ばれているよ。';
        return;
      }
      if (selectedTotal() + 1 > 5) {
        photoMessage.textContent = `写真は合計5枚までだよ（いま${selectedTotal()}枚）。選んだ写真を外してから選んでね。`;
        return;
      }
      const next = new Set([...picked, index]);
      if (next.size === item.files.length) savedPhotoPick.delete(item.id); else savedPhotoPick.set(item.id, next);
      if (!selected) savedSelection = [...savedSelection, item.id];
      chosen = item.id;
      el('materialStatus').textContent = `「${item.name}」の${index + 1}枚目を選んだよ。`;
    }
    photoMessage.textContent = subjectWarning(); render();
  }
  // 保存済みの写真を（写真から選び直したときなどに）選択に加える。合計5枚を超えるときは false。
  function pickSavedPhoto(item, index) {
    if (busy) return false;
    const selected = savedSelection.includes(item.id);
    const picked = selected ? pickedIndexes(item) : [];
    if (picked.includes(index)) return true;
    if (selectedTotal() + 1 > 5) return false;
    const next = new Set([...picked, index]);
    if (next.size === item.files.length) savedPhotoPick.delete(item.id); else savedPhotoPick.set(item.id, next);
    if (!selected) savedSelection = [...savedSelection, item.id];
    chosen = item.id;
    render();
    return true;
  }
  async function findSavedPhoto(hash) {
    for (const record of records) {
      for (let index = 0; index < (record.files?.length || 0); index++) {
        if (await photoHash(record.files[index]) === hash) return { record: records.find(r => r.id === record.id) || record, index };
      }
    }
    return null;
  }
  // 単元確認画面で確認・修正した教科と単元を、写真ごとの正式なタグにする。
  function confirmTags(items) {
    const changed = new Map();
    for (const { file, subject: tagSubject, unit, english } of items) {
      if (!subjects[tagSubject] || !unit) continue;
      // 英語の分析は、どの単元名で確認したかと一緒に保存する（あとでタグを直したら使わない）。
      const englishInfo = tagSubject === 'english' && english ? { ...english, unit } : null;
      const record = records.find(r => r.files?.includes(file));
      if (!record) { pendingTags.set(file, { subject: tagSubject, unit, ...(englishInfo ? { english: englishInfo } : {}) }); continue; }
      const current = changed.get(record.id) || record;
      const index = current.files.indexOf(file);
      const photoInfo = current.files.map((_, i) => ({ ...(current.photoInfo?.[i] || {}) }));
      const { english: oldEnglish, ...kept } = photoInfo[index];
      photoInfo[index] = { ...kept, subject: tagSubject, unit, confirmed: true, ...(englishInfo ? { english: englishInfo } : {}) };
      if (!photoInfo[index].addedAt) photoInfo[index].addedAt = current.createdAt || current.updatedAt || Date.now();
      changed.set(record.id, { ...current, photoInfo });
    }
    if (!changed.size) return;
    records = records.map(r => changed.get(r.id) || r);
    ready.then(() => putRecords([...changed.values()])).catch(() => {
      el('materialStatus').textContent = 'タグを保存できませんでした。ブラウザの保存容量・設定を確認してください。';
    });
    render();
  }
  // 「つづきから」の教科・単元タグを後から直す。
  const tagDialog = () => document.getElementById('materialTagDialog');
  let tagEditing = null, tagUrls = [];
  const dateText = value => {
    const d = value ? new Date(value) : null;
    return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString('ja-JP') : '不明';
  };
  function openTagEditor(item) {
    const dialog = tagDialog();
    if (busy || !dialog || dialog.open) return;
    tagEditing = item.id;
    tagUrls.forEach(url => URL.revokeObjectURL(url)); tagUrls = [];
    document.getElementById('mtName').textContent = item.name;
    document.getElementById('mtMessage').textContent = '';
    const list = document.getElementById('mtList');
    list.replaceChildren(...item.files.map((file, index) => {
      const info = infoAt(item, index) || {};
      const row = document.createElement('div'); row.className = 'mt-item';
      const image = document.createElement('img'); image.src = URL.createObjectURL(file); tagUrls.push(image.src); image.alt = `${index + 1}枚目`;
      const fields = document.createElement('div'); fields.className = 'mt-fields';
      const title = document.createElement('strong'); title.textContent = `${index + 1}枚目${isTagged(info) ? '' : '（タグなし）'}`;
      const subjectLabel = document.createElement('label'); subjectLabel.textContent = '教科';
      const select = document.createElement('select'); select.className = 'mt-subject';
      select.append(new Option('未設定', ''), ...Object.entries(subjects).map(([value, label]) => new Option(label === '算数' ? '算数・数学' : label, value)));
      select.value = isTagged(info) ? info.subject : '';
      subjectLabel.append(select);
      const unitLabel = document.createElement('label'); unitLabel.textContent = '単元';
      const unit = document.createElement('input'); unit.className = 'mt-unit'; unit.maxLength = 40; unit.value = isTagged(info) ? info.unit : '';
      unit.setAttribute('enterkeyhint', 'done');
      unitLabel.append(unit);
      const dates = document.createElement('p'); dates.className = 'mt-dates';
      dates.textContent = `撮影日：${dateText(info.takenAt)}　登録日：${dateText(info.addedAt || item.createdAt || item.updatedAt)}`;
      fields.append(title, subjectLabel, unitLabel, dates);
      row.append(image, fields);
      return row;
    }));
    dialog.showModal();
  }
  async function saveTagEditor() {
    const item = records.find(r => r.id === tagEditing);
    if (!item) return tagDialog().close();
    const rows = [...document.querySelectorAll('#mtList .mt-item')];
    const values = rows.map(row => ({ subject: row.querySelector('.mt-subject').value, unit: row.querySelector('.mt-unit').value.normalize('NFKC').trim().slice(0, 40) }));
    if (values.some(v => Boolean(v.subject) !== Boolean(v.unit))) {
      document.getElementById('mtMessage').textContent = '教科と単元は、両方入れるか両方空にしてね。';
      return;
    }
    const photoInfo = item.files.map((_, index) => {
      const { subject: oldSubject, unit: oldUnit, confirmed, english, ...rest } = infoAt(item, index) || {};
      const value = values[index];
      // 教科・単元を直したときは、古い教材分析をそのまま使わない（次に問題を作るときに分析し直す）。
      const keep = english && value.subject === oldSubject && value.unit === oldUnit ? { english } : {};
      return value.subject ? { ...rest, subject: value.subject, unit: value.unit, confirmed: true, ...keep } : rest;
    });
    const updated = { ...item, photoInfo };
    try {
      await ready;
      await putRecords([updated]);
      records = records.map(r => r.id === updated.id ? updated : r);
      tagDialog().close();
      el('materialStatus').textContent = `「${item.name}」のタグを保存したよ。`;
      photoMessage.textContent = subjectWarning();
      render();
    } catch {
      document.getElementById('mtMessage').textContent = 'タグを保存できませんでした。もう一度試してください。';
    }
  }
  if (tagDialog()) {
    document.getElementById('mtSave').addEventListener('click', saveTagEditor);
    document.getElementById('mtCancel').addEventListener('click', () => tagDialog().close());
    tagDialog().addEventListener('close', () => { tagUrls.forEach(url => URL.revokeObjectURL(url)); tagUrls = []; tagEditing = null; });
  }
  // 「選んだ教材」欄：保存した教材と新しい写真の合計枚数・サムネイル・個別の解除
  function renderSelection() {
    selectionUrls.forEach(url => URL.revokeObjectURL(url)); selectionUrls = [];
    const list = el('materialSelectionList');
    list.replaceChildren();
    const card = (file, name, note, label, remove) => {
      const item = document.createElement('div'); item.className = 'ms-item';
      const image = document.createElement('img'); image.src = URL.createObjectURL(file); selectionUrls.push(image.src); image.alt = '';
      const title = document.createElement('span'); title.className = 'ms-name'; title.textContent = name;
      const meta = document.createElement('span'); meta.className = 'ms-note'; meta.textContent = note;
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ms-remove';
      button.textContent = '×'; button.setAttribute('aria-label', label); button.disabled = busy;
      button.addEventListener('click', () => { if (!busy) remove(); });
      item.append(image, title, meta, button);
      list.append(item);
    };
    selectedRecords().forEach(record => card(pickedFiles(record)[0], record.name, `保存・${pickedIndexes(record).length}枚`, `「${record.name}」の選択を外す`, () => toggleSaved(record)));
    selectedFiles.forEach((file, index) => card(file, `新しい写真${index + 1}`, '1枚', `新しい写真${index + 1}の選択を外す`, () => {
      selectedFiles.splice(index, 1);
      photoMessage.textContent = '';
      renderPhotos();
    }));
    const total = selectedTotal();
    el('materialSelectionCount').textContent = `合計 ${total}／5枚`;
    el('materialSelectionEmpty').hidden = total > 0;
    list.hidden = total === 0;
    el('photoCount').textContent = total ? `合計${total}／5枚 選択済み` : '写真はまだ選ばれていません';
  }
  window.renderMaterialSelection = () => renderSelection();
  function renderSavedRows(items) {
    const grid = el('materialGrid');
    const scroll = grid.scrollTop;
    grid.replaceChildren();
    items.forEach(item => {
      const isSelected = savedSelection.includes(item.id);
      const picked = isSelected ? pickedIndexes(item) : [];
      const row = document.createElement('div'); row.className = 'mb-saved-row'; row.dataset.selected = String(isSelected);
      const zoom = document.createElement('button'); zoom.type = 'button'; zoom.className = 'mb-zoom'; zoom.setAttribute('aria-label', `${item.name}の写真を拡大`);
      const image = document.createElement('img'); image.src = URL.createObjectURL(item.files[0]); urls.push(image.src); image.alt = ''; image.loading = 'lazy';
      const mark = document.createElement('span'); mark.className = 'mb-zoom-mark'; mark.textContent = '＋'; mark.setAttribute('aria-hidden','true');
      zoom.append(image,mark); zoom.addEventListener('click', () => openPhotoZoom(item));
      const button = document.createElement('button'); button.type = 'button'; button.className = 'mb-material'; button.setAttribute('aria-pressed', String(savedSelection.includes(item.id)));
      const title = document.createElement('span'); title.className = 'mb-material-name'; title.textContent = item.name;
      const meta = document.createElement('span'); meta.className = 'mb-material-meta';
      const when = new Date(item.updatedAt || item.createdAt || 0);
      const last = (item.updatedAt || item.createdAt) && Number.isFinite(when.getTime()) ? `前回：${when.toLocaleDateString('ja-JP')} ${when.toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}` : '';
      const goal = item.goal ? (expired(item) ? `目標 ${item.goal.replaceAll('-','/')}` : dayNumber(item.goal) === dayNumber(today()) ? '目標は今日！' : `目標まであと${dayNumber(item.goal)-dayNumber(today())}日`) : '';
      const count = isSelected && picked.length < item.files.length ? `写真${item.files.length}枚中${picked.length}枚を選択` : `写真${item.files.length}枚`;
      meta.textContent = [last, `${subjects[item.subject] || '教材'} · ${count}`, goal].filter(Boolean).join(' · ');
      const tick = document.createElement('span'); tick.className = 'mb-row-check'; tick.textContent = '✓'; tick.setAttribute('aria-hidden','true');
      // 写真ごとのタグ（確認済みの単元・タグのない枚数・選んだ教科と違うタグ）
      const infos = item.files.map((_, index) => infoAt(item, index));
      const units = [...new Set(infos.filter(isTagged).map(info => info.unit))];
      const untagged = infos.filter(info => !isTagged(info)).length;
      const others = [...new Set(infos.filter(info => isTagged(info) && subjects[subject.value] && info.subject !== subject.value).map(info => subjects[info.subject]))];
      const tags = document.createElement('span'); tags.className = 'mb-material-tags';
      tags.textContent = [units.length ? `単元：${units.join('・')}` : '', untagged ? `タグなし${untagged}枚` : '', others.length ? `⚠ ${others.join('・')}のタグ` : ''].filter(Boolean).join(' · ');
      button.append(title,meta,tags,tick);
      button.addEventListener('click', () => toggleSaved(item));
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'mb-tag-edit';
      edit.setAttribute('aria-label', `${item.name}の教科・単元タグを直す`);
      edit.innerHTML = '<span aria-hidden="true">✎</span>タグ';
      edit.addEventListener('click', () => openTagEditor(item));
      row.append(zoom,button,edit);
      // 写真が2枚以上の教材は、写真をタップして1枚ずつ選ぶ・外す。
      if (item.files.length > 1) {
        const strip = document.createElement('div'); strip.className = 'mb-photo-strip';
        strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', `${item.name}の写真`);
        item.files.forEach((file, index) => {
          const photoButton = document.createElement('button'); photoButton.type = 'button'; photoButton.className = 'mb-photo';
          photoButton.setAttribute('aria-pressed', String(picked.includes(index)));
          const info = infos[index];
          const mismatch = isTagged(info) && subjects[subject.value] && info.subject !== subject.value;
          photoButton.setAttribute('aria-label', `${item.name}の${index + 1}枚目（${isTagged(info) ? `${subjects[info.subject]}・${info.unit}` : 'タグなし'}）`);
          photoButton.dataset.mismatch = String(Boolean(mismatch));
          const photoImage = document.createElement('img'); photoImage.src = URL.createObjectURL(file); urls.push(photoImage.src); photoImage.alt = ''; photoImage.loading = 'lazy';
          const check = document.createElement('span'); check.className = 'mb-photo-check'; check.textContent = '✓'; check.setAttribute('aria-hidden','true');
          photoButton.append(photoImage, check);
          if (mismatch) photoButton.append(Object.assign(document.createElement('span'), { className: 'mb-photo-warn', textContent: '⚠' }));
          photoButton.addEventListener('click', () => togglePhoto(item, index));
          strip.append(photoButton);
        });
        row.append(strip);
      }
      grid.append(row);
    });
    grid.scrollTop = scroll;
  }
  function renderGrid(target, items) {
    const grid = el(target);
    grid.replaceChildren();
    items.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'mb-material';
      button.setAttribute('aria-pressed', String(savedSelection.includes(item.id)));
      const picture = document.createElement('span'); picture.className = 'mb-picture';
      const image = document.createElement('img');
      image.src = URL.createObjectURL(item.files[0]); urls.push(image.src);
      image.alt = ''; image.loading = 'lazy'; picture.append(image);
      const tick = document.createElement('b'); tick.className = 'mb-tick'; tick.textContent = '✓'; tick.setAttribute('aria-hidden','true'); picture.append(tick);
      if (item.goal) {
        const date = document.createElement('span');
        date.className = expired(item) ? 'mb-watermark' : 'mb-countdown';
        date.textContent = expired(item) ? item.goal.replaceAll('-','/') :
          dayNumber(item.goal) === dayNumber(today()) ? '目標は今日！' : `目標まであと${dayNumber(item.goal)-dayNumber(today())}日`;
        picture.append(date);
      }
      const title = document.createElement('span'); title.className = 'mb-material-name'; title.textContent = item.name;
      const meta = document.createElement('span'); meta.className = 'mb-material-meta'; meta.textContent = `${subjects[item.subject] || '教材'} · 写真${item.files.length}枚`;
      button.append(picture,title,meta);
      button.addEventListener('click', () => toggleSaved(item));
      grid.append(button);
    });
  }
  function render() {
    urls.forEach(url => URL.revokeObjectURL(url)); urls = [];
    const sorted = [...records].filter(r => r.files?.length && (!subjectFilter || r.subject === subjectFilter ||
      r.files.some((_, index) => isTagged(infoAt(r, index)) && infoAt(r, index).subject === subjectFilter))).sort((a,b) => b.updatedAt-a.updatedAt);
    const filterSelect = el('materialFilter');
    if (filterSelect) filterSelect.value = subjectFilter || '';
    savedSelection = savedSelection.filter(id => records.some(r => r.id === id && r.files?.length));
    if (!savedSelection.includes(chosen)) chosen = savedSelection.at(-1) || null;
    renderSavedRows(sorted);
    renderGrid('materialArchiveGrid', sorted);
    el('materialEmpty').textContent = sorted.length ? '' : '保存した教材はまだないよ。新しい教材から問題を作ってみよう。';
    el('materialArchiveEmpty').textContent = sorted.length ? '' : '問題を作った教材が、ここに並ぶよ。';
    el('materialNew').hidden = tab !== 'new' || archive;
    el('materialSaved').hidden = tab !== 'saved' || archive;
    el('materialArchive').hidden = !archive;
    el('takePhoto').setAttribute('aria-pressed', String(tab === 'new' && !archive));
    el('choosePhoto').setAttribute('aria-pressed', String(tab === 'saved' && !archive));
    el('materialWorkspace').classList.toggle('mb-saved-compact', tab === 'saved' && !archive);
    requestAnimationFrame(updateCompactHeight);
    const actions = el('materialPhotoActions');
    const photoSection = el(tab === 'new' ? 'newPhotoSection' : 'savedPhotoSection');
    if (actions.parentElement !== photoSection) photoSection.querySelector('h2').after(actions);
    const current = records.find(r => r.id === chosen);
    el('materialGoalEditor').hidden = !current;
    el('savedMaterialGoal').value = current?.goal || '';
    renderSelection();
    syncMaterialSubject(); controls();
  }
  async function rememberParts(snapshot, result) {
    try {
      await ready;
      const used = new Set(snapshot.files);
      const now = Date.now();
      const problems = result.questions.map(q => q.problem).filter(p => typeof p === 'string');
      const updates = snapshot.parts.saved
        .map(id => records.find(r => r.id === id))
        .filter(r => r && r.files.some(file => used.has(file)))
        .map(r => ({ ...r, updatedAt: now, problems: [...(r.problems || []), ...problems].slice(-60) }));
      const newFiles = snapshot.parts.newFiles.filter(file => used.has(file));
      let created = null;
      if (newFiles.length) {
        const units = [...new Set(result.questions.map(q => q.unit).filter(u => typeof u === 'string' && u.trim()))];
        created = {
          id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          files: newFiles, subject: snapshot.subject, goal: snapshot.goal, hobby: snapshot.hobby,
          name: snapshot.name || units.join('・').slice(0,80) || `${subjects[snapshot.subject]}の教材`,
          createdAt: now, updatedAt: now, photoInfo: await buildInfo(newFiles, now), problems: problems.slice(-60)
        };
        updates.push(created);
      }
      await new Promise((resolve,reject) => {
        const tx = db.transaction('materials','readwrite');
        updates.forEach(item => tx.objectStore('materials').put(item));
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
      records = [...updates, ...records.filter(r => !updates.some(u => u.id === r.id))];
      if (created) {
        // 新しい写真は保存した教材になったので、選択もそちらに引き継ぐ（同じ写真を二重に選ばない）。
        savedSelection = [...savedSelection, created.id];
        selectedFiles = selectedFiles.filter(file => !newFiles.includes(file));
        renderPhotos();
      }
      el('materialStatus').textContent = '教材を保存したよ。次回から写真を撮り直さずに続けられるよ。';
      render();
    } catch {
      el('materialStatus').textContent = '問題は作れましたが、教材を保存できませんでした。ブラウザの保存容量・設定を確認してください。';
    }
  }
  function changeTab(next) {
    if (busy) return;
    tab = next; archive = false; photoMessage.textContent = '';
    if (next === 'saved' && subjects[subject.value]) subjectFilter = subject.value;
    el('materialStatus').textContent = '';
    // 期限が過ぎた教材は「他の教材を選ぶ」から選び直す。
    render();
  }
  el('takePhoto').addEventListener('click', () => {
    if (tab !== 'new') changeTab('new');
    photo.click();
  });
  el('choosePhoto').addEventListener('click', () => {
    changeTab('saved');
    el('savedPhotoSection').querySelector('h2').focus({ preventScroll:true });
  });
  el('materialOther').addEventListener('click', () => {
    if (busy) return;
    archive = true; render(); el('materialArchiveTitle').focus();
  });
  el('materialArchiveBack').addEventListener('click', () => {
    if (busy) return;
    archive = false;
    render(); el('choosePhoto').focus();
  });
  el('deleteMaterial').addEventListener('click', () => deleteMaterial(records.find(r => r.id === chosen)));
  el('savedMaterialGoal').addEventListener('change', async () => {
    if (busy) return;
    const current = records.find(r => r.id === chosen);
    if (!current) return;
    const updated = { ...current, goal: el('savedMaterialGoal').value };
    try {
      await ready;
      await new Promise((resolve,reject) => {
        const tx = db.transaction('materials','readwrite');
        tx.objectStore('materials').put(updated);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
      records = records.map(r => r.id === updated.id ? updated : r);
      el('materialStatus').textContent = '目標の日にちを保存したよ。';
      render();
    } catch {
      el('materialStatus').textContent = '日にちを保存できませんでした。もう一度試してください。';
      render();
    }
  });
  subject.addEventListener('change', () => {
    if (subjectFilter === subject.value) return;
    subjectFilter = subjects[subject.value] ? subject.value : null;
    savedSelection = savedSelection.filter(id => records.find(r => r.id === id)?.subject === subject.value);
    chosen = null;
    render();
  });
  el('materialFilter')?.addEventListener('change', event => {
    if (busy) return;
    subjectFilter = subjects[event.target.value] ? event.target.value : null;
    render();
  });
  el('navBuild').addEventListener('click', () => {
    const next = subjects[subject.value] ? subject.value : null;
    requestAnimationFrame(updateCompactHeight);
    if (subjectFilter === next) return;
    subjectFilter = next;
    render();
  });
  window.selectNewMaterial = () => changeTab('new');
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  window.addEventListener('pageshow', render);
  function scheduleDateRefresh() {
    const next = new Date(); next.setHours(24,0,0,20);
    setTimeout(() => { render(); scheduleDateRefresh(); }, next - new Date());
  }
  scheduleDateRefresh();
  render();
  return {
    controls,
    openSubject,
    reset() {
      window.closeUnitReview?.();
      subjectFilter = null;
      savedSelection = [];
      savedPhotoPick = new Map();
      el('materialGoal').value = ''; el('materialName').value = '';
      changeTab('new');
    },
    selectedSavedFiles,
    subjectWarning,
    findSavedPhoto,
    pickSavedPhoto,
    confirmTags,
    // 確認済みのタグ（教科・単元）。タグのない写真は null（AIで判定する）。
    tagOf(file) {
      for (const record of records) {
        const index = record.files?.indexOf(file) ?? -1;
        if (index >= 0) {
          const info = infoAt(record, index);
          const english = englishOf(info);
          return isTagged(info) ? { subject: info.subject, unit: info.unit, ...(english ? { english } : {}) } : null;
        }
      }
      return null;
    },
    async request({ newOnly = false } = {}) {
      const items = newOnly ? [] : selectedRecords();
      if (!newOnly && !items.length && !selectedFiles.length) throw new Error('使いたい教材を選んでね。');
      if (items.length) await ready.catch(() => { throw new Error('保存した教材を読み込めません。新しい教材から写真を選んでね。'); });
      // 保存した教材1つだけ：従来どおりその教材として作る
      if (items.length === 1 && !selectedFiles.length) {
        const item = items[0];
        return { ...item, files: [...getPhotoFiles(pickedFiles(item))], hobby: item.hobby || '' };
      }
      if (!subjects[subject.value]) throw new Error('はじめに教科を選んでね。');
      // 複数の保存教材・新しい写真の組み合わせ：まとめて1回の問題作成に使う
      if (items.length) {
        const files = getPhotoFiles([...items.flatMap(pickedFiles), ...selectedFiles]);
        return {
          id: null, files: [...files], subject: subject.value,
          goal: el('materialGoal').value, name: el('materialName').value.trim(),
          hobby: hobbyInput.value.trim() || items.find(r => r.hobby)?.hobby || '',
          problems: items.flatMap(r => r.problems || []).slice(-60),
          parts: { saved: items.map(r => r.id), newFiles: [...selectedFiles] }
        };
      }
      const prior = records.find(r => r.subject === subject.value && r.files?.length === selectedFiles.length && r.files.every((file,index) => file === selectedFiles[index]));
      return {
        id: prior?.id || null, files: [...getPhotoFiles()], subject: subject.value,
        goal: el('materialGoal').value, name: el('materialName').value.trim(),
        hobby: hobbyInput.value.trim(), problems: prior?.problems || []
      };
    },
    async remember(snapshot, result) {
      if (snapshot.parts) return rememberParts(snapshot, result);
      try {
        await ready;
        const units = [...new Set(result.questions.map(q => q.unit).filter(u => typeof u === 'string' && u.trim()))];
        // 保存した教材は、今回選ばなかった写真も含めて元の写真をそのまま残す。
        const stored = snapshot.id ? records.find(r => r.id === snapshot.id) : null;
        const now = Date.now();
        const item = { ...snapshot,
          ...(stored ? { files: stored.files, photoInfo: stored.photoInfo, createdAt: stored.createdAt } : { photoInfo: await buildInfo(snapshot.files, now), createdAt: now }),
          id: snapshot.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
          name: snapshot.name || units.join('・').slice(0,80) || `${subjects[snapshot.subject]}の教材`,
          updatedAt: Date.now(),
          problems: [...(snapshot.problems || []), ...result.questions.map(q => q.problem)].filter(p => typeof p === 'string').slice(-60)
        };
        await new Promise((resolve,reject) => {
          const tx = db.transaction('materials','readwrite');
          tx.objectStore('materials').put(item);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        records = [item,...records.filter(r => r.id !== item.id)]; chosen = item.id;
        // 新しい写真から作った教材は、保存した教材として選択を引き継ぐ（同じ写真を二重に選ばない）。
        if (!savedSelection.includes(item.id)) { savedSelection = [...savedSelection, item.id]; savedPhotoPick.delete(item.id); }
        const before = selectedFiles.length;
        selectedFiles = selectedFiles.filter(file => !item.files.includes(file));
        if (selectedFiles.length !== before) renderPhotos();
        el('materialStatus').textContent = '教材を保存したよ。次回から写真を撮り直さずに続けられるよ。';
        render();
      } catch {
        el('materialStatus').textContent = '問題は作れましたが、教材を保存できませんでした。ブラウザの保存容量・設定を確認してください。';
      }
    }
  };
})();

// 英語画面のフッターから本体の画面を開く。
const pageParams = new URLSearchParams(location.search);
const footerView = pageParams.get("view");
if (footerView === "builder" || footerView === "report" || footerView === "settingsPanel") {
  document.getElementById(NAV_IDS[footerView]).click();
}
// 英語ページから：英語と練習の種類（聞く・読む・書く・話す）を選んだ状態で、教材選択画面を開く。
if (footerView === "builder" && pageParams.get("subject") === "english") {
  (async () => {
    await materialBuilder.openSubject("english", { materialId: pageParams.get("material"), source: pageParams.get("source") });
    for (const [key, id] of [["goal", "materialGoal"], ["name", "materialName"], ["hobby", "hobby"]]) {
      const value = pageParams.get(key);
      if (value) document.getElementById(id).value = value.slice(0, 80);
    }
    window.selectEnglishSkill?.(pageParams.get("skill"));
    // 再読み込みで選択をやり直さないよう、アドレスを教材選択画面だけにする。
    history.replaceState(null, "", location.pathname + "?view=builder");
  })();
}
