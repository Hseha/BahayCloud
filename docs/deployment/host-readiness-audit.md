# Host Readiness Audit

- **Date**: 2027-01-02
- **Target host in spec**: `nyx@100.84.115.25` (Tailscale node `debian`; headless Debian 13, 2 CPU cores, ~3.7 GB RAM)
- **Audit scope**: Direct Tailscale/SSH verification of the target host and comparison with the local development environment

## Target host observed

- **Reachability**: Tailscale node `debian` (`100.84.115.25`) is directly reachable from local node `nyx`; SSH as `nyx` succeeds with BatchMode.
- **OS and hardware**: Debian 13 (trixie), kernel `6.12.122+deb13-amd64`, headless; 2-core Intel Celeron 1037U @ 1.80 GHz; 3.7 GiB RAM; 3.9 GiB swap; both `/` and `/mnt/cloud_storage` are rotational ext4 volumes, with ~423 GB and ~411 GB free respectively.
- **Host controls**: cgroup v2 with `cpu memory pids` delegated to the user slice; AppArmor enabled; subuid/subgid `nyx:100000:65536`; `vm.swappiness=60`, `overcommit_memory=0`, `ip_forward=0`.
- **Present tooling**: `nyx` in `sudo` group (password required; no passwordless sudo verified), nginx `1.26.3-3+deb13u12` (inactive/disabled), MariaDB 11.8.9 (inactive/disabled), PHP 8.4.29, Node 20.19.2 (EOL), Tailscale 1.104.7, FileBrowser v2.0.2 (active), fail2ban (active), UFW (active/enabled), `nft`, `tune2fs`, and build tools (`gcc`, `g++`, `make`, `python3`, `build-essential`).
- **Missing prerequisites**: `podman`, `uidmap`/`newuidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, `aardvark-dns`, Caddy, restic, borg, and `quota`/`repquota`.
- **Host readiness gaps**: `Linger=no` for `nyx`; no active ext4 `prjquota` on `/mnt/cloud_storage` and no `prjquota` in `/etc/fstab`; `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared` absent; legacy files remain at `/mnt/cloud_storage` root; systemd journal usage is 109.1 MB with no `SystemMaxUse` cap; MariaDB bind-address conflict remains (`0.0.0.0` vs `127.0.0.1`); old nginx vhost symlinks remain enabled; PHP upload/cookie/OPcache settings remain unhardened.
- **Firewall**: UFW is active/enabled while `nftables.service` is inactive/disabled and `/etc/nftables.conf` contains default empty chains. The live UFW ruleset could not be verified because `sudo` requires a password.
- **Deployment state**: No BahayCloud files or systemd units exist under `/home/nyx`, `/srv`, `/opt`, or `/var/www`. Existing services are OmniVote maintenance (`8080`/`8081`), FileBrowser (`8082`), Funnel `443`/`8443`, and Serve `10000`. `/` and `/bahaycloud/` return HTTP 503 OmniVote maintenance; `8443` and `10001` timed out; `10000` returned HTTP 200 FileBrowser. No `10001` listener/route exists.
- **Transient observation**: `apt.systemd.daily` was running `apt-get -qq -y -d dist-upgrade` (download-only) during verification; recheck package state after it completes.

## Local development environment observed (2026-12-31)

- OS: Arch Linux, kernel 6.18.71-2-lts
- CPU: 4 cores
- Memory: ~15.7 GB total
- `/mnt/cloud_storage`: absent
- Present tools: `tailscale`, `nft`, `systemctl`
- Missing tools: `podman`, `uidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, `aardvark-dns`, `caddy`, `restic`, `borg`, `quota`, `repquota`

## Result

**Target host is reachable and matches the hardware baseline, but is not ready for deployment.** The P0 blockers in `specs/001-bahaycloud-core-architecture/plan.md` remain open, including rootless Podman and lingering, ext4 `prjquota` and workspace/shared directory separation, a verified inbound host firewall, Caddy, restic/quota tooling, FileBrowser isolation, MariaDB conflict cleanup, journal cap, Node 22 LTS runtime/build images, and scoped privileged access.

The `002-preflight-mvp` slice (T001–T020) is pure control-plane/static inspection and does not require Podman, Caddy, or the target host to run tests. Host readiness must still pass before US2 runtime or demo deployment.

## Follow-up

1. Close the P0 blockers in `specs/001-bahaycloud-core-architecture/plan.md` and tasks T061/T086–T092.
2. Run the updated prerequisites and validation steps in `specs/001-bahaycloud-core-architecture/quickstart.md` on `nyx@100.84.115.25`.
3. Re-run the full host readiness audit before deployment and before implementing Phase 11 auto-sleep runtime.
