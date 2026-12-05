/**
 * Purpose: whether a local TCP port is listened on by a given process (Linux, the proc filesystem), so a surfnet that answers on a port is
 *          known to be OUR child and not another run's. CI's two runners share one machine and one user: two Surfpool steps that
 *          start at the same moment both find the same port free, one child fails to bind, and its health check then answers
 *          from the other run's surfnet (Sprint 56's first CI run: `UpgradeAuthorityMismatch` in one job, a closed socket in the
 *          other, at the same second). On a system without `/proc/net/tcp` it answers true, as before this check.
 * Version: 0.1.0
 * Sprint:  56 (the orchestrator, after CI run 47470755749)
 */
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";

/** The socket inodes listening on 127.0.0.1:`port` (state 0A, LISTEN), from `/proc/net/tcp`. */
function listeningInodes(port: number): Set<string> {
  const local = `0100007F:${port.toString(16).toUpperCase().padStart(4, "0")}`;
  const inodes = new Set<string>();
  for (const line of readFileSync("/proc/net/tcp", "utf8").split("\n").slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols[1] === local && cols[3] === "0A" && cols[9]) inodes.add(cols[9]);
  }
  return inodes;
}

/** True when process `pid` holds a socket listening on 127.0.0.1:`port` (or when `/proc` cannot tell). */
export function ownsPort(pid: number | undefined, port: number): boolean {
  if (!existsSync("/proc/net/tcp")) return true;
  if (pid === undefined) return false;
  const inodes = listeningInodes(port);
  if (inodes.size === 0) return false;
  let fds: string[];
  try {
    fds = readdirSync(`/proc/${pid}/fd`);
  } catch {
    return false;
  }
  for (const fd of fds) {
    try {
      const target = readlinkSync(`/proc/${pid}/fd/${fd}`);
      const inode = /^socket:\[(\d+)\]$/.exec(target)?.[1];
      if (inode && inodes.has(inode)) return true;
    } catch {
      // the descriptor closed while we read
    }
  }
  return false;
}
