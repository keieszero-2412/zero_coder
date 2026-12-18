import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DB_DIR = path.join(ROOT, 'src/data/database');

const FINAL_SINGLE_FILES = [
  'mockTest1.json',
  'test1.json',
  'quiz5.json',
  'quiz9.json',
  'quiz10.json',
  'quiz11.json',
  'quiz12.json',
  'genQuiz9to12.json',
  'genQuiz9to12_2.json',
  'genQuiz9to12_3.json',
  'genQuiz9to12_4.json',
  'genQuiz9to12_5.json',
];

function compactQuestion(q) {
  const shortDesc = (q.summary || q.prompt || q.promptVn || q.promptEn || '').slice(0, 180);
  return {
    id: q.id,
    title: q.title,
    ...(shortDesc ? { summary: shortDesc } : {}),
    ...(q.status !== undefined ? { status: q.status } : {}),
    ...(q.mode !== undefined ? { mode: q.mode } : {}),
    ...(q.graded !== undefined ? { graded: q.graded } : {}),
    ...(q.isBonus !== undefined ? { isBonus: q.isBonus } : {}),
    ...(q.confidence !== undefined ? { confidence: q.confidence } : {}),
    ...(q.inactiveReason !== undefined ? { inactiveReason: q.inactiveReason } : {}),
  };
}

export function buildTestsIndex() {
  const readJson = (file) => JSON.parse(fs.readFileSync(path.join(DB_DIR, file), 'utf8'));
  const finalSets = [];

  for (const file of FINAL_SINGLE_FILES) {
    const data = readJson(file);
    finalSets.push({
      id: data.id,
      title: data.title,
      kind: 'sql',
      sourceKey: file,
      questions: (data.questions || []).map(compactQuestion),
    });
  }

  const finalExercises = readJson('finalExercises.json');
  for (const exSet of finalExercises.sets || []) {
    finalSets.push({
      id: exSet.id,
      title: exSet.title,
      kind: 'sql',
      sourceKey: 'finalExercises.json',
      questions: (exSet.questions || []).map(compactQuestion),
    });
  }

  const midtermQuizzes = readJson('midtermQuizzes.json');
  const midSets = (midtermQuizzes.quizzes || []).map((qz) => ({
    id: qz.id,
    title: qz.title,
    kind: 'midterm',
    sourceKey: 'midtermQuizzes.json',
    questions: (qz.questions || []).map(compactQuestion),
  }));

  const indexObj = { final: finalSets, mid: midSets };
  fs.writeFileSync(path.join(DB_DIR, 'testsIndex.json'), JSON.stringify(indexObj, null, 2) + '\n');
  return indexObj;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildTestsIndex();
  const fCount = res.final.reduce((s, c) => s + c.questions.length, 0);
  const mCount = res.mid.reduce((s, c) => s + c.questions.length, 0);
  console.log(`Generated testsIndex.json: ${res.final.length} final groups (${fCount} questions), ${res.mid.length} mid groups (${mCount} questions)`);
}
