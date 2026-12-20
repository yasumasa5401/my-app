"use strict";
// 問題データベース（育つテスト）の確認・バックアップ・復元。
//   node problem-bank-cli.js status            登録状況（件数・単元別・確認待ち・重複・AI費用。問題文は表示しない）
//   node problem-bank-cli.js costs             AI費用（写真解析・問題生成・その他、1問あたりの平均、記録した実測値）と再利用の集計（保存済み問題の出題数・AI新規生成数・再利用率・処理時間）
//   node problem-bank-cli.js import-usage <api-usage.log> [メモ]  実測値として費用の記録を取り込む（同じ行は二度取り込まない）
//   node problem-bank-cli.js sample [件数]      共有可能と判定された問題の見本
//   node problem-bank-cli.js backup [保存先]     バックアップ（サーバー起動中でも可）
//   node problem-bank-cli.js restore <ファイル>  復元（サーバーを止めてから実行。復元前の状態も自動で保存）
// 品質確認（フェーズ2-2a）。<問題ID> は先頭6文字以上（例：pb_17d581）。AIは使わない。
//   node problem-bank-cli.js review [状態]               一覧（状態：unreviewed 確認待ち／approved 利用可能／needs_review 修正必要／retired 利用対象外）
//   node problem-bank-cli.js show <問題ID>               本文・確認結果・状態の変更・修正履歴
//   node problem-bank-cli.js check <問題ID|all>          プログラムで確認し直す（不合格なら修正必要にする。自動確認だけで修正必要になった問題は、不合格がなくなれば確認待ちに戻す。共有の確認もやり直す）
//   node problem-bank-cli.js set-grade <問題ID> <学年> [理由]  教材の対象学年を登録（例：小4）
//   node problem-bank-cli.js approve <問題ID> [メモ]      人が確認して「利用可能」にする（学年が確認済みで、不合格がないときだけ）
//   node problem-bank-cli.js needs-fix <問題ID> <理由>    「修正必要」にする
//   node problem-bank-cli.js retire <問題ID> <理由>       「利用対象外」にする
//   node problem-bank-cli.js reopen <問題ID> [理由]       「確認待ち」に戻す
//   node problem-bank-cli.js edit <問題ID> <項目> <内容> <理由>  修正（項目：problem・answer・explanation・choices・acceptedAnswers。複数は「|」で区切る）
//   node problem-bank-cli.js reclassify <問題ID> <単元名> <理由>  単元を付け替える
//   名前の代わりに記録する確認者は、環境変数 PROBLEM_BANK_ACTOR（既定：operator）。
require("dotenv").config();
const bank = require("./problem-bank");

const [command = "status", arg, ...rest] = process.argv.slice(2);
const print = value => console.log(JSON.stringify(value, null, 2));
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
  } else if (command === "review") {
    print(bank.reviewList(arg));
  } else if (command === "show" && arg) {
    print(bank.history(arg));
  } else if (command === "check" && arg) {
    print(bank.checkProblems(arg));
  } else if (command === "set-grade" && arg && rest[0]) {
    print(bank.setGrade(arg, rest[0], rest[1]));
  } else if (command === "approve" && arg) {
    print(bank.approve(arg, rest[0]));
  } else if (command === "needs-fix" && arg) {
    print(bank.changeStatus(arg, "needs_review", rest[0]));
  } else if (command === "retire" && arg) {
    print(bank.changeStatus(arg, "retired", rest[0]));
  } else if (command === "reopen" && arg) {
    print(bank.changeStatus(arg, "unreviewed", rest[0]));
  } else if (command === "edit" && arg && rest.length >= 2) {
    print(bank.editProblem(arg, rest[0], rest[1], rest[2]));
  } else if (command === "reclassify" && arg && rest[0]) {
    print(bank.reclassify(arg, rest[0], rest[1]));
  } else {
    console.log("使い方: node problem-bank-cli.js status | costs | import-usage <ファイル> [メモ] | sample [件数] | backup [保存先] | restore <ファイル>\n" +
      "  品質確認: review [状態] | show <ID> | check <ID|all> | set-grade <ID> <学年> [理由] | approve <ID> [メモ] | needs-fix <ID> <理由> | retire <ID> <理由>\n" +
      "            reopen <ID> [理由] | edit <ID> <項目> <内容> <理由> | reclassify <ID> <単元名> <理由>");
    process.exitCode = 1;
  }
} catch (error) {
  console.error("エラー:", error.message);
  process.exitCode = 1;
} finally {
  bank.close();
}
