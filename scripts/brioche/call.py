#!/usr/bin/env python3
"""Purpose: one call to Brioche's agent door, run on the server as root through scripts/brioche/call.sh. It reads the agent
token from /etc/brot-markets/brioche.env (or its _FILE), takes the partner's wallet from BRIOCHE_MEMBERS by role, and
prints the HTTP status and the JSON answer. The token is never printed, logged or passed on a command line.
Version: 0.1.0 · Sprint: Brioche access for the partners' Claude, 2026-11-12."""
import base64, json, os, re, sys, urllib.error, urllib.request

ENVF = "/etc/brot-markets/brioche.env"
role = os.environ.get("BR_ROLE", "")
method = os.environ.get("BR_METHOD", "GET").upper()
path = os.environ.get("BR_PATH", "")
body_b64 = os.environ.get("BR_BODY_B64", "")

if method not in ("GET", "POST", "PATCH"):
    sys.exit("stop: method must be GET, POST or PATCH (the agent cannot delete)")
if not re.fullmatch(r"[a-z]+(/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9=&_-]*)?", path):
    sys.exit("stop: path must look like boards/<id>, cards/<id>/comments, lists/<id>/cards ...")


def env(name):
    for line in open(ENVF, encoding="utf-8"):
        if line.startswith(name + "="):
            return line.split("=", 1)[1].strip().strip('"')
    return ""


token = env("BRIOCHE_AGENT_TOKEN")
token_file = env("BRIOCHE_AGENT_TOKEN_FILE")
if not token and token_file and os.access(token_file, os.R_OK):
    token = open(token_file, encoding="utf-8").read().strip()
if not token:
    sys.exit("stop: no agent token on this server")

members = [m.split("=", 1) for m in env("BRIOCHE_MEMBERS").split(",") if "=" in m]
wallets = [w.strip() for w, r in members if r.strip().upper() == role.upper()]
if len(wallets) != 1:
    sys.exit("stop: BR_ROLE must be one of: " + ", ".join(sorted({r.strip() for _, r in members})))

url = f"http://127.0.0.1:{env('BRIOCHE_PORT') or '4310'}/internal/brioche/{path}"
data = base64.b64decode(body_b64) if body_b64 else None
req = urllib.request.Request(url, method=method, data=data, headers={
    "Authorization": "Bearer " + token, "X-Brot-Actor": "pretzel:" + wallets[0], "Content-Type": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=20) as r:
        print(r.status, json.dumps(json.load(r), ensure_ascii=False))
except urllib.error.HTTPError as e:
    print(e.code, e.read().decode("utf-8", "replace")[:600])
    sys.exit(1)
