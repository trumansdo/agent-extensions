// src/planner.rs —— 闸门判定 + 压缩候选评估

pub mod gate;
pub mod candidates;

use crate::config::EngineConfig;

/// 规划器——闸门判定 + 候选评估。
pub struct Planner {
    config: EngineConfig,
}

impl Planner {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            config: config.clone(),
        }
    }

    /// 闸门判定：根据容量计算结果 + 检查点状态，决定下一步动作。
    pub fn gate_check(
        &self,
        capacity_result_json: &str,
        checkpoints_json: &str,
    ) -> Result<String, String> {
        gate::gate_check(&self.config, capacity_result_json, checkpoints_json)
    }

    /// 压缩候选评估：评估哪些消息区间适合压缩。
    pub fn evaluate_candidates(
        &self,
        session_id: &str,
        messages_json: &str,
        checkpoints_json: &str,
    ) -> Result<String, String> {
        candidates::evaluate_candidates(&self.config, session_id, messages_json, checkpoints_json)
    }
}
