use base64::Engine;
use nexus_notes_lib::error::NexusError;
use nexus_notes_lib::markdown::parse_markdown;
use nexus_notes_lib::models::SearchQuery;
use nexus_notes_lib::vault::VaultEngine;
use std::fs;
use std::time::Instant;
use tempfile::tempdir;

fn generate_synthetic_vault(
    root: &std::path::Path,
    note_count: usize,
    folder_count: usize,
    links_per_note: usize,
) {
    for f in 0..folder_count {
        fs::create_dir_all(root.join(format!("folder_{f:04}"))).unwrap();
    }
    for i in 0..note_count {
        let f = i % folder_count;
        let path = root.join(format!("folder_{f:04}/Note_{i:05}.md"));
        let mut body = format!(
            "---\ntitle: Note {i}\ndate: \"2026-12-{:02}\"\ndateType: \"{}\"\nstatus: \"To Do\"\ncategory: \"Expense\"\nbudget: 100\namount: 25\ntags: [tag_{}, group_{}]\n---\n\n# Note {i}\n\nSynthetic benchmark note {i} covering systems engineering and Rust performance.\n\n- [ ] Task item for note {i}\n\n",
            (i % 28) + 1,
            if i % 10 == 0 { "payment" } else { "note" },
            i % 40,
            i % 10
        );
        for l in 1..=links_per_note {
            let target = (i + l * 7) % note_count;
            body.push_str(&format!("See [[Note_{target:05}]] "));
        }
        body.push('\n');
        fs::write(path, body).unwrap();
    }
}

#[tokio::test]
async fn bench_synthetic_vault_1000() {
    let dir = tempdir().unwrap();
    generate_synthetic_vault(dir.path(), 1000, 100, 5);

    let t_cold = Instant::now();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();
    let cold_ms = t_cold.elapsed().as_millis();
    drop(engine);

    let t_warm = Instant::now();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();
    let warm_ms = t_warm.elapsed().as_millis();

    let t_read = Instant::now();
    let doc = engine.read_note("folder_0000/Note_00000.md").await.unwrap();
    let read_ms = t_read.elapsed().as_millis();

    let t_save = Instant::now();
    let updated_content = format!("{}\nAppended line for save latency test.\n", doc.content);
    engine
        .save_note("folder_0000/Note_00000.md", &updated_content)
        .await
        .unwrap();
    let save_ms = t_save.elapsed().as_millis();

    let t_search = Instant::now();
    let hits = engine
        .search(&SearchQuery {
            query: "systems engineering".into(),
            fuzzy: true,
            exact_phrase: false,
            tag_filter: None,
            folder_filter: None,
            limit: Some(25),
        })
        .unwrap();
    let search_ms = t_search.elapsed().as_millis();

    let t_graph = Instant::now();
    let graph = engine
        .get_graph_data(None, 2, false, false, None, None)
        .await
        .unwrap();
    let graph_ms = t_graph.elapsed().as_millis();

    let t_db = Instant::now();
    let summary = engine.list_database_records(None).await.unwrap();
    let db_ms = t_db.elapsed().as_millis();

    println!(
        "BENCH_1000_NOTES cold_ms={cold_ms} warm_ms={warm_ms} read_ms={read_ms} save_ms={save_ms} search_ms={search_ms} graph_ms={graph_ms} db_ms={db_ms} nodes={} edges={} hits={} db_records={}",
        graph.nodes.len(),
        graph.edges.len(),
        hits.len(),
        summary.records.len()
    );
    assert_eq!(summary.records.len(), 1000);
}

#[tokio::test]
async fn conflict_detection_and_version_history_restore() {
    let dir = tempdir().unwrap();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();

    let created = engine
        .create_note("ConflictTest.md", "# V1\n\nInitial version.\n")
        .await
        .unwrap();

    // Save normal v2 (should snapshot v1 into note_versions)
    let v2 = engine
        .save_note_checked(
            "ConflictTest.md",
            "# V2\n\nUpdated inside app.\n",
            Some(&created.content_hash),
            false,
        )
        .await
        .unwrap();

    let versions = engine.list_note_versions("ConflictTest.md").await.unwrap();
    assert!(!versions.is_empty(), "Expected snapshot of V1 in version history");

    // Simulate external edit on disk bypassing engine
    let abs = dir.path().join("ConflictTest.md");
    fs::write(&abs, "# External V3\n\nModified on disk.\n").unwrap();

    // Attempt stale save with v2 hash -> must return Conflict without overwriting disk
    let err = engine
        .save_note_checked(
            "ConflictTest.md",
            "# App Stale Overwrite\n",
            Some(&v2.content_hash),
            false,
        )
        .await
        .unwrap_err();
    match err {
        NexusError::Conflict { disk_content, .. } => {
            assert!(disk_content.contains("External V3"));
        }
        other => panic!("Expected NexusError::Conflict, got {other:?}"),
    }
    let on_disk = fs::read_to_string(&abs).unwrap();
    assert!(on_disk.contains("External V3"));

    // Restore V1 from version history
    let restored = engine
        .restore_note_version(&versions[0].id)
        .await
        .unwrap();
    assert!(restored.content.contains("# V1"));
}

#[tokio::test]
async fn sqlite_corruption_recovery_from_markdown_source_of_truth() {
    let dir = tempdir().unwrap();
    {
        let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
            .await
            .unwrap();
        engine
            .create_note("Alpha.md", "# Alpha\n\nLinks to [[Beta]] and #resilience\n")
            .await
            .unwrap();
        engine
            .create_note("Beta.md", "# Beta\n\nImportant user data preserved on disk.\n")
            .await
            .unwrap();
        engine.close().await;
    }

    // Corrupt SQLite database header bytes deliberately (and remove WAL/SHM so replay doesn't mask it)
    let db_path = dir.path().join(".nexus").join("nexus.db");
    let wal_path = dir.path().join(".nexus").join("nexus.db-wal");
    let shm_path = dir.path().join(".nexus").join("nexus.db-shm");
    if wal_path.exists() {
        let _ = fs::remove_file(&wal_path);
    }
    if shm_path.exists() {
        let _ = fs::remove_file(&shm_path);
    }
    fs::write(&db_path, b"NOT A VALID SQLITE DATABASE HEADER - CORRUPT BYTES").unwrap();

    // Reopening must quarantine corrupt DB and reconstruct all indexes from Markdown
    let recovered = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();
    let stats = recovered.get_vault_stats().await.unwrap();
    assert_eq!(stats.note_count, 2);
    assert!(stats.link_count >= 1);

    let beta = recovered.read_note("Beta.md").await.unwrap();
    assert!(beta.content.contains("Important user data preserved on disk."));
    assert_eq!(beta.backlinks.len(), 1);
    assert_eq!(beta.backlinks[0].source_path, "Alpha.md");

    let nexus_entries: Vec<String> = fs::read_dir(dir.path().join(".nexus"))
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    let has_corrupt_quarantine = nexus_entries
        .iter()
        .any(|name| name.starts_with("nexus.db.corrupt."));
    assert!(
        has_corrupt_quarantine,
        "Expected corrupt DB quarantine copy in .nexus, found: {nexus_entries:?}"
    );
}

#[tokio::test]
async fn security_and_malformed_input_resilience() {
    let dir = tempdir().unwrap();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();

    // Traversal attempts must fail
    assert!(engine.read_note("../outside.md").await.is_err());
    assert!(engine.create_note("..\\escape.md", "bad").await.is_err());

    // Executable attachment extensions must be blocked
    let dummy_b64 = base64::engine::general_purpose::STANDARD.encode(b"MZ_FAKE_PAYLOAD");
    assert!(engine
        .save_attachment_base64("Attachments", "payload.exe", &dummy_b64)
        .is_err());
    assert!(engine
        .save_attachment_base64("Attachments", "script.ps1", &dummy_b64)
        .is_err());
    // Benign image/png payload succeeds
    let ok_rel = engine
        .save_attachment_base64("Attachments", "diagram.png", &dummy_b64)
        .unwrap();
    assert_eq!(ok_rel, "Attachments/diagram.png");

    // Malformed YAML frontmatter, XSS payloads, empty file, and Unicode filenames must not panic
    let doc_bad_yaml = engine
        .create_note(
            "Projects/Café_日本語_🚀.md",
            "---\nunclosed: [1, 2\n---\n\n# Café 🚀\n\n<svg onload=alert(1)></svg>\n[bad](javascript:alert(2))\n[vb](vbscript:msgbox(1))\n",
        )
        .await
        .unwrap();
    assert!(!doc_bad_yaml.html_preview.contains("onload="));
    assert!(!doc_bad_yaml.html_preview.contains("javascript:"));
    assert!(!doc_bad_yaml.html_preview.contains("vbscript:"));

    let empty_doc = engine.create_note("Empty.md", "").await.unwrap();
    assert_eq!(empty_doc.word_count, 0);

    // Parser property-style resilience over varied adversarial inputs
    for sample in [
        "",
        "---\n---\n",
        "[[[[nested]]]] ![[embed]] #tag/sub ^block-1",
        "```rust\n- [ ] inside fence\n[[not a link]]\n```\n- [x] outside task",
        &"x".repeat(64 * 1024),
    ] {
        let parsed = parse_markdown(sample);
        assert!(parsed.word_count <= sample.len());
    }

    // Auto-backup write succeeds
    let backup_rel = engine.write_auto_backup().await.unwrap();
    assert_eq!(backup_rel, ".nexus/auto-backup.json");
    assert!(dir.path().join(".nexus").join("auto-backup.json").exists());
}

#[tokio::test]
async fn repeated_open_close_cycles() {
    let dir = tempdir().unwrap();
    {
        let eng = VaultEngine::open_or_init(dir.path().to_path_buf())
            .await
            .unwrap();
        eng.create_note("Cycle.md", "# Cycle\n\n- [ ] Check\n")
            .await
            .unwrap();
    }
    for _ in 0..8 {
        let eng = VaultEngine::open_or_init(dir.path().to_path_buf())
            .await
            .unwrap();
        let stats = eng.get_vault_stats().await.unwrap();
        assert_eq!(stats.note_count, 1);
    }
}

#[tokio::test]
async fn stress_synthetic_vault_10000_notes_50000_links_1000_folders() {
    let dir = tempdir().unwrap();
    generate_synthetic_vault(dir.path(), 10_000, 1_000, 5);

    let t_cold = Instant::now();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();
    let cold_ms = t_cold.elapsed().as_millis();
    let stats = engine.get_vault_stats().await.unwrap();
    drop(engine);

    let t_warm = Instant::now();
    let engine = VaultEngine::open_or_init(dir.path().to_path_buf())
        .await
        .unwrap();
    let warm_ms = t_warm.elapsed().as_millis();

    let t_read = Instant::now();
    let doc = engine.read_note("folder_0000/Note_00000.md").await.unwrap();
    let read_ms = t_read.elapsed().as_millis();

    let t_save = Instant::now();
    engine
        .save_note_checked(
            "folder_0000/Note_00000.md",
            &format!("{}\n10k stress update line.\n", doc.content),
            Some(&doc.content_hash),
            false,
        )
        .await
        .unwrap();
    let save_ms = t_save.elapsed().as_millis();

    let t_search = Instant::now();
    let hits = engine
        .search(&SearchQuery {
            query: "systems engineering".into(),
            fuzzy: true,
            exact_phrase: false,
            tag_filter: None,
            folder_filter: None,
            limit: Some(50),
        })
        .unwrap();
    let search_ms = t_search.elapsed().as_millis();

    let t_graph = Instant::now();
    let graph = engine
        .get_graph_data(None, 2, false, false, None, None)
        .await
        .unwrap();
    let graph_ms = t_graph.elapsed().as_millis();

    let t_db = Instant::now();
    let db_summary = engine.list_database_records(Some("folder_0000")).await.unwrap();
    let db_ms = t_db.elapsed().as_millis();

    println!(
        "STRESS_10000_NOTES cold_ms={cold_ms} warm_ms={warm_ms} read_ms={read_ms} save_ms={save_ms} search_ms={search_ms} graph_ms={graph_ms} db_ms={db_ms} notes={} links={} nodes={} edges={} hits={} folder_records={}",
        stats.note_count,
        stats.link_count,
        graph.nodes.len(),
        graph.edges.len(),
        hits.len(),
        db_summary.records.len()
    );

    assert_eq!(stats.note_count, 10_000);
    assert_eq!(stats.link_count, 50_000);
    assert_eq!(graph.nodes.len(), 10_000);
    assert_eq!(graph.edges.len(), 50_000);
    assert_eq!(db_summary.records.len(), 10);
}
