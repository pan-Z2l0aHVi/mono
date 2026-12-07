package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/clipboard"
)

// ClipboardContentDTO 是一次粘贴读取的完整内容：纯文本、可选的 HTML 片段与复制来源地址。
// HTML 仅作为多链接提取的增强：没有富文本时前端照常全文扫描 Text。
type ClipboardContentDTO struct {
	Text    string `json:"text"`
	HTML    string `json:"html,omitempty"`
	BaseURL string `json:"base_url,omitempty"`
}

// GetClipboardFilePaths 返回剪贴板中当前存在的文件与文件夹绝对路径，不读取内容。
// 目录原样交给调用方的导入链递归展开（隐藏项与符号链接在那里统一过滤）。
func (s *OSService) GetClipboardFilePaths(ctx context.Context) ([]string, error) {
	return clipboard.ReadFilePaths(ctx)
}

// WriteClipboardFilePath 将单个本地文件或目录写入系统剪贴板（文件对象而非纯文本路径），
// 便于在系统文件管理器或外部应用中直接粘贴该资源。
func (s *OSService) WriteClipboardFilePath(ctx context.Context, filePath string) error {
	return clipboard.WriteFilePath(ctx, filePath)
}

// ReadClipboardText 返回剪贴板中的纯文本。剪贴板没有文本时返回空串而不是错误：
// 「没有东西可粘贴」是正常状态，调用方据空串给出提示。富文本（HTML / RTF）不在此范围。
func (s *OSService) ReadClipboardText(ctx context.Context) (string, error) {
	return clipboard.ReadText(ctx)
}

// WriteClipboardText 用纯文本覆盖剪贴板。空串是 no-op，不报错：调用方在此之前已判定
// 没有内容可写（「复制为纯文本」在选区为空时就不该走这里），这里再清一次剪贴板是纯粹的
// 破坏性副作用。
func (s *OSService) WriteClipboardText(ctx context.Context, text string) error {
	return clipboard.WriteText(ctx, text)
}

// ReadClipboardContent 一次读取文本与 HTML；HTML 读取失败不阻断文本粘贴。
// 纯文本仍走既有平台实现，HTML 是额外能力，因此在 Linux 等未实现平台只是缺省为空。
func (s *OSService) ReadClipboardContent(ctx context.Context) (*ClipboardContentDTO, error) {
	content, err := clipboard.ReadContent(ctx)
	if err != nil {
		return nil, err
	}
	return &ClipboardContentDTO{
		Text:    content.Text,
		HTML:    content.HTML,
		BaseURL: content.BaseURL,
	}, nil
}
