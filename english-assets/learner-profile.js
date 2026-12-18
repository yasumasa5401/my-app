"use strict";
// 学年と、使っている教科書（英語）の目次。教材分析の補助情報としてこの端末に保存する。
// 目次の写真は読み取りのためにAIへ送るが、写真そのものは保存しない。読み取った内容は利用者が確認・修正してから保存する。
(() => {
  const GRADES = ["小1", "小2", "小3", "小4", "小5", "小6", "中1", "中2", "中3", "高1", "高2", "高3"];
  const GRADE_KEY = "manabiGrade";
  const BOOK_KEY = "manabiTextbooks";
  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
  const grade = () => { try { const v = localStorage.getItem(GRADE_KEY); return GRADES.includes(v) ? v : ""; } catch { return ""; } };
  const textbooks = () => {
    const list = read(BOOK_KEY, []);
    return Array.isArray(list) ? list.filter(b => b && b.id && Array.isArray(b.units)) : [];
  };
  const saveBooks = list => localStorage.setItem(BOOK_KEY, JSON.stringify(list));
  // 教材分析に送る形（名前・単元番号・単元名・学習内容・ページだけ）
  const forAnalysis = () => textbooks().map(b => ({ id: b.id, name: b.name, units: b.units.map(u => ({ no: u.no, name: u.name, content: u.content, pages: u.pages })) }));
  window.LearnerProfile = { GRADES, grade, textbooks, forAnalysis, textbookById: id => textbooks().find(b => b.id === id) || null };

  function setup() {
    const $ = id => document.getElementById(id);
    const gradeSelect = $("learnerGrade");
    if (!gradeSelect) return;
    gradeSelect.append(...GRADES.map(g => new Option(g.replace("小", "小学").replace("中", "中学").replace("高", "高校") + "年", g)));
    gradeSelect.value = grade();
    gradeSelect.addEventListener("change", () => {
      try { if (gradeSelect.value) localStorage.setItem(GRADE_KEY, gradeSelect.value); else localStorage.removeItem(GRADE_KEY); } catch { }
    });

    const list = $("textbookList"), status = $("textbookStatus"), input = $("textbookPhoto"), addButton = $("textbookAdd");
    const dialog = $("textbookDialog"), rows = $("tbRows"), nameInput = $("tbName"), message = $("tbMessage");
    let editing = null; // { id, isNew }
    let controller = null;

    function renderList() {
      const books = textbooks();
      list.replaceChildren(...books.map(book => {
        const li = document.createElement("li");
        const title = document.createElement("span");
        title.textContent = `${book.name}（${book.units.length}単元）`;
        const edit = document.createElement("button");
        edit.type = "button"; edit.textContent = "確認・修正";
        edit.addEventListener("click", () => openEditor(book, false));
        li.append(title, edit);
        return li;
      }));
      if (!books.length) list.append(Object.assign(document.createElement("li"), { className: "tb-empty", textContent: "まだ登録していません。目次がなくても、教材から問題を作れます。" }));
    }
    function row(unit = {}) {
      const box = document.createElement("div"); box.className = "tb-row";
      const field = (cls, label, value, max) => {
        const l = document.createElement("label"); l.className = cls; l.textContent = label;
        const i = document.createElement("input"); i.type = "text"; i.maxLength = max; i.value = value || ""; i.setAttribute("enterkeyhint", "done");
        l.append(i); return l;
      };
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "tb-remove"; remove.textContent = "この行を消す";
      remove.addEventListener("click", () => box.remove());
      box.append(field("tb-no", "番号", unit.no, 20), field("tb-name", "単元名", unit.name, 60), field("tb-pages", "ページ", unit.pages, 20),
        field("tb-content", "学習内容", unit.content, 120), remove);
      return box;
    }
    function openEditor(book, isNew, notice = "") {
      editing = { id: book.id, isNew };
      nameInput.value = book.name || "";
      rows.replaceChildren(...(book.units.length ? book.units : [{}]).map(row));
      message.textContent = notice;
      $("tbDelete").hidden = isNew;
      dialog.showModal();
    }
    function collect() {
      const value = el => el.value.normalize("NFKC").trim();
      return [...rows.querySelectorAll(".tb-row")].map(r => ({
        no: value(r.querySelector(".tb-no input")).slice(0, 20), name: value(r.querySelector(".tb-name input")).slice(0, 60),
        pages: value(r.querySelector(".tb-pages input")).slice(0, 20), content: value(r.querySelector(".tb-content input")).slice(0, 120)
      })).filter(u => u.no || u.name);
    }
    $("tbAddRow").addEventListener("click", () => rows.append(row()));
    $("tbCancel").addEventListener("click", () => dialog.close());
    $("tbSave").addEventListener("click", () => {
      const units = collect();
      const name = nameInput.value.normalize("NFKC").trim().slice(0, 60);
      if (!name) { message.textContent = "教科書の名前を入れてね（例：NEW HORIZON 1）。"; return; }
      if (!units.length) { message.textContent = "単元を1つ以上入れてね。"; return; }
      const books = textbooks().filter(b => b.id !== editing.id);
      try {
        saveBooks([...books, { id: editing.id, subject: "english", name, units, updatedAt: Date.now() }]);
      } catch { message.textContent = "保存できませんでした。ブラウザの設定を確認してね。"; return; }
      dialog.close();
      status.textContent = `「${name}」の目次を保存したよ。`;
      renderList();
    });
    $("tbDelete").addEventListener("click", () => {
      if (!window.confirm("この教科書の目次を削除しますか？（教材の写真や学習記録は消えません）")) return;
      try { saveBooks(textbooks().filter(b => b.id !== editing.id)); } catch { }
      dialog.close();
      status.textContent = "目次を削除したよ。";
      renderList();
    });

    addButton.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const files = [...input.files].slice(0, 5);
      input.value = "";
      if (!files.length) return;
      addButton.disabled = true;
      status.textContent = "目次を読み取っています…（AIに目次の写真を送ります）";
      controller = new AbortController();
      try {
        const images = await readImagesAsDataUrls(files);
        const response = await fetch("/analyze-toc", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images }), signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "目次を読み取れませんでした。");
        if (!data.readable) { status.textContent = data.notice || "目次を読み取れませんでした。目次のページを明るく、まっすぐ撮り直してね。"; return; }
        status.textContent = "";
        const id = "tb" + Date.now().toString(36);
        openEditor({ id, name: data.title, units: data.units }, true,
          (data.notice ? data.notice + "\n" : "") + "読み取った内容を確認して、まちがいがあれば直してから保存してね。" + (data.title ? "" : "教科書名は写真で確認できなかったので、入れてね。"));
      } catch (error) {
        status.textContent = (error.name === "AbortError" ? "読み取りを中止しました。" : error.message) + " もう一度試してね。";
      } finally {
        addButton.disabled = false;
        controller = null;
      }
    });
    renderList();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup); else setup();
})();
