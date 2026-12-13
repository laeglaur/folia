import { Fragment, useEffect, useState, type CSSProperties, type MouseEvent } from 'react';
import { ChevronRight, Pin, Plus } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { Block, ContentThemeId, MetadataFieldType, NotebookCalendarDateSource, NotebookCalendarViewConfig, Page, PageMetadataField } from './types';
import type { PageCalendarEntry, PageCalendarFieldCandidate } from './page-calendar';
import {
  RichEditor,
  Toolbar,
  type MathEditorState,
  type ImageAnnotationRequest,
  type MediaResizeRequest,
  type TableControlsState,
  type ToolbarCommand
} from './editor';
import {
  blockTimestampLabel,
  firstLines,
  htmlWithOutlineAnchors,
  localDateKey,
  monthKey,
  monthLabel,
  type CalendarEntry,
  type ImportNotice,
  type WorkspaceView
} from './app-utils';
import { EmojiImage } from './emoji-image';
import { formatMetadataDateRange, parseMetadataDateRange } from './metadata-fields';

type ImageAnnotationTarget = NonNullable<ImageAnnotationRequest['target']>;

const isLongMetadataField = (field: PageMetadataField) =>
  field.type === 'longText';

const metadataTypeOptions: Array<{ type: MetadataFieldType; label: string }> = [
  { type: 'text', label: 'Text' },
  { type: 'longText', label: 'Long text' },
  { type: 'date', label: 'Date' },
  { type: 'dateRange', label: 'Date range' },
  { type: 'select', label: 'Select' },
  { type: 'multiSelect', label: 'Multi-select' }
];

const themesWithoutNativeDivider = new Set<ContentThemeId>([
  'notebook',
  'typora-base',
  'typora-proof',
  'typora-bonne-nouvelle',
  'typora-eloquent',
  'typora-everforest-light',
  'typora-law'
]);

export type EditorTarget = { kind: 'composer' } | { kind: 'block'; blockId: string };

type ToolbarActions = {
  runCommand: (command: ToolbarCommand) => void;
  insertTodo: () => void;
  applyHighlight: () => void;
  applyInlineCode: () => void;
};

export type FloatingToolbarState = {
  visible: boolean;
  top: number;
  left: number;
};

type ComposerCardProps = {
  activeEditor: EditorTarget;
  draftKey: string;
  draft: string;
  showFooter: boolean;
  useIdeographicSpace: boolean;
  tableControls: TableControlsState;
  mathEditor: MathEditorState | null;
  toolbarActions: ToolbarActions;
  onEditorRef: (editor: Editor | null) => void;
  onFocus: (editor: Editor) => void;
  onSelectionUpdate: (editor: Editor) => void;
  onContextToolbar: (editor: Editor, x: number, y: number) => void;
  onRunTableCommand: (command: ToolbarCommand) => void;
  onMediaResizeStart: (request: MediaResizeRequest) => void;
  onImageAnnotate: (request: ImageAnnotationRequest) => void;
  onMathChange: (latex: string) => void;
  onMathClose: () => void;
  onDraftChange: (html: string) => void;
  onCommitDraft: () => void;
};

function ComposerCard({
  activeEditor,
  draftKey,
  draft,
  showFooter,
  useIdeographicSpace,
  tableControls,
  mathEditor,
  toolbarActions,
  onEditorRef,
  onFocus,
  onSelectionUpdate,
  onContextToolbar,
  onRunTableCommand,
  onMediaResizeStart,
  onImageAnnotate,
  onMathChange,
  onMathClose,
  onDraftChange,
  onCommitDraft
}: ComposerCardProps) {
  const annotateTarget: ImageAnnotationTarget = { kind: 'composer', pageId: draftKey };
  return (
    <div className="composer-card">
      <RichEditor
        key={draftKey}
        editorRef={onEditorRef}
        html={draft}
        className="composer"
        placeholder="写点什么。按 Shift Enter 变成 block，Tab 缩进。"
        useIdeographicSpace={useIdeographicSpace}
        onFocus={onFocus}
        onSelectionUpdate={onSelectionUpdate}
        onContextToolbar={onContextToolbar}
        tableControls={activeEditor.kind === 'composer' ? tableControls : undefined}
        runTableCommand={onRunTableCommand}
        onMediaResizeStart={onMediaResizeStart}
        onImageAnnotate={(request) => onImageAnnotate({ ...request, target: annotateTarget })}
        mathEditor={activeEditor.kind === 'composer' ? mathEditor : null}
        onMathChange={onMathChange}
        onMathClose={onMathClose}
        onUpdate={(html) => onDraftChange(html)}
        onShiftEnter={() => {
          onCommitDraft();
          return true;
        }}
      />
      {showFooter && (
        <div className="composer-footer">
          <span>{draft ? 'Ready to become a block' : 'Waiting for a thought'}</span>
          <button className="primary-button" type="button" onClick={onCommitDraft}><Plus size={16} /> Add block</button>
        </div>
      )}
    </div>
  );
}

function BlockDivider({
  contentTheme
}: {
  contentTheme: ContentThemeId;
}) {
  return (
    <hr
      className={`block-divider md-hr md-end-block ${themesWithoutNativeDivider.has(contentTheme) ? 'uses-default-divider' : 'uses-theme-divider'}`}
      aria-hidden="true"
    />
  );
}

type BlockItemProps = {
  block: Block;
  activeEditor: EditorTarget;
  draggingBlockId: string | null;
  useIdeographicSpace: boolean;
  tableControls: TableControlsState;
  mathEditor: MathEditorState | null;
  toolbarActions: ToolbarActions;
  onDraggingBlockIdChange: (blockId: string | null) => void;
  onReorderBlock: (sourceId: string, targetId: string) => void;
  onToggleBlock: (blockId: string, key: 'collapsed' | 'pinned') => void;
  onShowBlockInMacWidget: (blockId: string) => void;
  onEditorRef: (blockId: string, editor: Editor | null) => void;
  onFocus: (blockId: string, editor: Editor) => void;
  onSelectionUpdate: (editor: Editor) => void;
  onContextToolbar: (editor: Editor, x: number, y: number) => void;
  onRunTableCommand: (command: ToolbarCommand) => void;
  onMediaResizeStart: (request: MediaResizeRequest) => void;
  onImageAnnotate: (request: ImageAnnotationRequest) => void;
  onMathChange: (latex: string) => void;
  onMathClose: () => void;
  onMoveBlock: (blockId: string, direction: -1 | 1) => boolean;
  onDeleteBlock: (blockId: string) => boolean;
  onUpdateBlock: (blockId: string, html: string, plainText: string) => void;
};

function BlockItem({
  block,
  activeEditor,
  draggingBlockId,
  useIdeographicSpace,
  tableControls,
  mathEditor,
  toolbarActions,
  onDraggingBlockIdChange,
  onReorderBlock,
  onToggleBlock,
  onShowBlockInMacWidget,
  onEditorRef,
  onFocus,
  onSelectionUpdate,
  onContextToolbar,
  onRunTableCommand,
  onMediaResizeStart,
  onImageAnnotate,
  onMathChange,
  onMathClose,
  onMoveBlock,
  onDeleteBlock,
  onUpdateBlock
}: BlockItemProps) {
  const annotateTarget: ImageAnnotationTarget = { kind: 'block', blockId: block.id };
  const expandCollapsedBlock = (event: React.MouseEvent<HTMLElement>) => {
    if (!block.collapsed) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;
    onToggleBlock(block.id, 'collapsed');
  };

  return (
    <article
      className={`block ${block.collapsed ? 'is-collapsed' : ''} ${draggingBlockId === block.id ? 'is-dragging' : ''}`}
      id={block.id}
      data-block-id={block.id}
      onClick={expandCollapsedBlock}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onReorderBlock(event.dataTransfer.getData('text/plain'), block.id);
        onDraggingBlockIdChange(null);
      }}
    >
      <div
        className="block-rail"
        draggable
        onDragStart={(event) => {
          onDraggingBlockIdChange(block.id);
          event.dataTransfer.setData('text/plain', block.id);
        }}
        onDragEnd={() => onDraggingBlockIdChange(null)}
      >
        <button className="fold-button" onClick={() => onToggleBlock(block.id, 'collapsed')} aria-label="Collapse block" type="button">
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="block-body">
        <div className="block-meta-actions">
          <button
            className={`block-created-at ${block.pinned ? 'is-pinned' : ''}`}
            type="button"
            onClick={() => onToggleBlock(block.id, 'pinned')}
            aria-pressed={block.pinned}
            aria-label={block.pinned ? 'Unpin block' : 'Pin block'}
          >
            <time dateTime={block.createdAt}>{blockTimestampLabel(block.createdAt)}</time>
          </button>
          {/Mac/i.test(navigator.platform) && <button
            className="block-widget-button"
            type="button"
            onClick={() => onShowBlockInMacWidget(block.id)}
            aria-label="Show block in macOS desktop widget"
            title="显示到 macOS 桌面小组件"
          >
            <Pin size={12} strokeWidth={1.5} aria-hidden="true" />
          </button>}
        </div>
        {!block.collapsed ? (
          <RichEditor
            editorRef={(editor) => onEditorRef(block.id, editor)}
            className="block-content editable"
            html={htmlWithOutlineAnchors(block.content.html, block.id)}
            useIdeographicSpace={useIdeographicSpace}
            onFocus={(editor) => onFocus(block.id, editor)}
            onSelectionUpdate={onSelectionUpdate}
            onContextToolbar={onContextToolbar}
            tableControls={activeEditor.kind === 'block' && activeEditor.blockId === block.id ? tableControls : undefined}
            runTableCommand={onRunTableCommand}
            onMediaResizeStart={onMediaResizeStart}
            onImageAnnotate={(request) => onImageAnnotate({ ...request, target: annotateTarget })}
            mathEditor={activeEditor.kind === 'block' && activeEditor.blockId === block.id ? mathEditor : null}
            onMathChange={onMathChange}
            onMathClose={onMathClose}
            onMoveBlock={(direction) => onMoveBlock(block.id, direction)}
            onDeleteBlock={() => onDeleteBlock(block.id)}
            onShiftEnter={(editor) => {
              onUpdateBlock(block.id, editor.getHTML(), editor.getText());
              editor.commands.blur();
              return true;
            }}
            onUpdate={(html, plainText) => onUpdateBlock(block.id, html, plainText)}
            onBlur={(html, plainText) => onUpdateBlock(block.id, html, plainText)}
          />
        ) : (
          <div className="block-content preview">{firstLines(block.content.plainText)}</div>
        )}
      </div>
    </article>
  );
}

type WriteSurfaceProps = {
  activePage: Page;
  temporaryMarkdownPage: { id: string; sourcePath: string; filename: string } | null;
  metadataFields: PageMetadataField[];
  metadataFieldOptions: Record<string, string[]>;
  showMetadata: boolean;
  canAddMetadataField: boolean;
  blockOrder: 'asc' | 'desc';
  blocks: Block[];
  draggingBlockId: string | null;
  contentTheme: ContentThemeId;
  showBlockDividers: boolean;
  showBlockBorders: boolean;
  useIdeographicSpace: boolean;
  composer: ComposerCardProps;
  activeEditor: EditorTarget;
  showToolbar: boolean;
  floatingToolbar: FloatingToolbarState;
  tableControls: TableControlsState;
  mathEditor: MathEditorState | null;
  toolbarActions: ToolbarActions;
  onSaveTemporaryMarkdownPage: (pageId: string) => void;
  onRenamePage: (title: string) => void;
  onUpdateMetadataField: (field: PageMetadataField, value: string) => void;
  onUpdateMetadataFieldType: (field: PageMetadataField, type: MetadataFieldType) => void;
  onAddMetadataField: () => void;
  onDraggingBlockIdChange: (blockId: string | null) => void;
  onReorderBlock: (sourceId: string, targetId: string) => void;
  onToggleBlock: (blockId: string, key: 'collapsed' | 'pinned') => void;
  onShowBlockInMacWidget: (blockId: string) => void;
  onBlockEditorRef: (blockId: string, editor: Editor | null) => void;
  onBlockFocus: (blockId: string, editor: Editor) => void;
  onSelectionUpdate: (editor: Editor) => void;
  onContextToolbar: (editor: Editor, x: number, y: number) => void;
  onRunTableCommand: (command: ToolbarCommand) => void;
  onMediaResizeStart: (request: MediaResizeRequest) => void;
  onImageAnnotate: (request: ImageAnnotationRequest) => void;
  onMathChange: (latex: string) => void;
  onMathClose: () => void;
  onMoveBlock: (blockId: string, direction: -1 | 1) => boolean;
  onDeleteBlock: (blockId: string) => boolean;
  onUpdateBlock: (blockId: string, html: string, plainText: string) => void;
};

function PageMetadataFieldEditor({
  field,
  options,
  onUpdate,
  onOpenTypeMenu
}: {
  field: PageMetadataField;
  options: string[];
  onUpdate: (field: PageMetadataField, value: string) => void;
  onOpenTypeMenu: (field: PageMetadataField, x: number, y: number) => void;
}) {
  const [draft, setDraft] = useState(field.value);
  const isLongField = isLongMetadataField(field);
  const dateRange = parseMetadataDateRange(draft);

  useEffect(() => {
    setDraft(field.value);
  }, [field.value]);

  const commit = () => {
    if (draft !== field.value) onUpdate(field, draft);
  };
  const openTypeMenu = (event: MouseEvent) => {
    event.preventDefault();
    onOpenTypeMenu(field, event.clientX, event.clientY);
  };

  if (isLongField) {
    return (
      <label className="page-metadata-field page-metadata-field-long" onContextMenu={openTypeMenu}>
        <span className="page-metadata-field-label">{field.key}</span>
        <textarea
          value={draft}
          rows={Math.max(5, draft.split('\n').length + Math.ceil(draft.length / 92))}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.blur();
          }}
          aria-label={`Edit ${field.key}`}
        />
      </label>
    );
  }

  if (field.type === 'dateRange') {
    return (
      <label className="page-metadata-field page-metadata-field-range" onContextMenu={openTypeMenu}>
        <span className="page-metadata-field-label">{field.key}</span>
        <input
          type="date"
          value={dateRange.start}
          onChange={(event) => {
            const next = formatMetadataDateRange(event.target.value, dateRange.end);
            setDraft(next);
            onUpdate(field, next);
          }}
          aria-label={`Edit ${field.key} start`}
        />
        <input
          type="date"
          value={dateRange.end}
          onChange={(event) => {
            const next = formatMetadataDateRange(dateRange.start, event.target.value);
            setDraft(next);
            onUpdate(field, next);
          }}
          aria-label={`Edit ${field.key} end`}
        />
      </label>
    );
  }

  if (field.type === 'select') {
    const selectOptions = [...new Set([field.value, ...options].filter(Boolean))];
    return (
      <label className="page-metadata-field" onContextMenu={openTypeMenu}>
        <span className="page-metadata-field-label">{field.key}</span>
        <select
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            onUpdate(field, event.target.value);
          }}
          aria-label={`Edit ${field.key}`}
        >
          {!draft ? <option value="">-</option> : null}
          {selectOptions.map((option) => <option value={option} key={option}>{option}</option>)}
        </select>
      </label>
    );
  }

  return (
    <label className="page-metadata-field" onContextMenu={openTypeMenu}>
      <span className="page-metadata-field-label">{field.key}</span>
      <input
        type={field.type === 'date' ? 'date' : 'text'}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (field.type === 'date') onUpdate(field, event.target.value);
        }}
        onBlur={field.type === 'date' ? undefined : commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        aria-label={`Edit ${field.key}`}
      />
    </label>
  );
}

function PageTitleInput({ title, onCommit }: { title: string; onCommit: (title: string) => void }) {
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  return <input className="page-title" value={draft} aria-label="Page title"
    onChange={event => setDraft(event.target.value)}
    onBlur={() => { const next = draft.trim() || title; setDraft(next); if (next !== title) onCommit(next); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Enter') event.currentTarget.blur();
      if (event.key === 'Escape') { setDraft(title); event.preventDefault(); }
    }} />;
}

function WriteSurface({
  activePage,
  temporaryMarkdownPage,
  metadataFields,
  metadataFieldOptions,
  showMetadata,
  canAddMetadataField,
  blockOrder,
  blocks,
  draggingBlockId,
  contentTheme,
  showBlockDividers,
  showBlockBorders,
  useIdeographicSpace,
  composer,
  activeEditor,
  showToolbar,
  floatingToolbar,
  tableControls,
  mathEditor,
  toolbarActions,
  onSaveTemporaryMarkdownPage,
  onRenamePage,
  onUpdateMetadataField,
  onUpdateMetadataFieldType,
  onAddMetadataField,
  onDraggingBlockIdChange,
  onReorderBlock,
  onToggleBlock,
  onShowBlockInMacWidget,
  onBlockEditorRef,
  onBlockFocus,
  onSelectionUpdate,
  onContextToolbar,
  onRunTableCommand,
  onMediaResizeStart,
  onImageAnnotate,
  onMathChange,
  onMathClose,
  onMoveBlock,
  onDeleteBlock,
  onUpdateBlock
}: WriteSurfaceProps) {
  const divider = () => showBlockDividers ? <BlockDivider contentTheme={contentTheme} /> : null;
  const composerCard = <ComposerCard {...composer} />;
  const shortMetadataFields = metadataFields.filter((field) => !isLongMetadataField(field));
  const longMetadataFields = metadataFields.filter(isLongMetadataField);
  const showMetadataStrip = metadataFields.length > 0 || canAddMetadataField;
  const [metadataTypeMenu, setMetadataTypeMenu] = useState<{ field: PageMetadataField; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!metadataTypeMenu) return;
    const close = () => setMetadataTypeMenu(null);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [metadataTypeMenu]);

  return (
    <section className={`page-surface typora-content-surface typora-write ${showBlockBorders ? 'show-block-borders' : ''}`} id="write">
      <div className={`page-title-row ${activePage.metadata.emoji ? 'has-page-emoji' : ''}`}>
        {activePage.metadata.emoji ? <EmojiImage emoji={activePage.metadata.emoji} className="page-title-emoji" decorative /> : null}
        <PageTitleInput key={activePage.id} title={activePage.title} onCommit={onRenamePage} />
        {temporaryMarkdownPage ? (
          <div className="temporary-markdown-actions">
            <span className="temporary-markdown-badge" title={temporaryMarkdownPage.sourcePath}>Temporary MD</span>
            <button className="primary-button temporary-markdown-save" type="button" onClick={() => onSaveTemporaryMarkdownPage(activePage.id)}>
              Save to Notebook
            </button>
          </div>
        ) : null}
      </div>
      {showMetadataStrip ? (
        <div className="page-metadata" aria-label="Page metadata">
          {showMetadata ? shortMetadataFields.map((field) => (
            <PageMetadataFieldEditor
              key={`${field.source}:${field.key}`}
              field={field}
              options={metadataFieldOptions[field.key] ?? []}
              onUpdate={onUpdateMetadataField}
              onOpenTypeMenu={(field, x, y) => setMetadataTypeMenu({ field, x, y })}
            />
          )) : null}
          {canAddMetadataField ? (
            <button className="page-metadata-add" type="button" onClick={onAddMetadataField} aria-label="Add metadata field">
              <Plus size={14} /> Add metadata
            </button>
          ) : null}
          {showMetadata ? longMetadataFields.map((field) => (
            <PageMetadataFieldEditor
              key={`${field.source}:${field.key}`}
              field={field}
              options={metadataFieldOptions[field.key] ?? []}
              onUpdate={onUpdateMetadataField}
              onOpenTypeMenu={(field, x, y) => setMetadataTypeMenu({ field, x, y })}
            />
          )) : null}
          {metadataTypeMenu ? (
            <div
              className="page-metadata-type-menu"
              style={{ left: metadataTypeMenu.x, top: metadataTypeMenu.y }}
              onPointerDown={(event) => event.stopPropagation()}
              role="menu"
            >
              {metadataTypeOptions.map((option) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={metadataTypeMenu.field.type === option.type}
                  key={option.type}
                  onClick={() => {
                    onUpdateMetadataFieldType(metadataTypeMenu.field, option.type);
                    setMetadataTypeMenu(null);
                  }}
                >
                  {metadataTypeMenu.field.type === option.type ? '✓ ' : ''}{option.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {blockOrder === 'desc' ? (
        <>
          {composerCard}
          {blocks.length ? divider() : null}
        </>
      ) : null}

      <div className="block-list">
        {blocks.map((block, index) => (
          <Fragment key={block.id}>
            <BlockItem
              block={block}
              activeEditor={activeEditor}
              draggingBlockId={draggingBlockId}
              useIdeographicSpace={useIdeographicSpace}
              tableControls={tableControls}
              mathEditor={mathEditor}
              toolbarActions={toolbarActions}
              onDraggingBlockIdChange={onDraggingBlockIdChange}
              onReorderBlock={onReorderBlock}
              onToggleBlock={onToggleBlock}
              onShowBlockInMacWidget={onShowBlockInMacWidget}
              onEditorRef={onBlockEditorRef}
              onFocus={onBlockFocus}
              onSelectionUpdate={onSelectionUpdate}
              onContextToolbar={onContextToolbar}
              onRunTableCommand={onRunTableCommand}
              onMediaResizeStart={onMediaResizeStart}
              onImageAnnotate={onImageAnnotate}
              onMathChange={onMathChange}
              onMathClose={onMathClose}
              onMoveBlock={onMoveBlock}
              onDeleteBlock={onDeleteBlock}
              onUpdateBlock={onUpdateBlock}
            />
            {index < blocks.length - 1 ? divider() : null}
          </Fragment>
        ))}
      </div>

      {blockOrder === 'asc' ? (
        <>
          {blocks.length ? divider() : null}
          {composerCard}
        </>
      ) : null}
      {showToolbar && floatingToolbar.visible ? (
        <div
          className="floating-format-toolbar"
          style={{ top: floatingToolbar.top, left: floatingToolbar.left }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Toolbar
            runCommand={toolbarActions.runCommand}
            insertTodo={toolbarActions.insertTodo}
            applyHighlight={toolbarActions.applyHighlight}
            applyInlineCode={toolbarActions.applyInlineCode}
          />
        </div>
      ) : null}
    </section>
  );
}

function ImportNotice({ notice }: { notice: ImportNotice }) {
  return notice.kind !== 'idle' ? (
    <div className={`import-notice ${notice.kind}`} role="status" aria-live="polite">
      <span>{notice.message}</span>
      {notice.details?.length ? (
        <ul>
          {notice.details.map((detail) => <li key={detail}>{detail}</li>)}
        </ul>
      ) : null}
    </div>
  ) : null;
}

type CalendarWorkspaceProps = {
  calendarMonth: Date;
  calendarDays: Date[];
  entriesByDate: Map<string, CalendarEntry[]>;
  pageEntries: PageCalendarEntry[];
  pageConfig: NotebookCalendarViewConfig | null;
  pageDateOptions: PageCalendarFieldCandidate[];
  pageFieldOptions: string[];
  title: string;
  mode: 'blocks' | 'pages';
  onMoveMonth: (delta: number) => void;
  onJumpToBlock: (pageId: string, blockId: string) => void;
  onOpenPage: (pageId: string) => void;
  onAddPageMetadata: (pageId: string) => void;
  onCreatePageForDate: (date: string) => void;
  onPageDateSourcesChange: (dateSources: NotebookCalendarDateSource[]) => void;
  onPageVisibleFieldsChange: (fields: string[]) => void;
  onPageColorFieldChange: (field: string) => void;
  onShowWrite: () => void;
};

function CalendarWorkspace({
  calendarMonth,
  calendarDays,
  entriesByDate,
  pageEntries,
  pageConfig,
  pageDateOptions,
  pageFieldOptions,
  title,
  mode,
  onMoveMonth,
  onJumpToBlock,
  onOpenPage,
  onAddPageMetadata,
  onCreatePageForDate,
  onPageDateSourcesChange,
  onPageVisibleFieldsChange,
  onPageColorFieldChange,
  onShowWrite
}: CalendarWorkspaceProps) {
  const currentMonthKey = monthKey(calendarMonth);
  const todayKey = localDateKey(new Date());
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const visibleFields = pageConfig?.visibleFields ?? [];
  const activeDateSources = pageConfig
    ? (pageConfig.dateSources?.length ? pageConfig.dateSources : [pageConfig.dateSource])
    : [];
  const colorKeys = [...new Set(pageEntries.map((entry) => entry.colorKey).filter(Boolean))];
  const colorClass = (entry: PageCalendarEntry) => {
    const index = Math.max(0, colorKeys.indexOf(entry.colorKey));
    return `collection-color-${(index % 6) + 1}`;
  };
  const visibleDayKeys = new Map(calendarDays.map((day, index) => [localDateKey(day), index]));
  const pageSegments: Array<{
    entry: PageCalendarEntry;
    key: string;
    weekIndex: number;
    columnStart: number;
    columnEnd: number;
    lane: number;
    startsInWeek: boolean;
    endsInWeek: boolean;
  }> = [];
  const rangeLaneByWeek = new Map<number, string[]>();

  const visiblePageEntries = pageEntries
    .map((entry) => {
      const startIndex = visibleDayKeys.get(entry.startDate);
      const endIndex = visibleDayKeys.get(entry.endDate);
      const firstKey = localDateKey(calendarDays[0]);
      const lastKey = localDateKey(calendarDays[calendarDays.length - 1]);
      if (startIndex === undefined && endIndex === undefined && (entry.endDate < firstKey || entry.startDate > lastKey)) {
        return null;
      }
      const visibleStartIndex = startIndex ?? 0;
      const visibleEndIndex = endIndex ?? calendarDays.length - 1;
      return { entry, startIndex, endIndex, visibleStartIndex, visibleEndIndex };
    })
    .filter((item): item is {
      entry: PageCalendarEntry;
      startIndex: number | undefined;
      endIndex: number | undefined;
      visibleStartIndex: number;
      visibleEndIndex: number;
    } => Boolean(item))
    .sort((left, right) => {
      if (left.visibleStartIndex !== right.visibleStartIndex) return left.visibleStartIndex - right.visibleStartIndex;
      const leftSpan = left.visibleEndIndex - left.visibleStartIndex;
      const rightSpan = right.visibleEndIndex - right.visibleStartIndex;
      if (leftSpan !== rightSpan) return rightSpan - leftSpan;
      return left.entry.title.localeCompare(right.entry.title);
    });

  visiblePageEntries.forEach(({ entry, startIndex, endIndex, visibleStartIndex, visibleEndIndex }) => {
    const firstWeek = Math.floor(visibleStartIndex / 7);
    const lastWeek = Math.floor(visibleEndIndex / 7);
    for (let weekIndex = firstWeek; weekIndex <= lastWeek; weekIndex += 1) {
      const weekStartIndex = weekIndex * 7;
      const weekEndIndex = weekStartIndex + 6;
      const segmentStart = Math.max(visibleStartIndex, weekStartIndex);
      const segmentEnd = Math.min(visibleEndIndex, weekEndIndex);
      const lanes = rangeLaneByWeek.get(weekIndex) ?? [];
      const lane = lanes.findIndex((laneEndDate) => laneEndDate < localDateKey(calendarDays[segmentStart]));
      const nextLane = lane === -1 ? lanes.length : lane;
      lanes[nextLane] = localDateKey(calendarDays[segmentEnd]);
      rangeLaneByWeek.set(weekIndex, lanes);
      pageSegments.push({
        entry,
        key: `${entry.key}:${weekIndex}`,
        weekIndex,
        columnStart: (segmentStart % 7) + 1,
        columnEnd: (segmentEnd % 7) + 2,
        lane: nextLane,
        startsInWeek: segmentStart === startIndex,
        endsInWeek: segmentEnd === endIndex
      });
    }
  });
  const rangeLanesByWeek = new Map(Array.from(rangeLaneByWeek.entries(), ([weekIndex, lanes]) => [weekIndex, lanes.length]));

  return (
    <section className="calendar-workspace typora-content-surface typora-write" aria-label="Calendar workspace">
      <div className="calendar-workspace-header">
        <div>
          <p className="section-label">Calendar</p>
          <h2>{title}</h2>
        </div>
        {mode === 'blocks' ? <button className="secondary-button" type="button" onClick={onShowWrite}>Write</button> : null}
      </div>
      {mode === 'pages' && pageConfig ? (
        <div className="collection-controls page-calendar-controls" aria-label="Calendar controls">
          <div className="collection-control-row">
            <span className="collection-control-label">Fields</span>
            <div className="collection-chip-strip" role="group" aria-label="Visible fields">
              {pageFieldOptions.map((field) => {
                const checked = visibleFields.includes(field);
                const isColorField = pageConfig.colorField === field;
                return (
                  <label
                    className={`collection-chip ${checked ? 'active' : ''} ${isColorField ? 'is-color-field' : ''}`}
                    key={field}
                    onDoubleClick={(event) => {
                      event.preventDefault();
                      onPageColorFieldChange(field);
                    }}
                    title="Double-click to color by this field"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const nextFields = event.target.checked
                          ? [...visibleFields, field]
                          : visibleFields.filter((candidate) => candidate !== field);
                        onPageVisibleFieldsChange(nextFields);
                      }}
                    />
                    <span>{field}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="collection-control-row">
            <span className="collection-control-label">Date</span>
            <div className="collection-chip-strip" role="group" aria-label="Date field">
              {pageDateOptions.map((option) => (
                <label className={`collection-chip ${activeDateSources.includes(option.key) ? 'active' : ''}`} key={option.key}>
                  <input
                    type="checkbox"
                    checked={activeDateSources.includes(option.key)}
                    onChange={(event) => {
                      const nextSources = event.target.checked
                        ? [...activeDateSources, option.key]
                        : activeDateSources.filter((source) => source !== option.key);
                      onPageDateSourcesChange(nextSources.length ? nextSources : [option.key]);
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
              {pageDateOptions.length ? null : <span className="collection-control-empty">No date fields</span>}
            </div>
          </div>
        </div>
      ) : null}
      <div className="calendar-view" aria-label={mode === 'pages' ? 'Page calendar' : 'Block calendar'}>
        <div className="calendar-header">
          <button className="mini-button" type="button" onClick={() => onMoveMonth(-1)} aria-label="Previous month"><ChevronRight className="flip-x" size={14} /></button>
          <div className="calendar-title">{monthLabel(calendarMonth)}</div>
          <button className="mini-button" type="button" onClick={() => onMoveMonth(1)} aria-label="Next month"><ChevronRight size={14} /></button>
        </div>
        <div className="calendar-weekdays" aria-hidden="true">
          {weekdays.map((weekday) => <span key={weekday}>{weekday}</span>)}
        </div>
        <div
          className="calendar-grid"
        >
          {calendarDays.map((day) => {
            const key = localDateKey(day);
            const entries = entriesByDate.get(key) ?? [];
            const dayIndex = visibleDayKeys.get(key) ?? 0;
            const weekIndex = Math.floor(dayIndex / 7);
            return (
              <div
                className={`calendar-day ${monthKey(day) !== currentMonthKey ? 'is-muted' : ''} ${key === todayKey ? 'is-today' : ''}`}
                key={key}
                data-date={key}
                style={{
                  gridColumn: (dayIndex % 7) + 1,
                  gridRow: weekIndex + 1,
                  '--calendar-range-lanes': rangeLanesByWeek.get(weekIndex) ?? 0
                } as CSSProperties}
              >
                <div className="calendar-day-top">
                  <span className="calendar-day-number">{day.getDate()}</span>
                  {mode === 'pages' ? (
                    <button
                      className="calendar-day-add"
                      type="button"
                      onClick={() => onCreatePageForDate(key)}
                      aria-label={`Create page for ${key}`}
                      title={`Create page for ${key}`}
                    >
                      <Plus size={12} />
                    </button>
                  ) : null}
                </div>
                <div className="calendar-day-entries">
                  {mode === 'blocks' ? entries.slice(0, 2).map(({ block, page }) => (
                    <button
                      className="calendar-entry"
                      key={block.id}
                      type="button"
                      onClick={() => onJumpToBlock(page.id, block.id)}
                      title={`${page.title}: ${block.content.plainText}`}
                    >
                      <span>{page.title}</span>
                      <span>{firstLines(block.content.plainText, 44)}</span>
                    </button>
                  )) : null}
                  {mode === 'blocks' && entries.length > 2 ? <div className="calendar-more">+{entries.length - 2}</div> : null}
                </div>
              </div>
            );
          })}
          {mode === 'pages' ? pageSegments.map((segment) => (
            <div
              className={`calendar-range-entry collection-calendar-entry ${colorClass(segment.entry)} ${segment.startsInWeek ? 'starts-in-week' : 'continues-from-before'} ${segment.endsInWeek ? 'ends-in-week' : 'continues-after'}`}
              key={segment.key}
              draggable
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('application/page-id', segment.entry.page.id);
              }}
              title={`${segment.entry.title}: ${segment.entry.startDate} to ${segment.entry.endDate}`}
              style={{
                gridColumn: `${segment.columnStart} / ${segment.columnEnd}`,
                gridRow: segment.weekIndex + 1,
                '--calendar-range-lane': segment.lane
              } as CSSProperties}
            >
              <button className="calendar-page-open" type="button" onClick={() => onOpenPage(segment.entry.page.id)}>
              <span>{segment.entry.colorKey || title}</span>
              <strong>{segment.entry.title}</strong>
              {segment.entry.fields.length ? (
                <div className="page-calendar-entry-fields">
                  {segment.entry.fields.map((field) => (
                    <em className={field.type === 'longText' ? 'is-long-text' : ''} key={field.key}>
                      <span>{field.key}</span>
                      {field.value}
                    </em>
                  ))}
                </div>
              ) : null}
              </button>
              <button className="calendar-page-metadata" type="button" aria-label={`Add metadata to ${segment.entry.title}`} onClick={() => onAddPageMetadata(segment.entry.page.id)} title="Add metadata field"><Plus size={13} /> Metadata</button>
            </div>
          )) : null}
        </div>
      </div>
    </section>
  );
}

export type WorkspaceContentProps = {
  importNotice: ImportNotice;
  workspaceView: WorkspaceView;
  writeSurface: WriteSurfaceProps;
  calendar: CalendarWorkspaceProps;
};

export function WorkspaceContent({
  importNotice,
  workspaceView,
  writeSurface,
  calendar
}: WorkspaceContentProps) {
  return (
    <>
      <ImportNotice notice={importNotice} />
      {workspaceView === 'calendar' ? <CalendarWorkspace {...calendar} /> : <WriteSurface {...writeSurface} />}
    </>
  );
}
