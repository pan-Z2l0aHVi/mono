package service

import (
	"net/http"
	"net/url"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/systemproxy"
)

// SystemProxy 把平台的系统代理设置解析成 http.Transport.Proxy 的形状，
// 供 main.go 注入 remote.Fetcher 与 updater。代理进程退出后的残留配置由出站侧
// （backend/internal/proxyfallback）在连接失败时回退直连，这里只负责解析。
func SystemProxy(req *http.Request) (*url.URL, error) {
	return systemproxy.SystemProxy(req)
}
