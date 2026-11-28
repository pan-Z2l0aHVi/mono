//go:build linux || freebsd || openbsd || netbsd || dragonfly

package i18n

import "os"

func detectSystemLocale() string {
	return detectUnixLocaleFromEnv(os.Getenv)
}
