// cspell:ignore bplist plutil

package shell

import (
	"bytes"
	"encoding/xml"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// ParseOpenedPaths 分离普通文件路径与链接快捷方式（.webloc / .url），返回去重清洗后的文件与 URL 列表。
// 该函数可能读取快捷方式文件并在 macOS 上调用 plutil，应由调用方在非 UI 主线程执行后再投递给 DesktopShell。
func ParseOpenedPaths(paths []string) (files []string, urls []string) {
	for _, raw := range paths {
		path := strings.TrimSpace(raw)
		if path == "" {
			continue
		}
		if shortcutURL, ok := parseLinkShortcut(path); ok {
			urls = append(urls, shortcutURL)
			continue
		}
		files = append(files, path)
	}
	return dedupeTrimmed(files), dedupeTrimmed(urls)
}

// NormalizeHTTPURL 校验并规范化外部传入的 http/https URL。
func NormalizeHTTPURL(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", false
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	return parsed.String(), true
}

func dedupeTrimmed(items []string) []string {
	if len(items) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(items))
	result := make([]string, 0, len(items))
	for _, item := range items {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			continue
		}
		if _, exists := seen[trimmed]; exists {
			continue
		}
		seen[trimmed] = struct{}{}
		result = append(result, trimmed)
	}
	return result
}

func parseLinkShortcut(path string) (string, bool) {
	ext := strings.ToLower(filepath.Ext(path))
	switch ext {
	case ".webloc":
		data, err := os.ReadFile(path)
		if err != nil {
			return "", false
		}
		if bytes.HasPrefix(data, []byte("bplist")) && runtime.GOOS == "darwin" {
			if converted, err := exec.Command("plutil", "-convert", "xml1", "-o", "-", path).Output(); err == nil {
				data = converted
			}
		}
		return parseWeblocXML(data)
	case ".url":
		data, err := os.ReadFile(path)
		if err != nil {
			return "", false
		}
		return parseURLShortcutINI(data)
	default:
		return "", false
	}
}

func parseWeblocXML(data []byte) (string, bool) {
	decoder := xml.NewDecoder(bytes.NewReader(data))
	var currentKey string
	var inKey, inString bool
	for {
		token, err := decoder.Token()
		if err != nil {
			return "", false
		}
		switch elem := token.(type) {
		case xml.StartElement:
			inKey = elem.Name.Local == "key"
			inString = elem.Name.Local == "string"
		case xml.EndElement:
			inKey = false
			inString = false
		case xml.CharData:
			text := strings.TrimSpace(string(elem))
			if inKey {
				currentKey = text
			} else if inString && currentKey == "URL" {
				return NormalizeHTTPURL(text)
			}
		}
	}
}

func parseURLShortcutINI(data []byte) (string, bool) {
	lines := strings.Split(string(data), "\n")
	for _, line := range lines {
		trimmed := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if len(trimmed) < 4 || !strings.EqualFold(trimmed[:4], "URL=") {
			continue
		}
		if parsed, ok := NormalizeHTTPURL(trimmed[4:]); ok {
			return parsed, true
		}
	}
	return "", false
}
