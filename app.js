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
  previewUrls.forEach(url => URL.revokeObjectURL(url));
  previewUrls = [];
  preview.replaceChildren();
  selectedFiles.forEach((file, index) => {
    const card = document.createElement("div");
    card.className = "photo-card";
    const img = document.createElement("img");
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    img.src = url;
    img.alt = "教材の写真 " + (index + 1);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "写真" + (index + 1) + "を削除";
    remove.disabled = busy;
    remove.addEventListener("click", () => {
      if (busy) return;
      selectedFiles.splice(index, 1);
      photoMessage.textContent = "";
      renderPhotos();
    });
    card.append(img, remove);
    preview.append(card);
  });
  document.getElementById("photoCount").textContent = selectedFiles.length
    ? selectedFiles.length + "／5枚 選択済み" : "写真はまだ選ばれていません";
}
for (const input of [photo, cameraPhoto]) {
  input.addEventListener("change", () => {
    if (!input.files.length || busy) return;
    try {
      const files = [...selectedFiles, ...Array.from(input.files)];
      getPhotoFiles(files);
      selectedFiles = files;
      photoMessage.textContent = "";
      renderPhotos();
    } catch (error) { photoMessage.textContent = error.message; }
    input.value = "";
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
function showQuestions(result, listening = false, subject = "unknown") {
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
  updateHomeAction();
  let currentIndex = 0;
  const scores = new Map();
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
  function stars(rate) {
    const count = Math.round(rate / 10);
    return "★".repeat(count) + "☆".repeat(10 - count);
  }
  function moveToQuestion() {
    question.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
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
    learningStage = "complete";
    updateHomeAction();
    const studyRecord = {
      subject: normalizeReportSubject(subject),
      date: new Date().toISOString(),
      total: result.questions.length,
      correct: [...scores.values()].filter(Boolean).length,
      review: result.questions.map(({ problem, diagram, choices, answer, explanation, audioText }) => ({
        problem, diagram, choices, answer, explanation, audioText
      })),
      units: result.questions.map((item, index) => ({
        name: item.unit || "単元未設定",
        correct: scores.get(index) === true
      }))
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
      try {
        const times=JSON.parse(localStorage.getItem('minnaStudyTimes') || '[]');
        localStorage.setItem('minnaStudyTimes',JSON.stringify([...(Array.isArray(times)?times:[]),{date:studyRecord.date,seconds:Math.max(0,Math.floor((Date.now()-minnaStarted)/1000))}].slice(-1000)));
      } catch (_) { /* 既存の成績保存はそのまま */ }
    } catch (error) {
      console.error("成績を保存できませんでした", error);
    }
    renderStudyResults({
      container: question,
      questions: listening ? result.questions.map(item => ({
        ...item, explanation: "聞いた英文：" + item.audioText + "\n\n" + item.explanation
      })) : result.questions,
      scores, moveToQuestion,
      onRetry: () => {
        currentIndex = 0;
        scores.clear();
        attemptSaved = false;
        minnaStarted = Date.now();
        learningStage = "active";
        updateHomeAction();
        showCurrentQuestion();
        moveToQuestion();
      }
    });
  }
  function showCurrentQuestion() {
    question.replaceChildren();
    const item = result.questions[currentIndex];
    if (result.notice) {
      question.appendChild(makeBlock(result.notice));
    }
    const card = document.createElement("span");
    card.style.cssText =
      "display:block;margin:20px 0;padding:16px;" +
      "border:1px solid #ccc;border-radius:8px;" +
      "overflow-wrap:anywhere;";
    const title = document.createElement("strong");
    title.textContent =
      "問題 " + (currentIndex + 1) +
      "／" + result.questions.length +
      (listening ? "【リスニング・四択】" : item.type === "choice" ? "【三択】" : "【文字入力】");
    title.style.display = "block";
    card.append(title, makeBlock(item.problem));
    const diagram = createDiagram(item.diagram);
    if (diagram) {
      card.appendChild(diagram);
    }
    if (listening) card.append(makeEnglishAudioButton(item.audioText));
    const answerArea = document.createElement("span");
    answerArea.style.display = "block";
    const controls = [];
    let getAnswer;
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
      input.style.cssText =
        "display:block;width:100%;margin:8px 0;padding:12px;" +
        "font-size:16px;box-sizing:border-box;";
      label.appendChild(input);
      answerArea.appendChild(label);
      controls.push(input);
      getAnswer = () => input.value.trim();
    }
    const check = document.createElement("button");
    check.type = "button";
    check.textContent = "答え合わせ";
    styleButton(check);
    const feedback = makeBlock("");
    feedback.setAttribute("aria-live", "polite");
    const next = document.createElement("button");
    next.type = "button";
    next.textContent =
      currentIndex === result.questions.length - 1
        ? "結果を見る"
        : "次の問題へ";
    styleButton(next);
    next.hidden = true;
    next.style.display = "none";
    check.addEventListener("click", () => {
      if (scores.has(currentIndex)) return;
      const userAnswer = getAnswer();
      if (!userAnswer) {
        feedback.textContent = item.type === "choice"
          ? "答えを一つ選んでね。"
          : "先に答えを入力してね。";
        return;
      }
      const accepted = [item.answer, ...item.acceptedAnswers];
      const correct = item.type === "choice"
        ? userAnswer === item.answer
        : accepted.some((answer) =>
          normalizeAnswer(answer) === normalizeAnswer(userAnswer)
        );
      scores.set(currentIndex, correct);
      feedback.textContent =
        (correct ? "○ 正解！" : "× 不正解") +
        "\n\nあなたの答え：" + userAnswer +
        "\n\n正解：" + item.answer +
        (listening ? "\n\n聞いた英文：" + item.audioText : "") +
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
      if (currentIndex === result.questions.length - 1) {
        if (listening) window.speechSynthesis?.cancel();
        showSummary();
        return;
      }
      if (listening) window.speechSynthesis?.cancel();
      currentIndex++;
      showCurrentQuestion();
      moveToQuestion();
    });
    card.append(answerArea, check, feedback, next);
    question.appendChild(card);
  }
  showCurrentQuestion();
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

generate.addEventListener("click", async () => {
  if (busy) return;
  let snapshot;
  try { snapshot = await materialBuilder.request(); }
  catch (error) { photoMessage.textContent = error.message; return; }
  // request() の待機中に重複クリックされた場合は一度だけ送信する。
  if (busy) return;
  const files = snapshot.files;
  const previous = (snapshot.problems || []).slice(-20).map(p => p.slice(0,200));
  const hobby = snapshot.hobby + (previous.length ? '\n前回と違う問題を、同じ教材の範囲で作ってください。既出の問題：' + JSON.stringify(previous) : '');
  question.replaceChildren();
  setBusy(true);
  const started = Date.now();
  const elapsed = document.getElementById("elapsed");
  elapsed.textContent = "経過時間：0秒";
  const timer = setInterval(() => {
    elapsed.textContent = "経過時間：" + Math.floor((Date.now() - started) / 1000) + "秒";
  }, 1000);
  try {
    const images = await Promise.all(files.map(file => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("写真を読み込めませんでした。もう一度写真を選んでください。"));
      reader.onabort = () => reject(new Error("写真の読み込みが中断されました。"));
      reader.readAsDataURL(file);
    })));
    let subject = snapshot.subject;
    // 写真が示す教科と指定教科が違う場合だけ確認。AI判定が曖昧なら変更しない。
    // 判定サーバーが未設置の間は、警告を出して安全に中止する。
    try {
      const chosen = await verifyMaterialSubject(images, subject);
      if (chosen === null) { photoMessage.textContent = '教科を確認してから、もう一度問題を作ってね。'; return; }
      subject = chosen;
    } catch (checkError) {
      photoMessage.textContent = checkError.message + ' サーバーの設定を確認してから再度お試しください。';
      return;
    }
    const englishFormats = subject === "english"
      ? [...document.querySelectorAll('[name="englishFormat"]:checked')].map(input => input.value)
      : [];
    const listening = subject === "english" &&
      Boolean(document.querySelector('[data-english-skill="listen"][aria-pressed="true"]'));
    const response = await fetch("/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hobby,
        images,
        displayMode: displayMode.value,
        subject: subject === "unknown" ? "auto" : subject,
        englishFormats,
        listening
      })
    });
    let data;
    try { data = await response.json(); }
    catch { throw new Error("サーバーの応答を読めませんでした。少し待って、もう一度お試しください。"); }
    if (!response.ok) throw new Error(data.error || "問題を作成できませんでした。");
    let result;
    try { result = JSON.parse(data.question); }
    catch { throw new Error("問題の形式を読めませんでした。もう一度作成してください。"); }
    showQuestions(result, listening, subject);
    await materialBuilder.remember({...snapshot, subject}, result);
  } catch (error) {
    question.textContent = "エラー：" + error.message + " 写真と入力内容は残っています。もう一度お試しください。";
  } finally {
    clearInterval(timer);
    setBusy(false);
  }
});
// 学習レポートを開く
const VIEWS = ["home", "builder", "report", "pastProblems", "settingsPanel", "studyAdvice"];
const NAV_IDS = { home: "navHome", builder: "navBuild", report: "navReport", studyAdvice: "navReport", pastProblems: "navReport", settingsPanel: "navSettings" };
function showView(which) {
  VIEWS.forEach(id => { document.getElementById(id).hidden = id !== which; });
  new Set(Object.values(NAV_IDS)).forEach(id => {
    const btn = document.getElementById(id);
    if (id === NAV_IDS[which]) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (which === "home") { refreshDashboard(); updateHomeAction(); }
  if (which === "report") refreshReport();
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}
function readHistory() {
  try { const h = JSON.parse(localStorage.getItem("studyHistory") || "[]"); return Array.isArray(h) ? h : []; }
  catch { return []; }
}
const pastProblemsList = document.getElementById("pastProblemsList");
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
    title.textContent = `${dateFormat.format(new Date(record.date))}　${record.correct}／${record.total}問 正解`;
    attempt.append(title);
    // 問題文や図は、その回を開いたときに表示する。
    attempt.addEventListener("toggle", function loadReview() {
      if (!attempt.open) return;
      attempt.removeEventListener("toggle", loadReview);
      if (!Array.isArray(record.review) || !record.review.length) {
        const note = document.createElement("p");
        note.textContent = "この回は成績のみ保存されています。";
        attempt.append(note);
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
        card.append(heading, problem);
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
document.getElementById("settingsClose").addEventListener("click", () => showView("home"));
document.getElementById("navHome").addEventListener("click", () => showView("home"));
document.getElementById("navBuild").addEventListener("click", () => showView("builder"));
document.getElementById("navReport").addEventListener("click", () => showView("report"));
document.getElementById("navSettings").addEventListener("click", () => showView("settingsPanel"));
// 既存の画面遷移とナビ状態をそろえる
// 過去のクリック処理が実行された後、同じ画面を有効にする
document.getElementById("goHome").addEventListener("click", () => showView("home"));
document.getElementById("reportHome").addEventListener("click", () => showView("home"));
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
    detail.textContent = `正解 ${u.correct}問 ／ 復習したい問題 ${u.total - u.correct}問`;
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
  async function openSubject(value) {
    if (busy || !['japanese', 'math', 'science', 'social'].includes(value)) return;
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
    const latest = records.filter(item => item.subject === value && item.files?.length)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    subjectFilter = value;
    chosen = latest?.id || null;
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
    try { snapshot = await materialBuilder.request(); }
    catch (error) { photoMessage.textContent = error.message; return; }
    try {
      await ready;
      const item = { ...snapshot,
        id: snapshot.id || (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
        name: snapshot.name || `${subjects[snapshot.subject]}の教材`,
        createdAt: Date.now(), updatedAt: Date.now(),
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
      photoMessage.textContent = '';
      render();
      el('materialStatus').textContent = '写真と目標日を保存しました。次回から「保存した教材」で続けられるよ。';
    } catch (error) {
      el('materialStatus').textContent = '保存できませんでした。ブラウザの空き容量や設定を確認してください。';
    }
  });
  function controls() {
    el('materialWorkspace').querySelectorAll('button,input,select').forEach(input => { input.disabled = busy; });
  }
  let zoomFiles = [], zoomIndex = 0, zoomUrl = null;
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
    zoomFiles = item.files; zoomIndex = 0;
    el('materialZoomTitle').textContent = item.name;
    updateZoomPhoto(); zoomDialog.showModal();
  }
  el('materialZoomClose').addEventListener('click', () => zoomDialog.close());
  el('materialZoomPrev').addEventListener('click', () => { if (zoomIndex > 0) { zoomIndex--; updateZoomPhoto(); } });
  el('materialZoomNext').addEventListener('click', () => { if (zoomIndex + 1 < zoomFiles.length) { zoomIndex++; updateZoomPhoto(); } });
  zoomDialog.addEventListener('click', event => { if (event.target === zoomDialog) {
    const r = zoomDialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) zoomDialog.close();
  } });
  zoomDialog.addEventListener('close', () => {
    el('materialZoomImage').removeAttribute('src');
    if (zoomUrl) URL.revokeObjectURL(zoomUrl);
    zoomUrl = null; zoomFiles = [];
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
  function renderSavedRows(items) {
    const grid = el('materialGrid');
    const scroll = grid.scrollTop;
    grid.replaceChildren();
    items.forEach(item => {
      const row = document.createElement('div'); row.className = 'mb-saved-row'; row.dataset.selected = String(chosen === item.id);
      const zoom = document.createElement('button'); zoom.type = 'button'; zoom.className = 'mb-zoom'; zoom.setAttribute('aria-label', `${item.name}の写真を拡大`);
      const image = document.createElement('img'); image.src = URL.createObjectURL(item.files[0]); urls.push(image.src); image.alt = ''; image.loading = 'lazy';
      const mark = document.createElement('span'); mark.className = 'mb-zoom-mark'; mark.textContent = '＋'; mark.setAttribute('aria-hidden','true');
      zoom.append(image,mark); zoom.addEventListener('click', () => openPhotoZoom(item));
      const button = document.createElement('button'); button.type = 'button'; button.className = 'mb-material'; button.setAttribute('aria-pressed', String(chosen === item.id));
      const title = document.createElement('span'); title.className = 'mb-material-name'; title.textContent = item.name;
      const meta = document.createElement('span'); meta.className = 'mb-material-meta';
      const when = new Date(item.updatedAt || item.createdAt || 0);
      const last = (item.updatedAt || item.createdAt) && Number.isFinite(when.getTime()) ? `前回：${when.toLocaleDateString('ja-JP')} ${when.toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}` : '';
      const goal = item.goal ? (expired(item) ? `目標 ${item.goal.replaceAll('-','/')}` : dayNumber(item.goal) === dayNumber(today()) ? '目標は今日！' : `目標まであと${dayNumber(item.goal)-dayNumber(today())}日`) : '';
      meta.textContent = [last, `${subjects[item.subject] || '教材'} · 写真${item.files.length}枚`, goal].filter(Boolean).join(' · ');
      const tick = document.createElement('span'); tick.className = 'mb-row-check'; tick.textContent = '✓'; tick.setAttribute('aria-hidden','true');
      button.append(title,meta,tick);
      button.addEventListener('click', () => {
        if (busy) return;
        chosen = item.id;
        el('materialStatus').textContent = `「${item.name}」で、別の問題を作れるよ。`;
        photoMessage.textContent = ''; render();
      });
      row.append(zoom,button); grid.append(row);
    });
    grid.scrollTop = scroll;
  }
  function renderGrid(target, items) {
    const grid = el(target);
    grid.replaceChildren();
    items.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'mb-material';
      button.setAttribute('aria-pressed', String(chosen === item.id));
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
      button.addEventListener('click', () => {
        if (busy) return;
        chosen = item.id;
        el('materialStatus').textContent = `「${item.name}」で、別の問題を作れるよ。`;
        photoMessage.textContent = ''; render();
      });
      grid.append(button);
    });
  }
  function render() {
    urls.forEach(url => URL.revokeObjectURL(url)); urls = [];
    const sorted = [...records].filter(r => r.files?.length && (!subjectFilter || r.subject === subjectFilter)).sort((a,b) => b.updatedAt-a.updatedAt);
    if (subjectFilter && !sorted.some(r => r.id === chosen)) chosen = sorted[0]?.id || null;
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
    syncMaterialSubject(); controls();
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
    chosen = null;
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
      subjectFilter = null;
      el('materialGoal').value = ''; el('materialName').value = '';
      changeTab('new');
    },
    async request() {
      if (tab === 'saved') {
        await ready.catch(() => { throw new Error('保存した教材を読み込めません。新しい教材から写真を選んでね。'); });
        const item = records.find(r => r.id === chosen);
        if (!item) throw new Error('使いたい教材を選んでね。');
        return { ...item, files: [...getPhotoFiles(item.files)], hobby: item.hobby || '' };
      }
      if (!subjects[subject.value]) throw new Error('はじめに教科を選んでね。');
      const prior = records.find(r => r.subject === subject.value && r.files?.length === selectedFiles.length && r.files.every((file,index) => file === selectedFiles[index]));
      return {
        id: prior?.id || null, files: [...getPhotoFiles()], subject: subject.value,
        goal: el('materialGoal').value, name: el('materialName').value.trim(),
        hobby: hobbyInput.value.trim(), problems: prior?.problems || []
      };
    },
    async remember(snapshot, result) {
      try {
        await ready;
        const units = [...new Set(result.questions.map(q => q.unit).filter(u => typeof u === 'string' && u.trim()))];
        const item = { ...snapshot,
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
        el('materialStatus').textContent = '教材を保存したよ。次回から写真を撮り直さずに続けられるよ。';
        render();
      } catch {
        el('materialStatus').textContent = '問題は作れましたが、教材を保存できませんでした。ブラウザの保存容量・設定を確認してください。';
      }
    }
  };
})();

// 英語画面のフッターから本体の画面を開く。
const footerView = new URLSearchParams(location.search).get("view");
if (footerView === "builder" || footerView === "report" || footerView === "settingsPanel") {
  document.getElementById(NAV_IDS[footerView]).click();
}
