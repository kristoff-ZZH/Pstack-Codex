#!/usr/bin/env python3
"""Check marketplace prompts and the imported original baseline in this checkout."""
import json
from pathlib import Path
import subprocess
import sys


# Codex truncates the complete plugin SKILL.md, including its frontmatter.
MAX_SKILL_PROMPT_BYTES = 8_000


def check_skill_sizes(root):
    entries = sorted((root / 'skills').rglob('SKILL.md'))
    if not entries:
        raise ValueError('No marketplace skills found under skills/')
    oversized = []
    for entry in entries:
        size = entry.stat().st_size
        if size > MAX_SKILL_PROMPT_BYTES:
            oversized.append(f'{entry.relative_to(root).as_posix()}: {size} bytes')
    if oversized:
        raise ValueError(
            f'Codex truncates skill prompts above {MAX_SKILL_PROMPT_BYTES} bytes. '
            'Move details into linked references:\n' + '\n'.join(oversized)
        )


def git(root, *args):
    return subprocess.check_output(
        ['git', '-C', str(root), *args], text=True, stderr=subprocess.PIPE
    ).strip()


def check(root):
    check_skill_sizes(root)
    pin = json.loads((root / 'UPSTREAM.json').read_text())
    if (pin['repository'], pin['path']) != ('https://github.com/cursor/plugins', 'pstack'):
        raise ValueError('The source must remain original cursor/plugins/pstack')
    snapshot = pin['snapshot_commit']
    if git(root, 'rev-parse', snapshot + '^{commit}') != snapshot:
        raise ValueError('snapshot_commit must be a full commit SHA')
    if git(root, 'rev-parse', snapshot + '^{tree}') != pin['snapshot_tree']:
        raise ValueError('Imported snapshot tree differs from the recorded tree')
    message = git(root, 'show', '-s', '--format=%B', snapshot)
    if 'Original-Commit: ' + pin['commit'] not in message.splitlines():
        raise ValueError('Imported snapshot does not identify the pinned original commit')
    if 'Original-Path: pstack' not in message.splitlines():
        raise ValueError('Imported snapshot must identify the pstack subtree')
    manifest = json.loads(git(root, 'show', snapshot + ':.cursor-plugin/plugin.json'))
    if manifest['version'] != pin['version']:
        raise ValueError('Original package version differs from the source pin')
    git(root, 'merge-base', '--is-ancestor', snapshot, 'HEAD')
    local = json.loads((root / 'plugin.json').read_text())
    if local['version'] != pin['local_version']:
        raise ValueError('Local plugin version differs from the source pin')
    return snapshot


if __name__ == '__main__':
    try:
        print('Integrated original snapshot verified:', check(Path(__file__).resolve().parents[1]))
        print(f'All marketplace skill prompts fit within {MAX_SKILL_PROMPT_BYTES} bytes.')
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        print('Upstream check failed:', error, file=sys.stderr)
        sys.exit(1)
