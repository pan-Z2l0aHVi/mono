package main

import (
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
)

func TestBuiltinManifestSubFSDiscoversBuiltinEditors(t *testing.T) {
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

	expected := map[string]bool{
		"builtin.document-editor":  false,
		"builtin.code-editor":      false,
		"builtin.rich-text-editor": false,
	}
	for _, item := range list {
		if _, ok := expected[item.Manifest.ID]; ok {
			expected[item.Manifest.ID] = true
			if item.Source != extensions.SourceBuiltin {
				t.Fatalf("expected %q builtin source, got %q", item.Manifest.ID, item.Source)
			}
		}
	}
	for id, found := range expected {
		if !found {
			t.Fatalf("expected %s to be discovered from embedded extensions/*/manifest.json, got %+v", id, list)
		}
	}
}
