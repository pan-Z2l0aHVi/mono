package i18n

import "strings"

// Preference 是用户在设置中选择的界面语言偏好闭集。
type Preference string

const (
	PreferenceSystem Preference = "system"
	PreferenceZhCN   Preference = "zh-CN"
	PreferenceEn     Preference = "en"
)

// Locale 是解析后的实际生效语种闭集。
type Locale string

const (
	ZhCN Locale = "zh-CN"
	En   Locale = "en"
)

// IsPreference 判断给定偏好是否在白名单内。
func IsPreference(value Preference) bool {
	switch value {
	case PreferenceSystem, PreferenceZhCN, PreferenceEn:
		return true
	}
	return false
}

// ResolveTag 按约定将任意 BCP-47 或 POSIX 语言标签映射到生效语种：
// 主语言子标签为 zh（含 zh-CN / zh-Hans / zh-TW / zh-HK / zh_CN.UTF-8 等）均落到 zh-CN，
// 其余所有语言（含空值、C、POSIX）一律回落到 en。
func ResolveTag(tag string) Locale {
	trimmed := strings.TrimSpace(tag)
	if trimmed == "" {
		return En
	}
	// 处理 LANGUAGE 等冒号分隔列表，仅取第一项非空标签。
	if idx := strings.IndexByte(trimmed, ':'); idx >= 0 {
		for _, part := range strings.Split(trimmed, ":") {
			part = strings.TrimSpace(part)
			if part != "" {
				trimmed = part
				break
			}
		}
	}
	// 切掉字符集后缀与修饰符（如 zh_CN.UTF-8@hans -> zh_CN），再取主语言子标签。
	primary := trimmed
	for _, sep := range []string{"@", ".", "-", "_"} {
		if idx := strings.Index(primary, sep); idx >= 0 {
			primary = primary[:idx]
		}
	}
	if strings.EqualFold(primary, "zh") {
		return ZhCN
	}
	return En
}

// ResolveWithSystem 使用显式传入的系统语言标签解析偏好，便于单测确定性验证。
func ResolveWithSystem(pref Preference, systemTag string) Locale {
	switch pref {
	case PreferenceZhCN:
		return ZhCN
	case PreferenceEn:
		return En
	default:
		return ResolveTag(systemTag)
	}
}

// Resolve 将用户偏好解析为生效语种；system 偏好会即时探测当前操作系统的首选语言。
func Resolve(pref Preference) Locale {
	switch pref {
	case PreferenceZhCN:
		return ZhCN
	case PreferenceEn:
		return En
	default:
		return ResolveTag(detectSystemLocale())
	}
}

// detectUnixLocaleFromEnv 按 POSIX 优先级读取语言环境变量，供 Unix 与单测共用。
func detectUnixLocaleFromEnv(getenv func(string) string) string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"} {
		val := strings.TrimSpace(getenv(key))
		if val == "" {
			continue
		}
		upper := strings.ToUpper(val)
		if upper == "C" || upper == "POSIX" || strings.HasPrefix(upper, "C.") {
			continue
		}
		return val
	}
	return ""
}

// parseAppleLanguagesOutput 解析 `defaults read -g AppleLanguages` 的输出，返回首个语言标签。
// 典型输出形如：
//
//	(
//	    "zh-Hans-CN",
//	    "en-US"
//	)
func parseAppleLanguagesOutput(raw string) string {
	for _, line := range strings.Split(raw, "\n") {
		s := strings.TrimSpace(line)
		if s == "" || s == "(" || s == ")" {
			continue
		}
		s = strings.TrimSuffix(s, ",")
		s = strings.Trim(s, `"`)
		s = strings.TrimSpace(s)
		if s != "" {
			return s
		}
	}
	return ""
}

// appleLanguageOverride 返回应写入 macOS 应用域 AppleLanguages 的语言代码；
// 基于应用最终解析出的生效语种（zh-CN 或 en）生成，确保 system 偏好下遇到 zh-TW/ja 等系统语言时
// 原生系统注入菜单仍与应用自身文案语种一致。
func appleLanguageOverride(locale Locale) string {
	switch locale {
	case ZhCN:
		return "zh-Hans"
	default:
		return "en"
	}
}

// SyncPlatformAppLocale 将语言偏好解析为生效语种后同步到宿主平台的原生框架本地化配置
// （macOS 下为应用域 AppleLanguages），应在创建原生应用/菜单前与语言偏好变更时调用。
func SyncPlatformAppLocale(pref Preference) {
	syncPlatformAppLocale(Resolve(pref))
}
