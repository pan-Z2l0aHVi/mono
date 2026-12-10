package updater

import "testing"

func TestParseStableSemVer(t *testing.T) {
	valid := []struct {
		raw  string
		want SemVer
	}{
		{"0.3.0", SemVer{0, 3, 0}},
		{"v1.2.3", SemVer{1, 2, 3}},
		{" 10.20.30 ", SemVer{10, 20, 30}},
	}
	for _, tc := range valid {
		got, err := ParseStableSemVer(tc.raw)
		if err != nil {
			t.Fatalf("ParseStableSemVer(%q) unexpected error: %v", tc.raw, err)
		}
		if got != tc.want {
			t.Fatalf("ParseStableSemVer(%q) = %+v, want %+v", tc.raw, got, tc.want)
		}
	}

	invalid := []string{
		"",
		"0.3",
		"0.3.0-beta.1",
		"0.3.0-rc.1",
		"0.3.0+build.1",
		"interweave/v0.3.0",
		"abc",
	}
	for _, raw := range invalid {
		if _, err := ParseStableSemVer(raw); err == nil {
			t.Fatalf("ParseStableSemVer(%q) expected error, got nil", raw)
		}
	}
}

func TestParseInterweaveReleaseTag(t *testing.T) {
	// 固化 Web 限流降级路径的稳定版契约：正式版仅匹配 interweave/vX.Y.Z，预发布后缀一律拒绝。
	cases := []struct {
		tag     string
		wantVer SemVer
		wantOK  bool
	}{
		{tag: "interweave/v0.5.0", wantVer: SemVer{0, 5, 0}, wantOK: true},
		{tag: "interweave/v1.4.2", wantVer: SemVer{1, 4, 2}, wantOK: true},
		{tag: "interweave-v0.5.0", wantOK: false},
		{tag: "v1.4.2", wantOK: false},
		{tag: "@greypan/web-ui@0.5.0", wantOK: false},
		{tag: "interweave/v0.5.0-alpha.1", wantOK: false},
		{tag: "interweave/v0.5.0-beta.1", wantOK: false},
		{tag: "interweave/v0.5.0-rc.1", wantOK: false},
		{tag: "interweave/v1.4.2-beta.1", wantOK: false},
		{tag: "interweave/v1.4.2-rc.1", wantOK: false},
		{tag: "interweave/1.4.2", wantOK: false},
		{tag: "interweave/v1.4", wantOK: false},
	}
	for _, tc := range cases {
		got, ok := ParseInterweaveReleaseTag(tc.tag)
		if ok != tc.wantOK || (tc.wantOK && got != tc.wantVer) {
			t.Fatalf("ParseInterweaveReleaseTag(%q) = (%+v, %v), want (%+v, %v)", tc.tag, got, ok, tc.wantVer, tc.wantOK)
		}
	}
}

func TestSemVerCompare(t *testing.T) {
	cases := []struct {
		a, b SemVer
		want int
	}{
		{SemVer{0, 3, 0}, SemVer{0, 3, 0}, 0},
		{SemVer{0, 3, 0}, SemVer{0, 3, 1}, -1},
		{SemVer{0, 3, 1}, SemVer{0, 3, 0}, 1},
		{SemVer{0, 10, 0}, SemVer{0, 2, 9}, 1},
		{SemVer{1, 0, 0}, SemVer{0, 99, 99}, 1},
	}
	for _, tc := range cases {
		if got := tc.a.Compare(tc.b); got != tc.want {
			t.Fatalf("%s.Compare(%s) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}
