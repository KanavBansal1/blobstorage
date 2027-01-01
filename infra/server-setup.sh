#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu server (Oracle Cloud Always Free, ARM "Ampere A1").
# Run as the default "ubuntu" user:  bash server-setup.sh
set -euo pipefail

# Docker
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

# Oracle's Ubuntu images block everything but SSH in iptables. Open HTTP/HTTPS.
# (Also add ingress rules for TCP 80, 443 and UDP 443 in the VCN security list.)
for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p udp --dport 443"; do
  sudo iptables -C INPUT $rule -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 $rule -j ACCEPT
done
sudo apt-get install -y netfilter-persistent iptables-persistent >/dev/null
sudo netfilter-persistent save

mkdir -p ~/blobstorage
echo "Done. Log out and back in (for the docker group), then put .env in ~/blobstorage."
