"""Prepare private, reviewable SOP sources from a Word masterfile."""
import argparse
import hashlib
import json
import os
import re
import sqlite3
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


def records(path):
    ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    with zipfile.ZipFile(path) as archive:
        root = ET.fromstring(archive.read('word/document.xml'))
    lines = []
    for p in root.findall('.//w:p', ns):
        line = ''.join(t.text or '' for t in p.findall('.//w:t', ns)).strip()
        if line:
            lines.append(line)
    index = [i for i, x in enumerate(lines) if x.startswith('VII. ')]
    if not index:
        raise ValueError('Section VII missing')
    output = {}
    def add(section, content, questions=''):
        output[section] = dict(document=path.stem, version='October 2025 draft', section=section,
                               content=content, questions=questions, approved=False)
    # Capture the index outline as well as the body. Some entries appear only in the outline.
    for start in index:
        group = parent = ''
        for raw in lines[start + 1:]:
            if re.match(r'^VIII\. ', raw):
                break
            if raw.isupper():
                group, parent = raw, ''
                continue
            if not group or raw.startswith('('):
                continue
            name = raw.lstrip('●○ ').strip()
            if raw.startswith('●'):
                parent = name
            prefix = f'VII. {group} / '
            label = prefix + (parent + ' / ' if raw.startswith('○') and parent else '') + name
            if any(k.startswith(prefix) and k.endswith('/ ' + name) for k in output):
                continue
            add(label, f'The masterfile lists {name} under {group}. This entry identifies the topic. The detailed procedure requires its source playbook.',
                f'Where is {name} listed?')
    start = index[-1]
    end = next(i for i in range(start+1,len(lines)) if lines[i].startswith('VIII. '))
    add(lines[start], '\n'.join(lines[start+1:end]), 'What does the playbook index cover?')
    headings = [i for i,x in enumerate(lines) if re.match(r'^V\. ', x)]
    start = headings[-1]
    end = next(i for i in range(start+1,len(lines)) if lines[i].startswith('VI. '))
    add(lines[start], '\n'.join(lines[start+1:end]), 'What does the AI integration roadmap cover?')
    return list(output.values())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('database', type=Path)
    parser.add_argument('bundle', type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    rows = records(args.source)
    with sqlite3.connect(args.database) as db:
        db.execute('CREATE TABLE IF NOT EXISTS knowledge (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        for row in rows:
            key = 'private-' + hashlib.sha256((row['document']+'\0'+row['section']).encode()).hexdigest()
            payload = dict(row, questions=row['questions'].splitlines())
            db.execute('INSERT OR IGNORE INTO knowledge VALUES (?,?)',(key,json.dumps(payload)))
    args.bundle.write_text(json.dumps(rows,ensure_ascii=False,indent=2))
    print(f'Prepared {len(rows)} private draft entries.')
