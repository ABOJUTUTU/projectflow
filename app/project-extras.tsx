"use client";

import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Check, CheckCheck, ChevronLeft, ChevronRight, Circle, Flag, Plus, Settings2, Trash2, Users } from "lucide-react";
import type { FlowState, FlowTask } from "../lib/flow-types";
import { ThemeSwitch } from "./theme-switch";
import "./project-extras.css";

type ChecklistItem = { id: string; text: string; done: boolean };
const currentDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const iso = (date: Date) => date.toISOString().slice(0, 10);
const dateText = (date: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

export function TaskCalendar({ tasks, onOpen }: { tasks: FlowTask[]; onOpen: (task: FlowTask) => void }) {
  const today = currentDay();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [year, index] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, index - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const count = Math.ceil((days + offset) / 7) * 7;
  const grid = Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, index - 1, i - offset + 1)));
  const dated = useMemo(() => {
    const result = new Map<string, FlowTask[]>();
    for (const task of tasks) if (task.dueDate) result.set(task.dueDate, [...(result.get(task.dueDate) || []), task]);
    return result;
  }, [tasks]);
  const move = (amount: number) => setMonth(iso(new Date(Date.UTC(year, index - 1 + amount, 1))).slice(0, 7));
  const unscheduled = tasks.filter(task => !task.dueDate);
  return <section className="panel task-calendar" aria-label="Task due-date calendar">
    <div className="calendar-toolbar"><div><CalendarDays size={18} /><h2>{new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</h2></div><div><button type="button" className="button secondary" onClick={() => setMonth(today.slice(0, 7))}>Today</button><button type="button" className="icon-button" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={18} /></button><button type="button" className="icon-button" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={18} /></button></div></div>
    <p className="calendar-hint muted">Tasks appear on their due date. Select a task to adjust its schedule.</p>
    <div className="calendar-scroll"><div className="calendar-weekdays" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{grid.map(day => {
      const key = iso(day), items = dated.get(key) || [], outside = day.getUTCMonth() !== index - 1;
      return <section key={key} className={`calendar-day ${outside ? "outside" : ""} ${key === today ? "is-today" : ""}`} aria-label={key}><time dateTime={key}>{day.getUTCDate()}</time>{items.map(task => <button type="button" key={task.id} className={`calendar-task ${task.status === "done" ? "is-done" : ""}`} onClick={() => onOpen(task)} title={`${task.title} — ${task.priority} priority`}>{task.status === "done" ? <CheckCheck size={12} /> : <Circle size={10} />}<span>{task.title}</span></button>)}</section>;
    })}</div></div>
    {unscheduled.length > 0 && <details className="calendar-undated"><summary>{unscheduled.length} {unscheduled.length === 1 ? "task has" : "tasks have"} no due date</summary><div>{unscheduled.map(task => <button className="tag" type="button" key={task.id} onClick={() => onOpen(task)}>{task.title}<Plus size={12} /></button>)}</div></details>}
  </section>;
}

export function Workload({ data, onOpen }: { data: FlowState; onOpen: (task: FlowTask) => void }) {
  const [person, setPerson] = useState<string | null>(null);
  const today = currentDay();
  const people = [...data.members.map(member => ({ id: member.userId, name: member.name, role: member.role })), { id: "unassigned", name: "Unassigned", role: "Ready for an owner" }];
  const active = data.tasks.filter(task => task.status !== "done");
  const maximum = Math.max(1, ...people.map(member => active.filter(task => (task.assigneeId || "unassigned") === member.id).length));
  const selected = people.find(member => member.id === person);
  const selectedTasks = active.filter(task => (task.assigneeId || "unassigned") === person).sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  return <><div className="page-heading"><div><div className="eyebrow">MAKE ROOM FOR GREAT WORK</div><h1>Team workload</h1><p>A shared view of open work, so your team can plan the next step.</p></div><span className="tag"><Users size={14} /> {active.length} open tasks</span></div>
    <section className="panel workload-panel"><div className="workload-labels"><span>Teammate</span><span>Open work</span><span>Overdue</span><span>High priority</span></div>{people.map(member => {
      const tasks = active.filter(task => (task.assigneeId || "unassigned") === member.id), overdue = tasks.filter(task => task.dueDate && task.dueDate < today).length, urgent = tasks.filter(task => task.priority === "high" || task.priority === "urgent").length;
      return <button type="button" key={member.id} className={`workload-row ${person === member.id ? "selected" : ""}`} onClick={() => setPerson(member.id)} aria-pressed={person === member.id}><span className="workload-person"><span className="avatar small">{member.id === "unassigned" ? <Users size={14} /> : member.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</span><span><strong>{member.name}</strong><small>{member.role}</small></span></span><span className="workload-count"><b>{tasks.length}</b><span className="workload-bar"><span style={{ width: `${tasks.length / maximum * 100}%` }} /></span></span><span className={overdue ? "overdue" : "muted"}>{overdue}</span><span><Flag size={12} /> {urgent}</span></button>;
    })}<p className="workload-note muted">Counts reflect open tasks, not hours or individual capacity. Select a teammate to see their tasks.</p></section>
    {selected && <section className="panel workload-tasks"><div className="section-heading"><h2>{selected.name} · open work</h2><span className="tag">{selectedTasks.length}</span></div>{selectedTasks.length ? selectedTasks.map(task => <button type="button" className="workload-task" key={task.id} onClick={() => onOpen(task)}><Circle size={13} /><strong>{task.title}</strong><span className="tag">{task.priority}</span><time className={task.dueDate && task.dueDate < today ? "overdue" : "muted"}>{task.dueDate ? dateText(task.dueDate) : "No due date"}</time><ArrowRight size={14} /></button>) : <p className="workload-empty muted">No open tasks here. A little breathing room.</p>}</section>}
  </>;
}

export function Preferences({ data, busy, onSave }: { data: FlowState; busy: boolean; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(data.user.name), [error, setError] = useState("");
  return <><div className="page-heading"><div><div className="eyebrow">MAKE YOURSELF AT HOME</div><h1>Preferences</h1><p>A workspace that feels like yours.</p></div></div><div className="preferences-grid"><section className="panel preference-card"><div className="section-heading"><h2>Your profile</h2><span className="tag">Personal</span></div><form className="stack-form" onSubmit={event => { event.preventDefault(); setError(""); void onSave(name.trim()).catch(reason => setError(reason instanceof Error ? reason.message : "Could not save your profile.")); }}><label>Display name<input name="displayName" autoComplete="name" maxLength={100} required value={name} onChange={event => setName(event.target.value)} /></label><label>Signed-in email<input value={data.user.email} readOnly /></label><p className="muted">Your display name appears in comments and activity. Sign-in uses your ChatGPT account.</p>{error && <p className="error" role="alert">{error}</p>}<button className="button primary" disabled={busy || !name.trim() || name.trim() === data.user.name}><Check size={15} /> Save profile</button></form></section><section className="panel preference-card"><div className="section-heading"><h2>Appearance</h2><Settings2 size={17} /></div><div className="preference-body"><h3>Choose your theme</h3><p className="muted">Light, dark, or follow your device. This preference is saved in this browser.</p><ThemeSwitch /><div className="shortcut-guide"><h3>A few useful shortcuts</h3><p><kbd>C</kbd><span>Create a task</span></p><p><kbd>/</kbd><span>Focus task search in a project</span></p><p><kbd>Esc</kbd><span>Close the current dialog</span></p></div></div></section></div></>;
}

export function ChecklistEditor({ items, onChange, disabled }: { items: ChecklistItem[]; onChange: (items: ChecklistItem[]) => void; disabled: boolean }) {
  const [draft, setDraft] = useState("");
  const add = () => { if (!draft.trim() || items.length >= 30 || disabled) return; onChange([...items, { id: crypto.randomUUID(), text: draft.trim(), done: false }]); setDraft(""); };
  return <section className="checklist-editor"><div className="checklist-heading"><h3>Checklist</h3><span className="tag">{items.filter(item => item.done).length} / {items.length}</span></div>{items.length > 0 && <div className="progress-track"><span style={{ width: `${items.filter(item => item.done).length / items.length * 100}%` }} /></div>}{items.map((item, index) => <div className={`checklist-item ${item.done ? "checked" : ""}`} key={item.id}><input type="checkbox" aria-label={`Complete checklist item ${index + 1}`} checked={item.done} disabled={disabled} onChange={event => onChange(items.map(current => current.id === item.id ? { ...current, done: event.target.checked } : current))} /><input aria-label={`Checklist item ${index + 1}`} type="text" maxLength={300} required value={item.text} disabled={disabled} onChange={event => onChange(items.map(current => current.id === item.id ? { ...current, text: event.target.value } : current))} />{!disabled && <button type="button" className="icon-button" aria-label={`Remove checklist item ${index + 1}`} onClick={() => onChange(items.filter(current => current.id !== item.id))}><Trash2 size={13} /></button>}</div>)}{!disabled && items.length < 30 && <div className="checklist-add"><input aria-label="New checklist item" placeholder="Add a step…" value={draft} maxLength={300} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }} /><button type="button" className="button secondary" disabled={!draft.trim()} onClick={add}><Plus size={14} /> Add step</button></div>}<p className="muted checklist-note">Checklist changes are saved with the task.{items.length >= 30 ? " Maximum 30 steps." : ""}</p></section>;
}
