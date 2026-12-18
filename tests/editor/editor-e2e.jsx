import { EditorView } from '@codemirror/view';
import { completionStatus } from '@codemirror/autocomplete';
import { getCM } from '@replit/codemirror-vim';
import { CodeEditor } from '../../src/components/CodeEditor';
import { useState } from 'react';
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

export function Fixture() {
  const [draft, setDraft] = useState('');
  const [value, setValue] = useState('');
  return <>
    <section id="python"><CodeEditor value={value} onChange={setValue} /></section>
    <section id="play"><SqlPlaygroundView /></section>
    <section id="tests"><SqlMockTestWorkspace exam={exam} question={exam.questions[0]} questionIndex={0}
      totalQuestions={10} draftSql={draft} onChangeDraft={(_, text) => setDraft(text)} /></section>
    <SettingsModal onClose={() => {}} />
  </>;
}

async function sqlKeys(id) {
  const view = EditorView.findFromDOM(document.querySelector('#' + id + ' .cm-content'));
  const key = (key, ctrlKey = false) => view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true })
  );
  view.focus();
  for (const action of ['Enter', 'Tab']) {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: 'SELE' },
      selection: { anchor: 4 }
    });
    key(' ', true);
    await check(id + ' popup', () => completionStatus(view.state) === 'active');
    key(action);
    const expected = action === 'Enter' ? 'SELE\n' : 'SELECT';
    await check(id + ' ' + action, () => view.state.doc.toString() === expected);
  }
}

async function pythonKeys(vim) {
  choose(vim ? 'Vim' : 'Standard');
  const view = EditorView.findFromDOM(document.querySelector('#python .cm-content'));
  const key = (key, ctrlKey = false) => view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true })
  );
  const reset = text => view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: text.length }
  });
  const mode = vim ? 'Vim ' : 'Standard ';
  await check(mode + 'mode', () => Boolean(getCM(view)) === vim);
  view.focus();
  if (vim) {
    key('i');
    await check('insert', () => getCM(view).state.vim.insertMode);
  }
  for (const action of ['Enter', 'Tab']) {
    reset('pri');
    key(' ', true);
    await check(mode + 'popup', () => completionStatus(view.state) === 'active');
    key(action);
    const expected = action === 'Enter' ? 'pri\n' : 'print';
    await check(mode + action, () => view.state.doc.toString() === expected);
  }
  reset('');
  key('Escape');
  if (vim && !getCM(view).state.vim.insertMode) key('i');
  key('Tab');
  await check(mode + 'indent', () => view.state.doc.toString() === '    ');
  reset('if True:');
  key('Enter');
  await check(mode + 'auto indent', () => view.state.doc.toString() === 'if True:\n    ');
  if (vim) {
    key('Escape');
    await check('normal', () => !getCM(view).state.vim.insertMode);
    key('0');
    await check('Vim line start', () => view.state.selection.main.head === 9);
  }
}

async function run() {
  createRoot(document.querySelector('#root')).render(<AuthProvider><SettingsProvider><Fixture /></SettingsProvider></AuthProvider>);
  await check('editors mounted', () => document.querySelector('#tests .cm-content') && document.querySelector('#play .cm-content'));
  if (location.search.includes('keys-only')) {
    await pythonKeys(false);
    return;
  }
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
  await pythonKeys(false);
  await pythonKeys(true);
  choose('Standard');
  await sqlKeys('play');
  await sqlKeys('tests');
  status.textContent += '\nPASS';
}
run().catch(error => { status.textContent += '\nFAIL ' + error; });
