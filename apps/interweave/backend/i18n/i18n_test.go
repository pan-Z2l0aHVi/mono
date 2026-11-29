package i18n

import "testing"

func TestResolveTag(t *testing.T) {
	cases := []struct {
		tag  string
		want Locale
	}{
		{"zh", ZhCN},
		{"zh-CN", ZhCN},
		{"zh-Hans", ZhCN},
		{"zh-Hans-CN", ZhCN},
		{"zh-TW", ZhCN},
		{"zh-HK", ZhCN},
		{"zh_CN.UTF-8", ZhCN},
		{"ZH_SG@hans", ZhCN},
		{"zh_CN:en_US", ZhCN},
		{"en", En},
		{"en-US", En},
		{"en_GB.UTF-8", En},
		{"ja-JP", En},
		{"ko-KR", En},
		{"fr_FR.UTF-8", En},
		{"C", En},
		{"POSIX", En},
		{"", En},
		{"en_US:zh_CN", En},
	}

	for _, tc := range cases {
		if got := ResolveTag(tc.tag); got != tc.want {
			t.Errorf("ResolveTag(%q) = %q, want %q", tc.tag, got, tc.want)
		}
	}
}

func TestResolveWithSystem(t *testing.T) {
	if got := ResolveWithSystem(PreferenceZhCN, "en-US"); got != ZhCN {
		t.Fatalf("explicit zh-CN should ignore system tag, got %q", got)
	}
	if got := ResolveWithSystem(PreferenceEn, "zh-CN"); got != En {
		t.Fatalf("explicit en should ignore system tag, got %q", got)
	}
	if got := ResolveWithSystem(PreferenceSystem, "zh-Hans-CN"); got != ZhCN {
		t.Fatalf("system with zh-Hans-CN should resolve zh-CN, got %q", got)
	}
	if got := ResolveWithSystem(PreferenceSystem, "ja-JP"); got != En {
		t.Fatalf("system with ja-JP should resolve en, got %q", got)
	}
}

func TestParseAppleLanguagesOutput(t *testing.T) {
	raw := "(\n    \"zh-Hans-CN\",\n    \"en-US\"\n)\n"
	if got := parseAppleLanguagesOutput(raw); got != "zh-Hans-CN" {
		t.Fatalf("parseAppleLanguagesOutput = %q, want zh-Hans-CN", got)
	}
	if got := parseAppleLanguagesOutput("(\n    en\n)\n"); got != "en" {
		t.Fatalf("parseAppleLanguagesOutput = %q, want en", got)
	}
	if got := parseAppleLanguagesOutput(""); got != "" {
		t.Fatalf("parseAppleLanguagesOutput empty = %q, want empty", got)
	}
}

func TestDetectUnixLocaleFromEnv(t *testing.T) {
	env := map[string]string{
		"LANG":        "en_US.UTF-8",
		"LC_MESSAGES": "zh_CN.UTF-8",
	}
	got := detectUnixLocaleFromEnv(func(k string) string { return env[k] })
	if got != "zh_CN.UTF-8" {
		t.Fatalf("detectUnixLocaleFromEnv = %q, want zh_CN.UTF-8", got)
	}

	cEnv := map[string]string{
		"LC_ALL": "C.UTF-8",
		"LANG":   "zh_CN.UTF-8",
	}
	got = detectUnixLocaleFromEnv(func(k string) string { return cEnv[k] })
	if got != "zh_CN.UTF-8" {
		t.Fatalf("detectUnixLocaleFromEnv should skip C.UTF-8, got %q", got)
	}
}

func TestTranslate(t *testing.T) {
	if got := T(ZhCN, KeyTrayMainWindow); got != "主界面" {
		t.Fatalf("T(ZhCN, KeyTrayMainWindow) = %q", got)
	}
	if got := T(En, KeyTrayMainWindow); got != "Main Window" {
		t.Fatalf("T(En, KeyTrayMainWindow) = %q", got)
	}
	if got := Tf(En, KeyAppDescription, "1.2.3"); got != "Interweave 1.2.3 Desktop App" {
		t.Fatalf("Tf(En, KeyAppDescription) = %q", got)
	}
}

func TestAppleLanguageOverride(t *testing.T) {
	cases := []struct {
		pref      Preference
		systemTag string
		want      string
	}{
		{PreferenceZhCN, "en-US", "zh-Hans"},
		{PreferenceEn, "zh-CN", "en"},
		{PreferenceSystem, "zh-TW", "zh-Hans"},
		{PreferenceSystem, "ja-JP", "en"},
		{Preference("unknown"), "fr-FR", "en"},
	}
	for _, tc := range cases {
		resolved := ResolveWithSystem(tc.pref, tc.systemTag)
		if got := appleLanguageOverride(resolved); got != tc.want {
			t.Errorf("appleLanguageOverride(ResolveWithSystem(%q, %q)) = %q, want %q", tc.pref, tc.systemTag, got, tc.want)
		}
	}
}
