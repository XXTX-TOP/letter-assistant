#ifndef LA_WORDS_V1_H
#define LA_WORDS_V1_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct la_words_v1 la_words_v1;
/* Packed sorted, approved public words only. rows+1 offsets then Han UTF-16.
   Units include offsets. Source memory is borrowed for open only. Null on rejection. */
la_words_v1 *la_words_open_v1(const uint16_t *data, uint32_t units, uint32_t rows);
/* 3..8 eligible Han after host filtering. First UTF-16 unit in low half of a.
   -2 invalid, -1 complete, 0 absent, positive n<<28 | end<<14 | first.
   [first, end) are IDs within this exact word table, not stable learning IDs.
   Concurrent reads permitted. No source or decision retained. */
int32_t la_words_find_v1(const la_words_v1 *, uint32_t len, uint32_t a, uint32_t b, uint32_t c, uint32_t d);
/* Exactly once per successfully opened handle, after all readers are done. */
void la_words_close_v1(la_words_v1 *);
#ifdef __cplusplus
}
#endif
#endif
