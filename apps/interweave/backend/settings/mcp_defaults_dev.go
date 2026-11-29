//go:build !production

package settings

// defaultMCPPort 在开发构建下与正式版错开，避免 dev 与 prod 同机运行时端口互撞。
const defaultMCPPort = 38416
