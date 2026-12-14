// src/config.rs —— 引擎配置（与 ts-core/config.ts 镜像）
//
// 所有阈值/迟滞在 TS 侧已预解析为绝对数值，Rust 侧只接收数值。
// Default 值与 TS CONFIG 常量一致（基于 1M 窗口）。
//
// 注意：此结构体通过 JSON 反序列化从 TS 侧传入，不使用 #[napi(object)]
// 以避免 u64 类型的 napi-rs 兼容性问题。

use serde::{Deserialize, Serialize};

/// 引擎配置——由 TS 侧在 new() 时以 JSON 字符串传入。
/// 所有阈值/迟滞已是预解析的绝对数值，Rust 侧不再做百分比转换。
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct EngineConfig {
    // === 窗口阈值（已解析为绝对 token 数） ===
    pub compact_threshold: u64,
    pub clip_threshold: u64,
    pub rebase_threshold: u64,
    pub force_threshold: u64,
    pub reject_threshold: u64,

    // === 迟滞（已解析为绝对 token 数） ===
    pub compact_hyst: u64,
    pub clip_hyst: u64,
    pub rebase_hyst: u64,

    // === 缓存 ===
    pub max_cache_sessions: u32,
    pub max_cache_entries: u32,
    pub max_cache_memory_mb: u32,

    // === 分词器 ===
    pub tokenizer_version: String,

    // === 停滞检测 ===
    pub stall_window_size: u32,
    pub stall_token_delta: u64,

    // === 保护区 ===
    pub protected_recent_rounds: u32,
    pub visible_output_floor: u64,

    // === 密度校准 ===
    pub density_max_samples: u32,
    pub density_cusum_threshold: f64,
    pub density_initial_zh: f64,
    pub density_initial_en: f64,
    pub density_initial_code: f64,
    pub density_initial_mixed: f64,

    // === 压缩参数 ===
    pub cp_granularity: u64,
    pub max_checkpoints: u32,
    pub min_compressible_tokens: u64,
    pub max_clip_rounds: u32,
    pub compact_target_tokens: u64,
    pub rebase_target_tokens: u64,

    // === 幻影 ===
    pub phantom_system_prompt: u64,

    // === 超时 ===
    pub cancel_timeout_ms: u64,
    pub extractive_timeout_ms: u64,

    // === 内存 ===
    pub memory_hard_limit_mb: u64,
    pub memory_safety_ratio: f64,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            // 阈值（1M 窗口默认）
            compact_threshold: 400_000,
            clip_threshold: 600_000,
            rebase_threshold: 780_000,
            force_threshold: 850_000,
            reject_threshold: 950_000,

            // 迟滞
            compact_hyst: 20_000,
            clip_hyst: 30_000,
            rebase_hyst: 40_000,

            // 缓存
            max_cache_sessions: 64,
            max_cache_entries: 4096,
            max_cache_memory_mb: 256,

            // 分词器
            tokenizer_version: "5.9.0".into(),

            // 停滞检测
            stall_window_size: 5,
            stall_token_delta: 5_000,

            // 保护区
            protected_recent_rounds: 3,
            visible_output_floor: 1_000,

            // 密度校准
            density_max_samples: 500,
            density_cusum_threshold: 0.05,
            density_initial_zh: 1.9,
            density_initial_en: 4.0,
            density_initial_code: 3.0,
            density_initial_mixed: 2.8,

            // 压缩参数
            cp_granularity: 50_000,
            max_checkpoints: 50,
            min_compressible_tokens: 100_000,
            max_clip_rounds: 13,
            compact_target_tokens: 100_000,
            rebase_target_tokens: 200_000,

            // 幻影
            phantom_system_prompt: 2_000,

            // 超时
            cancel_timeout_ms: 200,
            extractive_timeout_ms: 50,

            // 内存
            memory_hard_limit_mb: 512,
            memory_safety_ratio: 1.2,
        }
    }
}
