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
function updateHomeAction() {
  const labels = { empty: "問題を作る", active: "続きから解く", complete: "結果を見る" };
  document.getElementById("beginLabel").textContent = busy ? "作成中の画面へ" : labels[learningStage];
  document.getElementById("newProblem").hidden = learningStage === "empty" || busy;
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
document.getElementById("takePhoto").addEventListener("click", () => cameraPhoto.click());
document.getElementById("choosePhoto").addEventListener("click", () => photo.click());
function setBusy(value) {
  busy = value;
  updateHomeAction();
  for (const el of [generate, photo, cameraPhoto, hobbyInput, displayMode,
    document.getElementById("takePhoto"), document.getElementById("choosePhoto"),
    ...preview.querySelectorAll("button")]) el.disabled = value;
  generate.textContent = value ? "作っています…" : "この写真から問題を作る";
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
function showQuestions(result, listening = false) {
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
  let attemptSaved = false;
  function showSummary() {
    learningStage = "complete";
    updateHomeAction();
    const studyRecord = {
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
generate.addEventListener("click", async () => {
  if (busy) return;
  let files;
  const hobby = hobbyInput.value.trim();
  try { files = getPhotoFiles(); }
  catch (error) { photoMessage.textContent = error.message; return; }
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
    const subject = document.getElementById("subject").value;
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
        subject,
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
    showQuestions(result, listening);
  } catch (error) {
    question.textContent = "エラー：" + error.message + " 写真と入力内容は残っています。もう一度お試しください。";
  } finally {
    clearInterval(timer);
    setBusy(false);
  }
});
// 学習レポートを開く
const VIEWS = ["home", "builder", "report", "pastProblems", "settingsPanel"];
const NAV_IDS = { home: "navHome", builder: "navBuild", report: "navReport", pastProblems: "navReport", settingsPanel: "navSettings" };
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
const pastProblemsLink = document.getElementById("pastProblemsLink");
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
pastProblemsLink.addEventListener("click", () => {
  renderPastProblems();
  showView("pastProblems");
  document.getElementById("pastProblemsTitle").focus({ preventScroll: true });
});
document.getElementById("pastProblemsBack").addEventListener("click", () => {
  showView("report");
  pastProblemsLink.focus();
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
// 学習レポート：既存の学習履歴を読み取り、グラフを描画（保存データは変更しない）
const reportState = { period: 'day', mode: 'both' };
function reportStartOfDay(value) {
  const d = new Date(value); d.setHours(0, 0, 0, 0); return d;
}
function reportWeekStart(value) {
  const d = reportStartOfDay(value); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d;
}
function reportMonthStart(value) {
  const d = reportStartOfDay(value); d.setDate(1); return d;
}
function reportKey(value, period) {
  const d = period === 'week' ? reportWeekStart(value) : period === 'day' ? reportStartOfDay(value) : reportMonthStart(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function reportAdvance(date, unit, n) {
  const d = new Date(date);
  if (unit === 'day') d.setDate(d.getDate() + n);
  else if (unit === 'week') d.setDate(d.getDate() + 7 * n);
  else d.setMonth(d.getMonth() + n);
  return d;
}
function reportLabel(date, unit) {
  if (unit === 'day') return `${date.getMonth() + 1}/${date.getDate()}`;
  if (unit === 'week') return `${date.getMonth() + 1}/${date.getDate()}〜`;
  return `${date.getFullYear() % 100}/${date.getMonth() + 1}`;
}
function reportBuckets() {
  const records = readHistory().filter(r => Number.isFinite(new Date(r.date).getTime()));
  const unit = reportState.period === 'all' ? 'month' : reportState.period;
  const today = new Date();
  let first, number;
  if (reportState.period === 'day') { number = 7; first = reportStartOfDay(today); first.setDate(first.getDate() - 6); }
  else if (reportState.period === 'week') { number = 7; first = reportWeekStart(today); first.setDate(first.getDate() - 42); }
  else if (reportState.period === 'month') { number = 6; first = reportMonthStart(today); first.setMonth(first.getMonth() - 5); }
  else {
    const dates = records.map(r => new Date(r.date));
    first = reportMonthStart(dates.length ? new Date(Math.min(...dates.map(d => d.getTime()))) : today);
    const last = reportMonthStart(today);
    number = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1;
    number = Math.max(1, Math.min(number, 120)); // 横スクロールで最大10年分を表示
    if (number === 120) first = reportAdvance(last, 'month', -119);
  }
  const buckets = Array.from({ length: number }, (_, i) => {
    const d = reportAdvance(first, unit, i);
    return { key: reportKey(d, unit), label: reportLabel(d, unit), total: 0, correct: 0 };
  });
  const index = new Map(buckets.map(b => [b.key, b]));
  records.forEach(r => {
    const b = index.get(reportKey(new Date(r.date), unit));
    if (!b) return;
    const n = Math.max(0, Number(r.total) || 0);
    b.total += n; b.correct += Math.max(0, Math.min(n, Number(r.correct) || 0));
  });
  return buckets;
}
function reportSvg(buckets) {
  const showCount = reportState.mode !== 'rate', showRate = reportState.mode !== 'count';
  const w = Math.max(600, buckets.length * 76 + 110), h = 300;
  const left = 48, right = w - 50, top = 22, bottom = 244;
  const step = (right - left) / buckets.length;
  const maxCount = Math.max(5, ...buckets.map(b => b.total));
  const maxAxis = Math.ceil(maxCount / 5) * 5;
  const yCount = v => bottom - v / maxAxis * (bottom - top);
  const yRate = v => bottom - v / 100 * (bottom - top);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let chunks = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><g font-family="system-ui,sans-serif">`];
  for (let i = 0; i <= 5; i++) {
    const yy = bottom - (bottom - top) * i / 5;
    chunks.push(`<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="#d5e6f4" stroke-width="1"/>`);
    if (showCount) chunks.push(`<text x="${left - 8}" y="${yy + 4}" fill="#435b75" font-size="12" text-anchor="end">${Math.round(maxAxis * i / 5)}</text>`);
    if (showRate) chunks.push(`<text x="${right + 8}" y="${yy + 4}" fill="#245e97" font-size="12" text-anchor="start">${i * 20}%</text>`);
  }
  buckets.forEach((b, i) => {
    const x = left + step * (i + .5);
    if (showCount && b.total > 0) { const y = yCount(b.total); chunks.push(`<rect x="${x - Math.min(27, step * .33)}" y="${y}" width="${Math.min(54, step * .66)}" height="${bottom - y}" rx="4" fill="#f76595"/>`); }
    chunks.push(`<text x="${x}" y="${bottom + 23}" fill="#2b4662" font-size="${buckets.length > 10 ? 10 : 12}" text-anchor="middle">${esc(b.label)}</text>`);
  });
  // 解答履歴のない区間は線をつながない（正解率を0%と誤認させない）
  if (showRate) {
    let run = [];
    const flush = () => { if (run.length > 1) chunks.push(`<polyline points="${run.map(p => p.join(',')).join(' ')}" fill="none" stroke="#35aeee" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>`); run = []; };
    buckets.forEach((b, i) => {
      if (!b.total) { flush(); return; }
      run.push([left + step * (i + .5), yRate(Math.min(100, b.correct / b.total * 100))]);
    }); flush();
    buckets.forEach((b, i) => { if (!b.total) return; const x = left + step * (i + .5), y = yRate(Math.min(100, b.correct / b.total * 100)); chunks.push(`<circle cx="${x}" cy="${y}" r="5.5" stroke="#35aeee" stroke-width="3" fill="white"/>`); });
  }
  chunks.push('</g></svg>'); return { markup: chunks.join(''), width: w };
}
function renderStudyReport() {
  const buckets = reportBuckets(), stats = calculateStats(buckets);
  document.querySelectorAll('[data-report-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.reportPeriod === reportState.period)));
  document.querySelectorAll('[data-report-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.reportMode === reportState.mode)));
  const labels = { both: '解いた問題数と正解率の推移', count: '解いた問題数の推移', rate: '正解率の推移' };
  document.getElementById('reportChartTitle').textContent = labels[reportState.mode];
  const legend = document.getElementById('reportLegend');
  legend.children[0].hidden = reportState.mode === 'rate';
  legend.children[1].hidden = reportState.mode === 'count';
  const chart = document.getElementById('reportChart'), scroll = chart.parentElement;
  const svg = reportSvg(buckets);
  chart.innerHTML = svg.markup; chart.style.width = svg.width + 'px';
  chart.setAttribute('aria-label', `${labels[reportState.mode]}。` + buckets.map(b => `${b.label}、${b.total}問、正解率${b.total ? Math.round(b.correct / b.total * 100) + '%' : '記録なし'}`).join('。'));
  scroll.scrollLeft = svg.width > scroll.clientWidth ? svg.width - scroll.clientWidth : 0;
  document.getElementById('reportCount').innerHTML = `${stats.total}<small> 問</small>`;
  document.getElementById('reportCorrect').innerHTML = `${stats.correct}<small> 問</small>`;
  document.getElementById('reportRate').textContent = stats.rate === null ? '—' : `${stats.rate}%`;
  document.getElementById('reportChartNote').textContent = reportState.period === 'all' ? '全期間を月ごとに集計。横にスクロールできます。' : '各期間の記録を集計。記録のない日は正解率を表示しません。';
  document.getElementById('reportMessage').textContent = stats.total === 0 ? 'この期間の記録はまだないよ。問題にチャレンジしてみよう！' : `${stats.total}問にチャレンジしたね！ ${stats.correct}問正解。これからも自分のペースで続けよう。`;
}
document.querySelectorAll('[data-report-period]').forEach(b => b.addEventListener('click', () => { reportState.period = b.dataset.reportPeriod; renderStudyReport(); }));
document.querySelectorAll('[data-report-mode]').forEach(b => b.addEventListener('click', () => { reportState.mode = b.dataset.reportMode; renderStudyReport(); }));
document.getElementById('reportBackTop').addEventListener('click', () => showView('home'));
// 既存の showView を保持しつつ、レポート表示時だけグラフを更新
const originalShowViewForReport = showView;
showView = function (which) { originalShowViewForReport(which); if (which === 'report') renderStudyReport(); };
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
    const response = await fetch('/study-advice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ units: uaAdviceUnits })
    });
    if (!response.ok) throw new Error('Advice request failed');
    const { advice } = await response.json();
    if (typeof advice !== 'string' || !advice.trim()) throw new Error('Empty advice');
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
  document.getElementById('uaRate').textContent = rate === null ? '—' : rate + '%';
  document.getElementById('uaRateText').textContent = rate === null ? '—' : rate + '%';
  document.getElementById('uaCount').textContent = total + '問';
  document.getElementById('uaCorrect').textContent = correct + '問';
  document.getElementById('uaDonut').style.setProperty('--rate', (rate || 0) + '%');
  const chart = document.getElementById('uaChart');
  chart.innerHTML = uaSvg(units);
  chart.setAttribute('aria-label', units.length ? units.map(u => `${u.name}、${u.total}問、正解率${Math.round(u.correct / u.total * 100)}%`).join('。') : 'この期間の単元記録はまだありません');
  const list = document.getElementById('uaDetails'); list.replaceChildren();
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
  uaAdviceUnits = units.slice(0, 20).map(unit => ({ ...unit, name: unit.name.slice(0, 80) }));
  uaAdviceKey = JSON.stringify([uaState.period, uaAdviceUnits]);
  uaAdviceStatus.textContent = units.length ? '' : '学習内容の記録がたまると、AIコメントを作れるよ。';
  uaAdviceHint = uaAdvice(units);
  displayUnitAdvice();
}
document.querySelectorAll('[data-ua-period]').forEach(btn => btn.addEventListener('click', () => { uaState.period = btn.dataset.uaPeriod; renderUnitAnalysis(); }));
document.getElementById('uaBack').addEventListener('click', () => showView('home'));
const reportDetailBack = document.getElementById('reportDetailBack');
document.getElementById('unitAnalysisLink').addEventListener('click', () => {
  reportDetailBack.hidden = true;
  showView('unitAnalysis');
});
document.getElementById('reportDetailLink').addEventListener('click', () => {
  reportDetailBack.hidden = false;
  showView('unitAnalysis');
  reportDetailBack.focus({ preventScroll: true });
});
reportDetailBack.addEventListener('click', () => {
  showView('report');
  document.getElementById('reportDetailLink').focus({ preventScroll: true });
});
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
