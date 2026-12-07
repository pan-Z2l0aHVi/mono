//go:build !darwin && !windows

package service

func syncAutoLaunchPlatform(_ AutoLaunchConfig, _ bool) error {
	return nil
}
