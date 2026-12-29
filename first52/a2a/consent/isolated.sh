#!/usr/bin/env bash
# Run only a local lab, with two fixed upstream files and an existing Python venv.
set -euo pipefail
umask 077
if [[ $# -ne 2 ]]; then
  printf '%s\n' 'Usage: bash isolated.sh /path/to/lab-venv /path/to/upstream/client' >&2
  exit 2
fi
code=$(cd -P -- "$(dirname -- "$0")" && pwd)
venv=$(cd -P -- "$1" && pwd)
upstream=$(cd -P -- "$2" && pwd)
if [[ "$venv" == / || "$venv" == "$HOME" || ! -f "$venv/pyvenv.cfg" || ! -x "$venv/bin/python" ]]; then
  printf '%s\n' 'Choose a dedicated Python virtual environment.' >&2
  exit 2
fi
for file in "$upstream/eentent-agent.py" "$upstream/eentent-agent.json" "$code"/{contact_lab,run_lab,test_lab}.py; do
  if [[ -L "$file" || ! -f "$file" ]]; then
    printf '%s\n' 'Expected regular lab and release files.' >&2
    exit 2
  fi
done
ulimit -t 55
ulimit -f 8192
exec bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind "$venv" /venv \
  --ro-bind "$upstream/eentent-agent.py" /upstream/eentent-agent.py \
  --ro-bind "$upstream/eentent-agent.json" /upstream/eentent-agent.json \
  --ro-bind "$code/contact_lab.py" /code/contact_lab.py \
  --ro-bind "$code/run_lab.py" /code/run_lab.py \
  --ro-bind "$code/test_lab.py" /code/test_lab.py \
  --dev /dev --proc /proc --tmpfs /tmp --dir /tmp/home \
  --setenv HOME /tmp/home --setenv LANG C.UTF-8 --setenv PATH /venv/bin:/usr/bin \
  --setenv PYTHONDONTWRITEBYTECODE 1 --setenv TMPDIR /tmp --chdir /code \
  /usr/bin/bash -ec 'python -IB test_lab.py -q && exec python -IB run_lab.py'
