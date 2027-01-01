#!/bin/bash
set -euo pipefail
work=$1
mkdir -p "$work/phone-test"
cp mobile27/viewer28.go.txt "$work/phone-test/viewer28.go"
cp mobile27/viewer28_test.go.txt "$work/phone-test/viewer28_test.go"
go test -mod=mod -modfile="$work/build.mod" -count=1 -v "$work/phone-test/viewer28.go" "$work/phone-test/viewer28_test.go"
