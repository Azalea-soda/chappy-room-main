# 会話への未承認M/C候補接続 — 2026-12-18

## 実装目的
承認済みの記憶（M/C）に加え、未承認の母親記憶・チャッピープロフィール候補を会話の参考情報として利用する。未承認候補を確定事実として断言せず、正式な記憶への登録・承認は管理画面での人間の承認後に限る。

## ユーザー承認済みの設計
- 未承認の M（mother）/ C（chappy）候補は、会話の参考情報として利用してよい。
- 候補の内容は誤り・古さ・誤分類の可能性があるため、確定情報として断言しない。
- 正式に承認された記憶と候補が食い違う場合、承認済み記憶を優先する。
- 候補だけを根拠にする必要がある場合、自然に本人へ確認する。
- 会話から候補を正式登録・承認・削除した扱いにしない。
- 固定ルール（fixed_rule）と出所不明（unknown）は会話用候補APIの対象外。管理者の確認対象のままにする。
- 本番Worker/D1への変更・デプロイは禁止。今回の作業はPlan-Bブランチだけ。

## 実装内容
### Worker: workers/planB/worker.js
端末認証付き `POST /memory-candidates` の list 応答で、mother/chappy の pending 候補について次を返すよう変更。
- domain
- item_type（typeとして返却）
- category / drawer_name / content_original
- source_kind / origin_label
- reason / target_record_id / created_at

SQLの対象は従来どおり `status='new'` かつ `domain IN ('mother','chappy')`。fixed_rule と unknown は含めない。承認・更新・削除機能は端末向けに追加していない。

### Frontend: preview/index.html
- 既存の端末認証付き requestWorkerList を使って `/memory-candidates` を取得。
- M/C以外を除外。
- 会話プロンプトに未承認候補専用の区画を設け、未承認・出所情報を明示。
- 1回の会話プロンプトでは最大30件、各候補の本文は最大400文字に制限。
- 取得に失敗した場合は警告を記録し、候補なしで通常会話を続ける。
- 正式記憶・固定ルール・チャッピープロフィールの既存読み込み経路は維持。

## 検証状況
- VERIFIED: GitHub Actions の Plan-B frontend syntax check は成功（run 50273922326）。
- VERIFIED: Plan-B Integration Flow は成功（run 50273654459）。
- FAILED / 要調査: Plan-B source check は失敗（run 50273652221）。GitHub連携からジョブ詳細を取得できず、失敗したステップ・原因は未特定。全検査合格とは扱わない。
- NOT VERIFIED: 実Worker/D1を用いたブラウザ実行、実候補を使った応答品質、Android実機、音声経路、外部AIプロバイダーの実動作。
- NOT DEPLOYED: Cloudflare Worker、D1、Secrets、Bindings、DNS、本番切替には一切触れていない。

## Gitとバックアップ
- 作業元: `Azalea-soda/chappy-room-main`
- 作業ブランチ: `planB-consolidation-2026-12-18`
- Worker変更コミット: `943e9ff18f283f241b5d99405efdcb5dae282d10`
- Frontend変更コミット: `4fbe6218234dd7fc5688b4bf1b84c1f107b27215`
- main は未変更。確認済み main SHA: `aab679f63d075417f9f5023c25fa323fda0e680c`
- 同一リポジトリの保護用バックアップブランチ `backup-planB-consolidation-2026-12-18` は、作業前の `89551711442c48de8402150c59cdd680be0bfeda` を保持。
- 共有バックアップ: `Azalea-soda/chappy-backup` の `backup-planB-consolidation-2026-12-18` に、今回の統合ソースとこの記録を同期。
- 既存の main / planB-build / planB-build-backup-2026-12-16 は上書きしていない。

## 次の作業
1. source check の失敗原因を特定し、修正後に全チェックを再実行。
2. 未承認候補の取得・プロンプト注入を、合成データの隔離環境で確認。
3. 候補取得失敗時も会話が継続すること、M/C以外が混入しないこと、承認操作が発生しないことをテスト。
4. 実環境接続・本番デプロイは、別途明示承認を得るまで行わない。
