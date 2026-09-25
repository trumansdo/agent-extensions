"""
黄金价格监控 - 桌面弹窗子进程
纯 Win32 API (ctypes) 实现，零外部依赖，100% 可控。
用法: python _alert_window.py "标题" "消息" [持续时间秒数]
"""
import ctypes
import ctypes.wintypes
import sys
import time

# Win32 常量
WM_PAINT = 0x000F
WM_TIMER = 0x0113
WM_DESTROY = 0x0002
WM_CTLCOLORSTATIC = 0x0138
WS_POPUP = 0x80000000
WS_VISIBLE = 0x10000000
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
CW_USEDEFAULT = 0x80000000
DT_LEFT = 0x0000
DT_WORDBREAK = 0x0010
COLOR_WINDOW = 5
COLOR_BTNFACE = 15

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
kernel32 = ctypes.windll.kernel32

# 设置 DefWindowProcW 参数类型（64位兼容）
user32.DefWindowProcW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_ulonglong, ctypes.c_longlong]
user32.DefWindowProcW.restype = ctypes.c_longlong

# 结构体定义
WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_longlong, ctypes.c_void_p, ctypes.c_uint, ctypes.c_ulonglong, ctypes.c_longlong)

class WNDCLASSEXW(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint),
        ("style", ctypes.c_uint),
        ("lpfnWndProc", WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", ctypes.c_void_p),
        ("hIcon", ctypes.c_void_p),
        ("hCursor", ctypes.c_void_p),
        ("hbrBackground", ctypes.c_void_p),
        ("lpszMenuName", ctypes.wintypes.LPCWSTR),
        ("lpszClassName", ctypes.wintypes.LPCWSTR),
        ("hIconSm", ctypes.c_void_p),
    ]

class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]

class PAINTSTRUCT(ctypes.Structure):
    _fields_ = [
        ("hdc", ctypes.c_void_p),
        ("fErase", ctypes.c_int),
        ("rcPaint", RECT),
        ("fRestore", ctypes.c_int),
        ("fIncUpdate", ctypes.c_int),
        ("rgbReserved", ctypes.c_byte * 32),
    ]

# 全局变量（窗口过程中使用）
g_title = ""
g_msg = ""
g_duration_s = 4
g_title_brush = None
g_body_brush = None
g_title_font = None
g_body_font = None


@WNDPROC
def wnd_proc(hwnd, msg, wparam, lparam):
    global g_title_brush, g_body_brush, g_title_font, g_body_font

    if msg == WM_TIMER:
        user32.DestroyWindow(hwnd)
        user32.PostQuitMessage(0)
        return 0

    elif msg == WM_PAINT:
        ps = PAINTSTRUCT()
        hdc = user32.BeginPaint(hwnd, ctypes.byref(ps))

        # 获取窗口尺寸
        rect = RECT()
        user32.GetClientRect(hwnd, ctypes.byref(rect))
        ww = rect.right - rect.left
        wh = rect.bottom - rect.top

        # 绘制标题栏背景
        title_rect = RECT()
        title_rect.left = 0
        title_rect.top = 0
        title_rect.right = ww
        title_rect.bottom = 32
        user32.FillRect(hdc, ctypes.byref(title_rect), g_title_brush)

        # 绘制标题文字
        old_font = gdi32.SelectObject(hdc, g_title_font)
        gdi32.SetBkMode(hdc, 1)  # TRANSPARENT
        gdi32.SetTextColor(hdc, 0x00FFFFFF)  # 白色
        text_rect = RECT()
        text_rect.left = 12
        text_rect.top = 4
        text_rect.right = ww - 12
        text_rect.bottom = 32
        user32.DrawTextW(hdc, g_title, -1, ctypes.byref(text_rect), DT_LEFT)

        # 绘制消息体背景
        body_rect = RECT()
        body_rect.left = 0
        body_rect.top = 32
        body_rect.right = ww
        body_rect.bottom = wh
        user32.FillRect(hdc, ctypes.byref(body_rect), g_body_brush)

        # 绘制消息文字
        gdi32.SelectObject(hdc, g_body_font)
        gdi32.SetTextColor(hdc, 0x00F0ECEC)  # 浅灰白
        text_rect2 = RECT()
        text_rect2.left = 14
        text_rect2.top = 42
        text_rect2.right = ww - 14
        text_rect2.bottom = wh - 10
        user32.DrawTextW(hdc, g_msg, -1, ctypes.byref(text_rect2), DT_LEFT | DT_WORDBREAK)

        gdi32.SelectObject(hdc, old_font)
        user32.EndPaint(hwnd, ctypes.byref(ps))
        return 0

    elif msg == WM_DESTROY:
        user32.PostQuitMessage(0)
        return 0

    return user32.DefWindowProcW(hwnd, msg, wparam, lparam)


def show_alert(title: str, msg: str, duration_s: int = 4):
    global g_title, g_msg, g_duration_s, g_title_brush, g_body_brush, g_title_font, g_body_font

    g_title = title
    g_msg = msg
    g_duration_s = duration_s

    hinstance = kernel32.GetModuleHandleW(None)

    # 创建画刷
    g_title_brush = gdi32.CreateSolidBrush(0x003C4CE7)  # #e74c3c → BGR
    g_body_brush = gdi32.CreateSolidBrush(0x002E1A1A)   # #1a1a2e → BGR

    # 创建字体
    g_title_font = gdi32.CreateFontW(
        20, 0, 0, 0, 700, 0, 0, 0, 0, 0, 0, 0, 0, "Microsoft YaHei"
    )
    g_body_font = gdi32.CreateFontW(
        18, 0, 0, 0, 400, 0, 0, 0, 0, 0, 0, 0, 0, "Microsoft YaHei"
    )

    # 注册窗口类
    class_name = "GoldAlertWindow"
    wc = WNDCLASSEXW()
    wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
    wc.lpfnWndProc = wnd_proc
    wc.hInstance = hinstance
    wc.hCursor = user32.LoadCursorW(0, 32512)  # IDC_ARROW
    wc.hbrBackground = g_body_brush
    wc.lpszClassName = class_name

    atom = user32.RegisterClassExW(ctypes.byref(wc))
    if not atom:
        # 可能已注册，尝试直接创建窗口
        pass

    # 计算右下角位置
    screen_w = user32.GetSystemMetrics(0)  # SM_CXSCREEN
    screen_h = user32.GetSystemMetrics(1)  # SM_CYSCREEN
    ww, wh = 320, 140
    x = screen_w - ww - 20
    y = screen_h - wh - 60

    # 创建窗口
    hwnd = user32.CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
        class_name,
        "",
        WS_POPUP | WS_VISIBLE,
        x, y, ww, wh,
        0, 0, hinstance, 0
    )

    if not hwnd:
        return False

    # 显示窗口
    user32.ShowWindow(hwnd, 1)  # SW_SHOWNORMAL
    user32.UpdateWindow(hwnd)

    # 设置定时器（毫秒）
    user32.SetTimer(hwnd, 1, duration_s * 1000, 0)

    # 消息循环
    msg_struct = ctypes.wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(msg_struct), 0, 0, 0) > 0:
        user32.TranslateMessage(ctypes.byref(msg_struct))
        user32.DispatchMessageW(ctypes.byref(msg_struct))

    # 清理
    gdi32.DeleteObject(g_title_brush)
    gdi32.DeleteObject(g_body_brush)
    gdi32.DeleteObject(g_title_font)
    gdi32.DeleteObject(g_body_font)

    return True


if __name__ == "__main__":
    title = sys.argv[1] if len(sys.argv) > 1 else "测试通知"
    msg = sys.argv[2] if len(sys.argv) > 2 else "这是一条测试消息"
    duration = int(sys.argv[3]) if len(sys.argv) > 3 else 4

    show_alert(title, msg, duration)
