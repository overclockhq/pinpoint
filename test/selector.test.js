const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const Sel = require('../extension/lib/selector.js');

function dom(html) {
  return new JSDOM('<!doctype html><html><body>' + html + '</body></html>').window.document;
}

test('data-testid wins over id, aria-label and path', () => {
  const doc = dom('<button id="save" aria-label="Save" data-testid="save-btn">Save</button>');
  const r = Sel.buildSelector(doc.querySelector('button'), doc);
  assert.equal(r.kind, 'testid');
  assert.equal(r.selector, '[data-testid="save-btn"]');
  assert.equal(doc.querySelector(r.selector), doc.querySelector('button'));
});

test('id is used when there is no test id', () => {
  const doc = dom('<div><button id="save" aria-label="Save">Save</button></div>');
  const r = Sel.buildSelector(doc.querySelector('button'), doc);
  assert.equal(r.kind, 'id');
  assert.equal(r.selector, '#save');
});

test('a duplicated test id falls through to the next rule', () => {
  const doc = dom('<i data-testid="x">a</i><b data-testid="x" id="bee">b</b>');
  const b = doc.querySelector('b');
  const r = Sel.buildSelector(b, doc);
  assert.equal(r.kind, 'id');
  assert.equal(doc.querySelector(r.selector), b);
});

test('generated ids are skipped', () => {
  for (const id of [':r3:', 'item-123456', 'ember1234', 'a1b2c3d4-0000-1111']) {
    assert.equal(Sel.looksGenerated(id), true, id);
  }
  assert.equal(Sel.looksGenerated('save-button'), false);
  const doc = dom('<main><button id=":r3:">Go</button></main>');
  const r = Sel.buildSelector(doc.querySelector('button'), doc);
  assert.notEqual(r.kind, 'id');
});

test('aria-label + role: explicit role goes in the selector, implicit role is reported', () => {
  const doc = dom('<div role="tab" aria-label="Billing">B</div><div role="tab" aria-label="Usage">U</div><button aria-label="Close">x</button>');
  const tab = Sel.buildSelector(doc.querySelectorAll('[role=tab]')[1], doc);
  assert.equal(tab.kind, 'aria');
  assert.equal(tab.selector, '[role="tab"][aria-label="Usage"]');
  assert.equal(tab.role, 'tab');
  const close = Sel.buildSelector(doc.querySelector('button'), doc);
  assert.equal(close.kind, 'aria');
  assert.equal(close.selector, 'button[aria-label="Close"]');
  assert.equal(close.role, 'button');
});

test('quotes in attribute values are escaped', () => {
  const doc = dom('<button aria-label="Say &quot;hi&quot;">x</button>');
  const btn = doc.querySelector('button');
  const r = Sel.buildSelector(btn, doc);
  assert.equal(doc.querySelector(r.selector), btn);
});

test('short CSS path is unique, short, and anchors on a stable ancestor id', () => {
  const doc = dom(
    '<section id="pricing"><ul><li><span>A</span></li><li><span>B</span></li><li><span>C</span></li></ul></section>' +
      '<ul><li><span>A</span></li></ul>'
  );
  const target = doc.querySelectorAll('#pricing li span')[1];
  const r = Sel.buildSelector(target, doc);
  assert.equal(r.kind, 'css');
  assert.equal(doc.querySelectorAll(r.selector).length, 1);
  assert.equal(doc.querySelector(r.selector), target);
  assert.ok(r.selector.split('>').length <= 4, 'path too long: ' + r.selector);
});

test('CSS path without any ids still resolves to the exact element', () => {
  const doc = dom('<div><p>one</p><p>two</p></div><div><p>three</p><p>four</p></div>');
  for (const p of doc.querySelectorAll('p')) {
    const r = Sel.buildSelector(p, doc);
    assert.equal(doc.querySelector(r.selector), p, r.selector);
  }
});

test('visibleText collapses whitespace and trims to 300 chars', () => {
  const doc = dom('<p>  hello \n\n   world  </p><div>' + 'x'.repeat(400) + '</div>');
  assert.equal(Sel.visibleText(doc.querySelector('p')), 'hello world');
  assert.equal(Sel.visibleText(doc.querySelector('div')).length, 300);
});
