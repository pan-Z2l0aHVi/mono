// cspell:ignore NSEC IWQL
#import <AVFoundation/AVFoundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <PDFKit/PDFKit.h>
#import <QuickLookThumbnailing/QuickLookThumbnailing.h>
#import <pthread.h>
#import <stdlib.h>
#import <string.h>

// 状态机编码：与 native_thumb_darwin.go 保持一致。
// 0 = 成功, 1 = 不支持/无画面 (ErrUnsupportedThumbnail), 2 = 已取消, 3 = 其他错误
enum {
    IW_THUMB_OK = 0,
    IW_THUMB_UNSUPPORTED = 1,
    IW_THUMB_CANCELED = 2,
    IW_THUMB_ERROR = 3,
};

typedef struct {
    pthread_mutex_t mu;
    pthread_cond_t cond;
    int refcount;
    int done;
    int canceled;
    int status;
    unsigned char *jpegData;
    size_t jpegLen;
    AVURLAsset *asset;
    AVAssetImageGenerator *generator;
} IWThumbTask;

static IWThumbTask *iw_task_create(void) {
    IWThumbTask *t = (IWThumbTask *)calloc(1, sizeof(IWThumbTask));
    if (!t) return NULL;
    pthread_mutex_init(&t->mu, NULL);
    pthread_cond_init(&t->cond, NULL);
    t->refcount = 1;
    t->status = IW_THUMB_UNSUPPORTED;
    return t;
}

static void iw_task_retain_locked(IWThumbTask *t) {
    t->refcount++;
}

static void iw_task_release(IWThumbTask *t) {
    if (!t) return;
    pthread_mutex_lock(&t->mu);
    t->refcount--;
    int shouldDestroy = (t->refcount == 0);
    AVURLAsset *asset = NULL;
    AVAssetImageGenerator *gen = NULL;
    if (shouldDestroy) {
        asset = t->asset;
        gen = t->generator;
        t->asset = NULL;
        t->generator = NULL;
    }
    pthread_mutex_unlock(&t->mu);

    if (shouldDestroy) {
        @autoreleasepool {
            [gen release];
            [asset release];
        }
        if (t->jpegData) {
            free(t->jpegData);
            t->jpegData = NULL;
        }
        pthread_cond_destroy(&t->cond);
        pthread_mutex_destroy(&t->mu);
        free(t);
    }
}

static void iw_task_finish(IWThumbTask *t, int status, unsigned char *data, size_t len) {
    pthread_mutex_lock(&t->mu);
    if (!t->done) {
        t->done = 1;
        t->status = t->canceled ? IW_THUMB_CANCELED : status;
        if (t->status == IW_THUMB_OK && data && len > 0) {
            t->jpegData = data;
            t->jpegLen = len;
            data = NULL;
        }
        pthread_cond_broadcast(&t->cond);
    }
    pthread_mutex_unlock(&t->mu);
    if (data) {
        free(data);
    }
}

// 16x16 降采样估算平均亮度，<= 16 判定为纯黑帧。
static int iw_cgimage_is_black(CGImageRef img) {
    if (!img) return 1;
    const size_t sampleEdge = 16;
    unsigned char buf[16 * 16 * 4];
    memset(buf, 0, sizeof(buf));
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    if (!cs) return 0;
    CGContextRef ctx = CGBitmapContextCreate(
        buf, sampleEdge, sampleEdge, 8, sampleEdge * 4, cs,
        kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big
    );
    CGColorSpaceRelease(cs);
    if (!ctx) return 0;
    CGContextSetInterpolationQuality(ctx, kCGInterpolationLow);
    CGContextDrawImage(ctx, CGRectMake(0, 0, sampleEdge, sampleEdge), img);
    CGContextRelease(ctx);

    double sum = 0.0;
    const size_t pixels = sampleEdge * sampleEdge;
    for (size_t i = 0; i < pixels; i++) {
        double r = (double)buf[i * 4 + 0];
        double g = (double)buf[i * 4 + 1];
        double b = (double)buf[i * 4 + 2];
        sum += 0.299 * r + 0.587 * g + 0.114 * b;
    }
    return (sum / (double)pixels) <= 16.0 ? 1 : 0;
}

static int iw_encode_cgimage_jpeg(CGImageRef img, double quality, unsigned char **outData, size_t *outLen) {
    if (!img) return 0;
    CFMutableDataRef mutableData = CFDataCreateMutable(kCFAllocatorDefault, 0);
    if (!mutableData) return 0;

    CGImageDestinationRef dest = CGImageDestinationCreateWithData(mutableData, CFSTR("public.jpeg"), 1, NULL);
    if (!dest) {
        CFRelease(mutableData);
        return 0;
    }
    NSDictionary *props = @{
        (NSString *)kCGImageDestinationLossyCompressionQuality: @(quality),
    };
    CGImageDestinationAddImage(dest, img, (CFDictionaryRef)props);
    bool finalized = CGImageDestinationFinalize(dest);
    CFRelease(dest);
    if (!finalized) {
        CFRelease(mutableData);
        return 0;
    }
    CFIndex len = CFDataGetLength(mutableData);
    if (len <= 0) {
        CFRelease(mutableData);
        return 0;
    }
    unsigned char *copy = (unsigned char *)malloc((size_t)len);
    if (!copy) {
        CFRelease(mutableData);
        return 0;
    }
    memcpy(copy, CFDataGetBytePtr(mutableData), (size_t)len);
    CFRelease(mutableData);
    *outData = copy;
    *outLen = (size_t)len;
    return 1;
}

// 启动两阶段异步视频抽帧：
// 阶段 1: AVAsynchronousKeyValueLoading 加载 tracks 与 duration
// 阶段 2: AVAssetImageGenerator generateCGImagesAsynchronouslyForTimes
void *iw_start_video_thumb(const char *pathOrURL, int isURL, int maxEdge, double quality, int randomFrame, double randRatio) {
    @autoreleasepool {
        if (!pathOrURL || maxEdge <= 0) return NULL;
        IWThumbTask *task = iw_task_create();
        if (!task) return NULL;

        NSString *nsPath = [NSString stringWithUTF8String:pathOrURL];
        if (!nsPath) {
            iw_task_finish(task, IW_THUMB_UNSUPPORTED, NULL, 0);
            return task;
        }
        NSURL *url = isURL ? [NSURL URLWithString:nsPath] : [NSURL fileURLWithPath:nsPath];
        if (!url) {
            iw_task_finish(task, IW_THUMB_UNSUPPORTED, NULL, 0);
            return task;
        }
        AVURLAsset *asset = [[AVURLAsset alloc] initWithURL:url options:@{
            AVURLAssetPreferPreciseDurationAndTimingKey: @NO,
            AVURLAssetReferenceRestrictionsKey: @(AVAssetReferenceRestrictionForbidAll),
        }];
        if (!asset) {
            iw_task_finish(task, IW_THUMB_UNSUPPORTED, NULL, 0);
            return task;
        }

        pthread_mutex_lock(&task->mu);
        task->asset = asset; // 转移所有权给 task
        iw_task_retain_locked(task); // 阶段 1 回调持有 1 份引用
        pthread_mutex_unlock(&task->mu);

        // 阶段 1a：使用 macOS 12.0+ 异步 API 加载视频轨，避免 deprecated 的同步 tracksWithMediaType:。
        [asset loadTracksWithMediaType:AVMediaTypeVideo
                     completionHandler:^(NSArray<AVAssetTrack *> *videoTracks, NSError *tracksErr) {
            @autoreleasepool {
                pthread_mutex_lock(&task->mu);
                int canceled = task->canceled;
                pthread_mutex_unlock(&task->mu);
                if (canceled) {
                    iw_task_finish(task, IW_THUMB_CANCELED, NULL, 0);
                    iw_task_release(task);
                    return;
                }

                if (tracksErr != nil || !videoTracks || videoTracks.count == 0) {
                    iw_task_finish(task, IW_THUMB_UNSUPPORTED, NULL, 0);
                    iw_task_release(task);
                    return;
                }

                // 阶段 1a -> 阶段 1b 交接：在锁内复检 canceled 并为 duration 回调新增独立 1 份 task 引用；
                // 外层保留自身引用与局部 asset 引用，防止 duration 回调极快结束导致后续复检 Use-After-Free。
                pthread_mutex_lock(&task->mu);
                if (task->canceled) {
                    pthread_mutex_unlock(&task->mu);
                    iw_task_finish(task, IW_THUMB_CANCELED, NULL, 0);
                    iw_task_release(task);
                    return;
                }
                iw_task_retain_locked(task);
                AVURLAsset *retainedAsset = [asset retain];
                pthread_mutex_unlock(&task->mu);

                [retainedAsset loadValuesAsynchronouslyForKeys:@[@"duration"] completionHandler:^{
                    @autoreleasepool {
                        pthread_mutex_lock(&task->mu);
                        int durCanceled = task->canceled;
                        pthread_mutex_unlock(&task->mu);
                        if (durCanceled) {
                            iw_task_finish(task, IW_THUMB_CANCELED, NULL, 0);
                            iw_task_release(task);
                            return;
                        }

                NSMutableArray<NSValue *> *times = [NSMutableArray arrayWithCapacity:3];
                NSError *durErr = nil;
                AVKeyValueStatus durStatus = [asset statusOfValueForKey:@"duration" error:&durErr];
                CMTime duration = (durStatus == AVKeyValueStatusLoaded) ? asset.duration : kCMTimeInvalid;
                double sec = CMTIME_IS_NUMERIC(duration) ? CMTimeGetSeconds(duration) : 0.0;
                double clampedRatio = (randRatio != randRatio || randRatio < 0.0) ? 0.0 : (randRatio >= 1.0 ? 0.999999 : randRatio);
                if (randomFrame) {
                    double primary = 0.0;
                    double fallback = 0.0;
                    if (sec > 0.0) {
                        double low = sec * 0.10;
                        double high = sec * 0.85;
                        primary = low + clampedRatio * (high - low);
                        double mid = sec * 0.475;
                        double shift = sec * 0.30;
                        if (primary < mid) {
                            fallback = primary + shift;
                            if (fallback > high) fallback = high;
                        } else {
                            fallback = primary - shift;
                            if (fallback < low) fallback = low;
                        }
                    } else {
                        primary = 0.5 + clampedRatio * 2.5;
                        if (primary < 1.75) {
                            fallback = primary + 1.0;
                            if (fallback > 3.0) fallback = 3.0;
                        } else {
                            fallback = primary - 1.0;
                            if (fallback < 0.5) fallback = 0.5;
                        }
                    }
                    [times addObject:[NSValue valueWithCMTime:CMTimeMakeWithSeconds(primary, 600)]];
                    if (fallback != primary) {
                        [times addObject:[NSValue valueWithCMTime:CMTimeMakeWithSeconds(fallback, 600)]];
                    }
                } else if (sec > 0.0) {
                    double primary = sec * 0.1;
                    if (primary > 1.0) primary = 1.0;
                    [times addObject:[NSValue valueWithCMTime:CMTimeMakeWithSeconds(primary, 600)]];
                    double fallback = (sec >= 4.0) ? (sec * 0.25) : 0.0;
                    if (fallback > 3.0) fallback = 3.0;
                    if (fallback != primary) {
                        [times addObject:[NSValue valueWithCMTime:CMTimeMakeWithSeconds(fallback, 600)]];
                    }
                }
                if (times.count == 0) {
                    [times addObject:[NSValue valueWithCMTime:kCMTimeZero]];
                }

                AVAssetImageGenerator *gen = [[AVAssetImageGenerator alloc] initWithAsset:asset];
                gen.appliesPreferredTrackTransform = YES;
                gen.maximumSize = CGSizeMake((CGFloat)maxEdge, (CGFloat)maxEdge);
                gen.requestedTimeToleranceBefore = CMTimeMake(1, 2);
                gen.requestedTimeToleranceAfter = CMTimeMake(1, 2);

                // 阶段 1 -> 阶段 2 交接临界区：锁内复检 canceled 并登记 generator，避免漏取消。
                pthread_mutex_lock(&task->mu);
                if (task->canceled) {
                    pthread_mutex_unlock(&task->mu);
                    [gen release];
                    iw_task_finish(task, IW_THUMB_CANCELED, NULL, 0);
                    iw_task_release(task);
                    return;
                }
                task->generator = gen; // 转移所有权给 task
                iw_task_retain_locked(task); // 阶段 2 回调持有 1 份引用
                pthread_mutex_unlock(&task->mu);

                __block NSUInteger remaining = times.count;
                __block unsigned char *fallbackJpeg = NULL;
                __block size_t fallbackLen = 0;
                __block int settledGen = 0;

                [gen generateCGImagesAsynchronouslyForTimes:times
                                          completionHandler:^(CMTime requestedTime,
                                                              CGImageRef cgImage,
                                                              CMTime actualTime,
                                                              AVAssetImageGeneratorResult result,
                                                              NSError *error) {
                    @autoreleasepool {
                        (void)requestedTime;
                        (void)actualTime;
                        (void)error;
                        if (settledGen) {
                            return;
                        }
                        if (remaining > 0) remaining--;

                        if (result == AVAssetImageGeneratorCancelled) {
                            settledGen = 1;
                            if (fallbackJpeg) {
                                free(fallbackJpeg);
                                fallbackJpeg = NULL;
                            }
                            iw_task_finish(task, IW_THUMB_CANCELED, NULL, 0);
                            iw_task_release(task);
                            return;
                        }

                        if (result == AVAssetImageGeneratorSucceeded && cgImage != NULL) {
                            int isBlack = iw_cgimage_is_black(cgImage);
                            unsigned char *encoded = NULL;
                            size_t encodedLen = 0;
                            if (iw_encode_cgimage_jpeg(cgImage, quality, &encoded, &encodedLen)) {
                                if (!isBlack || remaining == 0) {
                                    settledGen = 1;
                                    if (fallbackJpeg) {
                                        free(fallbackJpeg);
                                        fallbackJpeg = NULL;
                                    }
                                    // 非最后一个点就拿到非黑帧时取消后续候选点。
                                    if (remaining > 0) {
                                        [gen cancelAllCGImageGeneration];
                                    }
                                    iw_task_finish(task, IW_THUMB_OK, encoded, encodedLen);
                                    iw_task_release(task);
                                    return;
                                }
                                // 首帧偏黑，暂存为兜底并等待下一候选点。
                                if (!fallbackJpeg) {
                                    fallbackJpeg = encoded;
                                    fallbackLen = encodedLen;
                                } else {
                                    free(encoded);
                                }
                            }
                        }

                        if (remaining == 0) {
                            settledGen = 1;
                            if (fallbackJpeg && fallbackLen > 0) {
                                unsigned char *out = fallbackJpeg;
                                size_t outLen = fallbackLen;
                                fallbackJpeg = NULL;
                                fallbackLen = 0;
                                iw_task_finish(task, IW_THUMB_OK, out, outLen);
                            } else {
                                iw_task_finish(task, IW_THUMB_UNSUPPORTED, NULL, 0);
                            }
                            iw_task_release(task);
                        }
                    }
                }];

                        // 释放阶段 1b 回调持有的引用。
                        iw_task_release(task);
                    }
                }];

                // 封闭 cancelLoading TOCTOU 窗口：若解锁与发起 duration 加载之间已被取消，补调 cancelLoading。
                pthread_mutex_lock(&task->mu);
                int postCanceled = task->canceled;
                pthread_mutex_unlock(&task->mu);
                if (postCanceled) {
                    [retainedAsset cancelLoading];
                }
                [retainedAsset release];

                // 释放阶段 1a 回调持有的引用。
                iw_task_release(task);
            }
        }];

        return task;
    }
}

// 取消在途任务：严格先锁内标记并取强引用、解锁后再调 Objective-C 取消方法，杜绝重入死锁与 UAF。
void iw_cancel_video_thumb(void *handle) {
    if (!handle) return;
    IWThumbTask *task = (IWThumbTask *)handle;
    AVURLAsset *asset = nil;
    AVAssetImageGenerator *gen = nil;

    pthread_mutex_lock(&task->mu);
    task->canceled = 1;
    if (!task->done) {
        asset = [task->asset retain];
        gen = [task->generator retain];
    }
    pthread_mutex_unlock(&task->mu);

    @autoreleasepool {
        if (gen) {
            [gen cancelAllCGImageGeneration];
            [gen release];
        }
        if (asset) {
            [asset cancelLoading];
            [asset release];
        }
    }
}

// 阻塞等待异步任务完成并拷贝结果；调用完成后由 iw_free_video_thumb 释放 task 引用。
int iw_wait_video_thumb(void *handle, unsigned char **outData, size_t *outLen) {
    if (!handle) return IW_THUMB_ERROR;
    IWThumbTask *task = (IWThumbTask *)handle;
    pthread_mutex_lock(&task->mu);
    while (!task->done) {
        pthread_cond_wait(&task->cond, &task->mu);
    }
    int status = task->status;
    if (status == IW_THUMB_OK && task->jpegData && task->jpegLen > 0) {
        *outData = task->jpegData;
        *outLen = task->jpegLen;
        task->jpegData = NULL;
        task->jpegLen = 0;
    }
    pthread_mutex_unlock(&task->mu);
    return status;
}

void iw_free_video_thumb(void *handle) {
    iw_task_release((IWThumbTask *)handle);
}

static CGImageSourceRef iw_create_artwork_image_source(NSURL *url, CFDictionaryRef sourceOpts) {
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:nil];
    if (!asset) return NULL;
    NSArray<AVMetadataItem *> *artworks = [AVMetadataItem metadataItemsFromArray:[asset commonMetadata]
                                                                         withKey:AVMetadataCommonKeyArtwork
                                                                        keySpace:AVMetadataKeySpaceCommon];
    for (AVMetadataItem *item in artworks) {
        NSData *data = [item dataValue];
        if (!data || [data length] == 0) continue;
        CGImageSourceRef src = CGImageSourceCreateWithData((CFDataRef)data, sourceOpts);
        if (src) return src;
    }
    return NULL;
}

// ImageIO 本地图片缩略图兜底（HEIC / AVIF / RAW / 动画 WebP 首帧等）及音频内嵌封面提取，显式禁用系统位图缓存。
int iw_extract_image_thumb(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    @autoreleasepool {
        if (!path || maxEdge <= 0) return IW_THUMB_UNSUPPORTED;
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath) return IW_THUMB_UNSUPPORTED;
        NSURL *url = [NSURL fileURLWithPath:nsPath];
        NSDictionary *sourceOpts = @{
            (NSString *)kCGImageSourceShouldCache: @NO,
            (NSString *)kCGImageSourceShouldCacheImmediately: @NO,
        };
        CGImageSourceRef source = CGImageSourceCreateWithURL((CFURLRef)url, (CFDictionaryRef)sourceOpts);
        if (!source) {
            source = iw_create_artwork_image_source(url, (CFDictionaryRef)sourceOpts);
        }
        if (!source) return IW_THUMB_UNSUPPORTED;

        NSDictionary *thumbOpts = @{
            (NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
            (NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
            (NSString *)kCGImageSourceThumbnailMaxPixelSize: @(maxEdge),
            (NSString *)kCGImageSourceShouldCache: @NO,
            (NSString *)kCGImageSourceShouldCacheImmediately: @NO,
        };
        CGImageRef img = CGImageSourceCreateThumbnailAtIndex(source, 0, (CFDictionaryRef)thumbOpts);
        CFRelease(source);
        if (!img) return IW_THUMB_UNSUPPORTED;

        int ok = iw_encode_cgimage_jpeg(img, quality, outData, outLen);
        CGImageRelease(img);
        return ok ? IW_THUMB_OK : IW_THUMB_UNSUPPORTED;
    }
}

int iw_extract_image_thumb_data(const unsigned char *data, size_t dataLen, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    @autoreleasepool {
        if (!data || dataLen == 0 || maxEdge <= 0) return IW_THUMB_UNSUPPORTED;
        NSData *nsData = [NSData dataWithBytesNoCopy:(void *)data length:dataLen freeWhenDone:NO];
        if (!nsData) return IW_THUMB_UNSUPPORTED;
        NSDictionary *sourceOpts = @{
            (NSString *)kCGImageSourceShouldCache: @NO,
            (NSString *)kCGImageSourceShouldCacheImmediately: @NO,
        };
        CGImageSourceRef source = CGImageSourceCreateWithData((CFDataRef)nsData, (CFDictionaryRef)sourceOpts);
        if (!source) return IW_THUMB_UNSUPPORTED;

        NSDictionary *thumbOpts = @{
            (NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
            (NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
            (NSString *)kCGImageSourceThumbnailMaxPixelSize: @(maxEdge),
            (NSString *)kCGImageSourceShouldCache: @NO,
            (NSString *)kCGImageSourceShouldCacheImmediately: @NO,
        };
        CGImageRef img = CGImageSourceCreateThumbnailAtIndex(source, 0, (CFDictionaryRef)thumbOpts);
        CFRelease(source);
        if (!img) return IW_THUMB_UNSUPPORTED;

        int ok = iw_encode_cgimage_jpeg(img, quality, outData, outLen);
        CGImageRelease(img);
        return ok ? IW_THUMB_OK : IW_THUMB_UNSUPPORTED;
    }
}

static int iw_render_pdf_doc_page0(PDFDocument *doc, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    if (!doc || [doc pageCount] == 0) return IW_THUMB_UNSUPPORTED;
    PDFPage *page = [doc pageAtIndex:0];
    if (!page) return IW_THUMB_UNSUPPORTED;

    CGRect bounds = [page boundsForBox:kPDFDisplayBoxCropBox];
    if (bounds.size.width <= 0 || bounds.size.height <= 0) {
        bounds = [page boundsForBox:kPDFDisplayBoxMediaBox];
    }
    if (bounds.size.width <= 0 || bounds.size.height <= 0) return IW_THUMB_UNSUPPORTED;

    CGFloat scale = (CGFloat)maxEdge / MAX(bounds.size.width, bounds.size.height);
    if (scale > 2.0) scale = 2.0;
    size_t dstW = (size_t)MAX(1.0, round(bounds.size.width * scale));
    size_t dstH = (size_t)MAX(1.0, round(bounds.size.height * scale));

    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    if (!cs) return IW_THUMB_UNSUPPORTED;
    CGContextRef ctx = CGBitmapContextCreate(
        NULL, dstW, dstH, 8, dstW * 4, cs,
        kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big
    );
    CGColorSpaceRelease(cs);
    if (!ctx) return IW_THUMB_UNSUPPORTED;

    CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0);
    CGContextFillRect(ctx, CGRectMake(0, 0, dstW, dstH));
    CGContextScaleCTM(ctx, (CGFloat)dstW / bounds.size.width, (CGFloat)dstH / bounds.size.height);
    CGContextTranslateCTM(ctx, -bounds.origin.x, -bounds.origin.y);
    [page drawWithBox:kPDFDisplayBoxCropBox toContext:ctx];

    CGImageRef cgImg = CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
    if (!cgImg) return IW_THUMB_UNSUPPORTED;

    int ok = iw_encode_cgimage_jpeg(cgImg, quality, outData, outLen);
    CGImageRelease(cgImg);
    return ok ? IW_THUMB_OK : IW_THUMB_UNSUPPORTED;
}

int iw_extract_pdf_thumb_file(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    @autoreleasepool {
        if (!path || maxEdge <= 0) return IW_THUMB_UNSUPPORTED;
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath) return IW_THUMB_UNSUPPORTED;
        NSURL *url = [NSURL fileURLWithPath:nsPath];
        PDFDocument *doc = [[[PDFDocument alloc] initWithURL:url] autorelease];
        return iw_render_pdf_doc_page0(doc, maxEdge, quality, outData, outLen);
    }
}

int iw_extract_pdf_thumb_data(const unsigned char *data, size_t dataLen, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    @autoreleasepool {
        if (!data || dataLen == 0 || maxEdge <= 0) return IW_THUMB_UNSUPPORTED;
        NSData *nsData = [NSData dataWithBytesNoCopy:(void *)data length:dataLen freeWhenDone:NO];
        if (!nsData) return IW_THUMB_UNSUPPORTED;
        PDFDocument *doc = [[[PDFDocument alloc] initWithData:nsData] autorelease];
        return iw_render_pdf_doc_page0(doc, maxEdge, quality, outData, outLen);
    }
}

typedef struct {
    pthread_mutex_t mu;
    dispatch_semaphore_t sem;
    int refcount;
    int timedOut;
    CGImageRef image;
} IWQLThumbState;

static IWQLThumbState *iw_ql_state_create(void) {
    IWQLThumbState *st = (IWQLThumbState *)calloc(1, sizeof(IWQLThumbState));
    if (!st) return NULL;
    pthread_mutex_init(&st->mu, NULL);
    st->sem = dispatch_semaphore_create(0);
    st->refcount = 2; // 1 for caller, 1 for QuickLook completion handler
    return st;
}

static void iw_ql_state_release(IWQLThumbState *st) {
    if (!st) return;
    pthread_mutex_lock(&st->mu);
    int left = --st->refcount;
    pthread_mutex_unlock(&st->mu);
    if (left == 0) {
        if (st->image) {
            CGImageRelease(st->image);
            st->image = NULL;
        }
        if (st->sem) {
            dispatch_release(st->sem);
            st->sem = NULL;
        }
        pthread_mutex_destroy(&st->mu);
        free(st);
    }
}

int iw_extract_ql_thumb_file(const char *path, int maxEdge, double quality, unsigned char **outData, size_t *outLen) {
    @autoreleasepool {
        if (!path || maxEdge <= 0) return IW_THUMB_UNSUPPORTED;
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath) return IW_THUMB_UNSUPPORTED;
        NSURL *url = [NSURL fileURLWithPath:nsPath];

        QLThumbnailGenerationRequest *req = [[[QLThumbnailGenerationRequest alloc]
            initWithFileAtURL:url
                         size:CGSizeMake((CGFloat)maxEdge, (CGFloat)maxEdge)
                        scale:1.0
          representationTypes:QLThumbnailGenerationRequestRepresentationTypeThumbnail] autorelease];
        if (!req) return IW_THUMB_UNSUPPORTED;

        IWQLThumbState *st = iw_ql_state_create();
        if (!st) return IW_THUMB_UNSUPPORTED;

        [[QLThumbnailGenerator sharedGenerator] generateBestRepresentationForRequest:req
                                                                   completionHandler:^(QLThumbnailRepresentation * _Nullable rep, NSError * _Nullable err) {
            (void)err;
            pthread_mutex_lock(&st->mu);
            if (!st->timedOut && rep && rep.CGImage) {
                st->image = CGImageRetain(rep.CGImage);
            }
            pthread_mutex_unlock(&st->mu);
            dispatch_semaphore_signal(st->sem);
            iw_ql_state_release(st);
        }];

        dispatch_time_t timeout = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC));
        if (dispatch_semaphore_wait(st->sem, timeout) != 0) {
            pthread_mutex_lock(&st->mu);
            st->timedOut = 1;
            CGImageRef lateImg = st->image;
            st->image = NULL;
            pthread_mutex_unlock(&st->mu);
            if (lateImg) {
                CGImageRelease(lateImg);
            }
            [[QLThumbnailGenerator sharedGenerator] cancelRequest:req];
            iw_ql_state_release(st);
            return IW_THUMB_UNSUPPORTED;
        }

        pthread_mutex_lock(&st->mu);
        CGImageRef resultImg = st->image;
        st->image = NULL;
        pthread_mutex_unlock(&st->mu);
        iw_ql_state_release(st);

        if (!resultImg) return IW_THUMB_UNSUPPORTED;
        int ok = iw_encode_cgimage_jpeg(resultImg, quality, outData, outLen);
        CGImageRelease(resultImg);
        return ok ? IW_THUMB_OK : IW_THUMB_UNSUPPORTED;
    }
}
