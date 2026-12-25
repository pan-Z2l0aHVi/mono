package assets

import (
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"testing"
)

func BenchmarkRangeProxyLookupO1_256Sessions(b *testing.B) {
	p := &RemoteRangeProxy{
		sessions: make(map[[sha256.Size]byte]*rangeProxySessionState, 256),
	}
	tokens := make([]string, 256)
	for i := 0; i < 256; i++ {
		tok := fmt.Sprintf("%0*x", rangeProxyTokenBytes*2, i+1)
		tokens[i] = tok
		p.sessions[sha256.Sum256([]byte(tok))] = &rangeProxySessionState{
			token: tok,
		}
	}
	target := tokens[200]
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if p.lookupSessionConstantTime(target) == nil {
			b.Fatal("lookup failed")
		}
	}
}

func BenchmarkRangeProxyLookupLinearBaseline_256Sessions(b *testing.B) {
	sessions := make(map[string]*rangeProxySessionState, 256)
	tokens := make([]string, 256)
	for i := 0; i < 256; i++ {
		tok := fmt.Sprintf("%0*x", rangeProxyTokenBytes*2, i+1)
		tokens[i] = tok
		sessions[tok] = &rangeProxySessionState{token: tok}
	}
	target := tokens[200]
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		var matched *rangeProxySessionState
		for tok, st := range sessions {
			if len(tok) == len(target) && subtle.ConstantTimeCompare([]byte(tok), []byte(target)) == 1 {
				matched = st
			}
		}
		if matched == nil {
			b.Fatal("lookup failed")
		}
	}
}

func BenchmarkCopyBufPool32K(b *testing.B) {
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		bp := getCopyBuf32K()
		(*bp)[0] = byte(i)
		putCopyBuf32K(bp)
	}
}

func BenchmarkCopyBufAlloc32K(b *testing.B) {
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		buf := make([]byte, 32<<10)
		buf[0] = byte(i)
	}
}

func BenchmarkHotLRUSetAndGet(b *testing.B) {
	cache := newHotLRU[string, int](1024)
	keys := make([]string, 1280)
	for i := range keys {
		keys[i] = fmt.Sprintf("hot-key-%04d", i)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		k := keys[i%len(keys)]
		cache.Set(k, i)
		_, _ = cache.Get(k)
	}
}
