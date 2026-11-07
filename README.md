"use strict";

const path = require("node:path");
const express = require("express");
const maxBytes = 16000 * 2 * 8;

function feedback(result, sdk) {
  if (result.reason !== sdk.ResultReason.RecognizedSpeech) {
    return { praise: false, tip: "聞き取れなかったよ。もう一度言ってみよう。" };
  }
  const payload = JSON.parse(result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult));
  const words = (payload.NBest?.[0]?.Words ?? [])
    .filter(word => Number.isFinite(word.PronunciationAssessment?.AccuracyScore));
  const praise = words.some(word => word.PronunciationAssessment.AccuracyScore >= 80);
  const target = words.find(word => word.PronunciationAssessment.AccuracyScore < 70 &&
    /^[a-z][a-z'-]{0,23}$/i.test(word.Word));
  return {
    praise,
    tip: target ? `「${target.Word}」をゆっくり言ってみよう。` :
      praise ? "" : "一語ずつ、ゆっくり言ってみよう。"
  };
}

function assess(buffer, sdk) {
  const speech = sdk.SpeechConfig.fromSubscription(process.env.AZURE_SPEECH_KEY, process.env.AZURE_SPEECH_REGION);
  speech.speechRecognitionLanguage = "en-US";
  speech.outputFormat = sdk.OutputFormat.Detailed;
  const stream = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
  const recognizer = new sdk.SpeechRecognizer(speech, sdk.AudioConfig.fromStreamInput(stream));
  const config = new sdk.PronunciationAssessmentConfig("", sdk.PronunciationAssessmentGradingSystem.HundredMark,
    sdk.PronunciationAssessmentGranularity.Word, false);
  config.applyTo(recognizer);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject, new Error("speech timeout")), 15000);
    function done(callback, value) {
      clearTimeout(timer);
      try { recognizer.close(); } catch {}
      callback(value);
    }
    try {
      recognizer.recognizeOnceAsync(result => {
        if (result.reason === sdk.ResultReason.Canceled) {
          done(reject, new Error("speech canceled"));
          return;
        }
        try { done(resolve, feedback(result, sdk)); }
        catch (error) { done(reject, error); }
      }, error => done(reject, error));
      stream.write(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    } catch (error) {
      done(reject, error);
    } finally {
      stream.close();
    }
  });
}

module.exports = function mountEnglishPractice(app) {
  app.use("/english-assets", express.static(path.join(__dirname, "english-assets")));
  const raw = express.raw({ type: "application/octet-stream", limit: maxBytes });
  const formatDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" });
  const limit = Number(process.env.ENGLISH_PRACTICE_DAILY_LIMIT ?? 10);
  let day, calls = 0, running = 0;
  function configured() {
    return Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION &&
      Number.isSafeInteger(limit) && limit > 0);
  }
  app.get("/api/english-pronunciation", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.sendStatus(503);
    try { require.resolve("microsoft-cognitiveservices-speech-sdk"); }
    catch { return res.sendStatus(503); }
    res.sendStatus(204);
  });
  app.post("/api/english-pronunciation", (req, res) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    if (origin && origin !== req.protocol + "://" + req.get("host")) {
      return res.status(403).json({ message: "この画面から発音チェックを開いてね。" });
    }
    if (!configured()) {
      return res.status(503).json({ message: "AIの発音チェックは未設定です。" });
    }
    raw(req, res, async error => {
      if (error || !Buffer.isBuffer(req.body) || req.body.length < 3200 || req.body.length % 2 !== 0) {
        return res.status(error?.status === 413 ? 413 : 400).json({ message: "一行を短く話してみよう。" });
      }
      const today = formatDate.format(Date.now());
      if (day !== today) { day = today; calls = 0; }
      if (calls >= limit || running >= 2) {
        return res.status(429).json({ message: calls >= limit
          ? "今日のAI発音チェックはおしまい。声の線を見ながら練習できるよ。"
          : "ほかの発音をチェック中だよ。少し待ってね。" });
      }
      let sdk;
      try { sdk = require("microsoft-cognitiveservices-speech-sdk"); }
      catch { return res.status(503).json({ message: "発音チェックの接続がまだ設定されていません。" }); }
      calls++;
      running++;
      try { res.json(await assess(req.body, sdk)); }
      catch { res.status(502).json({ message: "発音を確認できませんでした。もう一度試してね。" }); }
      finally { running--; }
    });
  });
};
