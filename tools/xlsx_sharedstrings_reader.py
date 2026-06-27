# Excel内のふりがなを除いて sharedStrings を読む簡易変換スクリプトです。
# 必要に応じて調整してください。外部ライブラリ不要。
from pathlib import Path
import zipfile, xml.etree.ElementTree as ET, json, re
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

def si_text(si):
    out=[]
    for child in si:
        if child.tag == NS+'t': out.append(child.text or '')
        elif child.tag == NS+'r':
            t=child.find(NS+'t')
            if t is not None: out.append(t.text or '')
    return ''.join(out)

def read_xlsx(path):
    with zipfile.ZipFile(path) as z:
        shared=[si_text(si) for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall(NS+'si')]
        sheet=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
        cells={}
        for c in sheet.findall('.//'+NS+'c'):
            ref=c.attrib.get('r'); typ=c.attrib.get('t'); v=c.find(NS+'v')
            if ref and typ=='s' and v is not None: cells[ref]=shared[int(v.text)]
            elif ref and v is not None: cells[ref]=v.text
        return cells

if __name__ == '__main__':
    import sys
    cells = read_xlsx(Path(sys.argv[1]))
    print(json.dumps(cells, ensure_ascii=False, indent=2))
