// Deterministic DOM/gesture regression for the inline Planner deck rendered in
// the Expo WebView. jsdom is already provided by the mobile Jest/Expo setup.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '../../fyp-backend/public/planner-ui/studio-editor.js'), 'utf8');
function fixture({ reduced = false, count = 24 } = {}) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  let now = 0, seq = 0;
  const frames = new Map(), previews = [];
  Object.defineProperty(w.performance, 'now', { value: () => now });
  w.requestAnimationFrame = fn => { frames.set(++seq, fn); return seq; };
  w.cancelAnimationFrame = id => frames.delete(id);
  w.matchMedia = () => ({ matches: reduced });
  Object.defineProperties(w.HTMLElement.prototype, {
    offsetWidth: { get: () => 256 },
    offsetHeight: { get: () => 384 },
  });
  w.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 256, height: 384 });
  w.HTMLElement.prototype.setPointerCapture = function (id) { this.capture = id; };
  w.HTMLElement.prototype.hasPointerCapture = function (id) { return this.capture === id; };
  w.HTMLElement.prototype.releasePointerCapture = function () { this.capture = null; };
  w.HTMLElement.prototype.scrollIntoView = () => {};

  const templates = Array.from({ length: count }, (_, i) => ({
    id: 't' + i, name: 'Template ' + (i + 1), category: i % 2 ? 'Celebrations' : 'Wedding',
    style: 'Style', sample: 'Sample'
  }));
  w.plannerStudioRenderer = {
    templates, makeDesign: id => ({ id }),
    render: async (_canvas, d) => { previews.push(d.id); },
  };
  w.eval(source);
  const root = w.plannerStudioEditor.mount({
    event: {}, card: {}, guests: [], planId: 'test', latest: () => ({ card: {}, guests: [] }),
    sharing: w.document.createElement('div'),
  });
  w.document.body.append(root);
  const deck = () => root.querySelector('.studio-deck');
  const top = () => root.querySelector('.studio-deck-card[aria-hidden=false]');
  const cards = () => [...root.querySelectorAll('.studio-deck-card')];
  const counter = () => root.querySelector('.studio-deck-counter').textContent;
  const arrow = direction => root.querySelector('[aria-label="' + direction + ' card"]').click();
  const advance = (ms = 1000 / 60) => {
    now += ms;
    const batch = [...frames.values()]; frames.clear(); batch.forEach(fn => fn(now));
  };
  const settle = () => {
    for (let i = 0; frames.size && i < 240; i++) advance();
    assert.equal(frames.size, 0, 'physics loop should sleep after settling');
    assert.equal(deck().dataset.busy, 'false');
  };
  const pose = card => {
    const m = /translate3d\(([-.\d]+)px,\s*([-.\d]+)px,\s*0\) rotate\(([-.\d]+)deg\) scale\(([-.\d]+)\)/.exec(card.style.transform);
    assert.ok(m, card.style.transform);
    return m.slice(1).map(Number);
  };
  const pointer = (card, type, x, y, time, pointerType = 'touch') => {
    const event = new w.Event(type, { bubbles: true, cancelable: true });
    Object.entries({ pointerId: 1, isPrimary: true, button: 0, pointerType, clientX: x, clientY: y, timeStamp: time })
      .forEach(([key, value]) => Object.defineProperty(event, key, { value }));
    card.dispatchEvent(event);
  };
  return { w, root, deck, top, cards, counter, arrow, advance, settle, pose, pointer, frames, previews, close: () => dom.window.close() };
}

test('reference slots, deck render order, and lazy previews', () => {
  const f = fixture();
  try {
    assert.equal(f.counter(), '01 / 24');
    assert.deepEqual(f.cards().slice(0, 4).map(f.pose), [
      [0, 0, 0, 1], [0, 9, -2, .965], [0, 18, 1.5, .93], [0, 27, -1, .895],
    ]);
    assert.equal(f.cards().filter(c => !c.hidden).length, 4);
    assert.equal(f.previews.length, 6);
  } finally { f.close(); }
});

test('a next throw travels outward, swaps depth at the apex, then settles below the stack', () => {
  const f = fixture({ count: 4 });
  try {
    const outgoing = f.top();
    f.arrow('Next');
    assert.equal(f.counter(), '02 / 04');
    assert.equal(outgoing.dataset.state, 'fly');
    const highZ = Number(outgoing.style.zIndex);
    let maxX = 0, changedDepth = false;
    for (let i = 0; i < 100 && f.frames.size; i++) {
      f.advance();
      maxX = Math.max(maxX, f.pose(outgoing)[0]);
      if (Number(outgoing.style.zIndex) < highZ) changedDepth = true;
    }
    assert.ok(maxX > 256, 'outgoing card must clear its own width');
    assert.ok(changedDepth, 'outgoing card switches behind the others as it returns');
    f.settle();
    assert.deepEqual(f.pose(outgoing), [0, 27, -1, .895]);
    assert.deepEqual(f.pose(f.top()), [0, 0, 0, 1]);
  } finally { f.close(); }
});

test('rapid forward and reverse inputs advance immediately without a busy queue', () => {
  const f = fixture();
  try {
    for (let i = 0; i < 9; i++) f.arrow('Next');
    assert.equal(f.counter(), '10 / 24');
    for (let i = 0; i < 4; i++) f.arrow('Previous');
    assert.equal(f.counter(), '06 / 24');
    f.settle();
    assert.equal(f.cards().filter(c => !c.hidden).length, 4);
    assert.deepEqual(f.pose(f.top()), [0, 0, 0, 1]);
    assert.ok(f.cards().every(c => c.dataset.state === 'rest' || c.hidden));
  } finally { f.close(); }
});

test('drag follows finger and rotates around bottom; small deliberate drag springs home', () => {
  const f = fixture();
  try {
    const card = f.top();
    f.pointer(card, 'pointerdown', 120, 80, 0);
    f.pointer(card, 'pointermove', 100, 92, 100);
    f.advance();
    const [x, y, angle] = f.pose(card);
    assert.equal(x, -20);
    assert.equal(y, 12);
    assert.ok(angle < 0);
    assert.ok(f.pose(f.cards()[1])[1] < 9, 'underlying card rises during drag');
    f.pointer(card, 'pointerup', 100, 92, 200);
    f.settle();
    assert.equal(f.counter(), '01 / 24');
    assert.deepEqual(f.pose(card), [0, 0, 0, 1]);
  } finally { f.close(); }
});

test('short fast flick uses recent release velocity and either direction sends the top beneath the deck', () => {
  const f = fixture();
  try {
    for (const side of [1, -1]) {
      const card = f.top();
      f.pointer(card, 'pointerdown', 120, 80, 0);
      f.pointer(card, 'pointermove', 120 + side * 12, 80, 200);
      f.pointer(card, 'pointermove', 120 + side * 48, 80, 220);
      f.pointer(card, 'pointerup', 120 + side * 48, 80, 225);
      assert.equal(f.counter(), side === 1 ? '02 / 24' : '03 / 24');
      // Start the next gesture before the preceding throw finishes.
      f.advance();
    }
    f.settle();
  } finally { f.close(); }
});

test('vertical touch scroll and pointer cancel do not advance the deck', () => {
  const f = fixture();
  try {
    const card = f.top();
    f.pointer(card, 'pointerdown', 120, 100, 0);
    f.pointer(card, 'pointermove', 125, 180, 20);
    f.pointer(card, 'pointerup', 125, 180, 21);
    assert.equal(f.counter(), '01 / 24');
    f.pointer(card, 'pointerdown', 120, 100, 100);
    f.pointer(card, 'pointermove', 10, 102, 110);
    f.advance();
    f.pointer(card, 'pointercancel', 10, 102, 120);
    card.dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.ok(f.deck(), 'cancelled drag must not open the editor');
    f.settle();
    assert.equal(f.counter(), '01 / 24');
    assert.deepEqual(f.pose(card), [0, 0, 0, 1]);
  } finally { f.close(); }
});

test('reduced motion, category reset, keyboard arrows and teardown', () => {
  const f = fixture({ reduced: true });
  try {
    f.arrow('Next');
    assert.equal(f.counter(), '02 / 24');
    f.top().dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(f.counter(), '01 / 24');
    assert.equal(f.frames.size, 0);
    assert.equal(f.deck().dataset.busy, 'false');
    [...f.root.querySelectorAll('.studio-filters button')].find(b => b.textContent === 'Celebrations').click();
    assert.equal(f.counter(), '01 / 12');
    assert.equal(f.cards().length, 12);
  } finally { f.close(); }
  const moving = fixture();
  try {
    moving.arrow('Next');
    moving.root.remove();
    moving.advance();
    assert.equal(moving.frames.size, 0);
  } finally { moving.close(); }
});

test('previous card travels from the bottom to the top and a one-card deck cannot cycle', () => {
  const f = fixture({ count: 4 });
  try {
    const bottom = f.cards().at(-1);
    f.arrow('Previous');
    assert.equal(f.counter(), '04 / 04');
    assert.equal(f.top(), bottom);
    assert.equal(Number(bottom.style.zIndex), 0);
    let topAtApex = false;
    for (let i = 0; i < 100 && f.frames.size; i++) {
      f.advance();
      if (Number(bottom.style.zIndex) >= 1000) topAtApex = true;
    }
    assert.ok(topAtApex, 'the returning card switches in front at the apex');
    f.settle();
    assert.deepEqual(f.pose(f.top()), [0, 0, 0, 1]);
  } finally { f.close(); }

  const single = fixture({ count: 1 });
  try {
    single.arrow('Next'); single.arrow('Previous');
    assert.equal(single.counter(), '01 / 01');
    assert.equal(single.frames.size, 0);
  } finally { single.close(); }
});
