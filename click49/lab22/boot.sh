#!/bin/bash
# Ephemeral GitHub runner only. All power operations run inside the guest.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux && "$LAB" == reboot ]]
umask 077
d=$(mktemp -d "$RUNNER_TEMP/boot22.XXXX")
mkdir "$d/seed"
CGO_ENABLED=0 go build -trimpath -mod=readonly -ldflags="-s -w" -o "$d/seed/agentlink-host" .
cp link-workspace@.service lab22/check-guest.sh "$d/seed/"
cd "$d"
curl --retry 2 -fsSL https://cloud-images.ubuntu.com/minimal/releases/noble/release/ubuntu-24.04-minimal-cloudimg-amd64.img -o disk.img
echo '998917f30f02a11770923b651ee0b8526b54096b375981b4b3d1fbf232e59b60  disk.img' | sha256sum -c -
printf 'instance-id: lab22\nlocal-hostname: lab22\n' > seed/meta-data
cat > seed/user-data <<'INIT'
#!/bin/bash
set -eu
trap 'echo "LINK22 guest setup failed at $LINENO" >/dev/ttyS0' ERR
mkdir /mnt/seed22
mount -o ro /dev/sr0 /mnt/seed22
cd /mnt/seed22
install agentlink-host /usr/local/bin/link-workspace-host
ln -s /usr/local/bin/link-workspace-host /usr/local/bin/agentlink-host
install -m644 link-workspace@.service /etc/systemd/system/
install check-guest.sh /usr/local/bin/check-guest
for u in linka linkb;do
 useradd -m -s /usr/sbin/nologin "$u"
 runuser -u "$u" -- /usr/local/bin/agentlink-host once init >/dev/null
 systemctl enable --now "link-workspace@$u.service"
done
cat >/etc/systemd/system/verify-link.service <<'UNIT'
[Unit]
After=network-online.target link-workspace@linka.service link-workspace@linkb.service
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/check-guest
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable verify-link.service
systemctl start --no-block verify-link.service
INIT
genisoimage -quiet -output seed.iso -volid cidata -joliet -rock seed
qemu-img resize disk.img +600M
[[ -c /dev/kvm ]]
sudo chgrp "$(id -gn)" /dev/kvm
timeout 570 qemu-system-x86_64 -accel kvm -cpu host -smp 2 -m 1024 -display none -serial file:console.log -monitor none -netdev user,id=n0 -device virtio-net-pci,netdev=n0 -drive file=disk.img,if=virtio,format=qcow2 -cdrom seed.iso &
vm=$!
trap 'kill "$vm" 2>/dev/null || true;wait "$vm" || true' EXIT
for i in {1..280}; do
 if grep -q 'LINK22 .*\(failed\|REBOOT_PASS\)' console.log 2>/dev/null;then break;fi
 sleep 2
done
grep -o 'LINK22 [a-zA-Z0-9_ .-]*' console.log |tail -10 || true
grep -q 'LINK22 REBOOT_PASS' console.log
