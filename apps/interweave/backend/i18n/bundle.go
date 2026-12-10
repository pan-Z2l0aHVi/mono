package i18n

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"

	"github.com/BurntSushi/toml"
	goi18n "github.com/nicksnyder/go-i18n/v2/i18n"
	"golang.org/x/text/language"
)

//go:embed locales/active.*.toml
var localeFS embed.FS

// Data 是传入 go-i18n/v2 TemplateData 的命名参数映射。
type Data map[string]any

var (
	defaultBundle *goi18n.Bundle
	localeTable   map[Locale]*goi18n.Localizer
)

// SupportedLocales 列出内嵌资源完整支持的生效语种。
var SupportedLocales = []Locale{ZhCN, En}

func init() {
	b, err := loadBundle(localeFS)
	if err != nil {
		panic(fmt.Sprintf("i18n: failed to initialize embedded bundle: %v", err))
	}
	defaultBundle = b
	localeTable = make(map[Locale]*goi18n.Localizer, len(SupportedLocales))
	for _, loc := range SupportedLocales {
		localeTable[loc] = goi18n.NewLocalizer(defaultBundle, string(loc), string(ZhCN))
	}
}

func loadBundle(srcFS fs.FS) (*goi18n.Bundle, error) {
	bundle := goi18n.NewBundle(language.MustParse(string(ZhCN)))
	bundle.RegisterUnmarshalFunc("toml", toml.Unmarshal)

	entries, err := fs.Glob(srcFS, "locales/active.*.toml")
	if err != nil {
		return nil, err
	}
	if len(entries) == 0 {
		return nil, errors.New("no embedded locale files found under locales/active.*.toml")
	}
	for _, name := range entries {
		if _, err := bundle.LoadMessageFileFS(srcFS, name); err != nil {
			return nil, fmt.Errorf("load %s: %w", name, err)
		}
	}
	return bundle, nil
}

// Bundle 返回已加载内嵌资源的只读 go-i18n/v2 Bundle。
// 注意：请勿在运行期修改返回的 Bundle，以保持并发读安全。
func Bundle() *goi18n.Bundle {
	return defaultBundle
}

// NewLocalizer 返回对应语种的 go-i18n/v2 Localizer；未知语种按 zh-CN 回落。
func NewLocalizer(locale Locale) *goi18n.Localizer {
	if loc, ok := localeTable[locale]; ok {
		return loc
	}
	return localeTable[ZhCN]
}

// T 返回指定语种下 key 对应的静态文案。未知语种按 zh-CN 处理，未知 key 返回 key 本身。
func T(locale Locale, key Key) string {
	return localize(locale, &goi18n.LocalizeConfig{
		MessageID: string(key),
	})
}

// TData 使用命名模板参数渲染指定语种的文案（对应 go-i18n/v2 TemplateData）。
func TData(locale Locale, key Key, data Data) string {
	return localize(locale, &goi18n.LocalizeConfig{
		MessageID:    string(key),
		TemplateData: data,
	})
}

// TPlural 使用 标准复数规则与可选命名参数渲染指定语种的文案。
func TPlural(locale Locale, key Key, count any, data Data) string {
	return localize(locale, &goi18n.LocalizeConfig{
		MessageID:    string(key),
		PluralCount:  count,
		TemplateData: data,
	})
}

// Error 返回指定语种下静态文案对应的 error。
func Error(locale Locale, key Key) error {
	return errors.New(T(locale, key))
}

// ErrorData 使用命名模板参数返回本地化 error。
func ErrorData(locale Locale, key Key, data Data) error {
	return errors.New(TData(locale, key, data))
}

type wrappedError struct {
	msg string
	err error
}

func (e *wrappedError) Error() string { return e.msg }
func (e *wrappedError) Unwrap() error { return e.err }

// WrapError 使用本地化模板渲染错误文案（模板内以 {{.Err}} 引用底层错误），
// 同时通过 Unwrap 保留原始 err 的错误链（兼容 errors.Is / errors.As）。
func WrapError(locale Locale, key Key, err error) error {
	return &wrappedError{
		msg: TData(locale, key, Data{"Err": err}),
		err: err,
	}
}

func localize(locale Locale, cfg *goi18n.LocalizeConfig) string {
	msg, err := NewLocalizer(locale).Localize(cfg)
	if err != nil {
		return cfg.MessageID
	}
	return msg
}
