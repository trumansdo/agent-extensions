from src.clip_rules import ClipRules

def test_select_limit():
    assert ClipRules(2).select("abcdef") == ["ab"]
