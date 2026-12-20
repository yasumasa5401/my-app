"use strict";
// 数字変更による自動出題（フェーズ2-3a）：承認済みの問題をもとにしたテンプレートで、数字だけを変えた問題を作る。
// ・AIは使わない。データベースに保存した式やプログラムは実行しない（生成処理はこのファイルに書いた12種類だけ）。
// ・数字を決めてから、答え・別解・選択肢・解説の式・図の座標をすべてその数字から計算する（文字の置き換えではない）。
// ・場面や言葉は元の問題と同じに固定し、変えるのは数字だけ。
// ・できた問題は template-check.js（このファイルとは別に書いた検証処理）ですべて確かめる。ここでは検証しない。
// ・生成処理を変えると、種類ごとの「生成処理の指紋」（fingerprint）が変わる。指紋が承認時と違うテンプレートは使わず、再承認が必要。
//   内容を意図して変えたときは、種類ごとの version も上げる。
const { createHash } = require("node:crypto");

// すべてのテンプレートに共通する上限（基本レベル）：辺は2〜12m、面積は100m²以下、割り算は九九の範囲。
const LIMITS = { side: [2, 12], area: 100, kuku: [2, 9] };

const range = ([lo, hi]) => { const out = []; for (let i = lo; i <= hi; i++) out.push(i); return out; };
// テンプレートごとの範囲を、共通の上限の中に収める。
const within = (r, limit) => [Math.max(r[0], limit[0]), Math.min(r[1], limit[1])];
const sq = n => n * n;
const distinct = values => new Set(values).size === values.length;
// 数字の順番を入れ替えただけの組（6×9と9×6）は同じものとして扱う。
const pairKey = (a, b) => a < b ? `${a}x${b}` : `${b}x${a}`;
const mulKey = (a, b) => "mul:" + pairKey(a, b);
// 11m・12mを使う長方形は、もう一方の辺を5m以下にする（2桁×1桁の計算を基礎レベルの重さにとどめる）。
const bigSideOk = (a, b) => Math.max(a, b) <= 10 || Math.min(a, b) <= 5;
const pairs = (sides, keep) => { const out = []; for (const a of sides) for (const b of sides) if (keep(a, b)) out.push([a, b]); return out; };

// 選択肢の順番：数字の組から決まる並べ替え（同じ問題は毎回同じ順番になり、再現できる。正解の位置は問題ごとに変わる）。
function permute(items, seedText) {
  let h = 2166136261;
  for (const ch of seedText) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// 長方形の図：縦横の比を数字の比と同じにし、描画範囲（横360×縦280のうち、xは25〜335、yは25〜245）に収める。
// 長方形は x 70〜310、y 55〜235 の中に置き、上の辺の上によこの長さ、左の辺の左にたての長さを書く。
function rectDiagram(tate, yoko) {
  const scale = Math.min(240 / yoko, 180 / tate);
  const w = Math.round(yoko * scale), h = Math.round(tate * scale);
  const left = Math.round(190 - w / 2), top = Math.round(145 - h / 2);
  const right = left + w, bottom = top + h;
  return {
    description: `たて${tate}m、よこ${yoko}mの長方形。上の辺に${yoko}m、左の辺に${tate}mと書いてある。`,
    lines: [
      { x1: left, y1: top, x2: right, y2: top, dashed: false },
      { x1: right, y1: top, x2: right, y2: bottom, dashed: false },
      { x1: right, y1: bottom, x2: left, y2: bottom, dashed: false },
      { x1: left, y1: bottom, x2: left, y2: top, dashed: false }
    ],
    circles: [],
    labels: [
      { x: left + Math.round(w / 2), y: top - 15, text: `${yoko}m` },
      { x: left - 35, y: top + Math.round(h / 2) + 5, text: `${tate}m` }
    ]
  };
}

// 別解：画面は答えを NFKC・空白除去・小文字でそろえて比べるので、「m²」「㎡」「m2」「3 m」は正解と同じ答えになる。
// 正解と同じになる別解は入れず、書き方が違う「平方メートル」「メートル」「こ・個」だけを別解にする。
const areaAccepted = A => [`${A}平方メートル`];

// 12種類のテンプレート。source は場面と言葉の元にした承認済みの問題、related は同じ種類の計算をしている承認済みの問題。
// category は学習内容（出題の偏りを防ぐときに使う）。answerKind は答えの種類（area：m²、length：m、count：個数、choice：選択肢）。
const FAMILIES = {
  A: {
    version: 2, title: "正方形の面積（文字で答える）", category: "正方形の面積", format: "text", answerKind: "area",
    source: "pb_5fcdaf1ca1e995de325e2ee0", related: ["pb_869a37002c47f27b0a09d00a", "pb_8894e8932cfb2cab9dec04d1", "pb_865eb407a5ad64829a18132c"],
    defaults: { side: [2, 10] },
    domain: r => range(within(r.side, LIMITS.side)).filter(a => sq(a) <= LIMITS.area).map(a => ({ a })),
    key: p => `${p.a}`,
    calcKeys: p => [mulKey(p.a, p.a)],
    build: ({ a }) => {
      const A = a * a;
      return {
        problem: `1辺が${a}mの正方形の花だんがあります。この花だんの面積は何m²ですか。m²をつけて答えましょう。`,
        choices: [], answer: `${A}m²`, acceptedAnswers: areaAccepted(A),
        explanation: `正方形の面積は1辺×1辺です。${a}×${a}=${A}なので、${A}m²です。たしかめ：${A}÷${a}=${a}で、1辺の長さになります。`
      };
    }
  },
  B: {
    version: 2, title: "正方形の面積（三択）", category: "正方形の面積", format: "choice", answerKind: "choice",
    source: "pb_df4e8daef2e2b2c0af41f74b", related: [],
    defaults: { side: [2, 10] },
    // 誤答は「1辺×2」と「1辺×4」。同じ数になる1辺（2mと4m）は選択肢が重なるので作らない。
    domain: r => range(within(r.side, LIMITS.side)).filter(a => sq(a) <= LIMITS.area && distinct([sq(a), 2 * a, 4 * a])).map(a => ({ a })),
    key: p => `${p.a}`,
    calcKeys: p => [mulKey(p.a, p.a)],
    build: ({ a }) => {
      const A = a * a;
      return {
        problem: `1辺が${a}mの正方形の面積はどれですか。`,
        choices: permute([`${A}m²`, `${2 * a}m²`, `${4 * a}m²`], `B:${a}`), answer: `${A}m²`, acceptedAnswers: [],
        explanation: `正方形の面積は、1辺×1辺で求めます。${a}×${a}=${A}なので、${A}m²です。${4 * a}は${a}×4で、まわりの長さです。${2 * a}は${a}×2で、1辺の長さを2倍しただけの数です。どちらも面積ではありません。`
      };
    }
  },
  C: {
    version: 2, title: "長方形の面積（三択）", category: "長方形の面積", format: "choice", answerKind: "choice",
    source: "pb_17d581f0cadda80d395ff221", related: ["pb_2f9b75da38f451878c481805"],
    defaults: { side: [2, 12] },
    // 誤答は「まわりの長さ（(たて+よこ)×2）」と「たて+よこ」。面積と同じ数になる組（3m×6mなど）は作らない。正方形は作らない。
    domain: r => pairs(range(within(r.side, LIMITS.side)), (t, y) => t !== y && t * y <= LIMITS.area && bigSideOk(t, y) && distinct([t * y, 2 * (t + y), t + y]))
      .map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y, P = 2 * (t + y), S = t + y;
      return {
        problem: `たて${t}m、よこ${y}mの長方形の面積はどれですか。`,
        choices: permute([`${A}m²`, `${P}m²`, `${S}m²`], `C:${t}x${y}`), answer: `${A}m²`, acceptedAnswers: [],
        explanation: `面積はたて×よこで求めます。${t}×${y}=${A}なので、${A}m²です。${P}は(${t}+${y})×2で、まわりの長さです。${S}は${t}+${y}で、たてとよこをたしただけの数です。どちらも面積ではありません。`
      };
    }
  },
  D: {
    version: 2, title: "長方形の面積（図つき・文字で答える）", category: "図つきの面積", format: "text", answerKind: "area",
    source: "pb_abcddd15ddcad13bc51d0a92", related: ["pb_a27fcb9bab60897fb67731a1", "pb_5284fc14f02a2d8617068eb3"],
    defaults: { side: [2, 12], maxRatio: 4 },
    // 図は横長（たて＜よこ）。長い辺が短い辺の4倍以下（図が細くなりすぎないように）。
    domain: r => pairs(range(within(r.side, LIMITS.side)), (t, y) => t < y && t * y <= LIMITS.area && bigSideOk(t, y) && y / t <= Math.min(r.maxRatio, 4))
      .map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y;
      return {
        problem: `図は、たて${t}m、よこ${y}mの長方形の花だんです。この花だんの面積は何m²ですか。m²をつけて答えましょう。`,
        choices: [], answer: `${A}m²`, acceptedAnswers: areaAccepted(A),
        explanation: `長方形の面積はたて×よこです。${t}×${y}=${A}なので、${A}m²です。たしかめ：${A}÷${y}=${t}で、たての長さになります。`,
        diagram: rectDiagram(t, y)
      };
    }
  },
  E: {
    version: 1, title: "面積を求める式（三択）", category: "面積の式", format: "choice", answerKind: "choice",
    source: "pb_46ae574ed32b190f74b3605d", related: [],
    defaults: { side: [2, 9] },
    // 誤答の式「たて+よこ」「(たて+よこ)×2」が面積と同じ数になる組（3m×6mなど）は、正解が2つになるので作らない。
    domain: r => pairs(range(within(r.side, LIMITS.kuku)), (t, y) => t !== y && distinct([t * y, t + y, 2 * (t + y)]))
      .map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y;
      return {
        problem: `たて${t}m、よこ${y}mの長方形の面積を求める式はどれですか。`,
        choices: permute([`${t}×${y}`, `${t}+${y}`, `(${t}+${y})×2`], `E:${t}x${y}`), answer: `${t}×${y}`, acceptedAnswers: [],
        explanation: `長方形の面積はたて×よこなので、${t}×${y}=${A}(m²)です。${t}+${y}はたてとよこをたした数、(${t}+${y})×2はまわりの長さを求める式です。`
      };
    }
  },
  F: {
    version: 2, title: "タイルの数から面積を求める", category: "しきつめ", format: "text", answerKind: "area",
    source: "pb_3ab7442dd0832da98bd6feac", related: ["pb_abb7eb99740b4144a8cab964"],
    defaults: { side: [2, 9], maxArea: 60 },
    domain: r => pairs(range(within(r.side, LIMITS.kuku)), (t, y) => t * y <= Math.min(r.maxArea, LIMITS.area)).map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y;
      return {
        problem: `1辺が1mの正方形のタイルを、たてに${t}まい、よこに${y}まい、すきまなくならべました。ならべたタイル全体の面積は何m²ですか。m²をつけて答えましょう。`,
        choices: [], answer: `${A}m²`, acceptedAnswers: areaAccepted(A),
        explanation: `1まいの面積は1m²です。まい数は${t}×${y}=${A}(まい)なので、面積は${A}m²です。`
      };
    }
  },
  G: {
    version: 2, title: "しきつめた正方形の数", category: "しきつめ", format: "text", answerKind: "count",
    source: "pb_d1611aecb16e02526fa51823", related: [],
    defaults: { side: [2, 9], maxArea: 60 },
    // 問題文が「長方形のゆか」なので、たてとよこが同じ長さ（正方形）の組は作らない。
    domain: r => pairs(range(within(r.side, LIMITS.kuku)), (t, y) => t !== y && t * y <= Math.min(r.maxArea, LIMITS.area)).map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const n = t * y;
      return {
        problem: `たて${t}m、よこ${y}mの長方形のゆかに、1辺が1mの正方形をすきまなくならべます。正方形は何こならびますか。数だけで答えましょう。`,
        choices: [], answer: `${n}`, acceptedAnswers: [`${n}こ`, `${n}個`],
        explanation: `たてに${t}こ、よこに${y}こならぶので、${t}×${y}=${n}こです。1辺が1mの正方形1こ分が1m²なので、ゆかの面積は${n}m²です。`
      };
    }
  },
  H: {
    version: 2, title: "長方形と正方形の広さくらべ", category: "面積の比較", format: "choice", answerKind: "choice",
    source: "pb_eebdc1e38ddacef62ced538b", related: ["pb_92e009c168d74ebc9ebde955"],
    defaults: { side: [2, 12], square: [2, 10], diff: [0, 3] },
    // 面積の差は0〜3m²（計算しないと分からない近さ）。差が0のときは「同じ広さ」が正解になる。
    domain: r => {
      const out = [];
      for (const [t, y] of pairs(range(within(r.side, LIMITS.side)), (t, y) => t < y && t * y <= LIMITS.area && bigSideOk(t, y)))
        for (const s of range(within(r.square, LIMITS.side))) {
          const d = Math.abs(t * y - s * s);
          if (s * s <= LIMITS.area && d >= Math.max(0, r.diff[0]) && d <= r.diff[1]) out.push({ t, y, s });
        }
      return out;
    },
    key: p => `${pairKey(p.t, p.y)}|${p.s}`,
    calcKeys: p => [mulKey(p.t, p.y), mulKey(p.s, p.s)],
    build: ({ t, y, s }) => {
      const R = t * y, Q = s * s;
      const winner = R > Q ? "長方形の花だん" : R < Q ? "正方形の花だん" : "同じ広さ";
      const last = R === Q ? `どちらも${R}m²なので、同じ広さです。` : `${Math.max(R, Q)}m²のほうが広いので、${winner}です。`;
      return {
        problem: `たて${t}m、よこ${y}mの長方形の花だんと、1辺が${s}mの正方形の花だんがあります。どちらが広いですか。`,
        // 正解の位置が答えの種類で決まらないよう、選択肢の順番は数字の組から決める。
        choices: permute(["長方形の花だん", "正方形の花だん", "同じ広さ"], `H:${t}x${y}|${s}`), answer: winner, acceptedAnswers: [],
        explanation: `長方形の花だんは${t}×${y}=${R}(m²)、正方形の花だんは${s}×${s}=${Q}(m²)です。${last}`
      };
    }
  },
  I: {
    version: 2, title: "3つの図形でいちばん広いもの", category: "面積の比較", format: "choice", answerKind: "choice",
    source: "pb_7d934b3662db248e96ca3437", related: [],
    defaults: { side: [2, 12], square: [2, 10], spread: 4 },
    // 正方形1つと長方形2つ。3つの面積はすべて違い、いちばん大きいものと小さいものの差は4m²以内。
    domain: r => {
      const rects = pairs(range(within(r.side, LIMITS.side)), (a, b) => a < b && a * b <= LIMITS.area && bigSideOk(a, b));
      const out = [];
      for (const s of range(within(r.square, LIMITS.side))) {
        if (s * s > LIMITS.area) continue;
        for (const [a, b] of rects) for (const [c, d] of rects) {
          const areas = [s * s, a * b, c * d];
          // 2つの長方形は面積の大きい順に並べる（同じ組の並べ替えを作らない）。
          if (!(a * b > c * d) || !distinct(areas)) continue;
          if (Math.max(...areas) - Math.min(...areas) <= r.spread) out.push({ s, a, b, c, d });
        }
      }
      return out;
    },
    key: p => `${p.s}|${pairKey(p.a, p.b)}|${pairKey(p.c, p.d)}`,
    calcKeys: p => [mulKey(p.s, p.s), mulKey(p.a, p.b), mulKey(p.c, p.d)],
    build: ({ s, a, b, c, d }) => {
      const Q = s * s, R1 = a * b, R2 = c * d;
      const square = `1辺が${s}mの正方形`, rect1 = `たて${a}m、よこ${b}mの長方形`, rect2 = `たて${c}m、よこ${d}mの長方形`;
      const max = Math.max(Q, R1, R2);
      const answer = max === Q ? square : max === R1 ? rect1 : rect2;
      return {
        problem: "次の3つの図形のうち、面積がいちばん広いものはどれですか。",
        choices: permute([square, rect1, rect2], `I:${s}|${a}x${b}|${c}x${d}`), answer, acceptedAnswers: [],
        explanation: `それぞれの面積を求めます。${square}は${s}×${s}=${Q}(m²)、${rect1}は${a}×${b}=${R1}(m²)、${rect2}は${c}×${d}=${R2}(m²)です。${max}m²がいちばん大きいので、${answer}です。`
      };
    }
  },
  J: {
    version: 2, title: "2つの長方形の面積の合計", category: "面積の合計", format: "text", answerKind: "area",
    source: "pb_da4cbe50198e29fae8b5a80c", related: [],
    defaults: { side: [2, 9], each: 30, total: 60 },
    // 九九の範囲の長方形2つ（たて＜よこ）。それぞれ30m²以下、合計60m²以下。同じ長方形2つは作らない。
    domain: r => {
      const rects = pairs(range(within(r.side, LIMITS.kuku)), (a, b) => a < b && a * b <= r.each);
      const out = [];
      for (const [a, b] of rects) for (const [c, d] of rects)
        if ((a !== c || b !== d) && a * b + c * d <= Math.min(r.total, LIMITS.area)) out.push({ a, b, c, d });
      return out;
    },
    // 2つの花だんの順番を入れ替えただけの問題は同じものとして扱う。
    key: p => [pairKey(p.a, p.b), pairKey(p.c, p.d)].sort().join("+"),
    calcKeys: p => [mulKey(p.a, p.b), mulKey(p.c, p.d)],
    build: ({ a, b, c, d }) => {
      const R1 = a * b, R2 = c * d, T = R1 + R2;
      return {
        problem: `たて${a}m、よこ${b}mの長方形の花だんと、たて${c}m、よこ${d}mの長方形の花だんがあります。2つの花だんの面積をあわせると何m²ですか。m²をつけて答えましょう。`,
        choices: [], answer: `${T}m²`, acceptedAnswers: areaAccepted(T),
        explanation: `1つ目は${a}×${b}=${R1}(m²)、2つ目は${c}×${d}=${R2}(m²)です。あわせると${R1}+${R2}=${T}(m²)です。`
      };
    }
  },
  K: {
    version: 2, title: "面積とたての長さから、よこの長さを求める", category: "逆算", format: "text", answerKind: "length",
    source: "pb_fb585af7c05d8d00ea59791c", related: [],
    defaults: { side: [2, 9] },
    // 九九の範囲で割り切れる組だけ（面積＝たて×よこから作るので必ず割り切れる）。正方形は作らない。
    domain: r => pairs(range(within(r.side, LIMITS.kuku)), (t, y) => t !== y).map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y;
      return {
        problem: `面積が${A}m²で、たてが${t}mの長方形の花だんがあります。よこの長さは何mですか。mをつけて答えましょう。`,
        choices: [], answer: `${y}m`, acceptedAnswers: [`${y}メートル`],
        explanation: `面積=たて×よこなので、よこ=面積÷たてです。${A}÷${t}=${y}なので、${y}mです。確かめると${t}×${y}=${A}です。`
      };
    }
  },
  L: {
    version: 1, title: "面積とたての長さから、よこの長さを選ぶ", category: "逆算", format: "choice", answerKind: "choice",
    source: "pb_2134fee4f7ae667c0dee130a", related: [],
    defaults: { side: [2, 9] },
    // 誤答は「答え−1」と「面積−たて」。選択肢が重なる組は作らない。
    domain: r => pairs(range(within(r.side, LIMITS.kuku)), (t, y) => t !== y && y - 1 >= 1 && distinct([y, y - 1, t * y - t]))
      .map(([t, y]) => ({ t, y })),
    key: p => pairKey(p.t, p.y),
    calcKeys: p => [mulKey(p.t, p.y)],
    build: ({ t, y }) => {
      const A = t * y;
      return {
        problem: `面積が${A}m²で、たてが${t}mの長方形の畑があります。よこの長さはどれですか。`,
        choices: permute([`${y - 1}m`, `${y}m`, `${A - t}m`], `L:${t}x${y}`), answer: `${y}m`, acceptedAnswers: [],
        explanation: `よこ=面積÷たてなので、${A}÷${t}=${y}(m)です。確かめると${t}×${y}=${A}です。`
      };
    }
  }
};

// テンプレートにしない問題（数字を変えても別の問題にならない基本知識の問題）。将来、復習として適切な頻度で出す。
const NOT_TEMPLATED = [
  { id: "pb_dd157c2c5b32382524192d59", reason: "1m²の読み方（基本知識）" },
  { id: "pb_9db3076b5df26a600a4a1a3e", reason: "単位にする正方形の1辺（基本知識）" },
  { id: "pb_de11eb096edbc1c747244356", reason: "1m²を単位にするのにふさわしい広さ（基本知識）" },
  { id: "pb_84b888dd62e8eedc00b511a5", reason: "面積の単位を選ぶ（基本知識）" }
];

// 生成処理の指紋：種類ごとの生成処理・範囲・共通の部品のプログラムから計算する。どれかを変えると指紋が変わる。
const SHARED_SOURCE = [JSON.stringify(LIMITS), range, within, sq, distinct, pairKey, mulKey, bigSideOk, pairs, permute, rectDiagram, areaAccepted, placeAnswer, generate].map(String).join("\n");
function fingerprint(family) {
  const f = FAMILIES[family];
  if (!f) throw new Error("unknown template family");
  const own = [family, f.version, f.format, f.answerKind, f.category, JSON.stringify(f.defaults), f.domain, f.key, f.calcKeys, f.build].map(String).join("\n");
  // 改行コード（CRLF／LF）の違いでは変わらないようにそろえる。
  return createHash("sha256").update((own + "\n" + SHARED_SOURCE).replace(/\r\n/g, "\n")).digest("hex").slice(0, 16);
}

// 生成条件（データベースに保存するテンプレートの設定）の指紋。キーの順番に左右されないように並べてから計算する。
function specFingerprint(spec) {
  const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;
  return createHash("sha256").update(JSON.stringify(sortKeys(typeof spec === "string" ? JSON.parse(spec) : spec))).digest("hex").slice(0, 16);
}

// テンプレートの設定（データベースに保存する内容）：種類・数字の範囲・1回の出題で同じテンプレートから出す最大数。
const MAX_PER_SET = 2;
const defaultSpec = family => ({ family, ranges: JSON.parse(JSON.stringify(FAMILIES[family].defaults)), maxPerSet: MAX_PER_SET });

// テンプレートの設定から、作れる数字の組をすべて並べる（数字の組だけで、問題は作らない）。
function candidates(spec) {
  const f = FAMILIES[spec.family];
  if (!f) throw new Error("unknown template family");
  const ranges = { ...f.defaults, ...(spec.ranges || {}) };
  return f.domain(ranges).map(params => ({ params, key: f.key(params), calcKeys: f.calcKeys(params) }));
}

// 三択の正解の位置：同じテンプレートの問題を並べた順に、1番目・2番目・3番目へ順番に割り当てる（種類ごとに位置が均等になる）。
// 正解以外の選択肢の順番は、各種類の生成処理が決めた順番のまま。
function placeAnswer(body, position) {
  if (!body.choices.length) return body;
  const others = body.choices.filter(c => c !== body.answer);
  const choices = [...others];
  choices.splice(Math.min(position, others.length), 0, body.answer);
  return { ...body, choices };
}

// 数字の組から1問を作る。数字が範囲外なら作らない。
function generate(spec, params) {
  const f = FAMILIES[spec.family];
  if (!f) throw new Error("unknown template family");
  const key = f.key(params);
  const all = candidates(spec);
  if (!all.some(c => c.key === key && JSON.stringify(c.params) === JSON.stringify(params))) throw new Error("params are outside this template");
  const order = [...new Set(all.map(c => c.key))].indexOf(key);
  return { family: spec.family, format: f.format, answerKind: f.answerKind, category: f.category, params, key, calcKeys: f.calcKeys(params),
    body: placeAnswer(f.build(params), order % 3) };
}

// 数字の順番の入れ替えなどで同じになる組をまとめる（同じ key は1つと数える）。
function uniqueCandidates(spec) {
  const seen = new Map();
  for (const c of candidates(spec)) if (!seen.has(c.key)) seen.set(c.key, c);
  return [...seen.values()];
}

module.exports = { LIMITS, FAMILIES, NOT_TEMPLATED, MAX_PER_SET, fingerprint, specFingerprint, defaultSpec, candidates, uniqueCandidates, generate, permute };
