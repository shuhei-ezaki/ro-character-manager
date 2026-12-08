# クールタイム帳（画面認識版）

[Web版を開く](https://ro-character-manager.shuhei-ezaki.workers.dev/) · [ROキャプチャをダウンロード（Windows x64）](https://github.com/shuhei-ezaki/ro-character-manager/releases/latest/download/RoCaptureApp-win-x64.zip)

WindowsではZIPをすべて展開して `RoCaptureApp.exe` を開き、取り込むROのウィンドウを選択します。Web版の「監視」で監視を開始してください。ZIPには.NET 10 Windows Desktop Runtimeが同梱されています。キャラ設定と入場履歴は使用中のブラウザに保存されます。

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

Web版は `npm.cmd ci` と `npm.cmd run build` でビルドします。Cloudflare Workersでは `wrangler.jsonc` が `dist` を配信します。

Windows版はPowerShellで次のように発行します。リリースごとに空の出力フォルダーを使用してください。ZIPを展開し、アプリの起動とRO画面の取り込みを確認してから公開用のGitHub Releasesに添付します。

```powershell
dotnet publish capture-app/RoCaptureApp.csproj -c Release -r win-x64 --self-contained true -p:DebugType=None -p:DebugSymbols=false -o capture-app/bin/publish/win-x64
Compress-Archive -Path capture-app/bin/publish/win-x64/* -DestinationPath capture-app/bin/RoCaptureApp-win-x64.zip
```
