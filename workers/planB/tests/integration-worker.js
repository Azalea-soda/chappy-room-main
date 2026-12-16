import application from "../worker.js";

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.hostname === "api.tts.quest") {
    const form = new URLSearchParams(init?.body || "");
    if (form.get("speaker") !== "3" || !form.get("text")) {
      return Response.json({ error: "Unexpected synthetic TTS request" }, { status: 400 });
    }
    return Response.json({
      success: true,
      speakerName: "ずんだもん ノーマル",
      mp3StreamingUrl: "https://audio.tts.quest/synthetic.mp3"
    });
  }
  if (url.hostname === "audio.tts.quest") {
    return new Response(new Uint8Array([73, 68, 51, 3, 0, 0, 0, 0]), {
      headers: { "Content-Type": "audio/mpeg" }
    });
  }
  if (url.hostname === "api.groq.com") {
    const payload = JSON.parse(init?.body || "{}");
    if (payload.model !== "openai/gpt-oss-120b") {
      return Response.json({ error: "Unexpected synthetic chat model" }, { status: 400 });
    }
    if (payload.stream === true) {
      const frames = [
        'data: {"choices":[{"delta":{"content":"これは架空の接続確認だよ"}}]}\n\n',
        "data: [DONE]\n\n"
      ].join("");
      return new Response(frames, {
        headers: { "Content-Type": "text/event-stream; charset=utf-8" }
      });
    }
    return Response.json({
      choices: [{ message: { content: "これは架空の接続確認だよ" } }]
    });
  }
  return nativeFetch(input, init);
};

export default {
  async fetch(request, env) {
    const integrationEnv = {
      ...env,
      CHAPPY_LOCAL_ONLY: "false",
      GROQ_API_KEY: "synthetic-integration-key",
      AI: {
        async run(model, options) {
          if (model !== "@cf/zai-org/glm-4.7-flash") {
            throw new Error("Unexpected synthetic extraction model");
          }
          if (!options?.messages?.some(message =>
            typeof message.content === "string" &&
            message.content.includes("架空の会話：青い花を見た")
          )) {
            throw new Error("Conversation was not passed to the extraction model");
          }
          return {
            response: JSON.stringify({
              items: [{
                domain: "mother",
                item_type: "new",
                category: "出来事・思い出",
                drawer_name: "架空の花",
                content_original: "架空の会話から抽出された花の記憶",
                target_record_id: null,
                reason: "架空の会話に明確に含まれているため"
              }]
            })
          };
        }
      }
    };
    return application.fetch(request, integrationEnv);
  }
};
