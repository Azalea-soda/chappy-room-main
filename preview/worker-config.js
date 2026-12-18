// Chappy shared Worker connection settings.
// Keep empty until the actual Plan-B Worker URL has been deployed and verified.
// Never fall back to the retired TEST Worker.
window.CHAPPY_WORKER_URL = "";

window.getPlanBWorkerUrl = function (path) {
  const baseUrl = window.CHAPPY_WORKER_URL;
  if (!baseUrl) {
    throw new Error('Plan-B Workerの接続先がまだ設定されていません');
  }
  return baseUrl.replace(/\/+$/, '') + path;
};
