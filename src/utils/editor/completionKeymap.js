import { acceptCompletion, autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';

// Leave Enter to the language's newline/indent command. Returning false
// also lets the editor handle Tab normally when no option is selected.
const bindings = [
  { key: 'Tab', run: acceptCompletion },
  ...completionKeymap.filter(binding => binding.key && binding.key !== 'Enter')
].map(({ key, run }) => ({
  key,
  run(view) {
    const vim = getCM(view)?.state.vim;
    if (vim && !vim.insertMode) return false;
    return run(view);
  }
}));

export const editorCompletions = [
  autocompletion({ defaultKeymap: false, interactionDelay: 0 }),
  Prec.highest(keymap.of(bindings))
];
