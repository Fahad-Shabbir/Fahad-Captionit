import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CaptionsProject } from '../types/studio.ts';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';
import { ProjectSaveQueue, type ProjectDraft, type ProjectDraftStore } from '../utils/projectSaves.ts';

const job = createInitialSampleJobs()[0];
const edited = (credit: string): CaptionsProject => ({ ...job.project, style: { ...job.project.style, credit } });

function memoryDrafts(): ProjectDraftStore {
  const drafts = new Map<string, ProjectDraft>();
  return {
    read: async () => [...drafts.values()],
    put: async (draft) => { drafts.set(draft.jobId, draft); },
    remove: async (jobId, saveId) => {
      if (drafts.get(jobId)?.saveId === saveId) drafts.delete(jobId);
    },
  };
}

describe('project save queue', () => {
  it('waits for in-flight work before flushing the newest edit', async () => {
    const drafts = memoryDrafts();
    const sent: string[] = [];
    const acknowledged: string[] = [];
    let finishFirst!: () => void;
    const first = new Promise<void>((resolve) => { finishFirst = resolve; });
    const queue = new ProjectSaveQueue(drafts, async (draft) => {
      const credit = draft.project.style.credit;
      sent.push(credit);
      if (credit === 'first') await first;
      return { ...job, project: draft.project, projectSaveId: draft.saveId };
    }, (_job, draft) => acknowledged.push(draft.project.style.credit), () => {});

    queue.edit(job.id, edited('first'));
    const flush = queue.flush(job.id);
    queue.edit(job.id, edited('last'));
    const close = queue.flushAll();
    assert.deepEqual(sent, ['first']);
    finishFirst();
    assert.equal(await close, true);
    assert.equal(await flush, true);
    assert.deepEqual(sent, ['first', 'last']);
    assert.deepEqual(acknowledged, ['last']);
    assert.deepEqual(await drafts.read(), []);
  });

  it('keeps a large draft after a failed save and clears it on recovery', async () => {
    const drafts = memoryDrafts();
    const queue = new ProjectSaveQueue(drafts, async () => { throw new Error('Offline'); }, () => {}, () => {});
    const credit = 'x'.repeat(100_000);
    queue.edit(job.id, edited(credit));
    try {
      assert.equal(await queue.flushAll(), true);
      const stored = await drafts.read();
      assert.equal(stored[0]?.project.style.credit, credit);

      const recovered = new ProjectSaveQueue(drafts, async (draft) => ({ ...job, project: draft.project }), () => {}, () => {});
      assert.equal(recovered.restore([job], stored)[0]?.project.style.credit, credit);
      assert.equal(await recovered.flush(job.id), true);
      assert.deepEqual(await drafts.read(), []);
    } finally {
      queue.discard(job.id);
    }
  });

  it('passes over already committed drafts and detects an edit with no recovery copy', async () => {
    const drafts = memoryDrafts();
    const saveId = '1700000000000:old';
    await drafts.put({ jobId: job.id, project: edited('stale'), saveId });
    const queue = new ProjectSaveQueue(drafts, async () => { throw new Error('Should not send'); }, () => {}, () => {});
    assert.equal(queue.restore([{ ...job, projectSaveId: saveId }], await drafts.read())[0]?.project, job.project);
    assert.equal(await queue.flushAll(), true);
    assert.deepEqual(await drafts.read(), []);

    const unavailable = new ProjectSaveQueue(
      { ...drafts, put: async () => { throw new Error('Storage full'); } },
      async () => { throw new Error('Offline'); },
      () => {},
      () => {},
    );
    unavailable.edit(job.id, edited('unprotected'));
    try {
      assert.equal(await unavailable.flushAll(), false);
      assert.equal(unavailable.hasUnprotectedEdits(), true);
    } finally {
      unavailable.discard(job.id);
    }
  });

  it('orders new edits after the server save even if the system clock moved back', async () => {
    const serverSaveId = `${Date.now() + 60_000}:server`;
    const queue = new ProjectSaveQueue(memoryDrafts(), async (draft) => {
      assert.ok(draft.saveId > serverSaveId);
      return { ...job, project: draft.project, projectSaveId: draft.saveId };
    }, () => {}, () => {});
    queue.restore([{ ...job, projectSaveId: serverSaveId }], []);
    queue.edit(job.id, edited('newer'));
    try {
      assert.equal(await queue.flush(job.id), true);
    } finally {
      queue.discard(job.id);
    }
  });
});
