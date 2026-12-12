//go:build (!darwin && !windows && !linux) || (darwin && !cgo) || (linux && (!cgo || purego))

package webbrowser

func newPlatformHost(_ HostConfig) (Host, error) {
	return nil, ErrUnsupportedHost
}
