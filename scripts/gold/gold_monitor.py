#!/usr/bin/env python3
"""
Gold price monitor - CNY per gram.
Data: xaus.com (international gold, converted to CNY/g) + SGE (Shanghai benchmark).
Directional Z-Score detection: L1 pulse / L3 reversal + 52-week context.
依赖: pip install win11toast   (Toast 通知主通道；缺失时自动降级到 MessageBox)
"""
import argparse
import json
import os
import queue
import random
import re
import sqlite3
import sys
import threading
import time
import urllib.request
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

try:
    from win11toast import toast as _toast_api
    _TOAST_IMPORT_OK = True
except ImportError:
    _toast_api = None
    _TOAST_IMPORT_OK = False

_PIP_TARGET = os.path.join(sys.prefix, "pip")
if os.path.isdir(_PIP_TARGET) and _PIP_TARGET not in sys.path:
    sys.path.insert(0, _PIP_TARGET)

# ============================================================
# Config
# ============================================================

DB_FILE = Path(__file__).parent / "gold_series.db"
_FX_CACHE = {"rate": 6.69}   # spot 成功时更新

SCHEMA_PRICE = """
CREATE TABLE IF NOT EXISTS price (
    ts                INTEGER NOT NULL,
    source            TEXT    NOT NULL,
    price_cny_g       REAL    NOT NULL,
    xau_cny_oz        REAL,
    spot_usd_oz       REAL,
    per_gram_usd      REAL,
    per_kg_usd        REAL,
    fx_rate           REAL,
    fx_stale          INTEGER,
    silver_usd_oz     REAL,
    gold_silver_ratio REAL,
    xaut_usd          REAL,
    paxg_usd          REAL,
    btc_usd           REAL,
    open              REAL,
    high              REAL,
    low               REAL,
    data_status       TEXT,
    data_age          REAL,
    stale             INTEGER,
    data_ts           INTEGER,
    PRIMARY KEY (ts, source)
);
CREATE INDEX IF NOT EXISTS idx_price_ts ON price(ts);
"""

POLL_MIN: float = 10.0
POLL_MAX: float = 20.0

XAUS_SPOT: float = 60.0        # xaus spot poll
XAUS_INTRADAY: float = 120.0   # intraday baseline refresh (曾 600s)
XAUS_INTRADAY_HOURS: int = 24  # intraday 窗口小时数 (曾硬编码 6h)
XAUS_HISTORY: float = 3600.0   # 52w context refresh
SGE_INTERVAL_MIN: float = 180.0
SGE_INTERVAL_MAX: float = 300.0
SGE_MAX_AGE: float = 1200.0

# 非交易时段策略
NON_TRADING_MODE: str = "throttle"   # "halt" 完全停机 / "throttle" 降频运行
NON_TRADING_POLL: float = 300.0      # 降频模式下的轮询间隔（秒）

HTTP_PROXY: str = "http://10.89.122.10:13873"
HTTPS_PROXY: str = "http://10.89.122.10:13873"

ENFORCE_TRADING_HOURS: bool = True
TRADING_SLEEP: float = 60.0

APP_NAME: str = "Gold Monitor"

OZ_TO_GRAM = 31.1035

# ---- Notifier ----
NOTIFY_AUMID            = "local-gold-monitor"
NOTIFY_APP_NAME         = "Gold Monitor"
NOTIFY_ICON             = ""          # 可选 .ico 路径，空则用默认
NOTIFY_GROUP            = "gold-monitor"
NOTIFY_MIN_BUILD_URGENT = 19041       # build 低于此值，urgent 就地改为 alarm
NOTIFY_SCENARIO_MAP = {"short": "alarm", "long": "urgent"}
MSGBOX_MIN_GAP = 30.0
_msgbox_lock       = threading.Lock()
_msgbox_active     = False
_msgbox_last_close = 0.0

_NOTIFY = {
    "toast_ok":   False,
    "reason":     "not_initialized",
    "win_build":  0,
    "queue":      queue.Queue(),      # Toast 按钮/点击回写
    "last_error": None,
}

# ---- 检测状态（调整 2+4+6）----
# 已迁移到窗口框架，旧变量删除

# ============================================================
# SQLite
# ============================================================

def db_connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_FILE), timeout=10)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn

def db_init(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA_PRICE)
    conn.commit()

def db_append_price(conn: sqlite3.Connection, ts: int, source: str,
                    price_cny_g: float, **kwargs) -> None:
    cols = ["ts", "source", "price_cny_g"]
    vals = [ts, source, price_cny_g]
    for k in ["xau_cny_oz", "spot_usd_oz", "per_gram_usd", "per_kg_usd",
              "fx_rate", "fx_stale", "silver_usd_oz", "gold_silver_ratio",
              "xaut_usd", "paxg_usd", "btc_usd", "open", "high", "low",
              "data_status", "data_age", "stale", "data_ts"]:
        if k in kwargs:
            cols.append(k)
            vals.append(kwargs[k])
    placeholders = ",".join(["?"] * len(cols))
    sql = f"INSERT OR REPLACE INTO price ({','.join(cols)}) VALUES ({placeholders})"
    conn.execute(sql, vals)

def db_load_recent(conn: sqlite3.Connection, source: str, n: int) -> list[tuple[int, float]]:
    rows = conn.execute(
        "SELECT ts, price_cny_g FROM price WHERE source=? ORDER BY ts DESC LIMIT ?",
        (source, n),
    ).fetchall()
    rows.reverse()
    return [(int(r[0]), float(r[1])) for r in rows]

def db_count(conn: sqlite3.Connection, source: str) -> int:
    row = conn.execute("SELECT COUNT(*) FROM price WHERE source=?", (source,)).fetchone()
    return int(row[0]) if row else 0

def db_migrate_csv(conn: sqlite3.Connection) -> dict:
    """CSV → SQLite 迁移，幂等。"""
    ver = conn.execute("PRAGMA user_version").fetchone()[0]
    if ver != 0:
        return {"status": "skip", "reason": "already_migrated"}
    csv_path = Path(__file__).parent / "gold_prices.csv"
    if not csv_path.exists():
        return {"status": "skip", "reason": "no_csv"}

    import csv
    xaus_n = sge_n = skipped = 0
    rows_buf = []
    try:
        with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    ts = int(datetime.fromisoformat(row["timestamp"]).timestamp())
                    price = float(row["price"])
                    if price <= 0:
                        skipped += 1; continue
                except (ValueError, KeyError):
                    skipped += 1; continue

                src = row.get("source", "xaus")
                if src == "xaus":
                    xaus_n += 1
                    ds = row.get("data_state", "")
                    age = float(row["age_seconds"]) if row.get("age_seconds") else None
                    rows_buf.append((ts, "xaus_spot", price, ds, age))
                elif src == "sge":
                    sge_n += 1
                    o = float(row["sge_open"]) if row.get("sge_open") else None
                    h = float(row["sge_high"]) if row.get("sge_high") else None
                    l = float(row["sge_low"]) if row.get("sge_low") else None
                    rows_buf.append((ts, "sge", price, o, h, l))
                else:
                    skipped += 1

        conn.execute("BEGIN")
        for chunk_start in range(0, len(rows_buf), 1000):
            chunk = rows_buf[chunk_start:chunk_start + 1000]
            for r in chunk:
                if r[1] == "xaus_spot":
                    conn.execute(
                        "INSERT OR REPLACE INTO price(ts,source,price_cny_g,data_status,data_age) VALUES(?,?,?,?,?)",
                        r,
                    )
                else:
                    conn.execute(
                        "INSERT OR REPLACE INTO price(ts,source,price_cny_g,open,high,low) VALUES(?,?,?,?,?,?)",
                        r,
                    )
        conn.execute("PRAGMA user_version = 1")
        conn.commit()

        # Rename CSV
        bak = csv_path.with_suffix(".csv.bak")
        if bak.exists():
            bak = csv_path.with_suffix(f".csv.bak.{int(time.time())}")
        csv_path.rename(bak)

        return {"status": "ok", "xaus": xaus_n, "sge": sge_n, "skipped": skipped}
    except Exception:
        conn.execute("ROLLBACK")
        raise

# ============================================================
# 窗口框架
# ============================================================

WINDOWS = [
    ("1m",  1,  "spot"),  ("2m",  2,  "spot"),  ("3m",  3,  "spot"),
    ("5m",  5,  "spot"),  ("7m",  7,  "spot"),  ("10m", 10, "spot"),
    ("12m", 12, "spot"),  ("15m", 15, "spot"),  ("20m", 20, "spot"),
    ("30m", 30, "spot"),  ("45m", 45, "intraday"), ("1h", 60, "intraday"),
    ("2h",  120,"intraday"), ("4h", 240,"intraday"), ("1d", 1440,"daily"),
]
MIN_SAMPLES        = 50
QUANTILE_LOW       = 0.005
QUANTILE_HIGH      = 0.995
COOLDOWN_BY_WINDOW = {
    "1m": 60,   "2m": 90,   "3m": 120,  "5m": 180,
    "7m": 210,  "10m": 300, "12m": 360, "15m": 450,
    "20m": 600, "30m": 900, "45m": 1200,"1h": 1800,
    "2h": 3600, "4h": 5400, "1d": 7200,
}
SHORT_WINDOW_MAX   = 15

spot_history     = deque(maxlen=2000)
intraday_history = deque(maxlen=400)
daily_history    = deque(maxlen=200)
window_samples   = {w[0]: deque(maxlen=2000) for w in WINDOWS}
window_bounds    = {w[0]: None for w in WINDOWS}
_sge_cache = None
_db_conn = None

def init_histories(conn: sqlite3.Connection) -> None:
    """启动时从 DB 回填历史。"""
    spot_history.clear()
    for ts, p in db_load_recent(conn, "xaus_spot", 2000):
        spot_history.append((ts, p))

    intra_rows = db_load_recent(conn, "xaus_intraday", 400)
    if intra_rows:
        intraday_history.clear()
        intraday_history.extend(intra_rows)
    else:
        fresh = fetch_xaus_intraday(hours=XAUS_INTRADAY_HOURS)
        if fresh:
            intraday_history.clear()
            intraday_history.extend(fresh)

    daily_rows = db_load_recent(conn, "xaus_daily", 200)
    if daily_rows:
        daily_history.clear()
        for ts, p in daily_rows:
            daily_history.append((datetime.fromtimestamp(ts).strftime("%Y-%m-%d"), p))
    else:
        fresh = fetch_xaus_daily()
        if fresh:
            daily_history.clear()
            for d in fresh[-200:]:
                daily_history.append((datetime.fromtimestamp(d["ts"]).strftime("%Y-%m-%d"), d["close"]))

    for w_name, unit_min, src in WINDOWS:
        backfill_window_samples(w_name, unit_min, src)

def backfill_window_samples(w_name: str, unit_min: int, source: str) -> None:
    """从历史数据回填窗口样本。"""
    samples = window_samples[w_name]
    samples.clear()
    if source == "spot":
        seq = list(spot_history)
        for i, (ts, p) in enumerate(seq):
            target_ts = ts - unit_min * 60
            p_past = None
            for ts2, p2 in seq[:i]:
                if ts2 <= target_ts:
                    p_past = p2
            if p_past is not None:
                samples.append(p - p_past)
    elif source == "intraday":
        seq = list(intraday_history)
        for i, (ts, p) in enumerate(seq):
            target_ts = ts - unit_min * 60
            p_past = None
            for ts2, p2 in seq[:i]:
                if ts2 <= target_ts:
                    p_past = p2
            if p_past is not None:
                samples.append(p - p_past)
    elif source == "daily":
        seq = list(daily_history)
        for i in range(1, len(seq)):
            samples.append(seq[i][1] - seq[i - 1][1])
    compute_bounds(w_name)

def update_window_samples(w_name: str, unit_min: int, source: str) -> None:
    """新点到来时追加样本。"""
    samples = window_samples[w_name]
    if source == "spot":
        if len(spot_history) < 2:
            return
        p_now = spot_history[-1][1]
        target_ts = spot_history[-1][0] - unit_min * 60
        p_past = None
        for ts, p in spot_history:
            if ts <= target_ts:
                p_past = p
        if p_past is not None:
            samples.append(p_now - p_past)
    elif source == "intraday":
        if len(intraday_history) < 2:
            return
        p_now = intraday_history[-1][1]
        target_ts = intraday_history[-1][0] - unit_min * 60
        p_past = None
        for ts, p in intraday_history:
            if ts <= target_ts:
                p_past = p
        if p_past is not None:
            samples.append(p_now - p_past)
    elif source == "daily":
        if len(daily_history) < 2:
            return
        samples.append(daily_history[-1][1] - daily_history[-2][1])
    compute_bounds(w_name)

def compute_bounds(w_name: str) -> None:
    """计算分位数边界，样本不足返回 None。"""
    samples = window_samples[w_name]
    if len(samples) < MIN_SAMPLES:
        window_bounds[w_name] = None
        return
    sorted_s = sorted(samples)
    n = len(sorted_s)
    lo = sorted_s[int(n * QUANTILE_LOW)]
    hi = sorted_s[int(n * QUANTILE_HIGH)]
    window_bounds[w_name] = (lo, hi)

# ============================================================
# 检测
# ============================================================

def check_windows(now_ts: float) -> list[dict]:
    """返回触发的窗口列表，同方向多窗口合并只保留最短窗口。"""
    hits = []
    for w_name, unit_min, src in WINDOWS:
        bounds = window_bounds[w_name]
        if bounds is None:
            continue
        q_low, q_high = bounds
        seq = spot_history if src == "spot" else (
              intraday_history if src == "intraday" else daily_history)
        if not seq:
            continue
        if src == "daily":
            if len(daily_history) < 2:
                continue
            r_W = daily_history[-1][1] - daily_history[-2][1]
            price_now = daily_history[-1][1]
        else:
            if len(seq) < 2:
                continue
            p_now = seq[-1][1]
            target_ts = now_ts - unit_min * 60
            p_past = None
            for ts_pt, p_pt in seq:
                if ts_pt <= target_ts:
                    p_past = p_pt
            if p_past is None:
                continue
            r_W = p_now - p_past
            price_now = p_now

        if r_W > q_high:
            hits.append({"window": w_name, "unit_min": unit_min,
                         "direction": "UP", "delta": round(r_W, 2),
                         "bound": round(q_high, 2), "quantile": QUANTILE_HIGH,
                         "price": round(price_now, 2), "ts": int(now_ts)})
        elif r_W < q_low:
            hits.append({"window": w_name, "unit_min": unit_min,
                         "direction": "DOWN", "delta": round(r_W, 2),
                         "bound": round(q_low, 2), "quantile": QUANTILE_LOW,
                         "price": round(price_now, 2), "ts": int(now_ts)})

    merged = {}
    for h in hits:
        key = h["direction"]
        if key not in merged or h["unit_min"] < merged[key]["unit_min"]:
            merged[key] = h
    return list(merged.values())

# ============================================================
# Utils
# ============================================================

def _now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def _fmt_age(age) -> str:
    if age is None: return "?"
    if age < 60: return f"{age}s"
    if age < 3600: return f"{age // 60}m"
    return f"{age // 3600}h"

# ============================================================
# Trading hours
# ============================================================

def _is_trading_time() -> bool:
    now = datetime.now()
    wd = now.weekday()
    t = now.hour * 60 + now.minute
    if wd >= 5: return False
    if 9 * 60 <= t <= 15 * 60 + 30: return True
    if t >= 20 * 60 and wd <= 3: return True
    if t <= 2 * 60 + 30 and 1 <= wd <= 4: return True
    return False

# ============================================================
# xaus.com -> CNY/g
# ============================================================

def _xaus_get(path: str, timeout: int = 15) -> Optional[dict]:
    try:
        req = urllib.request.Request(
            f"https://xaus.com{path}",
            headers={"User-Agent": "gold-monitor/1.0"},
        )
        resp = urllib.request.urlopen(req, timeout=timeout)
        return json.loads(resp.read().decode())
    except Exception as e:
        print(f"[{_now()}] xaus {path} failed: {e}")
        return None

def fetch_xaus_spot() -> Optional[dict]:
    data = _xaus_get("/api/v1/spot?compact=1&currency=CNY")
    if not data: return None
    xau = data.get("xau") or {}
    fx  = data.get("fx_rate")
    usd = data.get("spot_usd_oz")
    ds  = data.get("data_state") or {}

    if xau.get("price"):
        price_cny_g = round(xau["price"] / OZ_TO_GRAM, 2)
    elif usd and fx:
        price_cny_g = round((usd * fx) / OZ_TO_GRAM, 2)
    else:
        return None

    if fx and fx > 0:
        _FX_CACHE["rate"] = fx

    data_ts = None
    if ds.get("price_as_of"):
        try:
            data_ts = int(datetime.fromisoformat(
                ds["price_as_of"].replace("Z", "+00:00")).timestamp())
        except ValueError:
            pass

    return {
        "price": price_cny_g,
        "xau_cny_oz": xau.get("price"),
        "spot_usd_oz": usd,
        "per_gram_usd": data.get("per_gram_usd"),
        "per_kg_usd": data.get("per_kg_usd"),
        "fx_rate": fx,
        "fx_stale": 1 if data.get("fx_stale") else 0,
        "silver_usd_oz": data.get("silver_usd_oz"),
        "gold_silver_ratio": data.get("gold_silver_ratio"),
        "xaut_usd": data.get("xaut_usd"),
        "paxg_usd": data.get("paxg_usd"),
        "btc_usd": data.get("btc_usd"),
        "status": ds.get("status", "unknown"),
        "age": ds.get("age_seconds"),
        "stale": 1 if data.get("stale") else 0,
        "data_ts": data_ts,
    }

def fetch_xaus_intraday(hours: int = 6) -> list[tuple[int, float]]:
    data = _xaus_get(f"/api/v1/intraday?symbol=xau&hours={hours}")
    if not data: return []
    fx = data.get("fx_rate") or _FX_CACHE["rate"]
    out = []
    for pt in data.get("points", []):
        try:
            out.append((int(pt["t"]), round((float(pt["p"]) * fx) / OZ_TO_GRAM, 2)))
        except (KeyError, TypeError, ValueError):
            continue
    return out

def fetch_xaus_daily() -> list[dict]:
    """从 /api/v1/history 拉日线。返回 [{ts, close, high, low, data_ts}]。"""
    data = _xaus_get("/api/v1/history")
    if not data: return []
    fx = _FX_CACHE["rate"]
    out = []
    for pt in data.get("points", []):
        try:
            d = pt["d"]
            ts = int(datetime.fromisoformat(d).timestamp())
            out.append({
                "ts": ts,
                "close": round((float(pt["c"]) * fx) / OZ_TO_GRAM, 2),
                "high":  round((float(pt["h"]) * fx) / OZ_TO_GRAM, 2) if pt.get("h") else None,
                "low":   round((float(pt["l"]) * fx) / OZ_TO_GRAM, 2) if pt.get("l") else None,
                "data_ts": ts,
            })
        except (KeyError, TypeError, ValueError):
            continue
    return out

# ============================================================
# SGE scrape (CNY/g native)
# ============================================================

def fetch_sge() -> Optional[dict]:
    url = "https://www.sge.com.cn/sjzx/yshqbg"
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    try:
        req = urllib.request.Request(url, headers=headers)
        resp = urllib.request.urlopen(req, timeout=30)
        text = resp.read().decode("utf-8")
    except Exception as e:
        print(f"[{_now()}] SGE request failed: {e}")
        return None
    m = re.search(
        r"Au99\.99</td>\s*"
        r"<td[^>]*>(?:<span[^>]*>)?([\d.]+)(?:</span>)?</td>\s*"
        r"<td[^>]*>(?:<span[^>]*>)?([\d.]+)(?:</span>)?</td>\s*"
        r"<td[^>]*>(?:<span[^>]*>)?([\d.]+)(?:</span>)?</td>\s*"
        r"<td[^>]*>(?:<span[^>]*>)?([\d.]+)(?:</span>)?</td>",
        text, re.IGNORECASE,
    )
    if not m: return None
    try:
        return {
            "price": float(m.group(1)),
            "high": float(m.group(2)),
            "low": float(m.group(3)),
            "open": float(m.group(4)),
        }
    except (ValueError, IndexError):
        return None

# ============================================================
# Cooldown
# ============================================================

class Cooldown:
    def __init__(self):
        self._last: dict[tuple, float] = {}
    def allow(self, level: str, direction: str, now: float, sec: float) -> bool:
        key = (level, direction)
        if key not in self._last or (now - self._last[key]) >= sec:
            self._last[key] = now; return True
        return False

# ============================================================
# Notification (Toast → MessageBox → Console)
# ============================================================

def _notify_init() -> None:
    """初始化通知系统：检查 win11toast 导入、AUMID 注册、自检 Toast。"""
    global _NOTIFY

    # 0. 设置进程级 AUMID（Toast 必须，否则通知被静默丢弃）
    try:
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(NOTIFY_AUMID)
    except Exception:
        pass

    # 1. 取系统 build 号
    try:
        build = sys.getwindowsversion().build
    except Exception:
        build = 0
    _NOTIFY["win_build"] = build

    # build 过低时 urgent → alarm 参数适配
    if build < NOTIFY_MIN_BUILD_URGENT:
        for k in list(NOTIFY_SCENARIO_MAP):
            if NOTIFY_SCENARIO_MAP[k] == "urgent":
                NOTIFY_SCENARIO_MAP[k] = "alarm"

    # 2. 检查导入状态
    if not _TOAST_IMPORT_OK:
        _NOTIFY["toast_ok"] = False
        _NOTIFY["reason"] = "import_failed"
        print(f"[{_now()}] NOTIFY WARN: win11toast 未安装，Toast 主通道不可用。")
        print(f"[{_now()}] NOTIFY WARN: 安装后重启可恢复: pip install win11toast")
        print(f"[{_now()}] NOTIFY WARN: 当前降级为 MessageBox + 控制台。")
        return

    # 3. 检查 AUMID 注册表键
    try:
        import winreg
        key_path = f"Software\\Classes\\AppUserModelId\\{NOTIFY_AUMID}"
        try:
            winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path)
        except FileNotFoundError:
            # 写入最小键
            key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path)
            winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, NOTIFY_APP_NAME)
            if NOTIFY_ICON:
                winreg.SetValueEx(key, "IconUri", 0, winreg.REG_SZ, NOTIFY_ICON)
            winreg.CloseKey(key)
    except Exception as e:
        _NOTIFY["toast_ok"] = False
        _NOTIFY["reason"] = "aumid_register_failed"
        _NOTIFY["last_error"] = str(e)
        print(f"[{_now()}] NOTIFY WARN: AUMID 注册失败 ({e})，Toast 不可用。")
        return

    # 4. 自检 Toast
    try:
        _toast_api(
            "Gold Monitor 已就绪",
            "通知系统自检通过",
            scenario="default",
            tag="selftest",
            group=NOTIFY_GROUP,
        )
        _NOTIFY["toast_ok"] = True
        _NOTIFY["reason"] = "ok"
    except Exception as e:
        msg = str(e)
        _NOTIFY["toast_ok"] = False
        _NOTIFY["reason"] = "selftest_failed"
        _NOTIFY["last_error"] = msg
        print(f"[{_now()}] NOTIFY WARN: 自检 Toast 失败 ({msg})，降级到 MessageBox。")
        return

    # 5. 输出结果
    status = "ok" if _NOTIFY["toast_ok"] else f"OFF ({_NOTIFY['reason']})"
    print(f"[{_now()}] NOTIFY init aumid={NOTIFY_AUMID} build={build} toast={status}")


def _toast(event: dict) -> tuple:
    """发送 Toast 通知。返回 (ok: bool, reason: str)。"""
    if not _NOTIFY["toast_ok"]:
        return (False, _NOTIFY["reason"])

    level = event["level"]
    scenario = NOTIFY_SCENARIO_MAP.get(level, "default")
    tag = event.get("tag", "")

    try:
        _toast_api(
            event["title"],
            event["body"],
            scenario=scenario,
            tag=tag,
            group=NOTIFY_GROUP,
        )
        print(f"[{_now()}] NOTIFY toast=ok level={level} tag={tag} scenario={scenario}")
        return (True, "ok")
    except Exception as e:
        reason = str(e)
        print(f"[{_now()}] NOTIFY toast=fail level={level} tag={tag} scenario={scenario} {reason}")
        return (False, reason)


def _fallback_popup(title: str, msg: str, event_id: str) -> None:
    global _msgbox_active, _msgbox_last_close
    now = time.time()
    with _msgbox_lock:
        if _msgbox_active:
            print(f"[{_now()}] NOTIFY msgbox skipped (active) event={event_id}")
            return
        if now - _msgbox_last_close < MSGBOX_MIN_GAP:
            print(f"[{_now()}] NOTIFY msgbox skipped (gap) event={event_id}")
            return
        _msgbox_active = True

    def _run():
        global _msgbox_active, _msgbox_last_close
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, msg, title, 0x40000 | 0x1000 | 0x30)
            print(f"[{_now()}] NOTIFY msgbox closed event={event_id}")
        except Exception as e:
            _NOTIFY["last_error"] = f"msgbox: {e}"
            print(f"[{_now()}] NOTIFY msgbox fail event={event_id} err={e}")
        finally:
            with _msgbox_lock:
                _msgbox_active = False
                _msgbox_last_close = time.time()

    threading.Thread(target=_run, daemon=True).start()
    print(f"[{_now()}] NOTIFY msgbox shown event={event_id}")


def _drain_actions() -> None:
    """非阻塞消费 Toast 按钮/点击回写队列。"""
    while not _NOTIFY["queue"].empty():
        try:
            act = _NOTIFY["queue"].get_nowait()
            print(f"[{_now()}] NOTIFY action event={act['event_id']} "
                  f"action={act['action']}")
        except queue.Empty:
            break


def send_notification(alert: dict) -> str:
    from datetime import date

    print(f"[{_now()}] >>> ALERT: {alert['window']} {alert['direction']} "
          f"{alert['delta']:+.2f} out[{alert['bound']:+.2f}] "
          f"price={alert['price']:.2f}")

    level = "short" if alert["unit_min"] <= SHORT_WINDOW_MAX else "long"
    direction_cn = "急涨" if alert["direction"] == "UP" else "急跌"
    title = f"黄金{direction_cn}预警"
    body  = (f"{alert['window']} 窗口 {alert['delta']:+.2f} CNY/g\n"
             f"历史分位边界 {alert['bound']:+.2f}  @ {alert['price']:.2f}")
    tag   = f"{NOTIFY_GROUP}:{alert['window']}:{alert['direction']}:{date.today().isoformat()}"
    event = {"level": level, "title": title, "body": body, "tag": tag,
             "event_id": f"{alert['ts']}:{alert['window']}:{alert['direction']}"}

    ok, reason = _toast(event)
    _fallback_popup(title, body, event["event_id"])
    return f"toast:{'ok' if ok else 'off('+reason+')'},msgbox:shown"

# ============================================================
# Panel (ASCII-safe)
# ============================================================

def print_panel(xaus_spot: Optional[dict], sge_data: Optional[dict],
                alerts: list, record_count, prev_close: Optional[float]) -> None:
    now_str = _now()
    W = 58

    print()
    print("=" * W)
    print(f"  {APP_NAME}  {now_str} CST")
    print("=" * W)

    # XAUS
    if xaus_spot and xaus_spot.get("price"):
        p = xaus_spot["price"]; st = xaus_spot.get("status", "?")
        age = xaus_spot.get("age")
        tag = st
        if st == "stale" and age is not None:
            tag += f" ({_fmt_age(age)} old)"
        print(f"  XAUS (intl)  CNY {p:.2f}/g  [{tag}]")
    else:
        print(f"  XAUS (intl)  --")

    # SGE
    if sge_data:
        sp = sge_data["price"]; so = sge_data.get("open")
        sh = sge_data.get("high"); sl = sge_data.get("low")
        line = f"  SGE  (SHA)   CNY {sp:.2f}/g"
        if so and sh and sl:
            line += f"  O:{so:.2f} H:{sh:.2f} L:{sl:.2f}"
        print(line)
    else:
        print(f"  SGE  (SHA)   --")

    if prev_close:
        print(f"  PrevClose    CNY {prev_close:.2f}/g")

    # Records
    n_spot  = db_count(_db_conn, "xaus_spot")
    n_intra = db_count(_db_conn, "xaus_intraday")
    n_daily = db_count(_db_conn, "xaus_daily")
    n_sge   = db_count(_db_conn, "sge")
    print(f"  Records      spot={n_spot} intraday={n_intra} daily={n_daily} sge={n_sge}")
    print(f"  Notify       toast={'ok' if _NOTIFY['toast_ok'] else 'OFF'}  "
          f"build={_NOTIFY['win_build']}  queue={_NOTIFY['queue'].qsize()}  "
          f"last={_NOTIFY['last_error'] or '-'}")

    # Windows
    print(f"  Windows")
    line = "   "
    for w_name, unit_min, src in WINDOWS:
        b = window_bounds[w_name]
        if b is None:
            n = len(window_samples[w_name])
            line += f" {w_name} off(n={n}/{MIN_SAMPLES})"
        else:
            line += f" {w_name} [{b[0]:+.1f},{b[1]:+.1f}]"
        if len(line) > 50:
            print(line); line = "   "
    print(line)

    # Signals
    print(f"  Signals")
    if not alerts:
        print(f"    (none)")
    else:
        for a in alerts[-6:]:
            icon = "^" if a.get("direction", "") == "UP" else "v"
            print(f"    {icon} {a.get('window','?'):<4} {a.get('delta',0):+.2f} "
                  f"out[{a.get('bound',0):+.2f}] @ {a.get('t','?')} {a.get('notify','')}")

    print("=" * W)
    print()

# ============================================================
# Helpers
# ============================================================

def _get_prev_close(conn: sqlite3.Connection) -> Optional[float]:
    today_start = int(datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    row = conn.execute(
        "SELECT price_cny_g FROM price WHERE source='xaus_spot' AND ts < ? ORDER BY ts DESC LIMIT 1",
        (today_start,),
    ).fetchone()
    return float(row[0]) if row else None

def _get_latest_sge() -> Optional[dict]:
    return _sge_cache

# ============================================================
# Main
# ============================================================

def main() -> None:
    global _suppress_alerts, _db_conn

    parser = argparse.ArgumentParser(description="Gold price monitor (CNY/g)")
    parser.add_argument("--clear", action="store_true",
                        help="清除所有通知中心消息后退出")
    args = parser.parse_args()

    if args.clear:
        # 最小初始化：只设进程 AUMID，不发 selftest
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(NOTIFY_AUMID)
        except Exception:
            pass
        from win11toast import clear_toast
        for aumid in [NOTIFY_AUMID, "Python"]:
            try:
                clear_toast(app_id=aumid)
                print(f"已清除 AUMID={aumid} 的所有通知")
            except Exception as e:
                print(f"清除 AUMID={aumid} 失败: {e}")
        print("通知清理完成。")
        sys.exit(0)

    if HTTP_PROXY: os.environ["HTTP_PROXY"] = HTTP_PROXY
    if HTTPS_PROXY: os.environ["HTTPS_PROXY"] = HTTPS_PROXY

    conn = db_connect()
    _db_conn = conn
    db_init(conn)
    print(f"[{_now()}] {APP_NAME} started")
    print(f"[{_now()}] MIGRATE {db_migrate_csv(conn)}")
    print(f"   DB: {DB_FILE}")
    print(f"   XAUS spot: {XAUS_SPOT:.0f}s  intraday: {XAUS_INTRADAY:.0f}s ({XAUS_INTRADAY_HOURS}h)  history: {XAUS_HISTORY:.0f}s")
    print(f"   SGE: {SGE_INTERVAL_MIN:.0f}-{SGE_INTERVAL_MAX:.0f}s (randomized)")
    print(f"   Non-trading: {NON_TRADING_MODE}")
    print("-" * 50)

    _notify_init()
    init_histories(conn)

    xaus_spot: Optional[dict] = None
    alerts: list = []
    cd = Cooldown()
    _suppress_alerts = False

    last_spot = 0.0; last_intra = 0.0; last_hist = 0.0
    last_sge = 0.0; sge_next = random.uniform(SGE_INTERVAL_MIN, SGE_INTERVAL_MAX)

    while True:
        if ENFORCE_TRADING_HOURS and not _is_trading_time():
            if NON_TRADING_MODE == "halt":
                print(f"[{_now()}] Non-trading hours, sleeping {TRADING_SLEEP:.0f}s...")
                time.sleep(TRADING_SLEEP); continue
            _suppress_alerts = True
        else:
            _suppress_alerts = False

        try:
            now_ts = time.time()

            # ---- XAUS spot ----
            if now_ts - last_spot >= XAUS_SPOT:
                fresh = fetch_xaus_spot()
                if fresh and fresh.get("price"):
                    xaus_spot = fresh
                    ts_int = int(now_ts)
                    db_append_price(conn, ts_int, "xaus_spot", fresh["price"],
                                    xau_cny_oz=fresh.get("xau_cny_oz"),
                                    spot_usd_oz=fresh.get("spot_usd_oz"),
                                    per_gram_usd=fresh.get("per_gram_usd"),
                                    per_kg_usd=fresh.get("per_kg_usd"),
                                    fx_rate=fresh.get("fx_rate"),
                                    fx_stale=fresh.get("fx_stale"),
                                    silver_usd_oz=fresh.get("silver_usd_oz"),
                                    gold_silver_ratio=fresh.get("gold_silver_ratio"),
                                    xaut_usd=fresh.get("xaut_usd"),
                                    paxg_usd=fresh.get("paxg_usd"),
                                    btc_usd=fresh.get("btc_usd"),
                                    data_status=fresh.get("status"),
                                    data_age=fresh.get("age"),
                                    stale=fresh.get("stale"),
                                    data_ts=fresh.get("data_ts"))
                    spot_history.append((ts_int, fresh["price"]))
                    for w_name, unit_min, src in WINDOWS:
                        if src == "spot":
                            update_window_samples(w_name, unit_min, "spot")
                last_spot = now_ts

            # ---- XAUS intraday ----
            if now_ts - last_intra >= XAUS_INTRADAY:
                fresh = fetch_xaus_intraday(hours=XAUS_INTRADAY_HOURS)
                if fresh and len(fresh) >= 20:
                    intraday_history.clear()
                    intraday_history.extend(fresh)
                    for ts_pt, p_pt in fresh:
                        db_append_price(conn, ts_pt, "xaus_intraday", p_pt,
                                        data_ts=ts_pt, data_status="fresh")
                    for w_name, unit_min, src in WINDOWS:
                        if src == "intraday":
                            backfill_window_samples(w_name, unit_min, "intraday")
                last_intra = now_ts

            # ---- XAUS daily ----
            if now_ts - last_hist >= XAUS_HISTORY:
                daily = fetch_xaus_daily()
                if daily:
                    for d in daily:
                        db_append_price(conn, d["ts"], "xaus_daily", d["close"],
                                        high=d.get("high"), low=d.get("low"),
                                        data_ts=d.get("data_ts"), data_status="fresh")
                    daily_history.clear()
                    for d in daily[-200:]:
                        daily_history.append((datetime.fromtimestamp(d["ts"]).strftime("%Y-%m-%d"), d["close"]))
                    backfill_window_samples("1d", 1440, "daily")
                last_hist = now_ts

            # ---- SGE ----
            if now_ts - last_sge >= sge_next:
                sge = fetch_sge()
                if sge:
                    ts_int = int(now_ts)
                    db_append_price(conn, ts_int, "sge", sge["price"],
                                    open=sge["open"], high=sge["high"], low=sge["low"])
                    _sge_cache = sge
                last_sge = now_ts
                sge_next = random.uniform(SGE_INTERVAL_MIN, SGE_INTERVAL_MAX)

            # ---- 检测 ----
            if not _suppress_alerts:
                for t in check_windows(now_ts):
                    if cd.allow(t["window"], t["direction"], now_ts,
                                COOLDOWN_BY_WINDOW[t["window"]]):
                        result = send_notification(t)
                        print(f"[{_now()}] NOTIFY result={result}")
                        t["notify"] = result
                        t["t"] = datetime.now().strftime("%H:%M:%S")
                        alerts.append(t)

            _drain_actions()

            print_panel(
                xaus_spot=xaus_spot, sge_data=_get_latest_sge(),
                alerts=alerts, record_count=None,
                prev_close=_get_prev_close(conn),
            )

        except KeyboardInterrupt:
            print(f"\n[{_now()}] Interrupted, exiting"); break
        except Exception as e:
            print(f"[{_now()}] Error: {e}")

        sleep_s = NON_TRADING_POLL if _suppress_alerts else random.uniform(POLL_MIN, POLL_MAX)
        time.sleep(sleep_s)


if __name__ == "__main__":
    main()
