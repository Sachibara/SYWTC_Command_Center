"""Import explicitly selected DOCX sections into a local draft knowledge database.

Uses only the Python standard library. Never uploads text or approves sources.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import zipfile
import xml.etree.ElementTree as ET


def extract_sections(filename):
    with zipfile.ZipFile(filename) as archive:
        info = archive.getinfo('word/document.xml')
        if info.file_size > 10_000_000:
            raise ValueError('Document exceeds the local import limit')
        root = ET.fromstring(archive.read(info))
    ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    sections = {}
    heading = None
    for paragraph in root.findall('.//w:body/w:p', ns):
        text = ''.join(paragraph.itertext()).strip()
        if not text:
            continue
        if re.match(r'^[IVXLCDM]+\.\s+\S', text):
            heading = text
            if heading in sections:
                raise ValueError('Duplicate section heading; split the source before importing')
            sections[heading] = []
        elif heading:
            sections[heading].append(text)
    return {heading: '\n\n'.join(parts) for heading, parts in sections.items()}


def import_drafts(source, database, document, version, allowed):
    sections = extract_sections(source)
    if not allowed or any(heading not in sections for heading in allowed):
        raise ValueError('Provide exact section headings present in the document')
    selected = [(heading, sections[heading]) for heading in dict.fromkeys(allowed)]
    if not document.strip() or len(document) > 200 or not version.strip() or len(version) > 80:
        raise ValueError('Document title and version are required and must fit source limits')
    if any(not content or len(content) > 20000 or len(heading) > 200 for heading, content in selected):
        raise ValueError('Selected sections must contain between 1 and 20,000 characters')
    database = Path(database).resolve()
    database.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.umask(0o077)
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE IF NOT EXISTS knowledge (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        for heading, content in selected:
            key = 'private-' + hashlib.sha256((document + '\0' + heading).encode()).hexdigest()
            record = {
                'document': document, 'section': heading, 'content': content,
                'version': version, 'questions': [], 'approved': False,
                'approved_by': '', 'updated_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
            connection.execute('INSERT INTO knowledge VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', (key, json.dumps(record)))
    os.chmod(database, 0o600)
    return len(selected)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source')
    parser.add_argument('--database', required=True)
    parser.add_argument('--document', required=True)
    parser.add_argument('--version', required=True)
    parser.add_argument('--section', action='append', required=True)
    args = parser.parse_args()
    count = import_drafts(args.source, args.database, args.document, args.version, args.section)
    print(f'Imported {count} draft sections locally. No uploads or approvals performed.')
