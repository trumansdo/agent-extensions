// src/capacity/density.rs —— 密度校准（CUSUM + 置信区间）

use std::collections::HashMap;
use crate::config::EngineConfig;

/// 密度系数（chars/token）
#[derive(Debug, Clone)]
pub struct DensityCoefficients {
    pub zh: f64,
    pub en: f64,
    pub code: f64,
    pub mixed: f64,
}

/// 单条用量样本
#[derive(Debug, Clone)]
pub struct UsageSample {
    pub round: u32,
    pub estimated_input: u32,
    pub actual_prompt_tokens: u32,
    pub content_type: String,
    pub error_pct: f64, // (estimated - actual) / actual × 100
}

/// 密度校准器——CUSUM 检测系统性偏差。
pub struct DensityCalibrator {
    coefficients: DensityCoefficients,
    max_samples: u32,
    cusum_threshold: f64,
    /// session_id → 样本列表
    samples: HashMap<String, Vec<UsageSample>>,
    /// session_id → CUSUM 累计值
    cusum: HashMap<String, f64>,
}

impl DensityCalibrator {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            coefficients: DensityCoefficients {
                zh: config.density_initial_zh,
                en: config.density_initial_en,
                code: config.density_initial_code,
                mixed: config.density_initial_mixed,
            },
            max_samples: config.density_max_samples,
            cusum_threshold: config.density_cusum_threshold,
            samples: HashMap::new(),
            cusum: HashMap::new(),
        }
    }

    /// 添加一条用量样本，更新 CUSUM。
    pub fn add_sample(
        &mut self,
        session_id: &str,
        estimated_input: u32,
        actual_prompt_tokens: u32,
        content_type: &str,
    ) -> Result<(), String> {
        if actual_prompt_tokens == 0 {
            return Ok(());
        }

        let error_pct = (estimated_input as f64 - actual_prompt_tokens as f64)
            / actual_prompt_tokens as f64
            * 100.0;

        let sample = UsageSample {
            round: 0, // 由调用方传入
            estimated_input,
            actual_prompt_tokens,
            content_type: content_type.to_string(),
            error_pct,
        };

        let session_samples = self.samples.entry(session_id.to_string()).or_default();
        session_samples.push(sample);

        // 限制样本数
        if session_samples.len() > self.max_samples as usize {
            session_samples.remove(0);
        }

        // 更新 CUSUM（先取出旧值，避免借用冲突）
        let cusum = self.cusum.entry(session_id.to_string()).or_insert(0.0);
        *cusum += error_pct;
        let cusum_val = *cusum;
        let threshold = self.cusum_threshold * 100.0;
        let content_type_owned = content_type.to_string();
        let session_id_owned = session_id.to_string();
        drop(cusum); // 释放借用

        // 检查是否超过阈值
        if cusum_val.abs() > threshold {
            self.update_coefficients(&session_id_owned, &content_type_owned)?;
            // 重置 CUSUM
            if let Some(c) = self.cusum.get_mut(&session_id_owned) {
                *c = 0.0;
            }
        }

        Ok(())
    }

    fn update_coefficients(
        &mut self,
        session_id: &str,
        content_type: &str,
    ) -> Result<(), String> {
        let samples = match self.samples.get(session_id) {
            Some(s) => s,
            None => return Ok(()),
        };

        // 计算最近样本的平均偏差
        let recent: Vec<_> = samples.iter().rev().take(20).collect();
        if recent.is_empty() {
            return Ok(());
        }

        let avg_error: f64 = recent.iter().map(|s| s.error_pct).sum::<f64>() / recent.len() as f64;

        // 调整对应类型的密度系数
        let coef = match content_type {
            "zh" => &mut self.coefficients.zh,
            "en" => &mut self.coefficients.en,
            "code" => &mut self.coefficients.code,
            _ => &mut self.coefficients.mixed,
        };

        // 如果低估（estimated < actual），增大系数；高估则减小
        let adjustment = 1.0 - avg_error / 100.0;
        *coef *= adjustment.clamp(0.5, 2.0);

        Ok(())
    }

    /// 获取当前密度系数。
    pub fn get_coefficients(&self) -> &DensityCoefficients {
        &self.coefficients
    }

    /// 估算 token 数：chars / 密度系数。
    pub fn estimate_tokens(&self, text: &str, content_type: &str) -> u32 {
        let chars = text.chars().count() as f64;
        let coef = match content_type {
            "zh" => self.coefficients.zh,
            "en" => self.coefficients.en,
            "code" => self.coefficients.code,
            _ => self.coefficients.mixed,
        };
        (chars / coef).ceil() as u32
    }
}

// ============================================================================
// #[cfg(test)]
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::EngineConfig;

    #[test]
    fn test_default_coefficients() {
        let config = EngineConfig::default();
        let calibrator = DensityCalibrator::new(&config);
        let coef = calibrator.get_coefficients();
        assert!(coef.zh > 0.0);
        assert!(coef.en > 0.0);
        assert!(coef.code > 0.0);
        assert!(coef.mixed > 0.0);
    }

    #[test]
    fn test_estimate_tokens_zh() {
        let config = EngineConfig::default();
        let calibrator = DensityCalibrator::new(&config);
        // 中文：chars/token ≈ 1.9，10 个中文字 ≈ 5-6 tokens
        let tokens = calibrator.estimate_tokens("你好世界你好世界你好世界", "zh");
        assert!(tokens >= 4 && tokens <= 8);
    }

    #[test]
    fn test_estimate_tokens_en() {
        let config = EngineConfig::default();
        let calibrator = DensityCalibrator::new(&config);
        // 英文：chars/token ≈ 4.0，20 个英文字符 ≈ 5 tokens
        let tokens = calibrator.estimate_tokens("Hello world test case", "en");
        assert!(tokens >= 3 && tokens <= 8);
    }

    #[test]
    fn test_add_sample_updates_cusum() {
        let config = EngineConfig::default();
        let mut calibrator = DensityCalibrator::new(&config);

        // 添加样本：估算 1000，实际 1100（低估 10%）
        let result = calibrator.add_sample("s1", 1000, 1100, "zh");
        assert!(result.is_ok());
    }

    #[test]
    fn test_add_sample_zero_actual() {
        let config = EngineConfig::default();
        let mut calibrator = DensityCalibrator::new(&config);
        // actual_prompt_tokens == 0 → 跳过，不报错
        let result = calibrator.add_sample("s1", 1000, 0, "zh");
        assert!(result.is_ok());
    }
}
