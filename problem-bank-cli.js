"use strict";
// 問題データベース（育つテスト）の確認・バックアップ・復元。
//   node problem-bank-cli.js status            登録状況（件数・単元別・確認待ち・重複・AI費用。問題文は表示しない）
//   node problem-bank-cli.js costs             AI費用だけ（写真解析・問題生成・その他、1問あたりの平均、記録した実測値）
//   node problem-bank-cli.js import-usage <api-usage.log> [メモ]  実測値として費用の記録を取り込む（同じ行は二度取り込まない）
//   node problem-bank-cli.js sample [件数]      共有可能と判定された問題の見本
//   node problem-bank-cli.js backup [保存先]     バックアップ（サーバー起動中でも可）
//   node problem-bank-cli.js restore <ファイル>  復元（サーバーを止めてから実行。復元前の状態も自動で保存）
require("dotenv").config();
const bank = require("./problem-bank");

const [command = "status", arg] = process.argv.slice(2);
try {
  if (command === "status") {
    console.log(JSON.stringify(bank.status(), null, 2));
  } else if (command === "costs") {
    console.log(JSON.stringify(bank.costs(), null, 2));
  } else if (command === "import-usage" && arg) {
    console.log(JSON.stringify(bank.importUsage(arg, process.argv[4]), null, 2));
  } else if (command === "sample") {
    const rows = bank.getDb().prepare(`SELECT p.id, p.subject, u.name unit, p.unit_name_raw, p.difficulty, p.format, p.body, p.seen_count
      FROM problems p JOIN units u ON u.id = p.unit_id WHERE p.share_status = 'eligible' ORDER BY p.created_at DESC LIMIT ?`).all(Number(arg) || 5);
    console.log(JSON.stringify(rows.map(r => ({ ...r, body: JSON.parse(r.body) })), null, 2));
  } else if (command === "backup") {
    console.log("バックアップしました:", bank.backup(arg));
  } else if (command === "restore" && arg) {
    console.log(JSON.stringify(bank.restore(arg), null, 2));
  } else {
    console.log("使い方: node problem-bank-cli.js status | costs | import-usage <ファイル> [メモ] | sample [件数] | backup [保存先] | restore <ファイル>");
    process.exitCode = 1;
  }
} catch (error) {
  console.error("エラー:", error.message);
  process.exitCode = 1;
} finally {
  bank.close();
}
