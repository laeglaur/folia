import { closeHistory } from 'prosemirror-history';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Ellipsis, EllipsisVertical, Plus, Trash2, Table2, TableCellsMerge, TableCellsSplit } from 'lucide-react';
import './styles/table-handles.css';

type Axis = 'row' | 'column';

type TableAction = 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable' | 'mergeCells' | 'splitCell';

export function editTable(editor: Editor, command: TableAction, cell?: HTMLTableCellElement) {
  const chain = editor.chain().command(({ tr }) => { closeHistory(tr); return true; });
  if (cell) chain.focus().setTextSelection(editor.view.posAtDOM(cell, 0) + 1);
  const changed = chain[command]().run();
  if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
  return changed;
}

export function TableHandles({ editor }: { editor: Editor }) {
  return <><CellAction editor={editor} /><AxisHandles editor={editor} /></>;
}

function CellAction({ editor }: { editor: Editor }) {
  const [action, setAction] = useState<{ merge: boolean; left: number; top: number; host: Element } | null>(null);
  useEffect(() => {
    const root = editor.view.dom;
    let frame = 0;
    const hide = () => { cancelAnimationFrame(frame); setAction(null); };
    const refresh = () => {
      cancelAnimationFrame(frame);
      if (!editor.isFocused || !editor.isEditable || !editor.isActive('table')) return hide();
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const merge = editor.can().mergeCells();
        if (!merge && (!editor.can().splitCell() || (!editor.state.selection.empty && !root.querySelector('.selectedCell')))) return hide();
        const cells = Array.from(root.querySelectorAll<HTMLTableCellElement>('td.selectedCell, th.selectedCell'));
        if (!cells.length) {
          const node = editor.view.domAtPos(editor.state.selection.from).node;
          const current = (node instanceof Element ? node : node.parentElement)?.closest('td,th');
          if (current instanceof HTMLTableCellElement) cells.push(current);
        }
        const table = cells[0]?.closest('table');
        if (!table) return hide();
        const first = cells[0].getBoundingClientRect();
        const last = cells[cells.length - 1].getBoundingClientRect();
        const edge = table.getBoundingClientRect().right;
        const outside = edge + 128 < innerWidth;
        const left = outside ? edge + 7 : Math.max(5, Math.min(innerWidth - 122, first.left));
        const top = outside ? (first.top + last.bottom) / 2 - 15 : first.top - 35;
        setAction({ merge, left, top: Math.max(4, Math.min(innerHeight - 34, top)),
          host: table.closest('.app-shell, .typora-app-shell') ?? document.body });
      });
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    editor.on('selectionUpdate', refresh).on('update', refresh).on('blur', hide);
    root.addEventListener('click', refresh);
    root.addEventListener('keydown', escape);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      cancelAnimationFrame(frame);
      editor.off('selectionUpdate', refresh).off('update', refresh).off('blur', hide);
      root.removeEventListener('click', refresh);
      root.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [editor]);
  if (!action) return null;
  const Icon = action.merge ? TableCellsMerge : TableCellsSplit;
  return createPortal(<div className="table-handles">
    <button type="button" className="table-cell-action" style={{ left: action.left, top: action.top }}
      onPointerDown={event => event.stopPropagation()}
      onMouseDown={event => { event.stopPropagation(); event.preventDefault(); }}
      onClick={() => editTable(editor, action.merge ? 'mergeCells' : 'splitCell')}>
      <Icon size={15}/>{action.merge ? '合并单元格' : '拆分单元格'}
    </button>
  </div>, action.host);
}

function AxisHandles({ editor }: { editor: Editor }) {
  const [cell, setCell] = useState<HTMLTableCellElement | null>(null);
  const [menu, setMenu] = useState<Axis | null>(null);

  useEffect(() => {
    const root = editor.view.dom;
    const track = (event: MouseEvent) => {
      if (menu || event.buttons || !editor.isEditable) return;
      const target = event.target instanceof Element ? event.target.closest('td, th') : null;
      if (!(target instanceof HTMLTableCellElement) || !root.contains(target) || target === cell) return;
      // Keep the boundary button steady while crossing a cell edge diagonally.
      if (cell && event.type === 'mousemove' && cell.closest('table') === target.closest('table')) {
        const previous = cell.getBoundingClientRect();
        if (Math.abs(event.clientY - previous.bottom) < 5 || Math.abs(event.clientX - previous.right) < 5) return;
      }
      setCell(target);
    };
    root.addEventListener('mousemove', track);
    root.addEventListener('click', track);
    return () => {
      root.removeEventListener('mousemove', track);
      root.removeEventListener('click', track);
    };
  }, [editor, menu, cell]);

  useEffect(() => {
    if (!cell) return;
    const dismiss = () => { setCell(null); setMenu(null); };
    const leave = (event: MouseEvent) => {
      if (menu || !(event.target instanceof Element) || event.target.closest('.table-handles')) return;
      const table = cell.closest('table');
      if (table?.contains(event.target)) return;
      const bounds = table?.getBoundingClientRect();
      if (bounds && event.clientX >= bounds.left - 32 && event.clientX <= bounds.right + 12 &&
          event.clientY >= bounds.top - 32 && event.clientY <= bounds.bottom + 12) return;
      dismiss();
    };
    document.addEventListener('mousemove', leave);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    editor.on('update', dismiss);
    return () => {
      document.removeEventListener('mousemove', leave);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      editor.off('update', dismiss);
    };
  }, [editor, cell, menu]);

  if (!cell?.isConnected || editor.isDestroyed) return null;
  const table = cell.closest('table');
  if (!table) return null;
  const rect = cell.getBoundingClientRect();
  const bounds = table.getBoundingClientRect();
  const viewport = table.closest('.tableWrapper')?.getBoundingClientRect();
  const left = Math.max(3, Math.max(bounds.left, viewport?.left ?? 0) - 25);
  const scroller = table.closest('.typora-workspace, .workspace, .card-window-page');
  const visibleTop = Math.max(0, scroller?.getBoundingClientRect().top ?? 0);
  const top = Math.max(visibleTop + 3, bounds.top - 25);
  const host = cell.closest('.app-shell, .typora-app-shell') ?? document.body;

  // Resolve the hovered cell at action time, independent of the typing caret.
  const run = (command: TableAction) => {
    if (!cell.isConnected || editor.isDestroyed) return;
    editTable(editor, command, cell);
    setMenu(null);
    setCell(null);
  };
  const axisControls = (axis: Axis) => {
    const row = axis === 'row';
    const Dots = row ? EllipsisVertical : Ellipsis;
    const Before = row ? ArrowUp : ArrowLeft;
    const After = row ? ArrowDown : ArrowRight;
    const after = row ? 'addRowAfter' : 'addColumnAfter';
    const label = row ? '在下方插入行' : '在右侧插入列';
    const start = row ? Math.max(visibleTop, rect.top) : Math.max(rect.left, viewport?.left ?? 0);
    const end = row ? Math.min(innerHeight, rect.bottom) : Math.min(rect.right, viewport?.right ?? innerWidth);
    const center = (start + end) / 2;
    const addAt = Math.min(Math.max(end, center + 20), (row ? innerHeight : innerWidth) - 10);
    return <Menu.Root modal={false} open={menu === axis} onOpenChange={open => setMenu(open ? axis : null)}>
      <Menu.Trigger className="table-grip" aria-label={row ? '行操作' : '列操作'}
        style={row ? {left, top: center - 10} : {left: center - 10, top}}>
        <Dots size={16} />
      </Menu.Trigger>
      {!menu && <button type="button" className="table-quick-add" aria-label={label} title={label}
        style={row ? {left: left + 1, top: addAt - 9} :
          {left: addAt - 9, top: top + 1}}
        onMouseDown={e => e.preventDefault()} onClick={() => run(after)}><Plus size={14} /></button>}
      <Menu.Content className="table-action-menu" side={row ? 'left' : 'bottom'} align="start"
        sideOffset={5} collisionPadding={10} onCloseAutoFocus={e => e.preventDefault()} onEscapeKeyDown={() => editor.commands.focus()}>
        <Menu.Item onSelect={() => run(row ? 'addRowBefore' : 'addColumnBefore')}><Before />{row ? '在上方插入行' : '在左侧插入列'}</Menu.Item>
        <Menu.Item onSelect={() => run(after)}><After />{label}</Menu.Item>
        <Menu.Item onSelect={() => run(row ? 'deleteRow' : 'deleteColumn')}><Trash2 />{row ? '删除当前行' : '删除当前列'}</Menu.Item>
        <Menu.Separator />
        <Menu.Item className="table-remove" onSelect={() => run('deleteTable')}><Table2 />删除整个表格</Menu.Item>
      </Menu.Content>
    </Menu.Root>;
  };
  return createPortal(<div className="table-handles" onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    {axisControls('row')}{axisControls('column')}
  </div>, host);
}
