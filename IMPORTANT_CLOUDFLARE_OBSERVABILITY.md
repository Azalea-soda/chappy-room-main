# 【重要・毎回確認】Cloudflare Observability料金変更とチャッピー環境の調査記録

- 調査日：2026-12-05（JST）
- 対象リポジトリ：`Azalea-soda/chappy-room-main`
- 対象ブランチ：`memory-admin-v1`
- 位置づけ：日々の引き継ぎ書とは別に維持する、Cloudflare料金・ログ設定に関する重要事項
- 状態：調査継続中。未確認事項を「確認済み」「問題なし」と扱わないこと。

---

## 🚨 次のチャッピーへの必須指示

1. **Cloudflareに関する作業・調査を始める前に、このファイルを最初から最後まで読むこと。**
2. 全体進捗の正本 `CHAPPY_APP_COMPLETION_PROGRESS.md` と、最新の日々の引き継ぎ書も確認すること。
3. ここに記録済みの画面確認を、お姉さんに理由なくやり直させないこと。
4. 「契約が見当たらない」「請求画面にデータがない」と「利用が絶対にない／請求が絶対に発生しない」を混同しないこと。
5. **Cloudflareのプラン変更、課金設定、サンプリング、ログ／トレースの有効・無効、データセットの追加・削除、Worker・D1・Secretsの変更は、事前説明とお姉さんの明示承認なしに行わないこと。**
6. 新しい確認結果が得られたら、このファイルを更新し、確認日・対象リソース・画面で確認した事実・未確認点を区別して記録すること。
7. 毎日の引き継ぎ書には、このファイルを確認したことと、更新の有無を記載すること。

## 1. 今回の料金変更（ユーザーが貼り付けたCloudflare公式価格設定ページの内容）

2026年12月1日から新しいObservability価格設定が適用される。既存の無料・Pro・Businessプランは2026年12月1日に自動適用、Enterpriseは次回契約更新時に適用される。Cloudflareの無料・Pro・Businessアカウントでは2026年12月1日まで今回の新料金による利用料金は発生せず、取り込み料金は同日以降に受信したデータにのみ適用される。有料アカウントでは12月1日時点で保存済みのデータも同日からストレージ計算対象となる。

### 通常のCloudflare Observability

- 取り込み：Cloudflareが受信したイベントの非圧縮サイズを計測する。
- ストレージ：保存データ量と保持期間をGB-monthで計測する。
- 無料プラン：1日あたり0.5GB取り込み、7日間保持。
- 無料プランで日次上限に達すると、新規データ取り込みを停止し、UTC 00:00（日本時間午前9時）に再開する。
- 無料プランでは超過分の追加利用はできず、追加料金で取り込みを継続する方式ではない。
- 既に取り込まれたデータは、7日間の保持期間が終了するまで照会可能。
- 有料プラン：請求サイクルごとに取り込み50GB、ストレージ10GB-monthを含む。
- 有料プランの超過料金：取り込み1GBあたり$0.25、ストレージ1GB-monthあたり$0.10。
- 取り込み枠とストレージ枠は別々に計算され、相互に振り替えられず、未使用分の繰り越しもない。

### 共有対象

公式ページでは、次の製品がアカウントごとに1つの取り込み許容量と1つのストレージ許容量を共有すると説明されている。

- Cloudflare Traces
- Workers Logs
- Workers Traces
- Containers logs
- R2 Data Access Logs
- AI Gateway logs
- Issues

したがって、0.5GB/日はWorkerごとの枠ではなく、対象データセット間でアカウント単位に共有される。

### 旧Log Explorer（Legacy）

ユーザーが貼り付けた価格設定ページには、旧Log Explorerは通常のObservabilityの共有枠を使わない別料金体系と記載されている。

- 取り込み：1GBあたり$1
- 保持：30日間
- クエリ：無料

通常のObservabilityの無料枠と混同しないこと。旧Log Explorerの契約・データセット利用有無は、この調査時点では確定していない。

## 2. チャッピー環境で確認した事実（2026-12-05）

### Worker：`super-violet-bc7e`

- お姉さんが本番用Workerとして使用していると説明。
- WorkerのObservability設定でWorkers Logsが有効、Workers Tracesが有効と確認。
- Workers Logs画面で「起動ログを含める」がON、「ログをWorkersダッシュボードに保存する」がONと確認。
- Worker画面にWorkers Freeの表示があり、Observability画面にも無料プランの表示があった。
- Observabilityの案内には無料枠0.5GB/日、上限到達時はUTC 00:00まで新規イベントを保存しない旨が表示されていた。

### Worker：`chappy-memory-admin-test`

- Worker概要でWorkers Logs無効、Workers Traces無効と表示。
- Workers Logs設定画面では全体の有効化がOFFで、設定表示は `observability.logs.enabled: false`。
- 個別項目の `invocation_logs: true` と「ログをWorkersダッシュボードに保存する」がONに見えていたが、全体の `enabled:false` が優先され、Workers Logs全体は無効。
- Workers Tracesも無効と確認。
- この画面確認では設定変更をしていない。

### Observabilityプラン

- アカウントのObservability「プラン」画面で無料プランが現在のプランとして表示。
- 表示内容：1日あたり0.5GB取り込み、日次上限到達時は取り込み一時停止、UTC 00:00に再開、7日間保持。
- これはObservabilityのプラン画面で確認した内容。アカウント内のすべてのCloudflare製品の契約状態を一括して証明するものとして扱わない。

## 3. 請求画面で確認した事実（2026-12-05）

- Billing画面でWorkers Freeが「アクティブ」と表示。
- 同画面で支払い方法は登録されていない状態と確認。
- 表示されていたサブスクリプション一覧にはLog Explorerの契約は見当たらなかった。
- 「請求可能な使用量」画面では、表示されたグラフの製品項目はSpectrumで「データなし」と表示。その下は「詳細を見る」「分析を見る」だった。
- この請求画面だけでLog Explorerの利用量がゼロ、または今後の請求が絶対にないと断定しない。画面にLog Explorerの使用量が明示されていたわけではない。

## 4. Observability「ログ」画面で確認したこと

- ダッシュボードのObservability内に「ログ」「トレース」「使用量」「ダッシュボード」「プラン」等の項目がある。
- 「ログ」を開くと、上部に「HTTPリクエスト」と表示された。
- 画面左側には次の12個の展開可能な分類項目が表示された：
  1. Request
  2. Client
  3. Response
  4. Cache and Delivery
  5. Origin
  6. Edge and Routing
  7. Security Decisions and Rules
  8. Bots and Client Integrity
  9. AI Security
  10. Fraud Detection
  11. API and Web Assets
  12. Other Fields
- 右側には「フィルターを追加する」「クエリー言語で検索」「最後の一時間」等、折れ線グラフ、HTTPリクエストの集計が表示された。
- グラフ上の表示として、Mitigated by Cloudflare 0、Served by Cloudflare 1、Served by Origin 0 が報告された。
- これらはHTTPリクエスト画面の分類・集計表示であり、旧Log Explorerの契約・データセットが有効であることの証拠とは扱わない。
- 画面内でデータセット選択や「Configure」を特定できず、旧Log Explorerのデータセット管理状況は未確認のまま。
- お姉さんは画像添付上限に達したため、以降は文字で画面内容を共有してくれた。次回もスクリーンショットを無理に要求せず、必要な箇所だけ一つずつ確認する。

## 5. 未確認事項・次に調べること

| 状態 | 項目 | 注意 |
|---|---|---|
| 未確認 | 旧Log Explorerのデータセットが存在・有効化されているか | 請求一覧に契約が見当たらないことだけで確定しない |
| 未確認 | 音声機能で使用しているCloudflare Workerの正式名称とObservability設定 | お姉さんからWorker名・構成の説明を受けて確認する。名前を推測して記録しない |
| 未確認 | アカウント内の全対象データセットの取り込み量・共有枠使用量 | Observability「使用量」画面等で、実際の値を確認する |
| 未確認 | Log Explorer Legacyと通常ログ画面のデータセット管理の具体的な区別 | 公式ドキュメントの該当手順と現在のダッシュボードを照合する |

## 6. 現時点の結論（断定範囲を守る）

- Observabilityの無料プランを使用していることは画面で確認済み。
- `super-violet-bc7e` はWorkers Logs・Workers Tracesが有効。
- `chappy-memory-admin-test` はWorkers Logs全体・Workers Tracesが無効。
- 請求画面でLog Explorerのサブスクリプションは見当たらず、支払い方法も登録されていなかった。
- 現時点でLog Explorerの有料契約や追加請求を示す証拠は見つかっていない。
- ただし、旧Log Explorerのデータセット利用状況、音声Worker、全体の実使用量は未確認。したがって「Log Explorerは絶対に未使用」「料金発生の可能性はゼロ」とは結論づけない。
- 今回の調査ではCloudflareの設定変更・契約変更・解約・デプロイは一切行っていない。

## 7. 今後の記録更新ルール

調査を続けた場合は、次の形式で追記・更新する。

- 確認日（JST）
- 対象アカウント／Worker／画面
- 画面に実際に表示された文言・値
- 確認できたこと
- まだ確認できないこと
- 設定変更を行ったか（原則、承認なしでは行わない）
- 根拠となる公式ページやGitHub内の作業記録

**このファイルは日々の引き継ぎ書とは別の常設重要記録であり、古い内容を消さずに履歴と最新状態が分かるように更新する。**
