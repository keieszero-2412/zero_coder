import { createRoot } from 'react-dom/client';
import { AuthProvider } from '../../src/context/AuthContext';
import { SettingsProvider } from '../../src/context/SettingsContext';
import { SettingsModal } from '../../src/components/SettingsModal';
import { SqlPlaygroundView } from '../../src/components/database/SqlPlaygroundView';
import { SqlMockTestWorkspace } from '../../src/components/database/SqlMockTestWorkspace';
import exam from '../../src/data/database/quiz5.json';
import '../../src/index.css';

const status = document.querySelector('#status');
async function check(label, predicate) {
  const end = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > end) throw new Error(label);
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  status.textContent += '\nOK ' + label;
}
function choose(label) {
  const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === label);
  if (!button) throw new Error(label);
  button.click();
}

function Fixture() {
  return <>
    <section id="play"><SqlPlaygroundView /></section>
    <section id="tests"><SqlMockTestWorkspace exam={exam} question={exam.questions[0]} questionIndex={0}
      totalQuestions={10} draftSql="" onChangeDraft={() => {}} /></section>
    <SettingsModal onClose={() => {}} />
  </>;
}

async function run() {
  createRoot(document.querySelector('#root')).render(<AuthProvider><SettingsProvider><Fixture /></SettingsProvider></AuthProvider>);
  await check('editors mounted', () => document.querySelector('#tests .cm-content') && document.querySelector('#play .cm-content'));
  for (const [label, size] of [['Small', '12px'], ['Large', '16px']]) {
    choose(label);
    for (const id of ['play', 'tests']) {
      await check(id + size, () => getComputedStyle(document.querySelector('#' + id + ' .cm-content')).fontSize === size);
    }
  }
  const colors = () => {
    const style = getComputedStyle(document.querySelector('#tests .cm-editor'));
    return [style.backgroundColor, style.color];
  };
  choose('Midnight');
  await check('dark', () => document.body.classList.contains('theme-midnight'));
  const dark = colors();
  choose('Daylight');
  await check('theme', () => colors().every((value, i) => value !== dark[i]));
  status.textContent += '\nPASS';
}
run().catch(error => { status.textContent += '\nFAIL ' + error; });
