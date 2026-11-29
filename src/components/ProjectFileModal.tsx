import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FolderUp, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { readProjectFile, writeProjectFile, type MissingProjectMedia, type ProjectFile } from '../utils/projectFile';
import { repairCaptionLeadCutoffs } from '../utils/urduSegmenter';
import type { JobRecord } from '../types/studio';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent shadow-lg">
      <span className="h-2 w-2 animate-pulse rounded-full bg-slate-950" />
      Offline mode
    </div>
  );
};

interface ProjectFileModalProps {
  onClose: () => void;
  job: JobRecord;
  onImportProject: (job: JobRecord) => void;
}

export const ProjectFileModal: React.FC<ProjectFileModalProps> = ({
  onClose,
  job,
  onImportProject,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreFile, setRestoreFile] = useState<ProjectFile | null>(null);
  const [missing, setMissing] = useState<MissingProjectMedia[]>([]);
  const [replacements, setReplacements] = useState<Record<string, File>>({});

  const handleExport = () => {
    const payload = JSON.stringify(writeProjectFile(job), null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const cleanName = (job.title || 'project')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    anchor.href = url;
    anchor.download = `${cleanName}.ucs.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setError(null);
    setFeedback('Project file saved.');
  };

  const restore = async (backup: ProjectFile, files: Record<string, File> = {}) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const body = new FormData();
      body.append('project', JSON.stringify(backup));
      for (const [name, file] of Object.entries(files)) body.append(`media:${name}`, file);
      const response = await fetch('/api/projects/restore', { method: 'POST', body });
      const result = await response.json().catch(() => ({}));
      if (response.status === 409 && Array.isArray(result.missing) && result.missing.length > 0) {
        setRestoreFile(backup);
        setMissing(result.missing);
        setReplacements({});
        return;
      }
      if (!response.ok || !result.job) throw new Error(result.error || 'Could not restore this project file.');
      onImportProject(result.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore this project file.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setRestoreFile(null);
    setMissing([]);
    setReplacements({});
    setFeedback(null);
    setError(null);
    try {
      const imported = readProjectFile(JSON.parse(await file.text()), file.name.replace(/\.ucs\.json$|\.json$/i, ''));
      const repaired: ProjectFile = {
        ...imported,
        project: {
          ...imported.project,
          captions: repairCaptionLeadCutoffs(imported.project.captions),
        },
      };
      await restore(repaired);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this project file.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/40 p-4" onMouseDown={(event) => !busy && event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-labelledby="project-file-title" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-panel shadow-2xl">
        <header className="flex items-start justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 id="project-file-title" className="text-base font-semibold text-ink">Project file</h2>
            <p className="mt-1 text-xs text-slate-400">Save or reopen your captions, timing, and style.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-ink" aria-label="Close project file dialog"><X className="h-4 w-4" /></button>
        </header>
        <div className="space-y-3 p-5">
          <button type="button" onClick={handleExport} disabled={busy} className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-app p-4 text-left hover:border-amber-500/50 hover:bg-slate-900">
            <Download className="h-4 w-4 text-amber-400" />
            <span><span className="block text-sm font-medium text-ink">Save project file</span><span className="mt-0.5 block text-xs text-slate-400">Saves edits and media references in a .ucs.json file</span></span>
          </button>
          <button type="button" onClick={() => importInputRef.current?.click()} disabled={busy} className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-app p-4 text-left hover:border-emerald-500/50 hover:bg-slate-900">
            <FolderUp className="h-4 w-4 text-emerald-400" />
            <span><span className="block text-sm font-medium text-ink">Open project file</span><span className="mt-0.5 block text-xs text-slate-400">Restore a backup as a new project</span></span>
          </button>
          <input ref={importInputRef} type="file" accept=".json,.ucs.json" onChange={handleImport} className="hidden" />
          {restoreFile && missing.length > 0 && (
            <fieldset disabled={busy} className="space-y-3 rounded-xl border border-slate-700 p-3">
              <legend className="px-1 text-sm font-semibold text-ink">Relink missing media</legend>
              {missing.map(({ file, name, kind }) => (
                <label key={file} className="block min-w-0 space-y-1 text-xs text-ink">
                  <span className="block break-all">{name === 'Uploaded clip' ? file : name}</span>
                  <input
                    type="file"
                    accept={`${kind}/*`}
                    className="block w-full"
                    onChange={(event) => {
                      const replacement = event.target.files?.[0];
                      setReplacements((current) => {
                        const next = { ...current };
                        if (replacement) next[file] = replacement;
                        else delete next[file];
                        return next;
                      });
                    }}
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() => void restore(restoreFile, replacements)}
                disabled={missing.some(({ file }) => !Object.hasOwn(replacements, file))}
                className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-on-accent disabled:opacity-50"
              >
                Restore project
              </button>
            </fieldset>
          )}
          {busy && <p className="text-xs text-slate-400" role="status">Restoring project…</p>}
          {error && <p className="flex items-center gap-2 text-xs text-red-500" role="alert"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}
          {feedback && <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-200" role="status"><CheckCircle2 className="h-4 w-4 shrink-0" />{feedback}</p>}
        </div>
      </section>
    </div>
  );
};
