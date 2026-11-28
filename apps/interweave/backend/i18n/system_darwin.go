//go:build darwin

package i18n

import (
	"os"
	"os/exec"
)

func detectSystemLocale() string {
	if env := detectUnixLocaleFromEnv(os.Getenv); env != "" {
		return env
	}
	out, err := exec.Command("defaults", "read", "-g", "AppleLanguages").Output()
	if err != nil {
		return ""
	}
	return parseAppleLanguagesOutput(string(out))
}
