const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const Sel = require('../extension/lib/selector.js');

// jsdom has no layout: each element gets its box from data-box="x,y,w,h",
// and the browser's hit list (elementsFromPoint) is given by the test.
function page(html, hitIds) {
  const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>');
  const doc = dom.window.document;
  for (const el of doc.querySelectorAll('*')) {
    const [x, y, w, h] = (el.getAttribute('data-box') || '0,0,0,0').split(',').map(Number);
    el.getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
  }
  doc.elementsFromPoint = () => hitIds.map((id) => doc.getElementById(id));
  return doc;
}

const never = () => false;

test('a label under a transparent pan/zoom overlay is picked, not the overlay', () => {
  // Like a diagram canvas: labels ignore the mouse, a full-size layer sits on top.
  const doc = page(
    '<div id="canvas" data-box="0,0,1000,800">' +
      '<div id="group" data-box="50,50,600,300" style="pointer-events:none">' +
      '<span id="title" data-box="60,60,90,20">Cloud</span><span id="count" data-box="160,60,80,20">9 machines</span>' +
      '</div>' +
      '<div id="overlay" data-box="0,0,1000,800"></div>' +
      '</div>',
    ['overlay', 'canvas']
  );
  assert.equal(Sel.pickAt(doc, 170, 70, never).id, 'count');
  assert.equal(Sel.pickAt(doc, 70, 70, never).id, 'title');
});

test('without an overlay, the deepest element under the point still wins', () => {
  const doc = page(
    '<div id="card" data-box="0,0,400,200"><h2 id="name" data-box="10,10,200,30">payments-api-qa-59</h2></div>',
    ['name', 'card']
  );
  assert.equal(Sel.pickAt(doc, 20, 20, never).id, 'name');
});

test('hidden elements and elements clipped by a scrolling ancestor are not picked', () => {
  const doc = page(
    '<div id="panel" data-box="0,0,300,300">' +
      '<span id="hidden" data-box="10,10,20,20" style="display:none">x</span>' +
      '<div id="scroller" data-box="0,200,300,100" style="overflow:hidden">' +
      '<span id="scrolledAway" data-box="10,10,20,20">row 1</span>' +
      '</div>' +
      '</div>',
    ['panel']
  );
  // The point (15, 15) is inside #hidden and #scrolledAway's boxes, but one is
  // display:none and the other lies outside its clipping scroller.
  assert.equal(Sel.pickAt(doc, 15, 15, never).id, 'panel');
});

test('pinpoint UI and the page root are never picked', () => {
  const doc = page('<pinpoint-root id="ours" data-box="0,0,10,10"></pinpoint-root><p id="p" data-box="0,0,500,500">text</p>', ['ours', 'p']);
  const skip = (e) => e.tagName === 'PINPOINT-ROOT';
  assert.equal(Sel.pickAt(doc, 5, 5, skip).id, 'p');
  doc.elementsFromPoint = () => [doc.body, doc.documentElement];
  assert.equal(Sel.pickAt(doc, 5, 5, skip), null);
});

// A straight 1px connector line: zero-height box, hit only near its stroke.
function addLine(doc, id, y0) {
  const line = doc.getElementById(id);
  line.getScreenCTM = () => ({ inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
  line.isPointInStroke = (p) => Math.abs(p.y - y0) <= 0.5 && p.x >= 100 && p.x <= 500;
}

test('a thin connector line is picked when the cursor is within 5px of it', () => {
  const doc = page(
    '<div id="canvas" data-box="0,0,1000,800">' +
      '<svg id="links" data-box="0,0,1000,800" style="pointer-events:none"><line id="arrow" data-box="100,200,400,0" style="stroke:#888"></line></svg>' +
      '<div id="overlay" data-box="0,0,1000,800"></div>' +
      '</div>',
    ['overlay', 'canvas']
  );
  addLine(doc, 'arrow', 200);
  assert.equal(Sel.pickAt(doc, 300, 200, never).id, 'arrow'); // on the line
  assert.equal(Sel.pickAt(doc, 300, 204, never).id, 'arrow'); // 4px off
  assert.notEqual(Sel.pickAt(doc, 300, 230, never).id, 'arrow'); // 30px off
});

test('an unfilled path is not picked for points inside its box but away from its stroke', () => {
  const doc = page(
    '<div id="canvas" data-box="0,0,1000,800">' +
      '<svg id="links" data-box="0,0,1000,800"><path id="elbow" data-box="100,100,400,300" style="stroke:#888;fill:none"></path></svg>' +
      '<span id="label" data-box="250,240,100,20">cards-rates</span>' +
      '</div>',
    ['label', 'links', 'canvas']
  );
  const el = doc.getElementById('elbow');
  el.getScreenCTM = () => ({ inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
  el.isPointInStroke = (p) => p.x === 100; // only its left edge
  // Inside the path's box, on a label: the label wins, not the big elbow.
  assert.equal(Sel.pickAt(doc, 260, 250, never).id, 'label');
  // On the path's stroke: the path wins.
  assert.equal(Sel.pickAt(doc, 100, 250, never).id, 'elbow');
});
