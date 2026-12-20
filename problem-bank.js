"use strict";
// 育つテスト（フェーズ2-1）：作った問題を単元ごとに蓄積する問題データベース（SQLite）。
// ・保存先は非公開の永続保存領域（MINNA_DATA_DIR または .minna-private）の manabi.db。GitHubには登録しない。
// ・今の段階では蓄積だけを行い、出題方法・画面は変えない。
// ・蓄積に失敗しても、問題作成・採点・学習記録・おうちポイントには影響させない。
// ・趣味や個人的な情報を含む問題、リスニング問題は登録しない。実際の個人情報（連絡先・学校名・クラス）を含む問題も登録しない。
//   共有できるか確認できない問題（架空の人名など）は「確認待ち」として非公開のまま登録する。
// ・AIの利用費用（トークン数と概算の金額）を、写真解析・問題生成・その他に分けて記録する。
// ・フェーズ2-2a：利用者の学年と教材の対象学年を分けて記録し、品質の状態（確認待ち・利用可能・修正必要・利用対象外）を管理する。
//   品質はプログラムで確認し（problem-check.js、AIは使わない）、「利用可能」にするのは人の承認だけ。
// ・フェーズ2-2b：人が承認した問題を家庭内で再利用し、足りない分だけAIで作る（findReusable・recordDelivery）。
//   家庭は環境変数 PROBLEM_BANK_HOUSEHOLD（サーバー側）で決める。端末から送られた情報では決めない。
// ・フェーズ2-3a：数字変更による自動出題のテンプレート（problem-template.js で生成、template-check.js で検証）を管理する。
//   テンプレートは元の問題とは別に人が承認する。この段階では出題には使わない。
//   データベースの版5（テンプレートの表）への移行は、テンプレートの管理コマンドを実行したときだけ行う（サーバーは版4のまま使う）。
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const quality = require("./problem-check");

// SCHEMA_VERSION：このプログラムが扱える最新の版。APP_SCHEMA_VERSION：サーバーが起動時に移行する版。
// フェーズ2-3aでは、テンプレートの管理コマンドを使ったときだけ版5に移行する（本番DBを勝手に移行しない）。
const SCHEMA_VERSION = 5;
const APP_SCHEMA_VERSION = 4;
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
  `,
  // 3：学年と品質管理（フェーズ2-2a）
  //   ・利用者本人の学年（learner_grade）と、教材の対象学年（material_grade：人が確認して登録）を分ける。
  //     学年別の共通出題に使えるのは grade_status = 'confirmed' の問題だけ。
  //   ・品質の状態：unreviewed＝確認待ち／approved＝利用可能／needs_review＝修正必要／retired＝利用対象外。
  //   ・確認の記録（problem_checks）、状態の変更と承認の記録（problem_reviews）、修正履歴（problem_revisions）。
  `
  ALTER TABLE problems RENAME COLUMN grade TO learner_grade;
  ALTER TABLE problems ADD COLUMN material_grade TEXT;
  ALTER TABLE problems ADD COLUMN grade_status TEXT NOT NULL DEFAULT 'unknown' CHECK (grade_status IN ('unknown','unconfirmed','confirmed'));
  UPDATE problems SET grade_status = CASE WHEN learner_grade IS NULL THEN 'unknown' ELSE 'unconfirmed' END;
  ALTER TABLE problems ADD COLUMN body_version INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE problems ADD COLUMN quality_reason TEXT;
  ALTER TABLE problems ADD COLUMN quality_updated_at TEXT;
  CREATE INDEX problems_quality ON problems (subject, unit_id, material_grade, difficulty, quality_status, grade_status);
  CREATE TABLE problem_checks (
    id INTEGER PRIMARY KEY,
    problem_id TEXT NOT NULL REFERENCES problems(id),
    body_version INTEGER NOT NULL,
    item TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('pass','fail','warn','unverified','na')),
    method TEXT NOT NULL CHECK (method IN ('auto','manual')),
    rule_version TEXT,
    note TEXT,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX problem_checks_problem ON problem_checks (problem_id, body_version, at);
  CREATE TABLE problem_reviews (
    id INTEGER PRIMARY KEY,
    problem_id TEXT NOT NULL REFERENCES problems(id),
    body_version INTEGER NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('status','grade','revision','unit')),
    from_status TEXT,
    to_status TEXT,
    approval_method TEXT CHECK (approval_method IS NULL OR approval_method IN ('manual','auto')),
    rule_version TEXT,
    reason TEXT,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX problem_reviews_problem ON problem_reviews (problem_id, at);
  CREATE TABLE problem_revisions (
    id INTEGER PRIMARY KEY,
    problem_id TEXT NOT NULL REFERENCES problems(id),
    from_version INTEGER NOT NULL,
    to_version INTEGER NOT NULL,
    old_body TEXT,
    new_body TEXT,
    old_unit_id INTEGER,
    new_unit_id INTEGER,
    reason TEXT,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX problem_revisions_problem ON problem_revisions (problem_id, at);
  `,
  // 4：蓄積済み問題の再利用（フェーズ2-2b）
  //   ・problem_deliveries：保存済み問題をどの家庭にいつ出題したか（未出題の問題を優先し、同じ問題の重複出題を避けるため）。
  //   ・delivery_requests：問題作成1回ごとの内訳（保存済み問題の出題数・AI新規生成数・AI呼び出し回数・処理時間）。問題文は記録しない。
  `
  CREATE TABLE problem_deliveries (
    id INTEGER PRIMARY KEY,
    request_id TEXT NOT NULL,
    problem_id TEXT NOT NULL REFERENCES problems(id),
    household TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX problem_deliveries_lookup ON problem_deliveries (household, problem_id, at);
  CREATE TABLE delivery_requests (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    household TEXT NOT NULL,
    subject TEXT,
    difficulty TEXT,
    requested INTEGER NOT NULL,
    from_bank INTEGER NOT NULL,
    generated INTEGER NOT NULL,
    ai_calls INTEGER NOT NULL,
    lookup_ms INTEGER,
    generation_ms INTEGER,
    total_ms INTEGER NOT NULL,
    reuse TEXT NOT NULL,
    outcome TEXT NOT NULL
  );
  CREATE INDEX delivery_requests_at ON delivery_requests (at);
  `,
  // 5：数字変更による自動出題（フェーズ2-3a）
  //   ・problem_templates：テンプレート（種類・元の問題・数字の範囲・状態）。版ごとに1行。承認した版の内容は変えない。
  //     生成処理・生成条件・検証処理・品質確認ルールの4つの指紋を記録し、どれかが今のプログラムと違えば使わない（再検証と人の再承認が必要）。
  //   ・template_reviews：テンプレートの品質確認と承認の履歴（元の問題の承認とは別）。
  //   ・template_instances：テンプレートから実際に出題した問題（数字の組・本文・検証結果）。数字の組み合わせを前もって全部は保存しない。
  //   ・template_deliveries：テンプレートから作った問題をどの家庭にいつ出題したか。
  //   ・delivery_requests：テンプレートから出した数・再出題した保存済み問題の数・テンプレートの生成時間を追加。
  `
  CREATE TABLE problem_templates (
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    family TEXT NOT NULL,
    household TEXT NOT NULL,
    source_problem_id TEXT NOT NULL REFERENCES problems(id),
    subject TEXT NOT NULL,
    unit_id INTEGER NOT NULL REFERENCES units(id),
    material_grade TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    display_mode TEXT,
    format TEXT NOT NULL CHECK (format IN ('choice','text')),
    category TEXT NOT NULL,
    spec TEXT NOT NULL,
    generator_version INTEGER NOT NULL,
    generator_fingerprint TEXT NOT NULL,
    spec_fingerprint TEXT NOT NULL,
    checker_version TEXT NOT NULL,
    checker_fingerprint TEXT NOT NULL,
    rule_version TEXT NOT NULL,
    rule_fingerprint TEXT NOT NULL,
    candidates INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft','approved','retired')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    approved_by TEXT,
    approved_at TEXT,
    retired_at TEXT,
    PRIMARY KEY (id, version)
  );
  CREATE INDEX problem_templates_lookup ON problem_templates (household, subject, unit_id, material_grade, difficulty, status);
  CREATE TABLE template_reviews (
    id INTEGER PRIMARY KEY,
    template_id TEXT NOT NULL,
    template_version INTEGER NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    generator_fingerprint TEXT NOT NULL,
    spec_fingerprint TEXT NOT NULL,
    checker_version TEXT NOT NULL,
    checker_fingerprint TEXT NOT NULL,
    rule_fingerprint TEXT NOT NULL,
    checked INTEGER,
    passed INTEGER,
    failed INTEGER,
    reason TEXT,
    actor TEXT NOT NULL,
    at TEXT NOT NULL,
    FOREIGN KEY (template_id, template_version) REFERENCES problem_templates(id, version)
  );
  CREATE INDEX template_reviews_template ON template_reviews (template_id, template_version, at);
  CREATE TABLE template_instances (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL,
    template_version INTEGER NOT NULL,
    household TEXT NOT NULL,
    params TEXT NOT NULL,
    param_key TEXT NOT NULL,
    calc_keys TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    body TEXT NOT NULL,
    validation TEXT NOT NULL,
    generator_fingerprint TEXT NOT NULL,
    checker_version TEXT NOT NULL,
    rule_version TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (household, template_id, template_version, param_key),
    FOREIGN KEY (template_id, template_version) REFERENCES problem_templates(id, version)
  );
  CREATE TABLE template_deliveries (
    id INTEGER PRIMARY KEY,
    request_id TEXT NOT NULL,
    instance_id TEXT NOT NULL REFERENCES template_instances(id),
    household TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX template_deliveries_lookup ON template_deliveries (household, instance_id, at);
  ALTER TABLE delivery_requests ADD COLUMN from_template INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE delivery_requests ADD COLUMN from_bank_repeat INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE delivery_requests ADD COLUMN template_ms INTEGER;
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

function migrate(conn, target = APP_SCHEMA_VERSION) {
  const version = conn.prepare("PRAGMA user_version").get().user_version;
  if (version > SCHEMA_VERSION) throw new Error("problem bank schema is newer than this app");
  for (let v = version; v < Math.min(target, SCHEMA_VERSION); v++) {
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

function open(file = dbPath(), target = APP_SCHEMA_VERSION) {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const conn = new DatabaseSync(file);
  conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(conn, target);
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

// 学校に関する言葉：「学校」「教室」「学校の教室」「近くの塾」のような一般的な言い方は個人情報ではないので共有の対象にする。
// 「〇〇塾」「〇〇教室」「〇〇学園」のように名前が付いているかもしれないものは「確認待ち」にする。
// 具体的な学校名（「さくら小学校」など）・クラス（「3年2組」）は personalInfo で登録しない（このルールは変えない）。
const GENERIC_BEFORE_SCHOOL = "のなるたいじがはをにでとへも小中立大高等習";
const namedSchoolLike = all => [...all.matchAll(/(.)(?:学校|学園|学院|塾|スクール|教室)/g)]
  .some(m => /[一-龯ァ-ヶーぁ-ん]/.test(m[1]) && !GENERIC_BEFORE_SCHOOL.includes(m[1]));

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
  if (namedSchoolLike(all)) reasons.push("school");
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
      // 利用者の学年は参考として残す。教材の対象学年は人が確認するまで未登録（学年別の共通出題には使わない）。
      const insert = conn.prepare(`INSERT INTO problems (id, content_hash, unit_id, unit_name_raw, subject, learner_grade, grade_status, difficulty, display_mode, format, body,
        share_status, share_reasons, owner_household, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const learnerGrade = GRADES.includes(grade) ? grade : null;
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
        const id = "pb_" + hash.slice(0, 24);
        insert.run(id, hash, unitId, text(q.unit), subject, learnerGrade, learnerGrade ? "unconfirmed" : "unknown",
          DIFFICULTIES.includes(difficulty) ? difficulty : null, typeof displayMode === "string" ? displayMode.slice(0, 20) : null,
          q.type, JSON.stringify(body), reasons.length ? "pending" : "eligible", JSON.stringify(reasons), owner, at, at);
        summary.stored_new++;
        if (reasons.length) summary.pending++;
        // 保存と同時にプログラムで品質を確認する（AIは使わない）。確認に失敗しても保存は続ける。
        try { if (runChecks(conn, id, { actor: "system", at }).failed.length) summary.needs_review = (summary.needs_review || 0) + 1; }
        catch (error) { console.error("品質の自動確認に失敗しました（問題は保存しました）:", error.message); }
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

// ===== 蓄積済み問題の再利用（フェーズ2-2b） =====
// ・家庭内だけで再利用する（家庭はサーバー側の PROBLEM_BANK_HOUSEHOLD で決める。端末から送られた情報では決めない）。
// ・使えるのは、人が承認した「利用可能」で、共有条件を満たし（eligible）、教材の対象学年が確認済みの問題だけ。
// ・学年（教材の対象学年＝利用者の学年）・教科・単元・難易度・表示モードが一致するものを探す。
// ・国語・リスニング・趣味入り・英語（出題形式と教材の範囲を記録していないため）は対象外。学年・難易度がないときも再利用しない。
// ・未出題の問題を優先し、次に前回の出題から時間がたった問題を使う。同じ回で同じ問題は出さない。前回の問題（端末が送る既出の問題）も除く。
// ・失敗したら再利用せず、従来どおり全問をAIで作る（問題作成には影響させない）。
const REUSE_LABELS = { listening: "リスニング", japanese: "国語", english: "英語", subject: "教科不明", hobby: "趣味入り", no_grade: "学年未設定",
  no_difficulty: "難易度なし", no_plan: "単元構成なし", db_unavailable: "DBを使えない", db_error: "DBの処理に失敗" };
function reuseBlocker({ subject, listening, hobby, grade, difficulty, plan }) {
  if (listening) return "listening";
  if (subject === "japanese") return "japanese";
  if (subject === "english") return "english";
  if (!SUBJECTS.includes(subject)) return "subject";
  if (personalHobby(hobby)) return "hobby";
  if (!GRADES.includes(grade)) return "no_grade";
  if (!DIFFICULTIES.includes(difficulty)) return "no_difficulty";
  if (!Array.isArray(plan) || !plan.length) return "no_plan";
  return null;
}

// 端末が送る「前回と違う問題を…既出の問題：[...]」から、前回出した問題文を取り出す（除外にだけ使う）。
function previousProblems(hobby) {
  const tail = String(hobby || "").split("\n前回と違う問題を")[1] || "";
  const at = tail.indexOf("既出の問題：");
  if (at < 0) return [];
  try { const list = JSON.parse(tail.slice(at + "既出の問題：".length)); return Array.isArray(list) ? list.map(v => text(v).slice(0, 200)) : []; }
  catch { return []; }
}

// 単元名から単元を探す（探すだけで、新しい単元は作らない）。
function findUnit(conn, subject, raw) {
  const { key } = cleanUnitName(raw);
  if (!key) return null;
  const alias = conn.prepare("SELECT unit_id FROM unit_aliases WHERE subject = ? AND alias_key = ?").get(subject, key);
  if (alias) return alias.unit_id;
  const unit = conn.prepare("SELECT id FROM units WHERE subject = ? AND name_key = ?").get(subject, key);
  return unit ? unit.id : null;
}

const EMPTY_DIAGRAM = { description: "", lines: [], circles: [], labels: [] };
// 出題の直前にもプログラムで確かめる（AIは使わない）。個人情報・共有条件・自動確認の不合格があれば使わない。
function stillUsable(p) {
  const body = JSON.parse(p.body);
  if (personalInfo(body).length || shareCheck(p.subject, body).length) return false;
  return !quality.summarize(quality.checkProblem(checkInput(p))).failed.length;
}

// 単元ごとに再利用できる問題を探す。plan は [{ unit, count }]。戻り値の perUnit は単元の順に問題（出題用の形）の配列。
function findReusable({ subject, listening, hobby, grade, difficulty, displayMode, plan }, conn = getDb()) {
  const started = Date.now();
  const blocker = reuseBlocker({ subject, listening, hobby, grade, difficulty, plan });
  const none = reason => ({ blocker: reason, perUnit: (plan || []).map(() => []), ids: [], lookupMs: Date.now() - started });
  if (blocker) return none(blocker);
  if (!conn) return none("db_unavailable");
  try {
    const owner = household();
    const exclude = new Set(previousProblems(hobby));
    const mode = typeof displayMode === "string" ? displayMode.slice(0, 20) : "";
    const query = conn.prepare(`SELECT p.*, u.name unit_name,
      (SELECT COUNT(*) FROM problem_deliveries d WHERE d.problem_id = p.id AND d.household = ?) AS times,
      (SELECT MAX(d.at) FROM problem_deliveries d WHERE d.problem_id = p.id AND d.household = ?) AS last_at
      FROM problems p JOIN units u ON u.id = p.unit_id
      WHERE p.owner_household = ? AND p.subject = ? AND p.unit_id = ? AND p.difficulty = ? AND p.material_grade = ?
        AND p.grade_status = 'confirmed' AND p.quality_status = 'approved' AND p.share_status = 'eligible' AND COALESCE(p.display_mode, '') = ?
      ORDER BY times, COALESCE(last_at, ''), p.created_at, p.id`);
    const used = new Set();
    const seenText = new Set();
    const perUnit = plan.map(u => {
      const unitId = findUnit(conn, subject, u.unit);
      if (!unitId) return [];
      const picked = [];
      for (const p of query.all(owner, owner, owner, subject, unitId, difficulty, grade, mode)) {
        if (picked.length >= u.count) break;
        const body = JSON.parse(p.body);
        const key = text(body.problem).slice(0, 200);
        if (used.has(p.id) || seenText.has(key) || exclude.has(key) || !stillUsable(p)) continue;
        used.add(p.id); seenText.add(key);
        picked.push({ id: p.id, question: { type: p.format, problem: body.problem, unit: u.unit, diagram: body.diagram || EMPTY_DIAGRAM,
          choices: body.choices || [], answer: body.answer, acceptedAnswers: body.acceptedAnswers || [], explanation: body.explanation || "" } });
      }
      return picked;
    });
    return { blocker: null, perUnit: perUnit.map(list => list.map(x => x.question)), ids: perUnit.flat().map(x => x.id), lookupMs: Date.now() - started };
  } catch (error) {
    console.error("保存済み問題の検索に失敗しました（すべてAIで作ります）:", error.code || error.message);
    return none("db_error");
  }
}

// 問題作成1回ごとの内訳を記録する。出題できたとき（outcome = ok）だけ、使った保存済み問題を「出題済み」にする。
function recordDelivery({ requestId, subject, difficulty, requested, bankIds = [], generated = 0, aiCalls = 0, lookupMs = null, generationMs = null,
  totalMs, reuse, outcome }, conn = getDb()) {
  if (!conn) return null;
  const at = now(), owner = household();
  return tx(conn, () => {
    const ids = outcome === "ok" ? bankIds : [];
    conn.prepare(`INSERT INTO delivery_requests (id, at, household, subject, difficulty, requested, from_bank, generated, ai_calls, lookup_ms, generation_ms,
      total_ms, reuse, outcome) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(requestId, at, owner, SUBJECTS.includes(subject) ? subject : null,
      DIFFICULTIES.includes(difficulty) ? difficulty : null, Number(requested) || 0, ids.length, outcome === "ok" ? Number(generated) || 0 : 0,
      Number(aiCalls) || 0, lookupMs, generationMs, Math.round(Number(totalMs) || 0), reuse || "used", outcome);
    const add = conn.prepare("INSERT INTO problem_deliveries (request_id, problem_id, household, at) VALUES (?, ?, ?, ?)");
    for (const id of ids) add.run(requestId, id, owner, at);
    const event = conn.prepare("INSERT INTO delivery_events (at, household, subject, kind, count) VALUES (?, ?, ?, ?, ?)");
    if (ids.length) event.run(at, owner, SUBJECTS.includes(subject) ? subject : null, "bank", ids.length);
    if (outcome === "ok" && generated > 0) event.run(at, owner, SUBJECTS.includes(subject) ? subject : null, "ai_generated", generated);
    return { requestId, fromBank: ids.length };
  });
}

// 応答を返した後で記録する（失敗しても問題作成には影響させない）。
function recordDeliveryLater(input) {
  setImmediate(() => {
    try { recordDelivery(input); } catch (error) {
      console.error("出題の記録に失敗しました（問題作成は完了しています）:", error.code || error.message);
    }
  });
}

// 原価管理：再利用の集計（再利用を始めてからの期間）。1問あたりの平均AI原価は、写真解析と問題生成の費用を出題した問題数で割る。
function deliverySummary(conn = getDb()) {
  if (!conn) return null;
  const r = conn.prepare(`SELECT COUNT(*) requests, MIN(at) since, COALESCE(SUM(from_bank),0) from_bank, COALESCE(SUM(generated),0) generated,
    COALESCE(SUM(ai_calls),0) ai_calls, SUM(outcome = 'ok' AND ai_calls = 0) without_ai, SUM(outcome <> 'ok') failed,
    AVG(CASE WHEN outcome = 'ok' THEN total_ms END) avg_ms, AVG(CASE WHEN outcome = 'ok' AND ai_calls = 0 THEN total_ms END) avg_ms_bank_only,
    AVG(CASE WHEN outcome = 'ok' AND ai_calls > 0 THEN total_ms END) avg_ms_with_ai, AVG(lookup_ms) avg_lookup_ms FROM delivery_requests`).get();
  const reasons = conn.prepare("SELECT reuse, COUNT(*) n FROM delivery_requests GROUP BY reuse ORDER BY n DESC").all()
    .map(x => ({ reason: x.reuse === "used" ? "再利用の対象" : REUSE_LABELS[x.reuse] || x.reuse, n: x.n }));
  const rate = jpyPerUsd();
  const money = usd => ({ usd: Math.round(usd * 1e6) / 1e6, yen: Math.round(usd * rate * 100) / 100 });
  const cost = purpose => r.since ? conn.prepare("SELECT COALESCE(SUM(cost_usd),0) usd FROM ai_costs WHERE note IS NULL AND purpose = ? AND at >= ?").get(purpose, r.since).usd : 0;
  const delivered = r.from_bank + r.generated;
  const photo = cost("photo_analysis"), generation = cost("problem_generation");
  const ms = v => v === null || v === undefined ? null : Math.round(v);
  return {
    since: r.since, requests: r.requests, failed: r.failed || 0,
    fromBank: r.from_bank, generated: r.generated, reuseRate: delivered ? Math.round(r.from_bank / delivered * 1000) / 10 : null,
    aiCalls: r.ai_calls, requestsWithoutAi: r.without_ai || 0, reuseTarget: reasons,
    photoAnalysisCost: money(photo), problemGenerationCost: money(generation),
    perDeliveredProblem: delivered ? money((photo + generation) / delivered) : null,
    timeMs: { average: ms(r.avg_ms), bankOnly: ms(r.avg_ms_bank_only), withAi: ms(r.avg_ms_with_ai), lookup: ms(r.avg_lookup_ms) }
  };
}

// ===== 品質管理（フェーズ2-2a） =====
// 蓄積（保存）と再利用の承認は別。「利用可能」にするのは人の承認だけ（自動承認は problem-check.js の AUTO_APPROVAL で、現段階は無効）。
// 承認済みの問題を修正したら「確認待ち」に戻す。操作はすべて、サーバー側で決めた家庭の問題だけを対象にする。
const QUALITY_LABELS = { unreviewed: "確認待ち", approved: "利用可能", needs_review: "修正必要", retired: "利用対象外" };
const GRADE_LABELS = { unknown: "未登録", unconfirmed: "未確認（利用者の学年のみ）", confirmed: "確認済み" };
const actorName = () => text(process.env.PROBLEM_BANK_ACTOR || "operator").slice(0, 40);

function tx(conn, fn) {
  conn.exec("BEGIN");
  try { const r = fn(); conn.exec("COMMIT"); return r; }
  catch (error) { try { conn.exec("ROLLBACK"); } catch { /* 取り消し済み */ } throw error; }
}
const PROBLEM_SQL = "SELECT p.*, u.name unit_name FROM problems p JOIN units u ON u.id = p.unit_id";

// 問題IDの先頭6文字以上で指定する（同じ家庭の問題だけ）。
function loadProblem(conn, ref) {
  const key = String(ref || "").trim();
  if (key.length < 6) throw new Error("問題IDを6文字以上で指定してください");
  const rows = conn.prepare(`${PROBLEM_SQL} WHERE p.id LIKE ? ESCAPE '\\' AND p.owner_household = ?`).all(key.replace(/[%_\\]/g, "\\$&") + "%", household());
  if (!rows.length) throw new Error("問題が見つかりません: " + key);
  if (rows.length > 1) throw new Error("問題IDが複数の問題に当てはまります。もっと長く指定してください: " + key);
  return rows[0];
}

function setStatus(conn, p, to, reason, { actor = actorName(), at = now(), method = null, ruleVersion = null } = {}) {
  conn.prepare("UPDATE problems SET quality_status = ?, quality_reason = ?, quality_updated_at = ? WHERE id = ?").run(to, reason || null, at, p.id);
  conn.prepare(`INSERT INTO problem_reviews (problem_id, body_version, action, from_status, to_status, approval_method, rule_version, reason, actor, at)
    VALUES (?, ?, 'status', ?, ?, ?, ?, ?, ?, ?)`).run(p.id, p.body_version, p.quality_status, to, method, ruleVersion, reason || null, actor, at);
  p.quality_status = to;
}
const checkInput = p => ({ subject: p.subject, format: p.format, unit: p.unit_name, gradeStatus: p.grade_status,
  shareReasons: JSON.parse(p.share_reasons || "[]"), body: JSON.parse(p.body) });

// プログラムで確認して記録する。不合格があれば「確認待ち」「利用可能」から「修正必要」にする（状態を上げることはしない）。
function runChecks(conn, id, { actor = "system", at = now(), notes = {} } = {}) {
  const p = conn.prepare(`${PROBLEM_SQL} WHERE p.id = ?`).get(id);
  const results = quality.checkProblem(checkInput(p));
  const add = conn.prepare(`INSERT INTO problem_checks (problem_id, body_version, item, result, method, rule_version, note, actor, at)
    VALUES (?, ?, ?, ?, 'auto', ?, ?, ?, ?)`);
  for (const r of results) add.run(id, p.body_version, r.item, r.result, quality.RULE_VERSION, [r.note, notes[r.item]].filter(Boolean).join("／") || null, actor, at);
  const summary = quality.summarize(results);
  if (summary.failed.length && ["unreviewed", "approved"].includes(p.quality_status)) {
    setStatus(conn, p, "needs_review", "自動確認で不合格：" + summary.failed.join("・"), { actor, at, ruleVersion: quality.RULE_VERSION });
  } else if (p.quality_status === "unreviewed") {
    const reason = "人の確認待ち" + (p.grade_status === "confirmed" ? "" : "（学年：" + GRADE_LABELS[p.grade_status] + "）");
    conn.prepare("UPDATE problems SET quality_reason = ?, quality_updated_at = ? WHERE id = ?").run(reason, at, id);
  }
  return { ...summary, results };
}

// 今の版の確認結果（項目ごとに最新のもの）
function latestChecks(conn, p) {
  const last = {};
  for (const r of conn.prepare("SELECT * FROM problem_checks WHERE problem_id = ? AND body_version = ? ORDER BY id").all(p.id, p.body_version)) last[r.item] = r;
  return quality.ITEMS.map(item => last[item]).filter(Boolean);
}

// 共有の確認（人名・学校など）を今のルールでやり直す。保存時に自動で決めたものなので、変わったときだけ更新する。
const SHARE_LABELS = { person: "人名など", school: "学校など", material: "教材の内容", long_text: "長い本文", japanese: "国語" };
function recheckShare(conn, p) {
  const body = JSON.parse(p.body);
  const before = JSON.parse(p.share_reasons || "[]");
  const after = shareCheck(p.subject, body);
  if (JSON.stringify(before) === JSON.stringify(after)) return null;
  conn.prepare("UPDATE problems SET share_status = ?, share_reasons = ? WHERE id = ?").run(after.length ? "pending" : "eligible", JSON.stringify(after), p.id);
  const label = list => list.length ? list.map(r => SHARE_LABELS[r] || r).join("・") : "なし";
  return { from: before, to: after, note: "共有の確認を今のルールでやり直し（理由：" + label(before) + " → " + label(after) + "）" };
}

// 自動確認（ルール）だけが理由で「修正必要」になった問題か。人が needs-fix で決めたものは対象にしない。
function failedOnlyByRule(conn, id) {
  const last = conn.prepare("SELECT * FROM problem_reviews WHERE problem_id = ? AND action = 'status' ORDER BY id DESC LIMIT 1").get(id);
  return Boolean(last && last.to_status === "needs_review" && last.rule_version && !last.approval_method && String(last.reason || "").startsWith("自動確認で不合格"));
}

// 確認し直し（ルールを変えたときなど）。自動で「利用可能」にはしない。
// ・共有の確認をやり直す。
// ・自動確認だけで「修正必要」になっていた問題は、不合格がなくなれば「確認待ち」に戻す。
function checkProblems(ref, conn = getDb()) {
  return tx(conn, () => {
    const ids = ref === "all" ? conn.prepare("SELECT id FROM problems WHERE owner_household = ? ORDER BY rowid").all(household()).map(r => r.id)
      : [loadProblem(conn, ref).id];
    return ids.map(id => {
      const actor = actorName(), at = now();
      const share = recheckShare(conn, conn.prepare(`${PROBLEM_SQL} WHERE p.id = ?`).get(id));
      const r = runChecks(conn, id, { actor, at, notes: share ? { rights_privacy: share.note } : {} });
      const p = conn.prepare(`${PROBLEM_SQL} WHERE p.id = ?`).get(id);
      let reopened = false;
      if (!r.failed.length && p.quality_status === "needs_review" && failedOnlyByRule(conn, id)) {
        setStatus(conn, p, "unreviewed", "ルール（" + quality.RULE_VERSION + "）で確認し直し、不合格がないため確認待ちに戻す", { actor, at, ruleVersion: quality.RULE_VERSION });
        reopened = true;
      }
      return { id, failed: r.failed, open: r.open, ...(share ? { share: share.note } : {}), ...(reopened ? { status: "確認待ちに戻した" } : {}) };
    });
  });
}

// 承認：不合格がなく、教材の対象学年が確認済みで、共有の確認も済んだ問題だけ。人が残りの項目を確認したことも記録する。
function approve(ref, note, conn = getDb()) {
  return tx(conn, () => {
    const p = loadProblem(conn, ref);
    if (p.quality_status === "approved") throw new Error("すでに利用可能です");
    if (p.quality_status === "retired") throw new Error("利用対象外の問題は承認できません（先に reopen で確認待ちに戻してください）");
    if (p.share_status !== "eligible") throw new Error("共有の確認待ち（人名など）の問題は承認できません");
    if (p.grade_status !== "confirmed") throw new Error("教材の対象学年が未確認です（先に set-grade で登録してください）");
    const failed = quality.summarize(quality.checkProblem(checkInput(p))).failed;
    if (failed.length) throw new Error("自動確認で不合格の項目があります：" + failed.join("・"));
    const at = now(), actor = actorName();
    const { open } = runChecks(conn, p.id, { actor, at });
    const add = conn.prepare(`INSERT INTO problem_checks (problem_id, body_version, item, result, method, rule_version, note, actor, at)
      VALUES (?, ?, ?, 'pass', 'manual', ?, ?, ?, ?)`);
    for (const item of open) add.run(p.id, p.body_version, item, quality.RULE_VERSION, text(note) || "人が確認", actor, at);
    setStatus(conn, p, "approved", text(note) || "人が確認して承認", { actor, at, method: "manual", ruleVersion: quality.RULE_VERSION });
    return { id: p.id, status: "approved", manuallyConfirmed: open };
  });
}

function changeStatus(ref, to, reason, conn = getDb()) {
  if (!["needs_review", "retired", "unreviewed"].includes(to)) throw new Error("この状態には変更できません: " + to);
  if (to !== "unreviewed" && !text(reason)) throw new Error("理由を入れてください");
  return tx(conn, () => {
    const p = loadProblem(conn, ref);
    if (p.quality_status === to) throw new Error("すでに" + QUALITY_LABELS[to] + "です");
    setStatus(conn, p, to, text(reason) || "確認待ちに戻す");
    if (to === "unreviewed") runChecks(conn, p.id, { actor: actorName() });
    return { id: p.id, status: conn.prepare("SELECT quality_status s FROM problems WHERE id = ?").get(p.id).s };
  });
}

// 修正や単元の変更の後：利用可能・修正必要だった問題は「確認待ち」に戻す（利用対象外はそのまま）。
function afterRevision(conn, p, reason, actor, at) {
  const fresh = conn.prepare(`${PROBLEM_SQL} WHERE p.id = ?`).get(p.id);
  if (["approved", "needs_review"].includes(fresh.quality_status)) setStatus(conn, fresh, "unreviewed", "修正したため確認待ちに戻す：" + reason, { actor, at });
  return runChecks(conn, p.id, { actor, at });
}

// 教材の対象学年を人が登録する（推測では登録しない）。
function setGrade(ref, grade, reason, conn = getDb()) {
  if (!GRADES.includes(grade)) throw new Error("学年は " + GRADES.join("・") + " のどれかで指定してください");
  return tx(conn, () => {
    const p = loadProblem(conn, ref);
    const at = now(), actor = actorName();
    const before = p.grade_status === "confirmed" ? p.material_grade : null;
    if (before === grade) throw new Error("すでに " + grade + " で確認済みです");
    conn.prepare("UPDATE problems SET material_grade = ?, grade_status = 'confirmed' WHERE id = ?").run(grade, p.id);
    conn.prepare(`INSERT INTO problem_reviews (problem_id, body_version, action, from_status, to_status, reason, actor, at)
      VALUES (?, ?, 'grade', ?, ?, ?, ?, ?)`).run(p.id, p.body_version, before, grade, text(reason) || "教材の対象学年を確認", actor, at);
    if (before && p.quality_status === "approved") setStatus(conn, p, "unreviewed", "学年を変更したため確認待ちに戻す", { actor, at });
    const r = runChecks(conn, p.id, { actor, at });
    return { id: p.id, materialGrade: grade, failed: r.failed, open: r.open };
  });
}

const EDITABLE = ["problem", "answer", "explanation", "choices", "acceptedAnswers"];
// 問題文・正解・解説などを修正する。修正前と修正後を履歴に残し、版を1つ上げる。
function editProblem(ref, field, value, reason, conn = getDb()) {
  if (!EDITABLE.includes(field)) throw new Error("修正できる項目: " + EDITABLE.join("・"));
  if (!text(reason)) throw new Error("修正の理由を入れてください");
  return tx(conn, () => {
    const p = loadProblem(conn, ref);
    const old = JSON.parse(p.body);
    const list = field === "choices" || field === "acceptedAnswers";
    const next = { ...old, [field]: list ? String(value).split("|").map(v => v.trim()).filter(Boolean) : String(value).trim() };
    if (!list && !next[field]) throw new Error("内容が空です");
    if (JSON.stringify(next) === JSON.stringify(old)) throw new Error("内容が変わっていません");
    const hash = contentHash(p.subject, { type: p.format, problem: next.problem, choices: next.choices, answer: next.answer, diagram: next.diagram });
    const other = conn.prepare("SELECT id FROM problems WHERE content_hash = ? AND id <> ?").get(hash, p.id);
    if (other) throw new Error("修正後の内容が別の問題と同じになります: " + other.id);
    const at = now(), actor = actorName(), version = p.body_version + 1;
    conn.prepare("UPDATE problems SET body = ?, content_hash = ?, body_version = ? WHERE id = ?").run(JSON.stringify(next), hash, version, p.id);
    conn.prepare(`INSERT INTO problem_revisions (problem_id, from_version, to_version, old_body, new_body, reason, actor, at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, p.body_version, version, p.body, JSON.stringify(next), text(reason), actor, at);
    conn.prepare(`INSERT INTO problem_reviews (problem_id, body_version, action, reason, actor, at) VALUES (?, ?, 'revision', ?, ?, ?)`)
      .run(p.id, version, field + "：" + text(reason), actor, at);
    const r = afterRevision(conn, p, field + "を修正", actor, at);
    return { id: p.id, version, failed: r.failed, open: r.open };
  });
}

// 単元を付け替える（別名の登録はしない。版を1つ上げ、確認をやり直す）。
function reclassify(ref, unitName, reason, conn = getDb()) {
  if (!text(unitName)) throw new Error("単元名を入れてください");
  if (!text(reason)) throw new Error("理由を入れてください");
  return tx(conn, () => {
    const p = loadProblem(conn, ref);
    const { key } = cleanUnitName(unitName);
    const alias = conn.prepare("SELECT unit_id FROM unit_aliases WHERE subject = ? AND alias_key = ?").get(p.subject, key);
    const unitId = alias ? alias.unit_id : resolveUnit(conn, p.subject, unitName);
    if (!unitId) throw new Error("単元名を読めませんでした");
    if (unitId === p.unit_id) throw new Error("同じ単元です");
    const at = now(), actor = actorName(), version = p.body_version + 1;
    conn.prepare("UPDATE problems SET unit_id = ?, body_version = ? WHERE id = ?").run(unitId, version, p.id);
    conn.prepare(`INSERT INTO problem_revisions (problem_id, from_version, to_version, old_unit_id, new_unit_id, reason, actor, at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, p.body_version, version, p.unit_id, unitId, text(reason), actor, at);
    conn.prepare(`INSERT INTO problem_reviews (problem_id, body_version, action, reason, actor, at) VALUES (?, ?, 'unit', ?, ?, ?)`)
      .run(p.id, version, `${p.unit_name} → ${text(unitName)}：${text(reason)}`, actor, at);
    const r = afterRevision(conn, p, "単元を変更", actor, at);
    return { id: p.id, version, unit: conn.prepare("SELECT name FROM units WHERE id = ?").get(unitId).name, failed: r.failed, open: r.open };
  });
}

// 一覧（品質の状態で絞り込める）
function reviewList(status, conn = getDb()) {
  const rows = conn.prepare(`${PROBLEM_SQL} WHERE p.owner_household = ? ${status ? "AND p.quality_status = ?" : ""} ORDER BY p.rowid`)
    .all(...[household(), status].filter(Boolean));
  return rows.map(p => ({ id: p.id, status: QUALITY_LABELS[p.quality_status], reason: p.quality_reason, subject: p.subject, unit: p.unit_name,
    difficulty: p.difficulty, learnerGrade: p.learner_grade, materialGrade: p.material_grade, grade: GRADE_LABELS[p.grade_status],
    version: p.body_version, problem: JSON.parse(p.body).problem }));
}

// 1問の詳細（本文・今の版の確認結果・状態の変更・修正履歴）
function history(ref, conn = getDb()) {
  const p = loadProblem(conn, ref);
  return {
    id: p.id, status: QUALITY_LABELS[p.quality_status], reason: p.quality_reason, subject: p.subject, unit: p.unit_name, unitNameRaw: p.unit_name_raw,
    difficulty: p.difficulty, learnerGrade: p.learner_grade, materialGrade: p.material_grade, grade: GRADE_LABELS[p.grade_status],
    shareStatus: p.share_status, version: p.body_version, body: JSON.parse(p.body),
    checks: latestChecks(conn, p).map(c => ({ item: c.item, result: c.result, method: c.method, rule: c.rule_version, note: c.note, at: c.at })),
    reviews: conn.prepare("SELECT action, from_status, to_status, approval_method, rule_version, reason, actor, at, body_version FROM problem_reviews WHERE problem_id = ? ORDER BY id").all(p.id),
    revisions: conn.prepare("SELECT from_version, to_version, old_body, new_body, old_unit_id, new_unit_id, reason, actor, at FROM problem_revisions WHERE problem_id = ? ORDER BY id").all(p.id)
      .map(r => ({ ...r, old_body: r.old_body && JSON.parse(r.old_body), new_body: r.new_body && JSON.parse(r.new_body) }))
  };
}

// 品質のまとめ（状態別・学年別・将来の自動承認の候補数。自動承認は無効）
function qualitySummary(conn = getDb()) {
  const rows = conn.prepare(`${PROBLEM_SQL} WHERE p.owner_household = ?`).all(household());
  const count = key => rows.reduce((m, p) => (m[key(p)] = (m[key(p)] || 0) + 1, m), {});
  const candidates = rows.filter(p => {
    const checks = latestChecks(conn, p).filter(c => c.method === "auto" && c.rule_version === quality.RULE_VERSION);
    return checks.length && quality.summarize(checks).autoApprovalCandidate;
  }).length;
  return {
    ruleVersion: quality.RULE_VERSION,
    byQuality: Object.fromEntries(Object.entries(count(p => p.quality_status)).map(([k, n]) => [QUALITY_LABELS[k], n])),
    byGrade: Object.fromEntries(Object.entries(count(p => p.grade_status)).map(([k, n]) => [GRADE_LABELS[k], n])),
    usableForGradeSharing: rows.filter(p => p.quality_status === "approved" && p.grade_status === "confirmed" && p.share_status === "eligible").length,
    autoApproval: { enabled: quality.AUTO_APPROVAL.enabled, candidates }
  };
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
    quality: qualitySummary(conn),
    costs: costs(conn),
    delivery: deliverySummary(conn)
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
    delivery: deliverySummary(conn),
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

// ───────────────────────────────────────────────────────────────
// 数字変更による自動出題のテンプレート（フェーズ2-3a）。AIは使わない。この段階では出題には使わない。
// ・作れる問題はすべて検証処理（template-check.js）と、保存時と同じ個人情報・共有の確認を通す。1つでも通らなければ承認できない。
// ・4つの指紋（生成処理・生成条件・検証処理・品質確認ルール）を承認のときに記録する。どれかが今のプログラムや保存した設定と違えば、
//   承認済みでも使わない。新しい版を作り（template-revise）、全組み合わせを検証し直して、人が再承認してから使う。
const templates = require("./problem-template");
const templateCheck = require("./template-check");
const TEMPLATE_STATUS_LABELS = { draft: "下書き（未承認）", approved: "承認済み", retired: "使用終了" };
// 指紋：プログラムの中身から計算する（改行コードの違いでは変わらない）。
const fingerprintOf = parts => createHash("sha256").update(parts.map(String).join("\n").replace(/\r\n/g, "\n")).digest("hex").slice(0, 16);
const readSource = file => fs.readFileSync(path.join(__dirname, file), "utf8");
// 検証処理：template-check.js と、個人情報・共有の確認（このファイルの関数）。
const checkerFingerprint = () => fingerprintOf([readSource("template-check.js"), validateTemplateProblem, personalInfo, shareCheck, namedSchoolLike, GENERIC_BEFORE_SCHOOL, text]);
// 品質確認ルール：problem-check.js。
const ruleFingerprint = () => fingerprintOf([readSource("problem-check.js")]);
const currentFingerprints = family => ({ generator: templates.fingerprint(family), checker: checkerFingerprint(), rule: ruleFingerprint() });
const templateId = family => household() === "home" ? `tpl_${family}` : `tpl_${family}_${household()}`;

// 読むだけの接続（移行しない）。版4のDBでも、問題の一覧と元の問題は読める。
function readOnlyDb(file = dbPath()) {
  const { DatabaseSync } = require("node:sqlite");
  if (!fs.existsSync(file)) throw new Error("problem bank file not found");
  return new DatabaseSync(file, { readOnly: true });
}
const versionOf = conn => conn.prepare("PRAGMA user_version").get().user_version;
const hasTemplates = conn => versionOf(conn) >= 5;

// テンプレートを書き込むときの接続：版5に移行する。移行の前に自動でバックアップを作る。
function templateDb(file = dbPath()) {
  let before = null;
  if (fs.existsSync(file)) {
    const ro = readOnlyDb(file);
    let version;
    try { version = versionOf(ro); } finally { ro.close(); }
    if (version >= 1 && version < 5) {
      const conn = open(file);
      // 同じ秒に作ったバックアップと名前が重ならないよう、重なるときは番号を付ける。
      const base = path.join(path.dirname(file), "backups", `before-v5-migration-${stamp()}`);
      let dest = base + ".db";
      for (let i = 2; fs.existsSync(dest); i++) dest = `${base}-${i}.db`;
      try { before = backup(dest, conn); } finally { conn.close(); }
    }
  }
  const conn = open(file, SCHEMA_VERSION);
  return { conn, migrationBackup: before };
}

// 1問を検証する：template-check.js の検証に、保存時と同じ個人情報・共有の確認を加える。
function validateTemplateProblem(subject, unitName, generated) {
  const result = templateCheck.validate({ body: generated.body, format: generated.format, unit: unitName, subject });
  const personal = personalInfo(generated.body), share = shareCheck(subject, generated.body);
  const items = [...result.items, { item: "privacy", ok: !personal.length && !share.length,
    note: personal.length || share.length ? "個人情報・共有できない内容：" + [...personal, ...share].join("・") : "個人情報・教材の本文なし" }];
  const calcSame = result.solved && JSON.stringify(result.solved.calcKeys) === JSON.stringify([...new Set(generated.calcKeys)].sort());
  items.push({ item: "independent_recalc", ok: Boolean(calcSame), note: calcSame ? "生成側と検証側で、計算の中身が一致" : "生成側と検証側で、計算の中身が違う" });
  return { ok: items.every(i => i.ok), items, solved: result.solved, checkerVersion: result.checkerVersion };
}

// 同じ単元の既存の問題（文が同じもの・同じ種類で同じ計算のもの）を、検証処理で読み取って集める。
function existingInUnit(conn, unitId) {
  const rows = conn.prepare("SELECT id, subject, format, body, quality_status FROM problems WHERE unit_id = ? AND owner_household = ?").all(unitId, household());
  const hashes = new Set(), calcs = new Map();
  for (const r of rows) {
    const body = JSON.parse(r.body);
    hashes.add(contentHash(r.subject, { ...body, type: r.format }));
    const solved = templateCheck.solve(body);
    if (solved && !solved.unreadable) {
      const key = `${solved.what}|${r.format}|${[...new Set(solved.calc)].sort().join(",")}`;
      if (!calcs.has(key)) calcs.set(key, []);
      calcs.get(key).push(r.id);
    }
  }
  return { hashes, calcs };
}

// テンプレートの種類1つについて、作れる問題をすべて作って検証し、重複を除いた数を数える。DBには書き込まない。
function evaluateFamily(conn, family, spec = templates.defaultSpec(family)) {
  const f = templates.FAMILIES[family];
  const source = conn.prepare(`${PROBLEM_SQL} WHERE p.id = ? AND p.owner_household = ?`).get(f.source, household()) || null;
  const unitName = source ? source.unit_name : "大きな面積の単位";
  const subject = source ? source.subject : "math";
  const existing = source ? existingInUnit(conn, source.unit_id) : { hashes: new Set(), calcs: new Map() };
  const all = templates.candidates(spec);
  const unique = templates.uniqueCandidates(spec);
  const rows = unique.map(c => {
    const g = templates.generate(spec, c.params);
    const v = validateTemplateProblem(subject, unitName, g);
    const hash = contentHash(subject, { ...g.body, type: g.format });
    const calcKey = v.solved ? `${v.solved.what}|${g.format}|${v.solved.calcKeys.join(",")}` : null;
    return { c, g, v, sameText: existing.hashes.has(hash), sameCalc: calcKey && existing.calcs.has(calcKey) ? existing.calcs.get(calcKey) : null };
  });
  // 重複のない全組み合わせの検証に加えて、入れ替えた組（6×9と9×6など）もすべて検証する。
  const uniqueParams = new Set(unique.map(c => JSON.stringify(c.params)));
  const variants = all.filter(c => !uniqueParams.has(JSON.stringify(c.params))).map(c => validateTemplateProblem(subject, unitName, templates.generate(spec, c.params)));
  const failed = rows.filter(r => !r.v.ok);
  return {
    family, f, spec, source, unitName, subject, rows,
    counts: {
      combinations: all.length,
      unique: unique.length,
      validated: all.length,
      passed: rows.filter(r => r.v.ok).length + variants.filter(v => v.ok).length,
      failed: failed.length + variants.filter(v => !v.ok).length,
      sameTextAsExisting: rows.filter(r => r.sameText).length,
      sameCalcAsExisting: rows.filter(r => !r.sameText && r.sameCalc).length,
      available: rows.filter(r => r.v.ok && !r.sameText && !r.sameCalc).length
    },
    failures: [...failed.map(r => ({ params: r.c.params, items: r.v.items.filter(i => !i.ok) })),
      ...variants.map((v, i) => ({ v, i })).filter(x => !x.v.ok).map(x => ({ items: x.v.items.filter(i => !i.ok) }))]
  };
}

// 生成可能数の集計（重複除外後）。読むだけ。
function templateCounts(conn) {
  const out = Object.keys(templates.FAMILIES).map(family => {
    const e = evaluateFamily(conn, family);
    return { family, title: e.f.title, category: e.f.category, ...e.counts };
  });
  const sum = key => out.reduce((n, r) => n + r[key], 0);
  return { families: out, total: { combinations: sum("combinations"), unique: sum("unique"), failed: sum("failed"),
    sameTextAsExisting: sum("sameTextAsExisting"), sameCalcAsExisting: sum("sameCalcAsExisting"), available: sum("available") },
    notTemplated: templates.NOT_TEMPLATED };
}

const templateRows = (conn, id) => conn.prepare("SELECT * FROM problem_templates WHERE id = ? ORDER BY version").all(id);
function findTemplate(conn, ref) {
  const key = String(ref || "").trim();
  const id = /^[A-L]$/.test(key) ? templateId(key) : key;
  const rows = templateRows(conn, id).filter(r => r.household === household());
  if (!rows.length) throw new Error("テンプレートが見つかりません: " + key);
  return rows;
}
// 使えるかどうか：承認済みで、承認したときの生成処理の指紋が今のプログラムと同じであること。
// 4つの指紋のどれかが違えば使わない（承認済みでも止める）。
function templateUsable(t) {
  if (t.status !== "approved") return { usable: false, reason: TEMPLATE_STATUS_LABELS[t.status] };
  if (!templates.FAMILIES[t.family]) return { usable: false, reason: "生成処理が見つからない" };
  const now_ = currentFingerprints(t.family);
  const changed = [];
  if (now_.generator !== t.generator_fingerprint) changed.push("生成処理");
  if (templates.specFingerprint(t.spec) !== t.spec_fingerprint) changed.push("生成条件");
  if (now_.checker !== t.checker_fingerprint) changed.push("検証処理");
  if (now_.rule !== t.rule_fingerprint) changed.push("品質確認ルール");
  if (changed.length) return { usable: false, reason: changed.join("・") + "が変わったため使用停止（再検証と再承認が必要）", changed };
  return { usable: true, reason: "利用可能" };
}

// 元の問題の確認：承認済み・共有可能・学年が確認済みで、テンプレートで同じ数字にすると同じ問題文・正解・選択肢になること。
function checkSource(conn, family, sourceRef) {
  const p = sourceRef ? loadProblem(conn, sourceRef) : conn.prepare(`${PROBLEM_SQL} WHERE p.id = ? AND p.owner_household = ?`).get(templates.FAMILIES[family].source, household());
  if (!p) throw new Error("元の問題が見つかりません");
  if (p.quality_status !== "approved") throw new Error("元の問題が「利用可能」ではありません");
  if (p.share_status !== "eligible") throw new Error("元の問題が共有可能ではありません");
  if (p.grade_status !== "confirmed" || !p.material_grade) throw new Error("元の問題の学年が確認済みではありません");
  if (p.format !== templates.FAMILIES[family].format) throw new Error("元の問題と答え方（形式）が違います");
  const body = JSON.parse(p.body);
  const spec = templates.defaultSpec(family);
  const sorted = list => JSON.stringify((list || []).map(text).sort());
  const match = templates.candidates(spec).map(c => templates.generate(spec, c.params))
    .find(g => text(g.body.problem) === text(body.problem) && text(g.body.answer) === text(body.answer) && sorted(g.body.choices) === sorted(body.choices));
  if (!match) throw new Error("元の問題とテンプレートの問題文・正解・選択肢が一致しません");
  return { p, match };
}

function addTemplateReview(conn, t, from, to, reason, counts, at) {
  conn.prepare(`INSERT INTO template_reviews (template_id, template_version, from_status, to_status, generator_fingerprint, spec_fingerprint, checker_version,
    checker_fingerprint, rule_fingerprint, checked, passed, failed, reason, actor, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(t.id, t.version, from, to, t.generator_fingerprint, t.spec_fingerprint, t.checker_version, t.checker_fingerprint, t.rule_fingerprint,
      counts?.validated ?? null, counts?.passed ?? null, counts?.failed ?? null, reason ? text(reason) : null, actorName(), at);
}

function insertTemplate(conn, family, version, p, e, at) {
  const t = {
    id: templateId(family), version, family, household: household(), source_problem_id: p.id, subject: p.subject, unit_id: p.unit_id,
    material_grade: p.material_grade, difficulty: p.difficulty, display_mode: p.display_mode, format: templates.FAMILIES[family].format,
    category: templates.FAMILIES[family].category, spec: JSON.stringify(e.spec), generator_version: templates.FAMILIES[family].version,
    generator_fingerprint: templates.fingerprint(family), spec_fingerprint: templates.specFingerprint(e.spec),
    checker_version: templateCheck.CHECKER_VERSION, checker_fingerprint: checkerFingerprint(),
    rule_version: quality.RULE_VERSION, rule_fingerprint: ruleFingerprint(),
    candidates: e.counts.available, status: "draft", created_by: actorName(), created_at: at
  };
  const cols = Object.keys(t);
  conn.prepare(`INSERT INTO problem_templates (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map(c => t[c]));
  return t;
}

// テンプレートを作る（下書き）。同じ種類で下書きか承認済みのものがあれば作らない（作り直しは reviseTemplate）。
function createTemplate(family, sourceRef, note) {
  if (!templates.FAMILIES[family]) throw new Error("テンプレートの種類は A〜L で指定してください");
  const { conn, migrationBackup } = templateDb();
  try {
    return tx(conn, () => {
      const active = templateRows(conn, templateId(family)).filter(r => r.status !== "retired");
      if (active.length) throw new Error("この種類のテンプレートはすでにあります（作り直すときは template-revise）");
      const { p } = checkSource(conn, family, sourceRef);
      const e = evaluateFamily(conn, family);
      const at = now();
      const version = (templateRows(conn, templateId(family)).at(-1)?.version || 0) + 1;
      const t = insertTemplate(conn, family, version, p, e, at);
      addTemplateReview(conn, t, null, "draft", note || "作成", e.counts, at);
      return { id: t.id, version, status: TEMPLATE_STATUS_LABELS.draft, source: p.id, fingerprint: t.generator_fingerprint, counts: e.counts, migrationBackup };
    });
  } finally { conn.close(); }
}

// 新しい版を作る（生成処理や範囲を変えたとき）。新しい版は下書きで、承認するまで使わない。
function reviseTemplate(ref, reason) {
  const { conn, migrationBackup } = templateDb();
  try {
    return tx(conn, () => {
      const rows = findTemplate(conn, ref);
      const last = rows.at(-1);
      if (last.status === "draft") throw new Error("下書きの版がすでにあります");
      const { p } = checkSource(conn, last.family, last.source_problem_id);
      const e = evaluateFamily(conn, last.family);
      const at = now();
      const t = insertTemplate(conn, last.family, last.version + 1, p, e, at);
      addTemplateReview(conn, t, null, "draft", reason || "新しい版", e.counts, at);
      return { id: t.id, version: t.version, status: TEMPLATE_STATUS_LABELS.draft, fingerprint: t.generator_fingerprint, counts: e.counts, migrationBackup };
    });
  } finally { conn.close(); }
}

// 承認：最新の下書きの版について、作れる問題をすべて検証し直し、1つでも不合格があれば承認しない。
// 承認すると、同じテンプレートの前の承認済みの版は使用終了にする。
function approveTemplate(ref, note) {
  const { conn, migrationBackup } = templateDb();
  try {
    return tx(conn, () => {
      const rows = findTemplate(conn, ref);
      const t = rows.at(-1);
      if (t.status !== "draft") throw new Error("承認できるのは下書きの版だけです（今：" + TEMPLATE_STATUS_LABELS[t.status] + "）");
      // 下書きを作った後に生成処理や生成条件が変わっていたら承認しない（確認一覧で見た内容と違うため）。
      if (templates.fingerprint(t.family) !== t.generator_fingerprint) throw new Error("下書きを作った後に生成処理が変わりました。template-revise で新しい版を作ってください");
      if (templates.specFingerprint(t.spec) !== t.spec_fingerprint) throw new Error("下書きを作った後に生成条件が変わりました。template-revise で新しい版を作ってください");
      checkSource(conn, t.family, t.source_problem_id);
      const e = evaluateFamily(conn, t.family, JSON.parse(t.spec));
      if (e.counts.failed) throw new Error(`検証で不合格の問題が${e.counts.failed}問あるため承認できません`);
      if (!e.counts.available) throw new Error("作れる問題がありません");
      const at = now();
      for (const old of rows.filter(r => r.status === "approved")) {
        conn.prepare("UPDATE problem_templates SET status = 'retired', retired_at = ? WHERE id = ? AND version = ?").run(at, old.id, old.version);
        addTemplateReview(conn, old, "approved", "retired", `版${t.version}の承認により使用終了`, null, at);
      }
      // 承認のときの検証処理・品質確認ルールで全組み合わせを検証し直したので、その指紋を記録する。
      const checker = checkerFingerprint(), rule = ruleFingerprint();
      conn.prepare(`UPDATE problem_templates SET status = 'approved', approved_by = ?, approved_at = ?, candidates = ?, checker_version = ?, checker_fingerprint = ?,
        rule_version = ?, rule_fingerprint = ? WHERE id = ? AND version = ?`)
        .run(actorName(), at, e.counts.available, templateCheck.CHECKER_VERSION, checker, quality.RULE_VERSION, rule, t.id, t.version);
      addTemplateReview(conn, { ...t, checker_version: templateCheck.CHECKER_VERSION, checker_fingerprint: checker, rule_fingerprint: rule }, "draft", "approved", note || "承認", e.counts, at);
      return { id: t.id, version: t.version, status: TEMPLATE_STATUS_LABELS.approved, counts: e.counts, migrationBackup };
    });
  } finally { conn.close(); }
}

// 使用終了：最新の版（下書きか承認済み）を使わないようにする。
function retireTemplate(ref, reason) {
  if (!text(reason)) throw new Error("理由を入力してください");
  const { conn, migrationBackup } = templateDb();
  try {
    return tx(conn, () => {
      const rows = findTemplate(conn, ref).filter(r => r.status !== "retired");
      if (!rows.length) throw new Error("使用中の版がありません");
      const at = now();
      for (const t of rows) {
        conn.prepare("UPDATE problem_templates SET status = 'retired', retired_at = ? WHERE id = ? AND version = ?").run(at, t.id, t.version);
        addTemplateReview(conn, t, t.status, "retired", reason, null, at);
      }
      return { id: rows[0].id, retiredVersions: rows.map(r => r.version), migrationBackup };
    });
  } finally { conn.close(); }
}

// 一覧と詳細（読むだけ。版4のDBなら空）。
function templateList() {
  const conn = readOnlyDb();
  try {
    if (!hasTemplates(conn)) return { schemaVersion: versionOf(conn), templates: [], note: "テンプレートはまだ作られていません（DBは版4）" };
    return { schemaVersion: versionOf(conn), templates: conn.prepare("SELECT * FROM problem_templates WHERE household = ? ORDER BY id, version").all(household())
      .map(t => ({ id: t.id, version: t.version, family: t.family, category: t.category, status: TEMPLATE_STATUS_LABELS[t.status],
        ...templateUsable(t), source: t.source_problem_id, candidates: t.candidates, approvedAt: t.approved_at })) };
  } finally { conn.close(); }
}
function templateShow(ref) {
  const conn = readOnlyDb();
  try {
    if (!hasTemplates(conn)) throw new Error("テンプレートはまだ作られていません（DBは版4）");
    const rows = findTemplate(conn, ref);
    return rows.map(t => ({ ...t, spec: JSON.parse(t.spec), statusLabel: TEMPLATE_STATUS_LABELS[t.status], ...templateUsable(t),
      currentFingerprints: { ...currentFingerprints(t.family), spec: templates.specFingerprint(t.spec) },
      reviews: conn.prepare("SELECT from_status, to_status, generator_fingerprint, spec_fingerprint, checker_version, checker_fingerprint, rule_fingerprint, checked, passed, failed, reason, actor, at FROM template_reviews WHERE template_id = ? AND template_version = ? ORDER BY id").all(t.id, t.version) }));
  } finally { conn.close(); }
}

// 承認用の確認一覧（Markdown）。DBには書き込まない。種類（A〜L）・テンプレートID・all で指定する。
function templatePreview(ref = "all", dest) {
  const conn = readOnlyDb();
  try {
    const families = ref === "all" ? Object.keys(templates.FAMILIES) : [/^[A-L]$/.test(ref) ? ref : (hasTemplates(conn) ? findTemplate(conn, ref).at(-1).family : null)];
    if (!families[0]) throw new Error("種類（A〜L）・テンプレートID・all のどれかで指定してください");
    const lines = [`# テンプレート確認一覧（数字変更による自動出題・フェーズ2-3a）`, "",
      `作成：${new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}　検証処理：${templateCheck.CHECKER_VERSION}　品質確認ルール：${quality.RULE_VERSION}`, "",
      "この一覧はプログラムで作りました（AIは使っていません）。承認はテンプレートごとに `node problem-bank-cli.js template-approve <ID>` で行います。", ""];
    const summary = [];
    for (const family of families) {
      const e = evaluateFamily(conn, family);
      const tRow = hasTemplates(conn) ? templateRows(conn, templateId(family)).at(-1) : null;
      summary.push(e);
      lines.push(`## ${family}. ${e.f.title}（${e.f.category}）`, "");
      lines.push(`- テンプレートID：${templateId(family)}${tRow ? `（版${tRow.version}・${TEMPLATE_STATUS_LABELS[tRow.status]}）` : "（未作成）"}`);
      lines.push(`- 元の問題：${e.f.source}${e.source ? `「${JSON.parse(e.source.body).problem}」` : "（このDBにない）"}`);
      if (e.f.related.length) lines.push(`- 同じ計算をしている承認済みの問題：${e.f.related.join("、")}`);
      lines.push(`- 形式：${e.f.format === "choice" ? "三択" : "文字で答える"}／答えの種類：${{ area: "面積（m²）", length: "長さ（m）", count: "個数（数だけ）", choice: "選択肢" }[e.f.answerKind]}`);
      lines.push(`- 数字の範囲：${JSON.stringify(e.spec.ranges)}（共通の上限：辺は2〜12m・面積は100m²以下・割り算は九九の範囲）／1回の出題で最大${e.spec.maxPerSet}問`);
      const fp = currentFingerprints(family);
      lines.push(`- 指紋：生成処理（版${e.f.version}）${fp.generator}・生成条件 ${templates.specFingerprint(e.spec)}・検証処理 ${fp.checker}・品質確認ルール ${fp.rule}`);
      if (e.f.format === "choice") {
        // 正解の位置（1〜3番目）と正解の種類の内訳（出題できる問題について）。偏りがないかを確かめるため。
        const ok = e.rows.filter(r => r.v.ok && !r.sameText && !r.sameCalc);
        const pos = [0, 1, 2].map(i => ok.filter(r => r.g.body.choices.indexOf(r.g.body.answer) === i).length);
        const kinds = {};
        for (const r of ok) { const k = family === "H" ? r.g.body.answer : family === "I" ? (r.g.body.answer.includes("正方形") ? "正方形" : "長方形") : null; if (k) kinds[k] = (kinds[k] || 0) + 1; }
        lines.push(`- 正解の位置：1番目 ${pos[0]}・2番目 ${pos[1]}・3番目 ${pos[2]}${Object.keys(kinds).length ? "／正解の種類：" + Object.entries(kinds).map(([k, n]) => k + " " + n).join("・") : ""}`);
      }
      const c = e.counts;
      lines.push(`- 数字の組：${c.combinations}組 → 順番の入れ替えを除いて${c.unique}問 → 既存の問題と同じ文 ${c.sameTextAsExisting}問・同じ計算 ${c.sameCalcAsExisting}問を除いて **${c.available}問**`);
      lines.push(`- 検証：${c.validated}組すべてを検証し、合格 ${c.passed}・不合格 ${c.failed}`, "");
      const usable = e.rows.filter(r => r.v.ok);
      const size = r => Object.values(r.c.params).reduce((a, b) => a + b, 0);
      const bySize = [...usable].sort((a, b) => size(a) - size(b) || a.c.key.localeCompare(b.c.key));
      const picks = [["最小", bySize[0]], ["代表", bySize[Math.floor(bySize.length / 2)]], ["最大", bySize.at(-1)]].filter(([, r]) => r);
      for (const [label, r] of picks) {
        const b = r.g.body;
        lines.push(`### ${label}の例（${JSON.stringify(r.c.params)}）`, "", `- 問題：${b.problem}`);
        if (b.choices.length) lines.push(`- 選択肢：${b.choices.join(" ／ ")}`);
        lines.push(`- 正解：${b.answer}${b.acceptedAnswers.length ? `（別解：${b.acceptedAnswers.join("、")}）` : ""}`, `- 解説：${b.explanation}`);
        if (b.diagram) lines.push(`- 図：${b.diagram.description}（長方形 ${Math.max(...b.diagram.lines.map(l => l.x2)) - Math.min(...b.diagram.lines.map(l => l.x1))}×${Math.max(...b.diagram.lines.map(l => l.y2)) - Math.min(...b.diagram.lines.map(l => l.y1))}）`);
        lines.push(`- 検証：${r.v.items.map(i => `${i.ok ? "○" : "×"}${i.item}`).join(" ")}`);
        lines.push("");
      }
      if (e.failures.length) { lines.push("### 不合格", ""); for (const x of e.failures) lines.push(`- ${JSON.stringify(x.params || {})}：${x.items.map(i => i.note).join("・")}`); lines.push(""); }
      lines.push("<details><summary>作れる問題の一覧</summary>", "", "| 数字 | 問題 | 正解 | 除外 |", "|---|---|---|---|");
      // 表の区切り「|」と重ならないように、セルの中の「|」はエスケープする（H・I の数字の組など）。
      const cell = v => String(v).replace(/\|/g, "\\|");
      for (const r of e.rows) lines.push(`| ${cell(r.c.key)} | ${cell(r.g.body.problem)}${r.g.body.choices.length ? cell("（" + r.g.body.choices.join("／") + "）") : ""} | ${cell(r.g.body.answer)} | ${!r.v.ok ? "検証不合格" : r.sameText ? "既存と同じ文" : r.sameCalc ? "既存と同じ計算（" + r.sameCalc.join("、") + "）" : ""} |`);
      lines.push("", "</details>", "");
    }
    if (ref === "all") {
      lines.push("## テンプレートにしない問題（基本知識）", "");
      for (const x of templates.NOT_TEMPLATED) lines.push(`- ${x.id}：${x.reason}`);
      lines.push("", "## 合計", "", "| 種類 | 学習内容 | 組 | 重複除外 | 既存と同じ文 | 既存と同じ計算 | 出題できる数 | 不合格 |", "|---|---|---|---|---|---|---|---|");
      for (const e of summary) lines.push(`| ${e.family} | ${e.f.category} | ${e.counts.combinations} | ${e.counts.unique} | ${e.counts.sameTextAsExisting} | ${e.counts.sameCalcAsExisting} | ${e.counts.available} | ${e.counts.failed} |`);
      const t = k => summary.reduce((n, e) => n + e.counts[k], 0);
      lines.push(`| 合計 | | ${t("combinations")} | ${t("unique")} | ${t("sameTextAsExisting")} | ${t("sameCalcAsExisting")} | ${t("available")} | ${t("failed")} |`, "");
    }
    const file = dest || path.join(path.dirname(dbPath()), "review", `テンプレート確認一覧-${ref}-${stamp()}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, lines.join("\n"), { mode: 0o600 });
    return { file, families: summary.map(e => ({ family: e.family, ...e.counts })) };
  } finally { conn.close(); }
}

// 生成可能数（読むだけ）。
function templateCountReport() {
  const conn = readOnlyDb();
  try { return templateCounts(conn); } finally { conn.close(); }
}

// 種類の一覧（プログラムに書いた12種類。DBは使わない）。
function templateFamilies() {
  return Object.entries(templates.FAMILIES).map(([family, f]) => ({ family, title: f.title, category: f.category, format: f.format, answerKind: f.answerKind,
    source: f.source, related: f.related, ranges: f.defaults, version: f.version, fingerprint: templates.fingerprint(family) }));
}

module.exports = { SCHEMA_VERSION, APP_SCHEMA_VERSION, cleanUnitName, shareCheck, personalInfo, open, close, getDb, recordGeneration, recordGenerationLater,
  recordAiCost, importUsage, costs, status, backup, restore, dbPath,
  findReusable, recordDelivery, recordDeliveryLater, deliverySummary,
  QUALITY_LABELS, checkProblems, approve, changeStatus, setGrade, editProblem, reclassify, reviewList, history, qualitySummary,
  TEMPLATE_STATUS_LABELS, templateFamilies, templateCountReport, templatePreview, createTemplate, reviseTemplate, approveTemplate, retireTemplate,
  templateList, templateShow, templateUsable, validateTemplateProblem, templateDb };
