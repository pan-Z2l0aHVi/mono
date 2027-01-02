//go:build darwin

package i18n

import "testing"

func TestDetectSystemLocaleIgnoresTerminalLangWhenAppleLanguagesSet(t *testing.T) {
	globalLang := readGlobalAppleLanguage()
	if globalLang == "" {
		t.Skip("macOS global AppleLanguages is empty in this environment")
	}

	// 模拟从终端启动 interweave.dev.app 时继承的英文或相反语言环境变量。
	oppositeEnv := "en_US.UTF-8"
	if ResolveTag(globalLang) == En {
		oppositeEnv = "zh_CN.UTF-8"
	}
	t.Setenv("LANG", oppositeEnv)
	t.Setenv("LC_ALL", oppositeEnv)
	t.Setenv("LC_MESSAGES", oppositeEnv)
	t.Setenv("LANGUAGE", oppositeEnv)

	got := detectSystemLocale()
	if got != globalLang {
		t.Fatalf("detectSystemLocale() = %q, want macOS global AppleLanguages %q (env=%q)", got, globalLang, oppositeEnv)
	}
	wantLocale := ResolveTag(globalLang)
	if resolved := Resolve(PreferenceSystem); resolved != wantLocale {
		t.Fatalf("Resolve(PreferenceSystem) = %q, want %q", resolved, wantLocale)
	}
	t.Logf("verified on macOS: global AppleLanguages=%q, oppositeEnv=%q -> resolved=%q", globalLang, oppositeEnv, wantLocale)
}
