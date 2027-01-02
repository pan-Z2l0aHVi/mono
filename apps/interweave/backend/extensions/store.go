// cspell:ignore nolint gosec

package extensions

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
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

const (
	maxExtensionIDLen   = 128
	maxManifestBytes    = 256 << 10 // 256 KiB
	maxLogoDataURLBytes = 64 << 10  // 64 KiB
)

var (
	validIDPattern           = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*$`)
	validBackendEntryPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*$`)
)

type persistedState struct {
	Enabled bool `json:"enabled"`
}

// DefaultExtensionsDir 返回 dev 与 prod 共享的用户扩展根目录。
func DefaultExtensionsDir(dataHome string) string {
	return filepath.Join(dataHome, "interweave", "extensions")
}

// IsValidExtensionID 校验扩展 ID 是否满足路径安全、长度与命名规范。
func IsValidExtensionID(id string) bool {
	return len(id) <= maxExtensionIDLen && validIDPattern.MatchString(id)
}

func validateLogoURL(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "http://") {
		return fmt.Errorf("logo URL must not use http://")
	}
	if strings.HasPrefix(lower, "data:") {
		if len(trimmed) > maxLogoDataURLBytes {
			return fmt.Errorf("logo data URL exceeds %d bytes", maxLogoDataURLBytes)
		}
		allowedPrefixes := []string{
			"data:image/png;",
			"data:image/png,",
			"data:image/jpeg;",
			"data:image/jpeg,",
			"data:image/webp;",
			"data:image/webp,",
			"data:image/svg+xml;",
			"data:image/svg+xml,",
		}
		matched := false
		for _, prefix := range allowedPrefixes {
			if strings.HasPrefix(lower, prefix) {
				matched = true
				break
			}
		}
		if !matched {
			return fmt.Errorf("logo data URL MIME type is not allowed")
		}
		return nil
	}
	if strings.HasPrefix(lower, "https://") {
		return nil
	}
	if _, err := sanitizeAssetEntry(trimmed); err != nil {
		return fmt.Errorf("logo path %q is disallowed: %w", raw, err)
	}
	return nil
}

func validateFrontendJSEntry(raw string, slotName string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("frontend slot %q missing entry", slotName)
	}
	if strings.HasPrefix(strings.ToLower(trimmed), "builtin:") {
		return "", fmt.Errorf("%w: frontend slot %q cannot use builtin entry", ErrDisallowedEntry, slotName)
	}
	cleanEntry, err := sanitizeAssetEntry(trimmed)
	if err != nil {
		return "", fmt.Errorf("%w: frontend slot %q entry %q is disallowed", ErrDisallowedEntry, slotName, raw)
	}
	entryExt := strings.ToLower(path.Ext(cleanEntry))
	if entryExt != ".js" && entryExt != ".mjs" {
		return "", fmt.Errorf("%w: frontend slot %q entry %q must be .js or .mjs", ErrDisallowedEntry, slotName, raw)
	}
	return cleanEntry, nil
}

func validateBackendEntry(raw string) (string, error) {
	if raw == "" || strings.TrimSpace(raw) != raw {
		return "", fmt.Errorf("%w: backend entry %q is empty or contains surrounding whitespace", ErrDisallowedEntry, raw)
	}
	if strings.Contains(raw, "/") || strings.Contains(raw, "\\") || strings.Contains(raw, "..") {
		return "", fmt.Errorf("%w: backend entry %q contains disallowed path characters", ErrDisallowedEntry, raw)
	}
	if !validBackendEntryPattern.MatchString(raw) {
		return "", fmt.Errorf("%w: backend entry %q does not match ^[a-z0-9][a-z0-9._-]*$", ErrDisallowedEntry, raw)
	}
	return raw, nil
}

func parseAndValidateManifest(raw []byte, expectedDirName string) (Manifest, error) {
	if len(raw) > maxManifestBytes {
		return Manifest{}, fmt.Errorf("manifest exceeds %d bytes limit", maxManifestBytes)
	}
	var m Manifest
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return Manifest{}, fmt.Errorf("parse manifest.json: %w", err)
	}
	var trailing struct{}
	if err := dec.Decode(&trailing); err != io.EOF {
		return Manifest{}, fmt.Errorf("manifest.json contains trailing content")
	}
	if err := validateManifest(m, expectedDirName); err != nil {
		return Manifest{}, err
	}
	return m, nil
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
	if strings.TrimSpace(m.Version) == "" {
		return fmt.Errorf("manifest %q missing version", m.ID)
	}
	if m.Connectivity != ConnectivityOffline && m.Connectivity != ConnectivityOnline {
		return fmt.Errorf("manifest %q has invalid connectivity %q", m.ID, m.Connectivity)
	}
	if len(m.Locales) == 0 {
		return fmt.Errorf("manifest %q must define at least one locale", m.ID)
	}
	if len(m.Locales) > 64 {
		return fmt.Errorf("manifest %q defines too many locales (%d)", m.ID, len(m.Locales))
	}
	for localeKey, locale := range m.Locales {
		trimmed := strings.TrimSpace(localeKey)
		if trimmed == "" || len(trimmed) > 35 || strings.ContainsAny(trimmed, " \t\r\n") {
			return fmt.Errorf("manifest %q has invalid locale key %q", m.ID, localeKey)
		}
		if strings.TrimSpace(locale.Name) == "" {
			return fmt.Errorf("manifest %q locale %q missing name", m.ID, localeKey)
		}
		if strings.TrimSpace(locale.Description) == "" {
			return fmt.Errorf("manifest %q locale %q missing description", m.ID, localeKey)
		}
	}
	if err := validateLogoURL(m.Logo); err != nil {
		return fmt.Errorf("manifest %q invalid logo: %w", m.ID, err)
	}

	hasFrontend := m.Frontend != nil && (m.Frontend.Preview != nil || m.Frontend.Settings != nil)
	if m.Frontend != nil && !hasFrontend {
		return fmt.Errorf("manifest %q defines empty frontend object", m.ID)
	}
	hasBackend := m.Backend != nil && strings.TrimSpace(m.Backend.Entry) != ""
	if m.Backend != nil && !hasBackend {
		return fmt.Errorf("manifest %q backend missing entry", m.ID)
	}
	if !hasFrontend && !hasBackend {
		return fmt.Errorf("manifest %q must declare at least one frontend slot or backend entry", m.ID)
	}

	if m.Frontend != nil {
		if m.Frontend.Preview != nil {
			if _, err := validateFrontendJSEntry(m.Frontend.Preview.Entry, "preview"); err != nil {
				return fmt.Errorf("manifest %q: %w", m.ID, err)
			}
			if len(m.Frontend.Preview.FileExtensions) == 0 {
				return fmt.Errorf("manifest %q frontend.preview.fileExtensions must not be empty", m.ID)
			}
			for _, ext := range m.Frontend.Preview.FileExtensions {
				if len(ext) < 2 || !strings.HasPrefix(ext, ".") || ext != strings.ToLower(ext) ||
					strings.ContainsAny(ext, " \t\r\n/\\") {
					return fmt.Errorf("manifest %q has invalid file extension %q", m.ID, ext)
				}
			}
		}
		if m.Frontend.Settings != nil {
			if _, err := validateFrontendJSEntry(m.Frontend.Settings.Entry, "settings"); err != nil {
				return fmt.Errorf("manifest %q: %w", m.ID, err)
			}
			if m.Frontend.Settings.Section != "library" {
				return fmt.Errorf("manifest %q has invalid settings section %q", m.ID, m.Frontend.Settings.Section)
			}
		}
	}

	if m.Backend != nil {
		if _, err := validateBackendEntry(m.Backend.Entry); err != nil {
			return fmt.Errorf("manifest %q: %w", m.ID, err)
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

func readFileBounded(filePath string, maxBytes int64) ([]byte, error) {
	f, err := os.Open(filePath) //nolint:gosec // G304: filePath scoped to validated extension directory
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = f.Close()
	}()
	if info, err := f.Stat(); err == nil && info.Size() > maxBytes {
		return nil, fmt.Errorf("file %s exceeds %d bytes limit", filepath.Base(filePath), maxBytes)
	}
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("file %s exceeds %d bytes limit", filepath.Base(filePath), maxBytes)
	}
	return data, nil
}

func readFSFileBounded(sourceFS fs.FS, relPath string, maxBytes int64) ([]byte, error) {
	f, err := sourceFS.Open(relPath)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = f.Close()
	}()
	if info, err := f.Stat(); err == nil && info.Size() > maxBytes {
		return nil, fmt.Errorf("file %s exceeds %d bytes limit", relPath, maxBytes)
	}
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("file %s exceeds %d bytes limit", relPath, maxBytes)
	}
	return data, nil
}

func readInstalledManifest(userDir, id string) (Manifest, bool) {
	if strings.TrimSpace(userDir) == "" {
		return Manifest{}, false
	}
	manifestPath := filepath.Join(userDir, id, "manifest.json")
	raw, err := readFileBounded(manifestPath, maxManifestBytes)
	if err != nil {
		return Manifest{}, false
	}
	m, err := parseAndValidateManifest(raw, id)
	if err != nil {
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

func discoverExtensions(builtinFS fs.FS, userDir string) (map[string]ExtensionState, map[string]Manifest) {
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
				raw, err := readFSFileBounded(builtinFS, path.Join(dirName, "manifest.json"), maxManifestBytes)
				if err != nil {
					continue
				}
				// 内置扩展源码目录名可与 manifest.id 解耦（如 text-editor/ 承载 builtin.text-editor），
				// 运行时状态与资产仍统一以 manifest.id 为键。
				m, err := parseAndValidateManifest(raw, "")
				if err != nil {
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
						SizeBytes: 0,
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
		fe := &FrontendSlots{}
		if st.Manifest.Frontend.Preview != nil {
			p := *st.Manifest.Frontend.Preview
			if st.Manifest.Frontend.Preview.FileExtensions != nil {
				p.FileExtensions = make([]string, len(st.Manifest.Frontend.Preview.FileExtensions))
				copy(p.FileExtensions, st.Manifest.Frontend.Preview.FileExtensions)
			}
			fe.Preview = &p
		}
		if st.Manifest.Frontend.Settings != nil {
			s := *st.Manifest.Frontend.Settings
			fe.Settings = &s
		}
		out.Manifest.Frontend = fe
	}
	if st.Manifest.Backend != nil {
		b := *st.Manifest.Backend
		out.Manifest.Backend = &b
	}
	return out
}
