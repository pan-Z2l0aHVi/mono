package core

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// fileFingerprint 是 storage 层快照类型在 core 内的惯用名。
type fileFingerprint = storage.FingerprintState

func fingerprintInfo(path string, info os.FileInfo) fileFingerprint {
	identity, changed := fileIdentity(path, info)
	return fileFingerprint{Size: info.Size(), Modified: info.ModTime().UnixNano(), Identity: identity, Changed: changed}
}
func sameFileState(a, b fileFingerprint) bool {
	return a.Size == b.Size && a.Modified == b.Modified && a.Identity == b.Identity && a.Changed == b.Changed
}

func withHash(state fileFingerprint, hash string) fileFingerprint {
	state.Hash = hash
	return state
}

// 哈希读缓冲池：128KB 在 read() 系统调用次数与常驻内存之间取平衡。
// 恢复扫描（≤ 4 worker）与回填（4~8 worker，按 GOMAXPROCS 缩放）可并发，全池峰值约 12 × 128KB ≈ 1.5MB。
const defaultBackfillStopTimeout = 2 * time.Second

func waitDoneWithTimeout(done <-chan struct{}, timeout time.Duration, label string) {
	if done == nil {
		return
	}
	if timeout <= 0 {
		timeout = defaultBackfillStopTimeout
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
		log.Printf("interweave: %s timed out after %s; proceeding with exit", label, timeout)
	}
}

var hashBufs = sync.Pool{New: func() any { b := make([]byte, 128*1024); return &b }}

var errCloudPlaceholder = errors.New("cloud placeholder file")

func hashFile(ctx context.Context, path string) (string, error) {
	return hashFileWithInfo(ctx, path, nil)
}

func hashFileWithInfo(ctx context.Context, path string, info fs.FileInfo) (string, error) {
	if info == nil {
		if st, err := os.Stat(path); err == nil {
			info = st
		}
	}
	if info != nil && IsCloudPlaceholder(info) {
		return "", errCloudPlaceholder
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	bufPtr := hashBufs.Get().(*[]byte)
	defer hashBufs.Put(bufPtr)
	buf := *bufPtr
	for {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		n, e := f.Read(buf)
		if n > 0 {
			_, _ = h.Write(buf[:n])
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return "", e
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// FingerprintRecorder 拥有 source_fingerprints 的全部写入时机：
// 同步快照便宜的文件属性，再把内容哈希交给后台，不占用调用方的关键路径。
// 触发条件（纳入、手动刷新、可用性恢复）仍由各产品入口决定，机制只在这里有一份。
type pendingHashJob struct {
	sourceID string
	location string
	state    fileFingerprint
}

type FingerprintRecorder struct {
	db          *storage.DB
	store       storage.FingerprintStore
	mu          sync.Mutex
	running     bool
	stopped     bool
	jobs        map[string]pendingHashJob
	cancel      context.CancelFunc
	done        chan struct{}
	stopTimeout time.Duration
}

func newFingerprintRecorder(db *storage.DB) *FingerprintRecorder {
	return &FingerprintRecorder{
		db:   db,
		jobs: make(map[string]pendingHashJob),
	}
}

// Record 为仍可服务的文件快照属性并调度哈希；不可服务（含权限/I/O 错误）时不记录。
func (r *FingerprintRecorder) Record(sourceID, location string) {
	info, err := os.Stat(location)
	if ClassifyFileStat(err, info) != FileServable {
		return
	}
	state := fingerprintInfo(location, info)
	ctx := context.Background()
	err = r.db.WithTx(ctx, func(tx *sql.Tx) error {
		return r.store.Upsert(ctx, tx, sourceID, location, state)
	})
	if err != nil {
		log.Printf("interweave: fingerprint attributes: %v", err)
		return
	}
	if IsCloudPlaceholder(info) {
		return
	}
	r.enqueueHash(pendingHashJob{sourceID: sourceID, location: location, state: state})
}

func (r *FingerprintRecorder) enqueueHash(job pendingHashJob) {
	r.mu.Lock()
	if r.stopped {
		r.mu.Unlock()
		return
	}
	r.jobs[job.sourceID] = job
	if !r.running {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		r.running = true
		r.cancel = cancel
		r.done = done
		go r.runHashJobs(ctx, done)
	}
	r.mu.Unlock()
}

func (r *FingerprintRecorder) runHashJobs(ctx context.Context, done chan struct{}) {
	defer close(done)
	for {
		r.mu.Lock()
		if r.stopped || ctx.Err() != nil || len(r.jobs) == 0 {
			r.running = false
			cancel := r.cancel
			r.cancel = nil
			r.mu.Unlock()
			if cancel != nil {
				cancel()
			}
			return
		}
		var job pendingHashJob
		for k, v := range r.jobs {
			job = v
			delete(r.jobs, k)
			break
		}
		r.mu.Unlock()
		r.hashIfStillCurrent(ctx, job.sourceID, job.location, job.state)
	}
}

// Stop 取消在途单文件哈希、丢弃待执行任务，并最多等待 stopTimeout（默认 2s）；
// 超时后记录日志并返回（不保证卡在内核态读盘的后台协程已退出），调用方在超时路径上需容忍迟到的关闭态 DB 错误（幂等）。
func (r *FingerprintRecorder) Stop() {
	r.mu.Lock()
	if r.stopped {
		done := r.done
		timeout := r.stopTimeout
		r.mu.Unlock()
		waitDoneWithTimeout(done, timeout, "fingerprint recorder stop")
		return
	}
	r.stopped = true
	clear(r.jobs)
	cancel := r.cancel
	done := r.done
	timeout := r.stopTimeout
	r.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	waitDoneWithTimeout(done, timeout, "fingerprint recorder stop")
}

// hashIfStillCurrent 只在记录仍对应 state 且尚无 hash 时计算并写入；
// 读完文件后属性变化则放弃，下一次 Record 会针对新属性重来。
func (r *FingerprintRecorder) hashIfStillCurrent(ctx context.Context, sourceID, location string, state fileFingerprint) {
	current, ok, err := r.store.HashIfStateMatches(ctx, r.db.SqlDB(), sourceID, location, state)
	if err != nil || !ok || current != "" {
		return
	}
	hash, err := hashFile(ctx, location)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("interweave: fingerprint hash %s: %v", location, err)
		}
		return
	}
	after, err := os.Stat(location)
	if ClassifyFileStat(err, after) != FileServable || !sameFileState(state, fingerprintInfo(location, after)) {
		return
	}
	err = r.db.WithTx(ctx, func(tx *sql.Tx) error {
		return r.store.UpdateHashIfStateMatches(ctx, tx, sourceID, location, state, hash)
	})
	if err != nil && ctx.Err() == nil && !errors.Is(err, sql.ErrConnDone) {
		log.Printf("interweave: fingerprint hash: %v", err)
	}
}

// backfillBatchSize 是回填写回的攒批阈值：主控协程每攒满一批或收尾时，
// 通过单次事务批量写回，替代逐条 WithTx。
const backfillBatchSize = 32

// backfillCandidate 是一条待 worker 并行 stat + 预过滤 + 哈希的候选文件 Source。
type backfillCandidate struct {
	sourceID        string
	location        string
	hadRecord       bool
	old             storage.FingerprintRecord
	skipIfUnchanged bool
}

// backfillTask 是一条已通过 stat 的回填任务。
type backfillTask struct {
	sourceID  string
	location  string
	state     fileFingerprint
	hadRecord bool
	old       storage.FingerprintRecord
}

// backfillResult 是 worker 的回填产出：哈希成功带 hash；哈希失败（读错误或
// TOCTOU 失配）时 attrsOnly 为真，只回写预过滤 stat 的属性快照——与旧行为对齐，
// Record 即使哈希不成也会落属性，identity 匹配不能因为读失败而丢失。
type backfillResult struct {
	task      backfillTask
	hash      string
	attrsOnly bool
}

// Backfill 为库内已可用的文件 Source 补齐指纹，由装配层在启动时调度。
// 先用 7 列全量只读查询做预过滤：位置未变、属性一致且已有 hash 的文件直接跳过，
// 冷启动未变更时只有一次只读查询、零写事务；需要哈希的文件按有界并发（4~8 worker）计算，
// 主控协程攒满一批经单次事务条件 CAS 写回，
// 滞留批次不会覆盖前台 RefreshSource / Watcher 并发写入的新指纹。
// 哈希失败（读错误或 TOCTOU 失配）的文件仍回写属性快照（hash 留空），
// 与旧行为一致：identity 匹配不依赖 hash 成功。
// 返回前等待全部 worker 排空，确保关闭路径上没有哈希读到一半的 worker 跨过关库点。
func (r *FingerprintRecorder) Backfill(ctx context.Context) {
	sources, err := (storage.SourceStore{}).ListFileSources(ctx, r.db.SqlDB())
	if err != nil {
		log.Printf("interweave: fingerprint backfill: %v", err)
		return
	}
	existing, err := r.store.ListAll(ctx, r.db.SqlDB())
	if err != nil {
		log.Printf("interweave: fingerprint backfill: %v", err)
		return
	}
	byID := make(map[string]storage.FingerprintRecord, len(existing))
	for _, rec := range existing {
		byID[rec.SourceID] = rec
	}

	candidates := make([]backfillCandidate, 0, len(sources))
	for _, src := range sources {
		if !src.Available {
			continue
		}
		cand := backfillCandidate{
			sourceID:        src.ID,
			location:        src.Location,
			skipIfUnchanged: true,
		}
		if rec, ok := byID[src.ID]; ok {
			cand.hadRecord = true
			cand.old = rec
		}
		candidates = append(candidates, cand)
	}
	if len(candidates) == 0 {
		return
	}
	r.runBackfillCandidates(ctx, candidates)
}

// sendBackfillResult 以 ctx 守卫发送单个回填结果；取消时静默丢弃。
func sendBackfillResult(ctx context.Context, resultCh chan<- backfillResult, res backfillResult) {
	select {
	case resultCh <- res:
	case <-ctx.Done():
	}
}

// flushBackfill 把一批回填结果经单次事务写回；取消中静默放弃，与哈希失败的处理一致。
func (r *FingerprintRecorder) flushBackfill(ctx context.Context, batch []storage.FingerprintBackfill) {
	if len(batch) == 0 || ctx.Err() != nil {
		return
	}
	err := r.db.WithTx(ctx, func(tx *sql.Tx) error {
		return r.store.WriteBackfill(ctx, tx, batch)
	})
	if err != nil {
		log.Printf("interweave: fingerprint backfill: %v", err)
	}
}

// Get 读取 sourceID 的指纹；没有记录时返回零值。
func (r *FingerprintRecorder) Get(ctx context.Context, sourceID string) (fileFingerprint, error) {
	state, err := r.store.Get(ctx, r.db.SqlDB(), sourceID)
	if err != nil {
		return fileFingerprint{}, fmt.Errorf("read fingerprint: %w", err)
	}
	return state, nil
}

// BackfillMissingHashes 仅对库内尚无内容哈希（无指纹行、hash=” 或 location 失配）的可用文件
// 执行低并发攒批 SHA-256 回填，不扫描已有哈希的存量文件，避免 Windows 上重复触发 CreateFile 风暴。
func (r *FingerprintRecorder) BackfillMissingHashes(ctx context.Context) {
	candidates, err := r.store.ListMissingHashes(ctx, r.db.SqlDB())
	if err != nil {
		log.Printf("interweave: incremental fingerprint backfill: %v", err)
		return
	}
	if len(candidates) == 0 {
		return
	}

	items := make([]backfillCandidate, len(candidates))
	for i, c := range candidates {
		items[i] = backfillCandidate{
			sourceID:  c.SourceID,
			location:  c.Location,
			hadRecord: c.HadRecord,
			old:       c.Old,
		}
	}
	r.runBackfillCandidates(ctx, items)
}

func (r *FingerprintRecorder) runBackfillCandidates(ctx context.Context, candidates []backfillCandidate) {
	hashWorkers := min(8, max(4, runtime.GOMAXPROCS(0)))
	if len(candidates) < hashWorkers {
		hashWorkers = len(candidates)
	}
	candCh := make(chan backfillCandidate, hashWorkers*2)
	resultCh := make(chan backfillResult, hashWorkers*2)
	var workerWg sync.WaitGroup
	for range hashWorkers {
		workerWg.Add(1)
		go func() {
			defer workerWg.Done()
			for cand := range candCh {
				if ctx.Err() != nil {
					continue
				}
				info, err := os.Stat(cand.location)
				if ClassifyFileStat(err, info) != FileServable || IsCloudPlaceholder(info) {
					continue
				}
				state := fingerprintInfo(cand.location, info)
				if cand.skipIfUnchanged && cand.hadRecord && cand.old.Location == cand.location && sameFileState(cand.old.State, state) && cand.old.State.Hash != "" {
					continue
				}
				task := backfillTask{
					sourceID:  cand.sourceID,
					location:  cand.location,
					state:     state,
					hadRecord: cand.hadRecord,
					old:       cand.old,
				}
				hash, err := hashFileWithInfo(ctx, task.location, info)
				if err != nil {
					if ctx.Err() != nil {
						continue
					}
					log.Printf("interweave: fingerprint hash %s: %v", task.location, err)
					sendBackfillResult(ctx, resultCh, backfillResult{task: task, attrsOnly: true})
					continue
				}
				after, statErr := os.Stat(task.location)
				if ClassifyFileStat(statErr, after) != FileServable || !sameFileState(task.state, fingerprintInfo(task.location, after)) {
					sendBackfillResult(ctx, resultCh, backfillResult{task: task, attrsOnly: true})
					continue
				}
				sendBackfillResult(ctx, resultCh, backfillResult{task: task, hash: hash})
			}
		}()
	}
	go func() {
		defer close(candCh)
		for _, cand := range candidates {
			select {
			case candCh <- cand:
			case <-ctx.Done():
				return
			}
		}
	}()
	go func() {
		workerWg.Wait()
		close(resultCh)
	}()

	batch := make([]storage.FingerprintBackfill, 0, backfillBatchSize)
	for res := range resultCh {
		state := res.task.state
		if !res.attrsOnly {
			state = withHash(state, res.hash)
		}
		batch = append(batch, storage.FingerprintBackfill{
			SourceID:  res.task.sourceID,
			Location:  res.task.location,
			State:     state,
			HadRecord: res.task.hadRecord,
			Old:       res.task.old,
		})
		if len(batch) >= backfillBatchSize {
			r.flushBackfill(ctx, batch)
			batch = batch[:0]
		}
	}
	r.flushBackfill(ctx, batch)
}

// HashBackfillRunner 以独立可取消的低优先级后台协程串行运行增量哈希回填：
// 既不阻塞同步目录对账，也不与单文件即时哈希队列互相阻塞。
type HashBackfillRunner struct {
	runFn       func(context.Context)
	mu          sync.Mutex
	started     bool
	stopped     bool
	wake        chan struct{}
	cancel      context.CancelFunc
	done        chan struct{}
	stopTimeout time.Duration
}

func NewHashBackfillRunner(runFn func(context.Context)) *HashBackfillRunner {
	return &HashBackfillRunner{
		runFn: runFn,
		wake:  make(chan struct{}, 1),
	}
}

func (r *HashBackfillRunner) Start() {
	r.mu.Lock()
	if r.started || r.stopped {
		r.mu.Unlock()
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	r.started = true
	r.cancel = cancel
	r.done = make(chan struct{})
	done := r.done
	r.mu.Unlock()

	go func() {
		defer close(done)
		for {
			select {
			case <-ctx.Done():
				return
			case <-r.wake:
			}
			if ctx.Err() != nil {
				return
			}
			r.runFn(ctx)
		}
	}()
}

// Trigger 非阻塞请求一轮增量哈希回填；多次并发触发自动合并。
func (r *HashBackfillRunner) Trigger() {
	r.mu.Lock()
	active := r.started && !r.stopped
	r.mu.Unlock()
	if !active {
		return
	}
	select {
	case r.wake <- struct{}{}:
	default:
	}
}

// Stop 取消在途回填并最多等待 stopTimeout（默认 2s）；
// 超时后记录日志并返回（不保证卡在内核态读盘的后台协程已退出），调用方在超时路径上需容忍迟到的关闭态 DB 错误（由 Runtime.Close 在 db.Close 前调用）。
func (r *HashBackfillRunner) Stop() {
	r.mu.Lock()
	if r.stopped {
		r.mu.Unlock()
		return
	}
	r.stopped = true
	cancel := r.cancel
	done := r.done
	timeout := r.stopTimeout
	r.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	waitDoneWithTimeout(done, timeout, "backfill runner stop")
}
