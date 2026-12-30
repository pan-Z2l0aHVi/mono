package catalog

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"sort"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const (
	maxSeedFileBytes  int64 = 2 << 20 // 2 MiB per file
	maxSeedTotalBytes int64 = 8 << 20 // 8 MiB total across directory
)

//go:embed seeds/*.json
var embeddedSeedsFS embed.FS

type seedItemJSON struct {
	Source      string   `json:"source"`
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Platform    string   `json:"platform"`
	SiteURL     string   `json:"site_url"`
	Aliases     []string `json:"aliases"`
	Weight      int      `json:"weight"`
}

func loadSeeds(
	normalizer *source.Normalizer,
	seedDir string,
	secretsRaw []string,
	secretForms [][]byte,
) ([]rawEntry, error) {
	embedded, err := loadEmbeddedSeeds(normalizer, secretsRaw, secretForms)
	if err != nil {
		return nil, err
	}

	merged := make(map[string]rawEntry, len(embedded))
	order := make([]string, 0, len(embedded))
	for _, entry := range embedded {
		merged[entry.Source] = entry
		order = append(order, entry.Source)
	}

	if strings.TrimSpace(seedDir) != "" {
		override, err := loadSeedDir(seedDir, normalizer, secretsRaw, secretForms)
		if err != nil {
			return nil, err
		}
		for _, entry := range override {
			if _, exists := merged[entry.Source]; !exists {
				order = append(order, entry.Source)
			}
			merged[entry.Source] = entry
		}
	}

	out := make([]rawEntry, 0, len(order))
	for _, key := range order {
		out = append(out, merged[key])
	}
	return out, nil
}

func loadEmbeddedSeeds(
	normalizer *source.Normalizer,
	secretsRaw []string,
	secretForms [][]byte,
) ([]rawEntry, error) {
	entries, err := fs.ReadDir(embeddedSeedsFS, "seeds")
	if err != nil {
		return nil, errors.New("read embedded catalog seeds failed")
	}

	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		names = append(names, entry.Name())
	}
	sort.Strings(names)

	seenSources := make(map[string]struct{})
	var result []rawEntry
	for _, name := range names {
		data, readErr := fs.ReadFile(embeddedSeedsFS, path.Join("seeds", name))
		if readErr != nil {
			return nil, fmt.Errorf("read embedded seed file %s failed", name)
		}
		parsed, parseErr := parseSeedJSON(name, data, normalizer, secretsRaw, secretForms, seenSources)
		if parseErr != nil {
			return nil, parseErr
		}
		result = append(result, parsed...)
	}
	return result, nil
}

func loadSeedDir(
	dir string,
	normalizer *source.Normalizer,
	secretsRaw []string,
	secretForms [][]byte,
) ([]rawEntry, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, errors.New("open CATALOG_SEED_DIR failed")
	}
	defer func() { _ = root.Close() }()

	dirEntries, err := os.ReadDir(dir)
	if err != nil {
		return nil, errors.New("list CATALOG_SEED_DIR failed")
	}

	names := make([]string, 0, len(dirEntries))
	for _, entry := range dirEntries {
		if strings.HasSuffix(entry.Name(), ".json") {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)

	seenSources := make(map[string]struct{})
	var totalBytes int64
	var result []rawEntry

	for _, name := range names {
		info, statErr := root.Lstat(name)
		if statErr != nil {
			return nil, fmt.Errorf("stat CATALOG_SEED_DIR file %s failed", name)
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return nil, fmt.Errorf("CATALOG_SEED_DIR entry %s must be a regular non-symlink file", name)
		}
		if info.Size() > maxSeedFileBytes {
			return nil, fmt.Errorf("CATALOG_SEED_DIR file %s exceeds maximum size", name)
		}

		f, openErr := root.Open(name)
		if openErr != nil {
			return nil, fmt.Errorf("open CATALOG_SEED_DIR file %s failed", name)
		}
		data, readErr := io.ReadAll(io.LimitReader(f, maxSeedFileBytes+1))
		_ = f.Close()
		if readErr != nil {
			return nil, fmt.Errorf("read CATALOG_SEED_DIR file %s failed", name)
		}
		if int64(len(data)) > maxSeedFileBytes {
			return nil, fmt.Errorf("CATALOG_SEED_DIR file %s exceeds maximum size", name)
		}
		totalBytes += int64(len(data))
		if totalBytes > maxSeedTotalBytes {
			return nil, errors.New("CATALOG_SEED_DIR total size exceeds maximum limit")
		}

		parsed, parseErr := parseSeedJSON(name, data, normalizer, secretsRaw, secretForms, seenSources)
		if parseErr != nil {
			return nil, parseErr
		}
		result = append(result, parsed...)
	}

	return result, nil
}

func parseSeedJSON(
	fileName string,
	data []byte,
	normalizer *source.Normalizer,
	secretsRaw []string,
	secretForms [][]byte,
	seenSources map[string]struct{},
) ([]rawEntry, error) {
	var items []seedItemJSON
	if err := json.Unmarshal(data, &items); err != nil {
		return nil, fmt.Errorf("parse seed file %s: invalid JSON", fileName)
	}

	out := make([]rawEntry, 0, len(items))
	for i, item := range items {
		canon, err := normalizer.ParseClientSource(item.Source)
		if err != nil {
			return nil, fmt.Errorf("seed file %s entry %d: invalid source route", fileName, i)
		}
		if _, dup := seenSources[canon.Key]; dup {
			return nil, fmt.Errorf("seed file %s entry %d: duplicate canonical source", fileName, i)
		}

		title := strings.TrimSpace(item.Title)
		if title == "" {
			return nil, fmt.Errorf("seed file %s entry %d: title must not be empty", fileName, i)
		}

		if strings.TrimSpace(item.SiteURL) != "" {
			if source.ContainsAnySecretString(item.SiteURL, secretForms) || normalizer.ContainsMinifluxOrigin(item.SiteURL) {
				return nil, fmt.Errorf("seed file %s entry %d: site_url contains forbidden value", fileName, i)
			}
		}

		aliases := dedupeNonEmptyStrings(item.Aliases)
		entry := rawEntry{
			Source:      canon.Key,
			Title:       title,
			Description: normalizeDescription(item.Description),
			Platform:    normalizePlatform(item.Platform, canon.Path),
			SiteURL:     normalizeSiteURL(item.SiteURL, normalizer, secretsRaw, secretForms),
			Aliases:     aliases,
			Weight:      item.Weight,
			Tier:        tierSeed,
		}
		if !isSafeEntryFields(entry, normalizer, secretForms) {
			return nil, fmt.Errorf("seed file %s entry %d: contains forbidden secret or origin value", fileName, i)
		}

		seenSources[canon.Key] = struct{}{}
		out = append(out, entry)
	}
	return out, nil
}

func dedupeNonEmptyStrings(in []string) []string {
	if len(in) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		trimmed := strings.TrimSpace(s)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(trimmed)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}
