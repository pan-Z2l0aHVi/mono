package menu

import (
	"context"
	"log"
	"sync"
)

// MenuController 是顶部菜单后端行为的单一内部接缝：
// 负责返回当前平台菜单快照、处理前端自定义顶栏点击以及接收禁用命令集合。
// 生产环境由 internal/shell.DesktopShell 直接实现，测试可注入内存假实现。
type MenuController interface {
	MenuSnapshot() []MenuItem
	InvokeMenuItem(command Command, role string)
	ReportDisabledCommands(disabled []Command)
}

// Service 是顶部菜单的薄 Wails RPC 门面（ADR-0008 / ADR-0024）：
// 只做上下文取消检查、已知命令白名单校验与向已绑定 MenuController 的安全转发，
// 不持有重复的禁用状态、不落盘、不承担平台物化逻辑。
type Service struct {
	mu         sync.RWMutex
	controller MenuController
}

// NewService 建一个未绑定的菜单门面实例，待 DesktopShell 创建后经 Bind 接入。
func NewService() *Service {
	return &Service{}
}

// Bind 绑定菜单控制器（在启动阶段 app.Run 之前调用）。
//
//wails:ignore
func (s *Service) Bind(controller MenuController) {
	s.mu.Lock()
	s.controller = controller
	s.mu.Unlock()
}

func (s *Service) getController() MenuController {
	s.mu.RLock()
	ctrl := s.controller
	s.mu.RUnlock()
	return ctrl
}

// GetMenu 返回当前菜单树快照（含禁用态），供 Windows 一体化顶栏渲染。
// 上下文已取消、未绑定控制器或快照为空时均返回非 nil 空切片，保证 JSON 序列化为 []。
func (s *Service) GetMenu(ctx context.Context) []MenuItem {
	if ctx != nil && ctx.Err() != nil {
		return []MenuItem{}
	}
	ctrl := s.getController()
	if ctrl == nil {
		return []MenuItem{}
	}
	items := ctrl.MenuSnapshot()
	if items == nil {
		return []MenuItem{}
	}
	return items
}

// InvokeMenuItem 触发自定义顶栏中的一个菜单项（业务命令或系统角色）。
// 非空未知业务命令记录日志并立即返回，禁止穿透到 role 分支；禁用拦截由控制器统一执行。
func (s *Service) InvokeMenuItem(ctx context.Context, command Command, role string) {
	if ctx != nil && ctx.Err() != nil {
		return
	}
	if command != "" && !IsCommand(string(command)) {
		log.Printf("interweave: menu service ignored unknown command %q", command)
		return
	}
	ctrl := s.getController()
	if ctrl == nil {
		return
	}
	ctrl.InvokeMenuItem(command, role)
}

// ReportDisabledCommands 接收前端上报的禁用命令集合，过滤未知命令后转发给控制器去重与重装。
func (s *Service) ReportDisabledCommands(ctx context.Context, disabled []Command) {
	if ctx != nil && ctx.Err() != nil {
		return
	}
	filtered := make([]Command, 0, len(disabled))
	for _, command := range disabled {
		if !IsCommand(string(command)) {
			log.Printf("interweave: menu service ignored unknown command %q", command)
			continue
		}
		filtered = append(filtered, command)
	}
	ctrl := s.getController()
	if ctrl == nil {
		return
	}
	ctrl.ReportDisabledCommands(filtered)
}
