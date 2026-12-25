package assets

import "sync"

const (
	pooledBufSize32K  = 32 << 10
	pooledBufSize256K = 256 << 10
)

var (
	copyBufPool32K = sync.Pool{
		New: func() any {
			b := make([]byte, pooledBufSize32K)
			return &b
		},
	}
	copyBufPool256K = sync.Pool{
		New: func() any {
			b := make([]byte, pooledBufSize256K)
			return &b
		},
	}
)

func getCopyBuf32K() *[]byte {
	return copyBufPool32K.Get().(*[]byte)
}

func putCopyBuf32K(p *[]byte) {
	if p == nil || cap(*p) < pooledBufSize32K {
		return
	}
	*p = (*p)[:pooledBufSize32K]
	copyBufPool32K.Put(p)
}

func getCopyBuf256K() *[]byte {
	return copyBufPool256K.Get().(*[]byte)
}

func putCopyBuf256K(p *[]byte) {
	if p == nil || cap(*p) < pooledBufSize256K {
		return
	}
	*p = (*p)[:pooledBufSize256K]
	copyBufPool256K.Put(p)
}
