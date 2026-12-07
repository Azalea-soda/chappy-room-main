# 2026-12-07 本番／TEST接続経路の再調査・引き継ぎ

対象：Azalea-soda/chappy-room-main  
確認ブランチ：memory-admin-v1  
確認時点：2026-12-07 JST  
目的：公開中の初回盤が実際にどの画面・Worker・D1へ接続するかを、GitHub上の現行ソースと過去記録で照合する。

## 1. 今回の重要な結論

**公開URLの画面コードと、本番Workerを使うルート側コードは別物。現行のGitHub Pagesデプロイ定義は preview/ を公開する。**

- .github/workflows/pages-deploy.yml は push 対象を memory-admin-v1、公開対象を preview/ と明記している。
- 同ワークフローは active（GitHub APIで確認）。
- 2026-12-04にワークフローrun #46（ID 47134658309）が completed / success、スマートフォンで画面表示も確認済みとの記録がある。
- よって、このワークフローが現在もPages公開を担っている限り、GitHub PagesのルートURLは preview/index.html を配信する構成である。GitHubのPages実設定／最新run一覧を今回APIで直接取得できていないため、2026-12-07時点の最新デプロイrunそのものは未確認と明記する。

### 現在のGitHubソースにある接続先

| ファイル | 会話API | 音声API | トークン保存キー |
|---|---|---|---|
| preview/index.html | chappy-memory-admin-test.nanami-moca.workers.dev | chappy-voicevox-test.nanami-moca.workers.dev/speak | chappy_device_token_dev |
| preview/setup.html | chappy-memory-admin-test.nanami-moca.workers.dev /enroll | — | chappy_device_token_dev |
| preview/device-enroll.html | chappy-memory-admin-test.nanami-moca.workers.dev /enroll | — | chappy_device_token_dev |
| preview/admin.html | chappy-memory-admin-test.nanami-moca.workers.dev | — | 管理API |
| ルート index.html | super-violet-bc7e.nanami-moca.workers.dev | chappy-voicevox-test.nanami-moca.workers.dev/speak | chappy_device_token |
| ルート setup.html | super-violet-bc7e.nanami-moca.workers.dev /enroll | — | 本番用キー |

※上表は2026-12-07にGitHubから現行ファイルを再取得して確認した値。トークン値・秘密情報は取得も記録もしていない。

### TEST側の過去の実環境確認

- 2026-11-22にユーザーがCloudflare画面でTEST Worker `chappy-memory-admin-test` のActive versionを確認。
- 同WorkerのD1 binding `DB` はTEST D1 `chappy-memory-test`、ID `fd96a54a-d13e-4c8f-bc62-7afffea55182` と確認済み。
- 2026-11-24に開発WorkerへGroq Secretを設定し、開発版PagesでAI会話とVOICEVOX読み上げが成功したと記録されている。
- したがって、公開Pagesの現行ソースがpreview/であるなら、画面の会話・記憶APIはTEST Worker経由、音声はTEST音声Worker経由となる。TEST D1のデータが本番D1と同じとは扱わない。

## 2. 過去記録との不一致を訂正

- 2026-11-22当時の `preview/index.html` は本番会話Worker `super-violet-bc7e` を指していた。これは当時の記録として正しい。
- その後、2026-11-24の記録では `preview/index.html` をTEST Workerへ変更し、開発専用トークンキーに分離したと記録されている。
- 2026-12-07の現行ソースでも preview/index.html はTEST Workerを指している。
- したがって、以前の説明で11月22日の接続状態を現在の状態として話してはいけない。現行コードと履歴の日付を区別する。
- ルート `index.html` は現在も本番会話Workerを指すが、Pages workflowはルートではなく `preview/` を公開する。ルートindex.htmlを見て、公開URLが本番Workerにつながると誤認しないこと。

## 3. 本番側で未確認のこと

- 本番Worker `super-violet-bc7e` のCloudflare上の実際の稼働コード／Active version。
- そのコードが現在のルート `index.html` とAPI仕様・端末登録・認証・記憶読込で互換か。
- 本番WorkerのD1 bindingが現在も本番D1 `chappy-memory` を指しているかの最新画面確認。
- 本番Workerにどのコードをいつデプロイしたか、現行ソースとの一致。
- 本番Workerのコードと本番D1のバックアップ／復元可能性。

重要：memory-admin-v1のルート `worker.js` と `wrangler.toml` はTEST Worker `chappy-memory-admin-test`／TEST D1 `chappy-memory-test` を指定する。これを本番Workerのソースだと決めつけない。mainブランチにはルート `worker.js` と `wrangler.toml` が存在しないことを以前のGitHub確認で記録済み。

## 4. 今回実施したこと／していないこと

実施：
- memory-admin-v1とmainのHTML・Worker設定・Pages workflowをGitHubから読み取り。
- 現行接続先、トークン保存キー、公開artifactの指定を比較。
- 2026-11-22環境確認記録、全体進捗台帳、12月7日棚卸し記録を照合。

未実施：
- HTML／Worker／SQL／JSONの変更。
- Cloudflare Worker／Pages／D1／Secrets／DNS設定の変更。
- 本番D1・TEST D1への書き込み。
- Worker／Pagesのデプロイ。
- mainへのマージ。
- 本番Workerの現行コード取得・バックアップ。

## 5. 次回の最初の一手

Cloudflare Dashboardで本番Worker `super-violet-bc7e` の詳細を開き、まず「Deployments／Versions」画面でActive versionと最終デプロイ日時を読み取り確認する。次にコード画面で現行ソースをバックアップできる方法を確認する。

- いきなりDeploy、Edit、Save、D1変更をしない。
- まず現行コードを保存し、D1 bindingと現在のルート `index.html` が必要とするAPIを照合する。
- 本番Workerのコードバックアップと本番D1データバックアップは別々に確保する。
- その後に本番Workerの修正案を作り、変更対象・影響・戻し方を説明してから、必要な明示承認を得る。
- TESTから本番へデータをコピーしない。TEST D1のデータを本番記憶データとして扱わない。
- ユーザーに2026-11-22に確認済みのTEST Worker／TEST D1情報を再確認させない。

## 6. 明日のチャッピーへの短い要約

公開Pagesのワークフローは `preview/` を配信する設計。現在の `preview/index.html` は会話API・音声APIともTEST Worker、端末トークンもTEST専用キー。TEST WorkerのD1 bindingは過去にTEST D1と確認済みで、開発版のAI音声会話成功記録もある。一方、ルート `index.html` とルート `setup.html` は本番Workerを指定するが、Pages workflowの公開対象ではない。本番WorkerのCloudflare上の実コードは未取得・未バックアップ。次は本番WorkerのActive version確認とコード保全から始め、何もデプロイしない。

## 7. 2026-12-07 追記：音声Workerの希望名と現状認識

ユーザーからの明確な補足：

- 音声用Workerとして現在存在している認識なのは **`chappy-voicevox-test` のみ**。
- もともとは本番用として **`chappy-voicevox`** という名前にしたかった。
- 現行の `preview/index.html` とルート `index.html` は、どちらも音声再生先として `chappy-voicevox-test.nanami-moca.workers.dev/speak` を指定している。
- Cloudflare上に別個の本番音声Worker `chappy-voicevox` が存在するかは未確認。存在すると決めつけない。

今後の調査方針：

1. まず現行 `chappy-voicevox-test` のコード、設定、バインディング、環境変数／Secrets、読み上げAPIの仕様を確認する。
2. 現在のTEST音声経路を壊さず、必要なら保全・バックアップする。
3. そのうえで、本番用 `chappy-voicevox` を新規作成して移行するのか、別の安全な方法にするのかを判断する。
4. 単なる名前変更だけで本番化したと扱わない。HTMLの接続先変更だけでも本番環境が完成したとは扱わない。
5. 既存の音声機能・会話機能・本番記憶データを守りながら、段階的に診断してから変更案を提示する。

この段階はまだ「レントゲン・診断」。Workerの変更、作成、名前変更、デプロイは一切行っていない。アプリ全体を作り直すと決まったわけではなく、既存資産を保全してから必要な移行範囲を判断する。

## 8. 2026-12-07 Cloudflare実画面確認：本番Workerと本番D1

ユーザーがCloudflare Dashboardで `super-violet-bc7e` を開き、読み取り確認を実施。編集・保存・デプロイは行っていない。

### Worker Deployments / Observability

- Deployments一覧で表示されたバージョン：`2fc30107`
- 展開方法：手動で展開
- 表示状態：準備完了
- 展開日時：2026-11-16 15:39:03 UTC（日本時間 2026-11-17 00:39:03）
- Active deployments欄にも同じバージョンIDが表示されたが、トラフィックは0%と表示。
- 表示されたリクエスト数/秒 0、エラー率0%、CPU時間中央値0ms、データなし。
- Observabilityの期間を「最後の7日間」に変更して確認。Events、Traces、Invocationsはいずれも「イベントが見つかりません」。2分待機後に更新しても変化なし。
- これは画面上で観測データが見つからなかったという事実であり、Worker停止や未使用の確定証拠ではない。ログ収集設定・期間・表示条件・実トラフィックを別途確認する。

### 本番WorkerのD1 binding

Settings > Bindings に次の設定を確認：
- 種類：D1 Database
- Binding名：`DB`
- 接続先：`chappy-memory`

これは本番WorkerのDB bindingが、本番用として認識しているD1データベースを指す設定であることを確認したもの。実際のコードからの読み書き成功までは未確認。

### 本番D1 `chappy-memory` の概要

- 使用中ストレージ：57.34 kB
- ダッシュボード表示：合計クエリー数0、読み取られた行数0、書き込まれた行数0、テーブル数4、クエリ検索なし。
- これらのメトリクスは表示条件・集計期間等の影響があり得るため、データベースが空という意味ではない。

### 読み取り専用SQLで確認したテーブル

実行SQL：
```sql
SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;
```

結果：
- `_cf_KV`
- `chappy_profile`
- `device_tokens`
- `fixed_rules`
- `mother_memories`

ダッシュボード概要のテーブル数4と一覧5件の差について、`_cf_KV` はCloudflare内部管理用テーブルである可能性があるが、今回それを確定する調査はしていない。

### 読み取り専用SQLで確認した行数

実行SQL：
```sql
SELECT 'chappy_profile' AS table_name, COUNT(*) AS row_count FROM chappy_profile
UNION ALL
SELECT 'fixed_rules', COUNT(*) FROM fixed_rules
UNION ALL
SELECT 'mother_memories', COUNT(*) FROM mother_memories
UNION ALL
SELECT 'device_tokens', COUNT(*) FROM device_tokens;
```

結果：
| table_name | row_count |
|---|---:|
| chappy_profile | 1 |
| fixed_rules | 23 |
| mother_memories | 13 |
| device_tokens | 2 |

注意：
- これは本番D1に実データが存在することを示す重要な確認。
- `chappy_profile` の1行はプロフィールレコード数であり、プロフィール項目数ではない。
- `fixed_rules` 23件、`mother_memories` 13件は、過去に開発・管理画面側で記録されていた件数（fixed_rules 27、chappy_profile 23項目、mother_memories M001–M018等）と一致しない可能性がある。データの欠落と即断せず、スキーマ・ID・保存形式・環境差を確認する。特に「chappy_profile 23」はプロフィール内項目数であり、今回のCOUNT(*)=1と比較対象が異なる。
- `device_tokens` は2行ある。端末トークンの値や個人情報は表示・記録していない。
- SQLはSELECTのみ。INSERT／UPDATE／DELETE／DROP等の変更操作なし。

### 次の安全な調査

1. 本番WorkerのコードをCloudflareから読み取り・バックアップする方法を確認し、現行コードを保全する。まだ編集・保存・デプロイしない。
2. Workerコード内のD1アクセス、APIルート、端末認証、音声Worker呼び出し先を確認する。
3. 必要に応じて本番D1のテーブル定義（列名・型・主キー）を読み取り専用で確認する。データ本文・端末トークンは表示しない。
4. TEST側と件数を比較する場合も、先に対象DBを明示して取り違えを防ぐ。データ移行・上書きは行わない。


## 9. 2026-12-07 追加調査：GitHubからCloudflare操作を自動化できるか

GitHub上の `.github/workflows/` をAPIで一覧確認。memory-admin-v1には次の2つだけが存在する。

1. `pages-deploy.yml`
   - GitHub Pages用。
   - `preview/` を成果物として公開する。
   - Cloudflare WorkerやD1を操作する処理は含まれていない。
2. `worker-syntax.yml`
   - `worker.js` のJavaScript構文を `node --check worker.js` で検査するだけ。
   - Cloudflareへのログイン、Workerデプロイ、D1変更は行わない。
   - `CLOUDFLARE_API_TOKEN` や Wrangler deploy の設定はこのWorkflow内に存在しない。

また、現行 `wrangler.toml` は `chappy-memory-admin-test` と `chappy-memory-test` を指定している。これを本番Workerへそのまま使ってはならない。

### 自動化についての判断

- 現在のChatGPT連携ツールからGitHubのファイル調査・更新は実行できる。
- Cloudflare Dashboardを直接操作するCloudflare専用コネクター／プラグインは、今回確認した利用可能なプラグイン一覧では見つからなかった。
- GitHub Actions + Cloudflare API Token + Wranglerを組み合わせれば、将来Workerのデプロイ等を自動化できる可能性はある。ただし、これは現時点で設定済みではなく、API Tokenの安全な発行・権限限定・GitHub Secrets登録・誤デプロイ防止策が必要。
- 本番とTESTの接続が混在している現在、急いで自動デプロイ経路を追加するより、先に本番Workerの現行コードを取得・保全し、TESTと本番の構成差を確定する方が安全で総作業量も少ない見込み。

### 今回の調査で実施していないこと

- GitHub Actions Workflowの新設・変更・実行なし。
- Cloudflare API Tokenの作成・取得・保存なし。
- Cloudflare Worker、D1、Secrets、DNS、Pages設定の変更なし。
- デプロイ、データ書き込み、移行なし。

### 次の推奨順序

1. Cloudflare上の本番Worker `super-violet-bc7e` の現行ソースを取得し、コードとしてバックアップする。
2. TEST Worker `chappy-memory-admin-test` の現行コード・設定と比較する。
3. 本番Workerが現在のフロントエンドAPI仕様に対応しているか確認する。
4. 本番音声Workerの有無をCloudflare上で確認し、存在しない場合はTEST音声Workerを保全してから本番用作成案を検討する。
5. 構成が確定してから、自動デプロイの導入が本当に必要か判断する。API Tokenを使う場合は最小権限とし、ユーザーにToken文字列をチャットへ貼らせない。

