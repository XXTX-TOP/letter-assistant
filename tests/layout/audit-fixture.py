"""A tiny synthetic document with no third party files or business data."""
import base64
from io import BytesIO
import json
import struct
import zlib


def pixel(channel):
    def block(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    header = struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + block(b'IHDR', header)
            + block(b'IDAT', zlib.compress(bytes([0, channel, 36, 51]))) + block(b'IEND', b''))
from zipfile import ZipFile, ZIP_DEFLATED

w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
a = 'http://schemas.openxmlformats.org/drawingml/2006/main'
pr = 'http://schemas.openxmlformats.org/package/2006/relationships'
ct = 'http://schemas.openxmlformats.org/package/2006/content-types'


def make(mode):
    def rel(key, kind, path, option=''):
        return f'<Relationship Id="{key}" Type="{r}/{kind}" Target="{path}" {option}/>'

    def relations(*links):
        return f'<Relationships xmlns="{pr}">' + ''.join(links) + '</Relationships>'

    b = BytesIO()
    with ZipFile(b, 'w', compression=ZIP_DEFLATED) as z:
        put = z.writestr
        put('[Content_Types].xml', f'<Types xmlns="{ct}">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="bin" ContentType="application/octet-stream"/>'
            '<Default Extension="ttf" ContentType="font/ttf"/>'
            '<Default Extension="jpg" ContentType="image/jpeg"/>'
            '<Default Extension="png" ContentType="image/png"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '</Types>')
        put('_rels/.rels', relations(rel('m', 'officeDocument', '/word/document.xml')))
        links = [rel('f', 'footer', './footer-3.xml'), rel('face', 'fontTable', 'fontTable.xml'),
                 rel('sheet','styles','styles.xml'), rel('settings','settings','settings.xml'), rel('photo','image','media/mock.jpg')]
        marks = ''
        if mode == 'review':
            links.extend([rel('privateID', 'hyperlink', 'https://example.invalid/personal-url', 'TargetMode="External"'),
                          rel('ac', 'comments', 'comments.xml')])
            put('word/comments.xml', f'<w:comments xmlns:w="{w}"><w:comment w:id="0" w:author="private-author">'
                '<w:p><w:r><w:t>private-note</w:t></w:r></w:p></w:comment></w:comments>')
            marks = '<w:p><w:ins w:id="1"><w:r><w:t>private-choice</w:t></w:r></w:ins>' \
                    '<w:r><w:rPr><w:webHidden/><w:vanish w:val="0"/></w:rPr><w:commentReference w:id="0"/></w:r>' \
                    '<w:r><w:object><o:OLEObject/></w:object></w:r></w:p>'
            put('word/embeddings/attachment.bin', b'opaque')
        if mode == 'partial':
            marks = '<w:p><w:r><w:drawing><a:blip r:link="missing"/></w:drawing></w:r></w:p>'
        if mode == 'legacy':
            marks = ('<w:p><w:r><w:pict>'
                     '<v:shape style="position:absolute; visibility: hidden ;width:72pt;height:36pt">'
                     '<v:imagedata r:id="photo" o:title="private-title"/></v:shape>'
                     '<v:shape style="width:0.25pt;height:0.0cm"><v:imagedata o:relid="photo"/></v:shape>'
                     '<v:shape style="margin-left:0pt;width:0.5pt;height:1pt"><v:imagedata o:title=""/></v:shape>'
                     '</w:pict></w:r></w:p>')
        if mode == 'compat':
            marks = ('<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wp">'
                     '<w:drawing><wp:inline><wp:extent cx="0" cy="20"/><wp:docPr hidden="1"/>'
                     '<a:blip r:embed="photo"/></wp:inline></w:drawing></mc:Choice>'
                     '<mc:Fallback><w:pict><v:shape style="DISPLAY: none"><v:imagedata r:id="photo"/>'
                     '</v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>')
        if mode == 'unknown':
            marks = ('<w:p><w:r><w:pict><v:shape><v:imagedata src="https://example.invalid/private-image"/>'
                     '</v:shape></w:pict></w:r></w:p>')
        if mode == 'conflict':
            marks = ('<w:p><mc:AlternateContent><mc:Choice Requires="w14">'
                     '<w14:conflictIns w:id="7" w:author="private-author"><w:r><w:t>private-edit</w:t></w:r></w14:conflictIns>'
                     '</mc:Choice><mc:Fallback><w:ins w:id="7"><w:r><w:t>private-edit</w:t></w:r></w:ins></mc:Fallback>'
                     '</mc:AlternateContent><w14:conflictDel w:id="8" w:author="private-author">'
                     '<w:r><w:delText>private-old</w:delText></w:r></w14:conflictDel></w:p>')
        drawing = '<w:p><w:r><w:drawing><a:blip r:embed="photo"/></w:drawing></w:r></w:p>'
        if mode.startswith('pair'):
            def picture(key):
                return ('<w:r><w:drawing><wp:inline><wp:extent cx="360000" cy="400000"/>'
                        '<wp:docPr descr="函件插图"/><a:blip r:embed="' + key + '"/></wp:inline></w:drawing></w:r>')
            prefix = 'private-old-' if mode == 'pair-before' else 'private-relink-'
            for suffix, value in (('a', 0), ('b', 255)):
                name = prefix + suffix
                links.append(rel(name, 'image', 'media/' + name + '.png'))
                put('word/media/' + name + '.png', pixel(value))
            order = 'ba' if mode == 'pair-swap' else 'ab'
            caption = '图1 private-' + ('modified' if mode == 'pair-swap' else 'caption')
            drawing = ('<w:p>' + ''.join(picture(prefix + k) for k in order)
                       + '</w:p><w:p><w:r><w:t>' + caption + '</w:t></w:r></w:p>')
        put('word/_rels/document.xml.rels', relations(*links))
        put('word/_rels/fontTable.xml.rels', relations(rel('file', 'font', 'fonts/test.ttf')))
        put('word/fontTable.xml', f'<w:fonts xmlns:w="{w}" xmlns:r="{r}"><w:font w:name="private-font">'
            '<w:embedRegular r:id="file"/></w:font></w:fonts>')
        put('word/fonts/test.ttf', b'font placeholder' * 100)
        put('word/media/mock.jpg', b'media placeholder')
        put('word/footer-3.xml', f'<w:ftr xmlns:w="{w}"><w:p><w:fldSimple w:instr=" PAGE "/></w:p></w:ftr>')
        put('word/styles.xml', f'<w:styles xmlns:w="{w}"><w:style w:type="paragraph" w:default="1" w:styleId="private-style">'
            '<w:pPr><w:ind w:firstLineChars="200"/></w:pPr><w:rPr><w:rFonts w:eastAsia="private-font"/></w:rPr>'
            '</w:style></w:styles>')
        put('word/settings.xml', '<!DOCTYPE bogus><bad/>' if mode == 'partial' else
            f'<w:settings xmlns:w="{w}"><w:trackRevisions/></w:settings>')
        text = '<w:p><w:r><w:t>private-body</w:t></w:r></w:p>' * 18
        if mode.startswith('pair'):
            checked, blank = ('F0A3', 'F0FE') if mode == 'pair-urgent' else ('F0FE', 'F0A3')
            if mode == 'pair-same':
                checked = checked.lower()
            text = (f'<w:p><w:r><w:sym w:font="private-face" w:char="{checked}"/><w:t>普通</w:t>'
                    f'<w:sym w:font="private-face" w:char="{blank}"/><w:t>加急</w:t></w:r></w:p>'
                    + text.split('</w:p>', 1)[1])
            if mode == 'pair-format':
                text = text.replace('<w:p><w:r><w:t>private-body', '<w:p><w:pPr><w:ind w:firstLineChars="0"/></w:pPr>'
                                    '<w:r><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr><w:t>private-body', 1)
            if mode == 'pair-same':
                text = text.replace('private-body', 'private-</w:t></w:r><w:r><w:t>body', 1)
        footer = 709 if mode == 'pair-format' else 510
        put('word/document.xml', f'<w:document xmlns:w="{w}" xmlns:r="{r}" xmlns:a="{a}" xmlns:o="urn:schemas-microsoft-com:office:office" '
            'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" '
            'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
            'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml">'
            f'<w:body>{text}{marks}{drawing}'
            '<w:sectPr><w:footerReference w:type="default" r:id="f"/>'
            f'<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="851" w:right="1531" w:bottom="709" w:left="1417" w:header="851" w:footer="{footer}"/>'
            '</w:sectPr></w:body></w:document>')
    return base64.b64encode(b.getvalue()).decode()


if __name__ == '__main__':
    print(json.dumps({key: make(key) for key in ('clean', 'review', 'partial', 'legacy', 'compat', 'unknown', 'conflict',
                                                'pair-before', 'pair-same', 'pair-swap', 'pair-urgent', 'pair-format')}))
