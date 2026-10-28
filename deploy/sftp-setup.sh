#!/usr/bin/env bash
# SFTP access for customers (FileZilla, WinSCP, VS Code): SFTPGo on port 2022, signing people in through Tree Host.
# install.sh runs this; run it alone to add SFTP to a machine that's already set up:
#   sudo bash /opt/tree-host/deploy/sftp-setup.sh
# Safe to run again: it only fills in what's missing and rewrites SFTPGo's settings.
#
# How it fits together: SFTPGo (github.com/drakkan/sftpgo, open source) does the SFTP protocol. On every login it
# asks Tree Host (POST /api/internal/sftp-auth, this machine only, with a shared secret) whether the password is
# right, and Tree Host answers with the server's folder (the user is locked inside it), read or read-write, and how
# much disk the plan has left. See src/sftp.js.
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo: sudo bash $0"; exit 1; fi

ENV_FILE=/etc/tree-host.env
setting() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
put() { # put NAME VALUE: sets NAME in /etc/tree-host.env, adding the line if it isn't there
  if grep -qE "^#?$1=" "$ENV_FILE"; then sed -i -E "s|^#?$1=.*|$1=$2|" "$ENV_FILE"; else printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; fi
}
[ -f "$ENV_FILE" ] || { echo "No $ENV_FILE: run deploy/install.sh first."; exit 1; }

echo "==> SFTP: installing SFTPGo..."
if ! command -v sftpgo >/dev/null; then
  curl -fsSL https://oss.sftpgo.com/apt/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/sftpgo-archive-keyring.gpg
  echo "deb [signed-by=/usr/share/keyrings/sftpgo-archive-keyring.gpg] https://oss.sftpgo.com/apt $(lsb_release -cs) main" > /etc/apt/sources.list.d/sftpgo.list
  apt-get update -y
  apt-get install -y sftpgo
fi

# The secret SFTPGo sends with every login question, so nothing else on this machine can ask.
SECRET=$(setting TREEHOST_SFTP_SECRET)
if [ -z "$SECRET" ]; then
  SECRET=$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)
  put TREEHOST_SFTP_SECRET "$SECRET"
fi
SFTP_PORT=$(setting TREEHOST_SFTP_PORT); SFTP_PORT=${SFTP_PORT:-2022}
[ -n "$(setting TREEHOST_SFTP_PORT)" ] || put TREEHOST_SFTP_PORT "$SFTP_PORT"
if [ -z "$(setting TREEHOST_SFTP_HOST)" ]; then
  DOMAIN=$(setting TREEHOST_PUBLIC_URL | sed -E 's#^https?://##; s#[/:].*$##')
  put TREEHOST_SFTP_HOST "sftp.${DOMAIN:-treehost.online}"
fi
APP_PORT=$(setting TREEHOST_PORT); APP_PORT=${APP_PORT:-8766}
DATA=$(setting TREEHOST_DATA); DATA=${DATA:-/var/lib/tree-host}

echo "==> SFTP: settings..."
mkdir -p /etc/sftpgo/env.d
# Only SFTP is on: no FTP or WebDAV (off by default), and no web admin page (port 0 = off).
cat > /etc/sftpgo/env.d/tree-host.env <<ENV
# Written by /opt/tree-host/deploy/sftp-setup.sh. Edit that script, not this file.
SFTPGO_SFTPD__BINDINGS__0__PORT=$SFTP_PORT
SFTPGO_SFTPD__BINDINGS__0__ADDRESS=
SFTPGO_DATA_PROVIDER__EXTERNAL_AUTH_HOOK=http://127.0.0.1:$APP_PORT/api/internal/sftp-auth?key=$SECRET
SFTPGO_DATA_PROVIDER__EXTERNAL_AUTH_SCOPE=1
SFTPGO_COMMON__ACTIONS__EXECUTE_ON=upload,delete,rename,mkdir,rmdir
SFTPGO_COMMON__ACTIONS__HOOK=http://127.0.0.1:$APP_PORT/api/internal/sftp-event?key=$SECRET
SFTPGO_HTTPD__BINDINGS__0__PORT=0
SFTPGO_COMMON__DEFENDER__ENABLED=true
ENV
chown root:treehost /etc/sftpgo/env.d/tree-host.env
chmod 640 /etc/sftpgo/env.d/tree-host.env

# SFTPGo runs as treehost, the same account the Minecraft containers run as, so files people upload belong to the
# server and files the server writes can be downloaded. It can only reach $DATA and its own folders.
mkdir -p /etc/systemd/system/sftpgo.service.d
cat > /etc/systemd/system/sftpgo.service.d/tree-host.conf <<UNIT
[Service]
User=treehost
Group=treehost
EnvironmentFile=-/etc/sftpgo/env.d/tree-host.env
ReadWritePaths=$DATA
UNIT
for d in /var/lib/sftpgo /srv/sftpgo /var/log/sftpgo; do if [ -d "$d" ]; then chown -R treehost:treehost "$d"; fi; done

echo "==> SFTP: firewall (port $SFTP_PORT)..."
if [ -f /etc/iptables/rules.v4 ] && grep -q -- '-A INPUT -j REJECT' /etc/iptables/rules.v4; then
  rule="-p tcp -m state --state NEW -m tcp --dport $SFTP_PORT -j ACCEPT"
  if ! grep -q -- "-A INPUT $rule" /etc/iptables/rules.v4; then
    sed -i "0,/^-A INPUT -j REJECT/s//-A INPUT $rule
-A INPUT -j REJECT/" /etc/iptables/rules.v4
  fi
  if ! iptables -C INPUT $rule 2>/dev/null; then
    line=$(iptables -L INPUT --line-numbers | awk '$2=="REJECT"{print $1; exit}')
    iptables -I INPUT "${line:-1}" $rule
  fi
  echo "    Also open TCP $SFTP_PORT in the Oracle console (Virtual Cloud Network → Security List)."
elif command -v ufw >/dev/null; then
  ufw allow "$SFTP_PORT/tcp"
fi

systemctl daemon-reload
systemctl enable --quiet sftpgo
systemctl restart sftpgo
# Tree Host reads TREEHOST_SFTP_* when it starts (update.sh restarts it itself, once).
if [ "${1:-}" != "--no-app-restart" ] && systemctl is-active --quiet tree-host; then systemctl restart tree-host; fi
# The SFTP card's "Download FileZilla" button serves the installers put here (src/downloads.js).
mkdir -p "$DATA/downloads/filezilla"
chown treehost:treehost "$DATA/downloads" "$DATA/downloads/filezilla"
echo "    FileZilla downloads: put the plain installers from https://filezilla-project.org/download.php?show_all=1 in $DATA/downloads/filezilla/"
echo "    SFTP is on: $(setting TREEHOST_SFTP_HOST), port $SFTP_PORT. Add an A record for $(setting TREEHOST_SFTP_HOST) pointing at this server."
