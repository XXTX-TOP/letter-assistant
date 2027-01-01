"""Optional local BGE candidate ranker proof, never a text generator.

Explicit CLI/session only. No editor integration, download, document path,
draft scan, persistent text cache, or automatic model selection.
"""
import argparse
import importlib.util
import json
import math
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HAN = re.compile(r"[\u3400-\u9fff]{1,32}")
MAX_FRAME = 2048
MAX_SECONDS = .6
MARGIN = .015
MIN_SCORE = .25


def unique_json(raw):
    def unique(pairs):
        out={}
        for k,v in pairs:
            if k in out:
                raise ValueError("duplicate")
            out[k]=v
        return out
    return json.loads(raw, object_pairs_hook=unique)


def load_catalog(path=ROOT/"catalog.json"):
    raw=path.read_bytes()
    if len(raw)>20000:
        raise ValueError("catalog")
    data=unique_json(raw)
    def terms(values,n):
        return (isinstance(values,list) and 1<=len(values)<=n
                and all(isinstance(v,str) and HAN.fullmatch(v) for v in values)
                and len(set(values))==len(values))
    if set(data)!={"version","kinds","hints","groups","aliases"} or data["version"]!=2:
        raise ValueError("catalog")
    if not terms(data["kinds"],16) or not terms(data["hints"],64):
        raise ValueError("catalog")
    groups=data["groups"]
    if not isinstance(groups,dict) or not 1<=len(groups)<=16:
        raise ValueError("catalog")
    for prefix,rows in groups.items():
        if not HAN.fullmatch(prefix) or len(prefix)>3 or not isinstance(rows,list) or not 3<=len(rows)<=8:
            raise ValueError("group")
        if any(not isinstance(row,list) or len(row)!=2 or not all(isinstance(v,str) and HAN.fullmatch(v) for v in row)
               or not row[0].startswith(prefix) or len(row[0])<=len(prefix) for row in rows):
            raise ValueError("row")
        if len({row[0] for row in rows})!=len(rows):
            raise ValueError("duplicate term")
    aliases=data["aliases"]
    if not isinstance(aliases,dict) or any(prefix not in groups for prefix in aliases):
        raise ValueError("aliases")
    for prefix,items in aliases.items():
        known={row[0] for row in groups[prefix]}
        if not isinstance(items,dict) or not 1<=len(items)<=8 or any(
            cue not in data["hints"] or not isinstance(word,str) or word not in known for cue,word in items.items()
        ):
            raise ValueError("aliases")
    return data


def validate(item,data):
    if not isinstance(item,dict) or set(item)!={"kind","prefix","hints","candidates"}:
        return None
    kind,prefix,hints,candidates=(item[k] for k in ("kind","prefix","hints","candidates"))
    if not isinstance(kind,str) or kind not in data["kinds"] or not isinstance(prefix,str) or prefix not in data["groups"]:
        return None
    if not isinstance(hints,list) or not 1<=len(hints)<=8 or not all(isinstance(x,str) and x in data["hints"] for x in hints) or len(set(hints))!=len(hints):
        return None
    if not isinstance(candidates,list) or not 3<=len(candidates)<=8 or not all(isinstance(x,str) and x.startswith(prefix) for x in candidates) or len(set(candidates))!=len(candidates):
        return None
    known={row[0] for row in data["groups"][prefix]}
    return (kind,prefix,hints,candidates) if all(c in known for c in candidates) else None


def load_bge_module():
    # Import only the existing repository companion. It verifies fixed
    # official weights and local-only standard BERT before loading.
    file=ROOT.parent/"semantic-search"/"search.py"
    if file.is_symlink() or not file.is_file():
        raise ValueError("provider")
    spec=importlib.util.spec_from_file_location("letter_bge_fixed",file)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod


def block_network():
    # Secondary Python socket guard. Run the explicit experimental CLI in
    # an OS-denied-network sandbox for stronger native library isolation.
    def guard(event,args):
        if event.startswith("socket.") and event in {
            "socket.connect","socket.bind","socket.getaddrinfo","socket.gethostbyname",
            "socket.gethostbyaddr","socket.getnameinfo","socket.sendto"
        }:
            raise RuntimeError("offline")
    sys.addaudithook(guard)


def valid_vector(vec):
    return (isinstance(vec,list) and len(vec)==512 and all(type(x) in (float,int) and math.isfinite(x) for x in vec)
            and abs(sum(x*x for x in vec)-1)<.01)


def protected_candidates(data,prefix,hints,candidates):
    """Return all equally strong known domain matches, never new words.

    A literal whole reviewed term in a public cue counts as explicit; a tiny
    separately audited domain-alias map protects unambiguous safety context.
    Multiple matches remain tied; generic similarity is not a strong rule.
    """
    aliases=data["aliases"].get(prefix,{})
    return [i for i,word in enumerate(candidates)
            if any(word in cue or aliases.get(cue)==word for cue in hints)]


class Ranker:
    """One explicitly prepared in-memory session. Cache only public terms."""
    def __init__(self,data,encoder=None,clock=time.monotonic):
        self.data=data
        self.encoder=encoder
        self.clock=clock
        self.vectors={}
        if encoder is not None:
            try:
                self.vector_scorer = load_bge_module().vector_scorer
                rows=[row for group in data["groups"].values() for row in group]
                vectors=encoder.embed([term+"："+description for term,description in rows])
                if len(vectors)!=len(rows) or not all(map(valid_vector,vectors)):
                    raise ValueError("vectors")
                self.vectors={row[0]:vec for row,vec in zip(rows,vectors)}
            except Exception:
                self.encoder=None
                self.vectors.clear()

    def rank(self,item):
        admitted=validate(item,self.data)
        if admitted is None:
            return {"mode":"rejected","order":[]}
        kind,prefix,hints,candidates=admitted
        strong=protected_candidates(self.data,prefix,hints,candidates)
        rest=[i for i in range(len(candidates)) if i not in strong]
        baseline={"mode":"rule" if len(strong)==1 else "baseline","order":strong+rest}
        # A single clear professional match locks the first position. Do
        # not even invoke the model. If multiple strong candidates are tied,
        # only those candidates may be semantically reordered.
        if len(strong)==1 or self.encoder is None:
            return baseline
        eligible=strong or list(range(len(candidates)))
        start=self.clock()
        try:
            # The only query is public fixed labels and the reviewed prefix.
            # Raw preceding sentences, IDs and arbitrary candidate strings are
            # structurally impossible; input is never retained.
            result=self.encoder.embed([kind+"，"+"、".join(hints)+"。词语："+prefix],query=True)
            if len(result)!=1 or not valid_vector(result[0]):
                return baseline
            q=result[0]
            score_vector = self.vector_scorer(q)
            scores=[score_vector(self.vectors[c]) for c in candidates]
            order=sorted(eligible,key=lambda i:(-scores[i],i))
            # Confidence rule deliberately conservative and provisional.
            # No forced reordering if similar, late or low-similarity.
            if (self.clock()-start>MAX_SECONDS or scores[order[0]]<MIN_SCORE
                    or scores[order[0]]-scores[order[1]]<MARGIN):
                return baseline
            return {"mode":"semantic","order":order+[i for i in baseline["order"] if i not in order]}
        except Exception:
            return baseline


def serve(input_stream,output_stream,ranker):
    for raw in iter(lambda:input_stream.readline(MAX_FRAME+1),b""):
        if len(raw)>MAX_FRAME or not raw.endswith(b"\n"):
            return 1 # stop rather than consume arbitrary oversized input
        try:
            result=ranker.rank(unique_json(raw))
        except (ValueError,TypeError,UnicodeError):
            result={"mode":"rejected","order":[]}
        output_stream.write((json.dumps(result,separators=(",",":"))+"\n").encode())
        output_stream.flush()
    return 0


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model",type=Path,help="existing verified BGE directory; never downloads")
    args=parser.parse_args()
    encoder=None
    if args.model is not None:
        try:
            block_network()
            encoder=load_bge_module().BGE(args.model)
        except Exception:
            encoder=None
    return serve(sys.stdin.buffer,sys.stdout.buffer,Ranker(load_catalog(),encoder))


if __name__=="__main__":
    raise SystemExit(main())
