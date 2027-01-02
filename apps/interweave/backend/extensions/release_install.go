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
	"log"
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
	defaultReleasesIndexBaseURL = "https://cdn.greypan.com"
	defaultReleasesIndexPath    = "/extensions/index.json"
	defaultReleasesRepository   = "pan-Z2l0aHVi/mono"
	defaultReleasesAPIBaseURL   = "https://api.github.com"
	maxReleaseListPages         = 5
	releasesListPerPage         = 100
	maxReleasesAPIBytes         = 4 << 20 // 4 MiB
	maxIndexBytes               = 4 << 20 // 4 MiB
	maxChecksumsFileBytes       = 1 << 20 // 1 MiB
	maxRedirects                = 10
	releaseAPITimeout           = 15 * time.Second
	progressEmitInterval        = 80 * time.Millisecond
	extensionsUserAgent         = "Interweave-Extensions/1.0"
	releaseSourceR2             = "r2"
	releaseSourceGitHub         = "github"
)

var (
	releaseLinkNextPattern = regexp.MustCompile(`<([^>]+)>;\s*rel="next"`)
	checksumLineRegex      = regexp.MustCompile(`^([0-9a-fA-F]{64})[ \t]+\*?(.+)$`)
	strictSHA256Regex      = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

type releaseDownloaderOptions struct {
	Repository      string
	IndexBaseURL    string
	APIBaseURL      string
	Proxy           ProxyFunc
	GOOS            string
	GOARCH          string
	AllowCustomHost bool
}

type releaseDownloader struct {
	repo             string
	indexBaseURL     string
	allowedIndexHost string
	apiBaseURL       string
	goos             string
	goarch           string
	allowCustomHost  bool
	apiClient        *http.Client
	downloadClient   *http.Client
}

type r2ExtensionsIndexDTO struct {
	SchemaVersion int                              `json:"schemaVersion"`
	UpdatedAt     string                           `json:"updatedAt"`
	Extensions    map[string]r2ExtensionCatalogDTO `json:"extensions"`
}

type r2ExtensionCatalogDTO struct {
	ID            string                           `json:"id"`
	HasBackend    bool                             `json:"hasBackend"`
	LatestVersion *string                          `json:"latestVersion"`
	Versions      map[string]r2ExtensionVersionDTO `json:"versions"`
}

type r2ExtensionVersionDTO struct {
	Version      string                   `json:"version"`
	TagName      string                   `json:"tagName"`
	ReleaseURL   string                   `json:"releaseUrl"`
	ChecksumsURL string                   `json:"checksumsUrl"`
	Assets       map[string]r2ExtAssetDTO `json:"assets"`
}

type r2ExtAssetDTO struct {
	Name        string `json:"name"`
	DownloadURL string `json:"downloadUrl"`
	SizeBytes   int64  `json:"sizeBytes"`
	SHA256      string `json:"sha256"`
}

type githubReleaseEntry struct {
	TagName    string               `json:"tag_name"`
	HTMLURL    string               `json:"html_url"`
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

	var indexBase string
	var allowedIndexHost string
	rawIndexBase := strings.TrimSpace(opts.IndexBaseURL)
	if rawIndexBase != "" {
		if base, host, err := validateReleaseIndexBaseURL(rawIndexBase, opts.AllowCustomHost); err == nil {
			indexBase = base
			allowedIndexHost = host
		} else {
			log.Printf("interweave: extensions: ignoring invalid ReleasesIndexBaseURL %q: %v", rawIndexBase, err)
		}
	} else if !opts.AllowCustomHost {
		indexBase = defaultReleasesIndexBaseURL
		allowedIndexHost = "cdn.greypan.com"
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
		repo:             repo,
		indexBaseURL:     indexBase,
		allowedIndexHost: allowedIndexHost,
		apiBaseURL:       apiBase,
		goos:             opts.GOOS,
		goarch:           opts.GOARCH,
		allowCustomHost:  opts.AllowCustomHost,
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

func validateReleaseIndexBaseURL(rawURL string, allowCustomHost bool) (string, string, error) {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return "", "", fmt.Errorf("%w: invalid index url %q", ErrReleaseNetwork, rawURL)
	}
	if parsed.User != nil {
		return "", "", fmt.Errorf("%w: userinfo is not allowed", ErrReleaseNetwork)
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" {
		return "", "", fmt.Errorf("%w: missing hostname", ErrReleaseNetwork)
	}
	if allowCustomHost {
		if parsed.Scheme != "http" && parsed.Scheme != "https" {
			return "", "", fmt.Errorf("%w: disallowed scheme %q", ErrReleaseNetwork, parsed.Scheme)
		}
		if host != "localhost" && host != "127.0.0.1" && host != "::1" {
			return "", "", fmt.Errorf("%w: disallowed dev host %q", ErrReleaseNetwork, host)
		}
		return strings.TrimRight(strings.TrimSpace(rawURL), "/"), host, nil
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return "", "", fmt.Errorf("%w: https is required", ErrReleaseNetwork)
	}
	if port := parsed.Port(); port != "" && port != "443" {
		return "", "", fmt.Errorf("%w: disallowed port %q", ErrReleaseNetwork, port)
	}
	return strings.TrimRight(strings.TrimSpace(rawURL), "/"), host, nil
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
	if parsed.User != nil {
		return fmt.Errorf("%w: userinfo is not allowed", ErrReleaseNetwork)
	}
	if port := parsed.Port(); port != "" && port != "443" {
		return fmt.Errorf("%w: disallowed port %q", ErrReleaseNetwork, port)
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "api.github.com" ||
		host == "github.com" ||
		host == "githubusercontent.com" ||
		strings.HasSuffix(host, ".githubusercontent.com") ||
		host == "cdn.greypan.com" ||
		(d.allowedIndexHost != "" && host == d.allowedIndexHost) {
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
	version        parsedSemVer
	asset          githubReleaseAsset
	checksumsURL   string
	expectedSHA256 string
	releaseURL     string
	source         string
}

func (d *releaseDownloader) fetchR2Index(ctx context.Context) (*r2ExtensionsIndexDTO, error) {
	indexURL := d.indexBaseURL + defaultReleasesIndexPath
	if err := d.isAllowedURL(indexURL); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, indexURL, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", extensionsUserAgent)

	resp, err := d.apiClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
	}
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxIndexBytes+1))
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w: r2 index status %d", ErrReleaseNetwork, resp.StatusCode)
	}
	if readErr != nil {
		return nil, fmt.Errorf("%w: read r2 index: %v", ErrReleaseNetwork, readErr)
	}
	if int64(len(body)) > maxIndexBytes {
		return nil, fmt.Errorf("%w: r2 index response too large", ErrReleaseNetwork)
	}

	var idx r2ExtensionsIndexDTO
	if err := json.Unmarshal(body, &idx); err != nil {
		return nil, fmt.Errorf("%w: parse r2 index json: %v", ErrReleaseNetwork, err)
	}
	if idx.SchemaVersion != 1 {
		return nil, fmt.Errorf("%w: unsupported r2 index schemaVersion %d", ErrReleaseNetwork, idx.SchemaVersion)
	}
	if idx.Extensions == nil {
		return nil, fmt.Errorf("%w: r2 index missing extensions map", ErrReleaseNetwork)
	}
	return &idx, nil
}

func (d *releaseDownloader) resolveReleaseFromR2Index(idx *r2ExtensionsIndexDTO, extensionID string) (resolvedExtensionRelease, error) {
	if idx == nil {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: r2 index is empty", ErrReleaseNotFound)
	}
	entry, ok := idx.Extensions[extensionID]
	if !ok || entry.LatestVersion == nil {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: %s not in r2 index", ErrReleaseNotFound, extensionID)
	}
	ver, ok := parseStableSemVer(*entry.LatestVersion)
	if !ok {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: invalid version %q in r2 index for %s", ErrReleaseNetwork, *entry.LatestVersion, extensionID)
	}
	verEntry, ok := entry.Versions[ver.raw]
	if !ok {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: version %s missing in r2 index for %s", ErrReleaseNotFound, ver.raw, extensionID)
	}

	var (
		asset    r2ExtAssetDTO
		hasAsset bool
	)
	if entry.HasBackend {
		platformKey := fmt.Sprintf("%s-%s", d.goos, d.goarch)
		asset, hasAsset = verEntry.Assets[platformKey]
	} else {
		asset, hasAsset = verEntry.Assets["universal"]
	}
	if !hasAsset {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: %s (%s) missing platform asset in r2 index", ErrReleaseAssetNotFound, extensionID, ver.raw)
	}
	if strings.TrimSpace(asset.DownloadURL) == "" {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: empty downloadUrl in r2 index for %s", ErrReleaseAssetNotFound, extensionID)
	}
	if err := d.isAllowedURL(asset.DownloadURL); err != nil {
		return resolvedExtensionRelease{}, err
	}
	if asset.SizeBytes <= 0 || asset.SizeBytes > maxZipFileBytes {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: invalid sizeBytes %d in r2 index for %s", ErrPackageTooLarge, asset.SizeBytes, extensionID)
	}
	normalizedSHA := strings.ToLower(strings.TrimSpace(asset.SHA256))
	if !strictSHA256Regex.MatchString(normalizedSHA) {
		return resolvedExtensionRelease{}, fmt.Errorf("%w: invalid sha256 in r2 index for %s", ErrReleaseChecksumMismatch, extensionID)
	}
	checksumsURL := strings.TrimSpace(verEntry.ChecksumsURL)
	if checksumsURL != "" {
		if err := d.isAllowedURL(checksumsURL); err != nil {
			checksumsURL = ""
		}
	}

	releaseURL := strings.TrimSpace(verEntry.ReleaseURL)
	if releaseURL != "" {
		if err := d.isAllowedURL(releaseURL); err != nil {
			releaseURL = ""
		}
	}

	return resolvedExtensionRelease{
		version: ver,
		asset: githubReleaseAsset{
			Name:               asset.Name,
			BrowserDownloadURL: asset.DownloadURL,
			Size:               asset.SizeBytes,
		},
		checksumsURL:   checksumsURL,
		expectedSHA256: normalizedSHA,
		releaseURL:     releaseURL,
		source:         releaseSourceR2,
	}, nil
}

func (d *releaseDownloader) listGitHubReleases(ctx context.Context) ([]githubReleaseEntry, error) {
	nextURL := fmt.Sprintf("%s/repos/%s/releases?per_page=%d", d.apiBaseURL, d.repo, releasesListPerPage)
	var all []githubReleaseEntry

	for page := 0; page < maxReleaseListPages && nextURL != ""; page++ {
		if err := d.isAllowedURL(nextURL); err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, nextURL, nil)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", extensionsUserAgent)

		resp, err := d.apiClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrReleaseNetwork, err)
		}

		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxReleasesAPIBytes+1))
		_ = resp.Body.Close()

		if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
			return nil, ErrReleaseRateLimited
		}
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("%w: github releases api status %d", ErrReleaseNetwork, resp.StatusCode)
		}
		if readErr != nil {
			return nil, fmt.Errorf("%w: read releases api: %v", ErrReleaseNetwork, readErr)
		}
		if int64(len(body)) > maxReleasesAPIBytes {
			return nil, fmt.Errorf("%w: releases api response too large", ErrReleaseNetwork)
		}

		var entries []githubReleaseEntry
		if err := json.Unmarshal(body, &entries); err != nil {
			return nil, fmt.Errorf("%w: parse releases json: %v", ErrReleaseNetwork, err)
		}
		all = append(all, entries...)
		nextURL = parseLinkNext(resp.Header.Get("Link"))
	}

	return all, nil
}

func (d *releaseDownloader) resolveReleaseFromList(entries []githubReleaseEntry, extensionID string) (resolvedExtensionRelease, error) {
	tagPrefix := fmt.Sprintf("ext/%s/v", extensionID)
	var (
		bestRelease *githubReleaseEntry
		bestVer     parsedSemVer
	)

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
		releaseURL:   strings.TrimSpace(bestRelease.HTMLURL),
		source:       releaseSourceGitHub,
	}, nil
}

func (d *releaseDownloader) resolveLatestReleaseFromGitHub(ctx context.Context, extensionID string) (resolvedExtensionRelease, error) {
	entries, err := d.listGitHubReleases(ctx)
	if err != nil {
		return resolvedExtensionRelease{}, err
	}
	return d.resolveReleaseFromList(entries, extensionID)
}

func (d *releaseDownloader) resolveLatestRelease(ctx context.Context, extensionID string) (resolvedExtensionRelease, error) {
	if d.indexBaseURL != "" {
		idx, err := d.fetchR2Index(ctx)
		if err == nil {
			resolved, resolveErr := d.resolveReleaseFromR2Index(idx, extensionID)
			if resolveErr == nil {
				return resolved, nil
			}
			log.Printf("interweave: extensions: r2 index resolve failed for %s, falling back to github: %v", extensionID, resolveErr)
		} else {
			if ctx.Err() != nil {
				return resolvedExtensionRelease{}, ctx.Err()
			}
			log.Printf("interweave: extensions: r2 index fetch failed, falling back to github: %v", err)
		}
	}
	if ctx.Err() != nil {
		return resolvedExtensionRelease{}, ctx.Err()
	}
	return d.resolveLatestReleaseFromGitHub(ctx, extensionID)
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

// CheckUpdates 检查所有已安装内置扩展的可用更新（R2 索引优先 + GitHub Releases API 回退）。
// 采用 best-effort 部分成功语义：单个扩展缺失或回退失败时跳过并记日志，
// 仅在全部目标扩展均因网络/限流失败且无任何成功结果时返回错误。
func (s *Service) CheckUpdates(ctx context.Context) ([]ExtensionUpdateInfo, error) {
	s.mu.RLock()
	targets := make([]ExtensionState, 0)
	for _, st := range s.states {
		if st.Source == SourceBuiltin && st.Installed {
			targets = append(targets, cloneExtensionState(st))
		}
	}
	s.mu.RUnlock()

	if len(targets) == 0 {
		return []ExtensionUpdateInfo{}, nil
	}
	sortExtensionStates(targets)

	resolvedByID := make(map[string]resolvedExtensionRelease, len(targets))
	missing := make([]ExtensionState, 0)
	var firstErr error

	if s.releaseClient.indexBaseURL != "" {
		idx, err := s.releaseClient.fetchR2Index(ctx)
		if err == nil {
			for _, st := range targets {
				rel, resolveErr := s.releaseClient.resolveReleaseFromR2Index(idx, st.Manifest.ID)
				if resolveErr == nil {
					resolvedByID[st.Manifest.ID] = rel
				} else {
					log.Printf("interweave: extensions: r2 index resolve failed for %s during checkUpdates, queuing github fallback: %v", st.Manifest.ID, resolveErr)
					missing = append(missing, st)
				}
			}
		} else {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			firstErr = err
			log.Printf("interweave: extensions: r2 index fetch failed during checkUpdates, falling back to github: %v", err)
			missing = append(missing, targets...)
		}
	} else {
		missing = append(missing, targets...)
	}

	if len(missing) > 0 {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		entries, err := s.releaseClient.listGitHubReleases(ctx)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			log.Printf("interweave: extensions: github fallback list failed during checkUpdates: %v", err)
		} else {
			for _, st := range missing {
				rel, resolveErr := s.releaseClient.resolveReleaseFromList(entries, st.Manifest.ID)
				if resolveErr == nil {
					resolvedByID[st.Manifest.ID] = rel
				} else {
					if firstErr == nil && !errors.Is(resolveErr, ErrReleaseNotFound) && !errors.Is(resolveErr, ErrReleaseAssetNotFound) {
						firstErr = resolveErr
					}
					log.Printf("interweave: extensions: skip update check for %s: %v", st.Manifest.ID, resolveErr)
				}
			}
		}
	}

	results := make([]ExtensionUpdateInfo, 0, len(resolvedByID))
	for _, st := range targets {
		rel, ok := resolvedByID[st.Manifest.ID]
		if !ok {
			continue
		}
		currentVer, currentOK := parseStableSemVer(st.Manifest.Version)
		hasUpdate := !currentOK || rel.version.greaterThan(currentVer)
		results = append(results, ExtensionUpdateInfo{
			ID:             st.Manifest.ID,
			CurrentVersion: st.Manifest.Version,
			LatestVersion:  rel.version.raw,
			HasUpdate:      hasUpdate,
			SizeBytes:      rel.asset.Size,
			ReleaseURL:     rel.releaseURL,
			Source:         rel.source,
		})
	}

	if len(results) == 0 && firstErr != nil {
		return nil, firstErr
	}
	return results, nil
}

func (s *Service) downloadAndVerifyArchive(
	ctx context.Context,
	id string,
	resolved resolvedExtensionRelease,
	phase string,
	emitter EventEmitter,
) (string, bool, error) {
	tmpZip, err := os.CreateTemp(s.userDir, fmt.Sprintf(".download-%s-*.zip", id))
	if err != nil {
		return "", false, fmt.Errorf("create temp download file: %w", err)
	}
	tmpZipPath := tmpZip.Name()
	_ = tmpZip.Close()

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
				Phase:      phase,
			},
		})
	})
	if err != nil {
		_ = os.Remove(tmpZipPath)
		return "", false, err
	}

	standaloneVerified := false
	if resolved.expectedSHA256 != "" {
		if zipHash != resolved.expectedSHA256 {
			_ = os.Remove(tmpZipPath)
			return "", false, fmt.Errorf("%w: archive %s checksum mismatch", ErrReleaseChecksumMismatch, resolved.asset.Name)
		}
		standaloneVerified = true
	} else if resolved.checksumsURL != "" {
		releaseChecksums, err := s.releaseClient.fetchChecksumsText(ctx, resolved.checksumsURL)
		if err != nil {
			_ = os.Remove(tmpZipPath)
			return "", false, err
		}
		expectedZipHash, hasEntry := releaseChecksums[resolved.asset.Name]
		if !hasEntry || expectedZipHash != zipHash {
			_ = os.Remove(tmpZipPath)
			return "", false, fmt.Errorf("%w: archive %s checksum mismatch", ErrReleaseChecksumMismatch, resolved.asset.Name)
		}
		standaloneVerified = true
	}
	return tmpZipPath, standaloneVerified, nil
}

// InstallBuiltin 从 R2（回退 GitHub Releases）下载并安装指定的内置扩展。
func (s *Service) InstallBuiltin(ctx context.Context, id string) (ExtensionState, error) {
	res, err := s.installOrUpdateBuiltin(ctx, id, false)
	if err != nil {
		return ExtensionState{}, err
	}
	return res.Extension, nil
}

// UpdateBuiltin 检查并原子更新指定的已安装内置扩展，保留用户原有的启停状态。
// 若远端无更新版本则幂等返回 Updated=false，不执行下载或覆盖。
func (s *Service) UpdateBuiltin(ctx context.Context, id string) (UpdateExtensionResult, error) {
	return s.installOrUpdateBuiltin(ctx, id, true)
}

func (s *Service) installOrUpdateBuiltin(ctx context.Context, id string, isUpdate bool) (UpdateExtensionResult, error) {
	if !IsValidExtensionID(id) {
		return UpdateExtensionResult{}, fmt.Errorf("%w: %q", ErrInvalidExtensionID, id)
	}
	if strings.TrimSpace(s.userDir) == "" {
		return UpdateExtensionResult{}, fmt.Errorf("extensions user directory is empty")
	}

	s.mu.Lock()
	st, ok := s.states[id]
	if !ok {
		s.mu.Unlock()
		return UpdateExtensionResult{}, fmt.Errorf("%w: %s", ErrExtensionNotFound, id)
	}
	if st.Source != SourceBuiltin {
		s.mu.Unlock()
		return UpdateExtensionResult{}, fmt.Errorf("%w: %s", ErrNotBuiltinExtension, id)
	}
	if isUpdate && !st.Installed {
		s.mu.Unlock()
		return UpdateExtensionResult{}, fmt.Errorf("%w: %s", ErrExtensionNotInstalled, id)
	}
	if _, busy := s.installing[id]; busy {
		s.mu.Unlock()
		return UpdateExtensionResult{}, fmt.Errorf("%w: %s", ErrInstallInProgress, id)
	}
	s.installing[id] = struct{}{}
	prevState := cloneExtensionState(st)
	prevEnabled := st.Enabled
	prevVersion := st.Manifest.Version
	catalogLogo := s.builtinCatalog[id].Logo
	emitter := s.emitter
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		delete(s.installing, id)
		s.mu.Unlock()
	}()

	if err := os.MkdirAll(s.userDir, 0o750); err != nil {
		return UpdateExtensionResult{}, fmt.Errorf("create extensions directory: %w", err)
	}

	phase := "install"
	if isUpdate {
		phase = "update"
	}

	resolved, err := s.releaseClient.resolveLatestRelease(ctx, id)
	if err != nil {
		return UpdateExtensionResult{}, err
	}

	if isUpdate {
		if currentVer, ok := parseStableSemVer(prevVersion); ok && !resolved.version.greaterThan(currentVer) {
			return UpdateExtensionResult{
				Extension:       prevState,
				Updated:         false,
				PreviousVersion: prevVersion,
			}, nil
		}
	}

	tmpZipPath, standaloneVerified, err := s.downloadAndVerifyArchive(ctx, id, resolved, phase, emitter)
	if err != nil {
		// 下载或校验阶段若源为 R2 且上下文未取消，自动回退 GitHub Releases 重试一次。
		if resolved.source == releaseSourceR2 && ctx.Err() == nil {
			log.Printf("interweave: extensions: r2 download/verify failed for %s, falling back to github: %v", id, err)
			ghResolved, ghErr := s.releaseClient.resolveLatestReleaseFromGitHub(ctx, id)
			if ghErr != nil {
				log.Printf("interweave: extensions: github fallback resolve failed for %s: %v", id, ghErr)
				return UpdateExtensionResult{}, fmt.Errorf("%w (github fallback: %v)", err, ghErr)
			}
			if isUpdate {
				if currentVer, ok := parseStableSemVer(prevVersion); ok && !ghResolved.version.greaterThan(currentVer) {
					return UpdateExtensionResult{
						Extension:       prevState,
						Updated:         false,
						PreviousVersion: prevVersion,
					}, nil
				}
			}
			resolved = ghResolved
			tmpZipPath, standaloneVerified, err = s.downloadAndVerifyArchive(ctx, id, resolved, phase, emitter)
			if err != nil {
				return UpdateExtensionResult{}, err
			}
		} else {
			return UpdateExtensionResult{}, err
		}
	}
	defer func() {
		_ = os.Remove(tmpZipPath)
	}()

	reader, err := zip.OpenReader(tmpZipPath)
	if err != nil {
		return UpdateExtensionResult{}, fmt.Errorf("%w: %v", ErrInvalidZipPackage, err)
	}
	defer func() {
		_ = reader.Close()
	}()

	entries, err := collectValidatedZipEntries(reader.File)
	if err != nil {
		return UpdateExtensionResult{}, err
	}

	stagingDir, err := os.MkdirTemp(s.userDir, ".import-*")
	if err != nil {
		return UpdateExtensionResult{}, fmt.Errorf("create install staging directory: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(stagingDir)
		}
	}()

	if err := extractZipEntries(stagingDir, entries); err != nil {
		return UpdateExtensionResult{}, err
	}
	inZipVerified, err := verifyStagingChecksums(stagingDir)
	if err != nil {
		return UpdateExtensionResult{}, err
	}
	if !standaloneVerified && !inZipVerified {
		return UpdateExtensionResult{}, fmt.Errorf("%w: release archive missing checksums.txt", ErrReleaseChecksumMismatch)
	}

	manifest, err := loadAndValidateManifest(stagingDir, manifestValidationOptions{
		allowMissingBuiltinLogo: true,
		expectedID:              id,
		goos:                    s.releaseClient.goos,
		goarch:                  s.releaseClient.goarch,
	})
	if err != nil {
		return UpdateExtensionResult{}, err
	}
	if strings.TrimSpace(manifest.Logo) == "" && strings.TrimSpace(catalogLogo) != "" {
		manifest.Logo = catalogLogo
	}

	targetEnabled := true
	if isUpdate {
		targetEnabled = prevEnabled
	}
	if err := writeStagingState(stagingDir, targetEnabled); err != nil {
		return UpdateExtensionResult{}, err
	}

	rt := s.runtime
	if rt != nil {
		if err := rt.Stop(ctx, id); err != nil {
			log.Printf("interweave: extensions: stop %s before install/update failed: %v", id, err)
		}
	}

	s.mu.Lock()
	current, exists := s.states[id]
	if !exists || current.Source != SourceBuiltin {
		s.mu.Unlock()
		return UpdateExtensionResult{}, fmt.Errorf("%w: %s", ErrNotBuiltinExtension, id)
	}
	targetDir := filepath.Join(s.userDir, id)
	if err := commitStagingDir(s.userDir, stagingDir, targetDir); err != nil {
		s.mu.Unlock()
		return UpdateExtensionResult{}, err
	}
	committed = true

	installed := ExtensionState{
		Manifest:  manifest,
		Source:    SourceBuiltin,
		Installed: true,
		Enabled:   targetEnabled,
		SizeBytes: dirSizeBytes(targetDir),
	}
	s.states[id] = installed
	s.revision++
	rev := s.revision
	emitter = s.emitter
	installedCopy := cloneExtensionState(installed)
	s.mu.Unlock()

	if rt != nil && installedCopy.Enabled && installedCopy.Manifest.Backend != nil && strings.TrimSpace(installedCopy.Manifest.Backend.Entry) != "" {
		if err := rt.Start(ctx, installedCopy); err != nil {
			log.Printf("interweave: extensions: start %s after install/update failed: %v", id, err)
		}
	}

	if emitter != nil {
		if isUpdate {
			emitter(EventName, ExtensionEvent{
				Action:   "updated",
				Revision: rev,
				Payload: map[string]any{
					"id":              id,
					"installed":       true,
					"enabled":         targetEnabled,
					"version":         manifest.Version,
					"previousVersion": prevVersion,
				},
			})
		} else {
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
	}

	return UpdateExtensionResult{
		Extension:       installedCopy,
		Updated:         true,
		PreviousVersion: prevVersion,
	}, nil
}
