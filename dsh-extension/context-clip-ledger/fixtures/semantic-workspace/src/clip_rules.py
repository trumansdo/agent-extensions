class ClipRules:
    def __init__(self, limit: int):
        self.limit = limit

    def select(self, text: str) -> list[str]:
        body = text.strip()[: self.limit]
        return [body]
