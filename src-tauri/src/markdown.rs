use crate::models::{HeadingInfo, ParsedLink, ParsedMarkdown, TaskItem};
use once_cell::sync::Lazy;
use pulldown_cmark::{html, Options, Parser};
use regex::Regex;
use std::collections::HashSet;

static WIKILINK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(!?)\[\[([^\]\n]+)\]\]").expect("valid wikilink regex")
});

static TAG_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?:^|[\s,(])#([A-Za-z][A-Za-z0-9_/-]*)").expect("valid tag regex")
});

static BLOCK_ID_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?:^|\s)\^([A-Za-z0-9_-]{2,64})\s*$").expect("valid block id regex")
});

static HIGHLIGHT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"==([^=\n]+)==").expect("valid highlight regex")
});

static SCRIPT_TAG_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?is)<script[^>]*>.*?</script>|<iframe[^>]*>.*?</iframe>|<object[^>]*>.*?</object>|<embed[^>]*>.*?</embed>|<style[^>]*>.*?</style>|<svg[^>]*>.*?</svg>|<math[^>]*>.*?</math>|<form[^>]*>.*?</form>|<(?:script|iframe|object|embed|svg|math|meta|base|link)[^>]*?/?>")
        .expect("valid script regex")
});

static CALLOUT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?is)<blockquote>\s*<p>\[!(info|tip|warning|danger|note|important)\]\s*([^\n<]*)(.*?)</p>(.*?)</blockquote>")
        .expect("valid callout regex")
});

static JS_URL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:javascript|vbscript|data\s*:\s*text/html)\s*:").expect("valid js url regex")
});

pub fn slugify_heading(text: &str) -> String {
    let mut slug = String::with_capacity(text.len());
    let mut prev_dash = false;
    for ch in text.trim().chars() {
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                slug.push(lc);
            }
            prev_dash = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }
    slug.trim_matches('-').to_string()
}

/// Split optional YAML frontmatter from markdown body.
/// Returns `(frontmatter_json, title_override, body_slice, body_start_line_1_based)`.
pub fn split_frontmatter(raw: &str) -> (serde_json::Value, Option<String>, &str, usize) {
    let normalized = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let mut lines = normalized.split_inclusive('\n');
    let first = match lines.next() {
        Some(l) if l.trim_end_matches(&['\r', '\n'][..]) == "---" => l,
        _ => return (serde_json::json!({}), None, normalized, 1),
    };

    let mut offset = first.len();
    let mut line_num = 2usize;
    let mut yaml_end: Option<(usize, usize)> = None;

    for line in lines {
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed == "---" || trimmed == "..." {
            yaml_end = Some((offset, offset + line.len()));
            line_num += 1;
            break;
        }
        offset += line.len();
        line_num += 1;
    }

    let Some((yaml_content_end, body_start)) = yaml_end else {
        return (serde_json::json!({}), None, normalized, 1);
    };

    let yaml_str = &normalized[first.len()..yaml_content_end];
    let parsed_yaml = serde_yaml::from_str::<serde_json::Value>(yaml_str)
        .ok()
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));

    let title_override = parsed_yaml
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    (parsed_yaml, title_override, &normalized[body_start..], line_num)
}

fn extract_frontmatter_tags(fm: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    for key in ["tags", "tag"] {
        if let Some(val) = fm.get(key) {
            match val {
                serde_json::Value::Array(arr) => {
                    for item in arr {
                        if let Some(s) = item.as_str() {
                            let clean = s.trim().trim_start_matches('#');
                            if !clean.is_empty() {
                                out.push(clean.to_string());
                            }
                        }
                    }
                }
                serde_json::Value::String(s) => {
                    for part in s.split(|c: char| c == ',' || c.is_whitespace()) {
                        let clean = part.trim().trim_start_matches('#');
                        if !clean.is_empty() {
                            out.push(clean.to_string());
                        }
                    }
                }
                _ => {}
            }
        }
    }
    out
}

/// Returns byte ranges of inline backtick spans on a single line so links/tags inside `` `code` `` are ignored.
fn inline_code_ranges(line: &str) -> Vec<(usize, usize)> {
    let mut ranges = Vec::new();
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'`' {
            let start = i;
            let mut ticks = 0;
            while i < bytes.len() && bytes[i] == b'`' {
                ticks += 1;
                i += 1;
            }
            // Find matching closing ticks
            let mut j = i;
            let mut found = None;
            while j < bytes.len() {
                if bytes[j] == b'`' {
                    let close_start = j;
                    let mut close_ticks = 0;
                    while j < bytes.len() && bytes[j] == b'`' {
                        close_ticks += 1;
                        j += 1;
                    }
                    if close_ticks == ticks {
                        found = Some(j);
                        break;
                    }
                    let _ = close_start;
                } else {
                    j += 1;
                }
            }
            if let Some(end) = found {
                ranges.push((start, end));
                i = end;
            }
        } else {
            i += 1;
        }
    }
    ranges
}

fn in_ranges(pos: usize, ranges: &[(usize, usize)]) -> bool {
    ranges.iter().any(|&(s, e)| pos >= s && pos < e)
}

/// Parse a `[[target#heading#^block|alias]]` inner specification.
pub fn parse_wikilink_inner(inner: &str) -> (String, Option<String>, Option<String>, Option<String>) {
    let (left, alias) = match inner.split_once('|') {
        Some((l, r)) => (
            l.trim(),
            Some(r.trim().to_string()).filter(|s| !s.is_empty()),
        ),
        None => (inner.trim(), None),
    };

    let (note_part, heading, block_ref) = match left.split_once('#') {
        Some((n, frag)) => {
            let frag = frag.trim();
            if let Some(stripped) = frag.strip_prefix('^') {
                (
                    n.trim().to_string(),
                    None,
                    Some(stripped.to_string()).filter(|s| !s.is_empty()),
                )
            } else if let Some((h, b)) = frag.split_once("#^") {
                (
                    n.trim().to_string(),
                    Some(h.trim().to_string()).filter(|s| !s.is_empty()),
                    Some(b.trim().to_string()).filter(|s| !s.is_empty()),
                )
            } else {
                (
                    n.trim().to_string(),
                    Some(frag.to_string()).filter(|s| !s.is_empty()),
                    None,
                )
            }
        }
        None => (left.to_string(), None, None),
    };

    (note_part, alias, heading, block_ref)
}

pub fn parse_markdown(raw: &str) -> ParsedMarkdown {
    parse_markdown_opts(raw, true)
}

pub fn parse_markdown_opts(raw: &str, render_html: bool) -> ParsedMarkdown {
    let (frontmatter, title_override, body, body_start_line) = split_frontmatter(raw);

    let mut headings = Vec::new();
    let mut links = Vec::new();
    let mut tag_set: HashSet<String> = HashSet::new();
    let mut tags = Vec::new();
    for t in extract_frontmatter_tags(&frontmatter) {
        if tag_set.insert(t.clone()) {
            tags.push(t);
        }
    }
    let mut block_ids = Vec::new();
    let mut block_set: HashSet<String> = HashSet::new();
    let mut tasks = Vec::new();
    let mut excerpt = String::new();
    let mut task_idx = 0usize;

    let mut in_fence = false;
    let mut fence_char = '`';
    let mut fence_len = 0usize;

    for (idx, raw_line) in body.lines().enumerate() {
        let line_num = body_start_line + idx;
        let trimmed_start = raw_line.trim_start();

        // Track fenced code blocks
        if trimmed_start.starts_with("```") || trimmed_start.starts_with("~~~") {
            let ch = trimmed_start.chars().next().unwrap();
            let count = trimmed_start.chars().take_while(|&c| c == ch).count();
            if !in_fence {
                in_fence = true;
                fence_char = ch;
                fence_len = count;
                continue;
            } else if ch == fence_char && count >= fence_len && trimmed_start[count..].trim().is_empty() {
                in_fence = false;
                continue;
            }
        }

        if in_fence {
            continue;
        }

        // Tasks & Excerpt extraction
        let mut is_task_line = false;
        for prefix in ["- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] ", "* [X] "] {
            if let Some(rest) = trimmed_start.strip_prefix(prefix) {
                let checked = !trimmed_start.starts_with("- [ ] ") && !trimmed_start.starts_with("* [ ] ");
                let text = rest.trim().to_string();
                tasks.push(TaskItem {
                    line_number: line_num,
                    text,
                    checked,
                    task_index: task_idx,
                });
                task_idx += 1;
                is_task_line = true;
                break;
            }
        }
        if !is_task_line
            && excerpt.is_empty()
            && !trimmed_start.is_empty()
            && !trimmed_start.starts_with('#')
            && !trimmed_start.starts_with('>')
        {
            excerpt = trimmed_start.chars().take(160).collect();
        }

        // Headings (ATX)
        if trimmed_start.starts_with('#') {
            let level = trimmed_start.chars().take_while(|&c| c == '#').count();
            if (1..=6).contains(&level) {
                let rest = &trimmed_start[level..];
                if rest.starts_with(' ') || rest.starts_with('\t') {
                    let heading_text = rest.trim().trim_end_matches('#').trim().to_string();
                    if !heading_text.is_empty() {
                        headings.push(HeadingInfo {
                            level: level as u8,
                            slug: slugify_heading(&heading_text),
                            text: heading_text,
                            line: line_num,
                        });
                    }
                }
            }
        }

        let code_ranges = inline_code_ranges(raw_line);
        let snippet = raw_line.trim().chars().take(180).collect::<String>();

        // Wikilinks & Embeds
        for cap in WIKILINK_RE.captures_iter(raw_line) {
            let full = cap.get(0).unwrap();
            if in_ranges(full.start(), &code_ranges) {
                continue;
            }
            let is_embed = cap.get(1).map(|m| m.as_str() == "!").unwrap_or(false);
            let inner = cap.get(2).map(|m| m.as_str()).unwrap_or("");
            let (target_note, alias, heading, block_ref) = parse_wikilink_inner(inner);
            if target_note.is_empty() && heading.is_none() && block_ref.is_none() {
                continue;
            }
            links.push(ParsedLink {
                target_raw: full.as_str().to_string(),
                target_note,
                alias,
                heading,
                block_ref,
                is_embed,
                line_number: line_num,
                context_snippet: snippet.clone(),
            });
        }

        // Inline tags
        for cap in TAG_RE.captures_iter(raw_line) {
            let m = cap.get(1).unwrap();
            if in_ranges(m.start(), &code_ranges) {
                continue;
            }
            let tag = m.as_str().to_string();
            if tag_set.insert(tag.clone()) {
                tags.push(tag);
            }
        }

        // Block IDs at end of line
        if let Some(cap) = BLOCK_ID_RE.captures(raw_line) {
            let m = cap.get(1).unwrap();
            if !in_ranges(m.start(), &code_ranges) {
                let bid = m.as_str().to_string();
                if block_set.insert(bid.clone()) {
                    block_ids.push(bid);
                }
            }
        }
    }

    // Word / character / reading time counts on body
    let plain_text = extract_plain_text(body);
    let word_count = plain_text.split_whitespace().count();
    let char_count = body.chars().count();
    let reading_time_minutes = ((word_count as f64) / 200.0).ceil().max(1.0) as usize;
    let html_preview = if render_html {
        render_markdown_to_html(body)
    } else {
        String::new()
    };

    ParsedMarkdown {
        title_override,
        frontmatter,
        body: body.to_string(),
        html_preview,
        headings,
        links,
        tags,
        block_ids,
        tasks,
        excerpt,
        word_count,
        char_count,
        reading_time_minutes,
        plain_text,
    }
}

fn extract_plain_text(body: &str) -> String {
    let parser = Parser::new_ext(body, Options::all());
    let mut out = String::with_capacity(body.len());
    for event in parser {
        match event {
            pulldown_cmark::Event::Text(t) | pulldown_cmark::Event::Code(t) => {
                out.push_str(&t);
                out.push(' ');
            }
            pulldown_cmark::Event::SoftBreak | pulldown_cmark::Event::HardBreak => {
                out.push('\n');
            }
            _ => {}
        }
    }
    out
}

fn escape_html_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn escape_html_text(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Pre-process non-CommonMark Obsidian syntax (`[[wikilinks]]`, `![[embeds]]`, `==highlights==`, `#tags`)
/// outside fenced code blocks and inline code spans before feeding into pulldown-cmark.
fn preprocess_obsidian_syntax(body: &str) -> String {
    let mut out_lines = Vec::new();
    let mut in_fence = false;
    let mut fence_char = '`';
    let mut fence_len = 0usize;

    for raw_line in body.lines() {
        let trimmed = raw_line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let ch = trimmed.chars().next().unwrap();
            let count = trimmed.chars().take_while(|&c| c == ch).count();
            if !in_fence {
                in_fence = true;
                fence_char = ch;
                fence_len = count;
                out_lines.push(raw_line.to_string());
                continue;
            } else if ch == fence_char && count >= fence_len && trimmed[count..].trim().is_empty() {
                in_fence = false;
                out_lines.push(raw_line.to_string());
                continue;
            }
        }
        if in_fence {
            out_lines.push(raw_line.to_string());
            continue;
        }

        let code_ranges = inline_code_ranges(raw_line);
        // Transform ==highlight== outside code
        let mut line = transform_outside_ranges(raw_line, &code_ranges, |seg| {
            let s1 = HIGHLIGHT_RE.replace_all(seg, |caps: &regex::Captures| {
                format!(
                    "<mark class=\"nexus-highlight\">{}</mark>",
                    escape_html_text(&caps[1])
                )
            });
            let s2 = WIKILINK_RE.replace_all(&s1, |caps: &regex::Captures| {
                let is_embed = &caps[1] == "!";
                let inner = &caps[2];
                let (note, alias, heading, block_ref) = parse_wikilink_inner(inner);
                let display = alias.clone().unwrap_or_else(|| {
                    if let Some(h) = &heading {
                        if note.is_empty() {
                            format!("#{h}")
                        } else {
                            format!("{note} > {h}")
                        }
                    } else if let Some(b) = &block_ref {
                        format!("{note} > ^{b}")
                    } else {
                        note.clone()
                    }
                });
                if is_embed {
                    format!(
                        "<div class=\"nexus-embed\" data-target=\"{}\" data-heading=\"{}\" data-block=\"{}\">Embedded: {}</div>",
                        escape_html_attr(&note),
                        escape_html_attr(heading.as_deref().unwrap_or("")),
                        escape_html_attr(block_ref.as_deref().unwrap_or("")),
                        escape_html_text(&display)
                    )
                } else {
                    format!(
                        "<a href=\"#\" class=\"nexus-wikilink\" data-target=\"{}\" data-heading=\"{}\" data-block=\"{}\">{}</a>",
                        escape_html_attr(&note),
                        escape_html_attr(heading.as_deref().unwrap_or("")),
                        escape_html_attr(block_ref.as_deref().unwrap_or("")),
                        escape_html_text(&display)
                    )
                }
            });
            s2.into_owned()
        });

        // Strip trailing ^block-id into a subtle badge
        if let Some(cap) = BLOCK_ID_RE.captures(&line) {
            let full = cap.get(0).unwrap();
            let bid = cap.get(1).unwrap().as_str();
            let prefix = &line[..full.start()];
            line = format!(
                "{} <span class=\"nexus-block-id\" data-block-id=\"{}\">^{}</span>",
                prefix,
                escape_html_attr(bid),
                escape_html_text(bid)
            );
        }

        out_lines.push(line);
    }

    out_lines.join("\n")
}

fn transform_outside_ranges<F>(line: &str, ranges: &[(usize, usize)], mut f: F) -> String
where
    F: FnMut(&str) -> String,
{
    if ranges.is_empty() {
        return f(line);
    }
    let mut result = String::with_capacity(line.len());
    let mut cursor = 0;
    for &(s, e) in ranges {
        if s > cursor {
            result.push_str(&f(&line[cursor..s]));
        }
        result.push_str(&line[s..e]);
        cursor = e;
    }
    if cursor < line.len() {
        result.push_str(&f(&line[cursor..]));
    }
    result
}

static ON_EVENT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?i)\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)"#).expect("valid event attr regex")
});

pub fn render_markdown_to_html(body: &str) -> String {
    let preprocessed = preprocess_obsidian_syntax(body);
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_TASKLISTS);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_FOOTNOTES);
    options.insert(Options::ENABLE_HEADING_ATTRIBUTES);

    let parser = Parser::new_ext(&preprocessed, options);
    let mut raw_html = String::new();
    html::push_html(&mut raw_html, parser);

    // Transform > [!type] Title blockquotes into styled Notion/Obsidian callouts
    let with_callouts = CALLOUT_RE.replace_all(&raw_html, |caps: &regex::Captures| {
        let raw_kind = caps[1].to_ascii_lowercase();
        let kind = match raw_kind.as_str() {
            "tip" => "tip",
            "warning" => "warning",
            "danger" | "important" => "danger",
            _ => "info",
        };
        let title_raw = caps[2].trim();
        let title = if title_raw.is_empty() {
            kind.to_ascii_uppercase()
        } else {
            title_raw.to_string()
        };
        let first_para_rest = caps[3].trim();
        let trailing_blocks = caps[4].trim();
        let mut inner = String::new();
        if !first_para_rest.is_empty() {
            inner.push_str(&format!("<p>{first_para_rest}</p>"));
        }
        if !trailing_blocks.is_empty() {
            inner.push_str(trailing_blocks);
        }
        format!(
            "<div class=\"nexus-callout nexus-callout-{kind}\"><div class=\"nexus-callout-title\">{title}</div><div class=\"nexus-callout-body\">{inner}</div></div>"
        )
    });

    // Sanitize dangerous tags, inline event handlers, and javascript: URIs
    let no_scripts = SCRIPT_TAG_RE.replace_all(&with_callouts, "");
    let no_events = ON_EVENT_RE.replace_all(&no_scripts, "");
    let safe_html = JS_URL_RE.replace_all(&no_events, "blocked:");
    safe_html.into_owned()
}

/// Rewrite wikilinks in `content` when a note moves/renames from `old_rel_path` to `new_rel_path`.
/// Returns `(updated_content, changed)`.
pub fn rewrite_links_for_rename(
    content: &str,
    old_rel_path: &str,
    new_rel_path: &str,
) -> (String, bool) {
    let old_no_ext = old_rel_path.strip_suffix(".md").unwrap_or(old_rel_path);
    let new_no_ext = new_rel_path.strip_suffix(".md").unwrap_or(new_rel_path);
    let old_stem = old_no_ext.rsplit('/').next().unwrap_or(old_no_ext);
    let new_stem = new_no_ext.rsplit('/').next().unwrap_or(new_no_ext);

    let use_full_path = new_no_ext.contains('/');
    let mut changed = false;
    let mut out = Vec::new();
    let mut in_fence = false;
    let mut fence_char = '`';
    let mut fence_len = 0usize;

    for raw_line in content.split_inclusive('\n') {
        let trimmed = raw_line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let ch = trimmed.chars().next().unwrap();
            let count = trimmed.chars().take_while(|&c| c == ch).count();
            if !in_fence {
                in_fence = true;
                fence_char = ch;
                fence_len = count;
                out.push(raw_line.to_string());
                continue;
            } else if ch == fence_char && count >= fence_len && trimmed[count..].trim().is_empty() {
                in_fence = false;
                out.push(raw_line.to_string());
                continue;
            }
        }

        if in_fence {
            out.push(raw_line.to_string());
            continue;
        }

        let code_ranges = inline_code_ranges(raw_line);
        let rewritten = transform_outside_ranges(raw_line, &code_ranges, |seg| {
            WIKILINK_RE
                .replace_all(seg, |caps: &regex::Captures| {
                    let prefix = &caps[1];
                    let inner = &caps[2];
                    let (target_note, alias, heading, block_ref) = parse_wikilink_inner(inner);
                    let target_clean = target_note.strip_suffix(".md").unwrap_or(&target_note);

                    let matches_old = target_clean.eq_ignore_ascii_case(old_no_ext)
                        || target_clean.eq_ignore_ascii_case(old_stem);

                    if !matches_old {
                        return caps[0].to_string();
                    }

                    changed = true;
                    let replacement_target = if target_clean.contains('/') || use_full_path {
                        if target_clean.contains('/') {
                            new_no_ext
                        } else {
                            new_stem
                        }
                    } else {
                        new_stem
                    };

                    let mut rebuilt = String::new();
                    rebuilt.push_str(prefix);
                    rebuilt.push_str("[[");
                    rebuilt.push_str(replacement_target);
                    if let Some(h) = heading {
                        rebuilt.push('#');
                        rebuilt.push_str(&h);
                    }
                    if let Some(b) = block_ref {
                        rebuilt.push_str("#^");
                        rebuilt.push_str(&b);
                    }
                    if let Some(a) = alias {
                        rebuilt.push('|');
                        rebuilt.push_str(&a);
                    }
                    rebuilt.push_str("]]");
                    rebuilt
                })
                .into_owned()
        });
        out.push(rewritten);
    }

    (out.concat(), changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_frontmatter_links_tags_and_blocks() {
        let md = r#"---
title: Architecture Overview
tags: [rust, architecture]
---
# Overview
See [[Design Doc|the design]] and [[Specs#Storage]] and ![[diagram.png]].
Also check `[[Ignored Link]]` and #knowledge-graph ^para-1
"#;
        let parsed = parse_markdown(md);
        assert_eq!(parsed.title_override.as_deref(), Some("Architecture Overview"));
        assert_eq!(parsed.headings.len(), 1);
        assert_eq!(parsed.headings[0].text, "Overview");
        assert_eq!(parsed.links.len(), 3);
        assert_eq!(parsed.links[0].target_note, "Design Doc");
        assert_eq!(parsed.links[0].alias.as_deref(), Some("the design"));
        assert_eq!(parsed.links[1].heading.as_deref(), Some("Storage"));
        assert!(parsed.links[2].is_embed);
        assert!(parsed.tags.contains(&"rust".to_string()));
        assert!(parsed.tags.contains(&"knowledge-graph".to_string()));
        assert_eq!(parsed.block_ids, vec!["para-1".to_string()]);
    }

    #[test]
    fn rewrites_wikilinks_on_rename() {
        let src = "Link to [[Old Note|Alias]] and [[Old Note#Intro]] and `[[Old Note]]`.";
        let (updated, changed) = rewrite_links_for_rename(src, "Old Note.md", "New Note.md");
        assert!(changed);
        assert_eq!(
            updated,
            "Link to [[New Note|Alias]] and [[New Note#Intro]] and `[[Old Note]]`."
        );
    }

    #[test]
    fn renders_callouts_and_sanitizes_scripts() {
        let md = "> [!danger] Deadline\n> Pay invoice today\n\n<span style=\"color:#2E7D5B\">Forest</span> <script>alert(1)</script><svg onload=alert(2)></svg><img src=\"x\" onerror=\"alert(3)\">";
        let html = render_markdown_to_html(md);
        assert!(html.contains("nexus-callout-danger"));
        assert!(html.contains("Deadline"));
        assert!(html.contains("#2E7D5B"));
        assert!(!html.contains("<script>"));
        assert!(!html.contains("<svg"));
        assert!(!html.contains("onerror"));
    }
}
