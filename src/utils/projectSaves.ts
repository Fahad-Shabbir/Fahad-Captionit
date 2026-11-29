import type { CaptionsProject, JobRecord } from '../types/studio';

export interface ProjectDraft {
  jobId: string;
  saveId: string;
  project: CaptionsProject;
}

export interface ProjectDraftStore {
  read(): Promise<ProjectDraft[]>;
  put(draft: ProjectDraft): Promise<void>;
  remove(jobId: string, saveId: string): Promise<void>;
}

export const PROJECT_SAVE_ID = /^\d{13}:[a-z0-9-]{1,36}$/;

function openDraftStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ucs-project-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'jobId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function draftTransaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, setResult: (value: T) => void) => void,
): Promise<T> {
  const db = await openDraftStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('drafts', mode);
      let result: T;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error);
      operation(transaction.objectStore('drafts'), (value) => { result = value; });
    });
  } finally {
    db.close();
  }
}

export const browserProjectDrafts: ProjectDraftStore = {
  read: () => draftTransaction('readonly', (store, setResult) => {
    const request = store.getAll();
    request.onsuccess = () => setResult(request.result);
  }),
  put: (draft) => draftTransaction('readwrite', (store) => {
    const request = store.get(draft.jobId);
    request.onsuccess = () => {
      if (!request.result || request.result.saveId < draft.saveId) store.put(draft);
    };
  }),
  remove: (jobId, saveId) => draftTransaction('readwrite', (store) => {
    const request = store.get(jobId);
    request.onsuccess = () => {
      if (request.result?.saveId === saveId) store.delete(jobId);
    };
  }),
};

type SaveState = 'saved' | 'saving' | 'error';
type PendingSave = {
  draft: ProjectDraft;
  stored: Promise<boolean>;
  durable: boolean;
  failures: number;
  timer?: ReturnType<typeof setTimeout>;
};

export class ProjectSaveQueue {
  private pending = new Map<string, PendingSave>();
  private active = new Map<string, Promise<boolean>>();
  private lastEdit = 0;

  constructor(
    private store: ProjectDraftStore,
    private save: (draft: ProjectDraft) => Promise<JobRecord>,
    private saved: (job: JobRecord, draft: ProjectDraft) => void,
    private changed: (state: SaveState) => void,
  ) {}

  edit(jobId: string, project: CaptionsProject): void {
    this.lastEdit = Math.max(Date.now(), this.lastEdit + 1);
    const suffix = crypto.getRandomValues(new Uint32Array(2)).join('-');
    this.enqueue({ jobId, project, saveId: `${this.lastEdit}:${suffix}` }, false);
  }

  restore(jobs: JobRecord[], drafts: ProjectDraft[]): JobRecord[] {
    const byId = new Map(jobs.map((job) => [job.id, job]));
    for (const job of jobs) this.observeSaveId(job.projectSaveId);
    for (const draft of drafts) {
      const job = byId.get(draft.jobId);
      if (!job || !PROJECT_SAVE_ID.test(draft.saveId) || (job.projectSaveId && job.projectSaveId >= draft.saveId)) {
        this.removeStored(draft);
        continue;
      }
      this.observeSaveId(draft.saveId);
      if (this.pending.has(draft.jobId)) continue;
      this.enqueue(draft, true);
      byId.set(job.id, { ...job, project: draft.project });
    }
    return [...byId.values()];
  }

  current(jobId: string): CaptionsProject | undefined {
    return this.pending.get(jobId)?.draft.project;
  }

  discard(jobId: string): void {
    const entry = this.pending.get(jobId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(jobId);
    this.removeStored(entry.draft, entry.stored);
    this.report();
  }

  hasUnprotectedEdits(): boolean {
    return [...this.pending.values()].some((entry) => !entry.durable);
  }

  async flushAll(): Promise<boolean> {
    await Promise.all([...this.pending.keys()].map((id) => this.flush(id)));
    const stored = await Promise.all([...this.pending.values()].map((entry) => entry.stored));
    return stored.every(Boolean) && !this.hasUnprotectedEdits();
  }

  async flush(jobId: string): Promise<boolean> {
    while (this.pending.has(jobId)) {
      const active = this.active.get(jobId);
      if (active) {
        await active;
        continue;
      }
      const entry = this.pending.get(jobId)!;
      clearTimeout(entry.timer);
      const attempt = this.send(entry);
      this.active.set(jobId, attempt);
      const saved = await attempt;
      this.active.delete(jobId);
      if (!saved && this.pending.get(jobId) === entry) return false;
    }
    return true;
  }

  private enqueue(draft: ProjectDraft, durable: boolean): void {
    clearTimeout(this.pending.get(draft.jobId)?.timer);
    const entry: PendingSave = { draft, durable, stored: Promise.resolve(durable), failures: 0 };
    if (!durable) {
      entry.stored = this.store.put(draft).then(() => (entry.durable = true), () => false);
    }
    this.pending.set(draft.jobId, entry);
    this.schedule(entry, 280);
    this.report();
  }

  private schedule(entry: PendingSave, delay: number): void {
    entry.timer = setTimeout(() => void this.flush(entry.draft.jobId), delay);
  }

  private observeSaveId(saveId: string | undefined): void {
    if (saveId && PROJECT_SAVE_ID.test(saveId)) {
      this.lastEdit = Math.max(this.lastEdit, Number(saveId.slice(0, 13)));
    }
  }

  private removeStored(draft: ProjectDraft, after: Promise<boolean> = Promise.resolve(true)): void {
    void after.then(() => this.store.remove(draft.jobId, draft.saveId)).catch(() => {});
  }

  private async send(entry: PendingSave): Promise<boolean> {
    const { draft } = entry;
    try {
      const job = await this.save(draft);
      this.observeSaveId(job.projectSaveId);
      if (this.pending.get(draft.jobId) === entry) {
        this.pending.delete(draft.jobId);
        this.saved(job, draft);
      }
      this.removeStored(draft, entry.stored);
      this.report();
      return true;
    } catch {
      if (this.pending.get(draft.jobId) === entry) {
        const delay = Math.min(30_000, 2_000 * 2 ** entry.failures++);
        this.schedule(entry, delay);
        this.report();
      }
      return false;
    }
  }

  private report(): void {
    const entries = [...this.pending.values()];
    this.changed(entries.some((entry) => entry.failures > 0) ? 'error' : entries.length ? 'saving' : 'saved');
  }
}
