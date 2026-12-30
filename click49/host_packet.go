package main

// Host/1 is carried inside a signed, encrypted Click49 line. Ordinary text
// stays readable by 5.2.16, including on computers that have no model.
import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"strings"
	"unicode/utf8"
)

const hostHeader = "ALH1:"
const hostRetention = int64(7 * 24 * 60 * 60)

var (
	errHostInput    = errors.New("invalid host message")
	errHostLocal    = errors.New("host service not available")
	errHostDenied   = errors.New("not authorized for this contact")
	errHostPin      = errors.New("recheck this pairing")
	errHostConflict = errors.New("idempotency key used with different content")
	errHostQuota    = errors.New("host storage limit reached")
	errHostPending  = errors.New("message already dispatched")
	hostLabel       = regexp.MustCompile("^[a-z][a-z0-9_.-]{0,63}$")
	hostResource    = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$")
)

// IDs for receipts and decisions are the digest of the authenticated parent
// line. Requests carry no commands, paths, environment or transport details.
type hostPacket struct {
	Kind       string          `json:"kind"`
	Text       string          `json:"text,omitempty"`
	Event      string          `json:"event,omitempty"`
	Data       json.RawMessage `json:"data,omitempty"`
	Capability string          `json:"capability,omitempty"`
	Resource   string          `json:"resource,omitempty"`
	Parent     string          `json:"parent,omitempty"`
	Stage      string          `json:"stage,omitempty"`
	Until      int64           `json:"until,omitempty"`
	Size       int64           `json:"size,omitempty"`
	Digest     string          `json:"sha256,omitempty"`
}

func strictHostJSON(b []byte, dst any) error {
	if !utf8.Valid(b) {
		return errHostInput
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil || dec.Decode(new(any)) != io.EOF {
		return errHostInput
	}
	// JSON duplicate fields are ambiguous across programming languages.
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	return hostTokens(d, 0)
}

func hostTokens(d *json.Decoder, depth int) error {
	if depth > 18 {
		return errHostInput
	}
	t, e := d.Token()
	if e != nil {
		return errHostInput
	}
	if t != json.Delim('{') && t != json.Delim('[') {
		return nil
	}
	seen := map[string]bool{}
	for d.More() {
		if t == json.Delim('{') {
			key, er := d.Token()
			k, ok := key.(string)
			if er != nil || !ok || seen[strings.ToLower(k)] {
				return errHostInput
			}
			seen[strings.ToLower(k)] = true
		}
		if err := hostTokens(d, depth+1); err != nil {
			return err
		}
	}
	_, e = d.Token()
	if e != nil {
		return errHostInput
	}
	return nil
}

func (p hostPacket) line(now int64) (string, error) {
	// Restrict each kind to its own fields. Never interpret ordinary text or
	// an event as an instruction, an approval, a connection probe or a receipt.
	x := p
	x.Kind = ""
	ok := false
	switch p.Kind {
	case "text":
		msg, e := hostText(strings.NewReader(p.Text))
		ok = e == nil && msg == p.Text && !strings.HasPrefix(strings.TrimSpace(msg), hostHeader) && !strings.HasPrefix(strings.TrimSpace(msg), linkHeader) && !strings.HasPrefix(strings.TrimSpace(msg), probePrefix)
		x.Text = ""
	case "data", "event":
		ok = len(p.Data) > 0 && json.Valid(p.Data)
		if p.Kind == "event" {
			ok = ok && hostLabel.MatchString(p.Event)
			x.Event = ""
		}
		x.Data = nil
	case "file.offer":
		ok = hostResource.MatchString(p.Resource) && digestLink(p.Digest) && p.Size >= 0 && p.Size <= 1<<30 && p.Until > now && p.Until <= now+hostRetention
		x.Resource = ""
		x.Digest = ""
		x.Size = 0
		x.Until = 0
	case "cap.request":
		ok = hostLabel.MatchString(p.Capability) && hostResource.MatchString(p.Resource) && p.Until > now && p.Until <= now+hostRetention
		x.Capability = ""
		x.Resource = ""
		x.Until = 0
	case "cap.decision":
		ok = digestLink(p.Parent) && (p.Stage == "accepted" || p.Stage == "declined")
		x.Parent = ""
		x.Stage = ""
	case "cap.result":
		ok = digestLink(p.Parent) && len(p.Data) > 0 && json.Valid(p.Data)
		x.Parent = ""
		x.Data = nil
	case "receipt":
		ok = digestLink(p.Parent) && (p.Stage == "program_processed" || p.Stage == "operation_completed")
		x.Parent = ""
		x.Stage = ""
	case "presence":
		ok = (p.Stage == "available" || p.Stage == "away") && p.Until > now && p.Until <= now+300
		x.Stage = ""
		x.Until = 0
	}
	if !ok || x.Text != "" || x.Event != "" || x.Data != nil || x.Capability != "" || x.Resource != "" ||
		x.Parent != "" || x.Stage != "" || x.Until != 0 || x.Size != 0 || x.Digest != "" {
		return "", errHostInput
	}
	if p.Kind == "text" {
		return p.Text, nil
	}
	raw, e := json.Marshal(p)
	if e != nil || len(raw)+len(hostHeader) > 1400 {
		return "", errHostInput
	}
	var check hostPacket
	if strictHostJSON(raw, &check) != nil {
		return "", errHostInput
	}
	return hostHeader + string(raw), nil
}

func parseHostLine(s string, at int64) (hostPacket, error) {
	if !strings.HasPrefix(s, hostHeader) {
		if s == "" || len(s) > 1400 || !utf8.ValidString(s) || strings.IndexByte(s, 0) >= 0 {
			return hostPacket{}, errHostInput
		}
		return hostPacket{Kind: "text", Text: s}, nil
	}
	var p hostPacket
	if strictHostJSON([]byte(s[len(hostHeader):]), &p) != nil || p.Kind == "text" {
		return hostPacket{}, errHostInput
	}
	want, err := p.line(at)
	if err != nil || want != s {
		return hostPacket{}, errHostInput
	}
	return p, nil
}
