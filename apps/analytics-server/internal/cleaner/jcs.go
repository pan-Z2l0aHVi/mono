package cleaner

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

const maxJCSDepth = 64

var (
	ErrInvalidJSON      = errors.New("invalid json")
	ErrInvalidNumber    = errors.New("invalid jcs number")
	ErrInvalidSurrogate = errors.New("invalid utf-16 surrogate")
	ErrDepthExceeded    = errors.New("json nesting depth exceeded")
	ErrNotJSONObject    = errors.New("payload root must be a json object")
)

// CanonicalizeJSONObject validates that raw is a valid UTF-8 JSON object without
// unpaired UTF-16 surrogates or non-finite numbers, and returns its RFC 8785 (JCS)
// canonical form along with the parsed top-level map.
func CanonicalizeJSONObject(raw []byte) ([]byte, map[string]any, error) {
	val, err := parseStrictJSON(raw)
	if err != nil {
		return nil, nil, err
	}
	obj, ok := val.(map[string]any)
	if !ok {
		return nil, nil, ErrNotJSONObject
	}
	var buf bytes.Buffer
	buf.Grow(len(raw))
	if err := writeCanonicalValue(&buf, obj); err != nil {
		return nil, nil, err
	}
	return buf.Bytes(), obj, nil
}

// CanonicalizeJSON returns the RFC 8785 (JCS) canonical form of any valid JSON value.
func CanonicalizeJSON(raw []byte) ([]byte, error) {
	val, err := parseStrictJSON(raw)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.Grow(len(raw))
	if err := writeCanonicalValue(&buf, val); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func writeCanonicalValue(buf *bytes.Buffer, v any) error {
	switch val := v.(type) {
	case nil:
		buf.WriteString("null")
	case bool:
		if val {
			buf.WriteString("true")
		} else {
			buf.WriteString("false")
		}
	case float64:
		s, err := formatES6Number(val)
		if err != nil {
			return err
		}
		buf.WriteString(s)
	case string:
		writeCanonicalString(buf, val)
	case []any:
		buf.WriteByte('[')
		for i, elem := range val {
			if i > 0 {
				buf.WriteByte(',')
			}
			if err := writeCanonicalValue(buf, elem); err != nil {
				return err
			}
		}
		buf.WriteByte(']')
	case map[string]any:
		keys := make([]string, 0, len(val))
		for k := range val {
			keys = append(keys, k)
		}
		slices.SortFunc(keys, compareUTF16)
		buf.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				buf.WriteByte(',')
			}
			writeCanonicalString(buf, k)
			buf.WriteByte(':')
			if err := writeCanonicalValue(buf, val[k]); err != nil {
				return err
			}
		}
		buf.WriteByte('}')
	default:
		return fmt.Errorf("%w: unsupported type %T", ErrInvalidJSON, v)
	}
	return nil
}

func compareUTF16(a, b string) int {
	if a == b {
		return 0
	}
	ua := utf16.Encode([]rune(a))
	ub := utf16.Encode([]rune(b))
	return slices.Compare(ua, ub)
}

func writeCanonicalString(buf *bytes.Buffer, s string) {
	buf.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			buf.WriteString(`\"`)
		case '\\':
			buf.WriteString(`\\`)
		case '\b':
			buf.WriteString(`\b`)
		case '\t':
			buf.WriteString(`\t`)
		case '\n':
			buf.WriteString(`\n`)
		case '\f':
			buf.WriteString(`\f`)
		case '\r':
			buf.WriteString(`\r`)
		default:
			if r >= 0 && r < 0x20 {
				fmt.Fprintf(buf, `\u%04x`, r)
			} else {
				buf.WriteRune(r)
			}
		}
	}
	buf.WriteByte('"')
}

// formatES6Number formats a finite IEEE 754 float64 according to ECMA-262 Number::toString
// (as required by RFC 8785 Section 3.2.2.3).
func formatES6Number(f float64) (string, error) {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return "", ErrInvalidNumber
	}
	if f == 0 {
		return "0", nil
	}
	neg := f < 0
	if neg {
		f = -f
	}

	raw := strconv.FormatFloat(f, 'e', -1, 64)
	eIdx := strings.IndexByte(raw, 'e')
	if eIdx < 0 {
		return "", fmt.Errorf("%w: unexpected float format %q", ErrInvalidNumber, raw)
	}
	mantissa := raw[:eIdx]
	exp, err := strconv.Atoi(raw[eIdx+1:])
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrInvalidNumber, err)
	}

	digits := strings.ReplaceAll(mantissa, ".", "")
	digits = strings.TrimRight(digits, "0")
	if digits == "" {
		return "0", nil
	}

	k := len(digits)
	n := exp + 1

	var out string
	switch {
	case k <= n && n <= 21:
		out = digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		out = digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		out = "0." + strings.Repeat("0", -n) + digits
	default:
		sign := "+"
		eVal := n - 1
		if eVal < 0 {
			sign = "-"
			eVal = -eVal
		}
		if k == 1 {
			out = digits + "e" + sign + strconv.Itoa(eVal)
		} else {
			out = digits[:1] + "." + digits[1:] + "e" + sign + strconv.Itoa(eVal)
		}
	}

	if neg {
		return "-" + out, nil
	}
	return out, nil
}

type jsonParser struct {
	data []byte
	pos  int
}

func parseStrictJSON(raw []byte) (any, error) {
	if len(raw) == 0 || !utf8.Valid(raw) {
		return nil, ErrInvalidJSON
	}
	p := &jsonParser{data: raw}
	p.skipWS()
	val, err := p.parseValue(0)
	if err != nil {
		return nil, err
	}
	p.skipWS()
	if p.pos != len(p.data) {
		return nil, ErrInvalidJSON
	}
	return val, nil
}

func (p *jsonParser) skipWS() {
	for p.pos < len(p.data) {
		switch p.data[p.pos] {
		case ' ', '\t', '\n', '\r':
			p.pos++
		default:
			return
		}
	}
}

func (p *jsonParser) parseValue(depth int) (any, error) {
	if depth > maxJCSDepth {
		return nil, ErrDepthExceeded
	}
	if p.pos >= len(p.data) {
		return nil, ErrInvalidJSON
	}
	switch p.data[p.pos] {
	case '{':
		return p.parseObject(depth + 1)
	case '[':
		return p.parseArray(depth + 1)
	case '"':
		return p.parseString()
	case 't':
		if bytes.HasPrefix(p.data[p.pos:], []byte("true")) {
			p.pos += 4
			return true, nil
		}
		return nil, ErrInvalidJSON
	case 'f':
		if bytes.HasPrefix(p.data[p.pos:], []byte("false")) {
			p.pos += 5
			return false, nil
		}
		return nil, ErrInvalidJSON
	case 'n':
		if bytes.HasPrefix(p.data[p.pos:], []byte("null")) {
			p.pos += 4
			return nil, nil
		}
		return nil, ErrInvalidJSON
	case '-', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9':
		return p.parseNumber()
	default:
		return nil, ErrInvalidJSON
	}
}

func (p *jsonParser) parseObject(depth int) (map[string]any, error) {
	p.pos++ // '{'
	p.skipWS()
	obj := make(map[string]any)
	if p.pos < len(p.data) && p.data[p.pos] == '}' {
		p.pos++
		return obj, nil
	}
	for {
		p.skipWS()
		if p.pos >= len(p.data) || p.data[p.pos] != '"' {
			return nil, ErrInvalidJSON
		}
		key, err := p.parseString()
		if err != nil {
			return nil, err
		}
		p.skipWS()
		if p.pos >= len(p.data) || p.data[p.pos] != ':' {
			return nil, ErrInvalidJSON
		}
		p.pos++
		p.skipWS()
		val, err := p.parseValue(depth)
		if err != nil {
			return nil, err
		}
		obj[key] = val
		p.skipWS()
		if p.pos >= len(p.data) {
			return nil, ErrInvalidJSON
		}
		if p.data[p.pos] == '}' {
			p.pos++
			return obj, nil
		}
		if p.data[p.pos] != ',' {
			return nil, ErrInvalidJSON
		}
		p.pos++
	}
}

func (p *jsonParser) parseArray(depth int) ([]any, error) {
	p.pos++ // '['
	p.skipWS()
	arr := make([]any, 0)
	if p.pos < len(p.data) && p.data[p.pos] == ']' {
		p.pos++
		return arr, nil
	}
	for {
		p.skipWS()
		val, err := p.parseValue(depth)
		if err != nil {
			return nil, err
		}
		arr = append(arr, val)
		p.skipWS()
		if p.pos >= len(p.data) {
			return nil, ErrInvalidJSON
		}
		if p.data[p.pos] == ']' {
			p.pos++
			return arr, nil
		}
		if p.data[p.pos] != ',' {
			return nil, ErrInvalidJSON
		}
		p.pos++
	}
}

func (p *jsonParser) parseString() (string, error) {
	p.pos++ // '"'
	var b strings.Builder
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		if c == '"' {
			p.pos++
			return b.String(), nil
		}
		if c < 0x20 {
			return "", ErrInvalidJSON
		}
		if c == '\\' {
			p.pos++
			if p.pos >= len(p.data) {
				return "", ErrInvalidJSON
			}
			esc := p.data[p.pos]
			p.pos++
			switch esc {
			case '"', '\\', '/':
				b.WriteByte(esc)
			case 'b':
				b.WriteByte('\b')
			case 'f':
				b.WriteByte('\f')
			case 'n':
				b.WriteByte('\n')
			case 'r':
				b.WriteByte('\r')
			case 't':
				b.WriteByte('\t')
			case 'u':
				u1, err := p.parseHex4()
				if err != nil {
					return "", err
				}
				if u1 >= 0xD800 && u1 <= 0xDBFF {
					if p.pos+2 > len(p.data) || p.data[p.pos] != '\\' || p.data[p.pos+1] != 'u' {
						return "", ErrInvalidSurrogate
					}
					p.pos += 2
					u2, err := p.parseHex4()
					if err != nil {
						return "", err
					}
					if u2 < 0xDC00 || u2 > 0xDFFF {
						return "", ErrInvalidSurrogate
					}
					r := utf16.DecodeRune(rune(u1), rune(u2))
					b.WriteRune(r)
				} else if u1 >= 0xDC00 && u1 <= 0xDFFF {
					return "", ErrInvalidSurrogate
				} else {
					b.WriteRune(rune(u1))
				}
			default:
				return "", ErrInvalidJSON
			}
			continue
		}
		r, size := utf8.DecodeRune(p.data[p.pos:])
		if r == utf8.RuneError && size == 1 {
			return "", ErrInvalidJSON
		}
		b.WriteRune(r)
		p.pos += size
	}
	return "", ErrInvalidJSON
}

func (p *jsonParser) parseHex4() (uint16, error) {
	if p.pos+4 > len(p.data) {
		return 0, ErrInvalidJSON
	}
	var val uint16
	for i := range 4 {
		c := p.data[p.pos+i]
		var d uint16
		switch {
		case c >= '0' && c <= '9':
			d = uint16(c - '0')
		case c >= 'a' && c <= 'f':
			d = uint16(c-'a') + 10
		case c >= 'A' && c <= 'F':
			d = uint16(c-'A') + 10
		default:
			return 0, ErrInvalidJSON
		}
		val = (val << 4) | d
	}
	p.pos += 4
	return val, nil
}

func (p *jsonParser) parseNumber() (float64, error) {
	start := p.pos
	if p.pos < len(p.data) && p.data[p.pos] == '-' {
		p.pos++
	}
	if p.pos >= len(p.data) {
		return 0, ErrInvalidJSON
	}
	if p.data[p.pos] == '0' {
		p.pos++
	} else if p.data[p.pos] >= '1' && p.data[p.pos] <= '9' {
		for p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '9' {
			p.pos++
		}
	} else {
		return 0, ErrInvalidJSON
	}

	if p.pos < len(p.data) && p.data[p.pos] == '.' {
		p.pos++
		fracStart := p.pos
		for p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '9' {
			p.pos++
		}
		if p.pos == fracStart {
			return 0, ErrInvalidJSON
		}
	}

	if p.pos < len(p.data) && (p.data[p.pos] == 'e' || p.data[p.pos] == 'E') {
		p.pos++
		if p.pos < len(p.data) && (p.data[p.pos] == '+' || p.data[p.pos] == '-') {
			p.pos++
		}
		expStart := p.pos
		for p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '9' {
			p.pos++
		}
		if p.pos == expStart {
			return 0, ErrInvalidJSON
		}
	}

	numStr := string(p.data[start:p.pos])
	f, err := strconv.ParseFloat(numStr, 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, ErrInvalidNumber
	}
	return f, nil
}
