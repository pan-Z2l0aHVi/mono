package main

import "testing"

func TestIsNonLoopbackAddr(t *testing.T) {
	cases := []struct {
		addr        string
		nonLoopback bool
	}{
		{"127.0.0.1:9090", false},
		{"localhost:9090", false},
		{"[::1]:9090", false},
		{":9090", true},
		{"0.0.0.0:9090", true},
		{"[::]:9090", true},
		{"10.0.0.5:9090", true},
	}
	for _, tc := range cases {
		if got := isNonLoopbackAddr(tc.addr); got != tc.nonLoopback {
			t.Fatalf("isNonLoopbackAddr(%q) = %v, want %v", tc.addr, got, tc.nonLoopback)
		}
	}
}
