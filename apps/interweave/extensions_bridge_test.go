package main

import (
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
)

func TestBuiltinManifestSubFSDiscoversTextEditor(t *testing.T) {
	sub := builtinManifestSubFS()
	if sub == nil {
		t.Fatal("expected non-nil builtinManifestSubFS")
	}

	svc := extensions.NewService(extensions.ServiceOptions{
		BuiltinManifestFS: sub,
		UserDir:           t.TempDir(),
	})

	list := svc.List()
	if len(list) == 0 {
		t.Fatal("expected at least one embedded builtin extension")
	}

	var found bool
	for _, item := range list {
		if item.Manifest.ID == "builtin.document-editor" {
			found = true
			if item.Source != extensions.SourceBuiltin {
				t.Fatalf("expected builtin source, got %q", item.Source)
			}
			break
		}
	}
	if !found {
		t.Fatalf("expected builtin.document-editor to be discovered from embedded extensions/*/manifest.json, got %+v", list)
	}
}
