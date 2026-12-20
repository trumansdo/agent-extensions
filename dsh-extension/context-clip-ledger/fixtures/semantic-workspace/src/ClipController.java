package com.example.clip;

public class ClipController {
    private final ClipRuleService service = new ClipRuleService(10);

    public int run(String input) {
        return service.clip(input).size();
    }
}
