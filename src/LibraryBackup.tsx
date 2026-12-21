import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const isPreference = (key: string) => /^folia[.:]/.test(key);
const keys = () => Object.keys(localStorage).filter(isPreference);

export function LibraryBackup({ flush, close, archiving }: { archiving: { current: boolean }; flush: () => Promise<void>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, report] = useState('');
  const load = () => invoke<string[]>('library_backups').then(setIds).catch(error => report(String(error)));
  useEffect(() => {
    dialog.current?.showModal();
    void load();
  }, []);

  const run = async (restoreId: string | null) => {
    if (archiving.current) return;
    archiving.current = true;
    setBusy(true);
    report('');
    let restored = false;
    try {
      await flush();
      const preferences = JSON.stringify(Object.fromEntries(keys().map(key => [key, localStorage.getItem(key)])));
      const result = await invoke<string>('archive_library', { preferences, restoreId });
      if (restoreId) {
        restored = true;
        const saved: Record<string, string> = JSON.parse(result);
        keys().forEach(key => localStorage.removeItem(key));
        for (const [key, value] of Object.entries(saved)) {
          if (isPreference(key)) localStorage.setItem(key, value);
        }
        location.reload();
        return;
      }
      report('已保存到 ' + result);
      select('');
      await load();
    } catch (error) {
      if (restored) {
        window.alert('笔记库已恢复，但部分偏好或草稿未能载入。恢复前的副本已保存。' + String(error));
        location.reload();
        return;
      }
      report(String(error));
    }
    archiving.current = false;
    setBusy(false);
  };

  return createPortal(<dialog className="desk-guide-dialog library-backup" ref={dialog}
    aria-label="完整备份与恢复" onCancel={event => { if (busy) event.preventDefault(); }} onClose={close}>
    <header><strong>完整备份与恢复</strong>
      <button className="secondary-button" disabled={busy} onClick={close}>关闭</button>
    </header>
    <article>
      <p>保存本机笔记库、历史版本、附件、草稿和偏好设置。外部链接的文件不包含在内。</p>
      <button className="secondary-button" disabled={busy} onClick={() => run(null)}>创建完整备份</button>
      {ids.length > 0 && <>
        <p>恢复将替换当前笔记库并重新加载。程序会先自动保存一份当前笔记库。</p>
        <select aria-label="选择备份" disabled={busy} value={selected} onChange={event => select(event.target.value)}>
          <option value="">选择备份日期</option>
          {ids.map(id => <option key={id} value={id}>{new Date(Number(id)).toLocaleString()}</option>)}
        </select>
        <button className="secondary-button" disabled={busy || !selected} onClick={() => run(selected)}>确认恢复</button>
      </>}
      <p role="status">{busy ? '正在处理，请保持窗口打开…' : message}</p>
    </article>
  </dialog>, document.body);
}
