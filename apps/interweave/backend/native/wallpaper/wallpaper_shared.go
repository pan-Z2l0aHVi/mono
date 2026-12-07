// cspell:ignore busctl qdbus gsettings xfconf
package wallpaper

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/internal/xdg"
)

/*
 * Linux 壁纸命令构造与执行编排，平台无关：`wallpaper_linux.go` 是唯一生产调用方，
 * 单测在全平台都能跑（命令执行通过 commandRunner seam 注入）。
 *
 * 计划分三档语义：
 *   - required：全部必须成功（GNOME 的 picture-uri）；
 *   - alternatives：按序尝试，任一成功即可（KDE 的 busctl / qdbus 二选一）；
 *   - optional：尽力而为，成败不影响结论（GNOME 42+ 才有的 picture-uri-dark）。
 * 空计划视为「不支持该桌面」，由调用方跳过去试下一个桌面分量，绝不假成功。
 */

const (
	wallpaperStepRequired = iota
	wallpaperStepAlternative
	wallpaperStepOptional
)

// wallpaperStep 是计划里的一步：commands 互为备选（required/optional 一步通常只有一条）。
type wallpaperStep struct {
	kind     int
	commands [][]string
}

type commandRunner interface {
	Run(ctx context.Context, name string, args ...string) error
	Output(ctx context.Context, name string, args ...string) ([]byte, error)
}

type linuxWallpaperApplier struct {
	getenv func(string) string
	runner commandRunner
}

func newLinuxWallpaperApplier(getenv func(string) string, runner commandRunner) *linuxWallpaperApplier {
	return &linuxWallpaperApplier{getenv: getenv, runner: runner}
}

func (a *linuxWallpaperApplier) Apply(ctx context.Context, path string) error {
	var currentDesktop string
	if a.getenv != nil {
		currentDesktop = a.getenv("XDG_CURRENT_DESKTOP")
	}
	desktops := xdg.DesktopsOf(currentDesktop)
	if len(desktops) == 0 {
		return fmt.Errorf("wallpaper: no desktop environment detected (XDG_CURRENT_DESKTOP is empty)")
	}
	imageURI := fileURIFromPath(path)
	var lastErr error
	for _, desktopName := range desktops {
		if xdg.NormalizeDesktop(desktopName) == "XFCE" {
			err := a.setXfceWallpaper(ctx, path)
			if err == nil {
				return nil
			}
			lastErr = err
			continue
		}
		plan := wallpaperPlanFor(desktopName, imageURI)
		if len(plan) == 0 {
			continue
		}
		err := a.runWallpaperPlan(ctx, plan)
		if err == nil {
			return nil
		}
		lastErr = err
	}
	if lastErr != nil {
		return fmt.Errorf("wallpaper: setting failed for desktop %q: %w", strings.Join(desktops, ","), lastErr)
	}
	return fmt.Errorf("wallpaper: unsupported desktop %q", strings.Join(desktops, ","))
}

// runWallpaperPlan 执行一份计划：required 全部成功且 alternatives 有成功项（无 alternatives 视为满足）
// 才算成功；optional 尽力而为。失败时返回具体命令错误以便调用方保留错误链。
func (a *linuxWallpaperApplier) runWallpaperPlan(ctx context.Context, plan []wallpaperStep) error {
	if len(plan) == 0 {
		return fmt.Errorf("wallpaper: empty wallpaper plan")
	}
	if a.runner == nil {
		return fmt.Errorf("wallpaper: command runner is not configured")
	}
	for _, step := range plan {
		switch step.kind {
		case wallpaperStepRequired:
			for _, command := range step.commands {
				if err := a.runner.Run(ctx, command[0], command[1:]...); err != nil {
					return fmt.Errorf("wallpaper: %s failed: %w", command[0], err)
				}
			}
		case wallpaperStepAlternative:
			alternativeOk := false
			var stepErr error
			for _, command := range step.commands {
				if err := ctx.Err(); err != nil {
					return err
				}
				err := a.runner.Run(ctx, command[0], command[1:]...)
				if err == nil {
					alternativeOk = true
					break
				}
				stepErr = fmt.Errorf("wallpaper: %s failed: %w", command[0], err)
			}
			if !alternativeOk {
				return stepErr
			}
		case wallpaperStepOptional:
			for _, command := range step.commands {
				_ = a.runner.Run(ctx, command[0], command[1:]...)
			}
		}
	}
	return nil
}

// setXfceWallpaper 枚举全部 image-path 属性并逐条写本地路径；任一条写入失败即报错，
// 避免多显示器场景下部分屏幕未更新却静默返回成功。
func (a *linuxWallpaperApplier) setXfceWallpaper(ctx context.Context, path string) error {
	if a.runner == nil {
		return fmt.Errorf("wallpaper: command runner is not configured")
	}
	list, err := a.runner.Output(ctx, "xfconf-query", "-c", "xfce4-desktop", "-l", "-v")
	if err != nil {
		return fmt.Errorf("wallpaper: xfconf-query list failed: %w", err)
	}
	props := xfceWallpaperProps(string(list))
	if len(props) == 0 {
		return fmt.Errorf("wallpaper: no xfce image-path property found")
	}
	var firstErr error
	for _, prop := range props {
		if err := ctx.Err(); err != nil {
			return err
		}
		command := xfceSetCommandFor(prop, path)
		if err := a.runner.Run(ctx, command[0], command[1:]...); err != nil && firstErr == nil {
			firstErr = fmt.Errorf("wallpaper: xfconf-query write %s failed: %w", prop, err)
		}
	}
	return firstErr
}

// wallpaperPlanFor 返回单个桌面的执行计划；不支持或无步骤返回 nil。
// imageURI 是 file:// 形式的壁纸地址（gsettings 与 KDE 都收 URI）。
func wallpaperPlanFor(desktopName string, imageURI string) []wallpaperStep {
	switch xdg.NormalizeDesktop(desktopName) {
	case "GNOME", "UNITY":
		return []wallpaperStep{
			{wallpaperStepRequired, [][]string{{"gsettings", "set", "org.gnome.desktop.background", "picture-uri", imageURI}}},
			{wallpaperStepOptional, [][]string{{"gsettings", "set", "org.gnome.desktop.background", "picture-uri-dark", imageURI}}},
		}
	case "CINNAMON":
		return []wallpaperStep{
			{wallpaperStepRequired, [][]string{{"gsettings", "set", "org.cinnamon.desktop.background", "picture-uri", imageURI}}},
		}
	case "MATE":
		return []wallpaperStep{
			{wallpaperStepRequired, [][]string{{"gsettings", "set", "org.mate.background", "picture-uri", imageURI}}},
		}
	case "KDE":
		script := kdeWallpaperScript(imageURI)
		return []wallpaperStep{
			{wallpaperStepAlternative, [][]string{
				{"busctl", "--user", "call", "org.kde.plasmashell", "/PlasmaShell", "org.kde.PlasmaShell", "evaluateScript", "s", script},
				{"qdbus", "org.kde.plasmashell", "/PlasmaShell", "evaluateScript", script},
			}},
		}
	default:
		return nil
	}
}

// jsStringLiteral 生成专用于 JavaScript 的双引号字符串字面量：
// 显式转义引号、反斜杠、控制字符及 U+2028/U+2029，不做 encoding/json 的 HTML 字符转义（<, >, &）。
func jsStringLiteral(value string) string {
	var b strings.Builder
	b.Grow(len(value) + 2)
	b.WriteByte('"')
	for _, r := range value {
		switch r {
		case '\\':
			b.WriteString(`\\`)
		case '"':
			b.WriteString(`\"`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		case '\u2028':
			b.WriteString(`\u2028`)
		case '\u2029':
			b.WriteString(`\u2029`)
		default:
			if r < 0x20 {
				fmt.Fprintf(&b, `\x%02x`, r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
	return b.String()
}

// kdeWallpaperScript 是 PlasmaShell evaluateScript 的脚本体：逐桌面写 Image 配置。
func kdeWallpaperScript(imageURI string) string {
	return "var allDesktops = desktops();for (var i = 0; i < allDesktops.length; i++) {var d = allDesktops[i];d.wallpaperPlugin = 'org.kde.image';d.currentConfigGroup = ['Wallpaper','org.kde.image','General'];d.writeConfig('Image', " + jsStringLiteral(imageURI) + ")}"
}

// xfceSetCommandFor 构造一条 image-path 属性的写入命令；style 不动，保留用户现有缩放设置。
func xfceSetCommandFor(prop string, path string) []string {
	return []string{"xfconf-query", "-c", "xfce4-desktop", "-p", prop, "-s", path}
}

// xfceWallpaperProps 解析 `xfconf-query -c xfce4-desktop -l -v` 输出中的壁纸属性名。
// 行形态：`<prop>: <value>` 或 `<prop>  <value>`（分隔是冒号或连续空白）。
func xfceWallpaperProps(listOutput string) []string {
	var props []string
	for _, line := range strings.Split(listOutput, "\n") {
		line = strings.TrimSpace(line)
		separator := strings.Index(line, ":")
		if separator < 0 {
			separator = strings.IndexAny(line, " \t")
		}
		if separator < 0 {
			continue
		}
		prop := strings.TrimSpace(line[:separator])
		if strings.Contains(prop, "/image-path") || strings.Contains(prop, "last-image") {
			props = append(props, prop)
		}
	}
	return props
}

// fileURIFromPath 把绝对路径转成 file:// URI；已经是 URI 时原样返回。
func fileURIFromPath(path string) string {
	if strings.Contains(path, "://") {
		return path
	}
	return (&url.URL{Scheme: "file", Path: path}).String()
}
