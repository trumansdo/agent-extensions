package com.example.clip;

public class ClipRuleServiceTest {
    public void testClipLimit() {
        ClipRuleService service = new ClipRuleService(2);
        service.clip("abcdef");
    }
}
