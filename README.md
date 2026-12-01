# クールタイム帳（画面認識版）

## Windowsでの起動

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
