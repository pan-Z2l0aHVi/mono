//go:build !darwin && !windows && !linux

package autostart

func syncAutoLaunchPlatform(_ AutoLaunchConfig, _ bool) error {
	return nil
}
