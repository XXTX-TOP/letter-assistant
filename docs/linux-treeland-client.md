# Treeland / Wayland client compatibility (private candidate)

Treeland is Deepin's Wayland compositor. This application is a client, not a replacement compositor. See the [official Treeland repository](https://github.com/linuxdeepin/treeland) and [experimental protocol notices](https://github.com/linuxdeepin/treeland-protocols). No private Treeland protocol, service, debug socket, privileged configuration or compositor dependency is added.

## Launch choices and compatibility

Normal desktop-menu startup and `letter-assistant-preview` remain exactly as before. Electron 38 and later default to native Wayland in a Wayland session (see [Electron 38](https://www.electronjs.org/blog/electron-38-0)); the pinned amd64/arm64 runtime is 45.8.2, and Linux loong64/loongarch64 use separately maintained 43.7.7/31.7.7 runtime ports. Do not infer the actual backend from a desktop name, an environment string, or an existing socket. Those ports still need their own real target verification.

With the application closed, a desktop user may explicitly try:

    letter-assistant-preview --wayland
    letter-assistant-preview --x11

The first requires XDG_SESSION_TYPE=wayland and an existing actual Unix socket selected by WAYLAND_DISPLAY (default wayland-0, relative to absolute XDG_RUNTIME_DIR, or absolute socket path). An inherited WAYLAND_SOCKET descriptor is not treated as a verified path by this explicit mode. These prerequisites do not verify a live compositor, supported protocols, focus, or a successful application launch. The second requires a DISPLAY hint and requests X11/XWayland (see [Electron Wayland migration](https://www.electronjs.org/blog/tech-talk-wayland)); it is useful if the user explicitly needs compatibility mode and the desktop has XWayland or X11 available. Neither mode automatically retries, restarts software, switches the session, or accepts arbitrary Chromium flags. The previous `--software-render` and `--preflight` remain unchanged.

The desktop information dialog shows a Treeland **session-name hint** only for an exact Treeland token in a Wayland session. It reports a fixed requested backend label rather than falsely asserting that it connected to a particular compositor. System dialog backend remains chosen by Electron/current desktop. The existing app lifecycle, sandbox, permission restrictions, input methods and clipboard behavior, file chooser, cancellation and export publication are unmodified. For `dialog` on Linux, the [official Electron API](https://www.electronjs.org/docs/latest/api/dialog) notes that defaultPath can be ignored with file chooser portal versions below 4. A real backend's behavior must be verified; no automatic portal retry or custom path grant is introduced.

## Tests and remaining milestones

Existing desktop theme/diagnostic, ABI and launch tests are retained. New launcher tests substitute only the final executable with a fixed argv recorder; ordinary/X11 and invalid arguments are synthetic. The positive Wayland socket prerequisite test requires a real Unix socket, but still does **not** test protocol or actual compositor. Run in the existing Linux test environment. A real Deepin 25 Treeland desktop (and actual platform version/architectures) must verify native Ozone startup, XWayland fallback where available, Chinese IME, clipboard, DPI/fractional scaling, multiple-monitor behavior, window activation, system save dialog cancel/overwrite semantics, PDF output and existing recovery paths. Never issue a DTK X11 helper's verified-session manifest based on this document; Wayland parent/modal behavior requires its own real standard portal/desktop validation.
