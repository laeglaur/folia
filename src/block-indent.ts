import type { Editor } from '@tiptap/react';

export const blockIndentNodeNames = ['paragraph', 'heading', 'blockquote'];
const blockIndentNodeNameSet = new Set(blockIndentNodeNames);
const blockIndentExcludedAncestorNames = new Set(['codeBlock', 'listItem', 'taskItem', 'table', 'tableRow', 'tableCell', 'tableHeader']);
const maxBlockIndent = 8;

const clampBlockIndent = (value: number) => Math.max(0, Math.min(maxBlockIndent, value));

const parseBlockIndent = (element: HTMLElement) => {
  const raw = element.getAttribute('data-indent');
  if (raw) {
    const numeric = Number.parseInt(raw, 10);
    if (Number.isFinite(numeric)) return clampBlockIndent(numeric);
  }

  const marginLeft = element.style.marginLeft;
  if (!marginLeft) return 0;
  const numeric = Number.parseFloat(marginLeft);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  if (marginLeft.endsWith('em')) return clampBlockIndent(Math.round(numeric / 2));
  if (marginLeft.endsWith('px')) return clampBlockIndent(Math.round(numeric / 32));
  return 0;
};

export const blockIndentAttributes = () => ({
  blockIndent: {
    default: 0,
    parseHTML: (element: HTMLElement) => parseBlockIndent(element),
    renderHTML: (attributes: Record<string, unknown>) => {
      const indent = typeof attributes.blockIndent === 'number' ? clampBlockIndent(attributes.blockIndent) : 0;
      return indent > 0
        ? {
            'data-indent': String(indent),
            style: `margin-left: ${indent * 2}em;`
          }
        : {};
    }
  }
});

const hasExcludedBlockIndentAncestor = (resolvedPos: ReturnType<Editor['state']['doc']['resolve']>, depth: number) => {
  for (let currentDepth = depth - 1; currentDepth >= 0; currentDepth -= 1) {
    if (blockIndentExcludedAncestorNames.has(resolvedPos.node(currentDepth).type.name)) return true;
  }
  return false;
};

export const runTextBlockIndentCommand = (editor: Editor, direction: 'in' | 'out') => {
  const { state } = editor;
  const { selection } = state;
  const targets = new Map<number, NonNullable<ReturnType<Editor['state']['doc']['nodeAt']>>>();

  if (selection.empty) {
    const { $from } = selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      const node = $from.node(depth);
      if (!blockIndentNodeNameSet.has(node.type.name)) continue;
      if (hasExcludedBlockIndentAncestor($from, depth)) return false;
      targets.set($from.before(depth), node);
      break;
    }
  } else {
    state.doc.nodesBetween(selection.from, selection.to, (node, pos, parent) => {
      if (blockIndentExcludedAncestorNames.has(node.type.name)) return false;
      if (!blockIndentNodeNameSet.has(node.type.name)) return true;
      if (parent && blockIndentExcludedAncestorNames.has(parent.type.name)) return false;
      targets.set(pos, node);
      return false;
    });
  }

  if (!targets.size) return false;

  let transaction = state.tr;
  let changed = false;
  targets.forEach((node, pos) => {
    const currentIndent = clampBlockIndent(Number(node.attrs.blockIndent ?? 0));
    const nextIndent = clampBlockIndent(currentIndent + (direction === 'in' ? 1 : -1));
    if (nextIndent === currentIndent) return;
    changed = true;
    transaction = transaction.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      blockIndent: nextIndent
    });
  });

  if (changed) editor.view.dispatch(transaction.scrollIntoView());
  return true;
};
