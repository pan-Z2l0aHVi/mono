//go:build windows

package autostart

import (
	"errors"
	"fmt"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const windowsRunRegistryPath = `Software\Microsoft\Windows\CurrentVersion\Run`

func syncAutoLaunchPlatform(cfg AutoLaunchConfig, enabled bool) error {
	name := strings.TrimSpace(cfg.DisplayName)
	if name == "" {
		return errors.New("auto-launch display name is required")
	}
	if !enabled {
		key, err := registry.OpenKey(registry.CURRENT_USER, windowsRunRegistryPath, registry.SET_VALUE)
		if err != nil {
			if errors.Is(err, registry.ErrNotExist) {
				return nil
			}
			return fmt.Errorf("open windows run registry key: %w", err)
		}
		defer func() { _ = key.Close() }()
		if err := key.DeleteValue(name); err != nil && !errors.Is(err, registry.ErrNotExist) {
			return fmt.Errorf("delete windows run registry value %q: %w", name, err)
		}
		return nil
	}

	execPath, err := resolveAutoLaunchExecutable(cfg.ExecutablePath)
	if err != nil {
		return err
	}
	key, _, err := registry.CreateKey(registry.CURRENT_USER, windowsRunRegistryPath, registry.SET_VALUE)
	if err != nil {
		return fmt.Errorf("create windows run registry key: %w", err)
	}
	defer func() { _ = key.Close() }()
	if err := key.SetStringValue(name, buildWindowsRunCommand(execPath)); err != nil {
		return fmt.Errorf("set windows run registry value %q: %w", name, err)
	}
	return nil
}
