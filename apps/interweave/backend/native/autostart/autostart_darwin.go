//go:build darwin

package autostart

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func syncAutoLaunchPlatform(cfg AutoLaunchConfig, enabled bool) error {
	label := strings.TrimSpace(cfg.Label)
	if label == "" {
		return errors.New("launch agent label is required")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("resolve user home directory: %w", err)
	}
	plistPath := filepath.Join(home, "Library", "LaunchAgents", label+".plist")
	if !enabled {
		return syncLaunchAgentFile(plistPath, label, "", false)
	}
	execPath, err := resolveAutoLaunchExecutable(cfg.ExecutablePath)
	if err != nil {
		return err
	}
	return syncLaunchAgentFile(plistPath, label, execPath, true)
}
