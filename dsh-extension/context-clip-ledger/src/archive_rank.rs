// src/archive_rank.rs —— 档案馆检索排序（Tantivy + cang-jie）
//
// 输入查询与若干归档文档，使用内存 Tantivy 索引 + cang-jie 中文分词做 BM25 排序，
// 返回按分数与 ref 稳定排序的命中列表。该模块只做候选排序；原文预览与归档重建
// 仍由 TS 侧 archive.ts 负责。失败时由调用方回退到线性子串检索。

use std::sync::Arc;

use cang_jie::{CangJieTokenizer, TokenizerOption, CANG_JIE};
use jieba_rs::Jieba;
use serde::{Deserialize, Serialize};
use tantivy::collector::TopDocs;
use tantivy::query::QueryParser;
use tantivy::schema::{
    IndexRecordOption, Schema, SchemaBuilder, TextFieldIndexing, TextOptions, Value, STORED, STRING,
};
use tantivy::{doc, Index, TantivyDocument};

const MAX_CONTENT_CHARS: usize = 4000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RankInput {
    query: String,
    docs: Vec<RankDoc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RankDoc {
    #[serde(rename = "ref")]
    doc_ref: String,
    content: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RankOutput {
    hits: Vec<RankHit>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RankHit {
    #[serde(rename = "ref")]
    doc_ref: String,
    score: f32,
}

fn tokenizer() -> CangJieTokenizer {
    CangJieTokenizer {
        worker: Arc::new(Jieba::new()),
        // ForSearch 会同时产出细粒度切词与长词，避免长中文实体整段成一个 token。
        option: TokenizerOption::ForSearch { hmm: false },
    }
}

pub fn rank_archive(input_json: &str) -> Result<String, String> {
    let input: RankInput = serde_json::from_str(input_json)
        .map_err(|error| format!("rank_archive_input_invalid: {}", error))?;
    let query_text = input.query.trim();
    if query_text.is_empty() || input.docs.is_empty() {
        return serde_json::to_string(&RankOutput { hits: Vec::new() })
            .map_err(|error| format!("rank_archive_output_invalid: {}", error));
    }

    let mut schema_builder = SchemaBuilder::default();
    let ref_field = schema_builder.add_text_field("ref", STRING | STORED);
    let content_indexing = TextFieldIndexing::default()
        .set_tokenizer(CANG_JIE)
        .set_index_option(IndexRecordOption::WithFreqsAndPositions);
    let content_options = TextOptions::default()
        .set_indexing_options(content_indexing)
        .set_stored();
    let content_field = schema_builder.add_text_field("content", content_options);
    let schema: Schema = schema_builder.build();

    let index = Index::create_in_ram(schema);
    index.tokenizers().register(CANG_JIE, tokenizer());
    let mut writer = index
        .writer(15_000_000)
        .map_err(|error| format!("rank_archive_writer: {}", error))?;

    let mut indexed = 0usize;
    for doc_entry in &input.docs {
        let doc_ref = doc_entry.doc_ref.trim();
        if doc_ref.is_empty() {
            continue;
        }
        let content = doc_entry.content.trim();
        if content.is_empty() {
            continue;
        }
        let capped: String = content.chars().take(MAX_CONTENT_CHARS).collect();
        writer
            .add_document(doc! {
                ref_field => doc_ref.to_string(),
                content_field => capped,
            })
            .map_err(|error| format!("rank_archive_add_doc: {}", error))?;
        indexed += 1;
    }
    if indexed == 0 {
        return serde_json::to_string(&RankOutput { hits: Vec::new() })
            .map_err(|error| format!("rank_archive_output_invalid: {}", error));
    }
    writer
        .commit()
        .map_err(|error| format!("rank_archive_commit: {}", error))?;

    let reader = index
        .reader()
        .map_err(|error| format!("rank_archive_reader: {}", error))?;
    let searcher = reader.searcher();
    let parser = QueryParser::for_index(&index, vec![content_field]);
    let query = parser
        .parse_query(query_text)
        .map_err(|error| format!("rank_archive_query: {}", error))?;
    let top_docs = searcher
        .search(&query, &TopDocs::with_limit(20).order_by_score())
        .map_err(|error| format!("rank_archive_search: {}", error))?;

    let mut hits: Vec<RankHit> = Vec::new();
    for (score, address) in top_docs {
        let document: TantivyDocument = searcher
            .doc(address)
            .map_err(|error| format!("rank_archive_doc: {}", error))?;
        let doc_ref = document
            .get_first(ref_field)
            .and_then(|value| value.as_str())
            .unwrap_or("")
            .to_string();
        if doc_ref.is_empty() {
            continue;
        }
        hits.push(RankHit {
            doc_ref,
            score: if score.is_finite() { score } else { 0.0 },
        });
    }
    hits.sort_by(|left, right| {
        right
            .score
            .total_cmp(&left.score)
            .then_with(|| left.doc_ref.cmp(&right.doc_ref))
    });

    serde_json::to_string(&RankOutput { hits })
        .map_err(|error| format!("rank_archive_output_invalid: {}", error))
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn tantivy_cang_jie_ranks_chinese_docs_and_is_stable() {
        let input = serde_json::json!({
            "query": "南京长江",
            "docs": [
                { "ref": "c1", "content": "南京长江大桥是重要桥梁" },
                { "ref": "c2", "content": "这个是长江" },
                { "ref": "c3", "content": "今天天气很好，适合散步" }
            ]
        })
        .to_string();
        let first = rank_archive(&input).expect("rank");
        let second = rank_archive(&input).expect("rank second");
        assert_eq!(first, second);
        let parsed: Value = serde_json::from_str(&first).expect("json");
        let hits = parsed["hits"].as_array().expect("hits");
        assert!(!hits.is_empty());
        assert_eq!(hits[0]["ref"].as_str(), Some("c1"));
        assert!(hits.iter().all(|hit| hit["ref"].as_str() != Some("c3")));
    }

    #[test]
    fn empty_query_or_docs_returns_empty_hits() {
        let input = serde_json::json!({ "query": "  ", "docs": [{ "ref": "c1", "content": "x" }] })
            .to_string();
        let parsed: Value =
            serde_json::from_str(&rank_archive(&input).expect("rank")).expect("json");
        assert_eq!(parsed["hits"].as_array().map(|rows| rows.len()), Some(0));
    }
}
