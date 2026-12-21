//go:build linux && (amd64 || arm64)

// cspell:ignore purego dlopen libgstreamer libgstapp libgobject libglib uridecodebin videoconvert appsink gerror unref gsize maxsize preroll unmap Strided ebitengine gerr

package nativethumb

import (
	"context"
	"image"
	"sync"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
)

const (
	gstStateNull   = 1
	gstStatePaused = 3

	gstStateChangeFailure   = 0
	gstStateChangeSuccess   = 1
	gstStateChangeAsync     = 2
	gstStateChangeNoPreroll = 3

	gstFormatTime = 3

	gstSeekFlagFlush   = 1
	gstSeekFlagKeyUnit = 4

	gstMapRead = 1

	gstPrerollPollSlice = 100 * time.Millisecond
	gstPrerollMaxWait   = 15 * time.Second
	gstPullSampleWait   = 3 * time.Second
)

// staticGstPipelineTemplate 是严格静态的 GStreamer 管线模板；
// 任何本地路径或 LoopbackURL 均只通过 g_object_set(src, "uri", ...) 注入，绝不拼接进管线字符串。
const staticGstPipelineTemplate = "uridecodebin name=src ! videoconvert ! video/x-raw,format=RGB ! appsink name=sink sync=false max-buffers=1 drop=true"

// gstMapInfo 对应 64 位 Linux GStreamer 1.0 GstMapInfo（104 字节）。
type gstMapInfo struct {
	memory      uintptr
	flags       uint32
	_pad        uint32
	data        *byte
	size        uintptr
	maxsize     uintptr
	userData    [4]uintptr
	gstReserved [4]uintptr
}

type gstBindings struct {
	ready bool

	initCheck        func(argc, argv, gerr uintptr) int32
	parseLaunch      func(desc string, gerr *uintptr) uintptr
	binGetByName     func(bin uintptr, name string) uintptr
	elementSetState  func(elem uintptr, state int32) int32
	elementGetState  func(elem uintptr, state, pending *int32, timeout uint64) int32
	elementQueryDur  func(elem uintptr, format int32, duration *int64) int32
	elementSeekSimp  func(elem uintptr, format int32, flags int32, pos int64) int32
	objectUnref      func(obj uintptr)
	sampleGetCaps    func(sample uintptr) uintptr
	sampleGetBuffer  func(sample uintptr) uintptr
	miniObjUnref     func(obj uintptr)
	capsGetStructure func(caps uintptr, idx uint32) uintptr
	structGetInt     func(st uintptr, field string, val *int32) int32
	bufferMap        func(buf uintptr, info *gstMapInfo, flags int32) int32
	bufferUnmap      func(buf uintptr, info *gstMapInfo)

	appSinkTryPullPreroll func(sink uintptr, timeout uint64) uintptr
	appSinkTryPullSample  func(sink uintptr, timeout uint64) uintptr

	gObjectSetString func(obj uintptr, prop string, val string, sentinel uintptr)
	gErrorFree       func(gerr uintptr)
}

var (
	gstOnce sync.Once
	gstAPI  gstBindings
)

func loadGStreamer() *gstBindings {
	gstOnce.Do(func() {
		hGst, err := purego.Dlopen("libgstreamer-1.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		hApp, err := purego.Dlopen("libgstapp-1.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		hGObj, err := purego.Dlopen("libgobject-2.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}
		hGLib, err := purego.Dlopen("libglib-2.0.so.0", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return
		}

		var b gstBindings
		purego.RegisterLibFunc(&b.initCheck, hGst, "gst_init_check")
		purego.RegisterLibFunc(&b.parseLaunch, hGst, "gst_parse_launch")
		purego.RegisterLibFunc(&b.binGetByName, hGst, "gst_bin_get_by_name")
		purego.RegisterLibFunc(&b.elementSetState, hGst, "gst_element_set_state")
		purego.RegisterLibFunc(&b.elementGetState, hGst, "gst_element_get_state")
		purego.RegisterLibFunc(&b.elementQueryDur, hGst, "gst_element_query_duration")
		purego.RegisterLibFunc(&b.elementSeekSimp, hGst, "gst_element_seek_simple")
		purego.RegisterLibFunc(&b.objectUnref, hGst, "gst_object_unref")
		purego.RegisterLibFunc(&b.sampleGetCaps, hGst, "gst_sample_get_caps")
		purego.RegisterLibFunc(&b.sampleGetBuffer, hGst, "gst_sample_get_buffer")
		purego.RegisterLibFunc(&b.miniObjUnref, hGst, "gst_mini_object_unref")
		purego.RegisterLibFunc(&b.capsGetStructure, hGst, "gst_caps_get_structure")
		purego.RegisterLibFunc(&b.structGetInt, hGst, "gst_structure_get_int")
		purego.RegisterLibFunc(&b.bufferMap, hGst, "gst_buffer_map")
		purego.RegisterLibFunc(&b.bufferUnmap, hGst, "gst_buffer_unmap")

		purego.RegisterLibFunc(&b.appSinkTryPullPreroll, hApp, "gst_app_sink_try_pull_preroll")
		purego.RegisterLibFunc(&b.appSinkTryPullSample, hApp, "gst_app_sink_try_pull_sample")

		purego.RegisterLibFunc(&b.gObjectSetString, hGObj, "g_object_set")
		purego.RegisterLibFunc(&b.gErrorFree, hGLib, "g_error_free")

		if b.initCheck(0, 0, 0) == 0 {
			return
		}
		b.ready = true
		gstAPI = b
	})
	if !gstAPI.ready {
		return nil
	}
	return &gstAPI
}

func extractLinuxVideoFrameGStreamer(ctx context.Context, in Input, maxEdge int) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	gst := loadGStreamer()
	if gst == nil {
		return nil, ErrPlatformUnsupported
	}

	var uri string
	if in.FilePath != "" {
		u, err := filePathToURI(in.FilePath)
		if err != nil {
			return nil, ErrUnsupported
		}
		uri = u
	} else if in.LoopbackURL != "" {
		// 入口 Extract 已强校验 ValidateLoopbackURL。
		uri = in.LoopbackURL
	} else {
		return nil, ErrUnsupported
	}

	var gerr uintptr
	pipeline := gst.parseLaunch(staticGstPipelineTemplate, &gerr)
	if gerr != 0 {
		gst.gErrorFree(gerr)
	}
	if pipeline == 0 {
		return nil, ErrUnsupported
	}
	defer func() {
		gst.elementSetState(pipeline, gstStateNull)
		gst.objectUnref(pipeline)
	}()

	src := gst.binGetByName(pipeline, "src")
	if src == 0 {
		return nil, ErrUnsupported
	}
	defer gst.objectUnref(src)

	sink := gst.binGetByName(pipeline, "sink")
	if sink == 0 {
		return nil, ErrUnsupported
	}
	defer gst.objectUnref(sink)

	gst.gObjectSetString(src, "uri", uri, 0)

	if ret := gst.elementSetState(pipeline, gstStatePaused); ret == gstStateChangeFailure {
		return nil, ErrUnsupported
	}
	if err := waitGstPreroll(ctx, gst, pipeline, gstPrerollMaxWait); err != nil {
		return nil, err
	}

	var durationNs int64
	var durationSec float64
	if gst.elementQueryDur(pipeline, gstFormatTime, &durationNs) != 0 && durationNs > 0 {
		durationSec = float64(durationNs) / 1e9
	}

	timestamps := SampleTimestampsForMode(durationSec, in.RandomFrame)
	var fallbackImg *image.RGBA

	for idx, sec := range timestamps {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		targetNs := int64(sec * 1e9)
		if gst.elementSeekSimp(pipeline, gstFormatTime, gstSeekFlagFlush|gstSeekFlagKeyUnit, targetNs) != 0 {
			_ = waitGstPreroll(ctx, gst, pipeline, gstPullSampleWait)
		}

		img, ok := pullGstVideoFrame(ctx, gst, sink)
		if !ok && idx == 0 {
			if gst.elementSeekSimp(pipeline, gstFormatTime, gstSeekFlagFlush|gstSeekFlagKeyUnit, 0) != 0 {
				_ = waitGstPreroll(ctx, gst, pipeline, gstPullSampleWait)
			}
			img, ok = pullGstVideoFrame(ctx, gst, sink)
		}
		if !ok {
			continue
		}
		if !IsBlackImage(img) {
			return ResizeAndEncodeJPEG(img, maxEdge, DefaultJPEGQuality)
		}
		if fallbackImg == nil {
			fallbackImg = img
		}
	}

	if fallbackImg != nil {
		return ResizeAndEncodeJPEG(fallbackImg, maxEdge, DefaultJPEGQuality)
	}
	return nil, ErrUnsupported
}

func waitGstPreroll(ctx context.Context, gst *gstBindings, pipeline uintptr, maxWait time.Duration) error {
	deadline := time.Now().Add(maxWait)
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		var state, pending int32
		ret := gst.elementGetState(pipeline, &state, &pending, uint64(gstPrerollPollSlice.Nanoseconds()))
		switch ret {
		case gstStateChangeSuccess, gstStateChangeNoPreroll:
			return nil
		case gstStateChangeFailure:
			return ErrUnsupported
		case gstStateChangeAsync:
			if time.Now().After(deadline) {
				return context.DeadlineExceeded
			}
		default:
			return ErrUnsupported
		}
	}
}

func pullGstVideoFrame(ctx context.Context, gst *gstBindings, sink uintptr) (*image.RGBA, bool) {
	if ctx.Err() != nil {
		return nil, false
	}
	timeoutNs := uint64(gstPullSampleWait.Nanoseconds())
	sample := gst.appSinkTryPullPreroll(sink, timeoutNs)
	if sample == 0 {
		sample = gst.appSinkTryPullSample(sink, uint64((500 * time.Millisecond).Nanoseconds()))
	}
	if sample == 0 {
		return nil, false
	}
	defer gst.miniObjUnref(sample)

	caps := gst.sampleGetCaps(sample)
	if caps == 0 {
		return nil, false
	}
	st := gst.capsGetStructure(caps, 0)
	if st == 0 {
		return nil, false
	}
	var w, h int32
	if gst.structGetInt(st, "width", &w) == 0 || gst.structGetInt(st, "height", &h) == 0 {
		return nil, false
	}
	if w <= 0 || h <= 0 || int(w) > maxNativeBitmapEdge || int(h) > maxNativeBitmapEdge {
		return nil, false
	}

	buf := gst.sampleGetBuffer(sample)
	if buf == 0 {
		return nil, false
	}
	var info gstMapInfo
	if gst.bufferMap(buf, &info, gstMapRead) == 0 || info.data == nil || info.size == 0 {
		return nil, false
	}
	defer gst.bufferUnmap(buf, &info)

	raw := unsafe.Slice(info.data, int(info.size))
	if int(h) <= 0 || int(info.size)%int(h) != 0 {
		return nil, false
	}
	stride := int(info.size) / int(h)
	if stride < int(w)*3 {
		return nil, false
	}
	img, err := rgb24StridedToRGBA(raw, int(w), int(h), stride)
	if err != nil {
		return nil, false
	}
	return img, true
}
