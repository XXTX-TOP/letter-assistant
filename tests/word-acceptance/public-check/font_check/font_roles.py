"""Resolve the run properties used by the letter fixtures, one script at a time."""
import re
import unicodedata
from package_fonts import W, one, on, flag, require, name

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
SKIP = {W+t for t in ("del","moveFrom","rPrChange","pPrChange","instrText")}
SLOTS = ("ascii","eastAsia","hAnsi","cs")


def val(node, key, default=""):
    item = one(node,W+key)
    return item.get(W+"val",default) if item is not None else default


def script(ch, hint):
    cp = ord(ch)
    if hint=="cs":
        return "cs"
    if cp < 128:
        return "ascii"
    if 0x590<=cp<=0xdff or 0xfb1d<=cp<=0xfdff or 0xfe70<=cp<=0xfefc:
        return "cs"
    if (unicodedata.east_asian_width(ch) in ("W","F") or
            hint=="eastAsia" and 0x2010<=cp<=0x203b):
        return "eastAsia"
    return "hAnsi"


def family_in_theme(theme, ref, locale):
    match = re.fullmatch(r"(major|minor)(Ascii|HAnsi|EastAsia|Bidi)",ref)
    if not match or theme is None:
        return ""
    scheme = one(one(theme,A+"themeElements"),A+"fontScheme")
    group = one(scheme,A+match[1]+"Font")
    tag = {"EastAsia":"ea","Bidi":"cs"}.get(match[2],"latin")
    face = one(group,A+tag)
    direct = face.get("typeface") if face is not None else ""
    if direct or group is None or tag!="ea":
        return direct or ""
    lang = locale.lower()
    if lang.startswith("zh"):
        script_id = "Hant" if re.search("hk|tw|hant|mo",lang) else "Hans"
    else:
        script_id = {"ja":"Jpan","ko":"Hang"}.get(lang[:2])
    matches = [f.get("typeface") for f in group.findall(A+"font") if script_id and f.get("script")==script_id]
    return matches[0] if len(matches)==1 else ""


class Resolver:
    def __init__(self,pkg):
        self.pkg = pkg
        self.styles, self.defaults, self.cache = {}, {}, {}
        self.default = one(one(one(pkg.styles,W+"docDefaults"),W+"rPrDefault"),W+"rPr")
        self.lang = one(pkg.settings,W+"themeFontLang")
        for node in (() if pkg.styles is None else pkg.styles.findall(W+"style")):
            sid,kind = node.get(W+"styleId"),node.get(W+"type")
            require(sid and sid not in self.styles, "style.duplicate")
            self.styles[sid] = node
            if flag(node.get(W+"default","0")):
                require(kind not in self.defaults,"style.default")
                self.defaults[kind] = sid

    def chain(self,kind,key):
        if (kind,key) in self.cache:
            return self.cache[kind,key]
        seen,rows = set(),[]
        sid = key
        while sid:
            item = self.styles.get(sid)
            require(sid not in seen and len(seen)<32, "style.cycle")
            require(item is not None and item.get(W+"type")==kind, "style.missing")
            seen.add(sid)
            rows.append((kind+":"+sid,one(item,W+"rPr")))
            sid = val(item,"basedOn")
        self.cache[kind,key] = rows
        return rows

    def layers(self,p,r):
        rp,pp = one(r,W+"rPr"),one(p,W+"pPr")
        rows = [("run",rp)]
        for kind,props,key in (("character",rp,"rStyle"),("paragraph",pp,"pStyle")):
            rows.extend(self.chain(kind,val(props,key,self.defaults.get(kind,""))))
        rows.append(("docDefaults",self.default))
        return [(source,item) for source,item in rows if item is not None]

    @staticmethod
    def toggle(layers,key):
        result = False
        for source,props in reversed(layers):
            node = one(props,W+key)
            if node is not None:
                enabled = flag(node.get(W+"val","1"))
                result = enabled if source in ("run","docDefaults") else (result!=enabled)
        return result

    def resolve(self,layers,slot):
        asian = next((x.get(W+"eastAsia") for _,p in layers for x in p.findall(W+"lang")
                      if x.get(W+"eastAsia")),None)
        if not asian and self.lang is not None:
            asian = self.lang.get(W+"eastAsia")
        for source,pr in layers:
            f = one(pr,W+"rFonts")
            if f is None:
                continue
            ref = f.get(W+slot+"Theme") or (f.get(W+"cstheme") if slot=="cs" else None)
            if ref:
                value = family_in_theme(self.pkg.theme,ref,asian or "")
                return (name(value) if value else None),source+"/theme:"+ref
            value = f.get(W+slot)
            if value is not None:
                return name(value),source
        return None,"unset"


def ancestors(item, parents):
    while item in parents:
        item = parents[item]
        yield item


def paragraph_role(p, parents, index, resolver, override):
    if index in override:
        return override[index]
    if any(q.tag==W+"tc" for q in ancestors(p,parents)):
        return "table"
    sid = val(one(p,W+"pPr"),"pStyle")
    style = val(resolver.styles.get(sid),"name")
    text = "".join(t.text or "" for t in p.iter(W+"t")).strip()
    if text.startswith(("文件编号:", "文件编号：")):
        return "metadata"
    if (text=="工作联系函" or text.startswith(("主题：","主题:")) or
            re.match(r"^(?:title|标题|副标题)(?:\s*\d+)?$",style,re.I)):
        return "title"
    return "body"


def usage(pkg, override):
    resolver = Resolver(pkg)
    found,excluded = {}, {"metadata":0, "table":0, "hidden":0}
    for part,doc in [("word/document.xml",pkg.doc),*pkg.footers.items()]:
        parents = {child:parent for parent in doc.iter() for child in parent}
        indexes = {p:i for i,p in enumerate(doc.iter(W+"p"),1)}
        active,p_index,run_index = [],None,0
        roles = {}
        for run in doc.iter(W+"r"):
            owners = list(ancestors(run,parents))
            p = next((x for x in owners if x.tag==W+"p"),None)
            if p is None or any(x.tag in SKIP for x in owners):
                continue
            if p!=p_index:
                p_index, run_index = p, 0
            run_index += 1
            i = indexes[p]
            if i not in roles:
                roles[i] = "footer" if part in pkg.footers else paragraph_role(p,parents,i,resolver,override)
            role = roles[i]
            if role in ("metadata","table"):
                excluded[role] += 1
                continue
            branch = next((x.tag.split("}")[-1] for x in owners if x.tag in (MC+"Choice",MC+"Fallback")),"direct")
            field = next((x.get(W+"instr","") for x in owners if x.tag==W+"fldSimple"),"")
            text = ""
            for child in run:
                if child.tag==W+"fldChar":
                    marker=child.get(W+"fldCharType")
                    if marker=="begin":
                        active.append(["",False])
                    elif marker=="separate" and active:
                        active[-1][1] = True
                    elif marker=="end" and active:
                        active.pop()
                    else:
                        raise ValueError("field.boundary")
                elif child.tag==W+"instrText" and active:
                    active[-1][0] += child.text or ""
                elif child.tag==W+"t" and (not active or active[-1][1]):
                    text += child.text or ""
                    if active:
                        field = active[-1][0]
                elif child.tag==W+"sym":
                    raise ValueError("run.symbolUnsupported")
            if not text.strip():
                continue
            layers = resolver.layers(p,run)
            if resolver.toggle(layers,"vanish"):
                excluded["hidden"] += 1
                continue
            def switch(key):
                return next((on(props,key) for _,props in layers if one(props,W+key) is not None),False)
            hint = next((f.get(W+"hint") for _,pr in layers for f in pr.findall(W+"rFonts")
                         if f.get(W+"hint")),"")
            if switch("cs") or switch("rtl"):
                hint = "cs"
            buckets = {}
            utf16 = 0
            for at,ch in enumerate(text,1):
                offset = utf16
                utf16 += 2 if ord(ch)>65535 else 1
                if ch.isspace() or unicodedata.category(ch) in ("Cf","Cc"):
                    continue
                points = buckets.setdefault(script(ch,hint),{})
                points.setdefault(ord(ch),(i,run_index,at,offset))
            for slot,points in buckets.items():
                label,source = resolver.resolve(layers,slot)
                suffix = "Cs" if slot=="cs" else ""
                bold,italic = (resolver.toggle(layers,x+suffix) for x in ("b","i"))
                face = "boldItalic" if bold and italic else "bold" if bold else "italic" if italic else "regular"
                key = (part,branch,role,slot,label,source,face)
                field_name = next(iter(field.split()),"").upper()
                row = found.setdefault(key,{"role":role,"part":part,"branch":branch,"slot":slot,
                    "declared":label,"from":source,"face":face,"runs":[],"points":{},"fields":set()})
                row["runs"].append([i,run_index])
                for cp,location in points.items():
                    row["points"].setdefault(cp,location)
                if field_name in ("PAGE","NUMPAGES"):
                    row["fields"].add(field_name)
        require(not active, "field.unclosed")
    return list(found.values()),excluded
