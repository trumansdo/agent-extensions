from .clip_rules import ClipRules

def run_clip(text: str) -> list[str]:
    rules = ClipRules(2)
    return rules.select(text)
