"""Verify the final PDF locally and optionally render pagination contact sheets."""
import json
import re
import sys
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw

manual = Path('docs/manuals')
document = manual / 'Onlibry_Complete_Admin_User_Manual.pdf'
metadata = json.loads((manual / 'source' / 'template-metadata.json').read_text(encoding='utf-8'))
with pymupdf.open(document) as pdf:
    outline = pdf.get_toc()
    links = [link for page in pdf for link in page.get_links()]
    internal = [link for link in links if link['kind'] in (pymupdf.LINK_GOTO, pymupdf.LINK_NAMED) and 0 <= link.get('page', -1) < len(pdf)]
    assert outline and internal
    assert any(link['kind'] == pymupdf.LINK_URI for link in links)
    assert all(591 < page.rect.width < 600 and 837 < page.rect.height < 847 for page in pdf)
    text = '\n'.join(page.get_text() for page in pdf)
    for pattern in [r'^ONLIBRY\s+/\s+ADMIN HANDBOOK\s*$', r'^v1\.0\s+·\s+9 December 2026\s*$', r'^\d+ / \d+\s*$']:
        text = re.sub(pattern, '', text, flags=re.M)
    blocks = re.findall(r'JSON BEGIN ([a-z0-9-]+)\s*(.*?)\s*JSON END \1', text, flags=re.S)
    assert len(blocks) == len(metadata['results'])
    for name, content in blocks:
        expected = json.loads((manual / 'examples' / (name + '.json')).read_text(encoding='utf-8'))
        assert json.loads(content) == expected, name
    assert not re.search(r'-----BEGIN (?:RSA|OPENSSH|EC) PRIVATE KEY|sk_live_[A-Za-z0-9]+|AIza[A-Za-z0-9_-]{24,}', text)
    blank = [index + 1 for index, page in enumerate(pdf) if len(page.get_text().strip()) < 95 and not page.get_images()]
    assert not blank, blank
    wide = []
    for page in pdf:
        for block in page.get_text('dict')['blocks']:
            for line in block.get('lines', []):
                if line['bbox'][2] > page.rect.width - 27:
                    wide.append(page.number + 1)
    assert not wide, sorted(set(wide))
    report = {'version': '1.0', 'pages': len(pdf), 'bytes': document.stat().st_size, 'outline_entries': len(outline),
              'clickable_links': len(links), 'json_copied_and_validated': len(blocks), 'blank_pages': blank, 'out_of_margin_text_lines': len(wide)}
    (manual / 'pdf-verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))
    if len(sys.argv) > 1:
        evidence = Path(sys.argv[1])
        evidence.mkdir(parents=True, exist_ok=True)
        for start in range(0, len(pdf), 30):
            sheet = Image.new('RGB', (1050, 6 * 275), '#dbe8f6')
            draw = ImageDraw.Draw(sheet)
            for k, page_number in enumerate(range(start, min(start + 30, len(pdf)))):
                pix = pdf[page_number].get_pixmap(matrix=pymupdf.Matrix(.29, .29), alpha=False)
                image = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
                x, y = k % 5 * 210 + 19, k // 5 * 275 + 8
                sheet.paste(image, (x, y))
                draw.text((x, y + pix.height + 2), f'Page {page_number + 1}', fill='#142a43')
            sheet.save(evidence / f'manual-pages-{start + 1:03}.png')
        wanted = {0, 1}
        for depth, title, number in outline:
            if depth == 1 and any(x in title for x in ['FileCollectionsX', 'TemplateStudioX', 'Complete JSON examples', 'Template properties']):
                wanted.add(number - 1)
        for index in wanted:
            pdf[index].get_pixmap(matrix=pymupdf.Matrix(1.3, 1.3), alpha=False).save(evidence / f'manual-focus-{index + 1:03}.png')
