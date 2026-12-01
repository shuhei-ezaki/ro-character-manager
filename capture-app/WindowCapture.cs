using System.Diagnostics;
using System.Drawing.Imaging;

namespace RoCaptureApp;

internal record WindowInfo(IntPtr Handle, string Title);

internal static class WindowCapture
{
    /// <summary>自分自身のプロセスは除外して、タイトル付きの可視ウィンドウを列挙する。</summary>
    public static List<WindowInfo> EnumerateWindows()
    {
        var result = new List<WindowInfo>();
        var selfHandle = Process.GetCurrentProcess().MainWindowHandle;

        NativeMethods.EnumWindows((hWnd, _) =>
        {
            if (hWnd == selfHandle) return true;
            if (!NativeMethods.IsWindowVisible(hWnd)) return true;
            if (NativeMethods.IsIconic(hWnd)) return true;

            var title = NativeMethods.GetWindowTitle(hWnd);
            if (string.IsNullOrWhiteSpace(title)) return true;

            if (!NativeMethods.GetWindowRect(hWnd, out var rect)) return true;
            if (rect.Width <= 0 || rect.Height <= 0) return true;

            result.Add(new WindowInfo(hWnd, title));
            return true;
        }, IntPtr.Zero);

        return result;
    }

    /// <summary>
    /// デスクトップの合成済み画面をウィンドウ矩形で切り出す、旧方式のキャプチャ。
    /// Windows Graphics Capture が使えない場合のフォールバック。
    /// 他のウィンドウが手前に重なっていると、その内容が写り込む点に注意。
    /// (RagnarokはDirectX描画のため PrintWindow では白紙になることを確認済み)
    /// </summary>
    public static Bitmap? CaptureByScreenCopy(IntPtr hWnd)
    {
        if (!NativeMethods.IsWindow(hWnd)) return null;
        if (!NativeMethods.GetWindowRect(hWnd, out var rect)) return null;

        int width = rect.Width;
        int height = rect.Height;
        if (width <= 0 || height <= 0) return null;

        var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        using var graphics = Graphics.FromImage(bitmap);
        graphics.CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(width, height));
        return bitmap;
    }

    /// <summary>プライマリモニタ全体をキャプチャする(「画面全体」選択時のフォールバック)。</summary>
    public static Bitmap CaptureScreen()
    {
        var bounds = Screen.PrimaryScreen!.Bounds;
        var bitmap = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppArgb);
        using var graphics = Graphics.FromImage(bitmap);
        graphics.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size);
        return bitmap;
    }
}
