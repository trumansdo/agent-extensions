#!/usr/bin/env python3
"""
黄金价格监控脚本
定时获取上海金基准价，记录到 CSV 文件，短期涨跌幅超阈值时发送 Windows 通知。

依赖：pip install akshare
"""

import csv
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
DATA_FILE = Path(__file__).parent / "gold_prices.csv"

# 轮询间隔（秒），建议 >= 60，避免频繁请求
CHECK_INTERVAL: int = 60

# 短期窗口（分钟），在此时间窗口内检查涨跌幅
SHORT_TERM_MINUTES: int = 10

# 涨跌幅告警阈值（10分钟内绝对变化超过此金额触发告警，单位：元）
PRICE_ALERT_ABS_CHANGE: float = 2.0

# 一小时趋势告警配置
TREND_HOUR_MINUTES: int = 60  # 趋势检测窗口（分钟）
TREND_HOUR_R2_MIN: float = 0.6  # 线性回归 R² 最低阈值（趋势显著性）
TREND_HOUR_CHANGE_MIN: float = 3.0  # 一小时趋势线最小变化（元）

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

        # 获取今日 OHLC 数据（用于异常检测和日内涨跌判断）
        daily_open, daily_high, daily_low = _get_daily_ohlc()

        # 价格合理性校验
        if not _validate_price(price, daily_low, daily_high):
            bounds_str = (
                f"今日区间: [{daily_low}, {daily_high}]"
                if daily_low is not None
                else "今日区间: 获取失败"
            )
            print(
                f"[{_now()}] ⚠️ 价格异常 (¥{price:.2f})，已丢弃。"
                f"{bounds_str}, 原始列: {list(df.columns)}, 行数据: {dict(row)}"
            )
            return None

        return {"price": price, "name": name, "update_time": update_time}

    except ImportError:
        print(f"[{_now()}] ❌ 请先安装 akshare: pip install akshare")
        sys.exit(1)
    except Exception as e:
        print(f"[{_now()}] ❌ 获取价格失败: {e}")
        return None


def _get_daily_ohlc() -> tuple[Optional[float], Optional[float], Optional[float]]:
    """
    从 akshare 获取 Au99.99 今日开盘价、最高价、最低价。
    失败时返回 (None, None, None)，由调用方降级处理。
    """
    try:
        import akshare as ak

        hist = ak.spot_hist_sge("Au99.99")
        if hist is None or hist.empty:
            return None, None, None

        today_row = hist.iloc[-1]
        open_p = float(today_row["open"])
        high = float(today_row["high"])
        low = float(today_row["low"])
        if open_p > 0 and low > 0 and high > 0 and low <= high:
            return open_p, high, low
    except Exception:
        pass
    return None, None, None


def _validate_price(
    price: float,
    daily_low: Optional[float],
    daily_high: Optional[float],
    max_deviation_pct: float = 1.0,
    mad_multiplier: float = 5.0,
) -> bool:
    """
    多层校验过滤异常价格（不依赖外部 API 也能工作）：
    1. 与上一条价格偏差 > max_deviation_pct% → 可疑
    2. 偏离历史中位数超过 mad_multiplier × MAD → 异常
    3. 超出今日 [low, high] 区间（API 可用时）→ 辅助确认

    规则：条件1+2 同时触发则拒绝；条件3 可用时条件1+3 同时触发也拒绝。
    """
    records = load_records()
    last_price = records[-1]["price"] if records else None

    # 条件1：与上一条价格的偏差
    deviation_ok = True
    if last_price is not None and last_price > 0:
        deviation = abs(price - last_price) / last_price * 100
        deviation_ok = deviation <= max_deviation_pct

    # 条件2：基于历史数据的 MAD 异常检测
    mad_ok = True
    if len(records) >= 10:
        recent = [r["price"] for r in records[-30:]]
        mad_ok = _within_mad(price, recent, mad_multiplier)

    # 条件3：今日区间（API 可用时）
    bounds_ok = True
    if daily_low is not None and daily_high is not None:
        bounds_ok = daily_low <= price <= daily_high

    # 核心逻辑：偏差 + MAD 双重异常 → 拒绝
    if len(records) >= 10:
        if not deviation_ok and not mad_ok:
            return False

    # API 区间可用时：偏差 + 超出区间 → 也拒绝
    if daily_low is not None:
        if not deviation_ok and not bounds_ok:
            return False

    # 仅偏差异常但 MAD 正常 → 放行（可能是真实跳变）
    # 仅 MAD 异常但偏差正常 → 放行（可能是缓慢漂移）
    return True


def _within_mad(
    value: float, data: list[float], multiplier: float = 5.0
) -> bool:
    """
    检查 value 是否在 data 的 median ± multiplier × MAD 范围内。
    MAD = Median Absolute Deviation，对异常值鲁棒。
    """
    if len(data) < 5:
        return True

    sorted_data = sorted(data)
    n = len(sorted_data)
    median = sorted_data[n // 2] if n % 2 == 1 else (
        sorted_data[n // 2 - 1] + sorted_data[n // 2]
    ) / 2

    abs_deviations = sorted(abs(x - median) for x in data)
    mad = abs_deviations[n // 2] if n % 2 == 1 else (
        abs_deviations[n // 2 - 1] + abs_deviations[n // 2]
    ) / 2

    if mad == 0:
        return value == median

    return abs(value - median) <= multiplier * mad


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
    """从 CSV 文件加载历史记录。"""
    if not DATA_FILE.exists():
        return []
    try:
        with open(DATA_FILE, "r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            records = []
            for row in reader:
                records.append({
                    "timestamp": row["timestamp"],
                    "price": float(row["price"]),
                    "name": row["name"],
                })
            return records
    except (OSError, KeyError, ValueError) as e:
        print(f"[{_now()}] ⚠️ 读取数据文件失败: {e}")
        return []


def save_records(records: list[dict]) -> None:
    """保存记录到 CSV 文件，超出上限时截断旧数据。"""
    if len(records) > MAX_RECORDS:
        records = records[-MAX_RECORDS:]
    try:
        with open(DATA_FILE, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=["timestamp", "price", "name"])
            writer.writeheader()
            writer.writerows(records)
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
    双条件告警：
    A. 10分钟急变 — 价格绝对变化 ≥ PRICE_ALERT_ABS_CHANGE 元
    B. 1小时持续趋势 — 线性回归 R² ≥ TREND_HOUR_R2_MIN 且趋势变化 ≥ TREND_HOUR_CHANGE_MIN 元
    任一满足即触发。
    """
    records = load_records()
    if len(records) < 2:
        return None

    now = datetime.now()

    # ---- 条件A：10分钟急变 ----
    cutoff_short = now - timedelta(minutes=SHORT_TERM_MINUTES)
    window_short = [
        r for r in records
        if datetime.fromisoformat(r["timestamp"]) >= cutoff_short
    ]

    alert_a = None
    if len(window_short) >= 2:
        price_ago = window_short[0]["price"]
        abs_change = current_price - price_ago
        if abs(abs_change) >= PRICE_ALERT_ABS_CHANGE:
            alert_a = {
                "type": "急变",
                "direction": "📈 上涨" if abs_change > 0 else "📉 下跌",
                "abs_change": round(abs_change, 2),
                "ref_price": round(price_ago, 2),
                "ref_time": window_short[0]["timestamp"],
                "window_minutes": SHORT_TERM_MINUTES,
            }

    # ---- 条件B：1小时持续趋势 ----
    cutoff_hour = now - timedelta(minutes=TREND_HOUR_MINUTES)
    window_hour = [
        r for r in records
        if datetime.fromisoformat(r["timestamp"]) >= cutoff_hour
    ]

    alert_b = None
    if len(window_hour) >= 6:  # 至少6个采样点（60min/10min≈6）
        timestamps = [
            datetime.fromisoformat(r["timestamp"]).timestamp()
            for r in window_hour
        ]
        prices = [r["price"] for r in window_hour]

        slope, intercept, r2 = _linear_regression_with_r2(timestamps, prices)
        if slope is not None and r2 is not None:
            t_start = timestamps[0]
            t_end = timestamps[-1]
            trend_start = slope * t_start + intercept
            trend_end = slope * t_end + intercept
            trend_change = trend_end - trend_start

            if r2 >= TREND_HOUR_R2_MIN and abs(trend_change) >= TREND_HOUR_CHANGE_MIN:
                alert_b = {
                    "type": "持续趋势",
                    "direction": "📈 上涨" if trend_change > 0 else "📉 下跌",
                    "trend_change": round(trend_change, 2),
                    "r2": round(r2, 3),
                    "ref_price": round(trend_start, 2),
                    "ref_time": window_hour[0]["timestamp"],
                    "window_minutes": TREND_HOUR_MINUTES,
                }

    # ---- 合并结果 ----
    alert = alert_a or alert_b
    if alert is None:
        return None

    # 如果两个条件同时触发，优先用急变（更及时）
    if alert_a and alert_b:
        alert = alert_a
        alert["also_trend"] = True  # 标记同时有一小时趋势

    # 补充日内涨跌参考
    daily_open, _, _ = _get_daily_ohlc()
    if daily_open is not None and daily_open > 0:
        alert["intraday_pct"] = round(
            (current_price - daily_open) / daily_open * 100, 3
        )
        alert["daily_open"] = round(daily_open, 2)

    alert["current_price"] = round(current_price, 2)
    return alert


def _linear_regression_with_r2(
    x: list[float], y: list[float]
) -> tuple[Optional[float], Optional[float], Optional[float]]:
    """
    最小二乘法线性回归 y = slope * x + intercept，同时返回 R²。
    返回 (slope, intercept, r2)，数据不足时返回 (None, None, None)。
    """
    n = len(x)
    if n < 3:
        return None, None, None

    mean_x = sum(x) / n
    mean_y = sum(y) / n

    numerator = sum((xi - mean_x) * (yi - mean_y) for xi, yi in zip(x, y))
    denominator = sum((xi - mean_x) ** 2 for xi in x)

    if denominator == 0:
        return None, None, None

    slope = numerator / denominator
    intercept = mean_y - slope * mean_x

    # R² = 1 - SS_res / SS_tot
    ss_res = sum(
        (yi - (slope * xi + intercept)) ** 2 for xi, yi in zip(x, y)
    )
    ss_tot = sum((yi - mean_y) ** 2 for yi in y)
    r2 = 1 - (ss_res / ss_tot) if ss_tot > 0 else 0.0

    return slope, intercept, r2


# ============================================================
# 桌面弹窗通知（ctypes Win32 API，零依赖，100% 可控）
# ============================================================


def send_notification(alert: dict) -> None:
    """发送桌面弹窗通知（ctypes Win32 右下角弹窗 + 系统提示音）。"""
    import subprocess
    import winsound

    alert_type = alert.get("type", "异动")
    title = f"⚠️ 黄金价格{alert['direction']}告警 ({alert_type})"

    lines = [f"当前价格: ¥{alert['current_price']}/克"]

    if alert_type == "急变":
        lines.append(
            f"{alert['window_minutes']}分钟变化: {alert['abs_change']:+.2f} 元"
            f" (基准 ¥{alert['ref_price']}/克)"
        )
    elif alert_type == "持续趋势":
        lines.append(
            f"{alert['window_minutes']}分钟趋势: {alert['trend_change']:+.2f} 元"
            f" (R²={alert['r2']:.2f}, 基准 ¥{alert['ref_price']}/克)"
        )

    if alert.get("also_trend"):
        lines.append("⚠️ 同时满足一小时持续趋势")

    if alert.get("intraday_pct") is not None and alert.get("daily_open") is not None:
        lines.append(
            f"日内涨跌: {alert['intraday_pct']:+.3f}%"
            f" (今开 ¥{alert['daily_open']}/克)"
        )

    msg = "\n".join(lines)

    # 播放系统提示音（主进程）
    try:
        winsound.MessageBeep(0x00000030)  # MB_ICONEXCLAMATION
    except Exception:
        pass

    # 启动独立弹窗子进程
    try:
        alert_script = Path(__file__).parent / "_alert_window.py"
        subprocess.Popen(
            [sys.executable, str(alert_script), title, msg, "5"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        print(
            f"[{_now()}] 🔔 弹窗通知已弹出: "
            f"{alert['direction']} ({alert_type})"
        )
    except Exception as e:
        print(f"[{_now()}] ❌ 弹窗启动失败: {e}")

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
    print(f"   急变阈值: ±{PRICE_ALERT_ABS_CHANGE} 元 / {SHORT_TERM_MINUTES} 分钟")
    print(f"   趋势阈值: R²≥{TREND_HOUR_R2_MIN}, 变化≥{TREND_HOUR_CHANGE_MIN} 元 / {TREND_HOUR_MINUTES} 分钟")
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

            # 2. 记录到 CSV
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
