import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/import-parser.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { parseCSV, parseImportFile, mapRows, suggestMapping, importDate } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const members = [{ userId: "u1", name: "Ada", email: "ada@example.com" }];
const convert = (file, source = "linear", extra = {}) => mapRows(file, { mapping: suggestMapping(file.headers), source, members, ...extra });

test("CSV preserves escaped quotes, commas, BOM, multiline text and record line numbers", () => {
  const text = '\uFEFFIdentifier,Title,Description,Status\r\nENG-1,"Fix, search","First line\nSecond ""quoted"" line",In Progress\r\nENG-2,Ship,,Done\r\n';
  const parsed = parseImportFile(text, "linear.csv");
  assert.equal(parseCSV(text)[1][1], "Fix, search");
  assert.equal(parsed.rows[0].Description, 'First line\nSecond "quoted" line');
  assert.deepEqual(parsed.rowNumbers, [2, 4]);
  assert.equal(convert(parsed).rows[0].status, "in_progress");
});

test("CSV rejects ambiguous malformed quotes and duplicate headers", () => {
  assert.throws(() => parseCSV('Name,Description\nA,"Unclosed'), /Unclosed/);
  assert.throws(() => parseCSV('Name\n"Task"oops'), /closing quote/);
  assert.throws(() => parseImportFile('Task Name,task_name\nA,B', "bad.csv"), /unique/);
  assert.throws(() => parseImportFile('Name,Description\nA,B,C', "bad.csv"), /too many/);
});

test("ClickUp JSON nested values map assignee, tags, numeric dates and source ID", () => {
  const parsed = parseImportFile(JSON.stringify({ tasks: [{ id: "cu-7", name: "Launch", status: { status: "in review" }, priority: { priority: "high" }, assignees: [{ email: "ada@example.com" }], tags: [{ name: "launch" }, { name: "design" }], due_date: "1794528000000" }] }), "clickup.json");
  const result = convert(parsed, "clickup");
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.rows[0], { title: "Launch", description: "", status: "review", priority: "high", assigneeId: "u1", startDate: null, dueDate: "2026-11-13", labels: ["launch", "design"], dependencyId: null, externalId: "cu-7" });
});

test("Linear GraphQL issue connections preserve labels and member identity", () => {
  const parsed = parseImportFile(JSON.stringify({ data: { issues: { nodes: [{ id: "linear-1", identifier: "ENG-17", title: "Fix search", state: { name: "In Progress" }, priority: 2, assignee: { name: "Ada", email: "ada@example.com" }, labels: { nodes: [{ name: "bug" }, { name: "search" }] }, dueDate: "2026-11-20" }] } } }), "linear.json");
  const result = convert(parsed);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows[0].externalId, "ENG-17");
  assert.equal(result.rows[0].assigneeId, "u1");
  assert.equal(result.rows[0].status, "in_progress");
  assert.equal(result.rows[0].priority, "high");
  assert.deepEqual(result.rows[0].labels, ["bug", "search"]);
});

test("the downloadable template headers and ClickUp Task Content are recognised", () => {
  const template = parseImportFile('Task title,Description,Status,Priority,Assignee email,Start date,Due date,Labels,Source task ID\nPrepare brief,Define scope,To do,High,,2026-11-12,2026-11-18,"planning,launch",example-001', "template.csv");
  const result = convert(template, "generic");
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows[0].title, "Prepare brief");
  assert.equal(result.rows[0].externalId, "example-001");
  const clickup = convert(parseImportFile('Task ID,Task Name,Task Content,Task Status,Task Assignee\ncu-1,Launch,Define scope,Open,Ada', "clickup.csv"), "clickup");
  assert.deepEqual(clickup.errors, []);
  assert.equal(clickup.rows[0].description, "Define scope");
  assert.equal(clickup.rows[0].assigneeId, "u1");
});

test("dates reject impossible calendar values and reversed ranges", () => {
  assert.equal(importDate("11/13/2026"), "2026-11-13");
  assert.equal(importDate("2028-02-29"), "2028-02-29");
  assert.throws(() => importDate("2026-02-29"));
  assert.throws(() => importDate("13/11/2026"));
  const result = convert(parseImportFile('Title,Start date,Due date\nA,2026-11-15,2026-11-13', "dates.csv"));
  assert.equal(result.rows.length, 0);
  assert.match(result.errors[0].message, /before/);
});

test("custom source statuses require mapping and unknown assignees are never created", () => {
  const parsed = parseImportFile('Title,Status,Assignee\nA,Awaiting design,other@example.com', "tasks.csv");
  const result = convert(parsed);
  assert.equal(result.rows.length, 0);
  assert.equal(result.errors.length, 2);
  const mapped = convert(parsed, "linear", { mapping: { title: "Title", status: "Status" }, statusMapping: { "Awaiting design": "review" } });
  assert.equal(mapped.rows[0].status, "review");
  assert.equal(mapped.rows[0].assigneeId, null);
});

test("repeat source IDs are skipped while distinct tasks with the same title remain", () => {
  const parsed = parseImportFile('Identifier,Title,Description\nENG-1,Fix,A\nENG-1,Fix,Changed\nENG-2,Fix,B', "tasks.csv");
  const result = convert(parsed);
  assert.equal(result.rows.length, 2);
  assert.equal(result.duplicates, 1);
  const exact = convert(parseImportFile('Title,Description\nFix,A\nFix,A\nFix,B', "tasks.csv"));
  assert.equal(exact.rows.length, 2);
  assert.equal(exact.duplicates, 1);
});

test("import limits and blank task names produce actionable errors", () => {
  assert.throws(() => parseImportFile(JSON.stringify(Array.from({ length: 201 }, () => ({ title: "Task" }))), "tasks.json"), /200/);
  const result = convert(parseImportFile('Title,Description\n,Missing title', "tasks.csv"));
  assert.equal(result.errors[0].row, 2);
  assert.match(result.errors[0].message, /title is empty/);
});
