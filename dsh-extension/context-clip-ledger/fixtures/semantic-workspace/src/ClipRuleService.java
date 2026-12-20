package com.example.clip;

import java.util.List;

public class ClipRuleService {
    private final int limit;

    public ClipRuleService(int limit) {
        this.limit = limit;
    }

    public List<String> clip(String input) {
        var body = input.substring(0, Math.min(input.length(), limit));
        return List.of(body);
    }
}
