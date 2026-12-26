export const htmlToMarkdown = (html: string, compact = false) => {
  const container = document.createElement('div');
  container.innerHTML = html;

  const escapeMarkdown = (value: string) => value.replace(/\u00a0/g, ' ');
  const codeLanguageFor = (element: HTMLElement) => {
    const candidates = [
      element.querySelector('code'),
      element,
      element.firstElementChild
    ].filter(Boolean) as HTMLElement[];
    for (const candidate of candidates) {
      const className = typeof candidate.className === 'string' ? candidate.className : '';
      const language = className.match(/(?:^|\s)(?:language-|lang-)([a-z0-9_+#.-]+)(?=\s|$)/i)?.[1]
        ?? candidate.getAttribute('data-language')
        ?? candidate.getAttribute('data-lang');
      if (language) return language.trim().toLowerCase();
    }
    return '';
  };

  const textForChildren = (node: Node, depth = 0): string =>
    Array.from(node.childNodes).map((child) => nodeToMarkdown(child, depth)).join('');

  const listItemBody = (element: HTMLElement, depth: number) => {
    const clone = element.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(':scope > ul, :scope > ol').forEach((list) => list.remove());
    clone.querySelectorAll(':scope > div > ul, :scope > div > ol').forEach((list) => list.remove());
    clone.querySelectorAll(':scope > label').forEach((label) => label.remove());
    const body = textForChildren(clone, depth).replace(/\n+/g, ' ').trim();
    return body || (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  };

  const nestedLists = (element: HTMLElement, depth: number) =>
    Array.from(element.querySelectorAll(':scope > ul, :scope > ol, :scope > div > ul, :scope > div > ol'))
      .map((list) => nodeToMarkdown(list, depth + 1))
      .join('');

  const listMarkerForItem = (item: HTMLElement, index: number, ordered: boolean) => {
    const checked = item.getAttribute('data-checked');
    if (checked === 'true') return '- [x]';
    if (checked === 'false') return '- [ ]';
    if (!ordered) return '-';
    const parent = item.parentElement;
    const start = Number.parseInt(parent?.getAttribute('start') ?? '1', 10) || 1;
    const value = Number.parseInt(item.getAttribute('value') ?? '', 10);
    return `${Number.isFinite(value) ? value : start + index}.`;
  };

  const fallbackListItemIndex = (item: HTMLElement) => {
    const siblings = Array.from(item.parentElement?.children ?? [])
      .filter((child): child is HTMLElement => child instanceof HTMLElement && child.tagName.toLowerCase() === 'li');
    const index = siblings.indexOf(item);
    return index >= 0 ? index : 0;
  };

  function nodeToMarkdown(node: Node, depth = 0): string {
    if (node.nodeType === Node.TEXT_NODE) return escapeMarkdown(node.textContent ?? '');
    if (!(node instanceof HTMLElement)) return textForChildren(node, depth);

    const tag = node.tagName.toLowerCase();
    if (tag === 'br') return '\n';
    if (tag === 'strong' || tag === 'b') return `**${textForChildren(node, depth)}**`;
    if (tag === 'em' || tag === 'i') return `*${textForChildren(node, depth)}*`;
    if (tag === 'u') return `~${textForChildren(node, depth)}~`;
    if (tag === 's' || tag === 'del') return `~~${textForChildren(node, depth)}~~`;
    if (tag === 'mark') return `==${textForChildren(node, depth)}==`;
    if (tag === 'code' && node.parentElement?.tagName.toLowerCase() !== 'pre') {
      const value = node.textContent ?? '';
      const ticks = '`'.repeat(Math.max(1, ...Array.from(value.matchAll(/`+/g), m => m[0].length + 1)));
      const pad = /^`|`$|^ .* $/.test(value) ? ' ' : '';
      return ticks + pad + value + pad + ticks;
    }
    if (tag === 'pre') {
      const codeText = node.querySelector('code')?.textContent ?? node.textContent ?? '';
      const fence = '`'.repeat(Math.max(3, ...Array.from(codeText.matchAll(/`+/g), match => match[0].length + 1)));
      return `\n${fence}${codeLanguageFor(node)}\n${codeText.replace(/\n$/, '')}\n${fence}\n`;
    }
    if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag.slice(1)))} ${textForChildren(node, depth).trim()}` + (compact ? '\n' : '\n\n');
    if (tag === 'p') return `${textForChildren(node, depth).trim()}` + (compact ? '\n' : '\n\n');
    if (tag === 'blockquote') {
      const body = textForChildren(node, depth).trim().split('\n').map((line) => `> ${line}`).join('\n');
      return `${body}\n\n`;
    }
    if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      return Array.from(node.children)
        .filter((child): child is HTMLElement => child instanceof HTMLElement && child.tagName.toLowerCase() === 'li')
        .map((item, index) => {
          const indent = '  '.repeat(depth);
          const marker = listMarkerForItem(item, index, ordered);
          return `${indent}${marker} ${listItemBody(item, depth)}\n${nestedLists(item, depth)}`;
        })
        .join('');
    }
    if (tag === 'li') {
      const parentTag = node.parentElement?.tagName.toLowerCase();
      const marker = listMarkerForItem(node, fallbackListItemIndex(node), parentTag === 'ol');
      return `${'  '.repeat(depth)}${marker} ${listItemBody(node, depth)}\n${nestedLists(node, depth)}`;
    }
    if (tag === 'table') {
      const rows = Array.from(node.querySelectorAll('tr')).map((row) =>
        Array.from(row.children).map((cell) => textForChildren(cell).trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|'))
      );
      if (!rows.length) return '';
      const columnCount = Math.max(...rows.map((row) => row.length));
      const normalized = rows.map((row) => Array.from({ length: columnCount }, (_, index) => row[index] ?? ''));
      const [header, ...body] = normalized;
      return [
        `| ${header.join(' | ')} |`,
        `| ${header.map(() => '---').join(' | ')} |`,
        ...body.map((row) => `| ${row.join(' | ')} |`)
      ].join('\n') + '\n\n';
    }
    if (tag === 'img') return `![${node.getAttribute('alt') ?? ''}](${node.getAttribute('src') ?? ''})`;
    if (tag === 'video' || tag === 'audio') return node.getAttribute('src') ? `${node.getAttribute('src')}\n\n` : '';
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? '';
      return `[${textForChildren(node, depth) || href}](${href})`;
    }
    if (tag === 'div' || tag === 'section') return textForChildren(node, depth);
    return textForChildren(node, depth);
  }

  return textForChildren(container).trim();
};
