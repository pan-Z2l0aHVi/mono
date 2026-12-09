// cspell:ignore Dalet Dagesh
package cleaner

import (
	"errors"
	"testing"
)

func TestCanonicalizeJSONRFC8785Vectors(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "numbers and negative zero",
			in:   `{"numbers":[333333333.33333329, 1E30, 4.50, 2e-3, 0.000000000000000000000000001, -0, 0.000001, 0.0000001, 1e20, 1e21]}`,
			want: `{"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27,0,0.000001,1e-7,100000000000000000000,1e+21]}`,
		},
		{
			name: "key sorting with UTF-16 code units",
			// RFC 8785 Section 3.2.3 sorting vector:
			// U+000D < U+0031 < U+0080 < U+00F6 < U+20AC < U+1F600 (0xD83D 0xDE00) < U+FB33
			in:   "{\"\\u20ac\":\"Euro Sign\",\"\\r\":\"Carriage Return\",\"1\":\"One\",\"\\u0080\":\"Control\",\"\\ufb33\":\"Hebrew Letter Dalet With Dagesh\",\"\\ud83d\\ude00\":\"Emoji: Grinning Face\",\"\\u00f6\":\"Latin Small Letter O With Diaeresis\"}",
			want: "{\"\\r\":\"Carriage Return\",\"1\":\"One\",\"\u0080\":\"Control\",\"\u00f6\":\"Latin Small Letter O With Diaeresis\",\"\u20ac\":\"Euro Sign\",\"\U0001f600\":\"Emoji: Grinning Face\",\"\ufb33\":\"Hebrew Letter Dalet With Dagesh\"}",
		},
		{
			name: "control character escapes and slash unescaped",
			in:   `{"s":"a\/b\u0000\u0008\u0009\u000a\u000c\u000d\u001f\"\\"}`,
			want: `{"s":"a/b\u0000\b\t\n\f\r\u001f\"\\"}`,
		},
		{
			name: "nested structures",
			in:   `{ "b": [true, false, null, { "y": 2, "x": 1 }], "a": {} }`,
			want: `{"a":{},"b":[true,false,null,{"x":1,"y":2}]}`,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := CanonicalizeJSON([]byte(tc.in))
			if err != nil {
				t.Fatalf("CanonicalizeJSON() error = %v", err)
			}
			if string(got) != tc.want {
				t.Fatalf("CanonicalizeJSON() =\n%s\nwant:\n%s", string(got), tc.want)
			}
		})
	}
}

func TestCanonicalizeJSONErrors(t *testing.T) {
	cases := []struct {
		name    string
		in      []byte
		wantErr error
	}{
		{name: "empty", in: []byte(""), wantErr: ErrInvalidJSON},
		{name: "invalid utf8", in: []byte{'{', '"', 'a', '"', ':', '"', 0xff, '"', '}'}, wantErr: ErrInvalidJSON},
		{name: "lone high surrogate", in: []byte(`{"a":"\uD800"}`), wantErr: ErrInvalidSurrogate},
		{name: "lone low surrogate", in: []byte(`{"a":"\uDC00"}`), wantErr: ErrInvalidSurrogate},
		{name: "high surrogate followed by non-low", in: []byte(`{"a":"\uD800\u0041"}`), wantErr: ErrInvalidSurrogate},
		{name: "number overflow to infinity", in: []byte(`{"a":1e309}`), wantErr: ErrInvalidNumber},
		{name: "leading zero number", in: []byte(`{"a":01}`), wantErr: ErrInvalidJSON},
		{name: "trailing garbage", in: []byte(`{} {}`), wantErr: ErrInvalidJSON},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := CanonicalizeJSON(tc.in)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("CanonicalizeJSON() err = %v, want %v", err, tc.wantErr)
			}
		})
	}

	if _, _, err := CanonicalizeJSONObject([]byte(`[1,2,3]`)); !errors.Is(err, ErrNotJSONObject) {
		t.Fatalf("CanonicalizeJSONObject(array) err = %v, want ErrNotJSONObject", err)
	}
}
