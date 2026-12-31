# Host Readiness Audit

- **Date**: 2026-12-31
- **Target host in spec**: `nyx@100.84.115.25` (headless Debian 13, 2 CPU cores, ~3.7 GB RAM)
- **Audit scope**: Phase 0 readiness check for `002-preflight-mvp`

## Local development environment observed

- OS: Arch Linux, kernel 6.18.71-2-lts
- CPU: 4 cores
- Memory: ~15.7 GB total
- `/mnt/cloud_storage`: absent
- Present tools: `tailscale`, `nft`, `systemctl`
- Missing tools: `podman`, `uidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, `aardvark-dns`, `caddy`, `restic`, `borg`, `quota`, `repquota`

## Result

**Not the target host.** This workspace is a development machine, not the specified 2-core / ~3.7 GB Debian 13 deployment host. Host-level prerequisites required for T061/T086–T092 (rootless Podman and networking packages, user lingering, ext4 `prjquota` on `/mnt/cloud_storage`, nftables policy, Caddy, restic/borg, journal cap) are **not yet verified on the target host**.

The `002-preflight-mvp` slice (T001–T020) is pure control-plane/static inspection and does not require Podman, Caddy, or the target host to run tests. Host readiness must still pass before US2 runtime or demo deployment.

## Follow-up

1. Run the prerequisite commands in `quickstart.md` on `nyx@100.84.115.25`.
2. Record each check result and resolve missing prerequisites in T061/T086–T092.
3. Re-run the full host readiness audit before the demo and before implementing Phase 11 auto-sleep runtime.
