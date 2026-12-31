# Hosted test dependency reuse

The editor and package builders do not depend on a Node/Python installation
at runtime. These pins are only for CI test tools. The Node manifest is
private and does not change any editor or installer output.

- Browser UI jobs run the same Playwright Core 1.55.0 via `npm ci`, using
  exactly the version and registry tarball integrity in the root lockfile.
  Only the dedicated npm content-addressed download directory is saved.
  No `node_modules`, browser binaries, npm configuration, logs or credentials
  are shared.
- PDF jobs use the existing pypdf 5.9.0 and PyMuPDF 1.26.5 rendering
  baselines. Wheel digests are pinned from the corresponding PyPI release
  JSON. Cache misses download binary wheels, and every install is performed
  from the wheelhouse using `--require-hashes --no-index`. Installed Python
  environments and application output are never cached.
- Cache keys include the OS, runner architecture, actual interpreter or
  Node/npm version, wheel ABI, and exact lock/requirement file digests.
  There is no broad fallback across versions, operating systems or architectures.
- The separate hosted dependency proof primes caches on one runner per OS,
  then requires exact restores and fresh offline installs on independent
  runners; actual module import and synthetic PDF render/read prove the
  dependencies work. Existing workflow regression and release checks still run.
- System dependencies (e.g. LibreOffice, OS fonts), Go/Swift/native/compiler
  artifacts and release receipts are deliberately outside this cache.
  Existing versions are kept unchanged for render parity; upgrades and
  security-patch changes should be validated independently with the full
  synthetic regression suite.
