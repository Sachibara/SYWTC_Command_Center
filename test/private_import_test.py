import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('private_import', Path(__file__).parents[1] / 'scripts/import_private_playbook.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class PrivateImportTest(unittest.TestCase):
    def test_only_selected_sections_are_imported_as_drafts(self):
        with tempfile.TemporaryDirectory() as folder:
            source, database = Path(folder) / 'example.docx', Path(folder) / 'private.sqlite'
            xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            for text in ['I. Example procedure', 'Review the example each month.', 'II. Excluded material', 'This must remain excluded.']:
                xml += '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'
            xml += '</w:body></w:document>'
            with zipfile.ZipFile(source, 'w') as archive:
                archive.writestr('word/document.xml', xml)
            def run():
                return module.import_drafts(source, database, 'Synthetic example', 'Draft v1', ['I. Example procedure'])
            self.assertEqual(run(), 1)
            with sqlite3.connect(database) as connection:
                row = json.loads(connection.execute('SELECT payload FROM knowledge').fetchone()[0])
                self.assertFalse(row['approved'])
                self.assertNotIn('excluded', row['content'])
                row['approved'] = True
                connection.execute('UPDATE knowledge SET payload=?', (json.dumps(row),))
            run()
            with sqlite3.connect(database) as connection:
                rows = connection.execute('SELECT payload FROM knowledge').fetchall()
                self.assertEqual(len(rows), 1)
                self.assertFalse(json.loads(rows[0][0])['approved'])
            with self.assertRaises(ValueError):
                module.import_drafts(source, database, 'Example', 'Draft', ['Missing heading'])

if __name__ == '__main__':
    unittest.main()
