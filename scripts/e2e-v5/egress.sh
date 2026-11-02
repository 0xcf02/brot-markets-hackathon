#!/bin/bash
# Purpose: proof, not configuration, that the stack's unit cannot reach anything but loopback (Sprint 36 lane s36b's
#          fix round, M2): a probe process is put into the unit's own cgroup, where systemd's IPAddressDeny=any /
#          IPAddressAllow=localhost BPF filter applies, and connects to this machine's own non-loopback address. Allowed
#          traffic would be answered at once ("Connection refused", nothing listens there) or connect; a filtered packet is
#          dropped (a timeout) or refused by the kernel ("Operation not permitted"). The probe leaves the machine never:
#          the address is WSL's own eth0. Also fails when the unit's journal says systemd started it without the BPF
#          firewall ("BPF firewalling not supported").
# Version: 0.1.0
# Sprint:  36 (pre-beta verification), lane s36b
# Usage:   scripts/e2e-v5/egress.sh [unit]   (exit 0: enforced; 1: not enforced or not checked)
set -u
unit=${1:-bt-s36b-stack}
cg="/sys/fs/cgroup/system.slice/$unit.service"
[ -d "$cg" ] || { echo "egress: NOT CHECKED (no cgroup for $unit)"; exit 1; }
if sudo -n journalctl -q -u "$unit" --since "-12h" 2>/dev/null | grep -qi "BPF firewalling not supported"; then
  echo "egress: NOT ENFORCED (the journal says systemd started $unit without its BPF firewall)"; exit 1
fi
# An address on a real interface (eth0 on WSL), never one WSL puts on lo (10.255.255.254, its DNS tunnel).
ip=$(ip -4 -o addr show scope global 2>/dev/null | awk '$2 != "lo" {print $4}' | cut -d/ -f1 | head -1)
[ -n "$ip" ] || { echo "egress: NOT CHECKED (no non-loopback address on this machine)"; exit 1; }
# A root shell joins the unit's cgroup, then tries the connect; its answer, as text.
out=$(sudo -n sh -c "echo \$\$ > '$cg/cgroup.procs' && timeout 3 bash -c 'exec 3<>/dev/tcp/$ip/4309' 2>&1; echo rc=\$?" 2>&1)
case "$out" in
  *"Operation not permitted"*|*rc=124*) echo "egress: enforced (a connect from inside $unit to this machine's $ip was dropped)"; exit 0 ;;
  *) echo "egress: NOT ENFORCED (a connect from inside $unit to $ip answered: $(tr '\n' ' ' <<<"$out"))"; exit 1 ;;
esac
