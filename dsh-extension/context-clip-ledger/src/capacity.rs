// src/capacity.rs —— 容量引擎入口

pub mod compute;
pub mod density;
pub mod window;

use crate::config::EngineConfig;
use crate::tokenizer::Tokenizer;

/// 容量引擎——窗口解析、密度校准、联合计算。
pub struct CapacityEngine {
    config: EngineConfig,
    density: density::DensityCalibrator,
}

impl CapacityEngine {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            config: config.clone(),
            density: density::DensityCalibrator::new(config),
        }
    }

    /// 联合计算：分词 + 窗口解析 + 密度校准 + 幻影计算。
    pub fn compute(
        &self,
        tokenizer: &mut Tokenizer,
        session_id: &str,
        model_id: &str,
        messages_json: &str,
        tools_schema_json: Option<&str>,
        config_overrides_json: Option<&str>,
    ) -> Result<String, String> {
        compute::compute(
            &self.config,
            tokenizer,
            &self.density,
            session_id,
            model_id,
            messages_json,
            tools_schema_json,
            config_overrides_json,
        )
    }

    /// 更新密度样本。
    pub fn update_density(
        &mut self,
        session_id: &str,
        estimated_input: u32,
        actual_prompt_tokens: u32,
        content_type: &str,
    ) -> Result<(), String> {
        self.density.add_sample(
            session_id,
            estimated_input,
            actual_prompt_tokens,
            content_type,
        )
    }
}
