# クールタイム帳（画面認識版）

[Web版を開く](https://ro-character-manager.pages.dev/) · [ROキャプチャをダウンロード（Windows x64）](https://github.com/shuhei-ezaki/ro-character-manager/releases/latest/download/RoCaptureApp-win-x64.zip)

WindowsではZIPをすべて展開して `RoCaptureApp.exe` を開き、取り込むROのウィンドウを選択します。Web版の「監視」で監視を開始してください。ZIPには.NET 10 Windows Desktop Runtimeが同梱されています。キャラ設定と入場履歴は使用中のブラウザに保存されます。

旧URLで登録したキャラや履歴は、同じブラウザで[旧Workers版](https://ro-character-manager.shuhei-ezaki.workers.dev/)を開くと利用できます。Pages版のデータは別に保存されます。Pages版と接続するにはROキャプチャ1.0.1以降をお使いください。

## Web版のローカル開発

このフォルダーをPowerShellで開き、初回は `npm.cmd ci` で依存パッケージをインストールします。次のコマンドでWeb画面を起動します。

```powershell
npm.cmd run dev
```

[クールタイム帳を開く](http://localhost:5183/) をクリックしてください。利用中はPowerShellを開いたままにします。終了は Ctrl+C です。

Node.jsを標準の場所にインストール済みで `npm.cmd` が見つからない場合は、同じPowerShellで次を実行してから起動してください。

```powershell
$env:Path = "$env:ProgramFiles\nodejs;$env:Path"
```

Windowsキャプチャアプリを使う場合は、アプリでROのウィンドウを選択し、Web画面の「監視」から「監視を開始」を押します。ブラウザの画面共有も選べます。

ローカルのWeb版と接続する場合は、.NET 10 SDKで `dotnet run --project capture-app/RoCaptureApp.csproj` を実行します。Debug版の接続先は `http://localhost:5183`、配布するRelease版の接続先は上記の公開サイトです。

## 配布版の作成

Web版は `npm.cmd ci` と `npm.cmd run build` でビルドします。Cloudflare Pagesのビルドコマンドは `npm run build`、出力ディレクトリは `dist` です。

日常の開発先は [ro-character-manager-sha1](https://github.com/shuhei-ezaki/ro-character-manager-sha1) です。PRを `main` にマージすると、Cloudflare Pagesが本番サイトを更新します。Windows版のZIPは[公開リポジトリのReleases](https://github.com/shuhei-ezaki/ro-character-manager/releases)で配布します。「使い方」のリンクに合わせて、アセット名を `RoCaptureApp-win-x64.zip` にします。

Windows版はPowerShellで次のように発行します。リリースごとに空の出力フォルダーを使用してください。ZIPを展開し、アプリの起動とRO画面の取り込みを確認してから公開用のGitHub Releasesに添付します。

```powershell
dotnet publish capture-app/RoCaptureApp.csproj -c Release -r win-x64 --self-contained true -p:DebugType=None -p:DebugSymbols=false -o capture-app/bin/publish/win-x64
Compress-Archive -Path capture-app/bin/publish/win-x64/* -DestinationPath capture-app/bin/RoCaptureApp-win-x64.zip
```

## 公開作業の記録（2026年12月8日）

- [x] 元の5コミットをSHA-1へ移行。次回は隣の `../ro-character-manager-sha1` で開発する。
- [x] 新リポジトリの `main` を既存Workerに接続。接続後のコミット `80b7dd8` のpushを起点に、本番の自動デプロイが成功。
- [x] [Windows版1.0.0](https://github.com/shuhei-ezaki/ro-character-manager/releases/tag/capture-v1.0.0)を公開。未ログインでダウンロードしたZIPと、検証したZIPのSHA-256が一致。
- [x] このPCで共通ランタイムの参照先を空にした状態で、展開したZIP内の `coreclr.dll` が実際に読み込まれることを確認。公開サイトのChromeから実際のROウィンドウを取得し、監視の開始・停止まで確認。

## Pagesへの公開（2026年12月9日）

- [x] `ro-character-manager-sha1` の `main` をCloudflare Pagesに接続。`e81f4bb` のpushで本番デプロイが成功し、[Pages版](https://ro-character-manager.pages.dev/)の表示を確認。
- [x] [ROキャプチャ1.0.1](https://github.com/shuhei-ezaki/ro-character-manager/releases/tag/capture-v1.0.1)を公開。ChromeでPages版から実際のROウィンドウの監視を開始・停止し、公開リンクから取得したZIPと検証したZIPのSHA-256が一致。
