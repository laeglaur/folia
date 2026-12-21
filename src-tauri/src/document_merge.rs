use super::*;

// Merge against the snapshot the editor actually saw, inside the write transaction.
// Absence from an editor snapshot never deletes a block. Deletion has its own command.
pub(super) fn merge_document(
    request: &SavePageDocumentRequest,
    base: &[NormalizedBlock],
    page: &NormalizedPage,
    stored: &[NormalizedBlock],
) -> Result<SavePageDocumentRequest, String> {
    let previous: HashMap<_, _> = base.iter().map(|b| (&b.id, b)).collect();
    let mut merged: HashMap<_, _> = stored.iter().map(|b| (b.id.clone(), b.clone())).collect();
    let mut ids = page.block_ids.clone();
    let conflict = "DOCUMENT_CONFLICT: 其他窗口已修改此内容。关闭窗口时可另存为草稿。";
    for local in &request.blocks {
        let old = previous.get(&local.id);
        match merged.get_mut(&local.id) {
            None if old.is_none() => {
                merged.insert(local.id.clone(), local.clone());
                ids.push(local.id.clone());
            }
            None => {
                if old.is_some_and(|b| {
                    b.content != local.content
                        || b.pinned != local.pinned
                        || b.collapsed != local.collapsed
                }) {
                    return Err(conflict.into());
                }
            }
            Some(current) => {
                let Some(old) = old else {
                    if current.content != local.content {
                        return Err(conflict.into());
                    }
                    continue;
                };
                let changed = old.content != local.content;
                if changed && current.content != old.content && current.content != local.content {
                    return Err(conflict.into());
                }
                if changed {
                    current.content = local.content.clone();
                }
                if old.pinned != local.pinned {
                    current.pinned = local.pinned;
                }
                if old.collapsed != local.collapsed {
                    current.collapsed = local.collapsed;
                }
                if changed || old.pinned != local.pinned || old.collapsed != local.collapsed {
                    current.updated_at = local.updated_at.clone();
                }
            }
        }
    }
    let mut next = request.clone();
    let kind = request.operation.as_ref().map(|op| op.kind.as_str());
    if matches!(
        kind,
        Some("page.reorder_blocks" | "page.keyboard_move_block" | "block.restore_delete")
    ) {
        if !page.block_ids.iter().eq(base.iter().map(|b| &b.id)) {
            return Err(conflict.into());
        }
        ids = request.page.block_ids.clone();
    }
    next.blocks = ids
        .iter()
        .map(|id| merged.remove(id).ok_or_else(|| conflict.to_string()))
        .collect::<Result<_, _>>()?;
    if !merged.is_empty() {
        return Err(conflict.into());
    }
    next.page.block_ids = ids;
    next.page.metadata = page.metadata.clone();
    if kind != Some("page.set_block_order") {
        next.page.block_order = page.block_order.clone();
    }
    Ok(next)
}
