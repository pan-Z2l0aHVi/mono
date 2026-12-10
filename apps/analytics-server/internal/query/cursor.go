package query

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"
)

var errInvalidCursor = errors.New("invalid pagination cursor")

type rollupCursor struct {
	Bucket time.Time `json:"b"`
	App    string    `json:"a"`
	Event  string    `json:"e"`
}

type eventCursor struct {
	ClientTSMs    int64  `json:"t"`
	CanonicalHash string `json:"h"`
}

func encodeRollupCursor(c rollupCursor) (string, error) {
	c.Bucket = c.Bucket.UTC()
	raw, err := json.Marshal(c)
	if err != nil {
		return "", fmt.Errorf("encode rollup cursor: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func decodeRollupCursor(encoded string, granularity RollupGranularity) (*rollupCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errInvalidCursor
	}
	var c rollupCursor
	if err := decodeStrictJSON(raw, &c); err != nil {
		return nil, errInvalidCursor
	}
	if c.Bucket.IsZero() {
		return nil, errInvalidCursor
	}
	c.Bucket = c.Bucket.UTC()
	switch granularity {
	case Granularity1h:
		if c.Bucket.Minute() != 0 || c.Bucket.Second() != 0 || c.Bucket.Nanosecond() != 0 {
			return nil, errInvalidCursor
		}
	case Granularity1d:
		if c.Bucket.Hour() != 0 || c.Bucket.Minute() != 0 || c.Bucket.Second() != 0 || c.Bucket.Nanosecond() != 0 {
			return nil, errInvalidCursor
		}
	default:
		return nil, errInvalidCursor
	}
	return &c, nil
}

func encodeEventCursor(c eventCursor) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", fmt.Errorf("encode event cursor: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func decodeEventCursor(encoded string) (*eventCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errInvalidCursor
	}
	var c eventCursor
	if err := decodeStrictJSON(raw, &c); err != nil {
		return nil, errInvalidCursor
	}
	if c.ClientTSMs < 0 || c.CanonicalHash == "" {
		return nil, errInvalidCursor
	}
	return &c, nil
}

func decodeStrictJSON(raw []byte, dst any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return errInvalidCursor
	}
	return nil
}
