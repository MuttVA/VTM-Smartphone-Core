#!/usr/bin/env python3
"""
Export the Vampire folder of the Chronicle Library (vtm-chronicle-library) into
library/vampire/ as readable files, so Claude threads working on this repo can
read every power, merit, flaw, background, loresheet, clan, bloodline,
predator type and resonance the Storyteller imported.

Input: the module's updater data files (data/<pack>.json, {folders, documents}),
the same files the in-world updater imports, so the export matches the live
compendiums. Never touches packs/ (LevelDB), so it is safe while Foundry runs.

Usage:
  python3 -I tools/library-export/export_vampire.py <path to vtm-chronicle-library/data> [out dir] [--full]

Without --full (the default while the repo is public) the export holds names, folders,
levels, dots, costs, dice pools and book pages only: no description text and no data/.
With --full (only once the repo is private) each item gets its full text and data/ is copied.

Out (default library/vampire):
  README.md         how to read it, counts per pack
  index.json        one line per item: name, pack, type, folder path, key stats, source, file
  <pack>/....md     the items as Markdown, one file per top folder (big ones split by sub-folder)
  data/<pack>.json  the module's data file, untouched (Foundry documents, for scripts)
"""

import html
import json
import os
import re
import shutil
import sys
from collections import defaultdict
from html.parser import HTMLParser

PACKS = [
    ('vtm-disciplines', 'disciplines', 'Disciplines (Remastered)'),
    ('vtm-merits-flaws', 'merits-flaws', 'Merits, Flaws & Backgrounds'),
    ('vtm-clans', 'clans', 'Clans & Bloodlines'),
    ('vtm-blood', 'blood', 'Predator Types & Blood'),
]
FULL = [False]
SPLIT_OVER = 120  # a top folder with more items than this gets one file per sub-folder


class MD(HTMLParser):
    """Small HTML -> Markdown for the description fields (p, em, strong, h1-6, lists, tables, br)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.list = []
        self.row = None
        self.cell = None
        self.table = None

    def w(self, s):
        if self.cell is not None:
            self.cell.append(s)
        else:
            self.out.append(s)

    def handle_starttag(self, tag, attrs):
        if tag in ('p', 'div'):
            self.w('\n\n')
        elif re.fullmatch(r'h[1-6]', tag):
            self.w('\n\n' + '#' * min(6, int(tag[1]) + 2) + ' ')
        elif tag in ('strong', 'b'):
            self.w('**')
        elif tag in ('em', 'i'):
            self.w('*')
        elif tag == 'br':
            self.w('  \n')
        elif tag in ('ul', 'ol'):
            self.list.append([tag, 0])
            self.w('\n')
        elif tag == 'li':
            kind = self.list[-1] if self.list else ['ul', 0]
            kind[1] += 1
            self.w('\n' + '  ' * (len(self.list) - 1) + ('- ' if kind[0] == 'ul' else f'{kind[1]}. '))
        elif tag == 'table':
            self.table = []
        elif tag == 'tr':
            self.row = []
        elif tag in ('td', 'th'):
            self.cell = []
        elif tag == 'hr':
            self.w('\n\n---\n\n')

    def handle_endtag(self, tag):
        if tag in ('p', 'div') or re.fullmatch(r'h[1-6]', tag):
            self.w('\n\n')
        elif tag in ('strong', 'b'):
            self.w('**')
        elif tag in ('em', 'i'):
            self.w('*')
        elif tag in ('ul', 'ol'):
            if self.list:
                self.list.pop()
            self.w('\n\n')
        elif tag in ('td', 'th') and self.cell is not None:
            self.row.append(re.sub(r'\s+', ' ', ''.join(self.cell)).strip().replace('|', '\\|'))
            self.cell = None
        elif tag == 'tr' and self.row is not None:
            if self.table is not None:
                self.table.append(self.row)
            self.row = None
        elif tag == 'table' and self.table is not None:
            rows = [r for r in self.table if r]
            if rows:
                n = max(len(r) for r in rows)
                rows = [r + [''] * (n - len(r)) for r in rows]
                lines = ['| ' + ' | '.join(rows[0]) + ' |', '|' + '---|' * n]
                lines += ['| ' + ' | '.join(r) + ' |' for r in rows[1:]]
                self.out.append('\n\n' + '\n'.join(lines) + '\n\n')
            self.table = None

    def handle_data(self, data):
        self.w(data)

    def text(self):
        s = ''.join(self.out)
        s = re.sub(r'\*\*(\s*)\*\*', r'\1', s)
        s = re.sub(r'[ \t]+\n', lambda m: '  \n' if m.group(0).startswith('  ') else '\n', s)
        s = re.sub(r'\n{3,}', '\n\n', s)
        return s.strip()


def to_md(h):
    p = MD()
    p.feed(h or '')
    p.close()
    return p.text()


def slug(s):
    s = re.sub(r'[^\w\s-]', '', s.replace('&', 'and')).strip().lower()
    return re.sub(r'[\s_]+', '-', s) or 'misc'


def stats(doc):
    """The few system fields worth showing above the description, as (label, value) pairs."""
    s = doc.get('system', {})
    t = doc['type']
    out = []
    if t == 'power':
        out.append(('Discipline', s.get('discipline')))
        out.append(('Level', s.get('level')))
        if s.get('cost') not in (None, ''):
            out.append(('Rouse cost', s.get('cost')))
        pool = [v.get('path', '') for v in (s.get('dicepool') or {}).values() if isinstance(v, dict)]
        if pool:
            out.append(('Dice pool', ' + '.join(p.split('.')[-1].title() for p in pool if p)))
    elif t == 'feature':
        out.append(('Type', s.get('featuretype')))
        out.append(('Dots', s.get('points')))
    elif t == 'clan':
        if s.get('bane'):
            if not FULL[0]:
                out.append(('Bane', '(text in the full export)'))
            else:
                out.append(('Bane', to_md(s['bane']).replace('\n', ' ') if '<' in str(s['bane']) else s['bane']))
    elif t == 'predatorType':
        pool = [v.get('path', '') for v in (s.get('dicepool') or {}).values() if isinstance(v, dict)]
        if pool:
            out.append(('Hunting pool', ' + '.join(p.split('.')[-1].title() for p in pool if p)))
    elif t == 'resonance':
        if s.get('dyscrasia'):
            out.append(('Dyscrasia', s.get('dyscrasia')))
    src = s.get('source') or {}
    if src.get('book'):
        out.append(('Source', f"{src['book']}" + (f", p. {src['page']}" if src.get('page') else '')))
    return [(k, v) for k, v in out if v not in (None, '')]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    full = '--full' in sys.argv
    FULL[0] = full
    if not args:
        sys.exit(__doc__)
    src = args[0]
    out = args[1] if len(args) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'library', 'vampire')
    out = os.path.abspath(out)
    version = json.load(open(os.path.join(src, 'index.json'), encoding='utf-8')).get('version', '?')
    for pack, folder, _ in PACKS:
        shutil.rmtree(os.path.join(out, folder), ignore_errors=True)
    shutil.rmtree(os.path.join(out, 'data'), ignore_errors=True)
    if full:
        os.makedirs(os.path.join(out, 'data'), exist_ok=True)

    index = []
    counts = []
    files_written = []
    for pack, folder, label in PACKS:
        path = os.path.join(src, pack + '.json')
        if full:
            shutil.copyfile(path, os.path.join(out, 'data', pack + '.json'))
        d = json.load(open(path, encoding='utf-8'))
        fo = {f['_id']: f for f in d['folders']}

        def chain(fid):
            names = []
            while fid:
                names.append(fo[fid]['name'])
                fid = fo[fid].get('folder')
            return names[::-1]

        def fsort(fid):
            keys = []
            while fid:
                keys.append((fo[fid].get('sort', 0), fo[fid]['name']))
                fid = fo[fid].get('folder')
            return keys[::-1]

        docs = sorted(d['documents'], key=lambda x: (fsort(x.get('folder')), x.get('sort', 0), x['name']))
        tops = defaultdict(list)
        for doc in docs:
            p = chain(doc.get('folder')) or ['Unfiled']
            tops[p[0]].append((p, doc))

        for top, items in tops.items():
            groups = defaultdict(list)
            if len(items) > SPLIT_OVER:
                for p, doc in items:
                    groups[(top, p[1] if len(p) > 1 else '_general')].append((p, doc))
            else:
                groups[(top, None)] = items
            for (t, sub), group in groups.items():
                rel = os.path.join(folder, slug(t) + '.md') if sub is None else os.path.join(folder, slug(t), slug(sub) + '.md')
                title = f'{label}: {t}' + (f' › {sub}' if sub and sub != '_general' else '')
                lines = [f'# {title}', '', f'From the Chronicle Library {version}, pack `{pack}`. {len(group)} items.', '']
                last = None
                for p, doc in group:
                    sect = ' › '.join(p[1:] if sub is None else p[2:])
                    if sect and sect != last:
                        lines += [f'## {sect}', '']
                        last = sect
                    lines.append(f"### {doc['name']}")
                    lines.append('')
                    for k, v in stats(doc):
                        lines.append(f'- **{k}:** {v}')
                    lines.append(f"- **Folder:** {' › '.join(p)}")
                    lines.append(f"- **Id:** `{doc['_id']}` ({doc['type']})")
                    lines.append('')
                    body = to_md(doc.get('system', {}).get('description', '')) if full else ''
                    if body:
                        lines += [body, '']
                    s = doc.get('system', {})
                    index.append({
                        'name': doc['name'],
                        'pack': pack,
                        'id': doc['_id'],
                        'type': doc['type'],
                        'folder': ' › '.join(p),
                        **({'discipline': s.get('discipline'), 'level': s.get('level')} if doc['type'] == 'power' else {}),
                        **({'featuretype': s.get('featuretype'), 'points': s.get('points')} if doc['type'] == 'feature' else {}),
                        'source': ((s.get('source') or {}).get('book') or '') + (f", p. {s['source']['page']}" if (s.get('source') or {}).get('page') else ''),
                        'file': rel.replace(os.sep, '/'),
                    })
                dest = os.path.join(out, rel)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, 'w', encoding='utf-8', newline='\n') as fh:
                    fh.write('\n'.join(lines).rstrip() + '\n')
                files_written.append((rel.replace(os.sep, '/'), len(group)))
        counts.append((pack, label, len(d['documents']), folder))

    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in index) + '\n]\n')

    total = sum(c[2] for c in counts)
    readme = [
        '# Chronicle Library: Vampire',
        '',
        f'Everything in the **Vampire** folder of the Storyteller\'s Chronicle Library module',
        f'(`vtm-chronicle-library` {version}), exported as readable files: {total} items.',
        ('This is private sourcebook material imported from the Storyteller\'s own PDFs, for use in '
         'this chronicle only. Keep this repository private.') if full else
        ('**Stats-only edition:** names, folders, levels, dots, costs, dice pools and book pages, without '
         'the book text, because the repository is public. Once it is private, re-run the exporter with '
         '`--full` to add every item\'s full text and `data/`.'),
        '',
        '| Pack | What | Items | Folder |',
        '|---|---|---:|---|',
    ]
    readme += [f'| `{p}` | {l} | {n} | [{f}/]({f}/) |' for p, l, n, f in counts]
    readme += [
        '',
        '## How to use it',
        '',
        '- **Find an item:** search `index.json` (one line per item: name, pack, type, folder path,',
        '  discipline and level or merit dots, book and page, and the Markdown file it is in).',
        '  `grep -i \'"name": "Cloak of Shadows"\' library/vampire/index.json`',
        '- **Read it:** open the Markdown file named there. Each item is a `###` heading with its key',
        '  stats, its folder in the compendium, its Foundry id, then the full text.',
        '- **Scripts:** in the full export, `data/<pack>.json` is the module\'s own data file (Foundry',
        '  folders and documents, HTML descriptions), unchanged.',
        '- **Same names:** the Remastered Disciplines share names with official powers. In the game the',
        '  Forge ranks this library first, so these versions are the ones a sheet gets.',
        '',
        '## Refreshing',
        '',
        'This is a copy, not the live source. After a new library import, re-run:',
        '',
        '```',
        'python3 -I tools/library-export/export_vampire.py <vtm-chronicle-library>/data [--full]',
        '```',
        '',
        'The Forge does not read this folder: in Foundry it reads the installed compendiums directly.',
        '',
        '## Files',
        '',
    ]
    readme += [f'- [{f}]({f}) ({n})' for f, n in sorted(files_written)]
    with open(os.path.join(out, 'README.md'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(readme) + '\n')
    print(f'{total} items, {len(files_written)} Markdown files -> {out}')


if __name__ == '__main__':
    main()
