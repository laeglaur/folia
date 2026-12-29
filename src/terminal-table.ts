import { escapeHtml } from './html-utils';
import { closeHistory } from 'prosemirror-history';
import type { Editor } from '@tiptap/core';

// Codex prints one heavy rule per column. Require a complete header and
// at least one data row so ordinary terminal dividers stay literal.
const heavy = /^━{2,}(?:\s+━{2,})+$/;
const light = /^─{2,}(?:\s+─{2,})+$/;
// Old rich-text notes can collapse every space and line break. Codex still
// leaves one rule per column, including one padding character at each end.
function recoverColumns(words: string[], widths: number[]) {
  if (words.length > 128 || widths.length > 32 || words.length < widths.length) return null;
  const sizes = words.map(word => Array.from(word).reduce((size, char) =>
    size + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}！-～]/u.test(char) ? 2 : 1), 0));
  type Candidate = { score: number; cells: string[]; tied: boolean };
  let states = new Map<number, Candidate>([[0, { score: 0, cells: [], tied: false }]]);
  for (const width of widths) {
    const next = new Map<number, Candidate>();
    for (const [start, prior] of states) {
      let used = -1;
      for (let i = start; i < words.length; i++) {
        used += sizes[i] + 1;
        if (used > width - 2) break;
        // Prefer a field which explains the original column width. Avoid
        // guessing between equally plausible placements of multiword names.
        const score = prior.score + (used === width - 2 ? 1 : 0);
        const best = next.get(i + 1);
        if (!best || best.score < score) {
          next.set(i + 1, { score, cells: [...prior.cells, words.slice(start, i + 1).join(' ')], tied: prior.tied });
        } else if (best.score === score) best.tied = true;
      }
    }
    states = next;
  }
  const result = states.get(words.length);
  return result && !result.tied ? result.cells : null;
}

function fields(line: string, widths: number[], compressed: boolean) {
  const count = widths.length;
  const parts = line.split(/(?:\t+| {2,})/);
  if (parts.length === count) return parts;
  // Some older HTML pastes compressed all spacing to a single space.
  const words = line.split(/\s+/);
  if (words.length === count) return words;
  // When alignment was lost, a status glyph can still delimit the final
  // column. Keep version numbers attached to their preceding product name.
  const status = line.search(/\s(?=[✅❌⚠✔✗🟢🔴🟡])/u);
  if (status < 0 || count < 3) {
    if (!compressed) return null;
    // A comparison matrix often ends in one short status per product.
    const tail = words.slice(1 - count);
    if (words.length > count && tail.every(value => /^(?:支持|不支持|未接入|已接入|部分支持|是|否|yes|no|true|false|✓|✗)$/i.test(value))) {
      return [words.slice(0, 1 - count).join(' '), ...tail];
    }
    return recoverColumns(words, widths);
  }
  const left = line.slice(0, status).split(/\s+(?!v?\d+(?:\.\d+)+\b)/i);
  if (left.length < count - 1) return null;
  return [...left.slice(0, count - 2), left.slice(count - 2).join(' '), line.slice(status).trim()];
}

export function terminalTableHtml(source: string): string {
  if (!source.includes('━━')) return '';
  const lines = source.replace(/\r\n?/g, '\n').replace(/\x1b\[[0-9;:]*m/g, '')
    .replace(/[\u200b\ufeff]/g, '').replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, ' ')
    // Restore line boundaries before splitting fields. Match runs only on
    // the same physical line so normal multiline input retains its structure.
    .replace(/━{2,}(?:[ \t]+━{2,})*|─{2,}(?:[ \t]+─{2,})*/g,
      rule => /[ \t]/.test(rule) ? '\n' + rule + '\n' : rule)
    .split('\n');
  const content = lines.map(line => line.trim());
  const result: string[] = [];
  let pending = 0;
  const prose = (end: number) => {
    const text = lines.slice(pending, end).join('\n').trim();
    if (text) result.push('<p>' + escapeHtml(text).replace(/\n/g, '<br>') + '</p>');
  };
  for (let i = 1; i < lines.length; i++) {
    if (!heavy.test(content[i])) continue;
    const widths = content[i].split(/\s+/).map(rule => rule.length);
    const count = widths.length;
    const compressed = !/ {2,}|\t/.test(content[i]);
    let header = i - 1;
    while (header >= pending && !content[header]) header--;
    if (header < pending) continue;
    const titles = fields(content[header], widths, compressed);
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
      const row = fields(content[j], widths, compressed);
      if (!row) {
        if (separated) rows.length = 0;
        break;
      }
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
