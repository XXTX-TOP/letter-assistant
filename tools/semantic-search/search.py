"""Optional local BGE retrieval companion. No documents or queries are transmitted."""
import argparse
import getpass
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import tempfile
import urllib.request

MODEL = "BAAI/bge-small-zh-v1.5"
REVISION = "7999e1d3359715c523056ef9478215996d62a620"
IDENTITY = MODEL + "@" + REVISION
WEIGHT_SHA256 = "354763b9b1357bc9c44f62c6be2276321081ed2567773608c0d0785b61d5a026"
FILES = {"config.json": 100_000, "tokenizer.json": 2_000_000, "tokenizer_config.json": 100_000,
         "special_tokens_map.json": 100_000, "vocab.txt": 500_000, "model.safetensors": 100_000_000}
DIMENSION = 512  # BGE-small-zh v1.5, not the English model.
SOURCE, INDEX, RESULTS = "letter-semantic-source-v1", "letter-semantic-index-v1", "letter-semantic-results-v1"
MAX_DOCS, MAX_CHUNKS = 1000, 4000

def require(ok, message):
    if not ok:
        raise ValueError(message)

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def read_json(path, limit):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= limit, "文件不存在或超出大小限制")
    return json.loads(path.read_text(encoding="utf-8"))

def write_json(path, value):
    # Atomic replacement; mode 0600 on POSIX. Windows follows directory ACL.
    require(not path.is_symlink(), "拒绝写入符号链接")
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".semantic-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(value, stream, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)

def verify(directory):
    require(directory.is_dir() and not directory.is_symlink() and {p.name for p in directory.iterdir()} == set(FILES) | {"manifest.json"}, "模型目录包含非预期文件")
    manifest = read_json(directory / "manifest.json", 100_000)
    require(manifest.get("model") == IDENTITY and set(manifest.get("files", {})) == set(FILES), "模型版本或来源清单不符")
    for name, limit in FILES.items():
        path = directory / name
        require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= limit, "模型文件缺失或异常")
        require(digest(path) == manifest["files"][name], "模型文件摘要不符")
    require(manifest["files"]["model.safetensors"] == WEIGHT_SHA256, "权重与官方摘要不符")

def prepare(directory):
    # Explicit preparation only. No document input, credentials, or query.
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not any(directory.iterdir()), "模型目录必须为空")
    manifest = {}
    for name, limit in FILES.items():
        url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}"
        with urllib.request.urlopen(url, timeout=90) as response, (directory / name).open("xb") as stream:
            require(response.geturl().startswith("https://"), "拒绝非 HTTPS 文件")
            size = 0
            while block := response.read(1024 * 1024):
                size += len(block)
                require(size <= limit, "模型文件超出大小限制")
                stream.write(block)
        manifest[name] = digest(directory / name)
    require(manifest["model.safetensors"] == WEIGHT_SHA256, "权重与官方摘要不符")
    write_json(directory / "manifest.json", {"model": IDENTITY, "files": manifest})
    verify(directory)

class BGE:
    def __init__(self, directory):
        verify(directory)
        for name in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY", "DO_NOT_TRACK"):
            os.environ[name] = "1"
        import torch
        from transformers import BertTokenizerFast, BertModel
        # Explicit BERT classes, local files, no pickle or remote-code execution.
        self.torch = torch
        self.tokenizer = BertTokenizerFast.from_pretrained(str(directory.resolve()), local_files_only=True)
        self.model = BertModel.from_pretrained(str(directory.resolve()), local_files_only=True, use_safetensors=True).eval()
        require(self.model.config.hidden_size == DIMENSION, "嵌入维度不符")
    def embed(self, texts, query=False):
        torch = self.torch
        if query:
            texts = ["为这个句子生成表示以用于检索相关文章：" + text for text in texts]
        with torch.inference_mode():
            inputs = self.tokenizer(texts, padding=True, truncation=True, max_length=512, return_tensors="pt")
            vectors = torch.nn.functional.normalize(self.model(**inputs).last_hidden_state[:, 0], p=2, dim=1)
        return vectors.tolist()

def source(path):
    value = read_json(path, 512_000)
    require(value.get("schema") == SOURCE and isinstance(value.get("id"), str) and 0 < len(value["id"]) <= 200
            and re.fullmatch(r"[a-f0-9]{64}", value.get("digest", "")), "文书标识错误")
    require(isinstance(value.get("title"), str) and 0 < len(value["title"]) <= 300
            and isinstance(value.get("body"), str) and 0 < len(value["body"]) <= 50000, "标题正文错误")
    return value

def chunks(doc):
    # Tokenizer truncation is bounded; preserve long body sections with overlap.
    title = doc["title"][:120]
    body = doc["body"]
    return [title + "\n" + body[start:start+300] for start in range(0, len(body), 250)]

def valid_vector(v):
    return (isinstance(v, list) and len(v) == DIMENSION and
            all(isinstance(x, (float, int)) and math.isfinite(x) for x in v) and
            abs(sum(x*x for x in v)-1) < .01)

def build(paths, index, encoder):
    require(0 < len(paths) <= MAX_DOCS, "文书数量超出实验版范围")
    if index.exists():load_index(index)
    require(index.resolve() not in {p.resolve() for p in paths}, "索引不能覆盖原始材料")
    entries, seen, total = [], set(), 0
    for path in paths:
        doc = source(path)
        require(doc["id"] not in seen, "重复的文书记录")
        seen.add(doc["id"]); texts = chunks(doc); total += len(texts)
        require(total <= MAX_CHUNKS, "切片数量超出实验版范围")
        vectors = []
        for start in range(0, len(texts), 8):
            vectors.extend(encoder.embed(texts[start:start+8]))
        require(len(vectors) == len(texts) and all(map(valid_vector, vectors)), "嵌入结果不合法")
        entries.append({"id":doc["id"], "digest":doc["digest"], "vectors":vectors})
    write_json(index, {"schema": INDEX, "model": IDENTITY, "entries": entries})
    return len(entries)

def load_index(path):
    value = read_json(path, 50_000_000)
    require(value.get("schema") == INDEX and value.get("model") == IDENTITY and isinstance(value.get("entries"), list)
            and len(value["entries"]) <= MAX_DOCS, "索引版本不符，请重建")
    seen, total = set(), 0
    for row in value["entries"]:
        require(isinstance(row.get("id"), str) and 0 < len(row["id"]) <= 200 and row["id"] not in seen
                and re.fullmatch(r"[a-f0-9]{64}", row.get("digest", "")) and isinstance(row.get("vectors"), list)
                and len(row["vectors"]) > 0, "索引记录错误")
        seen.add(row["id"]); total += len(row["vectors"])
        require(total <= MAX_CHUNKS and all(map(valid_vector,row["vectors"])), "索引向量错误")
    return value

def _load_kernels():
    # Resolve alongside the trusted script even under Python -I.
    path = Path(__file__).resolve().parents[2] / "local_ai" / "letter_kernels.py"
    if path.resolve() != path or not path.is_file():
        return None
    spec = importlib.util.spec_from_file_location("letter_kernels", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module if module.api is not None else None


kernels = _load_kernels()


def vector_scorer(query):
    scorer = kernels.scorer(query) if kernels else None
    return scorer or (lambda vector: sum(x*y for x,y in zip(query, vector)))


def search(index, query, encoder, limit=10):
    require(0 < len(query.strip()) <= 300 and 1 <= limit <= 100, "查询或数量错误")
    q = encoder.embed([query], query=True)[0]
    require(valid_vector(q), "查询向量错误")
    score_vector = vector_scorer(q)
    hits = []
    for row in load_index(index)["entries"]:
        score = max(map(score_vector, row["vectors"]))
        hits.append({"id":row["id"], "digest":row["digest"], "score":max(-1.,min(1.,score))})
    return {"schema": RESULTS, "model": IDENTITY, "results":sorted(hits,key=lambda x:-x["score"])[:limit]}

def clear(index):
    load_index(index)
    index.unlink()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    p=sub.add_parser("prepare");p.add_argument("--model",type=Path,required=True)
    for action in ("build","search"):
        p=sub.add_parser(action);p.add_argument("--model",type=Path,required=True);p.add_argument("--index",type=Path,required=True)
        if action=="build":p.add_argument("sources",nargs="+",type=Path)
        else:p.add_argument("--output",type=Path,required=True);p.add_argument("--limit",type=int,default=10)
    p=sub.add_parser("clear");p.add_argument("--index",type=Path,required=True)
    args=parser.parse_args()
    try:
        if args.command=="prepare":prepare(args.model);print("模型准备完成")
        elif args.command=="clear":clear(args.index);print("索引已删除")
        elif args.command=="build":
            print("已索引",build(args.sources,args.index,BGE(args.model)),"份明确选择的函件")
        else:
            require(args.output.resolve()!=args.index.resolve(), "结果不能覆盖索引")
            if args.output.exists():require(read_json(args.output,100_000).get("schema")==RESULTS,"不能覆盖其他文件")
            query=getpass.getpass("本机查询（不回显）：")
            write_json(args.output,search(args.index,query,BGE(args.model),args.limit))
            print("本机结果已保存")
    except Exception:
        # Never print paths, raw exception payloads, document text or query.
        parser.exit(1,"操作失败：请核对模型、可用空间、文件格式或依赖。未上传文书或查询。\n")

if __name__ == "__main__":
    main()
