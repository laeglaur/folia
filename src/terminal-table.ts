import { escapeHtml } from './html-utils';
import { closeHistory } from 'prosemirror-history';
import type { Editor } from '@tiptap/core';

// Codex prints one heavy rule per column. Require a complete header and
// at least one data row so ordinary terminal dividers stay literal.
const heavy = /^━{2,}(?:\s+━{2,})+$/;
const light = /^─{2,}(?:\s+─{2,})+$/;
function fields(line: string, count: number) {
  const parts = line.split(/(?:\t+| {2,})/);
  if (parts.length === count) return parts;
  // Some older HTML pastes compressed all spacing to a single space.
  const words = line.split(/\s+/);
  if (words.length === count) return words;
  // When alignment was lost, a status glyph can still delimit the final
  // column. Keep version numbers attached to their preceding product name.
  const status = line.search(/\s(?=[✅❌⚠✔✗🟢🔴🟡])/u);
  if (status < 0 || count < 3) return null;
  const left = line.slice(0, status).split(/\s+(?!v?\d+(?:\.\d+)+\b)/i);
  if (left.length < count - 1) return null;
  return [...left.slice(0, count - 2), left.slice(count - 2).join(' '), line.slice(status).trim()];
}

export function terminalTableHtml(source: string): string {
  if (!source.includes('━━')) return '';
  const lines = source.replace(/\r\n?/g, '\n').replace(/\x1b\[[0-9;:]*m/g, '')
    .replace(/[\u200b\ufeff]/g, '').replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, ' ').split('\n');
  const content = lines.map(line => line.trim());
  const result: string[] = [];
  let pending = 0;
  const prose = (end: number) => {
    const text = lines.slice(pending, end).join('\n').trim();
    if (text) result.push('<p>' + escapeHtml(text).replace(/\n/g, '<br>') + '</p>');
  };
  for (let i = 1; i < lines.length; i++) {
    if (!heavy.test(content[i])) continue;
    const count = content[i].split(/\s+/).length;
    let header = i - 1;
    while (header >= pending && !content[header]) header--;
    if (header < pending) continue;
    const titles = fields(content[header], count);
    if (!titles) continue;
    const rows = [titles];
    let end = i + 1;
    let separated = false;
    for (let j = end; j < lines.length; j++) {
      if (!content[j]) continue;
      if (light.test(content[j]) && content[j].split(/\s+/).length === count) {
        separated = true;
        continue;
      }
      if (heavy.test(content[j]) || heavy.test(content[j + 1] ?? '')) break;
      if (rows.length > 1 && !separated && (j > end || !/ {2,}|\t/.test(content[j]))) break;
      const row = fields(content[j], count);
      if (!row) break;
      separated = false;
      rows.push(row);
      end = j + 1;
    }
    if (rows.length < 2) continue;
    prose(header);
    result.push('<table>' + rows.map((row, index) => {
      const tag = index ? 'td' : 'th';
      return '<tr>' + row.map(value => '<' + tag + '>' + escapeHtml(value) + '</' + tag + '>').join('') + '</tr>';
    }).join('') + '</table>');
    pending = end;
    i = end - 1;
  }
  if (!result.length) return '';
  prose(lines.length);
  return result.join('');
}

export function tableFromClipboard(text: string, html: string) {
  const parsed = terminalTableHtml(text);
  if (parsed || !html.includes('━━')) return parsed;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('style,script,head').forEach(el => el.remove());
  doc.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
  doc.querySelectorAll('div,p,pre').forEach(el => el.append('\n'));
  return terminalTableHtml(doc.body.textContent ?? '');
}

export function convertSelectedTable(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  if (empty || editor.isActive('table')) return false;
  let unsupported = false;
  const source = editor.state.doc.textBetween(from, to, '\n', node => {
    if (node.type.name === 'hardBreak') return '\n';
    if (node.type.name === 'terminalSnippet') return node.attrs.fragment.plainText;
    unsupported = true;
    return '';
  });
  const html = !unsupported && terminalTableHtml(source);
  if (!html) return false;
  const changed = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true; })
    .insertContentAt({ from, to }, html).run();
  if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
  return changed;
}
