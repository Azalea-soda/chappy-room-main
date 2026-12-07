# GitHub整理・記録体系の初回棚卸し

## 0. ユーザー確認済み：完成初回盤の正式URL（2026-12-07）

お姉さんが最終的に完成とした初回盤チャッピーアプリの利用URLは以下。今後の案内・README・バージョンアップ計画では、このURLを正として扱う。

- 初回盤チャッピーアプリ（GitHub Pages）：https://azalea-soda.github.io/chappy-room-main/
- 端末登録ページ（Cloudflare Pages）：https://chappy-memory-admin.pages.dev/setup.html
- 管理画面（GitHub Pages）：https://azalea-soda.github.io/chappy-room-main/admin.html

注意：
- 端末登録ページの正式URLは `chappy-memory-admin.pages.dev`。過去記録にある `chappy-memory-admin-test.pages.dev` やランダムなプレビューURLに置き換えない。
- ここに記したのはユーザーが確認した利用URL。各URLの現在の稼働状態や接続先Worker/D1を、この追記だけで再検証したことにはしない。
- 初回盤は完成版として扱い、今後の機能追加・改修は初回盤を保全したうえで、別バージョンとして計画・検証する。


- 確認日：2026-12-07（JST）
- 対象リポジトリ：`Azalea-soda/chappy-room-main`
- 対象ブランチ：`memory-admin-v1`
- 目的：既存ファイルの役割を整理し、今後の開発・運用・バージョンアップを次の担当者へ確実に引き継ぐ
- この記録は初回棚卸し。削除・移動・コード変更・デプロイは行っていない。

## 1. 初回確認で分かったこと

1. ルート直下にMarkdownの記録が多数あり、日々の引き継ぎ、調査記録、常設記録、説明書保全資料が混在している。
2. 全体進捗の正本とされる `CHAPPY_APP_COMPLETION_PROGRESS.md` は約2,194行あり、11月時点の計画と12月の最新記録が同居している。古い計画を現状と誤認しないよう、現状サマリーと履歴を分離する必要がある。
3. 「4秒の壁」は専用台帳 `CHAPPY_AUDIO_4SECOND_INVESTIGATION.md` があり、全体進捗シートと役割を分けられている。
4. CloudflareのObservability料金・利用状況は `IMPORTANT_CLOUDFLARE_OBSERVABILITY.md` に常設記録があり、12月5日の日次引き継ぎも別ファイルにある。
5. 取扱説明書関係は複数の引き継ぎ・回収資料に分かれている。完成PDFと未完成素材・回収索引を混同しない整理が必要。
6. 今後のアプリのバージョンアップ計画をまとめた専用の常設文書は、今回確認したルート一覧には見当たらない。
7. ルート直下に `README.md` は見当たらず、新しい担当者が最初に読む短い案内ページがない。
8. ルートには `index.html`、`setup.html`、`worker.js`、`wrangler.toml`、画像素材、初期JSON、`preview/`、`migrations/` がある。公開画面・開発用画面・Worker・D1設定を一緒くたに移動しないこと。
9. 今回の一覧確認は `memory-admin-v1` ブランチのみ。既定ブランチやCloudflare上の実環境が同じ内容とは断定しない。

## 2. 現在の記録ファイル棚卸し

### A. 継続利用する常設記録（移動・削除しない候補）

- `CHAPPY_APP_COMPLETION_PROGRESS.md` — 開発全体の進捗・重要保留・環境情報・ファイル台帳。今後は現状サマリーを先頭に置き、詳細な過去履歴を別記録へ整理する案。
- `CHAPPY_AUDIO_4SECOND_INVESTIGATION.md` — 音声遅延の専用調査台帳。
- `IMPORTANT_CLOUDFLARE_OBSERVABILITY.md` — Cloudflare料金・Observabilityの常設重要記録。
- `MEMORY_SYSTEM_PLAN.md` — 記憶システムの設計・API・安全境界。実装現状との照合が必要。

### B. 日々の引き継ぎ・作業記録（履歴として保管する候補）

- `HANDOFF_NEXT_SESSION_2026-11-20.md`
- `SESSION_PROGRESS_2026-11-20.md`
- `SESSION_PROGRESS_2026-11-20_AUDIO_MEMORY_FLOW.md`
- `SESSION_HANDOFF_2026-11-22_NEXT.md`
- `SESSION_HANDOFF_2026-11-22_DEVICE_ENROLLMENT.md`
- `SESSION_PROGRESS_2026-11-22_DEVICE_TOKEN_MIGRATION.md`
- `SESSION_PROGRESS_2026-11-22_ENVIRONMENT_CHECK.md`
- `HANDOFF_2026-11-24_NEXT_SESSION.md`
- `SESSION_PROGRESS_2026-11-24_DRAWER_DESIGN.md`
- `NEXT_HANDOFF_2026-11-25.md`
- `HANDOFF_2026-11-27.md`
- `HANDOFF_2026-11-30_FINAL_DAY.md`
- `HANDOFF_2026-12-01_NEXT.md`
- `SESSION_PROGRESS_2026-12-01_VOICE_LATENCY.md`
- `HANDOFF_2026-12-02_NEXT.md`
- `HANDOFF_2026-12-02_MANUAL_PRESERVATION.md`
- `HANDOFF_MANUAL_PDF_2026-12-02.md`
- `HANDOFF_2026-12-03_NEXT.md`
- `SESSION_HANDOFF_2026-12-04.md`
- `SESSION_HANDOFF_2026-12-05_CLOUDFLARE_USAGE_CHECK.md`

これらは削除候補ではなく、日付順の履歴保管候補。内容が他の常設記録に統合済みでも、証拠・判断経緯として必要なものは残す。

### C. テーマ別の調査・設計記録（役割を確認して保管する候補）

- `CLOUDFLARE_WORKERS_AI_NEURONS_TEST_LOG_2026-11-19.md`
- `D1_READONLY_CHECK.md`
- `DEADLINE_2026-11-30_TRIAL_RELEASE.md`
- `DIFF_INVESTIGATION_LOG_2026-11-18.md`
- `MEMORY_EXTRACTION_TEST_RESULTS_2026-11-19.md`
- `TEST_WORKER_DEPLOY_TRIGGER.md`

### D. 取扱説明書の保全・回収資料（完成版と混同しない）

- `HANDOFF_2026-12-02_MANUAL_PRESERVATION.md`
- `HANDOFF_MANUAL_PDF_2026-12-02.md`
- `MANUAL_RECOVERY_INDEX_2026-12-02.md`

説明書の正式PDFが完成・確定したかは、この一覧だけでは確認できない。未完成素材や回収用索引を正式版として案内しない。

## 3. アプリ本体・設定・素材（移動・削除しない）

### ルート直下で確認したもの

- `index.html`
- `setup.html`
- `worker.js`
- `wrangler.toml`
- `profile.json`
- `memory.json`
- `bg-winter.png`
- `cat-default.png`
- `hanamaru.png`
- `mic-bk.png`
- `mic-icon.png`

### サブフォルダ

- `.github/workflows/pages-deploy.yml`
- `.github/workflows/worker-syntax.yml`
- `migrations/0001_admin_sessions.sql`
- `migrations/0002_device_tokens.sql`
- `migrations/0003_memory_candidates.sql`
- `preview/admin.html`
- `preview/device-enroll.html`
- `preview/index.html`
- `preview/setup.html`
- `preview/manifest.json`
- `preview/` 内の画像素材一式

注意：ルートの本体と `preview/` はファイル名が似ていても接続先・役割が異なる可能性がある。現行コードとデプロイ設定を確認するまで統合・移動・削除しない。

## 4. 不整合・追加調査が必要な点

- 全体進捗シート冒頭の11月時点の残作業表と、12月の実施記録の間に状態差がある。現行コード・実機確認記録と照合し、完了／未完了を更新する。
- 全体進捗シートの記録が大きくなっているため、今後は「現在の状態」と「日付付き履歴」を分ける構成が望ましい。
- 12月4日の音声引き継ぎにはMP3受信・再生準備の遅延測定がある。根本原因は未確定として、専用音声台帳を正本にする。
- Cloudflareの重要記録には確認済み・未確認が分けて書かれている。課金や無料枠の挙動は画面確認と公式仕様を区別して扱う。
- 12月5日の日次引き継ぎは定期確認用。長期的には日次記録を無制限に増やさず、最新値を常設記録へ反映し、日付別ログを一定期間で整理する運用を検討する。
- ルート一覧に `README.md` と `admin.html` は見当たらない。既知の公開URLや既定ブランチの内容との違いを確認し、ブランチ差分を把握する。今回のブランチ一覧だけで公開URLの稼働状況を判断しない。

## 5. 今後追加する常設文書の案

1. `README.md` — チャッピー軍団向け最初の案内。必読ファイル、作業開始手順、ブランチ、禁止事項、主要リンクだけを簡潔に案内する。
2. `CHAPPY_VERSION_ROADMAP.md` — バージョンアップ計画。現行バージョン、次期候補、将来構想、優先度、受け入れ条件、互換性・データ保護、公開・ロールバック手順を管理する。
3. `CHANGELOG.md` — 実際に公開・反映した変更のみを日付・バージョン・内容・確認結果とともに記録する。予定はRoadmapへ分離する。
4. `docs/` または `archive/` — 常設文書と過去の引き継ぎ・調査記録を分類して保管する案。移動前にファイル内リンク、GitHub URL、ワークフロー、参照コードを確認する。

## 6. 整理の進め方・安全ルール

- 第1段階：現行ブランチと既定ブランチの差、ファイル参照関係、各文書の重複・固有情報を確認する。
- 第2段階：新しいREADME、バージョンアップ計画、変更履歴の構成を作り、既存記録へのリンクを整える。
- 第3段階：履歴文書の保管場所を決める。移動はリンク切れとGitHub Pagesへの影響がないと確認してから行う。
- 第4段階：古い・重複した記録は、統合先と原本の保全を確認した後に限り、ユーザー承認を得てアーカイブまたは削除する。
- HTML、Worker、D1 migration、JSONデータ、画像、Pages/Worker設定は、文書整理と別作業として扱う。
- 本番Worker・本番D1・Secrets・Cloudflare設定・デプロイは、この整理作業では変更しない。
- 各作業後に、変更ファイル、理由、参照先、コミット、確認結果をこの台帳またはREADMEへ記録する。

## 7. この初回棚卸しで実施していないこと

- ファイルの削除・移動・改名
- HTML・Worker・JSON・SQL・画像の変更
- D1データの変更
- Cloudflareの設定・契約・Secrets変更
- GitHub Pages／Workerのデプロイ
- 既定ブランチへのマージ

次の作業は、既定ブランチとのファイル差分と、文書間の相互参照を確認すること。
