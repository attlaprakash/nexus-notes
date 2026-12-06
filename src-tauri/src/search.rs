use crate::error::{NexusError, NexusResult};
use crate::models::{SearchHit, SearchQuery};
use std::path::Path;
use std::sync::Mutex;
use tantivy::collector::TopDocs;
use tantivy::query::{BooleanQuery, FuzzyTermQuery, Occur, PhraseQuery, Query, QueryParser, TermQuery};
use tantivy::schema::{Field, IndexRecordOption, Schema, Value, STORED, STRING, TEXT};
use tantivy::snippet::SnippetGenerator;
use tantivy::{doc, Index, IndexReader, IndexWriter, ReloadPolicy, Term};

pub struct NexusSearch {
    index: Index,
    reader: IndexReader,
    writer: Mutex<IndexWriter>,
    f_path: Field,
    f_title: Field,
    f_body: Field,
    f_tags: Field,
    f_folder: Field,
}

pub struct SearchBatchItem<'a> {
    pub path: &'a str,
    pub title: &'a str,
    pub body: &'a str,
    pub tags: &'a [String],
    pub folder: &'a str,
    pub is_new: bool,
}

impl NexusSearch {
    pub fn open(index_dir: &Path) -> NexusResult<Self> {
        Self::open_with_budget(index_dir, 24_000_000)
    }

    pub fn open_with_budget(index_dir: &Path, writer_heap_bytes: usize) -> NexusResult<Self> {
        std::fs::create_dir_all(index_dir)?;

        let mut schema_builder = Schema::builder();
        let f_path = schema_builder.add_text_field("path", STRING | STORED);
        let f_title = schema_builder.add_text_field("title", TEXT | STORED);
        let f_body = schema_builder.add_text_field("body", TEXT | STORED);
        let f_tags = schema_builder.add_text_field("tags", TEXT | STORED);
        let f_folder = schema_builder.add_text_field("folder", STRING | STORED);
        let schema = schema_builder.build();

        let index = if index_dir.join("meta.json").exists() {
            Index::open_in_dir(index_dir).or_else(|_| Index::create_in_dir(index_dir, schema.clone()))
        } else {
            Index::create_in_dir(index_dir, schema)
        }
        .map_err(|e| NexusError::Search(e.to_string()))?;

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()
            .map_err(|e| NexusError::Search(e.to_string()))?;

        let clamped_heap = writer_heap_bytes.clamp(15_000_000, 50_000_000);
        let writer = index
            .writer_with_num_threads(1, clamped_heap)
            .map_err(|e| NexusError::Search(e.to_string()))?;

        Ok(Self {
            index,
            reader,
            writer: Mutex::new(writer),
            f_path,
            f_title,
            f_body,
            f_tags,
            f_folder,
        })
    }

    pub fn index_note(
        &self,
        path: &str,
        title: &str,
        body: &str,
        tags: &[String],
        folder: &str,
        commit_now: bool,
    ) -> NexusResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| NexusError::Search("Search writer mutex poisoned".into()))?;

        writer.delete_term(Term::from_field_text(self.f_path, path));
        let tags_joined = tags.join(" ");
        writer
            .add_document(doc!(
                self.f_path => path,
                self.f_title => title,
                self.f_body => body,
                self.f_tags => tags_joined,
                self.f_folder => folder,
            ))
            .map_err(|e| NexusError::Search(e.to_string()))?;

        if commit_now {
            writer
                .commit()
                .map_err(|e| NexusError::Search(e.to_string()))?;
            self.reader
                .reload()
                .map_err(|e| NexusError::Search(e.to_string()))?;
        }
        Ok(())
    }

    pub fn delete_note(&self, path: &str, commit_now: bool) -> NexusResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| NexusError::Search("Search writer mutex poisoned".into()))?;
        writer.delete_term(Term::from_field_text(self.f_path, path));
        if commit_now {
            writer
                .commit()
                .map_err(|e| NexusError::Search(e.to_string()))?;
            self.reader
                .reload()
                .map_err(|e| NexusError::Search(e.to_string()))?;
        }
        Ok(())
    }

    pub fn index_notes_batch(&self, items: &[SearchBatchItem<'_>]) -> NexusResult<()> {
        if items.is_empty() {
            return Ok(());
        }
        let writer = self
            .writer
            .lock()
            .map_err(|_| NexusError::Search("Search writer mutex poisoned".into()))?;
        for item in items {
            if !item.is_new {
                writer.delete_term(Term::from_field_text(self.f_path, item.path));
            }
            let tags_joined = item.tags.join(" ");
            writer
                .add_document(doc!(
                    self.f_path => item.path,
                    self.f_title => item.title,
                    self.f_body => item.body,
                    self.f_tags => tags_joined,
                    self.f_folder => item.folder,
                ))
                .map_err(|e| NexusError::Search(e.to_string()))?;
        }
        Ok(())
    }

    /// Fast candidate path lookup via Tantivy for unlinked mentions (avoids full-vault disk scans).
    pub fn find_candidate_paths(&self, phrase: &str, limit: usize) -> NexusResult<Vec<String>> {
        let words: Vec<String> = phrase
            .split_whitespace()
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase())
            .filter(|w| !w.is_empty())
            .collect();
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let searcher = self.reader.searcher();
        let query: Box<dyn Query> = if words.len() >= 2 {
            let terms: Vec<Term> = words
                .iter()
                .map(|w| Term::from_field_text(self.f_body, w))
                .collect();
            Box::new(PhraseQuery::new(terms))
        } else {
            Box::new(TermQuery::new(
                Term::from_field_text(self.f_body, &words[0]),
                IndexRecordOption::Basic,
            ))
        };
        let top_docs = searcher
            .search(&query, &TopDocs::with_limit(limit))
            .map_err(|e| NexusError::Search(e.to_string()))?;
        let mut paths = Vec::with_capacity(top_docs.len());
        for (_, addr) in top_docs {
            if let Ok(doc) = searcher.doc::<tantivy::TantivyDocument>(addr) {
                if let Some(p) = doc.get_first(self.f_path).and_then(|v| v.as_str()) {
                    paths.push(p.to_string());
                }
            }
        }
        Ok(paths)
    }

    pub fn clear_and_commit(&self) -> NexusResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| NexusError::Search("Search writer mutex poisoned".into()))?;
        writer
            .delete_all_documents()
            .map_err(|e| NexusError::Search(e.to_string()))?;
        writer
            .commit()
            .map_err(|e| NexusError::Search(e.to_string()))?;
        self.reader
            .reload()
            .map_err(|e| NexusError::Search(e.to_string()))?;
        Ok(())
    }

    pub fn commit(&self) -> NexusResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| NexusError::Search("Search writer mutex poisoned".into()))?;
        writer
            .commit()
            .map_err(|e| NexusError::Search(e.to_string()))?;
        self.reader
            .reload()
            .map_err(|e| NexusError::Search(e.to_string()))?;
        Ok(())
    }

    pub fn search(&self, req: &SearchQuery) -> NexusResult<Vec<SearchHit>> {
        let searcher = self.reader.searcher();
        let limit = req.limit.unwrap_or(50).min(200);
        let raw_q = req.query.trim();

        let mut must_clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

        if !raw_q.is_empty() {
            if req.exact_phrase {
                let words: Vec<String> = raw_q
                    .split_whitespace()
                    .map(|w| w.to_lowercase())
                    .collect();
                if words.len() >= 2 {
                    let body_terms: Vec<Term> = words
                        .iter()
                        .map(|w| Term::from_field_text(self.f_body, w))
                        .collect();
                    let title_terms: Vec<Term> = words
                        .iter()
                        .map(|w| Term::from_field_text(self.f_title, w))
                        .collect();
                    let pq = BooleanQuery::new(vec![
                        (Occur::Should, Box::new(PhraseQuery::new(body_terms))),
                        (Occur::Should, Box::new(PhraseQuery::new(title_terms))),
                    ]);
                    must_clauses.push((Occur::Must, Box::new(pq)));
                } else if let Some(word) = words.first() {
                    let tq = BooleanQuery::new(vec![
                        (
                            Occur::Should,
                            Box::new(TermQuery::new(
                                Term::from_field_text(self.f_body, word),
                                IndexRecordOption::WithFreqsAndPositions,
                            )),
                        ),
                        (
                            Occur::Should,
                            Box::new(TermQuery::new(
                                Term::from_field_text(self.f_title, word),
                                IndexRecordOption::WithFreqsAndPositions,
                            )),
                        ),
                    ]);
                    must_clauses.push((Occur::Must, Box::new(tq)));
                }
            } else if req.fuzzy {
                let mut should_terms: Vec<(Occur, Box<dyn Query>)> = Vec::new();
                for word in raw_q.split_whitespace() {
                    let lw = word.to_lowercase();
                    let dist = if lw.len() >= 5 { 2 } else { 1 };
                    should_terms.push((
                        Occur::Should,
                        Box::new(FuzzyTermQuery::new(
                            Term::from_field_text(self.f_title, &lw),
                            dist,
                            true,
                        )),
                    ));
                    should_terms.push((
                        Occur::Should,
                        Box::new(FuzzyTermQuery::new(
                            Term::from_field_text(self.f_body, &lw),
                            dist,
                            true,
                        )),
                    ));
                }
                let parser = QueryParser::for_index(&self.index, vec![self.f_title, self.f_body, self.f_tags]);
                if let Ok(parsed) = parser.parse_query(raw_q) {
                    should_terms.push((Occur::Should, parsed));
                }
                must_clauses.push((Occur::Must, Box::new(BooleanQuery::new(should_terms))));
            } else {
                let mut parser = QueryParser::for_index(&self.index, vec![self.f_title, self.f_body, self.f_tags]);
                parser.set_conjunction_by_default();
                let parsed = parser
                    .parse_query(raw_q)
                    .or_else(|_| {
                        let escaped = raw_q
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                        parser.parse_query(&escaped)
                    })
                    .map_err(|e| NexusError::Search(e.to_string()))?;
                must_clauses.push((Occur::Must, parsed));
            }
        }

        if let Some(tag) = req.tag_filter.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let clean_tag = tag.trim_start_matches('#').to_lowercase();
            let parser = QueryParser::for_index(&self.index, vec![self.f_tags]);
            if let Ok(q) = parser.parse_query(&clean_tag) {
                must_clauses.push((Occur::Must, q));
            }
        }

        if must_clauses.is_empty() {
            return Ok(Vec::new());
        }

        let final_query = BooleanQuery::new(must_clauses);
        let top_docs = searcher
            .search(&final_query, &TopDocs::with_limit(limit * 2))
            .map_err(|e| NexusError::Search(e.to_string()))?;

        let snippet_gen = SnippetGenerator::create(&searcher, &final_query, self.f_body).ok();
        let folder_filter = req
            .folder_filter
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_lowercase());

        let mut hits = Vec::new();
        for (score, doc_addr) in top_docs {
            let doc: tantivy::TantivyDocument = searcher
                .doc(doc_addr)
                .map_err(|e| NexusError::Search(e.to_string()))?;

            let path = doc
                .get_first(self.f_path)
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let title = doc
                .get_first(self.f_title)
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let body = doc
                .get_first(self.f_body)
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let tags_str = doc
                .get_first(self.f_tags)
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            let folder = doc
                .get_first(self.f_folder)
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();

            if let Some(ref ff) = folder_filter {
                let p_lower = path.to_lowercase();
                let f_lower = folder.to_lowercase();
                if f_lower != *ff && !p_lower.starts_with(&format!("{ff}/")) {
                    continue;
                }
            }

            let snippet = snippet_gen
                .as_ref()
                .map(|sg| sg.snippet_from_doc(&doc).to_html())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| body.chars().take(160).collect());

            hits.push(SearchHit {
                path,
                title,
                folder,
                snippet,
                score,
                tags: tags_str
                    .split_whitespace()
                    .map(|s| s.to_string())
                    .collect(),
            });

            if hits.len() >= limit {
                break;
            }
        }

        Ok(hits)
    }
}
