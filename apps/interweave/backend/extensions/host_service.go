// cspell:ignore nolint gosec

package extensions

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/atomicfile"
)

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

type pathLockEntry struct {
	mu   sync.Mutex
	refs int
}

// HostService 面向已启用扩展暴露宿主通用能力门面。
// 首期提供受控本地文本文件读写，不穿透 library/storage SQLite。
type HostService struct {
	resolver    ResourceFileResolver
	pathLocksMu sync.Mutex
	pathLocks   map[string]*pathLockEntry
}

// NewHostService 创建宿主通用能力门面。
func NewHostService(resolver ResourceFileResolver) *HostService {
	return &HostService{
		resolver:  resolver,
		pathLocks: make(map[string]*pathLockEntry),
	}
}

func (h *HostService) lockPath(p string) func() {
	clean := filepath.Clean(p)
	h.pathLocksMu.Lock()
	if h.pathLocks == nil {
		h.pathLocks = make(map[string]*pathLockEntry)
	}
	entry, ok := h.pathLocks[clean]
	if !ok {
		entry = &pathLockEntry{}
		h.pathLocks[clean] = entry
	}
	entry.refs++
	h.pathLocksMu.Unlock()

	entry.mu.Lock()
	return func() {
		entry.mu.Unlock()
		h.pathLocksMu.Lock()
		entry.refs--
		if entry.refs == 0 {
			delete(h.pathLocks, clean)
		}
		h.pathLocksMu.Unlock()
	}
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func detectLineEnding(text string) string {
	if strings.Contains(text, "\r\n") {
		return "\r\n"
	}
	return "\n"
}

func readAndValidateLocalText(localPath string) ([]byte, os.FileInfo, error) {
	info, err := os.Lstat(localPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil, fmt.Errorf("%w: %v", ErrResourceUnavailable, err)
		}
		return nil, nil, fmt.Errorf("stat resource file: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return nil, nil, ErrInvalidFileType
	}
	if info.Size() > MaxTextFileBytes {
		return nil, nil, ErrFileTooLarge
	}
	raw, err := os.ReadFile(localPath) //nolint:gosec // G304: localPath resolved from library resource store and verified via Lstat
	if err != nil {
		return nil, nil, fmt.Errorf("read resource file: %w", err)
	}
	if len(raw) > MaxTextFileBytes {
		return nil, nil, ErrFileTooLarge
	}
	if bytes.IndexByte(raw, 0) >= 0 || !utf8.Valid(raw) {
		return nil, nil, ErrInvalidUTF8
	}
	return raw, info, nil
}

// ReadResourceText 读取已登记资源的本地纯文本内容及乐观锁版本号（SHA-256）。
func (h *HostService) ReadResourceText(ctx context.Context, resourceID string, sourceID string) (ResourceTextDocument, error) {
	if h.resolver == nil {
		return ResourceTextDocument{}, ErrResourceNotFound
	}
	resolvedSourceID, localPath, err := h.resolver.ResolveLocalFile(ctx, resourceID, sourceID)
	if err != nil {
		return ResourceTextDocument{}, err
	}

	unlock := h.lockPath(localPath)
	defer unlock()

	raw, info, err := readAndValidateLocalText(localPath)
	if err != nil {
		return ResourceTextDocument{}, err
	}

	revision := sha256Hex(raw)
	hasBOM := bytes.HasPrefix(raw, utf8BOM)
	body := raw
	if hasBOM {
		body = raw[len(utf8BOM):]
	}
	text := string(body)
	lineEnding := detectLineEnding(text)
	normalized := strings.ReplaceAll(text, "\r\n", "\n")

	return ResourceTextDocument{
		ResourceID: resourceID,
		SourceID:   resolvedSourceID,
		Content:    normalized,
		Revision:   revision,
		LineEnding: lineEnding,
		HasBOM:     hasBOM,
		SizeBytes:  int64(len(raw)),
		ReadOnly:   !isLocalFileWritable(localPath, info),
	}, nil
}

// WriteResourceText 在校验乐观锁版本后，将修改后的纯文本内容原子写回本地文件。
func (h *HostService) WriteResourceText(ctx context.Context, input WriteResourceTextInput) (WriteResourceTextResult, error) {
	if h.resolver == nil {
		return WriteResourceTextResult{}, ErrResourceNotFound
	}
	if strings.TrimSpace(input.Revision) == "" {
		return WriteResourceTextResult{}, ErrRevisionConflict
	}
	if strings.IndexByte(input.Content, 0) >= 0 || !utf8.ValidString(input.Content) {
		return WriteResourceTextResult{}, ErrInvalidUTF8
	}

	_, localPath, err := h.resolver.ResolveLocalFile(ctx, input.ResourceID, input.SourceID)
	if err != nil {
		return WriteResourceTextResult{}, err
	}

	unlock := h.lockPath(localPath)
	defer unlock()

	currentRaw, info, err := readAndValidateLocalText(localPath)
	if err != nil {
		return WriteResourceTextResult{}, err
	}
	if !isLocalFileWritable(localPath, info) {
		return WriteResourceTextResult{}, ErrReadOnlyFile
	}
	currentRevision := sha256Hex(currentRaw)
	if currentRevision != input.Revision {
		return WriteResourceTextResult{}, ErrRevisionConflict
	}

	normalized := strings.ReplaceAll(input.Content, "\r\n", "\n")
	encodedText := normalized
	if input.LineEnding == "\r\n" {
		encodedText = strings.ReplaceAll(normalized, "\n", "\r\n")
	}

	var buf bytes.Buffer
	if input.HasBOM {
		buf.Write(utf8BOM)
	}
	buf.WriteString(encodedText)
	outBytes := buf.Bytes()

	if len(outBytes) > MaxTextFileBytes {
		return WriteResourceTextResult{}, ErrFileTooLarge
	}

	if err := atomicfile.WriteFile(localPath, outBytes, info.Mode().Perm()); err != nil {
		if errors.Is(err, os.ErrPermission) {
			return WriteResourceTextResult{}, fmt.Errorf("%w: %w", ErrReadOnlyFile, err)
		}
		return WriteResourceTextResult{}, fmt.Errorf("atomic write resource text: %w", err)
	}

	return WriteResourceTextResult{
		Revision:  sha256Hex(outBytes),
		SizeBytes: int64(len(outBytes)),
	}, nil
}
