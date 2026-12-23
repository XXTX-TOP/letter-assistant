# Native macOS compilation cache

`packaging/macos.sh` still creates a new app bundle, regenerates its offline
HTML and Word manifest, builds the Go helper, links the Swift executable,
verifies the architecture, signs the bundle and builds the installers.

The hosted macOS platform workflow opts in to exact-input Swift object
reuse using `.github/actions/swift-build-cache`. The keys bind the host and
target architecture (arm64 or x86_64), Xcode and Swift versions, SDK version,
build and path, compiler/linker flags, checkout path, all 12 Swift sources
and the helper implementation. Source changes trigger a full Swift-object
recompile; the SDK module cache may still be reused with the same toolchain.
Resource-only changes can reuse all objects, but always re-link, regenerate
resources, re-sign and verify the newly built package. The cache contains
only object files and compiler modules, not linked binaries, signatures,
packages, data, drafts or credentials. Cache hits verify the object manifest,
SHA-256 and Mach-O architecture. A missing or corrupt entry is a compile miss.

Normal local packaging without `LETTER_SWIFT_OBJECT_CACHE` retains the
one-step Swift build. The cache does not change any release-gate requirements,
and public/released-package validation does not restore build caches.

The dedicated [macOS Swift object cache workflow](../.github/workflows/mac-swift-cache.yml)
builds and verifies a real package on arm64 and Intel, changes only a synthetic
template comment, then proves 12 object hits, a fresh link, a changed HTML
digest, a valid signed package, successful launch and native document tests.
It reports elapsed package times and retains only proof logs, not the
synthetic package. An initial cache miss and a warm hit are distinct from
proof of cross-run restoration; a later run with the identical key can
verify that separately.
