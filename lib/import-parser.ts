export const IMPORT_LIMIT = 200;
export const IMPORT_STATUSES = ["backlog", "todo", "in_progress", "review", "done"] as const;
export const IMPORT_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export const IMPORT_FIELDS = ["title", "description", "status", "priority", "assignee", "startDate", "dueDate", "labels", "externalId"] as const;
export type ImportField = typeof IMPORT_FIELDS[number];
export type ImportMapping = Partial<Record<ImportField, string>>;
export type ImportMember = { userId: string; name: string; email: string };
export type ParsedImport = { headers: string[]; rows: Record<string, string>[]; rowNumbers: number[]; format: "csv" | "json" };
export type ImportTask = {
  title: string; description: string; status: typeof IMPORT_STATUSES[number]; priority: typeof IMPORT_PRIORITIES[number];
  assigneeId: string | null; startDate: string | null; dueDate: string | null; labels: string[]; dependencyId: null; externalId: string | null;
};
export type ImportProblem = { row: number; message: string };
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

function csvRecords(input: string): { cells: string[]; line: number }[] {
  const text = input.replace(/^\uFEFF/, "");
  const result: { cells: string[]; line: number }[] = [];
  let cells: string[] = [], cell = "", quoted = false, closed = false, line = 1, startLine = 1;
  const finish = () => {
    cells.push(cell);
    if (cells.some(value => value.trim() !== "")) result.push({ cells, line: startLine });
    cells = []; cell = ""; closed = false;
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { cell += '"'; index++; }
        else { quoted = false; closed = true; }
      } else { cell += char; if (char === "\n") line++; }
      continue;
    }
    if (char === '"') {
      if (cell !== "" || closed) throw new Error(`Unexpected quote on CSV line ${line}. Quote the entire field and escape quotes as double quotes.`);
      quoted = true;
    } else if (char === ",") { cells.push(cell); cell = ""; closed = false; }
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      finish(); line++; startLine = line;
    } else if (closed) {
      if (!/\s/.test(char)) throw new Error(`Unexpected text after a closing quote on CSV line ${line}.`);
    } else cell += char;
  }
  if (quoted) throw new Error(`Unclosed quoted field starting near CSV line ${startLine}.`);
  if (cell !== "" || cells.length || closed) finish();
  return result;
}

/** RFC 4180 style CSV, including BOM, quoted commas/newlines and escaped quotes. */
export function parseCSV(input: string): string[][] { return csvRecords(input).map(record => record.cells); }

function scalar(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(scalar).filter(Boolean).join("; ");
  if (typeof value === "object") {
    const item = value as Record<string, unknown>;
    // Linear's GraphQL connections wrap related labels in nodes/edges.
    if (Array.isArray(item.nodes)) return scalar(item.nodes);
    if (Array.isArray(item.edges)) return scalar(item.edges.map(edge => edge && typeof edge === "object" ? (edge as Record<string, unknown>).node : edge));
    // ClickUp JSON task fields commonly contain these objects rather than strings.
    for (const key of ["email", "status", "priority", "name", "title", "id"]) {
      if (item[key] !== undefined && typeof item[key] !== "object") return String(item[key]);
    }
    return JSON.stringify(value);
  }
  return String(value);
}

export function parseImportFile(content: string, filename: string): ParsedImport {
  if (content.length > 2_000_000) throw new Error("Choose a file smaller than 2 MB.");
  const cleaned = content.replace(/^\uFEFF/, "").trim();
  if (!cleaned) throw new Error("This file is empty.");
  if (/\.json$/i.test(filename) || /^[\[{]/.test(cleaned)) {
    let payload: unknown;
    try { payload = JSON.parse(cleaned); } catch { throw new Error("The JSON file is invalid. Export an array of tasks or an object containing a tasks/issues array."); }
    if (!Array.isArray(payload) && payload && typeof payload === "object") {
      const object = payload as Record<string, unknown>;
      const data = object.data && typeof object.data === "object" ? object.data as Record<string, unknown> : object;
      payload = object.tasks ?? object.issues ?? data.tasks ?? data.issues;
      if (payload && !Array.isArray(payload) && typeof payload === "object") payload = (payload as Record<string, unknown>).nodes;
    }
    if (!Array.isArray(payload) || payload.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
      throw new Error("Expected a JSON array of task objects, or an object containing tasks or issues.");
    }
    if (!payload.length) throw new Error("The JSON file contains no tasks.");
    if (payload.length > IMPORT_LIMIT) throw new Error(`Import up to ${IMPORT_LIMIT} tasks at a time. This file has ${payload.length}.`);
    const headers = [...new Set(payload.flatMap(item => Object.keys(item as object)))];
    if (headers.length > 100) throw new Error("This file has more than 100 columns. Keep only the task fields you need.");
    return { headers, rows: payload.map(item => Object.fromEntries(headers.map(key => [key, scalar(item[key])]))), rowNumbers: payload.map((_, index) => index + 1), format: "json" };
  }
  const records = csvRecords(content);
  if (records.length < 2) throw new Error("The CSV needs a header row and at least one task.");
  const headers = records[0].cells.map(value => value.trim());
  if (headers.length > 100) throw new Error("This file has more than 100 columns. Keep only the task fields you need.");
  if (headers.some(header => !header)) throw new Error("Every CSV column needs a name in its header row.");
  if (new Set(headers.map(normalize)).size !== headers.length) throw new Error("CSV column names must be unique.");
  const data = records.slice(1);
  if (data.length > IMPORT_LIMIT) throw new Error(`Import up to ${IMPORT_LIMIT} tasks at a time. This file has ${data.length}.`);
  const mismatch = data.find(record => record.cells.length > headers.length);
  if (mismatch) throw new Error(`CSV line ${mismatch.line} has too many values. Enclose descriptions containing commas in quotes.`);
  return { headers, rows: data.map(record => Object.fromEntries(headers.map((header, index) => [header, record.cells[index] ?? ""]))), rowNumbers: data.map(record => record.line), format: "csv" };
}

const aliases: Record<ImportField, string[]> = {
  title: ["title", "task title", "task name", "issue title", "name", "summary"],
  description: ["description", "task description", "issue description", "task content", "content", "text_content", "markdown_description"],
  status: ["status", "task status", "state", "workflow status"],
  priority: ["priority", "task priority"],
  assignee: ["assignee email", "assignee", "assignees", "task assignee", "assigned to", "owner", "assigned user"],
  startDate: ["start date", "start_date", "started", "start", "started at"],
  dueDate: ["due date", "due_date", "deadline", "due", "target date"],
  labels: ["labels", "tags", "tag", "label"],
  externalId: ["identifier", "issue id", "task id", "source task id", "custom task id", "id", "external id", "issue identifier"],
};

export function suggestMapping(headers: string[]): ImportMapping {
  const result: ImportMapping = {};
  for (const field of IMPORT_FIELDS) {
    for (const alias of aliases[field]) {
      const match = headers.find(header => normalize(header) === normalize(alias));
      if (match) { result[field] = match; break; }
    }
  }
  return result;
}

const statuses: Record<string, typeof IMPORT_STATUSES[number]> = {
  backlog: "backlog", triage: "backlog", unscheduled: "backlog", todo: "todo", open: "todo", planned: "todo", notstarted: "todo", new: "todo",
  inprogress: "in_progress", started: "in_progress", active: "in_progress", doing: "in_progress", development: "in_progress",
  review: "review", inreview: "review", codereview: "review", testing: "review", qa: "review",
  done: "done", complete: "done", completed: "done", closed: "done", resolved: "done",
};
export function suggestStatus(value: string): string { return statuses[normalize(value)] ?? ""; }
function priority(value: string): typeof IMPORT_PRIORITIES[number] | null {
  const key = normalize(value);
  if (!key || ["0", "none", "nopriority", "normal", "medium", "3"].includes(key)) return "medium";
  if (["1", "urgent", "critical", "highest", "p0"].includes(key)) return "urgent";
  if (["2", "high", "p1"].includes(key)) return "high";
  if (["4", "low", "lowest", "p3"].includes(key)) return "low";
  if (key === "p2") return "medium";
  return null;
}

export function importDate(value: string): string | null {
  const input = value.trim();
  if (!input) return null;
  let day = "";
  if (/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(input)) {
    day = input.slice(0, 10);
    if (input.length > 10 && !Number.isFinite(Date.parse(input))) throw new Error("use a valid date");
  } else if (/^\d{10,13}$/.test(input)) {
    const date = new Date(Number(input) * (input.length <= 10 ? 1000 : 1));
    if (Number.isFinite(date.getTime())) day = date.toISOString().slice(0, 10);
  } else {
    const match = input.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (match) day = `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  }
  if (!day || !Number.isFinite(Date.parse(`${day}T12:00:00Z`)) || new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error("use YYYY-MM-DD, MM/DD/YYYY or a Unix timestamp");
  return day;
}

export function mapRows(input: ParsedImport, options: { mapping: ImportMapping; statusMapping?: Record<string, string>; source: string; members: ImportMember[] }): { rows: ImportTask[]; errors: ImportProblem[]; duplicates: number } {
  const output: ImportTask[] = [], errors: ImportProblem[] = [], seen = new Set<string>(); let duplicates = 0;
  if (input.rows.length > IMPORT_LIMIT) return { rows: [], errors: [{ row: 0, message: `Import up to ${IMPORT_LIMIT} tasks at a time.` }], duplicates: 0 };
  if (!options.mapping.title) return { rows: [], errors: [{ row: 0, message: "Map a column to Task title." }], duplicates: 0 };
  input.rows.forEach((record, index) => {
    const row = input.rowNumbers[index] ?? index + 1;
    const field = (name: ImportField) => (record[options.mapping[name] ?? ""] ?? "").trim();
    const title = field("title"), description = field("description");
    const startErrors = errors.length;
    if (!title) errors.push({ row, message: "Task title is empty." });
    if (title.length > 200) errors.push({ row, message: "Task title exceeds 200 characters." });
    if (description.length > 10000) errors.push({ row, message: "Description exceeds 10,000 characters." });
    const sourceStatus = field("status");
    const mappedStatus = sourceStatus ? options.statusMapping?.[sourceStatus] || suggestStatus(sourceStatus) : "todo";
    const status = IMPORT_STATUSES.includes(mappedStatus as typeof IMPORT_STATUSES[number]) ? mappedStatus as typeof IMPORT_STATUSES[number] : null;
    if (!status) errors.push({ row, message: `Map the status “${sourceStatus}” to a ProjectFlow status.` });
    const mappedPriority = priority(field("priority"));
    if (!mappedPriority) errors.push({ row, message: `Priority “${field("priority")}” is not recognised. Use urgent, high, medium or low.` });
    let startDate: string | null = null, dueDate: string | null = null;
    for (const key of ["startDate", "dueDate"] as const) {
      try { const date = importDate(field(key)); if (key === "startDate") startDate = date; else dueDate = date; }
      catch (error) { errors.push({ row, message: `${key === "startDate" ? "Start" : "Due"} date: ${error instanceof Error ? error.message : "invalid date"}.` }); }
    }
    if (startDate && dueDate && startDate > dueDate) errors.push({ row, message: "Due date is before the start date." });
    let assigneeId: string | null = null;
    const assignee = field("assignee");
    if (assignee) {
      const values = assignee.split(/[,;]/).map(value => value.trim()).filter(Boolean);
      if (values.length > 1) errors.push({ row, message: "Choose one assignee per task, or leave the Assignee column unmapped." });
      else {
        const email = assignee.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
        const candidates = options.members.filter(member => member.userId === assignee || (email ? member.email.toLowerCase() === email.toLowerCase() : member.name.toLowerCase() === assignee.toLowerCase()));
        if (candidates.length === 1) assigneeId = candidates[0].userId;
        else errors.push({ row, message: `Assignee “${assignee}” does not identify one workspace member. Invite them first or leave Assignee unmapped.` });
      }
    }
    const labels = [...new Set(field("labels").split(/[,;]/).map(value => value.trim()).filter(Boolean))];
    if (labels.length > 10 || labels.some(label => label.length > 40)) errors.push({ row, message: "Use up to 10 labels, each no longer than 40 characters." });
    const externalId = field("externalId") || null;
    if (externalId && externalId.length > 200) errors.push({ row, message: "Source ID exceeds 200 characters." });
    if (errors.length !== startErrors || !status || !mappedPriority) return;
    const task: ImportTask = { title, description, status, priority: mappedPriority, assigneeId, startDate, dueDate, labels, dependencyId: null, externalId };
    const key = externalId ? `${options.source}:${externalId}` : JSON.stringify(task);
    if (seen.has(key)) { duplicates++; return; }
    seen.add(key); output.push(task);
  });
  return { rows: output, errors, duplicates };
}
