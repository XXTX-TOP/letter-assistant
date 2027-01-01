// Small, versioned C ABI. Every call borrows its input for this call only.
// No Python headers, document storage, background workers or model dependency.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <span>
#include <string_view>

#if defined(_WIN32)
#define KERNEL extern "C" __declspec(dllexport)
#else
#define KERNEL extern "C" __attribute__((visibility("default")))
#endif

using u32 = std::uint32_t;

KERNEL u32 letter_abi() noexcept { return 1; }

// In production the model has already projected a bounded top-256 row.
// Only the order of token IDs is consumed by lookahead and edge matching.
// Do not downcast MLX scores, including scores very close to a tie.
KERNEL int letter_order(u32 *tokens, const double *scores, u32 n) noexcept {
    if (!tokens || !scores || n == 0 || n > 256) return 0;
    struct Item { double score; u32 id; };
    std::array<Item, 256> scratch;
    for (u32 i=0; i<n; ++i) {
        if (!std::isfinite(scores[i])) return 0;
        scratch[i] = {scores[i], tokens[i]};
    }
    auto rows = std::span(scratch).first(n);
    std::sort(rows.begin(), rows.end(), [](Item a, Item b) {
        return a.score == b.score ? a.id < b.id : a.score > b.score;
    });
    for (u32 i=0; i<n; ++i) tokens[i] = rows[i].id;
    return 1;
}

// The two public catalogs contain only BMP characters. No normalisation,
// conversion of unpaired units, text retention or automatic acceptance.
// The Python worker still owns all admission, validation and deduplication.
using View = std::wstring_view;
KERNEL int letter_terms(const wchar_t *text, u32 len, const wchar_t *const *terms,
                        u32 count, unsigned char *out, int overlaps) noexcept {
    if (!text || !terms || !out || !len || len>240 || count>4096) return 0;
    const View line(text, len);
    for (u32 i=0; i<count; ++i) {
        if (!terms[i]) return 0;
        const View term(terms[i]);
        if (term.empty() || term.size()>32) return 0;
        if (!overlaps) {
            out[i] = line.find(term) != View::npos;
            continue;
        }
        out[i] = 0;
        for (auto n=std::min(term.size(),line.size()); n>=2; --n) {
            if (line.ends_with(term.substr(0,n))) {
                out[i] = static_cast<unsigned char>(n);
                break;
            }
        }
    }
    return 1;
}

// Only validated 512-component BGE vectors. Keep Python's accumulation
// order and rounding. Builds must disable FMA contraction and fast math.
static_assert(std::numeric_limits<double>::is_iec559 && sizeof(double)==8);
KERNEL double letter_dot512(const double *a, const double *b, int compensated) noexcept {
    if (!a || !b) return std::numeric_limits<double>::quiet_NaN();
    double sum = 0, correction = 0;
    for (int i=0; i<512; ++i) {
        const double product = a[i]*b[i];
        const double next = sum + product;
        if (compensated) {
            correction += std::abs(sum) >= std::abs(product)
                ? (sum-next)+product : (product-next)+sum;
        }
        sum=next;
    }
    return correction == 0 ? sum : sum+correction;
}
