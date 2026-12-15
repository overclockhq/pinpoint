const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const Sel = require('../extension/lib/selector.js');

function dom(html) {
  return new JSDOM('<!doctype html><html><body>' + html + '</body></html>').window.document;
}

// What the content script saves when a comment is made.
function pin(doc, el) {
  const info = Sel.buildSelector(el, doc);
  return { selector: info.selector, selectorKind: info.kind, tag: info.tag, elementText: Sel.visibleText(el) };
}

test('after a reload (same markup, new document) the pin finds its element by selector', () => {
  const html = '<nav><a href="/a">Home</a><a href="/b">Docs</a></nav><main><h1>Title</h1><p>Body</p></main>';
  const before = dom(html);
  const c = pin(before, before.querySelectorAll('a')[1]);
  const after = dom(html);
  const hit = Sel.resolve(c, after);
  assert.ok(hit);
  assert.equal(hit.how, 'selector');
  assert.equal(hit.el, after.querySelectorAll('a')[1]);
});

test('a reordered list: the CSS path now points at other text, so the text match wins', () => {
  const before = dom('<ul><li>Apples</li><li>Pears</li><li>Plums</li></ul>');
  const c = pin(before, before.querySelectorAll('li')[1]);
  assert.equal(c.selectorKind, 'css');
  const after = dom('<ul><li>Plums</li><li>Apples</li><li>Pears</li></ul>');
  const hit = Sel.resolve(c, after);
  assert.ok(hit);
  assert.equal(hit.how, 'text');
  assert.equal(hit.el.textContent, 'Pears');
});

test('a stable selector (test id) keeps the pin even when the text changed', () => {
  const before = dom('<button data-testid="save">Save</button>');
  const c = pin(before, before.querySelector('button'));
  const after = dom('<button data-testid="save">Saved ✓</button>');
  const hit = Sel.resolve(c, after);
  assert.ok(hit);
  assert.equal(hit.el.textContent, 'Saved ✓');
});

test('an element that is gone resolves to null (shown as detached, never dropped)', () => {
  const before = dom('<div><button id="delete">Delete account</button></div>');
  const c = pin(before, before.querySelector('button'));
  const after = dom('<div><p>Account deleted</p></div>');
  assert.equal(Sel.resolve(c, after), null);
  // The saved text stays on the comment for the detached view.
  assert.equal(c.elementText, 'Delete account');
});

test('a CSS path that now hits unrelated text and no text match: detached', () => {
  const before = dom('<section><p>Old intro paragraph</p></section>');
  const c = pin(before, before.querySelector('p'));
  const after = dom('<section><p>Completely different words here</p></section>');
  assert.equal(Sel.resolve(c, after), null);
});

test('an SPA route change that re-renders the same component re-attaches', () => {
  const doc = dom('<div id="app"><header><button aria-label="Menu">≡</button></header><main><h2>Route A</h2></main></div>');
  const c = pin(doc, doc.querySelector('button'));
  // Simulate the router replacing the app tree.
  doc.getElementById('app').innerHTML = '<header><button aria-label="Menu">≡</button></header><main><h2>Route B</h2></main>';
  const hit = Sel.resolve(c, doc);
  assert.ok(hit);
  assert.equal(hit.el, doc.querySelector('button'));
});

test('pinpoint UI nodes are never returned as a match', () => {
  const before = dom('<p>Note</p>');
  const c = pin(before, before.querySelector('p'));
  const after = dom('<pinpoint-root><p>Note</p></pinpoint-root>');
  assert.equal(Sel.resolve(c, after), null);
});

test('an invalid saved selector does not throw', () => {
  const doc = dom('<p>Hi</p>');
  assert.equal(Sel.resolve({ selector: 'p[[', selectorKind: 'css', tag: 'p', elementText: 'Hi' }, doc).el, doc.querySelector('p'));
});
