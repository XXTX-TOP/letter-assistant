"""A targeted, headless CLI probe. No app launch, GUI, real iCloud or real preferences."""
import argparse
import hashlib
import platform
from pathlib import Path
import subprocess
import tempfile


# Pinned to the actual storage implementation before the personal bridge.
LEGACY_SHA256 = 'eef61f4398964904c389c650e2a992ec578b7c3e9b57b595c7ebb68a4798f70c'


def ledger_cycle(base, root, tool, legacy):
    source = legacy.read_bytes()
    if hashlib.sha256(source).hexdigest() != LEGACY_SHA256:
        raise SystemExit('Supply VaultStore.swift from 373eec84 via --legacy-vault')
    fixture = base/'StorePersonal-ledger'
    fixture.mkdir()
    saved = base/'legacy-source'
    saved.mkdir()
    pinned = saved/'VaultStore.swift'
    pinned.write_bytes(source)
    old = base/'ArchiveCompatibilityCheck'
    subprocess.run(['swiftc', '-parse-as-library', '-target', platform.machine()+'-apple-macos11.0',
                    '-D', 'MAC_APP_STORE', '-D', 'STORE_LEDGER_ROLLBACK', '-strict-concurrency=complete',
                    '-module-cache-path', base/'cache', pinned, root/'tests/StoreArchiveRollback.swift',
                    '-o', old], check=True, timeout=120)
    subprocess.run([old, fixture, 'legacy'], check=True, timeout=35)
    container = fixture/'LA02-fixture'
    ledger = container/'Selected'/'工作联系函助手同步'
    for name in ['本机.草稿.json', '本机.模板.json', '本机附件.bin', 'VaultBookmarkV1.plist',
                 'StorePersonalFolder.v2.plist']:
        (container/name).write_bytes(('synthetic fixture ' + name).encode('utf-8'))

    def snapshot():
        records = {}
        protected = [container/n for n in ['本机.草稿.json', '本机.模板.json', '本机附件.bin',
                     'VaultBookmarkV1.plist', 'StoreArchiveFolder.v1.plist', 'StorePersonalFolder.v2.plist']]
        for item in [*protected, ledger, *ledger.rglob('*')]:
            if item.is_symlink():
                raise RuntimeError('symbolic link in protected data')
            stat = item.stat()
            digest = None if item.is_dir() else hashlib.sha256(item.read_bytes()).digest()
            records[item.relative_to(container)] = (stat.st_ino, stat.st_mtime_ns, stat.st_ctime_ns, digest)
        return records

    baseline = snapshot()
    if sorted(p.suffix for p in ledger.iterdir()) != ['.lad', '.lak', '.lar']:
        raise RuntimeError('missing legacy marker, index or object')
    for program, phase in [(tool, 'upgrade'), (old, 'rollback')]:
        subprocess.run([program, fixture, phase], check=True, timeout=35)
        if baseline != snapshot():
            raise RuntimeError('archive or local data changed during '+phase)
        print('LA02 verified', len(baseline), 'protected paths unchanged after', phase, flush=True)
    print('LA02 rollback storage SHA-256', LEGACY_SHA256, flush=True)


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--vault', type=Path, default=root/'packaging/PersonalSyncVault.swift',
                        help='Read-only Swift source supplied by LA-05')
    parser.add_argument('--legacy-vault', type=Path,
                        help='Also run the upgrade/rollback probe against VaultStore.swift from 373eec84')
    parser.add_argument('--roles-only', action='store_true', help='Only run archive/personal directory separation')
    args = parser.parse_args()
    if args.roles_only and args.legacy_vault:
        parser.error('Use --roles-only without --legacy-vault')
    if platform.system() != 'Darwin':
        parser.error('Requires the macOS SDK')
    if not args.vault.is_file() or args.vault.name != 'PersonalSyncVault.swift':
        parser.error('Pass --vault /path/to/LA-05/packaging/PersonalSyncVault.swift')
    source = args.vault.read_bytes()
    print('LA-05 source SHA-256', hashlib.sha256(source).hexdigest(), flush=True)
    with tempfile.TemporaryDirectory(prefix='StorePersonal-') as tmp:
        base = Path(tmp).resolve()
        # Snapshot just this input. Never write to the other checkout.
        backend = base / args.vault.name
        backend.write_bytes(source)
        tool = base/'PersonalFolderCheck'
        files = ['VaultStore','StoreFolderAccess','StorePersonalFolders','StorePersonalBridge']
        subprocess.run(['swiftc', '-parse-as-library', '-target', platform.machine()+'-apple-macos11.0',
                        '-D', 'MAC_APP_STORE', '-D', 'STORE_PERSONAL_TEST', '-strict-concurrency=complete',
                        '-module-cache-path', base/'cache', *[root/'packaging'/(f+'.swift') for f in files],
                        backend, root/'tests/StorePersonalAccess.swift', root/'tests/StoreFolderRoles.swift',
                        '-o', tool], check=True, timeout=120)
        roles = base/'StorePersonal-roles'
        roles.mkdir()
        subprocess.run([tool, roles, 'roles'], check=True, timeout=35)
        retained = base/'StorePersonal-restored-time'
        retained.mkdir()
        subprocess.run([tool, retained, 'retained-time'], check=True, timeout=35)
        if not args.roles_only:
            for phase in ('seed','reopen'):
                subprocess.run([tool,base,phase], check=True, timeout=35)
        if args.legacy_vault:
            ledger_cycle(base, root, tool, args.legacy_vault)
        print('LA-02 local CLI passed. No external security scope or iCloud account was exercised.')


if __name__ == '__main__':
    main()
