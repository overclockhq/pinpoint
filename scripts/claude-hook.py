"""Claude Code hook (SessionStart / UserPromptSubmit) for pinpoint.

Prints a short list of open pinpoint comments so the Claude session knows
about them. Prints nothing when there are none or the server is down.
Reads only from 127.0.0.1.
"""
import json
import os
import urllib.request

here = os.path.dirname(os.path.abspath(__file__))
try:
    with open(os.path.join(here, '..', 'extension', 'config.json')) as f:
        port = int(json.load(f)['port'])
except Exception:
    port = 7341
base = 'http://127.0.0.1:%d' % port
try:
    with urllib.request.urlopen(base + '/comments?status=open,working&lite=1', timeout=1) as r:
        items = json.load(r)
except Exception:
    raise SystemExit(0)
if not isinstance(items, list) or not items:
    raise SystemExit(0)

print('pinpoint: %d open comment(s) on page elements (server %s).' % (len(items), base))
for c in items[:20]:
    line = '- %s [%s] %s <%s> "%s": %s' % (
        c.get('id'), c.get('status'), c.get('url', ''), c.get('tag', '?'),
        (c.get('elementText') or '')[:60], (c.get('text') or '')[:200])
    replies = c.get('replies') or []
    if replies:
        line += '  (last reply by %s: %s)' % (replies[-1].get('author'), (replies[-1].get('text') or '')[:80])
    print(line)
if len(items) > 20:
    print('... and %d more' % (len(items) - 20))
print('Handle them when relevant: set working, make the change, reply with what changed, set done.')
print("  curl -s -X PATCH %s/comments/<id> -H 'Content-Type: application/json' -d '{\"status\":\"working\"}'" % base)
print("  curl -s -X PATCH %s/comments/<id> -H 'Content-Type: application/json' "
      "-d '{\"reply\":{\"text\":\"...\",\"author\":\"claude\"},\"status\":\"done\"}'" % base)
print('  In Chrome: window.__pinpoint.list(), reply(id, text), setStatus(id, s). Full API: %s' %
      os.path.normpath(os.path.join(here, '..', 'docs', 'agent-api.md')))
