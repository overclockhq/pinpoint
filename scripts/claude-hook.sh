#!/bin/sh
# Claude Code hook entry point; see claude-hook.py.
exec python3 "$(dirname "$0")/claude-hook.py"
