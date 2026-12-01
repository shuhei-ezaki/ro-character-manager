using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Windows.Foundation.Metadata;
using Windows.Graphics;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

namespace RoCaptureApp;

/// <summary>
/// Windows Graphics Capture による、ウィンドウ単体の取り込み。
/// デスクトップの切り抜きと違い、他のウィンドウが手前に重なっていても
/// 対象ウィンドウの中身だけが取れる。DirectX描画のゲームでも動く。
/// </summary>
internal sealed class WindowCaptureSession : IDisposable
{
    private static readonly Guid ID3D11Texture2DIid = new("6f15aaf2-d208-4e89-9ab4-489535d34f9c");

    private readonly ID3D11Device _device;
    private readonly ID3D11DeviceContext _context;
    private readonly IDirect3DDevice _winrtDevice;
    private readonly GraphicsCaptureItem _item;
    private readonly GraphicsCaptureSession _session;
    private readonly object _gate = new();

    private Direct3D11CaptureFramePool _framePool;
    private SizeInt32 _poolSize;
    private Bitmap? _latest;
    private bool _disposed;

    public bool IsClosed { get; private set; }

    /// <summary>フレーム取り込み中に起きた最後のエラー(診断用)。</summary>
    public string? LastError { get; private set; }

    public int FrameCount { get; private set; }

    /// <summary>Windows11のキャプチャ枠線を消せたか。</summary>
    public bool BorderSuppressed { get; private set; }

    private DateTime? _lastFrameAt;

    /// <summary>最後にフレームを取り込んでからの経過ミリ秒。1枚も無ければ null。</summary>
    public double? LastFrameAgeMs =>
        _lastFrameAt == null ? null : (DateTime.UtcNow - _lastFrameAt.Value).TotalMilliseconds;

    public static bool IsSupported
    {
        get
        {
            try
            {
                return GraphicsCaptureSession.IsSupported();
            }
            catch
            {
                return false;
            }
        }
    }

    public WindowCaptureSession(IntPtr hWnd)
    {
        D3D11.D3D11CreateDevice(
            null,
            DriverType.Hardware,
            DeviceCreationFlags.BgraSupport,
            new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0, FeatureLevel.Level_10_1, FeatureLevel.Level_10_0 },
            out _device,
            out _context).CheckError();

        using (var dxgiDevice = _device.QueryInterface<IDXGIDevice>())
        {
            _winrtDevice = WgcInterop.CreateDirect3DDevice(dxgiDevice.NativePointer);
        }

        _item = WgcInterop.CreateItemForWindow(hWnd);
        _item.Closed += (_, _) => IsClosed = true;

        _poolSize = _item.Size;
        _framePool = Direct3D11CaptureFramePool.CreateFreeThreaded(
            _winrtDevice,
            DirectXPixelFormat.B8G8R8A8UIntNormalized,
            2,
            _poolSize);
        _framePool.FrameArrived += OnFrameArrived;

        _session = _framePool.CreateCaptureSession(_item);
        BorderSuppressed = TrySuppressCaptureChrome(_session);
        _session.StartCapture();
    }

    /// <summary>マウスカーソルの写り込みと、Windows11の黄色い枠線を可能なら消す。</summary>
    private static bool TrySuppressCaptureChrome(GraphicsCaptureSession session)
    {
        try
        {
            if (ApiInformation.IsPropertyPresent("Windows.Graphics.Capture.GraphicsCaptureSession", "IsCursorCaptureEnabled"))
            {
                session.IsCursorCaptureEnabled = false;
            }
        }
        catch
        {
            // 設定できない環境ではそのまま続行する
        }

        try
        {
            if (ApiInformation.IsPropertyPresent("Windows.Graphics.Capture.GraphicsCaptureSession", "IsBorderRequired"))
            {
                session.IsBorderRequired = false;
                return true;
            }
        }
        catch
        {
            // 枠線の抑止が許可されていない環境ではそのまま続行する
        }

        return false;
    }

    private void OnFrameArrived(Direct3D11CaptureFramePool sender, object args)
    {
        if (_disposed) return;

        // WinRTのイベントハンドラ内で例外を投げると握り潰されて原因が分からなくなるため、
        // ここで捕まえて記録しておく。
        try
        {
            FrameCount++;

            using var frame = sender.TryGetNextFrame();
            if (frame == null) return;

            if (frame.ContentSize.Width != _poolSize.Width || frame.ContentSize.Height != _poolSize.Height)
            {
                _poolSize = frame.ContentSize;
                sender.Recreate(_winrtDevice, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, _poolSize);
                return;
            }

            var bitmap = ToBitmap(frame);
            if (bitmap == null) return;

            lock (_gate)
            {
                _latest?.Dispose();
                _latest = bitmap;
                _lastFrameAt = DateTime.UtcNow;
            }
        }
        catch (Exception ex)
        {
            LastError = $"{ex.GetType().Name}: {ex.Message}";
        }
    }

    private Bitmap? ToBitmap(Direct3D11CaptureFrame frame)
    {
        var texturePtr = WgcInterop.GetDxgiInterface(frame.Surface, ID3D11Texture2DIid);
        using var texture = new ID3D11Texture2D(texturePtr);
        var description = texture.Description;

        var width = Math.Min((int)description.Width, frame.ContentSize.Width);
        var height = Math.Min((int)description.Height, frame.ContentSize.Height);
        if (width <= 0 || height <= 0) return null;

        description.Usage = ResourceUsage.Staging;
        description.BindFlags = BindFlags.None;
        description.CPUAccessFlags = CpuAccessFlags.Read;
        description.MiscFlags = ResourceOptionFlags.None;

        using var staging = _device.CreateTexture2D(description);
        _context.CopyResource(staging, texture);

        var map = _context.Map(staging, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None);
        try
        {
            var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            var bits = bitmap.LockBits(
                new Rectangle(0, 0, width, height),
                ImageLockMode.WriteOnly,
                PixelFormat.Format32bppArgb);
            try
            {
                unsafe
                {
                    var src = (byte*)map.DataPointer;
                    var dst = (byte*)bits.Scan0;
                    var rowBytes = (uint)width * 4;
                    for (var y = 0; y < height; y++)
                    {
                        Buffer.MemoryCopy(src + y * map.RowPitch, dst + y * bits.Stride, rowBytes, rowBytes);
                    }
                }
            }
            finally
            {
                bitmap.UnlockBits(bits);
            }
            return bitmap;
        }
        finally
        {
            _context.Unmap(staging, 0);
        }
    }

    /// <summary>直近に取り込めたフレームの複製を返す。まだ1枚も届いていなければ null。</summary>
    public Bitmap? TryGetLatest()
    {
        lock (_gate)
        {
            return _latest == null ? null : new Bitmap(_latest);
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;

        try { _framePool.FrameArrived -= OnFrameArrived; } catch { }
        try { _session.Dispose(); } catch { }
        try { _framePool.Dispose(); } catch { }

        lock (_gate)
        {
            _latest?.Dispose();
            _latest = null;
        }

        _context.Dispose();
        _device.Dispose();

        if (_winrtDevice is IDisposable disposableDevice)
        {
            disposableDevice.Dispose();
        }
    }
}
