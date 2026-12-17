// Builds stable selectors for an element and finds the element again later.
// Priority: data-testid > id > aria-label + role > short CSS path.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PinpointSelector = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa'];
  const TEXT_LIMIT = 300;

  const IMPLICIT_ROLES = {
    a: (el) => (el.hasAttribute('href') ? 'link' : ''),
    button: () => 'button',
    nav: () => 'navigation',
    main: () => 'main',
    header: () => 'banner',
    footer: () => 'contentinfo',
    aside: () => 'complementary',
    form: () => 'form',
    img: () => 'img',
    select: () => 'combobox',
    textarea: () => 'textbox',
    ul: () => 'list',
    ol: () => 'list',
    li: () => 'listitem',
    table: () => 'table',
    dialog: () => 'dialog',
    h1: () => 'heading',
    h2: () => 'heading',
    h3: () => 'heading',
    h4: () => 'heading',
    h5: () => 'heading',
    h6: () => 'heading',
    input: (el) => {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'button' || t === 'submit' || t === 'reset') return 'button';
      return 'textbox';
    },
  };

  function esc(s) {
    if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(s);
    return String(s).replace(/(^-?\d)|[^a-zA-Z0-9_-]/g, (ch, lead) =>
      lead ? '\\3' + lead.slice(-1) + ' ' : '\\' + ch
    );
  }

  function attrValue(s) {
    return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }

  function isUnique(doc, sel, el) {
    try {
      const found = doc.querySelectorAll(sel);
      return found.length === 1 && (!el || found[0] === el);
    } catch (e) {
      return false;
    }
  }

  // Generated ids (React useId ":r3:", long hex/digit runs, UUIDs) change
  // between renders, so they are not used.
  function looksGenerated(id) {
    return (
      /^:.*:$/.test(id) ||
      /\d{4,}/.test(id) ||
      /[0-9a-f]{8}-[0-9a-f]{4}/i.test(id) ||
      /^(ember|ext-gen|yui_|react-|radix-|headlessui-|mui-)/i.test(id)
    );
  }

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.trim().split(/\s+/)[0];
    const f = IMPLICIT_ROLES[el.tagName.toLowerCase()];
    return f ? f(el) : '';
  }

  function visibleText(el) {
    if (!el) return '';
    let t = '';
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      t = el.getAttribute('placeholder') || el.getAttribute('aria-label') || el.value || '';
    } else {
      t = typeof el.innerText === 'string' ? el.innerText : el.textContent || '';
    }
    return String(t).replace(/\s+/g, ' ').trim().slice(0, TEXT_LIMIT);
  }

  function segment(el) {
    const tag = el.tagName.toLowerCase();
    const parent = el.parentElement;
    if (!parent) return tag;
    let same = 0;
    let index = 0;
    for (const child of parent.children) {
      if (child.tagName === el.tagName) {
        same++;
        if (child === el) index = same;
      }
    }
    return same > 1 ? tag + ':nth-of-type(' + index + ')' : tag;
  }

  // A stable anchor for a CSS path: an ancestor reachable by test id or id.
  function anchorFor(doc, el) {
    for (const a of TEST_ATTRS) {
      const v = el.getAttribute(a);
      if (v) {
        const sel = '[' + a + '=' + attrValue(v) + ']';
        if (isUnique(doc, sel, el)) return sel;
      }
    }
    if (el.id && !looksGenerated(el.id)) {
      const sel = '#' + esc(el.id);
      if (isUnique(doc, sel, el)) return sel;
    }
    return '';
  }

  function cssPath(doc, el) {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur !== el) {
        const anchor = anchorFor(doc, cur);
        if (anchor) {
          const sel = anchor + ' > ' + parts.join(' > ');
          if (isUnique(doc, sel, el)) return sel;
        }
      }
      if (cur.tagName === 'HTML') {
        parts.unshift('html');
        break;
      }
      parts.unshift(segment(cur));
      const sel = parts.join(' > ');
      if (parts.length >= 2 && isUnique(doc, sel, el)) return sel;
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  // Returns { selector, kind, tag, role }. kind is one of
  // testid | id | aria | css.
  function buildSelector(el, doc) {
    doc = doc || el.ownerDocument;
    const tag = el.tagName.toLowerCase();
    const role = roleOf(el);
    for (const a of TEST_ATTRS) {
      const v = el.getAttribute(a);
      if (v) {
        const sel = '[' + a + '=' + attrValue(v) + ']';
        if (isUnique(doc, sel, el)) return { selector: sel, kind: 'testid', tag, role };
      }
    }
    if (el.id && !looksGenerated(el.id)) {
      const sel = '#' + esc(el.id);
      if (isUnique(doc, sel, el)) return { selector: sel, kind: 'id', tag, role };
    }
    const label = el.getAttribute('aria-label');
    if (label) {
      const explicitRole = el.getAttribute('role');
      const sel = explicitRole
        ? '[role=' + attrValue(explicitRole) + '][aria-label=' + attrValue(label) + ']'
        : tag + '[aria-label=' + attrValue(label) + ']';
      if (isUnique(doc, sel, el)) return { selector: sel, kind: 'aria', tag, role };
    }
    return { selector: cssPath(doc, el), kind: 'css', tag, role };
  }

  function words(s) {
    return new Set(
      String(s || '')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
    );
  }

  // Jaccard similarity of word sets, 1 for two empty strings.
  function textSimilarity(a, b) {
    const wa = words(a);
    const wb = words(b);
    if (!wa.size && !wb.size) return 1;
    let inter = 0;
    for (const w of wa) if (wb.has(w)) inter++;
    return inter / (wa.size + wb.size - inter);
  }

  function isPinpointNode(el) {
    return !!(el.closest && el.closest('pinpoint-root, pinpoint-pin, #pinpoint-comments'));
  }

  // Find the element a comment was pinned to. Returns { el, how } or null
  // when the element is gone (the caller shows the pin as detached).
  //   how: 'selector'  the saved selector matched and the text still fits
  //        'text'      the selector failed or now points at other text, and
  //                    exactly one element of the same tag has the saved text
  function resolve(comment, doc) {
    const saved = comment.elementText || '';
    let candidate = null;
    if (comment.selector) {
      try {
        candidate = doc.querySelector(comment.selector);
      } catch (e) {
        candidate = null;
      }
      if (candidate && isPinpointNode(candidate)) candidate = null;
    }
    if (candidate) {
      const stable = comment.selectorKind && comment.selectorKind !== 'css';
      if (stable || !saved || textSimilarity(visibleText(candidate), saved) >= 0.5) {
        return { el: candidate, how: 'selector' };
      }
    }
    if (saved && comment.tag) {
      const matches = [];
      for (const el of doc.querySelectorAll(comment.tag)) {
        if (isPinpointNode(el)) continue;
        if (visibleText(el) === saved) matches.push(el);
      }
      if (matches.length === 1) return { el: matches[0], how: 'text' };
      if (matches.length > 1 && comment.rect && matches[0].getBoundingClientRect) {
        // Closest to where the element used to be, in document coordinates.
        const want = comment.rect;
        let best = null;
        let bestD = Infinity;
        for (const el of matches) {
          const r = el.getBoundingClientRect();
          const view = doc.defaultView || { scrollX: 0, scrollY: 0 };
          const d =
            Math.abs(r.left + view.scrollX - (want.docX || 0)) + Math.abs(r.top + view.scrollY - (want.docY || 0));
          if (d < bestD) {
            bestD = d;
            best = el;
          }
        }
        if (best) return { el: best, how: 'text' };
      }
    }
    return null;
  }

  // Picks the most specific element at viewport point (x, y): the smallest
  // visible element whose box contains the point. Besides the browser's hit
  // test it searches the hits' descendants, which finds labels drawn with
  // pointer-events: none and content under a transparent overlay (common in
  // diagram and canvas UIs, where the top hit is a large pan/zoom layer).
  //   skip(el) -> true for elements that must never be picked (pinpoint's own).
  const STROKE_TAGS = { line: 1, path: 1, polyline: 1, polygon: 1 };
  const STROKE_SLOP = 5;

  // True when the point is within STROKE_SLOP px of an SVG shape's stroke.
  // Connector lines and arrows are thin, and a straight one has a zero-size
  // bounding box, so they can only be hit this way.
  function nearStroke(el, x, y, view) {
    if (!STROKE_TAGS[el.tagName.toLowerCase()] || typeof el.isPointInStroke !== 'function') return false;
    const s = view && view.getComputedStyle ? view.getComputedStyle(el) : null;
    if (s && (s.stroke === 'none' || s.visibility === 'hidden' || s.display === 'none')) return false;
    const ctm = el.getScreenCTM && el.getScreenCTM();
    if (!ctm) return false;
    const inv = ctm.inverse();
    for (let r = 0; r <= STROKE_SLOP; r += STROKE_SLOP / 2) {
      const steps = r === 0 ? 1 : 8;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const px = x + r * Math.cos(a);
        const py = y + r * Math.sin(a);
        const pt = { x: inv.a * px + inv.c * py + inv.e, y: inv.b * px + inv.d * py + inv.f };
        try {
          if (el.isPointInStroke(pt)) return true;
        } catch (e) {
          return false;
        }
      }
    }
    return false;
  }

  function pickAt(doc, x, y, skip, budget) {
    const view = doc.defaultView;
    const html = doc.documentElement;
    const hits = (doc.elementsFromPoint(x, y) || []).filter((e) => !skip(e) && e !== html && e !== doc.body);
    if (!hits.length) return null;
    const boxArea = (e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? r.width * r.height : 0;
    };
    // A shape whose stroke is under the cursor counts as tiny, so a line wins
    // over the box it crosses. Outside its stroke, an unfilled line or path
    // is never picked just because its bounding box contains the point.
    const areaAt = (e) => {
      if (STROKE_TAGS[e.tagName.toLowerCase()]) {
        if (nearStroke(e, x, y, view)) return 1;
        const s = view && view.getComputedStyle ? view.getComputedStyle(e) : null;
        if (s && s.fill === 'none') return 0;
      }
      return boxArea(e);
    };
    const shown = (e) => {
      const s = view && view.getComputedStyle ? view.getComputedStyle(e) : null;
      return !s || (s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0');
    };
    // A descendant found by geometry only counts if no scrolling or clipping
    // ancestor between it and the hit cuts the point off.
    const unclipped = (e, top) => {
      for (let a = e.parentElement; a && a !== top; a = a.parentElement) {
        const s = view && view.getComputedStyle ? view.getComputedStyle(a) : null;
        if (s && s.overflow && s.overflow !== 'visible' && !boxArea(a)) return false;
      }
      return true;
    };
    let best = null;
    let bestArea = Infinity;
    const seen = new Set();
    for (const h of hits) {
      seen.add(h);
      const a = areaAt(h);
      if (a && a < bestArea && shown(h)) {
        best = h;
        bestArea = a;
      }
    }
    let left = budget || 4000;
    const bySize = hits.slice().sort((p, q) => (boxArea(p) || Infinity) - (boxArea(q) || Infinity));
    for (const h of bySize) {
      for (const d of h.querySelectorAll('*')) {
        if (left-- <= 0) break;
        if (seen.has(d)) continue;
        seen.add(d);
        if (skip(d)) continue;
        const a = areaAt(d);
        if (a && a < bestArea && shown(d) && unclipped(d, h)) {
          best = d;
          bestArea = a;
        }
      }
      if (left <= 0) break;
    }
    return best;
  }

  return { buildSelector, resolve, visibleText, textSimilarity, roleOf, looksGenerated, cssPath, pickAt };
});
