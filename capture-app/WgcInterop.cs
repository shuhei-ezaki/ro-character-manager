using System.Runtime.InteropServices;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX.Direct3D11;

namespace RoCaptureApp;

/// <summary>
/// Windows Graphics Capture を使うために必要なCOM/WinRTの相互運用まわり。
/// C#のprojectionには出てこないファクトリ系のインターフェースを手で定義している。
/// </summary>
internal static class WgcInterop
{
    private static readonly Guid GraphicsCaptureItemIid = new("79C3F95B-31F7-4EC2-A464-632EF5D30760");
    private static readonly Guid GraphicsCaptureItemInteropIid = new("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356");

    [ComImport]
    [Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        IntPtr CreateForWindow([In] IntPtr window, [In] ref Guid iid);
        IntPtr CreateForMonitor([In] IntPtr monitor, [In] ref Guid iid);
    }

    private static readonly Guid Direct3DDxgiInterfaceAccessIid = new("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1");

    [DllImport("combase.dll", CharSet = CharSet.Unicode)]
    private static extern int WindowsCreateString(
        [MarshalAs(UnmanagedType.LPWStr)] string sourceString,
        int length,
        out IntPtr hstring);

    [DllImport("combase.dll")]
    private static extern int WindowsDeleteString(IntPtr hstring);

    [DllImport("combase.dll")]
    private static extern int RoGetActivationFactory(
        IntPtr activatableClassId,
        [In] ref Guid iid,
        [Out][MarshalAs(UnmanagedType.IUnknown)] out object factory);

    [DllImport("d3d11.dll", EntryPoint = "CreateDirect3D11DeviceFromDXGIDevice", SetLastError = true)]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

    /// <summary>指定ウィンドウのキャプチャ対象(GraphicsCaptureItem)を作る。</summary>
    public static GraphicsCaptureItem CreateItemForWindow(IntPtr hWnd)
    {
        var className = "Windows.Graphics.Capture.GraphicsCaptureItem";
        Marshal.ThrowExceptionForHR(WindowsCreateString(className, className.Length, out var hstring));
        try
        {
            var interopIid = GraphicsCaptureItemInteropIid;
            Marshal.ThrowExceptionForHR(RoGetActivationFactory(hstring, ref interopIid, out var factory));

            var interop = (IGraphicsCaptureItemInterop)factory;
            var itemIid = GraphicsCaptureItemIid;
            var itemPtr = interop.CreateForWindow(hWnd, ref itemIid);
            try
            {
                return GraphicsCaptureItem.FromAbi(itemPtr);
            }
            finally
            {
                Marshal.Release(itemPtr);
            }
        }
        finally
        {
            WindowsDeleteString(hstring);
        }
    }

    /// <summary>
    /// キャプチャしたWinRTのサーフェスから、中身のDXGI/D3D11インターフェース(ID3D11Texture2Dなど)を取り出す。
    /// CsWinRTのオブジェクトは [ComImport] インターフェースに直接キャストできないため、
    /// ABIポインタを取ってQueryInterfaceし、vtable経由でGetInterfaceを呼ぶ。
    /// 戻り値は呼び出し側がReleaseする必要がある。
    /// </summary>
    public static unsafe IntPtr GetDxgiInterface(IDirect3DSurface surface, Guid interfaceIid)
    {
        var surfacePtr = WinRT.MarshalInspectable<IDirect3DSurface>.FromManaged(surface);
        try
        {
            var accessIid = Direct3DDxgiInterfaceAccessIid;
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(surfacePtr, ref accessIid, out var accessPtr));
            try
            {
                // IDirect3DDxgiInterfaceAccess の vtable: 0:QueryInterface 1:AddRef 2:Release 3:GetInterface
                var vtable = *(IntPtr**)accessPtr;
                var getInterface = (delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)vtable[3];

                IntPtr result;
                Marshal.ThrowExceptionForHR(getInterface(accessPtr, &interfaceIid, &result));
                return result;
            }
            finally
            {
                Marshal.Release(accessPtr);
            }
        }
        finally
        {
            Marshal.Release(surfacePtr);
        }
    }

    /// <summary>D3D11のDXGIデバイスから、WinRT側で使えるIDirect3DDeviceを作る。</summary>
    public static IDirect3DDevice CreateDirect3DDevice(IntPtr dxgiDevice)
    {
        Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgiDevice, out var devicePtr));
        try
        {
            return WinRT.MarshalInterface<IDirect3DDevice>.FromAbi(devicePtr);
        }
        finally
        {
            Marshal.Release(devicePtr);
        }
    }
}
