"use strict";

// Claude API の呼び出し回数を記録する（費用・処理速度の確認用）。
// どの画面の処理（URL）から呼んだか、成功・失敗、トークン数、かかった時間を1行ずつ残す。
// 写真・問題文・利用者の情報は記録しない。
const fs = require("node:fs");
const path = require("node:path");
const { AsyncLocalStorage } = require("node:async_hooks");

// onUsage：成功した呼び出しのトークン数を受け取る処理（問題データベースの費用記録など）。失敗しても学習機能は止めない。
module.exports = function trackApiUsage(app, anthropic, { onUsage } = {}) {
  const dir = process.env.MINNA_DATA_DIR || path.join(__dirname, ".minna-private");
  const file = process.env.API_USAGE_LOG || path.join(dir, "api-usage.log");
  const route = new AsyncLocalStorage();
  // これより後に登録した処理で、呼び出し元のURLを覚えておく。
  app.use((req, res, next) => route.run(req.path, next));

  const original = anthropic.messages.create.bind(anthropic.messages);
  anthropic.messages.create = (params, options) => {
    const started = Date.now();
    const entry = { at: new Date(started).toISOString(), route: route.getStore() || "other", model: params?.model || "" };
    const write = extra => {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        fs.appendFileSync(file, JSON.stringify({ ...entry, ms: Date.now() - started, ...extra }) + "\n", { mode: 0o600 });
      } catch { /* 記録できなくても学習機能は止めない */ }
    };
    const request = original(params, options);
    request.then(
      result => {
        const usage = result?.usage || {};
        write({ ok: true, input: usage.input_tokens || 0, output: usage.output_tokens || 0 });
        try {
          onUsage?.({ ...entry, input: usage.input_tokens || 0, output: usage.output_tokens || 0,
            cacheWrite: usage.cache_creation_input_tokens || 0, cacheRead: usage.cache_read_input_tokens || 0 });
        } catch { /* 費用を記録できなくても学習機能は止めない */ }
      },
      error => write({ ok: false, error: options?.signal?.aborted ? "aborted" : String(error?.status || error?.name || "error") })
    );
    return request;
  };

  // 集計：URLごとの呼び出し回数・成功・失敗・中止・トークン数（全期間と今日）。
  app.get("/api-usage", (req, res) => {
    let lines = [];
    try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { /* まだ記録なし */ }
    const today = new Date().toLocaleDateString("sv-SE");
    const sum = (rows) => {
      const byRoute = {};
      for (const row of rows) {
        const r = byRoute[row.route] ||= { calls: 0, ok: 0, failed: 0, aborted: 0, inputTokens: 0, outputTokens: 0 };
        r.calls++;
        if (row.ok) r.ok++; else if (row.error === "aborted") r.aborted++; else r.failed++;
        r.inputTokens += row.input || 0;
        r.outputTokens += row.output || 0;
      }
      return { calls: rows.length, byRoute };
    };
    const rows = lines.map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
    res.set("Cache-Control", "no-store").json({
      all: sum(rows),
      today: sum(rows.filter(row => new Date(row.at).toLocaleDateString("sv-SE") === today))
    });
  });
};
