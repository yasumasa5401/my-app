// 今日の英語フレーズ（AIは使わず、ここに用意したデータから日替わりで選ぶ）。
// 同じ日には、どの英語ページでも同じフレーズになる。
(() => {
  const PHRASES = [
    { en: "How are you?", ja: "元気ですか？" },
    { en: "Let's have fun!", ja: "楽しく遊ぼう！" },
    { en: "Good morning!", ja: "おはよう！" },
    { en: "Nice to meet you.", ja: "はじめまして。" },
    { en: "Thank you very much.", ja: "どうもありがとう。" },
    { en: "You're welcome.", ja: "どういたしまして。" },
    { en: "See you tomorrow!", ja: "また明日ね！" },
    { en: "I like soccer.", ja: "わたしはサッカーが好きです。" },
    { en: "What's your name?", ja: "あなたの名前は何ですか？" },
    { en: "My name is Ken.", ja: "ぼくの名前はケンです。" },
    { en: "How old are you?", ja: "あなたは何歳ですか？" },
    { en: "I'm ten years old.", ja: "わたしは10歳です。" },
    { en: "Where are you from?", ja: "どこの出身ですか？" },
    { en: "I'm from Japan.", ja: "日本から来ました。" },
    { en: "What time is it?", ja: "今、何時ですか？" },
    { en: "It's sunny today.", ja: "今日は晴れです。" },
    { en: "I'm hungry.", ja: "おなかがすいた。" },
    { en: "Let's play together!", ja: "いっしょに遊ぼう！" },
    { en: "Can you help me?", ja: "手伝ってくれる？" },
    { en: "Of course!", ja: "もちろん！" },
    { en: "Good job!", ja: "よくできたね！" },
    { en: "Don't give up!", ja: "あきらめないで！" },
    { en: "I can do it!", ja: "わたしはできる！" },
    { en: "Excuse me.", ja: "すみません。" },
    { en: "I'm sorry.", ja: "ごめんなさい。" },
    { en: "That's OK.", ja: "だいじょうぶだよ。" },
    { en: "What do you like?", ja: "何が好きですか？" },
    { en: "I like cats.", ja: "わたしはネコが好きです。" },
    { en: "Do you have a pen?", ja: "ペンを持っていますか？" },
    { en: "Yes, I do.", ja: "はい、持っています。" },
    { en: "No, I don't.", ja: "いいえ、持っていません。" },
    { en: "Happy birthday!", ja: "お誕生日おめでとう！" },
    { en: "Have a nice day!", ja: "よい一日を！" },
    { en: "Let's go to school.", ja: "学校へ行こう。" },
    { en: "I want to play baseball.", ja: "野球がしたいです。" },
    { en: "What's this?", ja: "これは何ですか？" },
    { en: "It's an apple.", ja: "それはリンゴです。" },
    { en: "How much is it?", ja: "いくらですか？" },
    { en: "I'm good at swimming.", ja: "わたしは泳ぐのが得意です。" },
    { en: "Be careful!", ja: "気をつけて！" },
    { en: "Take it easy.", ja: "気楽にいこう。" },
    { en: "Let's try again!", ja: "もう一回やってみよう！" },
    { en: "I'm happy.", ja: "うれしいです。" },
    { en: "Good night!", ja: "おやすみなさい！" },
    { en: "Please say it again.", ja: "もう一度言ってください。" }
  ];
  // 端末の日付（年月日）から、毎日1つずつ順番に選ぶ。
  function today(date = new Date()) {
    const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2024, 0, 1)) / 86400000);
    return PHRASES[((day % PHRASES.length) + PHRASES.length) % PHRASES.length];
  }
  function speak(text, onError) {
    if (!("speechSynthesis" in window) || !window.SpeechSynthesisUtterance) { onError?.(); return false; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.87;
    const voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith("en") && /female|samantha|zira|jenny|aria/i.test(v.name));
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
    return true;
  }
  window.EnglishDailyPhrase = { list: PHRASES, today, speak };
})();
