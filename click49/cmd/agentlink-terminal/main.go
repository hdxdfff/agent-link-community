// Console entry point, including Windows packages built without a GUI subsystem.
package main

import (
	"agentlink.local/click49/internal/terminal"
	"os"
)

func main() { os.Exit(terminal.Main(os.Args[1:])) }
