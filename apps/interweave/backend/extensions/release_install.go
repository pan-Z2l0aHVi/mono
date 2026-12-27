// cspell:ignore nolint gosec

package extensions

import (
	"archive/zip"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/proxyfallback"
)

const (
	defaultReleasesRepository = "pan-Z2l0aHVi/mono"
	defaultReleasesAPIBaseURL = "https://api.github.com"
	maxReleaseListPages       = 5
	releasesListPerPage       = 100
	maxReleasesAPIBytes       = 4 << 20 // 4 MiB
	maxChecksumsFileBytes     = 1 << 20 // 1 MiB
	maxRedirects              = 10
	releaseAPITimeout         = 15 * time.Second
	progressEmitInterval      = 80 * time.Millisecond
	extensionsUserAgent       = "Interweave-Extensions/1.0"
)

var (
	releaseLinkNextPattern = regexp.MustCompile(`<([^>]+)>;\s*rel="next"`)
	checksumLineRegex      = regexp.MustCompile(`^([0-9a-fA-F]{64})[ \t]+\*?(.+)$`)
)

type releaseDownloaderOptions struct {
	Repository      string
	APIBaseURL      string
	Proxy           ProxyFunc
	GOOS            string
	GOARCH          string
	AllowCustomHost bool
}

type releaseDownloader struct {
	repo            string
	apiBaseURL      string
	goos            string
	goarch          string
	allowCustomHost bool
	apiClient       *http.Client
	downloadClient  *http.Client
}

type githubReleaseEntry struct {
	TagName    string               `json:"tag_name"`
	Draft      bool                 `json:"draft"`
	Prerelease bool                 `json:"prerelease"`
	Assets     []githubReleaseAsset `json:"assets"`
}

type githubReleaseAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

type parsedSemVer struct {
	major int
	minor int
	patch int
	raw   string
}

func parseStableSemVer(raw string) (parsedSemVer, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ".")
	if len(parts) != 3 {
		return parsedSemVer{}, false
	}
	vals := make([]int, 3)
	for i, part := range parts {
		if part == "" || (len(part) > 1 && part[0] == '0') {
			return parsedSemVer{}, false
		}
		v, err := strconv.Atoi(part)
		if err != nil || v < 0 {
			return parsedSemVer{}, false
		}
		vals[i] = v
	}
	return parsedSemVer{major: vals[0], minor: vals[1], patch: vals[2], raw: strings.TrimSpace(raw)}, true
}

func (v parsedSemVer) greaterThan(other parsedSemVer) bool {
	if v.major != other.major {
		return v.major > other.major
	}
	if v.minor != other.minor {
		return v.minor > other.minor
	}
	return v.patch > other.patch
}

func newReleaseDownloader(opts releaseDownloaderOptions) *releaseDownloader {
	repo := strings.TrimSpace(opts.Repository)
	if repo == "" {
		repo = defaultReleasesRepository
	}
	apiBase := strings.TrimRight(strings.TrimSpace(opts.APIBaseURL), "/")
	if apiBase == "" {
		apiBase = defaultReleasesAPIBaseURL
	}

	proxyFn := opts.Proxy
	if proxyFn == nil {
		proxyFn = http.ProxyFromEnvironment
	} else {
		systemProxy := proxyFn
		proxyFn = func(req *http.Request) (*url.URL, error) {
			if u, err := systemProxy(req); err == nil && u != nil {
				return u, nil
			}
			return http.ProxyFromEnvironment(req)
		}
	}

	transport := proxyfallback.New(
		newExtensionHTTPTransport(proxyFn),
		newExtensionHTTPTransport(nil),
	)

	d := &releaseDownloader{
		repo:            repo,
		apiBaseURL:      apiBase,
		goos:            opts.GOOS,
		goarch:          opts.GOARCH,
		allowCustomHost: opts.AllowCustomHost,
	}
	d.apiClient = &http.Client{
		Transport:     transport,
		Timeout:       releaseAPITimeout,
		CheckRedirect: d.validateRedirect,
	}
	d.downloadClient = &http.Client{
		Transport:     transport,
		CheckRedirect: d.validateRedirect,
	}
	return d
}

func newExtensionHTTPTransport(proxy ProxyFunc) *http.Transport {
	return &http.Transport{
		Proxy: proxy,
		DialContext: (&net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 15 * time.Second,
		IdleConnTimeout:       60 * time.Second,
	}
}

func (d *releaseDownloader) isAllowedURL(rawURL string) error {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return fmt.Errorf("%w: invalid url %q", ErrReleaseNetwork, rawURL)
	}
	if d.allowCustomHost {
		if parsed.Scheme != "http" && parsed.Scheme != "https" {
			return fmt.Errorf("%w: disallowed scheme %q", ErrReleaseNetwork, parsed.Scheme)
		}
		host := strings.ToLower(parsed.Hostname())
		if host == "localhost" || host == "127.0.0.1" || host == "::1" {
			return nil
		}
		return fmt.Errorf("%w: disallowed dev host %q", ErrReleaseNetwork, host)
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return fmt.Errorf("%w: https is required", ErrReleaseNetwork)
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "api.github.com" || host == "github.com" || host == "githubusercontent.com" || strings.HasSuffix(host, ".githubusercontent.com") {
		return nil
	}
	return fmt.Errorf("%w: disallowed host %q", ErrReleaseNetwork, host)
}

func (d *releaseDownloader) validateRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= maxRedirects {
		return fmt.Errorf("%w: too many redirects", ErrReleaseNetwork)
	}
	if err := d.isAllowedURL(req.URL.String()); err != nil {
		return err
	}
	if len(via) > 0 {
		prev := via[len(via)-1]
		if !strings.EqualFold(prev.URL.Host, req.URL.Host) {
			req.Header.Del("Authorization")
			req.Header.Del("Cookie")
		}
	}
	return nil
}

type resolvedExtensionRelease struct {
	version      parsedSemVer
	asset        githubReleaseAsset
	checksumsURL string
}

func (d *releaseDownloader) resolveLatestRelease(ctx context.Context, extensionID string) (resolvedExtensionRelease, error) {
	tagPrefix := fmt.Sprintf("ext/%s/v", extensionID)
	nextURL := fmt.Sprintf("%s/repos/%s/releases?per_page=%d", d.apiBaseURL, d.repo, releasesListPerPage)

	var (
		bestRelease *githubReleaseEntry
		bestVer     parsedSemVer
	)

	for page := 0; page < maxReleaseListPages && nextURL != ""; page++ {
		if err := d.isAllowedURL(nextURL); err != nil {
			return resolvedExtensionRelease{}, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, nextURL, nil)
		if err != nil {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", extensionsUserAgent)

		resp, err := d.apiClient.Do(req)
		if err != nil {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
		}

		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxReleasesAPIBytes+1))
		_ = resp.Body.Close()

		if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
			return resolvedExtensionRelease{}, ErrReleaseRateLimited
		}
		if resp.StatusCode != http.StatusOK {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: github releases api status %d", ErrReleaseNetwork, resp.StatusCode)
		}
		if readErr != nil {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: read releases api: %v", ErrReleaseNetwork, readErr)
		}
		if int64(len(body)) > maxReleasesAPIBytes {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: releases api response too large", ErrReleaseNetwork)
		}

		var entries []githubReleaseEntry
		if err := json.Unmarshal(body, &entries); err != nil {
			return resolvedExtensionRelease{}, fmt.Errorf("%w: parse releases json: %v", ErrReleaseNetwork, err)
		}

		for i := range entries {
			rel := &entries[i]
			if rel.Draft || rel.Prerelease {
				continue
			}
			if !strings.HasPrefix(rel.TagName, tagPrefix) {
				continue
			}
			ver, ok := parseStableSemVer(strings.TrimPrefix(rel.TagName, tagPrefix))
			if !ok {
				continue
			}
			if bestRelease == nil || ver.greaterThan(bestVer) {
				copied := *rel
				bestRelease = &copied
				bestVer = ver
			}
		}

		nextURL = parseLinkNext(resp.Header.Get("Link"))
	}

	if bestRelease == nil {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: %s", ErrReleaseNotFound, extensionID)
	}

	platformAssetName := fmt.Sprintf("%s-v%s-%s-%s.zip", extensionID, bestVer.raw, d.goos, d.goarch)
	genericAssetName := fmt.Sprintf("%s-v%s.zip", extensionID, bestVer.raw)

	var (
		matchedAsset *githubReleaseAsset
		checksumsURL string
	)
	for i := range bestRelease.Assets {
		asset := &bestRelease.Assets[i]
		if asset.Name == "checksums.txt" {
			checksumsURL = asset.BrowserDownloadURL
		}
		if asset.Name == platformAssetName {
			copied := *asset
			matchedAsset = &copied
		} else if matchedAsset == nil && asset.Name == genericAssetName {
			copied := *asset
			matchedAsset = &copied
		}
	}
	if matchedAsset == nil || strings.TrimSpace(matchedAsset.BrowserDownloadURL) == "" {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: %s (%s)", ErrReleaseAssetNotFound, extensionID, bestRelease.TagName)
	}

	return resolvedExtensionRelease{
		version:      bestVer,
		asset:        *matchedAsset,
		checksumsURL: checksumsURL,
	}, nil
}

func parseLinkNext(linkHeader string) string {
	match := releaseLinkNextPattern.FindStringSubmatch(linkHeader)
	if len(match) < 2 {
		return ""
	}
	return strings.TrimSpace(match[1])
}

func (d *releaseDownloader) downloadToFile(
	ctx context.Context,
	rawURL string,
	destPath string,
	expectedSize int64,
	onProgress func(downloaded, total int64),
) (string, error) {
	if err := d.isAllowedURL(rawURL); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	req.Header.Set("User-Agent", extensionsUserAgent)

	resp, err := d.downloadClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		return "", ErrReleaseRateLimited
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%w: download status %d", ErrReleaseNetwork, resp.StatusCode)
	}

	total := resp.ContentLength
	if total <= 0 && expectedSize > 0 {
		total = expectedSize
	}
	if total > maxZipFileBytes {
		return "", fmt.Errorf("%w: release asset size %d exceeds limit", ErrPackageTooLarge, total)
	}

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) //nolint:gosec // G304: destPath is a temp file under userDir
	if err != nil {
		return "", fmt.Errorf("create download file: %w", err)
	}

	hasher := sha256.New()
	writer := io.MultiWriter(out, hasher)
	buf := make([]byte, 32*1024)
	var downloaded int64
	lastEmit := time.Time{}
	lastPercent := -1

	if onProgress != nil {
		onProgress(0, total)
		lastEmit = time.Now()
		lastPercent = 0
	}

	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			downloaded += int64(n)
			if downloaded > maxZipFileBytes {
				_ = out.Close()
				return "", fmt.Errorf("%w: downloaded archive exceeds %d bytes", ErrPackageTooLarge, maxZipFileBytes)
			}
			if _, writeErr := writer.Write(buf[:n]); writeErr != nil {
				_ = out.Close()
				return "", fmt.Errorf("write downloaded archive: %w", writeErr)
			}
			if onProgress != nil {
				pct := computeProgressPercent(downloaded, total)
				now := time.Now()
				if now.Sub(lastEmit) >= progressEmitInterval || (pct >= 0 && pct-lastPercent >= 2) {
					onProgress(downloaded, total)
					lastEmit = now
					if pct >= 0 {
						lastPercent = pct
					}
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = out.Close()
			return "", fmt.Errorf("%w: stream download failed: %v", ErrReleaseNetwork, readErr)
		}
	}

	if err := out.Close(); err != nil {
		return "", fmt.Errorf("close downloaded archive: %w", err)
	}
	if downloaded <= 0 {
		return "", fmt.Errorf("%w: downloaded archive is empty", ErrInvalidZipPackage)
	}
	if onProgress != nil {
		onProgress(downloaded, total)
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}

func (d *releaseDownloader) fetchChecksumsText(ctx context.Context, rawURL string) (map[string]string, error) {
	if err := d.isAllowedURL(rawURL); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	req.Header.Set("User-Agent", extensionsUserAgent)

	resp, err := d.apiClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	defer func() {
		_ = resp.Body.Close()
	}()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: checksums status %d", ErrReleaseNetwork, resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxChecksumsFileBytes+1))
	if err != nil {
		return nil, fmt.Errorf("%w: read checksums: %v", ErrReleaseNetwork, err)
	}
	if int64(len(data)) > maxChecksumsFileBytes {
		return nil, fmt.Errorf("%w: checksums file too large", ErrReleaseChecksumMismatch)
	}
	return parseChecksumsMap(string(data))
}

func parseChecksumsMap(content string) (map[string]string, error) {
	result := make(map[string]string)
	scanner := bufio.NewScanner(strings.NewReader(content))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		match := checksumLineRegex.FindStringSubmatch(line)
		if len(match) != 3 {
			return nil, fmt.Errorf("%w: invalid checksums line %q", ErrReleaseChecksumMismatch, line)
		}
		result[strings.TrimSpace(match[2])] = strings.ToLower(match[1])
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("%w: scan checksums: %v", ErrReleaseChecksumMismatch, err)
	}
	return result, nil
}

func verifyStagingChecksums(stagingDir string) (bool, error) {
	checksumsPath := filepath.Join(stagingDir, "checksums.txt")
	raw, err := os.ReadFile(checksumsPath) //nolint:gosec // G304: checksumsPath scoped to stagingDir
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("%w: read staging checksums.txt: %v", ErrReleaseChecksumMismatch, err)
	}
	entries, err := parseChecksumsMap(string(raw))
	if err != nil {
		return false, err
	}
	hasManifest := false
	for relRaw, expectedHash := range entries {
		cleanRel, err := sanitizeRelativeFilePath(relRaw)
		if err != nil {
			return false, fmt.Errorf("%w: unsafe path %q in checksums.txt", ErrReleaseChecksumMismatch, relRaw)
		}
		if cleanRel == "manifest.json" {
			hasManifest = true
		}
		if err := ensureStagingRegularFile(stagingDir, cleanRel); err != nil {
			return false, fmt.Errorf("%w: missing file %q listed in checksums.txt", ErrReleaseChecksumMismatch, cleanRel)
		}
		filePath := filepath.Join(stagingDir, filepath.FromSlash(cleanRel))
		actualHash, err := sha256FileHex(filePath)
		if err != nil {
			return false, fmt.Errorf("%w: hash %q: %v", ErrReleaseChecksumMismatch, cleanRel, err)
		}
		if actualHash != expectedHash {
			return false, fmt.Errorf("%w: hash mismatch for %q", ErrReleaseChecksumMismatch, cleanRel)
		}
	}
	if !hasManifest {
		return false, fmt.Errorf("%w: checksums.txt must cover manifest.json", ErrReleaseChecksumMismatch)
	}
	return true, nil
}

func sha256FileHex(filePath string) (string, error) {
	f, err := os.Open(filePath) //nolint:gosec // G304: filePath validated under stagingDir
	if err != nil {
		return "", err
	}
	defer func() {
		_ = f.Close()
	}()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func computeProgressPercent(downloaded, total int64) int {
	if total <= 0 {
		return -1
	}
	if downloaded >= total {
		return 100
	}
	return int((downloaded * 100) / total)
}

// InstallBuiltin 从本仓 GitHub Releases 下载并安装指定的内置扩展。
// 下载期间通过 extensions:event（action="install_progress"）推送进度，
// 校验并原子落盘至 userDir/<id>/ 后更新为已安装启用态并广播 action="installed"。
func (s *Service) InstallBuiltin(ctx context.Context, id string) (ExtensionState, error) {
	if !IsValidExtensionID(id) {
		return ExtensionState{}, fmt.Errorf("%w: %q", ErrInvalidExtensionID, id)
	}
	if strings.TrimSpace(s.userDir) == "" {
		return ExtensionState{}, fmt.Errorf("extensions user directory is empty")
	}

	s.mu.Lock()
	st, ok := s.states[id]
	if !ok {
		s.mu.Unlock()
		return ExtensionState{}, fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if st.Source != SourceBuiltin {
		s.mu.Unlock()
		return ExtensionState{}, fmt.Errorf("%w: %s", ErrNotBuiltinExtension, id)
	}
	if _, busy := s.installing[id]; busy {
		s.mu.Unlock()
		return ExtensionState{}, fmt.Errorf("%w: %s", ErrInstallInProgress, id)
	}
	s.installing[id] = struct{}{}
	catalogLogo := s.builtinCatalog[id].Logo
	emitter := s.emitter
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		delete(s.installing, id)
		s.mu.Unlock()
	}()

	if err := os.MkdirAll(s.userDir, 0o750); err != nil {
		return ExtensionState{}, fmt.Errorf("create extensions directory: %w", err)
	}

	resolved, err := s.releaseClient.resolveLatestRelease(ctx, id)
	if err != nil {
		return ExtensionState{}, err
	}

	tmpZip, err := os.CreateTemp(s.userDir, fmt.Sprintf(".download-%s-*.zip", id))
	if err != nil {
		return ExtensionState{}, fmt.Errorf("create temp download file: %w", err)
	}
	tmpZipPath := tmpZip.Name()
	_ = tmpZip.Close()
	defer func() {
		_ = os.Remove(tmpZipPath)
	}()

	zipHash, err := s.releaseClient.downloadToFile(ctx, resolved.asset.BrowserDownloadURL, tmpZipPath, resolved.asset.Size, func(downloaded, total int64) {
		if emitter == nil {
			return
		}
		pct := computeProgressPercent(downloaded, total)
		if pct < 0 {
			pct = 0
		}
		emitter(EventName, ExtensionEvent{
			Action:   "install_progress",
			Revision: 0,
			Payload: InstallProgressPayload{
				ID:         id,
				Downloaded: downloaded,
				Total:      total,
				Percent:    pct,
			},
		})
	})
	if err != nil {
		return ExtensionState{}, err
	}

	standaloneVerified := false
	if resolved.checksumsURL != "" {
		releaseChecksums, err := s.releaseClient.fetchChecksumsText(ctx, resolved.checksumsURL)
		if err != nil {
			return ExtensionState{}, err
		}
		expectedZipHash, hasEntry := releaseChecksums[resolved.asset.Name]
		if !hasEntry || expectedZipHash != zipHash {
			return ExtensionState{}, fmt.Errorf("%w: archive %s checksum mismatch", ErrReleaseChecksumMismatch, resolved.asset.Name)
		}
		standaloneVerified = true
	}

	reader, err := zip.OpenReader(tmpZipPath)
	if err != nil {
		return ExtensionState{}, fmt.Errorf("%w: %v", ErrInvalidZipPackage, err)
	}
	defer func() {
		_ = reader.Close()
	}()

	entries, err := collectValidatedZipEntries(reader.File)
	if err != nil {
		return ExtensionState{}, err
	}

	stagingDir, err := os.MkdirTemp(s.userDir, ".import-*")
	if err != nil {
		return ExtensionState{}, fmt.Errorf("create install staging directory: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(stagingDir)
		}
	}()

	if err := extractZipEntries(stagingDir, entries); err != nil {
		return ExtensionState{}, err
	}
	inZipVerified, err := verifyStagingChecksums(stagingDir)
	if err != nil {
		return ExtensionState{}, err
	}
	if !standaloneVerified && !inZipVerified {
		return ExtensionState{}, fmt.Errorf("%w: release archive missing checksums.txt", ErrReleaseChecksumMismatch)
	}

	manifest, err := loadAndValidateManifest(stagingDir, manifestValidationOptions{
		allowBuiltinEntries:     true,
		allowMissingBuiltinLogo: true,
		expectedID:              id,
	})
	if err != nil {
		return ExtensionState{}, err
	}
	if strings.TrimSpace(manifest.Logo) == "" && strings.TrimSpace(catalogLogo) != "" {
		manifest.Logo = catalogLogo
	}

	if err := writeStagingEnabledState(stagingDir); err != nil {
		return ExtensionState{}, err
	}

	s.mu.Lock()
	current, exists := s.states[id]
	if !exists || current.Source != SourceBuiltin {
		s.mu.Unlock()
		return ExtensionState{}, fmt.Errorf("%w: %s", ErrNotBuiltinExtension, id)
	}
	targetDir := filepath.Join(s.userDir, id)
	if err := commitStagingDir(s.userDir, stagingDir, targetDir); err != nil {
		s.mu.Unlock()
		return ExtensionState{}, err
	}
	committed = true

	installed := ExtensionState{
		Manifest:  manifest,
		Source:    SourceBuiltin,
		Installed: true,
		Enabled:   true,
	}
	s.states[id] = installed
	s.revision++
	rev := s.revision
	emitter = s.emitter
	installedCopy := cloneExtensionState(installed)
	s.mu.Unlock()

	if emitter != nil {
		emitter(EventName, ExtensionEvent{
			Action:   "installed",
			Revision: rev,
			Payload: map[string]any{
				"id":        id,
				"installed": true,
				"enabled":   true,
				"version":   manifest.Version,
			},
		})
	}

	return installedCopy, nil
}
