# Hosted APT test dependency reuse

The visual regression and layout laboratory use the same explicit package set:
LibreOffice Writer, Noto CJK fonts, fontconfig and python3-venv. The composite
action always refreshes authenticated APT metadata (`APT::Update::Error-Mode=any`
and no insecure or unauthenticated packages). It asks APT for the installation
plan in an empty isolated archive directory, using APT's explicit SHA-256 output rather than an independent package lookup,
then binds the OS suite, host
architecture, sorted requested packages, exact resolved versions, sizes and
package-index SHA-256 values in a cache key. An index update is never skipped.

Only original .deb archives are cached. The APT lists/keyrings, installed
libraries, packages' post-install state, virtual environments and runner images
are not cached. There is no loose restore-key. Every restored archive is
verified against the current signed package metadata before staging. Invalid
bytes are discarded (strict warm-proof mode fails); missing archives are
downloaded by APT once and checked again. APT performs normal native installation
with `--no-download` from the verified isolated archive set. An unexpected
plan change fails, rather than using an unplanned package. This is not a
replacement for the application or its release tests.

The dedicated Actions proof uses a run-specific cache scope and two fresh
hosted Ubuntu jobs; it requires a genuine cold download and an exact warm
restore of every planned archive, zero archive downloads in the warm job,
and verifies LibreOffice PDF output, fontconfig and Python venv in both jobs.
Total timing includes the signed metadata refresh, cache operation and native
installation. Savings are reported only after measurement; the mirror may
sometimes be faster than downloading an archive cache. See the
[APT manual](https://manpages.debian.org/bookworm/apt/apt-get.8.en.html) and
[APT source implementing the overridable print-URI hash choice](https://sources.debian.org/src/apt/3.3.3/apt-private/private-install.cc).

On the Linux preview branch the same authenticated archive mechanism is used
for the LoongArch cross-host QEMU/binutils/mtools/cpio/dosfstools, native
fontconfig/fonttools, and the conditional skopeo transport install. It never
caches a QEMU VM, installed rootfs, apt list or keys. The Linux cold/warm proof
uses three native hosted configurations (Ubuntu 26.04 cross-host and Ubuntu
22.04 amd64/arm64), invokes the installed tool versions, and verifies original
archive bytes. The full platform and Linux receipt tests still run independently.
