package extensions

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"
)

const (
	jsonRPCVersion = "2.0"
	rpcInitBufSize = 64 * 1024        // 64 KiB
	rpcMaxLineSize = 16 * 1024 * 1024 // 16 MiB
)

const (
	rpcCodeParseError     = -32700
	rpcCodeInvalidRequest = -32600
	rpcCodeMethodNotFound = -32601
	rpcCodeInvalidParams  = -32602
	rpcCodeInternalError  = -32603
)

// ErrRPCClosed 表示双向 JSON-RPC 传输已关闭或管道已断开。
var ErrRPCClosed = errors.New("extension rpc connection closed")

type rpcError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *rpcError) Error() string {
	if e == nil {
		return ""
	}
	return fmt.Sprintf("rpc error %d: %s", e.Code, e.Message)
}

type rpcEnvelope struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcResponse struct {
	result json.RawMessage
	err    *rpcError
}

type rpcHandler func(ctx context.Context, method string, params json.RawMessage) (any, error)

// rpcConn 实现基于 NDJSON 的双向 JSON-RPC 2.0 连接。
type rpcConn struct {
	r       io.Reader
	w       io.Writer
	closer  io.Closer
	handler rpcHandler

	ctx    context.Context
	cancel context.CancelFunc

	writeMu sync.Mutex

	pendingMu sync.Mutex
	nextID    uint64
	pending   map[uint64]chan rpcResponse
	closed    bool
	closeErr  error

	done      chan struct{}
	closeOnce sync.Once
}

func newRPCConn(r io.Reader, w io.Writer, closer io.Closer, handler rpcHandler) *rpcConn {
	ctx, cancel := context.WithCancel(context.Background())
	c := &rpcConn{
		r:       r,
		w:       w,
		closer:  closer,
		handler: handler,
		ctx:     ctx,
		cancel:  cancel,
		pending: make(map[uint64]chan rpcResponse),
		done:    make(chan struct{}),
	}
	go c.readLoop()
	return c
}

func (c *rpcConn) readLoop() {
	var loopErr error
	defer func() {
		if loopErr == nil {
			loopErr = ErrRPCClosed
		}
		c.failAllPending(loopErr)
		c.cancel()
		close(c.done)
	}()

	scanner := bufio.NewScanner(c.r)
	scanner.Buffer(make([]byte, rpcInitBufSize), rpcMaxLineSize)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var env rpcEnvelope
		if err := json.Unmarshal([]byte(line), &env); err != nil {
			continue
		}
		if env.Method != "" {
			c.dispatchIncoming(env)
			continue
		}
		c.handleResponse(env)
	}
	if err := scanner.Err(); err != nil {
		loopErr = fmt.Errorf("%w: %v", ErrRPCClosed, err)
	}
}

func (c *rpcConn) dispatchIncoming(env rpcEnvelope) {
	isNotification := len(env.ID) == 0 || string(env.ID) == "null"
	idCopy := append(json.RawMessage(nil), env.ID...)
	paramsCopy := append(json.RawMessage(nil), env.Params...)

	go func() {
		var (
			result any
			err    error
		)
		if c.handler == nil {
			err = &rpcError{
				Code:    rpcCodeMethodNotFound,
				Message: fmt.Sprintf("method not found: %s", env.Method),
			}
		} else {
			result, err = c.handler(c.ctx, env.Method, paramsCopy)
		}
		if isNotification {
			return
		}
		resp := rpcEnvelope{
			JSONRPC: jsonRPCVersion,
			ID:      idCopy,
		}
		if err != nil {
			var re *rpcError
			if errors.As(err, &re) {
				resp.Error = re
			} else {
				resp.Error = &rpcError{
					Code:    rpcCodeInternalError,
					Message: err.Error(),
				}
			}
		} else {
			encoded, marshalErr := json.Marshal(result)
			if marshalErr != nil {
				resp.Error = &rpcError{
					Code:    rpcCodeInternalError,
					Message: fmt.Sprintf("marshal handler result: %v", marshalErr),
				}
			} else {
				resp.Result = encoded
			}
		}
		_ = c.writeEnvelope(resp)
	}()
}

func (c *rpcConn) handleResponse(env rpcEnvelope) {
	id, ok := parseNumericID(env.ID)
	if !ok {
		return
	}
	c.pendingMu.Lock()
	ch, exists := c.pending[id]
	if exists {
		delete(c.pending, id)
	}
	c.pendingMu.Unlock()
	if !exists {
		return
	}
	ch <- rpcResponse{
		result: append(json.RawMessage(nil), env.Result...),
		err:    env.Error,
	}
}

func parseNumericID(raw json.RawMessage) (uint64, bool) {
	if len(raw) == 0 {
		return 0, false
	}
	s := strings.TrimSpace(string(raw))
	if s == "" || s == "null" {
		return 0, false
	}
	id, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		return 0, false
	}
	return id, true
}

func (c *rpcConn) writeEnvelope(env rpcEnvelope) error {
	data, err := json.Marshal(env)
	if err != nil {
		return err
	}
	data = append(data, '\n')

	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if c.w == nil {
		return ErrRPCClosed
	}
	_, err = c.w.Write(data)
	return err
}

func (c *rpcConn) failAllPending(err error) {
	if err == nil {
		err = ErrRPCClosed
	}
	c.pendingMu.Lock()
	if !c.closed {
		c.closed = true
		c.closeErr = err
	}
	pending := c.pending
	c.pending = make(map[uint64]chan rpcResponse)
	c.pendingMu.Unlock()

	for _, ch := range pending {
		ch <- rpcResponse{
			err: &rpcError{
				Code:    rpcCodeInternalError,
				Message: err.Error(),
			},
		}
	}
}

// Call 向对端发送 JSON-RPC 2.0 请求并等待响应，支持 ctx 取消与超时。
func (c *rpcConn) Call(ctx context.Context, method string, params any, out any) error {
	var rawParams json.RawMessage
	if params != nil {
		encoded, err := json.Marshal(params)
		if err != nil {
			return fmt.Errorf("marshal rpc params for %s: %w", method, err)
		}
		rawParams = encoded
	}

	ch := make(chan rpcResponse, 1)
	c.pendingMu.Lock()
	if c.closed {
		err := c.closeErr
		c.pendingMu.Unlock()
		if err == nil {
			err = ErrRPCClosed
		}
		return err
	}
	c.nextID++
	id := c.nextID
	c.pending[id] = ch
	c.pendingMu.Unlock()

	idBytes, _ := json.Marshal(id)
	env := rpcEnvelope{
		JSONRPC: jsonRPCVersion,
		ID:      idBytes,
		Method:  method,
		Params:  rawParams,
	}
	if err := c.writeEnvelope(env); err != nil {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return err
	}

	select {
	case resp := <-ch:
		if resp.err != nil {
			return resp.err
		}
		if out != nil && len(resp.result) > 0 {
			if err := json.Unmarshal(resp.result, out); err != nil {
				return fmt.Errorf("unmarshal rpc result for %s: %w", method, err)
			}
		}
		return nil
	case <-ctx.Done():
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return ctx.Err()
	}
}

// Notify 向对端发送单向 JSON-RPC 2.0 通知（无 id）。
func (c *rpcConn) Notify(method string, params any) error {
	var rawParams json.RawMessage
	if params != nil {
		encoded, err := json.Marshal(params)
		if err != nil {
			return fmt.Errorf("marshal rpc notify params for %s: %w", method, err)
		}
		rawParams = encoded
	}
	c.pendingMu.Lock()
	closed := c.closed
	err := c.closeErr
	c.pendingMu.Unlock()
	if closed {
		if err == nil {
			err = ErrRPCClosed
		}
		return err
	}
	return c.writeEnvelope(rpcEnvelope{
		JSONRPC: jsonRPCVersion,
		Method:  method,
		Params:  rawParams,
	})
}

// Close 幂等关闭传输连接并唤醒所有等待中的请求。
func (c *rpcConn) Close() error {
	var closeErr error
	c.closeOnce.Do(func() {
		c.failAllPending(ErrRPCClosed)
		c.cancel()
		if c.closer != nil {
			closeErr = c.closer.Close()
		}
	})
	return closeErr
}
