//go:build !windows

package main

func desktop(string) bool { return false }
func newWindow()          {}
