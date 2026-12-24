# MusicXML Editor

MusicXML を楽譜としてプレビューする VS Code 拡張機能です。ドラム譜を含むバンド譜とオーケストラ譜を主な対象にしています。楽譜上のキーボード操作による編集は開発中です。

## 使い方

1. `.musicxml` ファイルを開き、エディター右上のプレビューボタンを押します。拡張子が `.xml` のファイルでは、コマンドパレットから **MusicXML: 楽譜プレビューを横に開く** を実行します。
2. テキストを編集すると、楽譜が追従します。XML が壊れている間は、直前の楽譜と問題の位置を表示します。
3. ツールバーで、拡大率と、移調楽器の表示(記譜音・実音)を切り替えます。

対象は `score-partwise` 形式です。`score-timewise` と圧縮形式(`.mxl`)には対応していません。

楽譜は手元だけで処理し、外部に送りません。

## 開発

```sh
npm install
npm run build
npm run typecheck
npm test                    # 単体テスト
npm run test:integration    # 実物の VS Code での結合テスト(初回はダウンロードあり)
npm run ontology:check      # オントロジーの検査
```

VS Code で `F5` を押すと、サンプルのバンド譜を開いた状態で起動します。

このプロジェクトはオントロジー駆動開発で進めます。挙動を変えるときは、先に `ontology/` を直します。手順は `CLAUDE.md` にあります。

## ライセンス表記

同梱している第三者のソフトウェアは `THIRD_PARTY_NOTICES.md` にあります。
