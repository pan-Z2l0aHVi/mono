package service

import (
	"net/http"
	"net/url"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/systemproxy"
)

// SystemProxy 把平台的系统代理设置解析成 http.Transport.Proxy 的形状，
// 供 main.go 注入 remote.Fetcher。
func SystemProxy(req *http.Request) (*url.URL, error) {
	return systemproxy.SystemProxy(req)
}
