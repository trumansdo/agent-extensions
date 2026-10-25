#!/usr/bin/env python3
"""
Gold price monitor - CNY per gram.
Data: xaus.com (international gold, converted to CNY/g) + SGE (Shanghai benchmark).
Directional Z-Score detection: L1 pulse / L3 reversal + 52-week context.
"""
import argparse
import csv
import json
import os
import random
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

_PIP_TARGET = os.path.join(sys.prefix, "pip")
if os.path.isdir(_PIP_TARGET) and _PIP_TARGET not in sys.path:
    sys.path.insert(0, _PIP_TARGET)

# ============================================================
# Config
# ============================================================

DATA_FILE = Path(__file__).parent / "gold_prices.csv"

POLL_MIN: float = 10.0
POLL_MAX: float = 20.0

XAUS_SPOT: float = 60.0        # xaus spot poll
XAUS_INTRADAY: float = 600.0   # intraday baseline refresh
XAUS_HISTORY: float = 3600.0   # 52w context refresh
SGE_INTERVAL_MIN: float = 180.0
SGE_INTERVAL_MAX: float = 300.0
SGE_MAX_AGE: float = 1200.0

# Z-Score thresholds
L1_Z: float = 2.0
L1_STRONG_Z: float = 3.0
L3_PRIOR_Z: float = 2.5
L3_REVERSE_Z: float = 2.0
L3_WINDOW: int = 15

# Cooldown (seconds)
COOLDOWN_L1: int = 180
COOLDOWN_L1_STRONG: int = 180
COOLDOWN_L3: int = 1800

MAX_RECORDS: int = 50000

HTTP_PROXY: str = "http://10.89.122.10:13873"
HTTPS_PROXY: str = "http://10.89.122.10:13873"

ENFORCE_TRADING_HOURS: bool = True
TRADING_SLEEP: float = 60.0

APP_NAME: str = "Gold Monitor"

CSV_COLS = [
    "timestamp", "price", "name", "source",
    "data_state", "age_seconds",
    "z_up", "z_down",
    "alert",
    "sge_price", "sge_open", "sge_high", "sge_low",
]

OZ_TO_GRAM = 31.1035

# ============================================================
# Utils
# ============================================================

def _now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def _fmt_float(val) -> str:
    return f"{val:.2f}" if val is not None else ""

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
    """Return {price_cny_g, status, age}."""
    data = _xaus_get("/api/v1/spot?compact=1&currency=CNY")
    if not data: return None
    usd_oz = data.get("spot_usd_oz")
    fx = data.get("fx_rate", 1)
    ds = data.get("data_state", {})
    if not usd_oz or usd_oz <= 0: return None
    return {
        "price": round((usd_oz * fx) / OZ_TO_GRAM, 2),
        "status": ds.get("status", "unknown"),
        "age": ds.get("age_seconds"),
    }

def fetch_xaus_intraday(hours: int = 6) -> list:
    """Return list of CNY/g prices (5-min sampling)."""
    data = _xaus_get(f"/api/v1/intraday?symbol=xau&hours={hours}")
    if not data: return []
    fx = 6.69  # fallback FX if not in response
    # Try to get FX from spot cache (we don't have it here, use approx)
    points = data.get("points", [])
    result = []
    for pt in points:
        if isinstance(pt, dict) and "p" in pt:
            usd = float(pt["p"])
            result.append(round((usd * fx) / OZ_TO_GRAM, 2))
    return result

def fetch_xaus_history() -> Optional[dict]:
    """Return {high_52w_cny_g, low_52w_cny_g, ytd_pct}."""
    data = _xaus_get("/api/v1/history")
    if not data: return None
    fx = 6.69  # approximate
    h52 = data.get("high_52w")
    l52 = data.get("low_52w")
    return {
        "high_52w": round((h52 * fx) / OZ_TO_GRAM, 0) if h52 else None,
        "low_52w": round((l52 * fx) / OZ_TO_GRAM, 0) if l52 else None,
        "ytd_pct": data.get("return_ytd_pct"),
    }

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
# CSV
# ============================================================

def load_records() -> list[dict]:
    if not DATA_FILE.exists(): return []
    try:
        with open(DATA_FILE, "r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            records = []
            for row in reader:
                rec = {
                    "timestamp": row["timestamp"],
                    "price": float(row["price"]),
                    "name": row["name"],
                    "source": row.get("source", "xaus"),
                    "data_state": row.get("data_state", ""),
                    "age_seconds": float(row["age_seconds"]) if row.get("age_seconds") else None,
                    "z_up": float(row["z_up"]) if row.get("z_up") else None,
                    "z_down": float(row["z_down"]) if row.get("z_down") else None,
                    "alert": row.get("alert", ""),
                }
                for k in ("sge_price", "sge_open", "sge_high", "sge_low"):
                    v = row.get(k, "")
                    rec[k] = float(v) if v else None
                records.append(rec)
            return records
    except (OSError, KeyError, ValueError) as e:
        print(f"[{_now()}] CSV read failed: {e}")
        return []

def save_records(records: list[dict]) -> None:
    if len(records) > MAX_RECORDS:
        records = records[-MAX_RECORDS:]
    try:
        with open(DATA_FILE, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=CSV_COLS)
            w.writeheader()
            for r in records:
                w.writerow({
                    "timestamp": r["timestamp"], "price": r["price"],
                    "name": r["name"],
                    "source": r.get("source", "xaus"),
                    "data_state": r.get("data_state", ""),
                    "age_seconds": _fmt_float(r.get("age_seconds")),
                    "z_up": _fmt_float(r.get("z_up")),
                    "z_down": _fmt_float(r.get("z_down")),
                    "alert": r.get("alert", ""),
                    "sge_price": _fmt_float(r.get("sge_price")),
                    "sge_open": _fmt_float(r.get("sge_open")),
                    "sge_high": _fmt_float(r.get("sge_high")),
                    "sge_low": _fmt_float(r.get("sge_low")),
                })
    except OSError as e:
        print(f"[{_now()}] CSV write failed: {e}")

def append_record(price: float, name: str, source: str = "xaus",
                  data_state: str = "", age_seconds=None,
                  z_up=None, z_down=None, alert: str = "",
                  sge_price=None, sge_open=None, sge_high=None, sge_low=None) -> dict:
    records = load_records()
    rec = {
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "price": round(price, 2), "name": name,
        "source": source,
        "data_state": data_state, "age_seconds": age_seconds,
        "z_up": z_up, "z_down": z_down, "alert": alert,
        "sge_price": sge_price,
        "sge_open": sge_open, "sge_high": sge_high, "sge_low": sge_low,
    }
    records.append(rec)
    save_records(records)
    return rec

def update_last_xaus(z_up: float, z_down: float, alert: str) -> None:
    """Update Z-Score and alert fields on the most recent xaus record."""
    records = load_records()
    for r in reversed(records):
        if r.get("source") == "xaus":
            r["z_up"] = round(z_up, 4)
            r["z_down"] = round(z_down, 4)
            r["alert"] = alert
            save_records(records)
            return

# ============================================================
# Directional Z-Score detector
# ============================================================

class DirectionalDetector:
    """
    Directional Z-Score: separate statistics for upward vs downward moves.
    Z_up = how many std-devs above mean positive return.
    Z_down = how many std-devs above mean negative return magnitude.
    """

    def __init__(self, prices: list, baseline: int = 120):
        self.prices = [float(p) for p in prices]
        self.baseline = baseline
        self.z_up, self.z_down = self._compute()

    def _compute(self):
        s = self.prices; n = len(s)
        if n < 10: return [0.0] * n, [0.0] * n
        ret = [(s[i] - s[i - 1]) / s[i - 1] for i in range(1, n)]
        zu, zd = [0.0] * len(ret), [0.0] * len(ret)
        for i in range(len(ret)):
            lo = max(0, i - self.baseline)
            hist = ret[lo:i]
            if len(hist) < 10: continue
            up = [h for h in hist if h > 0]
            dn = [-h for h in hist if h < 0]
            if len(up) > 5:
                mu = sum(up) / len(up)
                sd = (sum((x - mu) ** 2 for x in up) / len(up)) ** 0.5
                zu[i] = (max(ret[i], 0) - mu) / (sd + 1e-9)
            if len(dn) > 5:
                mu = sum(dn) / len(dn)
                sd = (sum((x - mu) ** 2 for x in dn) / len(dn)) ** 0.5
                zd[i] = (max(-ret[i], 0) - mu) / (sd + 1e-9)
        return zu, zd

    def latest(self):
        return (self.z_up[-1] if self.z_up else 0.0,
                self.z_down[-1] if self.z_down else 0.0)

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
# Notification
# ============================================================

def send_notification(alert: dict) -> None:
    import subprocess, winsound
    direction_cn = "急涨" if alert['dir'] == "UP" else "急跌"
    title = f"黄金{direction_cn}预警"
    lines = [
        f"当前价格: CNY {alert['current_price']:.2f}/克",
        f"Z-Score: {alert['z']:.1f}",
    ]
    if alert.get("sge_price"):
        lines.append(f"SGE 基准: CNY {alert['sge_price']:.2f}/克")
    msg = "\n".join(lines)
    try: winsound.MessageBeep(0x00000030)
    except Exception: pass
    try:
        script = Path(__file__).parent / "_alert_window.py"
        subprocess.Popen(
            [sys.executable, str(script), title, msg, "5"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        print(f"[{_now()}] >>> ALERT: {alert['dir']} ({alert['type']}) Z={alert['z']:.1f}")
    except Exception as e:
        print(f"[{_now()}] Alert window failed: {e}")

# ============================================================
# Panel (ASCII-safe)
# ============================================================

def print_panel(xaus_spot: Optional[dict], sge_data: Optional[dict],
                intraday_prices: list, history: Optional[dict],
                alerts: list, record_count: int, prev_close: Optional[float]) -> None:
    now_str = _now()
    W = 58

    print()
    print("=" * W)
    print(f"  {APP_NAME}  {now_str} CST")
    print("=" * W)

    # XAUS (international -> CNY/g)
    if xaus_spot and xaus_spot.get("price"):
        p = xaus_spot["price"]; st = xaus_spot.get("status", "?")
        age = xaus_spot.get("age")
        tag = st
        if st == "stale" and age is not None:
            tag += f" ({_fmt_age(age)} old)"
        print(f"  XAUS (intl)  CNY {p:.2f}/g  [{tag}]")
    else:
        print(f"  XAUS (intl)  --")

    # SGE (Shanghai)
    if sge_data:
        sp = sge_data["price"]; so = sge_data.get("open")
        sh = sge_data.get("high"); sl = sge_data.get("low")
        line = f"  SGE  (SHA)   CNY {sp:.2f}/g"
        if so and sh and sl:
            line += f"  O:{so:.2f} H:{sh:.2f} L:{sl:.2f}"
        print(line)
    else:
        print(f"  SGE  (SHA)   --")

    # Prev close
    if prev_close:
        print(f"  PrevClose    CNY {prev_close:.2f}/g")
    print(f"  Records: {record_count}")

    # 52-week context
    if history and xaus_spot and xaus_spot.get("price"):
        h52 = history.get("high_52w"); l52 = history.get("low_52w")
        if h52 and l52 and h52 > l52:
            pct = (xaus_spot["price"] - l52) / (h52 - l52) * 100
            pos = "LOW" if pct < 25 else ("HIGH" if pct > 75 else "MID")
            print(f"  52w range   CNY {l52:.0f} -- {h52:.0f}/g  (now at {pct:.0f}% -> {pos})")

    # Detector
    if intraday_prices and len(intraday_prices) >= 10:
        det = DirectionalDetector(intraday_prices)
        zu, zd = det.latest()
        print(f"  Z-Score      up {zu:+.2f}  down {zd:+.2f}  ({len(intraday_prices)} pts)")

    # Signals
    print(f"  Signals")
    if not alerts:
        print(f"    (none)")
    else:
        for a in alerts[-6:]:
            icon = "^" if a["dir"] == "UP" else "v"
            print(f"    {icon} {a['level']:<10} {a['msg']:<24} Z={a['z']:.1f} @ {a['t']}")

    print("=" * W)
    print()

# ============================================================
# Helpers
# ============================================================

def _get_prev_close() -> Optional[float]:
    records = load_records()
    today = datetime.now().strftime("%Y-%m-%d")
    prev = [r for r in records if r["timestamp"] < today]
    return prev[-1]["price"] if prev else None

def _get_latest_sge() -> Optional[dict]:
    records = load_records()
    sge = [r for r in records if r.get("source") == "sge"]
    if not sge: return None
    latest = sge[-1]
    try:
        ts = datetime.fromisoformat(latest["timestamp"])
        if (datetime.now() - ts).total_seconds() > SGE_MAX_AGE:
            return None
    except (ValueError, KeyError): return None
    return {
        "price": latest.get("sge_price") or latest["price"],
        "open": latest.get("sge_open"), "high": latest.get("sge_high"),
        "low": latest.get("sge_low"),
    }

# ============================================================
# Main
# ============================================================

def main() -> None:
    parser = argparse.ArgumentParser(description="Gold price monitor (CNY/g)")
    args = parser.parse_args()

    if HTTP_PROXY: os.environ["HTTP_PROXY"] = HTTP_PROXY
    if HTTPS_PROXY: os.environ["HTTPS_PROXY"] = HTTPS_PROXY

    print(f"[{_now()}] {APP_NAME} started")
    print(f"   Data: {DATA_FILE}")
    print(f"   XAUS spot: {XAUS_SPOT:.0f}s  intraday: {XAUS_INTRADAY:.0f}s  history: {XAUS_HISTORY:.0f}s")
    print(f"   SGE: {SGE_INTERVAL_MIN:.0f}-{SGE_INTERVAL_MAX:.0f}s (randomized)")
    print(f"   L1 Z: {L1_Z}/{L1_STRONG_Z}  L3 Z: {L3_REVERSE_Z} (prior {L3_PRIOR_Z}, win {L3_WINDOW})")
    print(f"   Cooldown: L1={COOLDOWN_L1}s L3={COOLDOWN_L3}s")
    print("-" * 50)

    xaus_spot: Optional[dict] = None
    intraday_prices: list = []
    history: Optional[dict] = None
    alerts: list = []
    cd = Cooldown()

    last_spot = 0.0; last_intra = 0.0; last_hist = 0.0
    last_sge = 0.0; sge_next = random.uniform(SGE_INTERVAL_MIN, SGE_INTERVAL_MAX)

    while True:
        if ENFORCE_TRADING_HOURS and not _is_trading_time():
            print(f"[{_now()}] Non-trading hours, sleeping {TRADING_SLEEP:.0f}s...")
            time.sleep(TRADING_SLEEP); continue

        try:
            now_ts = time.time()

            # XAUS spot
            if now_ts - last_spot >= XAUS_SPOT:
                fresh = fetch_xaus_spot()
                if fresh and fresh.get("price"):
                    xaus_spot = fresh
                    append_record(fresh["price"], "XAU", source="xaus",
                                  data_state=fresh.get("status", ""),
                                  age_seconds=fresh.get("age"))
                last_spot = now_ts

            # XAUS intraday
            if now_ts - last_intra >= XAUS_INTRADAY:
                fresh = fetch_xaus_intraday(hours=6)
                if fresh: intraday_prices = fresh
                last_intra = now_ts

            # XAUS history
            if now_ts - last_hist >= XAUS_HISTORY:
                h = fetch_xaus_history()
                if h: history = h
                last_hist = now_ts

            # SGE
            if now_ts - last_sge >= sge_next:
                sge = fetch_sge()
                if sge:
                    append_record(sge["price"], "Au99.99", source="sge",
                                  sge_price=sge["price"], sge_open=sge["open"],
                                  sge_high=sge["high"], sge_low=sge["low"])
                last_sge = now_ts
                sge_next = random.uniform(SGE_INTERVAL_MIN, SGE_INTERVAL_MAX)

            # Detection
            seq = intraday_prices if len(intraday_prices) >= 20 else []
            if not seq:
                records = load_records()
                xau = [r for r in records if r.get("source") == "xaus"]
                seq = [r["price"] for r in xau]

            if len(seq) >= 15:
                det = DirectionalDetector(seq)
                zu, zd = det.latest()
                triggered = ""

                for direction, z in (("UP", zu), ("DOWN", zd)):
                    if z > L1_STRONG_Z and cd.allow("L1_STRONG", direction, now_ts, COOLDOWN_L1_STRONG):
                        a = {"level": "L1_STRONG", "dir": direction, "z": z,
                             "msg": "SURGE" if direction == "UP" else "PLUNGE",
                             "t": datetime.now().strftime("%H:%M:%S"), "type": "spike",
                             "current_price": xaus_spot["price"] if xaus_spot else 0}
                        alerts.append(a); send_notification(a)
                        triggered = f"{triggered}L1_STRONG_{direction} "
                    elif z > L1_Z and cd.allow("L1", direction, now_ts, COOLDOWN_L1):
                        a = {"level": "L1", "dir": direction, "z": z,
                             "msg": "pulse",
                             "t": datetime.now().strftime("%H:%M:%S"), "type": "spike",
                             "current_price": xaus_spot["price"] if xaus_spot else 0}
                        alerts.append(a); send_notification(a)
                        triggered = f"{triggered}L1_{direction} "

                if len(det.z_up) >= L3_WINDOW:
                    pu = max(det.z_up[-L3_WINDOW:])
                    pd = max(det.z_down[-L3_WINDOW:])
                    if pu > L3_PRIOR_Z and zd > L3_REVERSE_Z and cd.allow("L3", "DOWN", now_ts, COOLDOWN_L3):
                        a = {"level": "L3_REV", "dir": "DOWN", "z": zd,
                             "msg": "surge-then-drop",
                             "t": datetime.now().strftime("%H:%M:%S"), "type": "reversal",
                             "current_price": xaus_spot["price"] if xaus_spot else 0}
                        alerts.append(a); send_notification(a)
                        triggered = f"{triggered}L3_REV_DOWN "
                    if pd > L3_PRIOR_Z and zu > L3_REVERSE_Z and cd.allow("L3", "UP", now_ts, COOLDOWN_L3):
                        a = {"level": "L3_REV", "dir": "UP", "z": zu,
                             "msg": "plunge-then-surge",
                             "t": datetime.now().strftime("%H:%M:%S"), "type": "reversal",
                             "current_price": xaus_spot["price"] if xaus_spot else 0}
                        alerts.append(a); send_notification(a)
                        triggered = f"{triggered}L3_REV_UP "

                update_last_xaus(zu, zd, triggered.strip())

            # Panel
            records = load_records()
            print_panel(
                xaus_spot=xaus_spot, sge_data=_get_latest_sge(),
                intraday_prices=intraday_prices, history=history,
                alerts=alerts, record_count=len(records),
                prev_close=_get_prev_close(),
            )

        except KeyboardInterrupt:
            print(f"\n[{_now()}] Interrupted, exiting"); break
        except Exception as e:
            print(f"[{_now()}] Error: {e}")

        time.sleep(random.uniform(POLL_MIN, POLL_MAX))


if __name__ == "__main__":
    main()
