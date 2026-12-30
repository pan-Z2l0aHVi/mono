// cspell:ignore nolint gosec

package extensions

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
)

var validIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*$`)

type persistedState struct {
	Enabled bool `json:"enabled"`
}

// DefaultExtensionsDir 返回 dev 与 prod 共享的用户扩展根目录。
func DefaultExtensionsDir(dataHome string) string {
	return filepath.Join(dataHome, "interweave", "extensions")
}

const maxExtensionIDLen = 128

// IsValidExtensionID 校验扩展 ID 是否满足路径安全、长度与命名规范。
func IsValidExtensionID(id string) bool {
	return len(id) <= maxExtensionIDLen && validIDPattern.MatchString(id)
}

func validateManifest(m Manifest, expectedDirName string) error {
	if m.SchemaVersion != 1 {
		return fmt.Errorf("unsupported schemaVersion %d", m.SchemaVersion)
	}
	if !IsValidExtensionID(m.ID) {
		return fmt.Errorf("%w: %q", ErrInvalidExtensionID, m.ID)
	}
	if expectedDirName != "" && m.ID != expectedDirName {
		return fmt.Errorf("manifest id %q does not match directory %q", m.ID, expectedDirName)
	}
	if strings.TrimSpace(m.Name) == "" {
		return fmt.Errorf("manifest %q missing name", m.ID)
	}
	if m.Connectivity != ConnectivityOffline && m.Connectivity != ConnectivityOnline {
		return fmt.Errorf("manifest %q has invalid connectivity %q", m.ID, m.Connectivity)
	}
	if len(m.Locales) > 64 {
		return fmt.Errorf("manifest %q defines too many locales (%d)", m.ID, len(m.Locales))
	}
	for localeKey := range m.Locales {
		trimmed := strings.TrimSpace(localeKey)
		if trimmed == "" || len(trimmed) > 35 || strings.ContainsAny(trimmed, " \t\r\n") {
			return fmt.Errorf("manifest %q has invalid locale key %q", m.ID, localeKey)
		}
	}
	for slot, cfg := range m.Frontend {
		if strings.TrimSpace(slot) == "" || strings.TrimSpace(cfg.Entry) == "" {
			return fmt.Errorf("manifest %q has invalid frontend slot %q", m.ID, slot)
		}
	}
	return nil
}

func stateFilePath(userDir, id string) string {
	return filepath.Join(userDir, id, "state.json")
}

func readEnabledState(userDir, id string) bool {
	if strings.TrimSpace(userDir) == "" {
		return false
	}
	data, err := os.ReadFile(stateFilePath(userDir, id))
	if err != nil {
		return false
	}
	var st persistedState
	if err := json.Unmarshal(data, &st); err != nil {
		log.Printf("interweave: extensions: corrupt state.json for %s, falling back to disabled: %v", id, err)
		return false
	}
	return st.Enabled
}

func writeEnabledState(userDir, id string, enabled bool) error {
	if strings.TrimSpace(userDir) == "" {
		return fmt.Errorf("extensions user directory is empty")
	}
	extDir := filepath.Join(userDir, id)
	if err := os.MkdirAll(extDir, 0o750); err != nil {
		return fmt.Errorf("create extension state directory %s: %w", extDir, err)
	}
	data, err := json.MarshalIndent(persistedState{Enabled: enabled}, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal extension state for %s: %w", id, err)
	}
	data = append(data, '\n')
	if err := atomicfile.WriteFile(stateFilePath(userDir, id), data, 0o600); err != nil {
		return fmt.Errorf("write extension state for %s: %w", id, err)
	}
	return nil
}

func cleanupStaleStateTemps(userDir string) {
	if strings.TrimSpace(userDir) == "" {
		return
	}
	entries, err := os.ReadDir(userDir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() {
			if strings.HasPrefix(name, ".download-") {
				_ = os.Remove(filepath.Join(userDir, name))
			}
			continue
		}
		if strings.HasPrefix(name, ".import-") || strings.HasPrefix(name, ".backup-") {
			_ = os.RemoveAll(filepath.Join(userDir, name))
			continue
		}
		subEntries, err := os.ReadDir(filepath.Join(userDir, name))
		if err != nil {
			continue
		}
		for _, sub := range subEntries {
			if !sub.IsDir() && strings.HasPrefix(sub.Name(), ".state.json-") {
				_ = os.Remove(filepath.Join(userDir, entry.Name(), sub.Name()))
			}
		}
	}
}

func readInstalledManifest(userDir, id string) (Manifest, bool) {
	if strings.TrimSpace(userDir) == "" {
		return Manifest{}, false
	}
	manifestPath := filepath.Join(userDir, id, "manifest.json")
	raw, err := os.ReadFile(manifestPath) //nolint:gosec // G304: manifestPath scoped to validated extension ID under userDir
	if err != nil {
		return Manifest{}, false
	}
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		log.Printf("interweave: extensions: parse installed manifest %s failed: %v", id, err)
		return Manifest{}, false
	}
	if err := validateManifest(m, id); err != nil {
		log.Printf("interweave: extensions: invalid installed manifest %s: %v", id, err)
		return Manifest{}, false
	}
	return m, true
}

func dirSizeBytes(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if d.Name() == "state.json" && filepath.Dir(p) == dir {
			return nil
		}
		info, statErr := d.Info()
		if statErr != nil || !info.Mode().IsRegular() {
			return nil
		}
		total += info.Size()
		return nil
	})
	return total
}

func fsSubdirSizeBytes(sourceFS fs.FS, subdir string) int64 {
	if sourceFS == nil || strings.TrimSpace(subdir) == "" {
		return 0
	}
	var total int64
	_ = fs.WalkDir(sourceFS, subdir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		info, statErr := d.Info()
		if statErr != nil || !info.Mode().IsRegular() {
			return nil
		}
		total += info.Size()
		return nil
	})
	return total
}

func discoverExtensions(builtinFS fs.FS, builtinAssetsFS fs.FS, userDir string) (map[string]ExtensionState, map[string]Manifest) {
	result := make(map[string]ExtensionState)
	builtinCatalog := make(map[string]Manifest)

	if builtinFS != nil {
		entries, err := fs.ReadDir(builtinFS, ".")
		if err != nil {
			log.Printf("interweave: extensions: read builtin dir failed: %v", err)
		} else {
			for _, entry := range entries {
				if !entry.IsDir() {
					continue
				}
				dirName := entry.Name()
				raw, err := fs.ReadFile(builtinFS, path.Join(dirName, "manifest.json"))
				if err != nil {
					continue
				}
				var m Manifest
				if err := json.Unmarshal(raw, &m); err != nil {
					log.Printf("interweave: extensions: parse builtin manifest %s failed: %v", dirName, err)
					continue
				}
				// 内置扩展源码目录名可与 manifest.id 解耦（如 text-editor/ 承载 builtin.text-editor），
				// 运行时状态与资产仍统一以 manifest.id 为键。
				if err := validateManifest(m, ""); err != nil {
					log.Printf("interweave: extensions: invalid builtin manifest %s: %v", dirName, err)
					continue
				}
				if _, exists := result[m.ID]; exists {
					log.Printf("interweave: extensions: skipping duplicate builtin extension %s in %s", m.ID, dirName)
					continue
				}
				builtinCatalog[m.ID] = cloneManifest(m)

				if localManifest, ok := readInstalledManifest(userDir, m.ID); ok {
					if strings.TrimSpace(localManifest.Logo) == "" {
						localManifest.Logo = m.Logo
					}
					if strings.TrimSpace(localManifest.Summary) == "" && strings.TrimSpace(m.Summary) != "" {
						localManifest.Summary = m.Summary
					}
					if len(localManifest.Locales) == 0 && len(m.Locales) > 0 {
						localManifest.Locales = cloneManifestLocales(m.Locales)
					}
					result[m.ID] = ExtensionState{
						Manifest:  localManifest,
						Source:    SourceBuiltin,
						Installed: true,
						Enabled:   readEnabledState(userDir, m.ID),
						SizeBytes: dirSizeBytes(filepath.Join(userDir, m.ID)),
					}
				} else {
					result[m.ID] = ExtensionState{
						Manifest:  m,
						Source:    SourceBuiltin,
						Installed: false,
						Enabled:   false,
						SizeBytes: fsSubdirSizeBytes(builtinAssetsFS, m.ID),
					}
				}
			}
		}
	}

	if strings.TrimSpace(userDir) != "" {
		entries, err := os.ReadDir(userDir)
		if err == nil {
			for _, entry := range entries {
				if !entry.IsDir() {
					continue
				}
				dirName := entry.Name()
				if strings.HasPrefix(dirName, ".") {
					continue
				}
				if _, isBuiltin := builtinCatalog[dirName]; isBuiltin {
					continue
				}
				m, ok := readInstalledManifest(userDir, dirName)
				if !ok {
					continue
				}
				if _, exists := result[m.ID]; exists {
					log.Printf("interweave: extensions: skipping third-party extension %s colliding with builtin", m.ID)
					continue
				}
				result[m.ID] = ExtensionState{
					Manifest:  m,
					Source:    SourceThirdParty,
					Installed: true,
					Enabled:   readEnabledState(userDir, m.ID),
					SizeBytes: dirSizeBytes(filepath.Join(userDir, dirName)),
				}
			}
		}
	}

	return result, builtinCatalog
}

func sortExtensionStates(states []ExtensionState) {
	sort.Slice(states, func(i, j int) bool {
		if states[i].Source != states[j].Source {
			return states[i].Source == SourceBuiltin
		}
		return states[i].Manifest.ID < states[j].Manifest.ID
	})
}

func cloneManifestLocales(locales map[string]ManifestLocale) map[string]ManifestLocale {
	if locales == nil {
		return nil
	}
	out := make(map[string]ManifestLocale, len(locales))
	for k, v := range locales {
		out[k] = v
	}
	return out
}

func cloneExtensionState(st ExtensionState) ExtensionState {
	out := st
	if st.Manifest.Locales != nil {
		out.Manifest.Locales = cloneManifestLocales(st.Manifest.Locales)
	}
	if st.Manifest.Frontend != nil {
		out.Manifest.Frontend = make(map[string]FrontendSlotConfig, len(st.Manifest.Frontend))
		for k, v := range st.Manifest.Frontend {
			out.Manifest.Frontend[k] = v
		}
	}
	if st.Manifest.Backend != nil {
		b := *st.Manifest.Backend
		out.Manifest.Backend = &b
	}
	return out
}
