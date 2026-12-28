package updater

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/proxyfallback"
)

const (
	defaultManifestBaseURL = "https://cdn.greypan.com"
	defaultAPIBaseURL      = "https://api.github.com"
	defaultWebBaseURL      = "https://github.com"
	defaultRepository      = "pan-Z2l0aHVi/mono"
	maxReleasePages        = 5
	releasesPerPage        = 100
	maxManifestBytes       = 1 << 20   // 1 MiB
	maxChecksumsBytes      = 1 << 20   // 1 MiB
	maxSignatureBytes      = 1024      // 1 KiB
	maxInstallerBytes      = 512 << 20 // 512 MiB
	maxDownloadAttempts    = 4
	checkTimeout           = 15 * time.Second
	downloadIdleTimeout    = 30 * time.Second
	releaseCacheSchema     = 3
	releaseCacheFileName   = "release-cache.json"
	updaterUserAgent       = "Interweave-Updater/1.0"
)

var (
	// ErrRateLimited 表示 GitHub API 触发匿名限流（HTTP 403/429）。
	ErrRateLimited = errors.New("GitHub API 请求频率超限，请稍后重试或直接打开发布页下载")
	// ErrNoReleaseFound 表示翻页上限内未检索到任何 interweave/v* 正式版 Release。
	ErrNoReleaseFound = errors.New("未在最近发布记录中找到 Interweave 正式版，请打开发布页确认")
	// ErrIncompleteRelease 表示最新版本缺少 checksums.txt 或发布文件尚未上传完整。
	ErrIncompleteRelease = errors.New("最新版本发布文件尚未上传完整，请稍后重试")
	// ErrPlatformAssetUnavailable 表示最新版本发布聚合已完成（含 checksums.txt），但未提供当前平台的安装包。
	ErrPlatformAssetUnavailable = errors.New("最新版本暂未提供当前平台的安装包，请前往发布页查看")
	// ErrInsufficientDiskSpace 表示目标缓存分区可用磁盘空间不足（至少需要 3 倍安装包体积）。
	ErrInsufficientDiskSpace = errors.New("磁盘可用空间不足，请清理空间后重试")

	errDownloadIdleTimeout = errors.New("下载连接长时间无响应（超时）")
	errInstallerTooLarge   = errors.New("安装包体积超出 512 MB 安全上限，已中止下载")
	errSHA256Mismatch      = errors.New("安装包 SHA-256 校验失败（文件可能已损坏或被篡改）")
)

var (
	checksumLinePattern  = regexp.MustCompile(`^([0-9a-fA-F]{64})[ \t]+\*?(.+)$`)
	strictSHA256Pattern  = regexp.MustCompile(`^[0-9a-f]{64}$`)
	contentRangePattern  = regexp.MustCompile(`^bytes (\d+)-(\d+)/(\d+)$`)
	unsatisfiablePattern = regexp.MustCompile(`^bytes \*/(\d+)$`)
	linkNextPattern      = regexp.MustCompile(`<([^>]+)>;\s*rel="next"`)
	htmlTagPattern       = regexp.MustCompile(`<[^>]+>`)
	htmlBreakPattern     = regexp.MustCompile(`(?i)<br\s*/?>|</(?:p|div|li|h[1-6]|tr)>`)
	htmlListItemPattern  = regexp.MustCompile(`(?i)<li[^>]*>`)
	assetHrefPattern     = regexp.MustCompile(`href="(/[^"]+/releases/download/[^"]+)"`)

	defaultDownloadRetryDelays = []time.Duration{
		500 * time.Millisecond,
		1 * time.Second,
		2 * time.Second,
	}
)

// ProxyFunc 与 http.Transport.Proxy 同构，允许注入 backend/native/service.SystemProxy。
type ProxyFunc func(*http.Request) (*url.URL, error)

// ReleaseInfo 表示已筛选、已校验资产完整性的 Interweave 正式版发布信息。
type ReleaseInfo struct {
	Version                 SemVer `json:"version"`
	TagName                 string `json:"tagName"`
	HTMLURL                 string `json:"htmlUrl"`
	Body                    string `json:"body"`
	AssetName               string `json:"assetName"`
	AssetURL                string `json:"assetUrl"`
	AssetSize               int64  `json:"assetSize"`
	AssetSHA256             string `json:"assetSha256,omitempty"`
	ChecksumsURL            string `json:"checksumsUrl"`
	ChecksumsSigURL         string `json:"checksumsSigUrl"`
	FallbackAssetURL        string `json:"fallbackAssetUrl,omitempty"`
	FallbackChecksumsURL    string `json:"fallbackChecksumsUrl,omitempty"`
	FallbackChecksumsSigURL string `json:"fallbackChecksumsSigUrl,omitempty"`
}

// DownloadProgress 描述下载进度回调数据。
type DownloadProgress struct {
	Downloaded int64
	Total      int64
}

type releaseCacheRecord struct {
	SchemaVersion int          `json:"schemaVersion"`
	Source        string       `json:"source"`
	ManifestURL   string       `json:"manifestUrl"`
	ETag          string       `json:"etag"`
	LatestRelease *ReleaseInfo `json:"latestRelease"`
	CheckedAt     time.Time    `json:"checkedAt"`
}

type r2ReleaseAssetDTO struct {
	Name        string `json:"name"`
	DownloadURL string `json:"downloadUrl"`
	SizeBytes   int64  `json:"sizeBytes"`
	SHA256      string `json:"sha256"`
}

type r2ReleaseManifestDTO struct {
	Version                 string             `json:"version"`
	TagName                 string             `json:"tagName"`
	ReleaseURL              string             `json:"releaseUrl"`
	PublishedAt             string             `json:"publishedAt"`
	ReleaseNotes            string             `json:"releaseNotes"`
	MacOSAsset              *r2ReleaseAssetDTO `json:"macosAsset"`
	WindowsAsset            *r2ReleaseAssetDTO `json:"windowsAsset"`
	LinuxAsset              *r2ReleaseAssetDTO `json:"linuxAsset"`
	ChecksumsAsset          *r2ReleaseAssetDTO `json:"checksumsAsset"`
	ChecksumsSignatureAsset *r2ReleaseAssetDTO `json:"checksumsSignatureAsset"`
}

type githubReleaseDTO struct {
	TagName    string           `json:"tag_name"`
	HTMLURL    string           `json:"html_url"`
	Body       string           `json:"body"`
	Draft      bool             `json:"draft"`
	Prerelease bool             `json:"prerelease"`
	Assets     []githubAssetDTO `json:"assets"`
}

type githubAssetDTO struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

// ReleaseClientOptions 配置 R2 清单与 GitHub Releases 检查与下载客户端。
type ReleaseClientOptions struct {
	Repository        string
	ManifestBaseURL   string
	APIBaseURL        string
	WebBaseURL        string
	GOOS              string
	GOARCH            string
	CacheDir          string
	Proxy             ProxyFunc
	DiskSpace         func(path string) (uint64, error)
	RetryDelays       []time.Duration     // 可选，供测试覆盖退避延迟
	SigningPublicKeys []ed25519.PublicKey // 可选，供单测注入临时公钥；生产默认内置受信任公钥列表
	AllowCustomHost   bool                // 仅用于本地 httptest 单测；生产环境始终为 false
}

// ReleaseClient 负责优先从 R2 清单检索最新稳定版并支持双层 GitHub 回退与断点续传下载校验。
type ReleaseClient struct {
	repo              string
	manifestBaseURL   string
	manifestHost      string
	apiBaseURL        string
	webBaseURL        string
	goos              string
	goarch            string
	cacheDir          string
	checkClient       *http.Client
	downloadClient    *http.Client
	diskSpace         func(path string) (uint64, error)
	retryDelays       []time.Duration
	signingPublicKeys []ed25519.PublicKey
	allowCustomHost   bool
}

// NewReleaseClient 创建更新检查与下载客户端，默认优先走 R2 静态清单并强制 HTTPS 与域白名单。
func NewReleaseClient(opts ReleaseClientOptions) *ReleaseClient {
	repo := strings.TrimSpace(opts.Repository)
	if repo == "" {
		repo = defaultRepository
	}
	baseURL := strings.TrimRight(strings.TrimSpace(opts.APIBaseURL), "/")
	if baseURL == "" {
		baseURL = defaultAPIBaseURL
	}
	webBaseURL := strings.TrimRight(strings.TrimSpace(opts.WebBaseURL), "/")
	if webBaseURL == "" {
		webBaseURL = defaultWebBaseURL
	}

	rawManifestBase := strings.TrimRight(strings.TrimSpace(opts.ManifestBaseURL), "/")
	if rawManifestBase == "" && (!opts.AllowCustomHost || (strings.TrimSpace(opts.APIBaseURL) == "" && strings.TrimSpace(opts.WebBaseURL) == "")) {
		rawManifestBase = defaultManifestBaseURL
	}

	manifestBaseURL := ""
	manifestHost := ""
	if rawManifestBase != "" {
		if parsed, err := url.Parse(rawManifestBase); err == nil && isValidManifestBaseURL(parsed, opts.AllowCustomHost) {
			manifestBaseURL = rawManifestBase
			manifestHost = strings.ToLower(parsed.Hostname())
		}
	}

	diskFn := opts.DiskSpace
	if diskFn == nil {
		diskFn = AvailableDiskBytes
	}

	retryDelays := opts.RetryDelays
	if retryDelays == nil {
		retryDelays = defaultDownloadRetryDelays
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

	// 代理进程退出后残留的系统代理配置不应让检查/下载失败：连接阶段失败时回退直连。
	checkTransport := proxyfallback.New(
		newReleaseTransport(proxyFn, false),
		newReleaseTransport(nil, false),
	)
	// 下载端显式禁用透明压缩，确保 Content-Length / Content-Range 与落盘字节偏移严格一致。
	downloadTransport := proxyfallback.New(
		newReleaseTransport(proxyFn, true),
		newReleaseTransport(nil, true),
	)

	var signingKeys []ed25519.PublicKey
	if len(opts.SigningPublicKeys) > 0 {
		signingKeys = make([]ed25519.PublicKey, len(opts.SigningPublicKeys))
		copy(signingKeys, opts.SigningPublicKeys)
	} else if defaultKeys, err := DefaultUpdateSigningPublicKeys(); err == nil {
		signingKeys = defaultKeys
	}

	c := &ReleaseClient{
		repo:              repo,
		manifestBaseURL:   manifestBaseURL,
		manifestHost:      manifestHost,
		apiBaseURL:        baseURL,
		webBaseURL:        webBaseURL,
		goos:              opts.GOOS,
		goarch:            opts.GOARCH,
		cacheDir:          opts.CacheDir,
		diskSpace:         diskFn,
		retryDelays:       retryDelays,
		signingPublicKeys: signingKeys,
		allowCustomHost:   opts.AllowCustomHost,
	}

	checkRedirect := c.validateRedirect
	c.checkClient = &http.Client{
		Transport:     checkTransport,
		Timeout:       checkTimeout,
		CheckRedirect: checkRedirect,
	}
	// 下载不设总硬超时，通过 context 取消与连接/空闲读取超时控制。
	c.downloadClient = &http.Client{
		Transport:     downloadTransport,
		CheckRedirect: checkRedirect,
	}
	return c
}

func isValidManifestBaseURL(u *url.URL, allowCustomHost bool) bool {
	if u == nil || u.Hostname() == "" || u.User != nil {
		return false
	}
	if allowCustomHost {
		return strings.EqualFold(u.Scheme, "http") || strings.EqualFold(u.Scheme, "https")
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return false
	}
	port := u.Port()
	return port == "" || port == "443"
}

// newReleaseTransport 构造检查/下载共用的 HTTP transport。proxy 为 nil 时显式直连，
// 不再读取环境变量里的代理（回退路径必须真正直连）。
func newReleaseTransport(proxy ProxyFunc, disableCompression bool) *http.Transport {
	return &http.Transport{
		Proxy: proxy,
		DialContext: (&net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 15 * time.Second,
		IdleConnTimeout:       60 * time.Second,
		DisableCompression:    disableCompression,
	}
}

// ExpectedAssetName 返回给定版本与目标平台的预期发布资产文件名。
func ExpectedAssetName(version SemVer, goos, goarch string) (string, error) {
	switch goos {
	case "darwin":
		if goarch != "" && goarch != "arm64" {
			return "", fmt.Errorf("当前平台架构 %s/%s 暂不支持自动更新", goos, goarch)
		}
		return fmt.Sprintf("interweave-%s-macos-arm64.dmg", version.String()), nil
	case "windows":
		if goarch != "" && goarch != "amd64" {
			return "", fmt.Errorf("当前平台架构 %s/%s 暂不支持自动更新", goos, goarch)
		}
		return fmt.Sprintf("interweave-%s-windows-x64.exe", version.String()), nil
	case "linux":
		if goarch != "" && goarch != "amd64" {
			return "", fmt.Errorf("当前平台架构 %s/%s 暂不支持自动更新", goos, goarch)
		}
		return fmt.Sprintf("interweave-%s-linux-x64.deb", version.String()), nil
	default:
		return "", fmt.Errorf("当前系统 %s 暂不支持自动更新", goos)
	}
}

func (c *ReleaseClient) validateRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= 10 {
		return errors.New("too many redirects")
	}
	if !c.isAllowedURL(req.URL) {
		return fmt.Errorf("blocked redirect to untrusted URL: %s", req.URL.String())
	}
	// 跨主机重定向时剥离敏感头与条件/范围请求头，防止 ETag/Range 跨源泄露或语义错位。
	if len(via) > 0 && !strings.EqualFold(via[len(via)-1].URL.Host, req.URL.Host) {
		req.Header.Del("Authorization")
		req.Header.Del("Cookie")
		req.Header.Del("If-None-Match")
		req.Header.Del("If-Range")
		req.Header.Del("Range")
	}
	return nil
}

func (c *ReleaseClient) isAllowedURL(u *url.URL) bool {
	if u == nil || u.User != nil {
		return false
	}
	if c.allowCustomHost {
		return strings.EqualFold(u.Scheme, "http") || strings.EqualFold(u.Scheme, "https")
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return false
	}
	if port := u.Port(); port != "" && port != "443" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host == "" {
		return false
	}
	if host == "github.com" || host == "api.github.com" {
		return true
	}
	if c.manifestHost != "" && host == c.manifestHost {
		return true
	}
	// 严格带前导点后缀匹配，防止 evilgithubusercontent.com 绕过。
	return strings.HasSuffix(host, ".githubusercontent.com")
}

// FetchLatestStable 优先从 R2 静态清单获取最新稳定版，失败时自动回退至 GitHub Releases API 与 Atom Feed。
func (c *ReleaseClient) FetchLatestStable(ctx context.Context) (*ReleaseInfo, error) {
	cached := c.loadCache()

	var r2Err error
	if c.manifestBaseURL != "" {
		info, err := c.fetchLatestStableFromR2(ctx, cached)
		if err == nil {
			return info, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		r2Err = err
	}

	info, ghErr := c.fetchLatestStableFromGitHub(ctx, cached)
	if ghErr != nil {
		if r2Err != nil && ctx.Err() == nil {
			return nil, fmt.Errorf("%w（R2 主源此前失败: %v）", ghErr, r2Err)
		}
		return nil, ghErr
	}
	return info, nil
}

func (c *ReleaseClient) fetchLatestStableFromR2(ctx context.Context, cached *releaseCacheRecord) (*ReleaseInfo, error) {
	manifestURL := fmt.Sprintf("%s/interweave/latest.json", c.manifestBaseURL)
	parsedManifest, err := url.Parse(manifestURL)
	if err != nil || !c.isAllowedURL(parsedManifest) {
		return nil, fmt.Errorf("R2 清单地址不受信任: %q", manifestURL)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, manifestURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", updaterUserAgent)

	// 仅在缓存来源为 r2 且 manifestURL 完全一致时携带 If-None-Match，避免跨源复用 ETag。
	canUseCache := cached != nil &&
		cached.Source == "r2" &&
		cached.ManifestURL == manifestURL &&
		cached.ETag != "" &&
		cached.LatestRelease != nil
	if canUseCache {
		req.Header.Set("If-None-Match", cached.ETag)
	}

	resp, err := c.checkClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("请求 R2 清单失败: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified && canUseCache {
		cp := *cached.LatestRelease
		return &cp, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("R2 清单返回异常状态码: HTTP %d", resp.StatusCode)
	}

	etag := strings.TrimSpace(resp.Header.Get("ETag"))
	body, err := readLimited(resp.Body, maxManifestBytes)
	if err != nil {
		return nil, fmt.Errorf("读取 R2 清单失败: %w", err)
	}

	var dto r2ReleaseManifestDTO
	if err := json.Unmarshal(body, &dto); err != nil {
		return nil, fmt.Errorf("解析 R2 清单失败: %w", err)
	}

	info, err := c.buildR2ReleaseInfo(&dto)
	if err != nil {
		return nil, err
	}
	if etag != "" {
		c.saveCache("r2", manifestURL, etag, info)
	}
	return info, nil
}

func (c *ReleaseClient) buildR2ReleaseInfo(dto *r2ReleaseManifestDTO) (*ReleaseInfo, error) {
	if dto == nil {
		return nil, errors.New("R2 manifest is nil")
	}
	ver, ok := ParseInterweaveReleaseTag(dto.TagName)
	if !ok {
		return nil, fmt.Errorf("R2 清单 tagName 非稳定版本: %q", dto.TagName)
	}
	if parsedVer, err := ParseStableSemVer(dto.Version); err != nil || parsedVer.Compare(ver) != 0 {
		return nil, fmt.Errorf("R2 清单 version(%q) 与 tagName(%q) 不一致", dto.Version, dto.TagName)
	}

	wantAsset, err := ExpectedAssetName(ver, c.goos, c.goarch)
	if err != nil {
		return nil, err
	}

	if dto.ChecksumsAsset == nil || strings.TrimSpace(dto.ChecksumsAsset.DownloadURL) == "" {
		return nil, ErrIncompleteRelease
	}
	if dto.ChecksumsSignatureAsset == nil ||
		strings.TrimSpace(dto.ChecksumsSignatureAsset.DownloadURL) == "" ||
		dto.ChecksumsSignatureAsset.Name != "checksums.txt.sig" {
		return nil, ErrIncompleteRelease
	}

	var platformAsset *r2ReleaseAssetDTO
	switch c.goos {
	case "darwin":
		platformAsset = dto.MacOSAsset
	case "windows":
		platformAsset = dto.WindowsAsset
	case "linux":
		platformAsset = dto.LinuxAsset
	}
	if platformAsset == nil || strings.TrimSpace(platformAsset.DownloadURL) == "" || platformAsset.Name != wantAsset {
		return nil, ErrPlatformAssetUnavailable
	}

	parsedAsset, err := url.Parse(platformAsset.DownloadURL)
	if err != nil || !c.isAllowedURL(parsedAsset) {
		return nil, fmt.Errorf("R2 安装包下载地址不受信任: %q", platformAsset.DownloadURL)
	}
	parsedChecksums, err := url.Parse(dto.ChecksumsAsset.DownloadURL)
	if err != nil || !c.isAllowedURL(parsedChecksums) {
		return nil, fmt.Errorf("R2 校验文件下载地址不受信任: %q", dto.ChecksumsAsset.DownloadURL)
	}
	parsedChecksumsSig, err := url.Parse(dto.ChecksumsSignatureAsset.DownloadURL)
	if err != nil || !c.isAllowedURL(parsedChecksumsSig) {
		return nil, fmt.Errorf("R2 签名文件下载地址不受信任: %q", dto.ChecksumsSignatureAsset.DownloadURL)
	}

	assetSHA := strings.TrimSpace(platformAsset.SHA256)
	if assetSHA != "" && !strictSHA256Pattern.MatchString(assetSHA) {
		return nil, fmt.Errorf("R2 清单资产 SHA-256 格式非法: %q", assetSHA)
	}

	htmlURL := strings.TrimSpace(dto.ReleaseURL)
	if parsedHTML, parseErr := url.Parse(htmlURL); parseErr != nil || !c.isAllowedURL(parsedHTML) {
		htmlURL = fmt.Sprintf("%s/%s/releases/tag/%s", c.webBaseURL, c.repo, url.PathEscape(dto.TagName))
	}

	fallbackAssetURL := fmt.Sprintf("%s/%s/releases/download/%s/%s", c.webBaseURL, c.repo, dto.TagName, url.PathEscape(wantAsset))
	fallbackChecksumsURL := fmt.Sprintf("%s/%s/releases/download/%s/checksums.txt", c.webBaseURL, c.repo, dto.TagName)
	fallbackChecksumsSigURL := fmt.Sprintf("%s/%s/releases/download/%s/checksums.txt.sig", c.webBaseURL, c.repo, dto.TagName)
	if parsedFallbackSig, parseErr := url.Parse(fallbackChecksumsSigURL); parseErr != nil || !c.isAllowedURL(parsedFallbackSig) {
		fallbackChecksumsURL = ""
		fallbackChecksumsSigURL = ""
	}

	return &ReleaseInfo{
		Version:                 ver,
		TagName:                 dto.TagName,
		HTMLURL:                 htmlURL,
		Body:                    dto.ReleaseNotes,
		AssetName:               wantAsset,
		AssetURL:                platformAsset.DownloadURL,
		AssetSize:               platformAsset.SizeBytes,
		AssetSHA256:             assetSHA,
		ChecksumsURL:            dto.ChecksumsAsset.DownloadURL,
		ChecksumsSigURL:         dto.ChecksumsSignatureAsset.DownloadURL,
		FallbackAssetURL:        fallbackAssetURL,
		FallbackChecksumsURL:    fallbackChecksumsURL,
		FallbackChecksumsSigURL: fallbackChecksumsSigURL,
	}, nil
}

func (c *ReleaseClient) fetchLatestStableFromGitHub(ctx context.Context, cached *releaseCacheRecord) (*ReleaseInfo, error) {
	firstPageURL := fmt.Sprintf("%s/repos/%s/releases?per_page=%d", c.apiBaseURL, c.repo, releasesPerPage)
	nextURL := firstPageURL

	canUseCache := cached != nil &&
		cached.Source == "github" &&
		cached.ManifestURL == firstPageURL &&
		cached.ETag != "" &&
		cached.LatestRelease != nil

	var (
		bestDTO     *githubReleaseDTO
		bestVersion SemVer
		firstETag   string
	)

	for page := 1; page <= maxReleasePages && nextURL != ""; page++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, nextURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", updaterUserAgent)
		// 仅当第 1 页且磁盘存在同源有效快照时才携带 If-None-Match。
		if page == 1 && canUseCache {
			req.Header.Set("If-None-Match", cached.ETag)
		}

		resp, err := c.checkClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("请求更新信息失败: %w", err)
		}

		if page == 1 && resp.StatusCode == http.StatusNotModified && canUseCache {
			_ = resp.Body.Close()
			cp := *cached.LatestRelease
			return &cp, nil
		}

		if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
			_ = resp.Body.Close()
			if info, fbErr := c.fetchLatestStableFromWeb(ctx); fbErr == nil {
				return info, nil
			} else if ctx.Err() != nil {
				return nil, ctx.Err()
			} else if errors.Is(fbErr, context.Canceled) || errors.Is(fbErr, context.DeadlineExceeded) || errors.Is(fbErr, ErrNoReleaseFound) || errors.Is(fbErr, ErrIncompleteRelease) || errors.Is(fbErr, ErrPlatformAssetUnavailable) {
				return nil, fbErr
			}
			return nil, ErrRateLimited
		}
		if resp.StatusCode != http.StatusOK {
			_ = resp.Body.Close()
			return nil, fmt.Errorf("检查更新返回异常状态码: HTTP %d", resp.StatusCode)
		}

		if page == 1 {
			firstETag = strings.TrimSpace(resp.Header.Get("ETag"))
		}

		body, err := readLimited(resp.Body, 8<<20)
		linkHeader := resp.Header.Get("Link")
		_ = resp.Body.Close()
		if err != nil {
			return nil, fmt.Errorf("读取更新列表失败: %w", err)
		}

		var releases []githubReleaseDTO
		if err := json.Unmarshal(body, &releases); err != nil {
			return nil, fmt.Errorf("解析更新列表失败: %w", err)
		}

		for i := range releases {
			rel := &releases[i]
			if rel.Draft || rel.Prerelease {
				continue
			}
			ver, ok := ParseInterweaveReleaseTag(rel.TagName)
			if !ok {
				continue
			}
			if bestDTO == nil || ver.Compare(bestVersion) > 0 {
				bestVersion = ver
				cp := *rel
				bestDTO = &cp
			}
		}

		nextURL = parseNextLink(linkHeader)
	}

	if bestDTO == nil {
		return nil, ErrNoReleaseFound
	}

	info, err := c.buildReleaseInfo(bestDTO, bestVersion)
	if err != nil {
		return nil, err
	}
	if firstETag != "" {
		c.saveCache("github", firstPageURL, firstETag, info)
	}
	return info, nil
}

type atomFeedDTO struct {
	Entries []atomEntryDTO `xml:"entry"`
}

type atomEntryDTO struct {
	Title   string        `xml:"title"`
	ID      string        `xml:"id"`
	Links   []atomLinkDTO `xml:"link"`
	Content atomTextDTO   `xml:"content"`
}

type atomLinkDTO struct {
	Rel  string `xml:"rel,attr"`
	Href string `xml:"href,attr"`
}

type atomTextDTO struct {
	Type string `xml:"type,attr"`
	Body string `xml:",chardata"`
}

// fetchLatestStableFromWeb 在 GitHub REST API 触发匿名限流（403/429）时，
// 降级读取 github.com 官方 releases.atom 与 expanded_assets 页面以绕开 API 60次/小时限制。
// 稳定版契约前提：本仓预发布一律带 -alpha/-beta/-rc 后缀，正式形态 tag（interweave/vX.Y.Z）
// 不用于 GitHub prerelease，因此 ParseInterweaveReleaseTag 的正则过滤与 API 路径等价。
func (c *ReleaseClient) fetchLatestStableFromWeb(ctx context.Context) (*ReleaseInfo, error) {
	feedURL := fmt.Sprintf("%s/%s/releases.atom", c.webBaseURL, c.repo)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, feedURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/atom+xml, application/xml, text/xml")
	req.Header.Set("User-Agent", updaterUserAgent)

	resp, err := c.checkClient.Do(req)
	if err != nil {
		return nil, err
	}
	body, readErr := readLimited(resp.Body, 4<<20)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("web feed HTTP %d", resp.StatusCode)
	}
	if readErr != nil {
		return nil, readErr
	}

	var feed atomFeedDTO
	if err := xml.Unmarshal(body, &feed); err != nil {
		return nil, err
	}

	var (
		bestTag     string
		bestHTMLURL string
		bestBody    string
		bestVersion SemVer
		found       bool
	)
	for _, entry := range feed.Entries {
		tag, htmlURL := extractAtomReleaseTag(entry, c.webBaseURL, c.repo)
		if tag == "" {
			continue
		}
		ver, ok := ParseInterweaveReleaseTag(tag)
		if !ok {
			continue
		}
		if !found || ver.Compare(bestVersion) > 0 {
			found = true
			bestVersion = ver
			bestTag = tag
			bestHTMLURL = htmlURL
			bestBody = stripHTMLNotes(entry.Content.Body)
		}
	}
	if !found {
		return nil, ErrNoReleaseFound
	}

	assets, err := c.fetchExpandedAssets(ctx, bestTag)
	if err != nil {
		return nil, err
	}
	dto := &githubReleaseDTO{
		TagName: bestTag,
		HTMLURL: bestHTMLURL,
		Body:    bestBody,
		Assets:  assets,
	}
	return c.buildReleaseInfo(dto, bestVersion)
}

func (c *ReleaseClient) fetchExpandedAssets(ctx context.Context, tag string) ([]githubAssetDTO, error) {
	assetsURL := fmt.Sprintf("%s/%s/releases/expanded_assets/%s", c.webBaseURL, c.repo, url.PathEscape(tag))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, assetsURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", updaterUserAgent)

	resp, err := c.checkClient.Do(req)
	if err != nil {
		return nil, err
	}
	body, readErr := readLimited(resp.Body, 2<<20)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("expanded_assets HTTP %d", resp.StatusCode)
	}
	if readErr != nil {
		return nil, readErr
	}

	matches := assetHrefPattern.FindAllStringSubmatch(string(body), -1)
	assets := make([]githubAssetDTO, 0, len(matches))
	seen := make(map[string]struct{}, len(matches))
	for _, m := range matches {
		relPath := html.UnescapeString(m[1])
		idx := strings.LastIndex(relPath, "/")
		if idx < 0 || idx+1 >= len(relPath) {
			continue
		}
		rawName := relPath[idx+1:]
		name, err := url.PathUnescape(rawName)
		if err != nil || name == "" {
			name = rawName
		}
		if _, dup := seen[name]; dup {
			continue
		}
		seen[name] = struct{}{}
		assets = append(assets, githubAssetDTO{
			Name:               name,
			BrowserDownloadURL: c.webBaseURL + relPath,
		})
	}
	return assets, nil
}

func extractAtomReleaseTag(entry atomEntryDTO, webBaseURL string, repo string) (tag string, htmlURL string) {
	for _, l := range entry.Links {
		if l.Rel != "" && l.Rel != "alternate" {
			continue
		}
		href := strings.TrimSpace(l.Href)
		if idx := strings.Index(href, "/releases/tag/"); idx >= 0 {
			rawTag := href[idx+len("/releases/tag/"):]
			if q := strings.IndexAny(rawTag, "?#"); q >= 0 {
				rawTag = rawTag[:q]
			}
			if decoded, err := url.PathUnescape(rawTag); err == nil && decoded != "" {
				tag = decoded
			} else {
				tag = rawTag
			}
			if strings.HasPrefix(href, "/") {
				htmlURL = webBaseURL + href
			} else {
				htmlURL = href
			}
			return tag, htmlURL
		}
	}
	if idx := strings.Index(entry.ID, "Repository/"); idx >= 0 {
		rest := entry.ID[idx+len("Repository/"):]
		if slash := strings.Index(rest, "/"); slash >= 0 && slash+1 < len(rest) {
			tag = strings.TrimSpace(rest[slash+1:])
		}
	} else if idx := strings.LastIndex(entry.ID, "/"); idx >= 0 && idx+1 < len(entry.ID) {
		tag = strings.TrimSpace(entry.ID[idx+1:])
	}
	if tag != "" {
		htmlURL = fmt.Sprintf("%s/%s/releases/tag/%s", webBaseURL, repo, url.PathEscape(tag))
	}
	return tag, htmlURL
}

func stripHTMLNotes(raw string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	s := htmlListItemPattern.ReplaceAllString(raw, "- ")
	s = htmlBreakPattern.ReplaceAllString(s, "\n")
	s = htmlTagPattern.ReplaceAllString(s, "")
	s = html.UnescapeString(s)
	lines := strings.Split(s, "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return strings.Join(out, "\n")
}

func (c *ReleaseClient) buildReleaseInfo(dto *githubReleaseDTO, version SemVer) (*ReleaseInfo, error) {
	wantAsset, err := ExpectedAssetName(version, c.goos, c.goarch)
	if err != nil {
		return nil, err
	}

	var (
		assetURL        string
		assetSize       int64
		checksumsURL    string
		checksumsSigURL string
	)
	for _, a := range dto.Assets {
		switch a.Name {
		case wantAsset:
			assetURL = a.BrowserDownloadURL
			assetSize = a.Size
		case "checksums.txt":
			checksumsURL = a.BrowserDownloadURL
		case "checksums.txt.sig":
			checksumsSigURL = a.BrowserDownloadURL
		}
	}
	if checksumsURL == "" || checksumsSigURL == "" {
		return nil, ErrIncompleteRelease
	}
	if assetURL == "" {
		return nil, ErrPlatformAssetUnavailable
	}
	parsedAsset, err := url.Parse(assetURL)
	if err != nil || !c.isAllowedURL(parsedAsset) {
		return nil, fmt.Errorf("安装包下载地址不受信任: %q", assetURL)
	}
	parsedChecksums, err := url.Parse(checksumsURL)
	if err != nil || !c.isAllowedURL(parsedChecksums) {
		return nil, fmt.Errorf("校验文件下载地址不受信任: %q", checksumsURL)
	}
	parsedChecksumsSig, err := url.Parse(checksumsSigURL)
	if err != nil || !c.isAllowedURL(parsedChecksumsSig) {
		return nil, fmt.Errorf("签名文件下载地址不受信任: %q", checksumsSigURL)
	}

	return &ReleaseInfo{
		Version:         version,
		TagName:         dto.TagName,
		HTMLURL:         dto.HTMLURL,
		Body:            dto.Body,
		AssetName:       wantAsset,
		AssetURL:        assetURL,
		AssetSize:       assetSize,
		ChecksumsURL:    checksumsURL,
		ChecksumsSigURL: checksumsSigURL,
	}, nil
}

// DownloadAndVerify 下载同一 Release 的 checksums.txt 与平台安装包，支持资产级 GitHub 回退与强 ETag HTTP Range 断点续传，
// 并对最终落盘文件完成 SHA-256 严格校验。
func (c *ReleaseClient) DownloadAndVerify(
	ctx context.Context,
	info *ReleaseInfo,
	sessionDir string,
	onProgress func(DownloadProgress),
) (filePath string, expectedSHA256 string, err error) {
	if info == nil {
		return "", "", errors.New("release info is nil")
	}
	if err := EnsureExclusiveDir(sessionDir); err != nil {
		return "", "", err
	}

	// 下载前预检磁盘空间：至少预留 3 倍安装包体积（覆盖下载、解压/挂载与原子备份）。
	if info.AssetSize > 0 && c.diskSpace != nil {
		if avail, diskErr := c.diskSpace(sessionDir); diskErr == nil {
			needed := uint64(info.AssetSize) * 3
			if avail < needed {
				return "", "", ErrInsufficientDiskSpace
			}
		}
	}

	// 1. 若清单内嵌 AssetSHA256，先严格校验其格式（fail closed）。
	manifestSHA := strings.TrimSpace(info.AssetSHA256)
	if manifestSHA != "" && !strictSHA256Pattern.MatchString(manifestSHA) {
		return "", "", fmt.Errorf("清单内嵌 SHA-256 格式非法: %q", manifestSHA)
	}

	// 2. 成对下载 checksums.txt 与 checksums.txt.sig，先完成 Ed25519 验签再解析摘要。
	if strings.TrimSpace(info.ChecksumsURL) == "" || strings.TrimSpace(info.ChecksumsSigURL) == "" {
		return "", "", ErrIncompleteRelease
	}
	checksumBytes, sigBytes, err := c.downloadChecksumsPair(ctx, info.ChecksumsURL, info.ChecksumsSigURL)
	if err != nil {
		if ctx.Err() == nil &&
			info.FallbackChecksumsURL != "" &&
			info.FallbackChecksumsSigURL != "" &&
			(info.FallbackChecksumsURL != info.ChecksumsURL || info.FallbackChecksumsSigURL != info.ChecksumsSigURL) {
			checksumBytes, sigBytes, err = c.downloadChecksumsPair(ctx, info.FallbackChecksumsURL, info.FallbackChecksumsSigURL)
		}
		if err != nil {
			return "", "", fmt.Errorf("下载校验文件失败: %w", err)
		}
	}
	if err := VerifyChecksumsSignature(c.signingPublicKeys, checksumBytes, sigBytes); err != nil {
		return "", "", err
	}
	expectedSHA256, err = ParseChecksumForFile(string(checksumBytes), info.AssetName)
	if err != nil {
		return "", "", fmt.Errorf("解析校验文件失败: %w", err)
	}
	// Fail-Closed 交叉校验：checksums.txt 与清单内嵌 SHA-256 同时存在时必须严格一致。
	if manifestSHA != "" && expectedSHA256 != manifestSHA {
		return "", "", fmt.Errorf("checksums.txt 与清单内嵌 SHA-256 不一致（拒绝下载）")
	}

	// 3. 流式下载安装包（支持强 ETag HTTP Range 断点续传）并在落盘后执行一次性 SHA-256 校验。
	destPath := filepath.Join(sessionDir, filepath.Base(info.AssetName))
	err = c.downloadInstallerWithResume(ctx, info.AssetURL, destPath, info.AssetSize, expectedSHA256, onProgress)
	if err != nil {
		_ = os.Remove(destPath)
		// 仅在非用户取消、非 SHA-256 校验失败且存在不同回退地址时，清空临时文件与续传状态后切换 GitHub 回退源。
		if ctx.Err() == nil &&
			!errors.Is(err, errSHA256Mismatch) &&
			!errors.Is(err, errInstallerTooLarge) &&
			info.FallbackAssetURL != "" &&
			info.FallbackAssetURL != info.AssetURL {
			err = c.downloadInstallerWithResume(ctx, info.FallbackAssetURL, destPath, info.AssetSize, expectedSHA256, onProgress)
			if err != nil {
				_ = os.Remove(destPath)
				return "", "", err
			}
			return destPath, expectedSHA256, nil
		}
		return "", "", err
	}
	return destPath, expectedSHA256, nil
}

func (c *ReleaseClient) downloadChecksumsPair(ctx context.Context, checksumsURL, sigURL string) ([]byte, []byte, error) {
	checksumBytes, err := c.downloadBytes(ctx, checksumsURL, maxChecksumsBytes)
	if err != nil {
		return nil, nil, err
	}
	sigBytes, err := c.downloadBytes(ctx, sigURL, maxSignatureBytes)
	if err != nil {
		return nil, nil, err
	}
	return checksumBytes, sigBytes, nil
}

func (c *ReleaseClient) downloadBytes(ctx context.Context, targetURL string, limit int64) ([]byte, error) {
	parsed, err := url.Parse(targetURL)
	if err != nil || !c.isAllowedURL(parsed) {
		return nil, fmt.Errorf("blocked untrusted URL: %s", targetURL)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", updaterUserAgent)
	resp, err := c.checkClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		return nil, ErrRateLimited
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return readLimited(resp.Body, limit)
}

func isStrongETag(etag string) bool {
	trimmed := strings.TrimSpace(etag)
	if trimmed == "" {
		return false
	}
	return !strings.HasPrefix(trimmed, "W/") && !strings.HasPrefix(trimmed, "w/")
}

func parseContentRange(header string) (start, end, total int64, ok bool) {
	m := contentRangePattern.FindStringSubmatch(strings.TrimSpace(header))
	if m == nil {
		return 0, 0, 0, false
	}
	s, err1 := strconv.ParseInt(m[1], 10, 64)
	e, err2 := strconv.ParseInt(m[2], 10, 64)
	t, err3 := strconv.ParseInt(m[3], 10, 64)
	if err1 != nil || err2 != nil || err3 != nil {
		return 0, 0, 0, false
	}
	if s < 0 || e < s || e >= t || t <= 0 {
		return 0, 0, 0, false
	}
	return s, e, t, true
}

func parseUnsatisfiableContentRange(header string) (int64, bool) {
	m := unsatisfiablePattern.FindStringSubmatch(strings.TrimSpace(header))
	if m == nil {
		return 0, false
	}
	t, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil || t <= 0 {
		return 0, false
	}
	return t, true
}

func (c *ReleaseClient) retryDelay(retryIdx int) time.Duration {
	if len(c.retryDelays) == 0 {
		return 0
	}
	if retryIdx < 0 {
		retryIdx = 0
	}
	if retryIdx >= len(c.retryDelays) {
		return c.retryDelays[len(c.retryDelays)-1]
	}
	return c.retryDelays[retryIdx]
}

func sleepWithContext(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (c *ReleaseClient) downloadInstallerWithResume(
	ctx context.Context,
	targetURL string,
	destPath string,
	hintTotal int64,
	expectedSHA256 string,
	onProgress func(DownloadProgress),
) error {
	parsed, err := url.Parse(targetURL)
	if err != nil || !c.isAllowedURL(parsed) {
		return fmt.Errorf("blocked untrusted download URL: %s", targetURL)
	}

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_RDWR|os.O_TRUNC, 0o600)
	if err != nil {
		return fmt.Errorf("创建临时安装包失败: %w", err)
	}
	closed := false
	defer func() {
		if !closed {
			_ = out.Close()
		}
	}()

	var (
		offset     int64
		strongETag string
		knownTotal int64
		lastErr    error
		completed  bool
	)

	resetState := func() error {
		if err := out.Truncate(0); err != nil {
			return fmt.Errorf("重置临时安装包失败: %w", err)
		}
		if _, err := out.Seek(0, io.SeekStart); err != nil {
			return fmt.Errorf("重置临时安装包偏移失败: %w", err)
		}
		offset = 0
		strongETag = ""
		knownTotal = 0
		return nil
	}

	for attempt := 0; attempt < maxDownloadAttempts; attempt++ {
		if attempt > 0 {
			if err := sleepWithContext(ctx, c.retryDelay(attempt-1)); err != nil {
				return fmt.Errorf("下载中断: %w", err)
			}
		}

		// 以磁盘实际落盘长度作为唯一可信 offset。
		fi, statErr := out.Stat()
		if statErr != nil {
			return fmt.Errorf("读取临时安装包状态失败: %w", statErr)
		}
		offset = fi.Size()

		if offset > maxInstallerBytes {
			return errInstallerTooLarge
		}
		if offset > 0 && strongETag == "" {
			if err := resetState(); err != nil {
				return err
			}
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
		if err != nil {
			return err
		}
		req.Header.Set("User-Agent", updaterUserAgent)
		usingRange := offset > 0 && strongETag != ""
		if usingRange {
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
			req.Header.Set("If-Range", strongETag)
		}

		resp, err := c.downloadClient.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return fmt.Errorf("下载中断: %w", ctx.Err())
			}
			lastErr = fmt.Errorf("下载安装包失败: %w", err)
			continue
		}

		if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
			_ = resp.Body.Close()
			return ErrRateLimited
		}

		if resp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
			contentRange := resp.Header.Get("Content-Range")
			_ = resp.Body.Close()
			if total, ok := parseUnsatisfiableContentRange(contentRange); ok && knownTotal > 0 && offset == knownTotal && total == knownTotal {
				completed = true
				break
			}
			if err := resetState(); err != nil {
				return err
			}
			lastErr = fmt.Errorf("下载安装包返回异常状态码: HTTP %d", resp.StatusCode)
			continue
		}

		if resp.StatusCode >= 500 && resp.StatusCode <= 599 {
			_ = resp.Body.Close()
			lastErr = fmt.Errorf("下载安装包返回异常状态码: HTTP %d", resp.StatusCode)
			continue
		}

		var expectedChunkBytes int64 = -1

		switch resp.StatusCode {
		case http.StatusOK:
			if resp.ContentLength > maxInstallerBytes {
				_ = resp.Body.Close()
				return fmt.Errorf("%w（%d 字节）", errInstallerTooLarge, resp.ContentLength)
			}
			if offset > 0 {
				if err := resetState(); err != nil {
					_ = resp.Body.Close()
					return err
				}
			}
			if resp.ContentLength > 0 {
				knownTotal = resp.ContentLength
				expectedChunkBytes = resp.ContentLength
			}
			if etag := strings.TrimSpace(resp.Header.Get("ETag")); isStrongETag(etag) {
				strongETag = etag
			} else {
				strongETag = ""
			}

		case http.StatusPartialContent:
			if !usingRange {
				_ = resp.Body.Close()
				if err := resetState(); err != nil {
					return err
				}
				lastErr = errors.New("服务器在未请求 Range 时返回 HTTP 206")
				continue
			}
			start, end, total, ok := parseContentRange(resp.Header.Get("Content-Range"))
			if !ok || start != offset || total > maxInstallerBytes || (knownTotal > 0 && total != knownTotal) {
				_ = resp.Body.Close()
				if err := resetState(); err != nil {
					return err
				}
				lastErr = fmt.Errorf("无效或不匹配的 Content-Range: %q", resp.Header.Get("Content-Range"))
				continue
			}
			if respETag := strings.TrimSpace(resp.Header.Get("ETag")); respETag != "" && respETag != strongETag {
				_ = resp.Body.Close()
				if err := resetState(); err != nil {
					return err
				}
				lastErr = errors.New("断点续传期间服务端 ETag 已变更")
				continue
			}
			knownTotal = total
			expectedChunkBytes = end - start + 1
			if _, err := out.Seek(offset, io.SeekStart); err != nil {
				_ = resp.Body.Close()
				return fmt.Errorf("定位临时安装包偏移失败: %w", err)
			}

		default:
			_ = resp.Body.Close()
			return fmt.Errorf("下载安装包返回异常状态码: HTTP %d", resp.StatusCode)
		}

		displayTotal := knownTotal
		if displayTotal <= 0 {
			displayTotal = hintTotal
		}

		written, streamErr := streamRangeWithIdleTimeout(
			ctx,
			resp.Body,
			out,
			offset,
			displayTotal,
			downloadIdleTimeout,
			onProgress,
		)
		_ = resp.Body.Close()

		fi, statErr = out.Stat()
		if statErr != nil {
			return fmt.Errorf("读取临时安装包状态失败: %w", statErr)
		}
		offset = fi.Size()

		if streamErr != nil {
			if ctx.Err() != nil {
				return fmt.Errorf("下载中断: %w", ctx.Err())
			}
			if errors.Is(streamErr, errInstallerTooLarge) {
				return streamErr
			}
			lastErr = streamErr
			continue
		}

		if expectedChunkBytes >= 0 && written < expectedChunkBytes {
			lastErr = fmt.Errorf("下载中断: %w", io.ErrUnexpectedEOF)
			continue
		}
		if knownTotal > 0 && offset < knownTotal {
			lastErr = fmt.Errorf("下载中断: %w", io.ErrUnexpectedEOF)
			continue
		}

		completed = true
		break
	}

	if !completed {
		if lastErr != nil {
			return lastErr
		}
		return errors.New("下载安装包失败：已达到最大重试次数")
	}

	if err := out.Sync(); err != nil {
		return fmt.Errorf("刷新安装包落盘失败: %w", err)
	}
	if err := out.Close(); err != nil {
		return fmt.Errorf("关闭临时安装包失败: %w", err)
	}
	closed = true

	displayTotal := knownTotal
	if displayTotal <= 0 {
		displayTotal = hintTotal
	}
	if onProgress != nil {
		onProgress(DownloadProgress{Downloaded: offset, Total: displayTotal})
	}

	if err := VerifyFileSHA256(destPath, expectedSHA256); err != nil {
		_ = os.Remove(destPath)
		return fmt.Errorf("%w: %v", errSHA256Mismatch, err)
	}
	return nil
}

func streamRangeWithIdleTimeout(
	ctx context.Context,
	body io.ReadCloser,
	out io.Writer,
	baseOffset int64,
	total int64,
	idleTimeout time.Duration,
	onProgress func(DownloadProgress),
) (int64, error) {
	remainingLimit := maxInstallerBytes - baseOffset
	if remainingLimit < 0 {
		return 0, errInstallerTooLarge
	}

	stopCancel := context.AfterFunc(ctx, func() {
		_ = body.Close()
	})
	defer stopCancel()

	var (
		mu           sync.Mutex
		finished     bool
		idleTimedOut bool
		lastActivity = time.Now()
		idleTimer    *time.Timer
	)
	mu.Lock()
	idleTimer = time.AfterFunc(idleTimeout, func() {
		mu.Lock()
		if finished {
			mu.Unlock()
			return
		}
		if elapsed := time.Since(lastActivity); elapsed < idleTimeout {
			idleTimer.Reset(idleTimeout - elapsed)
			mu.Unlock()
			return
		}
		idleTimedOut = true
		mu.Unlock()
		_ = body.Close()
	})
	mu.Unlock()
	defer func() {
		mu.Lock()
		finished = true
		idleTimer.Stop()
		mu.Unlock()
	}()

	limited := io.LimitReader(body, remainingLimit+1)
	buf := make([]byte, 32*1024)
	var written int64
	lastReport := time.Time{}

	for {
		n, readErr := limited.Read(buf)
		if n > 0 {
			mu.Lock()
			if !idleTimedOut {
				lastActivity = time.Now()
				idleTimer.Reset(idleTimeout)
			}
			mu.Unlock()
			written += int64(n)
			if baseOffset+written > maxInstallerBytes {
				return written, errInstallerTooLarge
			}
			if _, writeErr := out.Write(buf[:n]); writeErr != nil {
				return written, fmt.Errorf("写入安装包失败: %w", writeErr)
			}
			currentTotal := baseOffset + written
			if onProgress != nil && (time.Since(lastReport) >= 100*time.Millisecond || (total > 0 && currentTotal >= total)) {
				lastReport = time.Now()
				onProgress(DownloadProgress{Downloaded: currentTotal, Total: total})
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			if ctx.Err() != nil {
				return written, fmt.Errorf("下载中断: %w", ctx.Err())
			}
			mu.Lock()
			timedOut := idleTimedOut
			mu.Unlock()
			if timedOut {
				return written, fmt.Errorf("下载中断: %w", errDownloadIdleTimeout)
			}
			return written, fmt.Errorf("下载中断: %w", readErr)
		}
	}
	return written, nil
}

// ParseChecksumForFile 按行严格解析 checksums.txt，规范化 "./" 前缀后要求目标文件名精确唯一命中。
func ParseChecksumForFile(content string, targetFileName string) (string, error) {
	want := strings.TrimPrefix(strings.TrimSpace(targetFileName), "./")
	if want == "" {
		return "", errors.New("empty target filename")
	}

	var matched string
	hits := 0
	for _, rawLine := range strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		m := checksumLinePattern.FindStringSubmatch(line)
		if m == nil {
			return "", fmt.Errorf("checksums.txt 存在非法行格式: %q", line)
		}
		digest := strings.ToLower(m[1])
		name := strings.TrimPrefix(strings.TrimSpace(m[2]), "./")
		if name == want {
			matched = digest
			hits++
		}
	}

	if hits == 0 {
		return "", fmt.Errorf("checksums.txt 中未找到 %q 的校验摘要", want)
	}
	if hits > 1 {
		return "", fmt.Errorf("checksums.txt 中 %q 出现重复条目", want)
	}
	return matched, nil
}

func readLimited(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("响应体超出安全大小上限（%d 字节）", limit)
	}
	return data, nil
}

func parseNextLink(linkHeader string) string {
	if linkHeader == "" {
		return ""
	}
	m := linkNextPattern.FindStringSubmatch(linkHeader)
	if len(m) < 2 {
		return ""
	}
	return strings.TrimSpace(m[1])
}

func (c *ReleaseClient) cachePath() string {
	if strings.TrimSpace(c.cacheDir) == "" {
		return ""
	}
	return filepath.Join(c.cacheDir, releaseCacheFileName)
}

func (c *ReleaseClient) loadCache() *releaseCacheRecord {
	path := c.cachePath()
	if path == "" {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var rec releaseCacheRecord
	if err := json.Unmarshal(data, &rec); err != nil {
		return nil
	}
	if rec.SchemaVersion != releaseCacheSchema || rec.LatestRelease == nil || rec.ETag == "" || rec.Source == "" {
		return nil
	}
	return &rec
}

func (c *ReleaseClient) saveCache(source, manifestURL, etag string, info *ReleaseInfo) {
	path := c.cachePath()
	if path == "" || etag == "" || info == nil || source == "" {
		return
	}
	rec := releaseCacheRecord{
		SchemaVersion: releaseCacheSchema,
		Source:        source,
		ManifestURL:   manifestURL,
		ETag:          etag,
		LatestRelease: info,
		CheckedAt:     time.Now().UTC(),
	}
	data, err := json.MarshalIndent(rec, "", "  ")
	if err != nil {
		return
	}
	_ = WriteFileAtomic(path, data)
}
