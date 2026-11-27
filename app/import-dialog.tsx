"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileUp, Upload, X } from "lucide-react";
import { IMPORT_FIELDS, IMPORT_LIMIT, IMPORT_STATUSES, mapRows, parseImportFile, suggestMapping, suggestStatus, type ImportMapping, type ParsedImport } from "@/lib/import-parser";

type Props = {
  projects: Array<{ id: string; name: string }>;
  members: Array<{ userId: string; name: string; email: string }>;
  workspaceId: string;
  onClose: () => void;
  onImport: (projectId: string, rows: Record<string, unknown>[], source: string) => Promise<void>;
};
const FIELD_LABELS = { title: "Task title *", description: "Description", status: "Status", priority: "Priority", assignee: "Assignee", startDate: "Start date", dueDate: "Due date", labels: "Labels", externalId: "Source task ID" };
const STATUS_LABELS = { backlog: "Backlog", todo: "To do", in_progress: "In progress", review: "In review", done: "Done" };

export default function ImportDialog({ projects, members, workspaceId, onClose, onImport }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileReadVersion = useRef(0);
  const [source, setSource] = useState("linear");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [filename, setFilename] = useState("");
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [statusMapping, setStatusMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => { fileReadVersion.current++; element?.close(); }; }, []);
  const mapped = useMemo(() => parsed ? mapRows(parsed, { mapping, source, members, statusMapping }) : null, [parsed, mapping, source, members, statusMapping]);
  const sourceStatuses = useMemo(() => parsed && mapping.status ? [...new Set(parsed.rows.map(row => row[mapping.status!]?.trim()).filter(Boolean))] : [], [parsed, mapping.status]);

  async function readFile(file?: File) {
    if (!file) return;
    const readVersion = ++fileReadVersion.current;
    setError(""); setParsed(null); setFilename(file.name);
    if (file.size > 2_000_000) { setError("Choose a CSV or JSON file smaller than 2 MB."); return; }
    if (!/\.(csv|json)$/i.test(file.name)) { setError("Choose a .csv or .json export."); return; }
    try {
      const contents = await file.text();
      if (readVersion !== fileReadVersion.current) return;
      const data = parseImportFile(contents, file.name);
      setParsed(data); setMapping(suggestMapping(data.headers)); setStatusMapping({});
    } catch (reason) { if (readVersion === fileReadVersion.current) setError(reason instanceof Error ? reason.message : "Could not read this file."); }
  }
  async function submit() {
    if (busy || !mapped || mapped.errors.length || !mapped.rows.length || !projects.some(project => project.id === projectId)) return;
    setBusy(true); setError("");
    try { await onImport(projectId, mapped.rows.map(row => ({ ...row })), source); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Import failed. No automatic retry was made."); }
    finally { setBusy(false); }
  }
  function downloadTemplate() {
    const csv = 'Task title,Description,Status,Priority,Assignee email,Start date,Due date,Labels,Source task ID\nPrepare launch brief,Define scope and owners,To do,High,,2026-11-12,2026-11-18,"planning,launch",example-001\n';
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "projectflow-import-template.csv"; link.click(); URL.revokeObjectURL(url);
  }
  return <dialog ref={dialog} className="modal import-modal" aria-labelledby="import-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="modal-heading"><div><span className="eyebrow">BRING YOUR WORK WITH YOU</span><h2 id="import-title">Import tasks</h2><p className="muted">Preview your Linear, ClickUp or spreadsheet export before adding it.</p></div><button type="button" className="icon-button" aria-label="Close import" disabled={busy} onClick={onClose}><X size={18} /></button></div>
    <div className="form-grid">
      <label>Source<select value={source} disabled={busy} onChange={event => setSource(event.target.value)}><option value="linear">Linear export</option><option value="clickup">ClickUp export</option><option value="generic">CSV / JSON spreadsheet</option></select></label>
      <label>Import into project<select value={projectId} disabled={busy} onChange={event => setProjectId(event.target.value)}><option value="" disabled>Select a project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    </div>
    {!projects.length ? <p className="error" role="alert">Create a project before importing tasks.</p> : null}
    <input ref={fileInput} type="file" accept=".csv,.json,text/csv,application/json" hidden disabled={busy} onChange={event => { void readFile(event.target.files?.[0]); event.target.value = ""; }} />
    <button type="button" className="import-dropzone" disabled={busy} onClick={() => fileInput.current?.click()}><span className="import-file-icon"><FileUp size={24} /></span><strong>{filename || "Choose a CSV or JSON export"}</strong><span className="muted">Up to {IMPORT_LIMIT} tasks · 2 MB maximum · click to {filename ? "replace file" : "browse"}</span></button>
    <p className="import-help muted">Export tasks from Linear or ClickUp, then upload the file here. This imports a snapshot; it does not connect or sync an external account. <button type="button" className="text-button" disabled={busy} onClick={downloadTemplate}>Download CSV template</button></p>
    {error ? <div className="error" role="alert"><AlertCircle size={16} /> {error}</div> : null}
    {parsed && mapped ? <>
      <section className="import-mapping" aria-labelledby="mapping-title"><h3 id="mapping-title">Match your columns</h3><p className="muted">Dates accept YYYY-MM-DD, MM/DD/YYYY or Unix timestamps. One assignee per task; they must already belong to this workspace.</p><div className="form-grid">{IMPORT_FIELDS.map(field => <label key={field}>{FIELD_LABELS[field]}<select value={mapping[field] ?? ""} disabled={busy} onChange={event => { setMapping(current => ({ ...current, [field]: event.target.value })); if (field === "status") setStatusMapping({}); }}><option value="">{field === "title" ? "Select title column" : "Do not import this field"}</option>{parsed.headers.map(header => <option key={header} value={header}>{header}</option>)}</select></label>)}</div></section>
      {sourceStatuses.length ? <section className="import-status-mapping"><h3>Match statuses</h3><div className="form-grid">{sourceStatuses.map(value => <label key={value}>{value}<select value={statusMapping[value] ?? suggestStatus(value)} disabled={busy} onChange={event => setStatusMapping(current => ({ ...current, [value]: event.target.value }))}><option value="">Choose a status</option>{IMPORT_STATUSES.map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}</select></label>)}</div></section> : null}
      <div className="import-counts"><span><CheckCircle2 size={16} /> {mapped.rows.length} ready</span><span>{mapped.errors.length} validation {mapped.errors.length === 1 ? "issue" : "issues"}</span><span>{mapped.duplicates} duplicate {mapped.duplicates === 1 ? "row" : "rows"} skipped</span></div>
      {mapped.errors.length ? <div className="error import-errors" role="alert"><strong>Fix these issues before importing</strong><ul>{mapped.errors.slice(0, 12).map((problem, index) => <li key={`${problem.row}-${index}`}>{problem.row ? `${parsed.format === "csv" ? "Line" : "Task"} ${problem.row}: ` : ""}{problem.message}</li>)}</ul>{mapped.errors.length > 12 ? <p>And {mapped.errors.length - 12} more. Update the file or column mappings.</p> : null}</div> : null}
      <section className="import-preview" aria-labelledby="preview-title"><h3 id="preview-title">Preview · first {Math.min(5, mapped.rows.length)} tasks</h3>{mapped.rows.length ? <div className="table-wrap"><table><thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Due</th></tr></thead><tbody>{mapped.rows.slice(0, 5).map((row, index) => <tr key={index}><td>{row.title}<small>{row.externalId || "No source ID"}</small></td><td>{STATUS_LABELS[row.status]}</td><td>{row.priority}</td><td>{row.dueDate || "—"}</td></tr>)}</tbody></table></div> : <p className="muted">No valid tasks to preview yet.</p>}</section>
      <p className="muted import-help">Source IDs prevent repeat imports from the same tool in this workspace. Without IDs, only exact duplicates in this file are removed. Missing priority defaults to Medium. Dependencies and comments are not imported.</p>
    </> : null}
    <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || !workspaceId || !mapped?.rows.length || !!mapped.errors.length || !projectId} onClick={() => { void submit(); }}><Upload size={16} />{busy ? "Importing…" : `Import${mapped ? ` ${mapped.rows.length} tasks` : " tasks"}`}</button></div>
  </dialog>;
}
