# UKUI Qt5 native PDF chooser (private candidate)
The common Linux editor remains an Electron client. This candidate adds only an
optional native Qt5 file-path helper for an independently verified openKylin
UKUI **X11** session, not a Qt rewrite, compositor, or new export engine.
No SDK, ELF, root-owned receipt, target system change or automatic installation
is part of this source change. Default remains the existing Electron dialog.

## Selection and deployment boundary

* `LETTER_UKUI_PDF_CHOOSER=1` is an explicit opt-in only after genuine target
  verification. It is incompatible with the DTK opt-in. Both flags, unknown or
  mixed desktop, Wayland/XWayland session or requested Wayland backend return
  to the single ordinary Electron route, not another native helper.
* Fixed helper directory `/usr/libexec/letter-assistant-ukui5` contains a future
  independently verified `choose-pdf` and `bridge.json`, neither shipped nor
  created here. The strict receipt binds exact root-owned executable SHA256,
  proof SHA256, CPU ABI, all four OS identity fields, Qt build/runtime 5.15.x,
  and exact installed amd64/arm64 package versions and status for base-files,
  libqt5core5a, qt5-styles-ukui and qt5-ukui-platformtheme. Do not synthesize
  receipts from installed package names or SDK compilation alone.
* The future independent helper compiles only with an authenticated coherent
  openKylin target Qt5/XCB SDK. The expected command uses C++17/-fPIC and
  `pkg-config --cflags --libs Qt5Widgets xcb`, no embedded rpath or borrowed
  incompatible DTK/Qt6 objects. Real target dependency/ABI/focus/modal,
  parent window, Chinese path, same-name yes/no/cancel and native UKUI theme
  acceptance are required before any receipt. The X11 window is independently
  checked viewable before native transient parent use; no Wayland surface
  is treated as an XID.
* Only a bounded canonical nonce-and-path chooser protocol is used. The app
  retains its original frame/current checks, actual PDF printing, and atomic
  no-overwrite publication. Ordinary fallback is allowed only before any
  native chooser is dispatched, and only for the live current request.
  A cancellation or error after helper dispatch does not open another dialog.

## Evidence and limits
The exact two standalone UKUI sources underwent 49 synthetic Node assertions:
platform and flags, OS/ABI, runtime/package/receipt, fixed protocol, Unicode
and malformed paths, nonce, cancellation and stale request, no second picker.
Combined desktop routing and original DTK/Qt6/atomic contracts are independently
rechecked in the same private source tree. This is not a real UKUI Qt build,
target desktop, native dialog or Portal proof. No verified helper manifest
has been issued. Previously authenticated openKylin 2.0 Nile packages had
inconsistent SDK dependency versions; the newer 2.0 SP2 bedrock metadata has
not established a complete trusted SDK chain. Do not bypass that constraint.

Public reference: [openKylin](https://www.openkylin.top/),
[UKUI Qt platformtheme](https://github.com/ukui/qt5-ukui-platformtheme),
[Qt QFileDialog](https://doc.qt.io/qt-5/qfiledialog.html),
[Qt QWindow](https://doc.qt.io/qt-5/qwindow.html).
