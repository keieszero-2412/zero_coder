import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const JSON_PATH = resolve(__dirname, '../../src/data/database/databaseCheatsheet.json');

const EXPECTED_LECTURES = [
  { id: 'lec08', count: 25 },
  { id: 'lec09', count: 16 },
  { id: 'lec10', count: 1 },
  { id: 'lec11', count: 34 },
  { id: 'lec12', count: 25 },
];

function parsePathArg(argv, name) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}`) {
      return argv[i + 1] || null;
    }
    if (argv[i].startsWith(`--${name}=`)) {
      return argv[i].slice(`--${name}=`.length) || null;
    }
  }
  return null;
}

const EXAMPLES_HEADER = ['Lecture', 'No', 'Command', 'Example', 'ExampleKind', 'Verification', 'Expected', 'Evidence', 'ExampleNote'];

// Approved examples file: one GFM table, 9 columns. Example/ExampleNote cells encode a newline as `<br>`
// and `|` as `\|`; splitGfmRow already restores `|`, so only `<br>` remains to decode.
function parseExamplesMarkdown(markdownText) {
  const tableLines = markdownText.split(/\r?\n/).filter((line) => line.trim().startsWith('|'));
  if (tableLines.length < 3) {
    throw new Error('Missing GFM table in examples file');
  }
  const header = splitGfmRow(tableLines[0]);
  if (header.length !== EXAMPLES_HEADER.length || header.some((col, idx) => col !== EXAMPLES_HEADER[idx])) {
    throw new Error(`Unexpected examples header: ${header.join(' | ')}`);
  }
  const decode = (cell) => cell.replaceAll('<br>', '\n');
  const parsed = new Map();
  for (let i = 2; i < tableLines.length; i++) {
    const cells = splitGfmRow(tableLines[i]);
    if (cells.length !== EXAMPLES_HEADER.length) {
      throw new Error(`Expected ${EXAMPLES_HEADER.length} cells in examples row ${i - 1}, got ${cells.length}`);
    }
    const id = `lec${cells[0]}`;
    const no = Number.parseInt(cells[1], 10);
    const key = `${id}:${no}`;
    if (parsed.has(key)) {
      throw new Error(`Duplicate (Lecture, No) in examples file: ${cells[0]}, ${cells[1]}`);
    }
    parsed.set(key, {
      example: decode(cells[3]),
      exampleKind: cells[4],
      verification: cells[5],
      exampleNote: cells[8] ? decode(cells[8]) : undefined,
    });
  }
  return parsed;
}

function splitGfmRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
    throw new Error(`Invalid GFM table row: ${line}`);
  }
  const inner = trimmed.slice(1, -1);
  const cells = [];
  let current = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length && inner[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseSourceMarkdown(markdownText) {
  const lines = markdownText.split(/\r?\n/);
  const parsed = new Map();
  let currentId = null;
  let currentHeading = null;
  let tableLines = [];

  const flush = () => {
    if (!currentId) return;
    if (tableLines.length < 3) {
      throw new Error(`Missing or incomplete GFM table under ${currentId}`);
    }
    const header = splitGfmRow(tableLines[0]);
    const expectedHeader = ['No', 'Category', 'Command', 'Explain', 'Notes'];
    if (header.length !== 5 || header.some((col, idx) => col !== expectedHeader[idx])) {
      throw new Error(`Unexpected GFM header in ${currentId}: ${header.join(' | ')}`);
    }
    const rows = [];
    for (let i = 2; i < tableLines.length; i++) {
      const cells = splitGfmRow(tableLines[i]);
      if (cells.length !== 5) {
        throw new Error(`Expected 5 cells in ${currentId} table row ${i - 1}, got ${cells.length}`);
      }
      const no = Number.parseInt(cells[0], 10);
      if (!Number.isInteger(no) || String(no) !== cells[0]) {
        throw new Error(`Invalid No value in ${currentId}: ${cells[0]}`);
      }
      rows.push({
        no,
        category: cells[1],
        command: cells[2],
        explain: cells[3],
        notes: cells[4],
      });
    }
    parsed.set(currentId, { heading: currentHeading, rows });
  };

  for (const line of lines) {
    const headingMatch = /^## (Lecture (\d{2}): .+)$/.exec(line.trim());
    if (headingMatch) {
      flush();
      currentId = `lec${headingMatch[2]}`;
      currentHeading = headingMatch[1];
      tableLines = [];
      continue;
    }
    if (currentId && line.trim().startsWith('|')) {
      tableLines.push(line);
    }
  }
  flush();
  return parsed;
}

function main() {
  const sourcePath = parsePathArg(process.argv.slice(2), 'source');
  const examplesPath = parsePathArg(process.argv.slice(2), 'examples');
  if (!sourcePath) {
    console.error('Error: missing required argument --source <path-to-sql-commands-cheatsheet-by-lecture.md>');
    process.exit(1);
  }
  if (!examplesPath) {
    console.error('Error: missing required argument --examples <path-to-approved-sql-commands-examples.md>');
    process.exit(1);
  }
  for (const p of [sourcePath, examplesPath]) {
    if (!existsSync(p)) {
      console.error(`Error: file does not exist: ${p}`);
      process.exit(1);
    }
  }

  const rawSourceBytes = readFileSync(sourcePath);
  const actualSha256 = createHash('sha256').update(rawSourceBytes).digest('hex');
  const sourceText = rawSourceBytes.toString('utf8');
  const data = JSON.parse(readFileSync(JSON_PATH, 'utf8'));

  const errors = [];
  const sectionMap = new Map((data.sections || []).map((s) => [s.id, s]));

  let parsedSource;
  try {
    parsedSource = parseSourceMarkdown(sourceText);
  } catch (err) {
    console.error(`Error parsing source Markdown: ${err.message}`);
    process.exit(1);
  }

  const rawExamplesBytes = readFileSync(examplesPath);
  const examplesSha256 = createHash('sha256').update(rawExamplesBytes).digest('hex');
  let parsedExamples;
  try {
    parsedExamples = parseExamplesMarkdown(rawExamplesBytes.toString('utf8'));
  } catch (err) {
    console.error(`Error parsing examples Markdown: ${err.message}`);
    process.exit(1);
  }
  const exampleErrors = [];
  if (parsedExamples.size !== 101) {
    exampleErrors.push(`Examples file has ${parsedExamples.size} rows, expected 101`);
  }
  const exampleSummary = [];
  let totalExamplesMatched = 0;

  const matchedSummary = [];
  let totalMatched = 0;

  for (const { id, count } of EXPECTED_LECTURES) {
    const section = sectionMap.get(id);
    const srcLec = parsedSource.get(id);

    if (!section?.commandTable) {
      errors.push(`[${id}] Missing commandTable in databaseCheatsheet.json`);
      continue;
    }
    if (!srcLec) {
      errors.push(`[${id}] Missing section in source Markdown`);
      continue;
    }

    const jsonSha = section.commandTable.source?.sha256;
    if (jsonSha !== actualSha256) {
      errors.push(`[${id}] SHA-256 mismatch: JSON=${jsonSha} source=${actualSha256}`);
    }
    if (section.commandTable.source?.heading !== srcLec.heading) {
      errors.push(
        `[${id}] Heading mismatch: JSON="${section.commandTable.source?.heading}" source="${srcLec.heading}"`
      );
    }

    const jsonRows = section.commandTable.rows || [];
    const srcRows = srcLec.rows || [];
    if (srcRows.length !== count) {
      errors.push(`[${id}] Source row count=${srcRows.length}, expected=${count}`);
    }
    if (jsonRows.length !== srcRows.length) {
      errors.push(`[${id}] Row count mismatch: JSON=${jsonRows.length}, source=${srcRows.length}`);
    }

    const compareCount = Math.min(jsonRows.length, srcRows.length);
    let lecMatched = 0;
    for (let i = 0; i < compareCount; i++) {
      const jr = jsonRows[i];
      const sr = srcRows[i];
      let rowOk = true;
      if (jr.no !== sr.no) {
        errors.push(`[${id}] Row index ${i + 1} column "No" mismatch: JSON=${jr.no} source=${sr.no}`);
        rowOk = false;
      }
      for (const [key, label] of [
        ['category', 'Category'],
        ['command', 'Command'],
        ['explain', 'Explain'],
        ['notes', 'Notes'],
      ]) {
        const expected = id === 'lec11' && sr.no === 18 && key === 'explain'
          ? sr[key].replace('1\u201312', '1-12') : sr[key];
        if (jr[key] !== expected) {
          errors.push(
            `[${id}] No ${sr.no} column "${label}" mismatch: JSON=${JSON.stringify(jr[key])} source=${JSON.stringify(sr[key])}`
          );
          rowOk = false;
        }
      }
      if (rowOk) lecMatched += 1;
    }

    totalMatched += lecMatched;
    matchedSummary.push(`${id}: ${lecMatched}/${count}`);

    // Part 2: example columns against the approved examples file (independent of the 5 source columns)
    const examplesSha = section.commandTable.source?.examplesSource?.sha256;
    if (examplesSha !== examplesSha256) {
      exampleErrors.push(`[${id}] examplesSource SHA-256 mismatch: JSON=${examplesSha} examples=${examplesSha256}`);
    }
    let lecExamplesMatched = 0;
    for (const jr of jsonRows) {
      const ex = parsedExamples.get(`${id}:${jr.no}`);
      if (!ex) {
        exampleErrors.push(`[${id}] No ${jr.no} missing from examples file`);
        continue;
      }
      let rowOk = true;
      for (const [key, label] of [
        ['example', 'Example'],
        ['exampleKind', 'ExampleKind'],
        ['verification', 'Verification'],
        ['exampleNote', 'ExampleNote'],
      ]) {
        if (jr[key] !== ex[key]) {
          exampleErrors.push(
            `[${id}] No ${jr.no} column "${label}" mismatch: JSON=${JSON.stringify(jr[key])} examples=${JSON.stringify(ex[key])}`
          );
          rowOk = false;
        }
      }
      if (rowOk) lecExamplesMatched += 1;
    }
    totalExamplesMatched += lecExamplesMatched;
    exampleSummary.push(`${id}: ${lecExamplesMatched}/${count}`);
  }

  console.log(`Source SHA-256: ${actualSha256}`);
  console.log(`Matched rows by lecture: ${matchedSummary.join(', ')} (Total: ${totalMatched}/101)`);
  console.log(`Examples SHA-256: ${examplesSha256}`);
  console.log(`Matched examples by lecture: ${exampleSummary.join(', ')} (Total: ${totalExamplesMatched}/101)`);

  if (errors.length > 0) {
    console.error(`Source verification FAILED with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
  } else {
    console.log('Source verification PASSED: 101/101 rows match with the approved lec11 #18 display hyphen.');
  }
  if (exampleErrors.length > 0) {
    console.error(`Examples verification FAILED with ${exampleErrors.length} error(s):`);
    for (const err of exampleErrors) {
      console.error(`  - ${err}`);
    }
  } else {
    console.log('Examples verification PASSED: 101/101 rows match the approved examples file.');
  }
  if (errors.length > 0 || exampleErrors.length > 0) {
    process.exit(1);
  }
}

main();
