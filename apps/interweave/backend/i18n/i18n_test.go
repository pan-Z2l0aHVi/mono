package i18n

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"strconv"
	"strings"
	"testing"

	"github.com/BurntSushi/toml"
	goi18n "github.com/nicksnyder/go-i18n/v2/i18n"
)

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

func TestDetectDarwinLocale(t *testing.T) {
	terminalEnv := map[string]string{
		"LC_ALL": "en_US.UTF-8",
		"LANG":   "en_US.UTF-8",
	}
	got := detectDarwinLocale(
		func() string { return "zh-Hans-CN" },
		func(k string) string { return terminalEnv[k] },
	)
	if got != "zh-Hans-CN" {
		t.Fatalf("detectDarwinLocale should prefer global AppleLanguages over terminal env, got %q", got)
	}
	if resolved := ResolveTag(got); resolved != ZhCN {
		t.Fatalf("ResolveTag(%q) = %q, want %q", got, resolved, ZhCN)
	}

	fallback := detectDarwinLocale(
		func() string { return "" },
		func(k string) string { return terminalEnv[k] },
	)
	if fallback != "en_US.UTF-8" {
		t.Fatalf("detectDarwinLocale should fallback to Unix env when AppleLanguages is empty, got %q", fallback)
	}
}

func TestTranslate(t *testing.T) {
	if got := T(ZhCN, KeyTrayMainWindow); got != "主界面" {
		t.Fatalf("T(ZhCN, KeyTrayMainWindow) = %q", got)
	}
	if got := T(En, KeyTrayMainWindow); got != "Main Window" {
		t.Fatalf("T(En, KeyTrayMainWindow) = %q", got)
	}
	if got := TData(En, KeyAppDescription, Data{"Version": "1.2.3"}); got != "Interweave 1.2.3 Desktop App" {
		t.Fatalf("TData(En, KeyAppDescription) = %q", got)
	}
	if got := TData(ZhCN, KeyUpdaterAvailableMessage, Data{"Current": "1.0.0", "Target": "1.1.0"}); got != "当前版本 v1.0.0，新版本 v1.1.0 已可供安装。" {
		t.Fatalf("TData(ZhCN, KeyUpdaterAvailableMessage) = %q", got)
	}
	if got := TData(En, KeyUpdaterAvailableMessage, Data{"Current": "1.0.0", "Target": "1.1.0"}); got != "Version v1.1.0 is available (you have v1.0.0)." {
		t.Fatalf("TData(En, KeyUpdaterAvailableMessage) = %q", got)
	}
	// Unknown locale falls back to zh-CN; unknown key falls back to key string.
	if got := T(Locale("fr-FR"), KeyTrayMainWindow); got != "主界面" {
		t.Fatalf("unknown locale should fallback to zh-CN, got %q", got)
	}
	if got := T(En, Key("nonexistent.key")); got != "nonexistent.key" {
		t.Fatalf("unknown key should fallback to key string, got %q", got)
	}
}

func TestWrapErrorPreservesChain(t *testing.T) {
	cause := errors.New("disk full")
	zhErr := WrapError(ZhCN, KeySettingsErrSaveFailed, cause)
	if !errors.Is(zhErr, cause) {
		t.Fatalf("WrapError(ZhCN) did not preserve errors.Is chain")
	}
	if zhErr.Error() != "保存设置失败：disk full" {
		t.Fatalf("WrapError(ZhCN) = %q", zhErr.Error())
	}

	enErr := WrapError(En, KeySettingsErrSaveFailed, cause)
	if !errors.Is(enErr, cause) {
		t.Fatalf("WrapError(En) did not preserve errors.Is chain")
	}
	if enErr.Error() != "Failed to save settings: disk full" {
		t.Fatalf("WrapError(En) = %q", enErr.Error())
	}
}

func TestBundleKeysParityAndTemplates(t *testing.T) {
	definedKeys := parseDefinedKeys(t, "keys.go")
	if len(definedKeys) == 0 {
		t.Fatal("expected at least one Key constant in keys.go")
	}

	// Verify every locale file has exact 1:1 key parity with keys.go and non-empty translations.
	for _, loc := range SupportedLocales {
		path := "locales/active." + string(loc) + ".toml"
		raw, err := fs.ReadFile(localeFS, path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}
		var parsed map[string]map[string]string
		if err := toml.Unmarshal(raw, &parsed); err != nil {
			t.Fatalf("unmarshal %s: %v", path, err)
		}

		for key := range definedKeys {
			entry, ok := parsed[key]
			if !ok {
				t.Errorf("%s missing key %q defined in keys.go", path, key)
				continue
			}
			if strings.TrimSpace(entry["other"]) == "" {
				t.Errorf("%s has empty 'other' message for key %q", path, key)
			}
		}
		for key := range parsed {
			if !definedKeys[key] {
				t.Errorf("%s contains orphan key %q not defined in keys.go", path, key)
			}
		}
	}

	// Verify every key can be localized via go-i18n/v2 without template errors or "<no value>".
	sampleData := Data{
		"Version":    "1.2.3",
		"Current":    "1.0.0",
		"Target":     "1.2.3",
		"Value":      "bad",
		"Fallback":   "system",
		"Section":    "general",
		"Port":       80,
		"Err":        "io error",
		"Downloaded": "1.2 MB",
		"Total":      "10.0 MB",
		"Percent":    12,
		"Path":       "/tmp/interweave.dmg",
		"Title":      "Interweave",
	}
	for _, loc := range SupportedLocales {
		localizer := NewLocalizer(loc)
		for key := range definedKeys {
			rendered, err := localizer.Localize(&goi18n.LocalizeConfig{
				MessageID:    key,
				TemplateData: sampleData,
			})
			if err != nil {
				t.Errorf("localize(%s, %q) error: %v", loc, key, err)
				continue
			}
			if rendered == "" || strings.Contains(rendered, "<no value>") {
				t.Errorf("localize(%s, %q) rendered invalid text: %q", loc, key, rendered)
			}
		}
	}
}

func parseDefinedKeys(t *testing.T, filename string) map[string]bool {
	t.Helper()
	fileSet := token.NewFileSet()
	file, err := parser.ParseFile(fileSet, filename, nil, 0)
	if err != nil {
		t.Fatalf("parse %s: %v", filename, err)
	}
	keys := make(map[string]bool)
	for _, decl := range file.Decls {
		gen, ok := decl.(*ast.GenDecl)
		if !ok || gen.Tok != token.CONST {
			continue
		}
		for _, spec := range gen.Specs {
			vs, ok := spec.(*ast.ValueSpec)
			if !ok {
				continue
			}
			for _, val := range vs.Values {
				lit, ok := val.(*ast.BasicLit)
				if !ok || lit.Kind != token.STRING {
					continue
				}
				unquoted, err := strconv.Unquote(lit.Value)
				if err != nil {
					t.Fatalf("unquote %s: %v", lit.Value, err)
				}
				keys[unquoted] = true
			}
		}
	}
	return keys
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
