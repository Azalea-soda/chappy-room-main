import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../../../preview/index.html", import.meta.url), "utf8");

function section(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, "Missing source marker: " + startMarker);
  assert.notEqual(end, -1, "Missing source marker: " + endMarker);
  return html.slice(start, end);
}

// Test the actual microphone setup block with a synthetic browser recognition object.
{
  const recognitionSetup = section("// 音声認識の準備", "function handleMicClick()");
  class SyntheticRecognition {
    constructor() { this.started = false; }
    start() { this.started = true; }
    stop() {}
    abort() {}
  }
  let shownText = "";
  let finished = 0;
  const context = {
    window: { SpeechRecognition: SyntheticRecognition },
    recognition: null,
    currentState: "processing",
    recognitionError: null,
    recognitionActive: false,
    responseStarted: false,
    sessionUserTexts: [],
    setButtonState() {},
    addUserBubble(value) { shownText = value; },
    finishRecognition() { finished += 1; },
    showRecognitionError() {},
    clearTimeout() {},
    setTimeout() { return 1; },
    alert(message) { throw new Error(message); },
    console,
  };
  vm.runInNewContext(recognitionSetup, context);
  assert.ok(context.recognition instanceof SyntheticRecognition);
  assert.equal(context.recognition.lang, "ja-JP");
  context.recognition.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: "こんにちは" } }],
  });
  assert.equal(Array.from(context.sessionUserTexts).join("|"), "こんにちは");
  assert.equal(shownText, "こんにちは");
  context.recognition.onend();
  assert.equal(finished, 1);
}

// Extract the real browser audio helpers and streaming playback pipeline from index.html.
const audioHelpers = [
  section("function createVoiceAudio(blob)", "function releaseVoiceAudio(audio)"),
  section("function releaseVoiceAudio(audio)", "async function requestPlanBVoiceAudio(text, signal)"),
  section("async function requestPlanBVoiceAudio(text, signal)", "// --- D1に保存したチャッピーの知識を読み込む ---"),
].join("\n");
const playbackPipeline = section("async function speakChappyStream(generation, timing = null)", "async function getChappyResponse(");

const requested = [];
const revoked = [];
const played = [];
class SyntheticAudio {
  constructor(source) {
    this.source = source;
    this.listeners = {};
    this.paused = false;
    this.readyState = 0;
    this.duration = 0.1;
    this.currentTime = 0;
  }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  removeAttribute(name) { if (name === "src") this.source = ""; }
  pause() { this.paused = true; }
  load() {}
  play() {
    played.push(this);
    queueMicrotask(() => {
      if (this.onplaying) this.onplaying();
      this.currentTime = this.duration;
      if (this.onended) this.onended();
    });
    return Promise.resolve();
  }
}

const context = {
  TOKEN_KEY: "chappy_device_token_dev",
  localStorage: { getItem(key) { return key === "chappy_device_token_dev" ? "synthetic-device-token" : null; } },
  window: { getPlanBWorkerUrl(path) { return "https://planb-isolated.invalid" + path; } },
  fetch: async (url, init) => {
    requested.push({ url, init });
    return {
      ok: true,
      headers: { get(name) { return name.toLowerCase() === "content-type" ? "audio/mpeg" : null; } },
      async blob() { return new Blob([new Uint8Array([0x49, 0x44, 0x33])], { type: "audio/mpeg" }); },
    };
  },
  voiceObjectUrls: new WeakMap(),
  Blob,
  AbortController,
  URL: {
    createObjectURL(blob) { assert.ok(blob.size > 0); return "blob:synthetic-chappy-audio"; },
    revokeObjectURL(url) { revoked.push(url); },
  },
  Audio: SyntheticAudio,
  performance: { now: () => 1000 },
  speechPipelineControls: new Map(),
  responseGeneration: 7,
  currentVoiceAbortController: null,
  currentAudio: null,
  prefetchedAudio: null,
  removeEmojis: value => value,
  console: { info() {}, log() {}, error() {} },
};
vm.createContext(context);
vm.runInContext(audioHelpers + "\n" + playbackPipeline, context);

const voiceResult = await vm.runInContext(
  'requestPlanBVoiceAudio("架空の読み上げテスト", new AbortController().signal)',
  context,
);
assert.ok(voiceResult.audio instanceof SyntheticAudio);
assert.equal(requested.length, 1);
assert.equal(requested[0].url, "https://planb-isolated.invalid/speak");
assert.equal(requested[0].init.method, "POST");
assert.equal(requested[0].init.headers.Authorization, "Bearer synthetic-device-token");
assert.equal(JSON.parse(requested[0].init.body).text, "架空の読み上げテスト");
context.releaseVoiceAudio(voiceResult.audio);
assert.deepEqual(revoked, ["blob:synthetic-chappy-audio"]);

// Run the actual stream pipeline; the synthetic Audio object immediately reports playback completion.
await vm.runInContext(
  '(async () => {' +
    'const run = speakChappyStream(7, { recognitionEndedAt: 900 });' +
    'const control = speechPipelineControls.get(7);' +
    'control.enqueue("テスト音声です。");' +
    'control.finishText();' +
    'await run;' +
  '})()',
  context,
);
assert.equal(played.length, 1, "The actual UI playback pipeline should call Audio.play()");
assert.equal(revoked.length, 2, "The playback pipeline should revoke its temporary audio URL");
assert.equal(context.currentAudio, null);

console.log("PASS: actual page microphone recognition wiring accepts synthetic Japanese input.");
console.log("PASS: actual Plan-B audio request and streaming playback pipeline use synthetic audio, play it, and revoke temporary object URLs.");
