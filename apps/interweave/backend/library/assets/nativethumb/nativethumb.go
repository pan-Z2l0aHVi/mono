package nativethumb

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/image/draw"
)

// ErrUnsupported 表示当前平台或系统编解码器无法为该输入生成缩略图。
var ErrUnsupported = errors.New("nativethumb: unsupported")

// ErrPlatformUnsupported 表示当前操作系统尚未实现该输入/模式的原生提取能力（区别于内容不支持或网络/代理异常）。
var ErrPlatformUnsupported = fmt.Errorf("nativethumb: platform unsupported: %w", ErrUnsupported)

// ErrClosed 表示原生工作池已关停。
var ErrClosed = errors.New("nativethumb: closed")

const (
	DefaultMaxEdge     = 320
	DefaultJPEGQuality = 82
	blackFrameLumaMax  = 16.0
)

// Mode 指定原生缩略图提取类型。
type Mode uint8

const (
	ModeStill Mode = iota
	ModeVideoFrame
	ModePDFPage
)

// Input 统一承载三类受控输入：本地文件路径、受控本机 Loopback URL（仅限 http://127.0.0.1:<port>/t/...）或有界内存字节。
type Input struct {
	FilePath    string
	LoopbackURL string
	Data        []byte
	ExtHint     string
	RandomFrame bool
}

// Extract 执行平台原生缩略图提取，入口强校验 LoopbackURL 安全不变量。
func Extract(ctx context.Context, in Input, mode Mode, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	sources := 0
	if in.FilePath != "" {
		sources++
	}
	if in.LoopbackURL != "" {
		sources++
	}
	if len(in.Data) > 0 {
		sources++
	}
	if sources != 1 {
		return nil, ErrUnsupported
	}
	if in.LoopbackURL != "" {
		if err := ValidateLoopbackURL(in.LoopbackURL); err != nil {
			return nil, fmt.Errorf("%w: %v", ErrUnsupported, err)
		}
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	return extractPlatform(ctx, in, mode, maxEdge)
}

// Close 回收平台原生后台资源（如 Windows STA/MTA worker 池）。
func Close(drainTimeout time.Duration) {
	closePlatform(drainTimeout)
}

// ValidateLoopbackURL 严格校验 LoopbackURL 为 http://127.0.0.1:<port>/t/...，杜绝裸传外部 URL。
func ValidateLoopbackURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("invalid url: %w", err)
	}
	if u.Scheme != "http" || u.User != nil || u.Hostname() != "127.0.0.1" {
		return errors.New("loopback url must be http://127.0.0.1:<port>/t/...")
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port <= 0 || port > 65535 {
		return errors.New("loopback url requires valid non-zero port")
	}
	if !strings.HasPrefix(u.Path, "/t/") {
		return errors.New("loopback url path must start with /t/")
	}
	return nil
}

// SampleTimestamps 返回跨平台统一的双点黑帧跳过采样时间点（秒）：
// 优先 min(duration*0.1, 1.0s)（未知时长取 1.0s），偏黑时二次采样 min(duration*0.25, 3.0s)（未知时长取 3.0s）。
func SampleTimestamps(durationSec float64) [2]float64 {
	return sampleTimestampsWithRatio(durationSec, false, 0)
}

// SampleTimestampsForMode 根据是否启用随机帧返回跨平台统一的双点黑帧跳过采样时间点（秒）。
// 随机模式在 [0.10*d, 0.85*d) 内取主时间点 t1，并在同区间距 t1 为 0.30*d 处取备用点 t2；
// 未知时长（durationSec <= 0）收敛在 [0.5, 3.0] 秒区间内，避免短视频 seek 越界。
func SampleTimestampsForMode(durationSec float64, randomFrame bool) [2]float64 {
	if !randomFrame {
		return sampleTimestampsWithRatio(durationSec, false, 0)
	}
	return sampleTimestampsWithRatio(durationSec, true, randomUnitFloat64())
}

func randomUnitFloat64() float64 {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return 0.5
	}
	return float64(binary.LittleEndian.Uint64(b[:])>>11) / (1 << 53)
}

func clampUnitRatio(r float64) float64 {
	if r < 0 || r != r {
		return 0
	}
	if r >= 1 {
		return 0.999999
	}
	return r
}

func sampleTimestampsWithRatio(durationSec float64, randomFrame bool, randRatio float64) [2]float64 {
	if !randomFrame {
		if durationSec <= 0 {
			return [2]float64{1.0, 3.0}
		}
		t1 := durationSec * 0.1
		if t1 > 1.0 {
			t1 = 1.0
		}
		t2 := durationSec * 0.25
		if t2 > 3.0 {
			t2 = 3.0
		}
		if t2 <= t1 {
			t2 = durationSec * 0.5
		}
		return [2]float64{t1, t2}
	}

	r := clampUnitRatio(randRatio)
	if durationSec <= 0 {
		t1 := 0.5 + r*2.5
		var t2 float64
		if t1 < 1.75 {
			t2 = t1 + 1.0
			if t2 > 3.0 {
				t2 = 3.0
			}
		} else {
			t2 = t1 - 1.0
			if t2 < 0.5 {
				t2 = 0.5
			}
		}
		return [2]float64{t1, t2}
	}

	low := durationSec * 0.10
	high := durationSec * 0.85
	t1 := low + r*(high-low)
	mid := durationSec * 0.475
	shift := durationSec * 0.30
	var t2 float64
	if t1 < mid {
		t2 = t1 + shift
		if t2 > high {
			t2 = high
		}
	} else {
		t2 = t1 - shift
		if t2 < low {
			t2 = low
		}
	}
	return [2]float64{t1, t2}
}

// IsBlackImage 对任意图像做 16x16 降采样计算平均 BT.601 亮度，<= 16.0 判定为纯黑帧。
func IsBlackImage(img image.Image) bool {
	if img == nil {
		return true
	}
	const sampleEdge = 16
	dst := image.NewRGBA(image.Rect(0, 0, sampleEdge, sampleEdge))
	draw.ApproxBiLinear.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Over, nil)

	var sum float64
	const pixels = sampleEdge * sampleEdge
	for i := 0; i < pixels; i++ {
		off := i * 4
		r := float64(dst.Pix[off+0])
		g := float64(dst.Pix[off+1])
		b := float64(dst.Pix[off+2])
		sum += 0.299*r + 0.587*g + 0.114*b
	}
	return (sum / float64(pixels)) <= blackFrameLumaMax
}

// IsBlackJPEG 解码 JPEG 并判断是否属于纯黑帧。
func IsBlackJPEG(data []byte) bool {
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		return false
	}
	return IsBlackImage(img)
}

// ResizeAndEncodeJPEG 将图像按最长边 maxEdge 等比缩放（不放大）并编码为 JPEG。
func ResizeAndEncodeJPEG(img image.Image, maxEdge int, quality int) ([]byte, error) {
	if img == nil {
		return nil, ErrUnsupported
	}
	if maxEdge <= 0 {
		maxEdge = DefaultMaxEdge
	}
	if quality <= 0 || quality > 100 {
		quality = DefaultJPEGQuality
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= 0 || h <= 0 {
		return nil, ErrUnsupported
	}
	outImg := img
	if w > maxEdge || h > maxEdge {
		var dstW, dstH int
		if w >= h {
			dstW = maxEdge
			dstH = max(1, (h*maxEdge+w/2)/w)
		} else {
			dstH = maxEdge
			dstW = max(1, (w*maxEdge+h/2)/h)
		}
		dst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
		draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Over, nil)
		outImg = dst
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, outImg, &jpeg.Options{Quality: quality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
