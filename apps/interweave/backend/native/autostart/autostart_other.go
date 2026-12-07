//go:build !darwin && !windows

package autostart

func syncAutoLaunchPlatform(_ AutoLaunchConfig, _ bool) error {
	return nil
}
