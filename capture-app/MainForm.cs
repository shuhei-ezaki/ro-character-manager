using System.Diagnostics;

namespace RoCaptureApp;

public sealed class MainForm : Form
{
    private const int ServerPort = 51739;
#if DEBUG
    private static readonly Uri ToolUrl = new("http://localhost:5183/");
#else
    private static readonly Uri ToolUrl = new("https://ro-character-manager.shuhei-ezaki.workers.dev/");
#endif
    private readonly CaptureServer _server = new(ServerPort, ToolUrl);
    private readonly ComboBox _windowCombo = new();
    private readonly Button _refreshButton = new();
    private readonly Button _selectButton = new();
    private readonly Label _statusLabel = new();
    private readonly TextBox _toolUrlBox = new();
    private readonly Button _openToolButton = new();
    private readonly ListBox _logBox = new();

    private List<(string Handle, string Title)> _windows = new();

    public MainForm()
    {
        Text = "ROキャプチャ";
        Width = 480;
        Height = 420;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;

        BuildLayout();

        _server.Log += AppendLog;
        _server.Start();
        AppendLog($"キャプチャサーバーを起動しました: http://127.0.0.1:{ServerPort}/");

        RefreshWindowList();
    }

    private void BuildLayout()
    {
        var windowLabel = new Label { Text = "取り込み対象のウィンドウ", Left = 12, Top = 12, Width = 300, AutoSize = true };

        _windowCombo.Left = 12;
        _windowCombo.Top = 36;
        _windowCombo.Width = 320;
        _windowCombo.DropDownStyle = ComboBoxStyle.DropDownList;

        _refreshButton.Text = "一覧を更新";
        _refreshButton.Left = 340;
        _refreshButton.Top = 34;
        _refreshButton.Width = 110;
        _refreshButton.Click += (_, _) => RefreshWindowList();

        _selectButton.Text = "このウィンドウを使う";
        _selectButton.Left = 12;
        _selectButton.Top = 68;
        _selectButton.Width = 150;
        _selectButton.Click += (_, _) => SelectCurrentWindow();

        _statusLabel.Text = "未選択";
        _statusLabel.Left = 170;
        _statusLabel.Top = 72;
        _statusLabel.Width = 290;
        _statusLabel.AutoSize = false;
        _statusLabel.Height = 20;

        var sep = new Label
        {
            BorderStyle = BorderStyle.Fixed3D,
            Left = 12,
            Top = 104,
            Width = 440,
            Height = 2,
        };

        var urlLabel = new Label { Text = "キャラクター管理ツールのURL", Left = 12, Top = 114, Width = 300, AutoSize = true };

        _toolUrlBox.Left = 12;
        _toolUrlBox.Top = 138;
        _toolUrlBox.Width = 320;
        _toolUrlBox.ReadOnly = true;
        _toolUrlBox.Text = ToolUrl.AbsoluteUri;

        _openToolButton.Text = "キャラクター管理ツールを開く";
        _openToolButton.Left = 340;
        _openToolButton.Top = 136;
        _openToolButton.Width = 110;
        _openToolButton.Height = 46;
        _openToolButton.Click += (_, _) => OpenTool();

        var logLabel = new Label { Text = "ログ", Left = 12, Top = 182, Width = 100, AutoSize = true };

        _logBox.Left = 12;
        _logBox.Top = 204;
        _logBox.Width = 440;
        _logBox.Height = 170;

        Controls.AddRange(new Control[]
        {
            windowLabel, _windowCombo, _refreshButton,
            _selectButton, _statusLabel,
            sep,
            urlLabel, _toolUrlBox, _openToolButton,
            logLabel, _logBox,
        });
    }

    private void RefreshWindowList()
    {
        _windows = WindowCapture.EnumerateWindows()
            .Select(w => (w.Handle.ToInt64().ToString(), w.Title))
            .Prepend(("SCREEN", "(画面全体)"))
            .ToList();

        _windowCombo.Items.Clear();
        foreach (var (_, title) in _windows)
        {
            _windowCombo.Items.Add(title);
        }
        if (_windowCombo.Items.Count > 0)
        {
            _windowCombo.SelectedIndex = 0;
        }
        AppendLog($"ウィンドウ一覧を更新しました（{_windows.Count}件）");
    }

    private void SelectCurrentWindow()
    {
        var index = _windowCombo.SelectedIndex;
        if (index < 0 || index >= _windows.Count) return;

        var (handle, title) = _windows[index];
        _server.SelectWindow(handle, title);
        _statusLabel.Text = $"選択中: {title}";
        AppendLog($"キャプチャ対象を「{title}」に設定しました");

        // 自分のウィンドウが対象ウィンドウに重なって写り込まないよう、選択したら最小化する
        WindowState = FormWindowState.Minimized;
    }

    private void OpenTool()
    {
        try
        {
            Process.Start(new ProcessStartInfo(ToolUrl.AbsoluteUri) { UseShellExecute = true });
            AppendLog($"ツールを開きました: {ToolUrl}");
        }
        catch (Exception ex)
        {
            AppendLog($"ツールを開けませんでした: {ex.Message}");
        }
    }

    private void AppendLog(string message)
    {
        void Do()
        {
            _logBox.Items.Add($"{DateTime.Now:HH:mm:ss}  {message}");
            _logBox.TopIndex = Math.Max(0, _logBox.Items.Count - 1);
        }

        if (_logBox.IsHandleCreated && _logBox.InvokeRequired)
        {
            _logBox.Invoke(Do);
        }
        else
        {
            Do();
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        _server.Dispose();
        base.OnFormClosing(e);
    }
}
