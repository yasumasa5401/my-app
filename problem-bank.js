"use strict";
// 育つテスト（フェーズ2-1）：作った問題を単元ごとに蓄積する問題データベース（SQLite）。
// ・保存先は非公開の永続保存領域（MINNA_DATA_DIR または .minna-private）の manabi.db。GitHubには登録しない。
// ・今の段階では蓄積だけを行い、出題方法・画面は変えない。
// ・蓄積に失敗しても、問題作成・採点・学習記録・おうちポイントには影響させない。
// ・趣味や個人的な情報を含む問題、リスニング問題は登録しない。実際の個人情報（連絡先・学校名・クラス）を含む問題も登録しない。
//   共有できるか確認できない問題（架空の人名など）は「確認待ち」として非公開のまま登録する。
// ・AIの利用費用（トークン数と概算の金額）を、写真解析・問題生成・その他に分けて記録する。
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const SCHEMA_VERSION = 2;
const SUBJECTS = ["japanese", "math", "science", "social", "english"];
const DIFFICULTIES = ["basic", "applied", "challenge"];
const GRADES = ["小1", "小2", "小3", "小4", "小5", "小6", "中1", "中2", "中3", "高1", "高2", "高3"];

// 単元マスターの初期値（写真を使わない単元別学習で直接選べるようにする単元）。別名は同じ単元にまとめる。
const SEED_UNITS = [
  { subject: "math", name: "たし算", aliases: ["足し算", "足算", "たしざん", "加法"] },
  { subject: "math", name: "ひき算", aliases: ["引き算", "引算", "ひきざん", "減法"] },
  { subject: "math", name: "かけ算", aliases: ["掛け算", "掛算", "かけざん", "乗法"] },
  { subject: "math", name: "わり算", aliases: ["割り算", "割算", "わりざん", "除法"] },
  { subject: "math", name: "分数", aliases: ["ぶんすう"] }
];

const MIGRATIONS = [
  // 1：基本構造
  `
  CREATE TABLE units (
    id INTEGER PRIMARY KEY,
    subject TEXT NOT NULL CHECK (subject IN ('japanese','math','science','social','english')),
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    parent_id INTEGER REFERENCES units(id),
    origin TEXT NOT NULL CHECK (origin IN ('seed','auto')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','merged','hidden')),
    created_at TEXT NOT NULL,
    UNIQUE (subject, name_key)
  );
  CREATE TABLE unit_aliases (
    subject TEXT NOT NULL,
    alias_key TEXT NOT NULL,
    alias TEXT NOT NULL,
    unit_id INTEGER NOT NULL REFERENCES units(id),
    created_at TEXT NOT NULL,
    PRIMARY KEY (subject, alias_key)
  );
  CREATE TABLE problems (
    id TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL UNIQUE,
    unit_id INTEGER NOT NULL REFERENCES units(id),
    unit_name_raw TEXT NOT NULL,
    subject TEXT NOT NULL CHECK (subject IN ('japanese','math','science','social','english')),
    grade TEXT,
    difficulty TEXT CHECK (difficulty IS NULL OR difficulty IN ('basic','applied','challenge')),
    display_mode TEXT,
    format TEXT NOT NULL CHECK (format IN ('choice','text')),
    body TEXT NOT NULL,
    share_status TEXT NOT NULL CHECK (share_status IN ('eligible','pending')),
    share_reasons TEXT NOT NULL DEFAULT '[]',
    visibility TEXT NOT NULL DEFAULT 'household' CHECK (visibility IN ('household','public')),
    quality_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (quality_status IN ('unreviewed','approved','needs_review','retired')),
    source TEXT NOT NULL DEFAULT 'ai_generated' CHECK (source IN ('ai_generated','variant','manual')),
    owner_household TEXT NOT NULL,
    created_by_learner TEXT,
    seen_count INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX problems_lookup ON problems (subject, unit_id, difficulty, share_status, quality_status);
  CREATE INDEX problems_owner ON problems (owner_household, visibility);
  CREATE TABLE generation_batches (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    household TEXT NOT NULL,
    subject TEXT,
    difficulty TEXT,
    requested INTEGER NOT NULL,
    received INTEGER NOT NULL,
    stored_new INTEGER NOT NULL,
    duplicates INTEGER NOT NULL,
    pending INTEGER NOT NULL,
    skipped TEXT NOT NULL DEFAULT '{}'
  );
  -- 原価管理：出題の内訳（AI新規生成・保存済み問題・数字変更・復習）。記録は後続の段階で行う。
  CREATE TABLE delivery_events (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    household TEXT NOT NULL,
    subject TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('ai_generated','bank','variant','review')),
    count INTEGER NOT NULL
  );
  -- 原価管理：AI利用費用（写真解析・問題生成を区別）。記録は後続の段階で行う。
  CREATE TABLE ai_costs (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    household TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('photo_analysis','problem_generation','other')),
    model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    problems INTEGER NOT NULL DEFAULT 0
  );
  `,
  // 2：AI費用の継続的な計測（呼び出し元・成功／失敗・キャッシュ・概算費用・実測値のメモ・取り込みの重複防止）
  `
  ALTER TABLE ai_costs ADD COLUMN route TEXT;
  ALTER TABLE ai_costs ADD COLUMN cache_write_tokens INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE ai_costs ADD COLUMN cache_read_tokens INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE ai_costs ADD COLUMN cost_usd REAL;
  ALTER TABLE ai_costs ADD COLUMN note TEXT;
  ALTER TABLE ai_costs ADD COLUMN source_key TEXT;
  CREATE UNIQUE INDEX ai_costs_source ON ai_costs (source_key) WHERE source_key IS NOT NULL;
  CREATE INDEX ai_costs_at ON ai_costs (at, purpose);
  `
];

// モデルごとの料金（米ドル／100万トークン）。料金が変わったらここを直す。記録時の概算費用を残すので、過去の記録は変わらない。
const PRICES = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 }
};
// 円の概算に使う為替（1ドルあたりの円）。環境変数 PROBLEM_BANK_JPY_PER_USD で変えられる。
const jpyPerUsd = () => Number(process.env.PROBLEM_BANK_JPY_PER_USD) > 0 ? Number(process.env.PROBLEM_BANK_JPY_PER_USD) : 150;
// 呼び出し元（URL）から費用の区分を決める。/generate は写真を読みながら問題を作るので「問題生成」に数える。
const PURPOSES = { "/generate": "problem_generation", "/analyze-materials": "photo_analysis", "/detect-subject": "photo_analysis", "/analyze-toc": "photo_analysis" };

const now = () => new Date().toISOString();
// バックアップのファイル名に使う日本時間（例：20261219-073500）
const stamp = () => new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(/[-:]/g, "").replace(" ", "-");
const dataDir = () => process.env.MINNA_DATA_DIR || path.join(__dirname, ".minna-private");
const dbPath = () => process.env.PROBLEM_BANK_DB || path.join(dataDir(), "manabi.db");
// バックアップはDBと同じ非公開フォルダの backups に置く。
const backupDir = () => path.join(path.dirname(dbPath()), "backups");
const household = () => process.env.PROBLEM_BANK_HOUSEHOLD || "home";

const text = value => String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

// 単元名をそろえる：番号・かっこ・「〜の問題」などを外し、照合用のキーを作る。
function cleanUnitName(raw) {
  const base = text(raw);
  let name = base
    .replace(/^(第?[0-9一二三四五六七八九十]+(章|単元|課|節|回)|単元\s*[0-9]+|(unit|lesson|part)\s*[0-9]+|[0-9]+[.)](?![0-9])|\([0-9]+\)|[①-⑳])[\s:：・.、\-]*/i, "")
    .replace(/^[「『【\[(]\s*(.+?)\s*[」』】\])]$/, "$1")
    .replace(/(の(問題|学習|練習|復習|しかた|仕方))$|について$/, "")
    .trim();
  if (!name) name = base;
  return { name, key: name.replace(/\s+/g, "").toLowerCase() };
}

let db = null;
let disabled = false;

function migrate(conn) {
  const version = conn.prepare("PRAGMA user_version").get().user_version;
  if (version > SCHEMA_VERSION) throw new Error("problem bank schema is newer than this app");
  for (let v = version; v < SCHEMA_VERSION; v++) {
    conn.exec("BEGIN");
    try {
      conn.exec(MIGRATIONS[v]);
      if (v === 0) seedUnits(conn);
      conn.exec(`PRAGMA user_version = ${v + 1}`);
      conn.exec("COMMIT");
    } catch (error) {
      conn.exec("ROLLBACK");
      throw error;
    }
  }
}

function seedUnits(conn) {
  const at = now();
  const addUnit = conn.prepare("INSERT INTO units (subject, name, name_key, origin, created_at) VALUES (?, ?, ?, 'seed', ?)");
  const addAlias = conn.prepare("INSERT OR IGNORE INTO unit_aliases (subject, alias_key, alias, unit_id, created_at) VALUES (?, ?, ?, ?, ?)");
  for (const unit of SEED_UNITS) {
    const { name, key } = cleanUnitName(unit.name);
    const id = addUnit.run(unit.subject, name, key, at).lastInsertRowid;
    for (const alias of [unit.name, ...unit.aliases]) addAlias.run(unit.subject, cleanUnitName(alias).key, alias, id, at);
  }
}

function open(file = dbPath()) {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const conn = new DatabaseSync(file);
  conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(conn);
  try { fs.chmodSync(file, 0o600); } catch { /* Windowsでは無視 */ }
  return conn;
}

function getDb() {
  if (disabled) return null;
  if (!db) {
    try {
      db = open();
    } catch (error) {
      disabled = true;
      console.error("問題データベースを開けませんでした（問題作成は続けます）:", error.code || error.message);
      return null;
    }
  }
  return db;
}

function close() {
  if (db) { db.close(); db = null; }
  disabled = false;
}

function resolveUnit(conn, subject, raw) {
  const { name, key } = cleanUnitName(raw);
  if (!key) return null;
  const alias = conn.prepare("SELECT unit_id FROM unit_aliases WHERE subject = ? AND alias_key = ?").get(subject, key);
  if (alias) return alias.unit_id;
  const at = now();
  const unit = conn.prepare("SELECT id FROM units WHERE subject = ? AND name_key = ?").get(subject, key) ||
    { id: conn.prepare("INSERT INTO units (subject, name, name_key, origin, created_at) VALUES (?, ?, ?, 'auto', ?)").run(subject, name, key, at).lastInsertRowid };
  conn.prepare("INSERT OR IGNORE INTO unit_aliases (subject, alias_key, alias, unit_id, created_at) VALUES (?, ?, ?, ?, ?)").run(subject, key, text(raw), unit.id, at);
  return unit.id;
}

const hasDiagram = d => Boolean(d && ((d.lines || []).length || (d.circles || []).length || (d.labels || []).length));

// 共有できるかの自動確認。確認できないもの（理由つき）は「確認待ち」にする。
function shareCheck(subject, q) {
  const reasons = [];
  const problem = text(q.problem);
  const all = [problem, ...(q.choices || []).map(text), text(q.answer), text(q.explanation)].join(" ");
  if (subject === "japanese") reasons.push("japanese");
  if (/写真|教科書|教材|本文|プリント|ページ|p\.\s*[0-9]|文章|資料/i.test(problem) ||
    (!hasDiagram(q.diagram) && /(上|下|左|右|次|この)の?(図|表|絵|グラフ)/.test(problem))) reasons.push("material");
  if (problem.length > 300 || /「[^」]{41,}」/.test(problem) || (problem.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length >= 25) reasons.push("long_text");
  if (/[一-龯ぁ-んァ-ヶー]{1,6}(さん|くん|ちゃん|君)(は|が|の|に|と|も|を|へ|や|、|。|\s|$)|先生/.test(all)) reasons.push("person");
  if (/学校|学園|塾/.test(all)) reasons.push("school");
  return reasons;
}

// 実際の個人情報（連絡先・具体的な学校名・クラス）を含む問題は、確認待ちにもせず登録しない。
// 架空かどうか判断できない人名は shareCheck の「確認待ち」で扱う。
function personalInfo(q) {
  const all = [text(q.problem), ...(q.choices || []).map(text), text(q.answer), text(q.explanation)].join(" ");
  const found = [];
  if (/@|https?:|www\.|〒|[0-9]{2,4}-[0-9]{2,4}-[0-9]{3,4}/.test(all)) found.push("contact");
  // 「さくら小学校」のような固有の学校名。直前が「の・な・る」などなら「近くの小学校」のような一般的な言い方とみなす。
  const namedSchool = [...all.matchAll(/(.)(?:小学校|中学校|高等学校|高校|学園|学院)/g)]
    .some(m => /[一-龯ァ-ヶーぁ-ん]/.test(m[1]) && !"のなるたいじがはをにでとへも小中立大".includes(m[1]));
  if (namedSchool || /[0-9一二三四五六]年[0-9一二三四五六七八九]組/.test(all)) found.push("school_name");
  return found;
}

function contentHash(subject, q) {
  const diagram = hasDiagram(q.diagram) ? q.diagram : null;
  return createHash("sha256")
    .update(JSON.stringify([subject, q.type, text(q.problem), (q.choices || []).map(text), text(q.answer), diagram]))
    .digest("hex");
}

// 趣味の欄には「前回と違う問題を…」という作成用の指示が後ろに付くことがある。利用者が入れた趣味だけを見る。
const personalHobby = hobby => text(String(hobby || "").split("\n前回と違う問題を")[0]) !== "";

function recordGeneration({ subject, difficulty, displayMode, grade, hobby, listening, questions, requested }) {
  const conn = getDb();
  if (!conn) return null;
  const list = Array.isArray(questions) ? questions : [];
  const skipped = {};
  const skip = (reason, n = 1) => { skipped[reason] = (skipped[reason] || 0) + n; };
  const summary = { stored_new: 0, duplicates: 0, pending: 0 };
  const owner = household();
  const at = now();
  conn.exec("BEGIN");
  try {
    if (listening) skip("listening", list.length);
    else if (!SUBJECTS.includes(subject)) skip("subject", list.length);
    else if (personalHobby(hobby)) skip("personal", list.length);
    else {
      const findHash = conn.prepare("SELECT id FROM problems WHERE content_hash = ?");
      const touch = conn.prepare("UPDATE problems SET seen_count = seen_count + 1, last_seen_at = ? WHERE id = ?");
      const insert = conn.prepare(`INSERT INTO problems (id, content_hash, unit_id, unit_name_raw, subject, grade, difficulty, display_mode, format, body,
        share_status, share_reasons, owner_household, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const q of list) {
        const valid = q && ["choice", "text"].includes(q.type) && text(q.problem) && text(q.answer) &&
          (q.type !== "choice" || (Array.isArray(q.choices) && q.choices.length >= 2));
        if (!valid) { skip("invalid"); continue; }
        const unitId = resolveUnit(conn, subject, q.unit);
        if (!unitId) { skip("unit"); continue; }
        const hash = contentHash(subject, q);
        const existing = findHash.get(hash);
        if (existing) { touch.run(at, existing.id); summary.duplicates++; continue; }
        if (personalInfo(q).length) { skip("personal_info"); continue; }
        const reasons = shareCheck(subject, q);
        const body = {
          problem: q.problem, choices: q.choices || [], answer: q.answer, acceptedAnswers: q.acceptedAnswers || [],
          explanation: q.explanation || "", ...(hasDiagram(q.diagram) ? { diagram: q.diagram } : {})
        };
        insert.run("pb_" + hash.slice(0, 24), hash, unitId, text(q.unit), subject, GRADES.includes(grade) ? grade : null,
          DIFFICULTIES.includes(difficulty) ? difficulty : null, typeof displayMode === "string" ? displayMode.slice(0, 20) : null,
          q.type, JSON.stringify(body), reasons.length ? "pending" : "eligible", JSON.stringify(reasons), owner, at, at);
        summary.stored_new++;
        if (reasons.length) summary.pending++;
      }
    }
    conn.prepare(`INSERT INTO generation_batches (at, household, subject, difficulty, requested, received, stored_new, duplicates, pending, skipped)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(at, owner, SUBJECTS.includes(subject) ? subject : null,
      DIFFICULTIES.includes(difficulty) ? difficulty : null, Number(requested) || list.length, list.length,
      summary.stored_new, summary.duplicates, summary.pending, JSON.stringify(skipped));
    conn.exec("COMMIT");
  } catch (error) {
    try { conn.exec("ROLLBACK"); } catch { /* 取り消し済み */ }
    throw error;
  }
  return { ...summary, skipped };
}

// 問題作成の応答を返した後で蓄積する（応答を遅らせず、失敗しても問題作成には影響させない）。
function recordGenerationLater(input) {
  setImmediate(() => {
    try { recordGeneration(input); } catch (error) {
      console.error("問題データベースへの蓄積に失敗しました（問題作成は完了しています）:", error.code || error.message);
    }
  });
}

// AIの利用費用を1回の呼び出しごとに記録する（api-usage.js から呼ばれる。写真・問題文は記録しない）。
function costUsd(model, t) {
  const p = PRICES[model];
  if (!p) return null;
  return (t.input * p.input + t.output * p.output + t.cacheWrite * p.cacheWrite + t.cacheRead * p.cacheRead) / 1e6;
}

function recordAiCost({ at, route, model, input = 0, output = 0, cacheWrite = 0, cacheRead = 0, note = null, sourceKey = null }, conn = getDb()) {
  if (!conn) return null;
  const t = { input: Number(input) || 0, output: Number(output) || 0, cacheWrite: Number(cacheWrite) || 0, cacheRead: Number(cacheRead) || 0 };
  const usd = costUsd(model, t);
  const r = conn.prepare(`INSERT OR IGNORE INTO ai_costs (at, household, purpose, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens,
    route, cost_usd, note, source_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(at || now(), household(), PURPOSES[route] || "other",
    model || null, t.input, t.output, t.cacheWrite, t.cacheRead, route || null, usd, note, sourceKey);
  return { added: r.changes === 1, costUsd: usd };
}

// api-usage.log の記録を取り込む（実測値の記録用）。同じ行は二度取り込まない。メモ付きの記録は通常の集計と分けて表示する。
function importUsage(file, note, conn = getDb()) {
  if (!conn) throw new Error("problem bank is not available");
  const rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return null; } })
    .filter(row => row && row.ok && row.at);
  let added = 0;
  for (const row of rows) {
    if (recordAiCost({ at: row.at, route: row.route, model: row.model, input: row.input, output: row.output, note: note || null,
      sourceKey: `import:${row.at}|${row.route}|${row.model}|${row.input}|${row.output}` }, conn).added) added++;
  }
  return { lines: rows.length, added };
}

function costSummary(conn, where) {
  const rate = jpyPerUsd();
  const rows = conn.prepare(`SELECT purpose, COUNT(*) calls, SUM(input_tokens) input_tokens, SUM(output_tokens) output_tokens,
    SUM(cost_usd) usd, SUM(cost_usd IS NULL) unpriced FROM ai_costs WHERE ${where} GROUP BY purpose ORDER BY purpose`).all();
  const yen = usd => Math.round((usd || 0) * rate * 100) / 100;
  return rows.map(r => ({ ...r, usd: Math.round((r.usd || 0) * 1e6) / 1e6, yen: yen(r.usd) }));
}

// 登録状況（問題文は含めない）。
function status(conn = getDb()) {
  if (!conn) return null;
  const all = sql => conn.prepare(sql).all();
  return {
    file: dbPath(),
    schemaVersion: conn.prepare("PRAGMA user_version").get().user_version,
    problems: conn.prepare("SELECT COUNT(*) n FROM problems").get().n,
    byShare: all("SELECT share_status, COUNT(*) n FROM problems GROUP BY share_status"),
    bySubjectUnit: all(`SELECT p.subject, u.name unit, u.origin, COUNT(*) n,
      SUM(p.share_status = 'eligible') eligible, SUM(p.share_status = 'pending') pending
      FROM problems p JOIN units u ON u.id = p.unit_id GROUP BY p.unit_id ORDER BY p.subject, u.name`),
    pendingReasons: all("SELECT j.value reason, COUNT(*) n FROM problems, json_each(problems.share_reasons) j GROUP BY j.value ORDER BY n DESC"),
    units: all("SELECT subject, origin, COUNT(*) n FROM units GROUP BY subject, origin"),
    aliases: conn.prepare("SELECT COUNT(*) n FROM unit_aliases").get().n,
    batches: conn.prepare(`SELECT COUNT(*) batches, COALESCE(SUM(received),0) received, COALESCE(SUM(stored_new),0) stored_new,
      COALESCE(SUM(duplicates),0) duplicates, COALESCE(SUM(pending),0) pending FROM generation_batches`).get(),
    skipped: all("SELECT j.key reason, SUM(j.value) n FROM generation_batches, json_each(generation_batches.skipped) j GROUP BY j.key"),
    costs: costs(conn)
  };
}

// AI費用の集計。実測値として取り込んだ記録（メモ付き）は通常の集計と分ける。円は為替の設定で概算する。
function costs(conn = getDb()) {
  if (!conn) return null;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const jstDay = "date(at, '+9 hours')";
  const gen = conn.prepare("SELECT COALESCE(SUM(cost_usd),0) usd FROM ai_costs WHERE note IS NULL AND purpose = 'problem_generation'").get().usd;
  const made = conn.prepare("SELECT COALESCE(SUM(received),0) n FROM generation_batches").get().n;
  const perProblemUsd = made ? gen / made : null;
  return {
    jpyPerUsd: jpyPerUsd(),
    prices: PRICES,
    all: costSummary(conn, "note IS NULL"),
    today: costSummary(conn, `note IS NULL AND ${jstDay} = '${today}'`),
    aiGeneratedProblems: made,
    perProblem: perProblemUsd === null ? null : { usd: Math.round(perProblemUsd * 1e6) / 1e6, yen: Math.round(perProblemUsd * jpyPerUsd() * 100) / 100 },
    measurements: conn.prepare(`SELECT at, route, model, input_tokens, output_tokens, cost_usd usd, note FROM ai_costs WHERE note IS NOT NULL ORDER BY at`).all()
      .map(r => ({ ...r, yen: Math.round((r.usd || 0) * jpyPerUsd() * 100) / 100 }))
  };
}

// バックアップ：使用中でも整合性のとれた複製を作る。
function backup(dest, conn = getDb()) {
  if (!conn) throw new Error("problem bank is not available");
  const file = dest || path.join(backupDir(), `manabi-${stamp()}.db`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (fs.existsSync(file)) throw new Error("backup file already exists");
  conn.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

// 復元：サーバー停止中に実行する。復元前の状態も自動でバックアップする。
function restore(src) {
  const { DatabaseSync } = require("node:sqlite");
  const check = new DatabaseSync(src, { readOnly: true });
  try {
    if (check.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("backup file is damaged");
    const v = check.prepare("PRAGMA user_version").get().user_version;
    if (v < 1 || v > SCHEMA_VERSION) throw new Error("backup file version is not supported");
  } finally { check.close(); }
  const target = dbPath();
  let before = null;
  if (fs.existsSync(target)) {
    const current = open(target);
    try { before = backup(path.join(backupDir(), `before-restore-${stamp()}.db`), current); }
    finally { current.close(); }
  }
  close();
  for (const extra of ["-wal", "-shm"]) fs.rmSync(target + extra, { force: true });
  fs.copyFileSync(src, target);
  return { restored: target, previousBackup: before };
}

module.exports = { SCHEMA_VERSION, cleanUnitName, shareCheck, personalInfo, open, close, getDb, recordGeneration, recordGenerationLater,
  recordAiCost, importUsage, costs, status, backup, restore, dbPath };
