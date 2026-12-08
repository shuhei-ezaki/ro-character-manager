using System.Drawing.Imaging;
using System.Net;
using System.Text;
using System.Text.Json;

namespace RoCaptureApp;

/// <summary>
/// localhost限定のHTTPサーバー。役割はウィンドウ一覧の提供・選択・現在のフレーム配信のみ。
/// 判定ロジックはすべてブラウザ側(Webアプリ)が持つ。
/// </summary>
internal sealed class CaptureServer : IDisposable
{
    private const string WholeScreenHandle = "SCREEN";
    private const string WholeScreenTitle = "(画面全体)";

    private readonly HttpListener _listener = new();
    private readonly CancellationTokenSource _cts = new();

    private IntPtr _selectedHandle = IntPtr.Zero;
    private string? _selectedTitle;
    private bool _wholeScreen;
    private WindowCaptureSession? _windowSession;

    public int Port { get; }
    private readonly HashSet<string> _allowedOrigins;
    public event Action<string>? Log;

    public CaptureServer(int port, Uri toolUrl)
    {
        Port = port;
        _allowedOrigins = new(StringComparer.Ordinal) { toolUrl.GetLeftPart(UriPartial.Authority) };
#if !DEBUG
        // 旧サイトに保存された履歴を使う利用者も引き続き接続できるようにする。
        _allowedOrigins.Add("https://ro-character-manager.shuhei-ezaki.workers.dev");
#endif
        _listener.Prefixes.Add($"http://127.0.0.1:{port}/");
    }

    public void Start()
    {
        _listener.Start();
        _ = Task.Run(() => AcceptLoopAsync(_cts.Token));
    }

    public void SelectWindow(string handle, string title)
    {
        _windowSession?.Dispose();
        _windowSession = null;

        if (handle == WholeScreenHandle)
        {
            _wholeScreen = true;
            _selectedHandle = IntPtr.Zero;
            _selectedTitle = WholeScreenTitle;
            return;
        }

        _wholeScreen = false;
        _selectedHandle = new IntPtr(long.Parse(handle));
        _selectedTitle = title;

        // ウィンドウ単体の取り込み(他のウィンドウが重なっても影響を受けない)を試みる。
        // 使えない環境では画面の切り抜きにフォールバックする。
        if (WindowCaptureSession.IsSupported)
        {
            try
            {
                _windowSession = new WindowCaptureSession(_selectedHandle);
                Log?.Invoke("ウィンドウ単体の取り込み(Windows Graphics Capture)を開始しました");
            }
            catch (Exception ex)
            {
                _windowSession = null;
                Log?.Invoke($"ウィンドウ単体の取り込みを開始できませんでした({ex.Message})。画面の切り抜きで代用します");
            }
        }
        else
        {
            Log?.Invoke("この環境ではWindows Graphics Captureが使えません。画面の切り抜きで代用します");
        }
    }

    public (string? Handle, string? Title) CurrentSelection =>
        _wholeScreen ? (WholeScreenHandle, WholeScreenTitle)
        : _selectedHandle == IntPtr.Zero ? (null, null)
        : (_selectedHandle.ToInt64().ToString(), _selectedTitle);

    private async Task AcceptLoopAsync(CancellationToken token)
    {
        while (!token.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = await _listener.GetContextAsync();
            }
            catch
            {
                if (token.IsCancellationRequested || !_listener.IsListening) return;
                continue;
            }
            _ = Task.Run(() => HandleSafely(ctx));
        }
    }

    private void HandleSafely(HttpListenerContext ctx)
    {
        try
        {
            Handle(ctx);
        }
        catch (Exception ex)
        {
            Log?.Invoke($"リクエスト処理エラー: {ex.Message}");
            try
            {
                WriteJson(ctx.Response, 500, new { error = ex.Message });
            }
            catch
            {
                // レスポンス送信自体に失敗した場合は無視する(クライアント切断など)
            }
        }
    }

    private void Handle(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var res = ctx.Response;
        res.Headers.Add("Cache-Control", "no-store");
        res.Headers.Add("Vary", "Origin");
        var origin = req.Headers["Origin"];
        if (origin is null || !_allowedOrigins.Contains(origin))
        {
            WriteJson(res, 403, new { error = "ROキャプチャで設定されたサイトから接続してください" });
            return;
        }
        res.Headers.Add("Access-Control-Allow-Origin", origin);
        res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        res.Headers.Add("Access-Control-Allow-Headers", "Content-Type");

        if (req.HttpMethod == "OPTIONS")
        {
            if (req.Headers["Access-Control-Request-Private-Network"] == "true")
                res.Headers.Add("Access-Control-Allow-Private-Network", "true");
            res.StatusCode = 204;
            res.Close();
            return;
        }

        var path = req.Url?.AbsolutePath;
        if (req.HttpMethod != (path == "/select" ? "POST" : "GET"))
        {
            WriteJson(res, 405, new { error = "method not allowed" });
            return;
        }
        switch (path)
        {
            case "/windows":
                HandleWindows(res);
                return;
            case "/select":
                HandleSelect(req, res);
                return;
            case "/frame":
                HandleFrame(res);
                return;
            case "/status":
                HandleStatus(res);
                return;
            default:
                WriteJson(res, 404, new { error = "not found" });
                return;
        }
    }

    private static void HandleWindows(HttpListenerResponse res)
    {
        var items = new List<object> { new { handle = WholeScreenHandle, title = WholeScreenTitle } };
        items.AddRange(WindowCapture.EnumerateWindows()
            .Select(w => (object)new { handle = w.Handle.ToInt64().ToString(), title = w.Title }));
        WriteJson(res, 200, items);
    }

    private void HandleSelect(HttpListenerRequest req, HttpListenerResponse res)
    {
        using var reader = new StreamReader(req.InputStream, req.ContentEncoding);
        var body = reader.ReadToEnd();
        using var doc = JsonDocument.Parse(body);
        var handle = doc.RootElement.GetProperty("handle").GetString() ?? "";

        if (handle == WholeScreenHandle)
        {
            SelectWindow(handle, WholeScreenTitle);
            Log?.Invoke($"選択: {WholeScreenTitle}");
            WriteJson(res, 200, new { ok = true, title = WholeScreenTitle });
            return;
        }

        if (!long.TryParse(handle, out var handleVal))
        {
            WriteJson(res, 400, new { error = "invalid handle" });
            return;
        }

        var hWnd = new IntPtr(handleVal);
        if (!NativeMethods.IsWindow(hWnd))
        {
            WriteJson(res, 410, new { error = "window not found" });
            return;
        }

        var title = NativeMethods.GetWindowTitle(hWnd);
        SelectWindow(handle, title);
        Log?.Invoke($"選択: {title}");
        WriteJson(res, 200, new { ok = true, title });
    }

    private void HandleFrame(HttpListenerResponse res)
    {
        if (!_wholeScreen && _selectedHandle == IntPtr.Zero)
        {
            WriteJson(res, 409, new { error = "no window selected" });
            return;
        }

        using var bitmap = _wholeScreen ? WindowCapture.CaptureScreen() : CaptureSelectedWindow();
        if (bitmap == null)
        {
            WriteJson(res, 410, new { error = "capture failed (window closed?)" });
            return;
        }

        using var ms = new MemoryStream();
        bitmap.Save(ms, ImageFormat.Png);
        var bytes = ms.ToArray();

        res.StatusCode = 200;
        res.ContentType = "image/png";
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
        res.Close();
    }

    /// <summary>
    /// 選択中のウィンドウを取り込む。ウィンドウ単体の取り込みを優先し、
    /// まだフレームが届いていない・使えない場合だけ画面の切り抜きを使う。
    /// </summary>
    private Bitmap? CaptureSelectedWindow()
    {
        var session = _windowSession;
        if (session != null && !session.IsClosed)
        {
            // セッション開始直後は最初のフレームがまだ届いていないことがある
            for (var i = 0; i < 20; i++)
            {
                var bitmap = session.TryGetLatest();
                if (bitmap != null) return bitmap;
                Thread.Sleep(25);
            }
            Log?.Invoke("ウィンドウ単体の取り込みでフレームが得られませんでした。画面の切り抜きで代用します");
        }

        return WindowCapture.CaptureByScreenCopy(_selectedHandle);
    }

    private void HandleStatus(HttpListenerResponse res)
    {
        var (handle, title) = CurrentSelection;
        var session = _windowSession;
        WriteJson(res, 200, new
        {
            port = Port,
            selectedHandle = handle,
            selectedTitle = title,
            captureMode = session == null ? "screen" : "window",
            frameCount = session?.FrameCount ?? 0,
            lastFrameAgeMs = session?.LastFrameAgeMs,
            borderSuppressed = session?.BorderSuppressed,
            captureError = session?.LastError,
        });
    }

    private static void WriteJson(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        res.ContentType = "application/json; charset=utf-8";
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
        res.Close();
    }

    public void Dispose()
    {
        _windowSession?.Dispose();
        _windowSession = null;
        _cts.Cancel();
        try { _listener.Stop(); } catch { /* 既に停止済みの場合がある */ }
        _listener.Close();
    }
}
