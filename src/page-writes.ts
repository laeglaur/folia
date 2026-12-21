import type { Block } from './types';
import type { PageDocumentPayload, SavePageDocumentRequest } from './state';

type Write = (request: SavePageDocumentRequest, base: Block[]) => Promise<PageDocumentPayload | null>;

// One queue per window. Serialize even media localization, not just the final IPC.
// Never advance a window's baseline to remote changes its editor hasn't seen.
export class PageWrites {
  private tails = new Map<string, ReturnType<Write>>();
  private bases = new Map<string, Block[]>();
  private failed = new Map<string, SavePageDocumentRequest>();

  constructor(private write: Write) {}

  busy(id: string) {
    return this.tails.has(id) || this.failed.has(id);
  }

  acceptRemote(id: string, blockId: string, content: Block['content'], updatedAt: string) {
    const base = this.bases.get(id);
    if (base) this.bases.set(id, base.map(b => b.id === blockId ? { ...b, content, updatedAt } : b));
  }

  opened(document: PageDocumentPayload | null) {
    if (document) this.bases.set(document.page.id, document.content.blocks);
  }

  enqueue(request: SavePageDocumentRequest) {
    const id = request.page.id;
    const run = async () => {
      const base = this.bases.get(id) ?? [];
      try {
        const saved = await this.write(request, base);
        this.failed.delete(id);
        if (saved) {
          const byId = new Map(saved.content.blocks.map(b => [b.id, b]));
          this.bases.set(id, request.blocks.map(block => {
            const stored = byId.get(block.id);
            // Only adopt localized media URLs for our own revision.
            return stored && stored.updatedAt === block.updatedAt
              ? { ...block, content: stored.content } : block;
          }));
        }
        return saved;
      } catch (error) {
        this.failed.set(id, request);
        throw error;
      }
    };
    const tail = (this.tails.get(id) ?? Promise.resolve()).then(run, run);
    this.tails.set(id, tail);
    const done = () => { if (this.tails.get(id) === tail) this.tails.delete(id); };
    void tail.then(done, done);
    return tail;
  }

  async drain(id: string) {
    const retry = this.failed.get(id);
    if (retry && !this.tails.has(id)) await this.enqueue(retry);
    while (this.tails.has(id)) await this.tails.get(id);
  }

  async drainAll() {
    await Promise.all([...new Set([...this.tails.keys(), ...this.failed.keys()])].map(id => this.drain(id)));
  }

  release(id: string) {
    if (!this.tails.has(id) && !this.failed.has(id)) this.bases.delete(id);
  }
}

// A crash between SQLite commit and cleanup must not duplicate a block.
// Store the merged draft before deleting any recovery records.
export function recoverDrafts(storage: Storage, pages: {id:string; blockIds:string[]}[]) {
  const recovered: Record<string,string> = {};
  const pending = Object.keys(storage).filter(key => key.startsWith('folia.pending.'));
  for (const key of pending) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    let record;
    try { record = JSON.parse(raw); } catch { continue; }
    if (!record || typeof record.html !== 'string') continue;
    const page = pages.find(item => item.id === record.pageId);
    if (!page) continue;
    if (!page.blockIds.includes(key.slice('folia.pending.'.length))) {
      const draftKey = 'folia.draft.' + page.id;
      const draft = storage.getItem(draftKey) ?? '';
      const html = draft === record.html ? draft : record.html + draft;
      storage.setItem(draftKey, html);
      recovered[page.id] = html;
    }
    storage.removeItem(key);
  }
  return recovered;
}
