"use strict";
// リスニング問題の音声プレーヤー（ブラウザの読み上げ機能を使う。新しい有料音声サービスは使わない）。
// 3→2→1 のカウントダウンのあとに再生し、再生中は「よく聞いてね」と表示する。
// 学習モード：何度でも再生でき、速さを変えられる。テストモード：1問2回まで、速さは固定。
// 再生できなかったときは回数に数えず、もう一度押せるようにする。読み上げる英文は画面に出さない。
(() => {
  const RATES = [["ゆっくり", 0.7], ["ふつう", 0.9], ["はやい", 1.05]];
  const TEST_RATE = 0.9;
  const RATE_KEY = "manabiListeningRate";
  const savedRate = () => { try { const v = Number(localStorage.getItem(RATE_KEY)); return RATES.some(r => r[1] === v) ? v : 0.9; } catch { return 0.9; } };
  const supported = () => Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
  // 会話の話し手ごとに声（または声の高さ）を変える。
  function englishVoices() {
    if (!supported()) return [];
    const voices = window.speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
    const us = voices.filter(v => /^en[-_]US/i.test(v.lang));
    return [...us, ...voices.filter(v => !us.includes(v))];
  }
  if (supported()) { window.speechSynthesis.getVoices(); window.speechSynthesis.addEventListener?.("voiceschanged", () => {}); }

  let active = null; // 同時に1つだけ再生する
  function stopAll() {
    if (active) active.stop();
    try { window.speechSynthesis?.cancel(); } catch { }
  }

  function create({ lines, mode = "learning", plays = 0, maxPlays = mode === "test" ? 2 : Infinity, onPlayed = () => {} }) {
    const box = document.createElement("div");
    box.className = "lp-player";
    const stage = document.createElement("div");
    stage.className = "lp-stage";
    stage.setAttribute("aria-live", "assertive");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lp-play";
    const info = document.createElement("p");
    info.className = "lp-info";
    info.setAttribute("role", "status");
    box.append(stage, button);
    // 会話は、話す順番と話し手の記号だけを先に知らせる（内容は表示しない）。
    const order = [...new Set(lines.map(l => l.speaker).filter(Boolean))];
    if (order.length >= 2) {
      const who = document.createElement("p");
      who.className = "lp-speakers";
      who.textContent = `👥 ${order.length}人の会話：` + order.map((name, i) => `${["最初", "次", "3番目", "4番目"][i] || i + 1 + "番目"}に話すのが「${name}」`).join("、");
      box.append(who);
    }

    let rate = mode === "test" ? TEST_RATE : savedRate();
    let running = false, timers = [], run = 0;
    if (mode === "learning") {
      const speeds = document.createElement("div");
      speeds.className = "lp-speeds";
      speeds.setAttribute("role", "group");
      speeds.setAttribute("aria-label", "再生の速さ");
      for (const [label, value] of RATES) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = label; b.dataset.rate = String(value);
        b.setAttribute("aria-pressed", String(value === rate));
        b.addEventListener("click", () => {
          rate = value;
          try { localStorage.setItem(RATE_KEY, String(value)); } catch { }
          speeds.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
        });
        speeds.append(b);
      }
      box.append(speeds);
    }
    box.append(info);

    const left = () => maxPlays - plays;
    function idle(message = "") {
      running = false;
      stage.className = "lp-stage";
      stage.textContent = "";
      if (!supported()) {
        button.disabled = true; button.textContent = "▶ 音声を聞く";
        info.textContent = "このブラウザでは音声を再生できません。";
        return;
      }
      const done = left() <= 0;
      button.disabled = done;
      button.textContent = done ? "再生は2回までです" : plays ? "▶ もう一度聞く" : "▶ 音声を聞く";
      const limit = mode === "test" ? `（テストモードは1問2回まで。あと${Math.max(0, left())}回）` : "";
      info.textContent = message || (plays ? "答えを選んでね。" + limit : "ボタンを押すと、3秒後に英語が流れるよ。" + limit);
    }
    function clear() { timers.forEach(clearTimeout); timers = []; }
    function stop() {
      run++;
      clear();
      if (active === api) active = null;
      if (running) idle();
    }
    function fail() {
      if (!running) return;
      clear();
      run++;
      try { window.speechSynthesis.cancel(); } catch { }
      if (active === api) active = null;
      idle("うまく再生できなかったよ。もう一度押してね（再生回数には数えません）。");
    }
    function speakLines(token) {
      const voices = englishVoices();
      const speakers = [...new Set(lines.map(l => l.speaker).filter(Boolean))];
      let index = 0;
      const next = () => {
        if (token !== run || !box.isConnected) return;
        if (index >= lines.length) {
          running = false; active = null;
          plays++;
          onPlayed(plays);
          idle();
          return;
        }
        const line = lines[index++];
        const utterance = new window.SpeechSynthesisUtterance(line.text);
        utterance.lang = "en-US";
        utterance.rate = rate;
        const who = speakers.indexOf(line.speaker);
        if (who >= 0) {
          // 声が2つ以上あれば話し手ごとに声を変え、1つだけなら声の高さで区別する。
          if (voices.length > 1) utterance.voice = voices[who % voices.length];
          else if (voices[0]) utterance.voice = voices[0];
          if (voices.length <= 1) utterance.pitch = [1, 1.4, 0.75, 1.2][who % 4];
        } else if (voices[0]) utterance.voice = voices[0];
        let started = false;
        // 一定時間たっても再生が始まらなければ、失敗として扱う（回数に数えない）。
        const watchdog = setTimeout(() => { if (!started && token === run) fail(); }, 6000);
        timers.push(watchdog);
        utterance.onstart = () => { started = true; clearTimeout(watchdog); };
        utterance.onend = () => {
          clearTimeout(watchdog);
          if (token !== run) return;
          if (!started) { fail(); return; }
          timers.push(setTimeout(next, speakers.length ? 450 : 250));
        };
        utterance.onerror = event => {
          clearTimeout(watchdog);
          if (token !== run) return;
          if (event.error === "canceled" || event.error === "interrupted") return;
          fail();
        };
        try { window.speechSynthesis.resume?.(); window.speechSynthesis.speak(utterance); } catch { fail(); }
      };
      next();
    }
    button.addEventListener("click", () => {
      if (running || left() <= 0 || !supported()) return;
      stopAll();
      active = api;
      running = true;
      const token = ++run;
      button.disabled = true;
      // iPhoneのSafariは、ボタンを押した直後でないと読み上げを始められないため、無音で準備しておく。
      try {
        const unlock = new window.SpeechSynthesisUtterance(" ");
        unlock.volume = 0;
        window.speechSynthesis.speak(unlock);
      } catch { }
      let count = 3;
      const tick = () => {
        if (token !== run || !box.isConnected) return;
        if (count > 0) {
          stage.className = "lp-stage lp-count";
          stage.textContent = String(count);
          info.textContent = "";
          count--;
          timers.push(setTimeout(tick, 1000));
          return;
        }
        stage.className = "lp-stage lp-now";
        stage.textContent = "🎧 よく聞いてね";
        try { window.speechSynthesis.cancel(); } catch { }
        timers.push(setTimeout(() => speakLines(token), 120));
      };
      tick();
    });
    const api = { element: box, stop, get plays() { return plays; } };
    idle();
    return api;
  }
  window.ListeningPlayer = { create, stopAll, supported };
})();
