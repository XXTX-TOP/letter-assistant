"""Embed identical validated word and phrase catalogues into any host."""
import json
from phrase_catalog import compile_catalog
from general_lexicon_catalog import compile_general_catalog
from original_completion_catalog import compile_original

def embed_completion(source,root):
    marker='/* PROFESSIONAL_PHRASES_V1 */ null'
    if source.count(marker) != 1: raise ValueError('Professional phrase marker missing or duplicate')
    phrase_data=compile_catalog(root/'data'/'professional-phrases.v1.json',root/'data'/'engineering-terms.v1.json')
    source=source.replace(marker,json.dumps(phrase_data,ensure_ascii=False,separators=(',',':')))
    general_marker='/* GENERAL_OFFICE_LEXICON_V1 */ null'
    if source.count(general_marker)!=1: raise ValueError('General office lexicon marker missing or duplicate')
    general_data=compile_general_catalog(root/'data'/'general-office-lexicon')
    source=source.replace(general_marker,json.dumps(general_data,ensure_ascii=False,separators=(',',':')))
    original_marker='/* ORIGINAL_COMPLETION_PACKED_V2 */ null'
    if source.count(original_marker)!=1: raise ValueError('Original completion marker missing or duplicate')
    original_data=compile_original(root/'data'/'original-completion.v1.json',general_data,phrase_data)
    source=source.replace(original_marker,json.dumps(original_data,ensure_ascii=False,separators=(',',':')))
    return source
