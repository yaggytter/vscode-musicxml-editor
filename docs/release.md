# リリース手順

[ontology-driven-development](https://github.com/yaggytter/vscode-ontology-driven-development) と同じ方式です。タグを push すると GitHub Actions が検査して VSIX の下書きリリースを作り、メンテナーが確認してから公開します。

1. `release/<版>` ブランチで、`package.json` と `package-lock.json` の版(`npm version <版> --no-git-tag-version`)と `CHANGELOG.md` を更新する。
2. `npm run verify`、`npm run test:integration`、`npm run package` を通し、Pull Request を `main` にマージする。
3. マージしたコミットにタグを付けて push する。

   ```sh
   git switch main && git pull
   git tag v<版> && git push origin v<版>
   ```

4. `release.yml` が作った[下書きリリース](https://github.com/yaggytter/vscode-musicxml-editor/releases)から VSIX をダウンロードし、新しい VS Code プロファイルに入れて、表示、編集、再生を確かめる。音は自動では確かめられないので、耳で確認する。
5. 下書きリリースを公開する。
6. 同じ VSIX を、[Marketplace の管理ページ](https://marketplace.visualstudio.com/manage/publishers/AkihiroYAGASAKI)にアップロードする。初回は新しい拡張機能として追加し、2回目からは既存の拡張機能の更新としてアップロードする。

- 一度公開した版の VSIX は差し替えない。直すときは版を上げる。
- Marketplace から削除(Remove)すると、同じ名前を二度と使えない。取り下げるときは Unpublish を使う。
