import type { Block, Page } from './types';

type FoliaWidgetRun = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  highlight?: boolean;
  color?: string;
  backgroundColor?: string;
};

type FoliaWidgetLine = {
  imageData?: string;
  imageSource?: string;
  kind: 'text' | 'heading' | 'task' | 'bullet' | 'numbered' | 'quote' | 'code' | 'image';
  text: string;
  runs?: FoliaWidgetRun[];
  indent?: number;
  checked?: boolean;
  ordinal?: number;
};

type FoliaWidgetBlockSnapshot = {
  id: string;
  pageId: string;
  pageTitle: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
  lines: FoliaWidgetLine[];
};

const normalizeWidgetText = (value: string) => value
  .replace(/\u00a0/g, ' ')
  .replace(/\r\n?/g, '\n')
  .replace(/\t/g, '    ')
  .split('\n')
  .map((line) => line.replace(/[ ]+$/g, ''))
  .join('\n')
  .trim();

const compactWidgetPreview = (value: string, max = 72) => {
  const compact = normalizeWidgetText(value).replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max - 1)}...` : compact;
};

const widgetColorToHex = (value: string | null | undefined) => {
  const raw = (value ?? '').trim().toLowerCase();
  if (!raw || raw === 'inherit' || raw === 'initial' || raw === 'unset' || raw === 'transparent') return undefined;
  const hex = raw.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      return `#${digits.slice(0, 3).split('').map((part) => part + part).join('')}`;
    }
    return `#${digits.slice(0, 6)}`;
  }
  const rgb = raw.match(/^rgba?\(\s*([0-9.]+)(?:\s*,\s*|\s+)([0-9.]+)(?:\s*,\s*|\s+)([0-9.]+)(?:\s*(?:\/|,)\s*([0-9.]+%?))?\s*\)$/);
  if (!rgb) return undefined;
  const alpha = rgb[4]?.endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : rgb[4] ? Number(rgb[4]) : 1;
  if (!Number.isFinite(alpha) || alpha <= 0.05) return undefined;
  const toHex = (component: string) => Math.max(0, Math.min(255, Math.round(Number(component))))
    .toString(16)
    .padStart(2, '0');
  return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
};

const widgetStyleFromElement = (element: Element, inherited: Omit<FoliaWidgetRun, 'text'>): Omit<FoliaWidgetRun, 'text'> => {
  const tag = element.tagName.toLowerCase();
  const style = element instanceof HTMLElement ? element.style : null;
  const color = widgetColorToHex(style?.color);
  const backgroundColor = widgetColorToHex(style?.backgroundColor);
  return {
    ...inherited,
    bold: inherited.bold || tag === 'strong' || tag === 'b' || Number(style?.fontWeight) >= 600 || style?.fontWeight === 'bold',
    italic: inherited.italic || tag === 'em' || tag === 'i' || style?.fontStyle === 'italic',
    code: inherited.code || tag === 'code',
    highlight: inherited.highlight || tag === 'mark' || Boolean(backgroundColor),
    color: color ?? inherited.color,
    backgroundColor: backgroundColor ?? inherited.backgroundColor
  };
};

const normalizeWidgetInlineText = (value: string, preserveWhitespace: boolean) => {
  const normalized = value.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  return preserveWhitespace ? normalized : normalized.replace(/[ \f\v]+/g, ' ');
};

const mergeWidgetRuns = (runs: FoliaWidgetRun[]) => {
  const merged: FoliaWidgetRun[] = [];
  runs.forEach((run) => {
    if (!run.text) return;
    const last = merged[merged.length - 1];
    const sameStyle = last
      && Boolean(last.bold) === Boolean(run.bold)
      && Boolean(last.italic) === Boolean(run.italic)
      && Boolean(last.code) === Boolean(run.code)
      && Boolean(last.highlight) === Boolean(run.highlight)
      && (last.color ?? '') === (run.color ?? '')
      && (last.backgroundColor ?? '') === (run.backgroundColor ?? '');
    if (sameStyle) {
      last.text += run.text;
    } else {
      merged.push({ ...run });
    }
  });
  return merged;
};

const trimWidgetRuns = (runs: FoliaWidgetRun[]) => {
  const trimmed = mergeWidgetRuns(runs).filter((run) => run.text);
  while (trimmed.length && !trimmed[0].text.trim()) trimmed.shift();
  while (trimmed.length && !trimmed[trimmed.length - 1].text.trim()) trimmed.pop();
  if (trimmed.length) trimmed[0] = { ...trimmed[0], text: trimmed[0].text.replace(/^\s+/g, '') };
  if (trimmed.length) {
    const lastIndex = trimmed.length - 1;
    trimmed[lastIndex] = { ...trimmed[lastIndex], text: trimmed[lastIndex].text.replace(/\s+$/g, '') };
  }
  return mergeWidgetRuns(trimmed).filter((run) => run.text);
};

const splitWidgetRunsByLine = (runs: FoliaWidgetRun[]) => {
  const lines: FoliaWidgetRun[][] = [[]];
  runs.forEach((run) => {
    run.text.split('\n').forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ ...run, text: part });
    });
  });
  return lines.map(trimWidgetRuns).filter((line) => line.length);
};

const widgetRunsFromNode = (
  node: Node,
  inherited: Omit<FoliaWidgetRun, 'text'> = {},
  preserveWhitespace = false
): FoliaWidgetRun[] => {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = normalizeWidgetInlineText(node.textContent ?? '', preserveWhitespace);
    return text ? [{ ...inherited, text }] : [];
  }
  if (node instanceof HTMLBRElement) return [{ ...inherited, text: '\n' }];
  if (!(node instanceof Element)) return [];
  const nextStyle = widgetStyleFromElement(node, inherited);
  return Array.from(node.childNodes).flatMap((child) => widgetRunsFromNode(child, nextStyle, preserveWhitespace || nextStyle.code));
};

const widgetRunsFromElement = (element: Element, preserveWhitespace = false) =>
  trimWidgetRuns(widgetRunsFromNode(element, {}, preserveWhitespace));

const pushWidgetLine = (
  lines: FoliaWidgetLine[],
  kind: FoliaWidgetLine['kind'],
  runs: FoliaWidgetRun[],
  options: Omit<FoliaWidgetLine, 'kind' | 'text' | 'runs'> = {}
) => {
  splitWidgetRunsByLine(runs).forEach((lineRuns) => {
    const text = normalizeWidgetText(lineRuns.map((run) => run.text).join(''));
    if (!text) return;
    lines.push({ kind, text, runs: lineRuns, ...options });
  });
};

const listItemContentClone = (item: Element) => {
  const clone = item.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('ul, ol').forEach((node) => node.remove());
  clone.querySelectorAll('label, input').forEach((node) => node.remove());
  return clone;
};

const parseWidgetList = (list: Element, indent: number, lines: FoliaWidgetLine[]) => {
  Array.from(list.children).filter((child) => child.tagName.toLowerCase() === 'li').forEach((item, index) => {
    const checked = item.getAttribute('data-checked');
    const isTask = checked === 'true' || checked === 'false' || item.getAttribute('data-type') === 'taskItem';
    const kind = isTask ? 'task' : list.tagName.toLowerCase() === 'ol' ? 'numbered' : 'bullet';
    const clone = listItemContentClone(item);
    pushWidgetLine(
      lines,
      kind,
      widgetRunsFromElement(clone),
      {
        indent,
        checked: isTask ? checked === 'true' : undefined,
        ordinal: list.tagName.toLowerCase() === 'ol' ? index + 1 : undefined
      }
    );
    Array.from(item.children).forEach((child) => {
      const tag = child.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') parseWidgetList(child, indent + 1, lines);
      child.querySelectorAll(':scope > ul, :scope > ol').forEach((nested) => parseWidgetList(nested, indent + 1, lines));
    });
  });
};

const blockWidgetLines = (block: Block) => {
  const container = document.createElement('div');
  container.innerHTML = block.content.html || '';
  const lines: FoliaWidgetLine[] = [];

  const visit = (element: Element, indent = 0) => {
    const tag = element.tagName.toLowerCase();
    if (element.matches('pre[data-terminal-fragment]')) {
      try {
        const fragment = JSON.parse(element.getAttribute('data-terminal-fragment') || '{}');
        const parsed = new DOMParser().parseFromString(fragment.html, 'text/html');
        const runs: FoliaWidgetRun[] = [];
        const walk = (node: Node, inherited: Omit<FoliaWidgetRun, 'text'>) => {
          if (node.nodeType === Node.TEXT_NODE) { runs.push({ ...inherited, text: node.textContent || '', code: true }); return; }
          if (!(node instanceof Element)) return;
          if (node.tagName === 'BR') { runs.push({ text: '\n', code: true }); return; }
          const style = widgetStyleFromElement(node, inherited);
          node.childNodes.forEach(child => walk(child, style));
          if (['DIV', 'P', 'PRE'].includes(node.tagName) && runs.length && !runs[runs.length - 1].text.endsWith('\n')) runs.push({ text: '\n', code: true });
        };
        walk(parsed.body, { code: true });
        const rows: FoliaWidgetRun[][] = [[]];
        runs.forEach(run => run.text.split('\n').forEach((text, i) => { if (i) rows.push([]); if (text) rows[rows.length - 1].push({ ...run, text: text.replace(/\t/g, '    ') }); }));
        if (!rows[rows.length - 1].length) rows.pop();
        rows.forEach(row => lines.push({ kind: 'code', text: row.map(r => r.text).join('') || ' ', runs: row, indent }));
        return;
      } catch { /* Legacy or invalid payload falls back to readable code. */ }
    }
    if (tag === 'img') {
      lines.push({ kind: 'image', text: element.getAttribute('alt') || '图片', imageSource: element.getAttribute('src') || '' });
      return;
    }
    if ((tag === 'p' || tag === 'div') && element.querySelector('img, pre[data-terminal-fragment]')) {
      Array.from(element.childNodes).forEach(child => {
        if (child instanceof Element) visit(child, indent);
        else if (child.textContent?.trim()) pushWidgetLine(lines, 'text', [{ text: child.textContent }]);
      });
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      parseWidgetList(element, indent, lines);
      return;
    }
    if (tag === 'pre' || tag === 'code') {
      const text = (element.textContent ?? '').replace(/\t/g, '    ').replace(/\r\n?/g, '\n').trimEnd();
      text.split('\n').forEach((line) => {
        const trimmed = line.replace(/[ ]+$/g, '');
        if (trimmed.trim()) lines.push({ kind: 'code', text: trimmed, runs: [{ text: trimmed, code: true }], indent });
      });
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      pushWidgetLine(lines, 'heading', widgetRunsFromElement(element), { indent });
      return;
    }
    if (tag === 'blockquote') {
      pushWidgetLine(lines, 'quote', widgetRunsFromElement(element), { indent });
      return;
    }
    if (tag === 'p' || tag === 'div') {
      pushWidgetLine(lines, 'text', widgetRunsFromElement(element), { indent });
      return;
    }
    Array.from(element.children).forEach((child) => visit(child, indent));
  };

  Array.from(container.children).forEach((child) => visit(child));
  if (!lines.length && block.content.plainText.trim()) {
    block.content.plainText.replace(/\r\n?/g, '\n').split('\n').forEach((line) => {
      const text = line.replace(/\t/g, '    ').replace(/[ ]+$/g, '');
      if (text.trim()) lines.push({ kind: 'text', text });
    });
  }
  return lines.slice(0, 48);
};

const widgetImageCache = new Map<string, Promise<string | undefined>>();
export const widgetImageData = (source: string): Promise<string | undefined> => {
  if (widgetImageCache.has(source)) return widgetImageCache.get(source)!;
  const task = new Promise<string | undefined>(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(undefined), 4000);
    image.onload = () => {
      window.clearTimeout(timer);
      try {
        const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png').split(',')[1]);
      } catch { resolve(undefined); }
    };
    image.onerror = () => { window.clearTimeout(timer); resolve(undefined); };
    image.src = source;
  });
  if (widgetImageCache.size >= 80) widgetImageCache.delete(widgetImageCache.keys().next().value!);
  widgetImageCache.set(source, task);
  return task;
};

export const foliaWidgetSnapshot = (block: Block, page: Page | null): FoliaWidgetBlockSnapshot => {
  const lines = blockWidgetLines(block);
  const previewSource = lines.find((line) => line.text.trim())?.text || block.content.plainText || page?.title || 'folia block';
  return {
    id: block.id,
    pageId: page?.id ?? block.pageId,
    pageTitle: page?.title || 'Untitled',
    preview: compactWidgetPreview(previewSource),
    createdAt: block.createdAt,
    updatedAt: block.updatedAt || block.createdAt,
    lines
  };
};
