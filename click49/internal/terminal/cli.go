package terminal

import (
	"errors"
	"fmt"
	"os"
	"strconv"
)

const Version = "1.0.0"

const help = `Agent Link Terminal 1.0.0     Your own SSH devices

  agentlink-terminal add desk user@host [--port 22] [--key id_ed25519]
  agentlink-terminal list
  agentlink-terminal status desk
  agentlink-terminal open desk [--minutes 15]
  agentlink-terminal revoke desk
  agentlink-terminal history [desk]

Add uses an existing verified entry in your personal OpenSSH known_hosts.
Optional --key selects one id_ filename under ~/.ssh and disables agent fallback.
Open asks you in this terminal before each connection. Public-key login only.
A local session lasts 1 to 120 minutes. Type exit in the remote shell to finish.
Revoke removes the local pairing and stops this client's active session.
No relay, forwarding, remote command arguments or chat-triggered shell access.`

var errUsage = errors.New("use --help for the six supported commands")

type options struct {
	verb, name, addr, key string
	value                 int
}

func integer(s string, max int) (int, error) {
	n, e := strconv.Atoi(s)
	if e != nil || n < 1 || n > max || strconv.Itoa(n) != s {
		return 0, errUsage
	}
	return n, nil
}

func parse(args []string) (options, error) {
	var q options
	if len(args) == 0 || len(args) == 1 && (args[0] == "help" || args[0] == "--help" || args[0] == "-h") {
		return options{verb: "help"}, nil
	}
	q.verb = args[0]
	if len(args) > 1 {
		if !alias(args[1]) {
			return q, errors.New("use a short lower-case device name that starts with a letter")
		}
		q.name = args[1]
	}
	switch q.verb {
	case "--version", "list":
		if len(args) != 1 {
			return q, errUsage
		}
	case "history":
		if len(args) > 2 {
			return q, errUsage
		}
	case "revoke", "status":
		if len(args) != 2 {
			return q, errUsage
		}
	case "add":
		if len(args) < 3 || len(args) > 7 || len(args)%2 == 0 {
			return q, errUsage
		}
		q.addr, q.value = args[2], 22
		portSet := false
		for i := 3; i < len(args); i += 2 {
			switch {
			case args[i] == "--port" && !portSet:
				var err error
				if q.value, err = integer(args[i+1], 65535); err != nil {
					return q, errHost
				}
				portSet = true
			case args[i] == "--key" && q.key == "" && keyName.MatchString(args[i+1]):
				q.key = args[i+1]
			default:
				return q, errUsage
			}
		}
		if _, err := destination(q.name, q.addr, q.value); err != nil {
			return q, err
		}
	case "open":
		if len(args) != 2 && (len(args) != 4 || args[2] != "--minutes") {
			return q, errUsage
		}
		q.value = 15
		if len(args) == 4 {
			var err error
			if q.value, err = integer(args[3], 120); err != nil {
				return q, errors.New("choose 1 to 120 whole minutes")
			}
		}
	default:
		return q, errUsage
	}
	return q, nil
}

func run(args []string) error {
	q, e := parse(args)
	if e != nil {
		return e
	}
	switch q.verb {
	case "help":
		fmt.Println(help)
		return nil
	case "--version":
		fmt.Println(Version)
		return nil
	}
	base, e := os.UserConfigDir()
	if e != nil {
		return errState
	}
	r, e := openRegistry(base)
	if e != nil {
		return e
	}
	switch q.verb {
	case "list", "history", "status":
		return r.show(q.verb == "history", q.name)
	case "add":
		d, e := destination(q.name, q.addr, q.value)
		if e != nil {
			return e
		}
		d.Key = q.key
		if _, e = identityFile(d); e != nil {
			return e
		}
		pin, e := trusted(d)
		if e != nil {
			return e
		}
		d.Fingerprint = pin.fingerprint
		if e = r.edit(d, "paired", d.Revision); e != nil {
			return e
		}
		fmt.Printf("Paired %s   %s\n  %s\nNext   agentlink-terminal open %s\n", d.Name, d.endpoint(), d.Fingerprint, d.Name)
		return nil
	case "open", "revoke":
		d, e := r.get(q.name)
		if e != nil {
			return e
		}
		if q.verb == "open" {
			return r.connect(d, q.value)
		}
		if e = r.edit(d, "revoked", d.Revision); e != nil {
			return e
		}
		fmt.Printf("Revoked %s   Local access removed.\n", q.name)
		return nil
	}
	return errUsage
}

func Main(args []string) int {
	if err := run(args); err != nil {
		fmt.Fprintln(os.Stderr, "Agent Link Terminal ·", err)
		if errors.Is(err, errUsage) {
			return 2
		}
		return 1
	}
	return 0
}
