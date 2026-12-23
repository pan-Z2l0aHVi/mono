package menu

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
)

// Node 是菜单树的一项，与 Wails 解耦：它描述「长什么样」，物化成 *application.Menu 是
// Build 的事。分成两层是因为 Wails 的部分 role 在构造期就要读全局 app，
// 而菜单的形状（顶层顺序、文案、快捷键、命令归属）应该能脱离应用实例被直接断言。
type Node struct {
	// Label 是菜单项文案；子菜单节点也用它当菜单位标题。
	Label string
	// Role 非 NoRole 时该条目挂系统 role（macOS 走 responder chain 的 selector）。
	// 文案与快捷键仍由本节点给出：由应用按当前语种决定文案、统一决定键位。
	Role application.Role
	// Separator 为真时该节点是分隔线，其余字段无意义。
	Separator bool
	// Accelerator 是快捷键；空表示不挂。Role 条目也给，避免沿用 Wails 的默认键位表。
	Accelerator string
	// Command 是点击时要报告的命令；空表示该条目没有业务回调（系统 role 或纯展示）。
	Command menucontract.Command
	// Placeholder 为真时该条目只展示、不可点击：命令尚未实现的能力用它占位，
	// 而不是让它假装可用。
	Placeholder bool
	// Children 非空时该节点是子菜单。
	Children []Node
}

func separator() Node { return Node{Separator: true} }

// roleNode 建一个挂系统 role、但文案与快捷键由应用给定的条目。
func roleNode(role application.Role, label string, accelerator string) Node {
	return Node{Role: role, Label: label, Accelerator: accelerator}
}

func commandNode(label string, accelerator string, command menucontract.Command) Node {
	return Node{Label: label, Accelerator: accelerator, Command: command}
}

// placeholderNode 建一个置灰占位条目：能力存在但不属于本轮实现范围。
func placeholderNode(label string) Node {
	return Node{Label: label, Placeholder: true}
}

// roleMenu 建一个挂系统 role 的子菜单容器：macOS 用它把该子菜单注册成
// NSApp 的服务菜单或窗口菜单，系统才知道往哪里塞内容。
func roleMenu(role application.Role, label string, children ...Node) Node {
	return Node{Role: role, Label: label, Children: children}
}

func submenu(label string, children ...Node) Node {
	return Node{Label: label, Children: children}
}

// Describe 按平台给出默认中文菜单树，保持既有调用与测试兼容。
func Describe(goos string) []Node {
	return DescribeForLocale(goos, i18n.ZhCN)
}

// DescribeForLocale 按平台与生效语种给出完整菜单树。它不碰 Wails 的全局状态，
// 是菜单形状的唯一来源：Build 只是把它物化，测试直接断言它的结构。
func DescribeForLocale(goos string, locale i18n.Locale) []Node {
	mac := isMacOS(goos)
	if locale == "" {
		locale = i18n.ZhCN
	}

	nodes := make([]Node, 0, 6)
	nodes = append(nodes, appMenu(mac, locale))
	nodes = append(nodes, fileMenu(locale), editMenu(locale), viewMenu(mac, locale))
	nodes = append(nodes, windowMenu(mac, locale))
	nodes = append(nodes, helpMenu(locale))
	return nodes
}

func isMacOS(goos string) bool {
	if goos == "" {
		return runtime.GOOS == "darwin"
	}
	return goos == "darwin"
}

func appMenu(mac bool, locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	if !mac {
		return submenu("Interweave",
			roleNode(application.About, t(i18n.KeyMenuAbout), ""),
			commandNode(t(i18n.KeyMenuCheckForUpdates), "", menucontract.CommandCheckForUpdates),
			separator(),
			commandNode(t(i18n.KeyMenuSettings), "CmdOrCtrl+,", menucontract.CommandOpenSettings),
			commandNode(t(i18n.KeyMenuExtensions), "", menucontract.CommandOpenExtensions),
			separator(),
			roleNode(application.Quit, t(i18n.KeyMenuQuit), "CmdOrCtrl+Q"),
		)
	}
	return submenu("Interweave",
		roleNode(application.About, t(i18n.KeyMenuAbout), ""),
		commandNode(t(i18n.KeyMenuCheckForUpdates), "", menucontract.CommandCheckForUpdates),
		separator(),
		// 服务是 macOS 的菜单位容器而不是条目：系统按 role 往里面塞内容。
		roleMenu(application.ServicesMenu, t(i18n.KeyMenuServices)),
		separator(),
		commandNode(t(i18n.KeyMenuSettings), "CmdOrCtrl+,", menucontract.CommandOpenSettings),
		commandNode(t(i18n.KeyMenuExtensions), "", menucontract.CommandOpenExtensions),
		separator(),
		roleNode(application.Hide, t(i18n.KeyMenuHideApp), "CmdOrCtrl+H"),
		roleNode(application.HideOthers, t(i18n.KeyMenuHideOthers), "CmdOrCtrl+OptionOrAlt+H"),
		roleNode(application.UnHide, t(i18n.KeyMenuShowAll), ""),
		separator(),
		roleNode(application.Quit, t(i18n.KeyMenuQuit), "CmdOrCtrl+Q"),
	)
}

func fileMenu(locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	return submenu(t(i18n.KeyMenuFile),
		commandNode(t(i18n.KeyMenuImportResource), "", menucontract.CommandAddResource),
		submenu(t(i18n.KeyMenuImportFrom),
			commandNode(t(i18n.KeyMenuClipboard), "CmdOrCtrl+Shift+V", menucontract.CommandImportFromClipboard),
			commandNode(t(i18n.KeyMenuLink), "", menucontract.CommandImportFromLink),
		),
		placeholderNode(t(i18n.KeyMenuExport)),
	)
}

func editMenu(locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	return submenu(t(i18n.KeyMenuEdit),
		roleNode(application.Undo, t(i18n.KeyMenuUndo), "CmdOrCtrl+Z"),
		roleNode(application.Redo, t(i18n.KeyMenuRedo), "CmdOrCtrl+Shift+Z"),
		separator(),
		roleNode(application.Cut, t(i18n.KeyMenuCut), "CmdOrCtrl+X"),
		roleNode(application.Copy, t(i18n.KeyMenuCopy), "CmdOrCtrl+C"),
		commandNode(t(i18n.KeyMenuCopyAsPlainText), "", menucontract.CommandCopyAsPlainText),
		roleNode(application.Paste, t(i18n.KeyMenuPaste), "CmdOrCtrl+V"),
		commandNode(t(i18n.KeyMenuPasteAsPlainText), "", menucontract.CommandPasteAsPlainText),
		separator(),
		roleNode(application.Delete, t(i18n.KeyMenuDelete), "backspace"),
		roleNode(application.SelectAll, t(i18n.KeyMenuSelectAll), "CmdOrCtrl+A"),
	)
}

func viewMenu(mac bool, locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	refreshAccelerator := "F5"
	if mac {
		refreshAccelerator = "CmdOrCtrl+R"
	}
	return submenu(t(i18n.KeyMenuView),
		commandNode(t(i18n.KeyMenuReload), refreshAccelerator, menucontract.CommandReloadWindow),
		separator(),
		commandNode(t(i18n.KeyMenuZoomIn), "CmdOrCtrl+plus", menucontract.CommandZoomIn),
		commandNode(t(i18n.KeyMenuZoomOut), "CmdOrCtrl+-", menucontract.CommandZoomOut),
		commandNode(t(i18n.KeyMenuZoomReset), "CmdOrCtrl+0", menucontract.CommandZoomReset),
		separator(),
		commandNode(t(i18n.KeyMenuToggleSidebar), "CmdOrCtrl+B", menucontract.CommandToggleSidebar),
		commandNode(t(i18n.KeyMenuToggleFilterBar), "", menucontract.CommandToggleFilterBar),
		commandNode(t(i18n.KeyMenuSearch), "", menucontract.CommandFocusSearch),
		separator(),
		commandNode(t(i18n.KeyMenuBack), "", menucontract.CommandNavigateBack),
		commandNode(t(i18n.KeyMenuForward), "", menucontract.CommandNavigateForward),
	)
}

func windowMenu(mac bool, locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	if !mac {
		return submenu(t(i18n.KeyMenuWindow),
			commandNode(t(i18n.KeyMenuToggleWindowMode), "", menucontract.CommandToggleWindowMode),
			roleNode(application.Minimise, t(i18n.KeyMenuMinimise), "CmdOrCtrl+M"),
			commandNode(t(i18n.KeyMenuMaximise), "", menucontract.CommandMaximiseWindow),
			roleNode(application.CloseWindow, t(i18n.KeyMenuCloseWindow), "CmdOrCtrl+W"),
		)
	}
	return roleMenu(application.WindowMenu, t(i18n.KeyMenuWindow),
		commandNode(t(i18n.KeyMenuToggleWindowMode), "", menucontract.CommandToggleWindowMode),
		separator(),
		roleNode(application.Minimise, t(i18n.KeyMenuMinimise), "CmdOrCtrl+M"),
		roleNode(application.Zoom, t(i18n.KeyMenuZoomWindow), ""),
		separator(),
		roleNode(application.ToggleFullscreen, t(i18n.KeyMenuFullscreen), "Ctrl+Cmd+F"),
		roleNode(application.Front, t(i18n.KeyMenuBringAllToFront), ""),
	)
}

func helpMenu(locale i18n.Locale) Node {
	t := func(k i18n.Key) string { return i18n.T(locale, k) }
	return submenu(t(i18n.KeyMenuHelp),
		commandNode(t(i18n.KeyMenuWebsite), "", menucontract.CommandOpenWebsite),
		commandNode(t(i18n.KeyMenuDocumentation), "", menucontract.CommandOpenDocumentation),
	)
}

// CommandSink 接收一次菜单点击。实现方负责把它转成命令事件发给前端；
// 菜单树本身不关心事件用什么通道送出去。
type CommandSink func(menucontract.Command)

// State 是菜单的呈现状态，由构建时决定：禁用集合控制哪些命令条目置灰，Locale 控制菜单文案语种。
type State struct {
	Disabled func(menucontract.Command) bool
	Locale   i18n.Locale
}

// Tree 是物化结果：Wails 菜单本体加上各业务条目的点击入口。
type Tree struct {
	Menu       *application.Menu
	handlers   map[string]func()
	disabled   map[string]bool
	isDisabled func(menucontract.Command) bool
}

// Invoke 触发某个业务条目的点击回调，返回该 label 是否存在。
func (t Tree) Invoke(label string) bool {
	handler, ok := t.handlers[label]
	if !ok {
		return false
	}
	handler()
	return true
}

// Disabled 报告某个 label 是否被置灰。
func (t Tree) Disabled(label string) bool {
	return t.disabled[label]
}

// Build 把菜单树物化成可交给 app.Menu.Set 的 *application.Menu，供 macOS / Linux 的原生菜单栏使用。
// Windows 不使用它：一体化顶栏由 Snapshot 生成 DTO 后交前端渲染。
func Build(state State, sink CommandSink) Tree {
	tree := Tree{
		Menu:       application.NewMenu(),
		handlers:   make(map[string]func()),
		disabled:   make(map[string]bool),
		isDisabled: state.Disabled,
	}
	tree.materialize(TreeNodes(state), sink)
	return tree
}

// TreeNodes 是 Build 实际物化的节点序列。
func TreeNodes(state State) []Node {
	return TreeNodesFor(state, "")
}

// TreeNodesFor 按指定平台与语种构造完整节点序列，便于跨平台快照与单元测试。
func TreeNodesFor(state State, goos string) []Node {
	return DescribeForLocale(goos, state.Locale)
}

// Snapshot 把当前平台菜单树与禁用态转换成可序列化的跨端 DTO，供 Windows 一体化顶栏渲染。
func Snapshot(state State, goos string) []menucontract.MenuItem {
	return snapshotNodes(TreeNodesFor(state, goos), state.Disabled)
}

func snapshotNodes(nodes []Node, isDisabled func(menucontract.Command) bool) []menucontract.MenuItem {
	items := make([]menucontract.MenuItem, 0, len(nodes))
	for _, node := range nodes {
		if node.Separator {
			items = append(items, menucontract.MenuItem{Separator: true})
			continue
		}
		item := menucontract.MenuItem{
			Label:       node.Label,
			Accelerator: node.Accelerator,
			Command:     node.Command,
			Role:        roleName(node.Role),
		}
		if node.Placeholder || (node.Command != "" && isDisabled != nil && isDisabled(node.Command)) {
			item.Disabled = true
		}
		if len(node.Children) > 0 {
			item.Children = snapshotNodes(node.Children, isDisabled)
		}
		items = append(items, item)
	}
	return items
}

func roleName(role application.Role) string {
	switch role {
	case application.About:
		return menucontract.RoleAbout
	case application.Quit:
		return menucontract.RoleQuit
	case application.Minimise:
		return menucontract.RoleMinimise
	case application.CloseWindow:
		return menucontract.RoleCloseWindow
	case application.Undo:
		return menucontract.RoleUndo
	case application.Redo:
		return menucontract.RoleRedo
	case application.Cut:
		return menucontract.RoleCut
	case application.Copy:
		return menucontract.RoleCopy
	case application.Paste:
		return menucontract.RolePaste
	case application.Delete:
		return menucontract.RoleDelete
	case application.SelectAll:
		return menucontract.RoleSelectAll
	default:
		return ""
	}
}

func (t Tree) materialize(nodes []Node, sink CommandSink) {
	for _, node := range nodes {
		t.add(t.Menu, node, sink)
	}
}

func (t Tree) add(menu *application.Menu, node Node, sink CommandSink) {
	switch {
	case node.Separator:
		menu.AddSeparator()
	case len(node.Children) > 0:
		t.materializeInto(roleSubmenu(menu, node), node.Children, sink)
	case node.Role != application.NoRole:
		item := menu.Add(node.Label).SetRole(node.Role)
		if node.Accelerator != "" {
			item.SetAccelerator(node.Accelerator)
		}
	case node.Placeholder:
		menu.Add(node.Label).SetEnabled(false)
		t.disabled[node.Label] = true
	default:
		item := menu.Add(node.Label)
		if node.Accelerator != "" {
			item.SetAccelerator(node.Accelerator)
		}
		dispatch := func() {
			if sink != nil {
				sink(node.Command)
			}
		}
		t.handlers[node.Label] = dispatch
		item.OnClick(func(*application.Context) { dispatch() })
		if t.isDisabled != nil && t.isDisabled(node.Command) {
			item.SetEnabled(false)
			t.disabled[node.Label] = true
		}
	}
}

func roleSubmenu(menu *application.Menu, node Node) *application.Menu {
	submenu := menu.AddSubmenu(node.Label)
	if node.Role == application.NoRole {
		return submenu
	}
	if item := menu.FindByLabel(node.Label); item != nil {
		item.SetRole(node.Role)
	}
	return submenu
}

func (t Tree) materializeInto(menu *application.Menu, nodes []Node, sink CommandSink) {
	for _, node := range nodes {
		t.add(menu, node, sink)
	}
}
