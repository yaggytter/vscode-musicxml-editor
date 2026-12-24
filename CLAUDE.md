# CLAUDE.md

MusicXML を楽譜としてプレビューし、楽譜上のキーボード操作で編集する VS Code 拡張機能です。主な対象は、ドラム譜を含むバンド譜とオーケストラ譜です。

## オントロジー駆動開発

このプロジェクトはオントロジー駆動開発(ODD)で進めます。挙動を変えるときは、`ontology-driven-development` スキルの手順に従い、**コードより先に要件とオントロジーを直します。** 食い違ったら、正しいのはオントロジーです。要件やプロンプトから直接実装せず、スキルが定める証拠を残します。

@.claude/skills/ontology-driven-development/SKILL.md

| 設定 | 値 |
| --- | --- |
| オントロジー | `ontology/musicxml-editor.oont.yaml` |
| 要件一覧 | `ontology/requirements.md` |
| 検査コマンド | `npm run ontology:check` |
| トレースコマンド | `npm run ontology:trace`(まだ実装していないアクションは警告になる) |
| テストの網羅の検査コマンド | `npm run ontology:coverage`(まだ実装していないアクションは警告になる) |
| コミットの検査コマンド | `npm run ontology:commits`(範囲は `main..HEAD`。作業ブランチで実行する) |
| テストコマンド | `npm run typecheck && npm test`。拡張機能ホストや Webview の挙動を変えたら `npm run test:integration` も |
| 追加の `x-` フィールド | なし |
| 言語 | 表示名、説明、要件一覧は日本語。API 名は英語 |

要件 ID の範囲:`REQ-001`〜 プレビュー、`REQ-010`〜 選択と同期、`REQ-020`〜 楽譜上の編集、`REQ-030`〜 再生と音、`NFR-001`〜 横断的な要件。

設計の記録は `docs/design/` に置きます。リリースは `docs/release.md` の手順で行います。

@ontology/musicxml-editor.oont.yaml
