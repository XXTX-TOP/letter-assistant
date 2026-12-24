"""Embed identical validated word and phrase catalogues into any host."""
import json
from phrase_catalog import compile_catalog
from general_lexicon_catalog import compile_general_catalog

def embed_completion(source,root):
    marker='/* PROFESSIONAL_PHRASES_V1 */ null'
    if source.count(marker) != 1: raise ValueError('Professional phrase marker missing or duplicate')
    source=source.replace(marker,json.dumps(compile_catalog(root/'data'/'professional-phrases.v1.json',root/'data'/'engineering-terms.v1.json'),ensure_ascii=False,separators=(',',':')))
    general_marker='/* GENERAL_OFFICE_LEXICON_V1 */ null'
    if source.count(general_marker)!=1: raise ValueError('General office lexicon marker missing or duplicate')
    source=source.replace(general_marker,json.dumps(compile_general_catalog(root/'data'/'general-office-lexicon'),ensure_ascii=False,separators=(',',':')))
    return source
