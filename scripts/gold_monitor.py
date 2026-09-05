#!/usr/bin/env python3
"""
黄金价格监控脚本
定时获取上海金基准价，记录到 JSON 文件，短期涨跌幅超阈值时发送 Windows 通知。

依赖：pip install akshare winotify
"""

import json
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

# pip 自定义 target 目录兼容（部分环境 pip 配置了 global.target）
_PIP_TARGET = os.path.join(sys.prefix, "pip")
if os.path.isdir(_PIP_TARGET) and _PIP_TARGET not in sys.path:
    sys.path.insert(0, _PIP_TARGET)

# ============================================================
# 常量配置（按需修改）
# ============================================================

# 数据文件路径（脚本同目录）
DATA_FILE = Path(__file__).parent / "gold_prices.json"

# 轮询间隔（秒），建议 >= 60，避免频繁请求
CHECK_INTERVAL: int = 60

# 短期窗口（分钟），在此时间窗口内检查涨跌幅
SHORT_TERM_MINUTES: int = 10

# 涨跌幅告警阈值（百分比），超过此值触发 Windows 通知
PRICE_ALERT_THRESHOLD_PCT: float = 0.5

# 数据文件最大保留条数（防止文件无限增长）
MAX_RECORDS: int = 10080  # 默认保留 7 天（按 60s 间隔）

# HTTP 代理（公司网络环境需配置，留空则不使用代理）
HTTP_PROXY: str = "http://10.89.122.10:13873"
HTTPS_PROXY: str = "http://10.89.122.10:13873"

# 通知 App 名称
APP_NAME: str = "黄金价格监控"

# ============================================================
# 价格获取
# ============================================================


def fetch_gold_price() -> Optional[dict]:
    """
    获取上海黄金交易所 Au99.99 现货实时报价。
    返回 {"price": float, "name": str, "update_time": str} 或 None（获取失败）。
    """
    try:
        import akshare as ak

        # 上海金交所实时行情（含 Au99.99）
        df = ak.spot_quotations_sge()

        if df is None or df.empty:
            print(f"[{_now()}] ⚠️ spot_quotations_sge 返回空数据")
            return None

        # 筛选 Au99.99 品种的最新报价
        gold_col = _find_col(df, ["品种", "品种", "symbol"])
        price_col = _find_col(df, ["现价", "现价", "最新价", "price"])
        time_col = _find_col(df, ["更新时间", "更新时间", "时间", "update_time"])

        if gold_col:
            mask = df[gold_col].astype(str).str.contains("Au99.99", na=False)
            if mask.any():
                df = df[mask]

        if df.empty:
            print(f"[{_now()}] ⚠️ 未找到 Au99.99 品种")
            return None

        row = df.iloc[-1]  # 取最后一行（最新）
        price = float(row[price_col]) if price_col else float(row.iloc[2])
        name = str(row[gold_col]) if gold_col else "Au99.99"
        update_time = str(row[time_col]) if time_col else ""

        if price <= 0:
            print(f"[{_now()}] ⚠️ 获取到无效价格: {price}")
            return None

        return {"price": price, "name": name, "update_time": update_time}

    except ImportError:
        print(f"[{_now()}] ❌ 请先安装 akshare: pip install akshare")
        sys.exit(1)
    except Exception as e:
        print(f"[{_now()}] ❌ 获取价格失败: {e}")
        return None


def _find_col(df, candidates: list[str]) -> Optional[str]:
    """在 DataFrame 列名中查找匹配的列（处理编码问题）。"""
    for col in df.columns:
        for c in candidates:
            if c in col or col in c:
                return col
    return None


# ============================================================
# 数据持久化
# ============================================================


def load_records() -> list[dict]:
    """从 JSON 文件加载历史记录。"""
    if not DATA_FILE.exists():
        return []
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, list):
                return data
            return []
    except (json.JSONDecodeError, OSError) as e:
        print(f"[{_now()}] ⚠️ 读取数据文件失败: {e}")
        return []


def save_records(records: list[dict]) -> None:
    """保存记录到 JSON 文件，超出上限时截断旧数据。"""
    if len(records) > MAX_RECORDS:
        records = records[-MAX_RECORDS:]
    try:
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(records, f, ensure_ascii=False, indent=2)
    except OSError as e:
        print(f"[{_now()}] ❌ 写入数据文件失败: {e}")


def append_record(price: float, name: str) -> dict:
    """追加一条价格记录，返回新记录。"""
    records = load_records()
    now = datetime.now()
    record = {
        "timestamp": now.isoformat(timespec="seconds"),
        "price": round(price, 2),
        "name": name,
    }
    records.append(record)
    save_records(records)
    return record


# ============================================================
# 涨跌判断
# ============================================================


def check_alert(current_price: float) -> Optional[dict]:
    """
    检查短期窗口内涨跌幅是否超阈值。
    返回告警信息 dict 或 None。
    """
    records = load_records()
    if len(records) < 2:
        return None

    cutoff = datetime.now() - timedelta(minutes=SHORT_TERM_MINUTES)

    # 找到窗口内的最早记录
    window_records = [
        r
        for r in records
        if datetime.fromisoformat(r["timestamp"]) >= cutoff
    ]

    if len(window_records) < 2:
        return None

    ref_price = window_records[0]["price"]
    if ref_price <= 0:
        return None

    change_pct = (current_price - ref_price) / ref_price * 100

    if abs(change_pct) >= PRICE_ALERT_THRESHOLD_PCT:
        direction = "📈 上涨" if change_pct > 0 else "📉 下跌"
        return {
            "direction": direction,
            "change_pct": round(change_pct, 3),
            "current_price": round(current_price, 2),
            "ref_price": round(ref_price, 2),
            "ref_time": window_records[0]["timestamp"],
            "window_minutes": SHORT_TERM_MINUTES,
        }

    return None


# ============================================================
# Windows 通知
# ============================================================


def send_notification(alert: dict) -> None:
    """发送 Windows 原生通知。"""
    try:
        from winotify import Notification

        toast = Notification(
            app_id=APP_NAME,
            title=f"⚠️ 黄金价格{alert['direction']}告警",
            msg=(
                f"当前价格: ¥{alert['current_price']}/克\n"
                f"对比 {alert['window_minutes']} 分钟前 ({alert['ref_time']}): "
                f"¥{alert['ref_price']}/克\n"
                f"涨跌幅: {alert['change_pct']:+.3f}%"
            ),
            duration="short",
        )
        toast.show()
        print(
            f"[{_now()}] 🔔 通知已发送: "
            f"{alert['direction']} {alert['change_pct']:+.3f}%"
        )

    except ImportError:
        print(f"[{_now()}] ⚠️ 请先安装 winotify: pip install winotify")
        # 兜底：使用 PowerShell 弹窗
        _send_ps_notification(alert)
    except Exception as e:
        print(f"[{_now()}] ❌ 发送通知失败: {e}")
        _send_ps_notification(alert)


def _send_ps_notification(alert: dict) -> None:
    """兜底方案：PowerShell 弹窗通知。"""
    import subprocess

    msg = (
        f"黄金价格{alert['direction']}告警\\n"
        f"当前: {alert['current_price']}/克 | "
        f"涨跌幅: {alert['change_pct']:+.3f}%"
    )
    ps_cmd = (
        f'[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications,'
        f'ContentType = WindowsRuntime] > $null;'
        f'$template = [Windows.UI.Notifications.ToastNotificationManager]::'
        f'GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);'
        f'$template.GetElementsByTagName("text")[0].AppendChild('
        f'$template.CreateTextNode("⚠️ 黄金告警")) > $null;'
        f'$template.GetElementsByTagName("text")[1].AppendChild('
        f'$template.CreateTextNode("{msg}")) > $null;'
        f'$toast = [Windows.UI.Notifications.ToastNotification]::new($template);'
        f'[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier'
        f'("{APP_NAME}").Show($toast)'
    )
    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True,
            timeout=10,
        )
    except Exception:
        pass


# ============================================================
# 工具函数
# ============================================================


def _now() -> str:
    """当前时间字符串。"""
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def print_status(record: dict, count: int) -> None:
    """打印当前状态。"""
    print(
        f"[{_now()}] ✅ {record['name']}: "
        f"¥{record['price']}/克 | "
        f"已记录 {count} 条"
    )


# ============================================================
# 主循环
# ============================================================


def main() -> None:
    # 配置代理
    if HTTP_PROXY:
        os.environ["HTTP_PROXY"] = HTTP_PROXY
    if HTTPS_PROXY:
        os.environ["HTTPS_PROXY"] = HTTPS_PROXY

    print(f"[{_now()}] 🚀 {APP_NAME} 启动")
    print(f"   数据文件: {DATA_FILE}")
    print(f"   轮询间隔: {CHECK_INTERVAL}s")
    print(f"   告警阈值: ±{PRICE_ALERT_THRESHOLD_PCT}%")
    print(f"   短期窗口: {SHORT_TERM_MINUTES} 分钟")
    print(f"   最大记录: {MAX_RECORDS} 条")
    print("-" * 50)

    while True:
        try:
            # 1. 获取价格
            result = fetch_gold_price()
            if result is None:
                print(f"[{_now()}] ⏳ 等待下次重试...")
                time.sleep(CHECK_INTERVAL)
                continue

            price = result["price"]
            name = result["name"]

            # 2. 记录到 JSON
            record = append_record(price, name)
            records = load_records()
            print_status(record, len(records))

            # 3. 检查涨跌告警
            alert = check_alert(price)
            if alert:
                send_notification(alert)

        except KeyboardInterrupt:
            print(f"\n[{_now()}] 🛑 用户中断，退出")
            break
        except Exception as e:
            print(f"[{_now()}] ❌ 未预期错误: {e}")

        time.sleep(CHECK_INTERVAL)


if __name__ == "__main__":
    main()
