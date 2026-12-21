use super::*;
#[test]
fn concurrent_card_preserves_main_addition() {
    let mut c = Connection::open_in_memory().unwrap();
    initialize_database(&c).unwrap();
    rebuild_normalized_tables(&c, &demo_normalized_state()).unwrap();
    let mut main = load_page_document_from_database(&c, "page_demo")
        .unwrap()
        .unwrap();
    let mut card = load_block_document_from_database(&c, &main.content.blocks[0].id)
        .unwrap()
        .unwrap();
    let mut extra = main.content.blocks[0].clone();
    extra.id = "new_main_block".into();
    main.page.block_ids.push(extra.id.clone());
    main.content.blocks.push(extra);
    let base = card.content.blocks.clone();
    card.content.blocks[0].content.html = "card changed".into();
    for d in [main, card.clone()] {
        save_document(
            &mut c,
            &SavePageDocumentRequest {
                page: d.page,
                blocks: d.content.blocks,
                operation: None,
            },
            Some(&base),
        )
        .unwrap();
    }
    assert!(
        load_page_document_from_database(&c, "page_demo")
            .unwrap()
            .unwrap()
            .page
            .block_ids
            .contains(&"new_main_block".to_string()),
        "main block lost"
    );
    card.content.blocks[0].content.html = "other edit".into();
    assert!(save_document(
        &mut c,
        &SavePageDocumentRequest {
            page: card.page,
            blocks: card.content.blocks,
            operation: None
        },
        Some(&base)
    )
    .is_err());
    assert_eq!(
        load_page_document_from_database(&c, "page_demo")
            .unwrap()
            .unwrap()
            .content
            .blocks[0]
            .content
            .html,
        "card changed"
    );
}
#[test]
fn cleanup_keeps_revision_media() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = Connection::open_in_memory().unwrap();
    initialize_database(&c).unwrap();
    let a = import_asset_bytes_into_store(
        &c,
        dir.path().into(),
        "image.png".into(),
        "image/png".into(),
        vec![42],
    )
    .unwrap();
    let mut state = demo_normalized_state();
    state.blocks[0].content.html =
        format!(r#"<img data-asset-id="{}" src="{}">"#, a.id, a.asset_url);
    rebuild_normalized_tables(&c, &state).unwrap();
    assert!(referenced_asset_ids_from_database(&c)
        .unwrap()
        .contains(&a.id));
    let mut d = load_page_document_from_database(&c, "page_demo")
        .unwrap()
        .unwrap();
    d.content.blocks[0].content.html = "<p>edited</p>".into();
    save_document(
        &mut c,
        &SavePageDocumentRequest {
            page: d.page,
            blocks: d.content.blocks,
            operation: None,
        },
        None,
    )
    .unwrap();
    let old: String = c
        .query_row(
            "select content_json from page_revisions order by id desc limit 1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(old.contains(&a.id));
    assert!(referenced_asset_ids_from_database(&c)
        .unwrap()
        .contains(&a.id));
    cleanup_orphan_attachments_from_database(&mut c, dir.path().into(), vec![]).unwrap();
    assert!(Path::new(&a.stored_path).exists(), "revision image lost");
}
