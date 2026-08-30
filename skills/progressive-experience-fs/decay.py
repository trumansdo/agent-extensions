"""
记忆衰减与加固计算工具
模拟艾宾浩斯遗忘曲线 + 间隔重复效应
零依赖，Python 标准库即可运行

用法:
  python decay.py --strength 85 --importance 3 --last-recalled "2026-05-20" [--hit] [--today "2026-05-26"]
"""
import argparse
import json
import math
from datetime import date, datetime


def decay(strength: float, importance: int, last_recalled: str, hit: bool = False, today: str = None) -> dict:
    today_date = date.today() if today is None else datetime.strptime(today, "%Y-%m-%d").date()
    last_date = datetime.strptime(last_recalled, "%Y-%m-%d").date()
    d = (today_date - last_date).days
    d = max(0, d)

    lam = 0.05 / importance
    decayed = strength * math.exp(-lam * d)
    decayed = round(max(0, decayed), 1)

    was_boosted = False
    boosted = decayed

    if hit and d >= 1:
        boost = 5 * importance * (1 - math.exp(-d / 7))
        boosted = min(100, decayed + boost)
        boosted = round(boosted, 1)
        was_boosted = True

    final_strength = boosted
    archived = final_strength < 10

    result = {
        "days_since_recall": d,
        "decayed_strength": decayed,
        "boosted_strength": boosted,
        "final_strength": final_strength,
        "was_boosted": was_boosted,
        "archived": archived,
        "new_last_recalled": today_date.isoformat() if was_boosted else last_recalled
    }
    return result


def main():
    parser = argparse.ArgumentParser(description="记忆衰减与加固计算")
    parser.add_argument("--strength", type=float, required=True, help="当前记忆强度 (0-100)")
    parser.add_argument("--importance", type=int, required=True, choices=[1, 2, 3, 4, 5], help="重要性 (1-5)")
    parser.add_argument("--last-recalled", type=str, required=True, metavar="DATE", help="最后提取日期 YYYY-MM-DD")
    parser.add_argument("--hit", action="store_true", help="本次是否命中触发条件")
    parser.add_argument("--today", type=str, default=None, metavar="DATE", help="指定'今天' YYYY-MM-DD (默认系统日期)")

    args = parser.parse_args()
    result = decay(args.strength, args.importance, args.last_recalled, args.hit, args.today)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
