"""Check an actual Electron client's standard Wayland protocol trace."""
import json
from pathlib import Path
import re
import sys

def proof(trace):
    surfaces, top, configured, ack, attached = {}, set(), set(), set(), set()
    for line in trace.splitlines():
        m = re.search(r"->\s+xdg_wm_base[@#]\d+\.get_xdg_surface\(new id xdg_surface[@#](\d+),\s*wl_surface[@#](\d+)\)", line)
        if m:
            x, w = m.groups()
            surfaces[x] = w
            top.discard(x)
            configured = {p for p in configured if p[0] != x}
            ack.discard(x)
            attached.discard(w)
            continue
        m = re.search(r"->\s+xdg_surface[@#](\d+)\.get_toplevel\(", line)
        if m and m[1] in surfaces:
            top.add(m[1]); continue
        m = re.search(r"\bxdg_surface[@#](\d+)\.configure\((\d+)\)", line)
        if m and m[1] in top and '->' not in line:
            configured.add(m.groups()); continue
        m = re.search(r"->\s+xdg_surface[@#](\d+)\.ack_configure\((\d+)\)", line)
        if m and m.groups() in configured:
            ack.add(m[1]); continue
        m = re.search(r"->\s+xdg_surface[@#](\d+)\.destroy\(\)", line)
        if m and m[1] in surfaces:
            attached.discard(surfaces.pop(m[1]))
            top.discard(m[1]); ack.discard(m[1])
            configured = {p for p in configured if p[0] != m[1]}
            continue
        m = re.search(r"->\s+wl_surface[@#](\d+)\.destroy\(\)", line)
        if m:
            attached.discard(m[1])
            lost = {x for x, w in surfaces.items() if w == m[1]}
            for x in lost: surfaces.pop(x)
            top.difference_update(lost); ack.difference_update(lost)
            configured = {p for p in configured if p[0] not in lost}
            continue
        m = re.search(r"->\s+wl_surface[@#](\d+)\.attach\((wl_buffer[@#]\d+|nil|null)\s*,", line)
        if m:
            attached.discard(m[1])
            if m[2].startswith("wl_buffer") and any(surfaces[x] == m[1] for x in ack):
                attached.add(m[1])
            continue
        m = re.search(r"->\s+wl_surface[@#](\d+)\.commit\(\)", line)
        if m and m[1] in attached:
            return {"xdgToplevel": True, "configureAcknowledged": True, "bufferCommitted": True}
    raise AssertionError("no configured xdg-toplevel buffer commit in Electron's Wayland trace")

def self_test():
    good = """[1] -> xdg_wm_base@5.get_xdg_surface(new id xdg_surface@9, wl_surface@8)
[2] -> xdg_surface@9.get_toplevel(new id xdg_toplevel@10)
[3] xdg_surface@9.configure(42)
[4] -> xdg_surface@9.ack_configure(42)
[5] -> wl_surface@8.attach(wl_buffer@12, 0, 0)
[6] -> wl_surface@8.commit()
"""
    assert all(proof(good).values())
    assert all(proof(good.replace("@", "#")).values())
    for bad in ["WAYLAND_DISPLAY=letter-fixture", good.replace("configure(42)", "configure(43)", 1),
                good.replace("wl_surface@8.attach", "wl_surface@7.attach"), good.replace("wl_buffer@12", "nil"),
                good.replace("get_toplevel", "get_popup"), good.replace("-> wl_surface@8.commit()", ""),
                good.replace("[6] -> wl_surface@8.commit()", "[5.1] -> wl_surface@8.attach(nil, 0, 0)\n[6] -> wl_surface@8.commit()"),
                good.replace("[6] -> wl_surface@8.commit()", "[5.1] -> xdg_surface@9.destroy()\n[6] -> wl_surface@8.commit()"),
                good.replace("[6] -> wl_surface@8.commit()", "[5.1] -> wl_surface@8.destroy()\n[6] -> wl_surface@8.commit()"),
                "\n".join(good.splitlines()[::-1])]:
        try: proof(bad)
        except AssertionError: pass
        else: raise AssertionError("incomplete trace accepted")
    print("PASS synthetic trace parser positive/negative contract, not a compositor test")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        assert len(sys.argv) == 2
        trace = Path(sys.argv[1])
        assert trace.is_file() and not trace.is_symlink() and 0 < trace.stat().st_size <= 32 * 1024 * 1024
        print(json.dumps(proof(trace.read_text(encoding="utf-8")), sort_keys=True))
