import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { sqlEditorLanguage } from '../../src/utils/sql/sqlEditorLanguage.js';

const schema = { 'SalesLT.Product': ['ProductID', 'Unit Price'] };
for (const [doc, name, expected] of [
  ['SELECT * FROM Sal', 'SalesLT', 'SalesLT'],
  ['SELECT * FROM SalesLT.Pro', 'Product', 'Product'],
  ['SELECT SalesLT.Product.Pro', 'ProductID', 'ProductID'],
  ['SELECT SalesLT.Product.Un', 'Unit Price', '"Unit Price"']
]) {
  test('SQL completion ' + name, async () => {
    const state = EditorState.create({ doc, extensions: [sqlEditorLanguage(schema)] });
    const ctx = new CompletionContext(state, doc.length, true);
    const results = await Promise.all(state.languageDataAt('autocomplete', doc.length).map(fn => fn(ctx)));
    const item = results.flatMap(r => r?.options ?? []).find(o => o.label === name);
    assert.ok(item);
    assert.equal(item.apply ?? item.label, expected);
  });
}
