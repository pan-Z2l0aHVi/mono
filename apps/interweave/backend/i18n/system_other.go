//go:build !darwin && !windows && !linux && !freebsd && !openbsd && !netbsd && !dragonfly

package i18n

func detectSystemLocale() string {
	return ""
}
