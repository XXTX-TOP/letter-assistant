"""OPC reachability and embedded faces. No filesystem extraction or external links."""
from io import BytesIO
from pathlib import Path
import posixpath
import sys
from zipfile import ZipFile
from font_bytes import Face, decode, require

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from word_parts import W, R, xml, digest

REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
CT = "{http://schemas.openxmlformats.org/package/2006/content-types}"
TYPE = R[1:-1]+"/"
MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml."
OBF = "application/vnd.openxmlformats-officedocument.obfuscatedFont"
VARIANTS = {W+"embed"+n[0].upper()+n[1:]:n for n in ("regular","bold","italic","boldItalic")}


def one(node, tag):
    values = [] if node is None else node.findall(tag)
    require(len(values) <= 1, "xml.duplicate."+tag.split("}")[-1])
    return values[0] if values else None


def flag(value):
    require(value in ("true","1","on","false","0","off"), "xml.boolean")
    return value in ("true","1","on")


def on(node, tag):
    item = one(node, W+tag)
    return item is not None and flag(item.get(W+"val","1"))


def name(value):
    require(value and value.strip() and len(value) <= 128 and value.isprintable(), "font.badName")
    return value.strip()


def target(source, path):
    require(path and not any(c in path for c in "\\:?#%\0") and not path.startswith("//"),
            "relationship.unsafe")
    full = posixpath.normpath(posixpath.join(posixpath.dirname(source), path)).lstrip("/")
    require(full and not full.startswith(".."), "relationship.path")
    return full


class Package:
    def __init__(self, data, pinned):
        require(0 < len(data) <= 64*1024**2, "package.size")
        self.errors, self.table, self.faces = [], {}, {}
        self.markup = 0
        with ZipFile(BytesIO(data)) as z:
            self.z = z
            names = z.namelist()
            require(0 < len(set(names)) == len(names) <= 256 and
                    sum(i.file_size for i in z.infolist()) <= 96*1024**2, "package.inventory")
            self.names = set(names)
            require(all(n and n == posixpath.normpath(n) and not n.startswith(("/", ".."))
                        and "\\" not in n for n in names), "package.name")
            self.types = {}
            types = self.read("[Content_Types].xml",CT+"Types")
            for row in types:
                if row.tag == CT+"Default":
                    key = row.get("Extension","").lower()
                elif row.tag == CT+"Override":
                    key = row.get("PartName","")
                else:
                    continue
                require(key and key not in self.types, "types.duplicate")
                self.types[key] = row.get("ContentType")
            root = self.links("")
            part = self.find(root,"officeDocument")
            require(part=="word/document.xml", "package.mainLink")
            self.doc = self.read(part, W+"document")
            self.links_doc = self.links(part)
            self.styles = self.related("styles",W+"styles")
            self.settings = self.related("settings",W+"settings")
            self.theme = self.related("theme","{http://schemas.openxmlformats.org/drawingml/2006/main}theme")
            self.footers = {}
            for ref in self.doc.iter(W+"footerReference"):
                kind, path = self.links_doc.get(ref.get(R+"id"), (None,None))
                require(kind=="footer" and path in names, "footer.link")
                if path not in self.footers:
                    require(self.mime(path)==MIME+"footer+xml", "footer.type")
                    self.footers[path] = self.read(path,W+"ftr")
            self.table_path = self.find(self.links_doc,"fontTable")
            self.embedded = on(self.settings,"embedTrueTypeFonts")
            self.subset = on(self.settings,"saveSubsetFonts")
            self.fonts(pinned)

    def mime(self,path):
        return self.types.get("/"+path,self.types.get(path.split(".")[-1].lower()))

    def read(self,path,kind):
        require(path in self.names, "package.missingPart")
        n = self.z.getinfo(path).file_size
        self.markup += n
        require(n <= 4*1024**2 and self.markup <= 10*1024**2, "xml.size")
        raw = self.z.read(path)
        require(b"\0" not in raw, "xml.encoding")
        node = xml(raw)
        require(node.tag==kind, "xml.root")
        return node

    def links(self,src):
        folder,file = posixpath.split(src)
        rels = posixpath.join(folder,"_rels",file+".rels")
        items = {}
        if rels not in self.names:
            return items
        for row in self.read(rels,REL+"Relationships"):
            key,kind = row.get("Id"),row.get("Type","")
            require(row.tag==REL+"Relationship" and key and key not in items, "relationship.duplicate")
            local = kind.removeprefix(TYPE) if kind.startswith(TYPE) else None
            if row.get("TargetMode","Internal") != "Internal":
                require(local not in ("officeDocument","styles","settings","fontTable","font","footer","theme"),
                        "relationship.external")
                items[key] = (None,None)
            else:
                items[key] = (local,target(src,row.get("Target")))
        return items

    @staticmethod
    def find(links,kind):
        hits = [p for k,p in links.values() if k==kind]
        require(len(hits) <= 1, "relationship.ambiguous."+kind)
        return hits[0] if hits else None

    def related(self,kind,tag):
        part = self.find(self.links_doc,kind)
        if not part and "word/"+kind+".xml" in self.names:
            raise ValueError("relationship.orphan."+kind)
        return self.read(part,tag) if part else None

    def fonts(self,pinned):
        resources = {n for n in self.names if n.lower().endswith((".odttf",".ttf",".otf"))
                     or n.startswith("word/fonts/")}
        path = self.table_path
        if not path:
            require(not (resources or "word/fontTable.xml" in self.names or
                         "word/_rels/fontTable.xml.rels" in self.names),"fontTable.orphan")
            if self.embedded or self.subset:
                self.errors.append("settings.noFontTable")
            return
        require(self.mime(path)==MIME+"fontTable+xml","fontTable.type")
        table = self.read(path,W+"fonts")
        bindings = self.links(path)
        used, targets = set(),set()
        for row in table.findall(W+"font"):
            label = name(row.get(W+"name"))
            key = label.casefold()
            require(key not in self.table, "fontTable.duplicate")
            alt = one(row,W+"altName")
            entry = {"name":label,"alternate":name(alt.get(W+"val")) if alt is not None else None,
                     "faces":{}}
            self.table[key] = entry
            for link in row:
                if not link.tag.startswith(W+"embed"):
                    continue
                variant, rid = VARIANTS.get(link.tag),link.get(R+"id")
                require(variant and variant not in entry["faces"], "fontTable.duplicateFace")
                kind,file = bindings.get(rid,(None,None))
                require(kind=="font" and rid not in used and file not in targets
                        and file in resources, "fontTable.faceLink")
                require(32 <= self.z.getinfo(file).file_size <= 50_000_000, "font.size")
                used.add(rid)
                targets.add(file)
                subset = flag(link.get(W+"subsetted","0"))
                meta = {"relationship":rid,"part":file,"subsetDeclared":subset,"errors":[]}
                entry["faces"][variant] = meta
                try:
                    if file.endswith(".odttf"):
                        require(self.mime(file)==OBF, "font.contentType")
                        buf = decode(self.z.read(file),link.get(W+"fontKey"))
                    else:
                        require(self.mime(file) in ("application/vnd.ms-opentype","font/ttf",
                                "application/font-sfnt") and not link.get(W+"fontKey"),"font.contentType")
                        buf = self.z.read(file)
                    face = Face(buf,label,variant,subset,pinned)
                    self.faces[(key,variant)] = face
                    meta.update(face.info)
                    meta["errors"].extend(face.errors)
                except (ValueError,UnicodeError) as e:
                    meta["errors"].append(str(e) if str(e).startswith("font.") else "font.unreadable")
                self.errors.extend(meta["errors"])
        require(set(bindings)==used and resources==targets, "fontTable.unreferenced")
        if bool(used)!=self.embedded:
            self.errors.append("settings.embedding")
        if any(m["subsetDeclared"] for r in self.table.values() for m in r["faces"].values())!=self.subset:
            self.errors.append("settings.subsetting")
