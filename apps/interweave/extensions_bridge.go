package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
	coreLibrary "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 内置扩展清单直接随 Go 二进制嵌入，不依赖前端构建产物存在与否。
//
//go:embed extensions/*/manifest.json
var builtinExtensionManifestsFS embed.FS

func extensionsDir() string {
	return extensions.DefaultExtensionsDir(application.Path(application.PathDataHome))
}

func builtinManifestSubFS() fs.FS {
	sub, err := fs.Sub(builtinExtensionManifestsFS, "extensions")
	if err != nil {
		return nil
	}
	return sub
}

func builtinExtensionAssetsSubFS() fs.FS {
	sub, err := fs.Sub(assets, "frontend/dist/extensions-assets")
	if err != nil {
		return nil
	}
	return sub
}

// libraryResourceFileResolver 在 main.go 装配层通过窄接口桥接 library/core 与 extensions.HostService，
// 保持 backend/extensions 与 library/storage SQLite 隔离。
type libraryResourceFileResolver struct {
	lib *coreLibrary.Library
}

func (r libraryResourceFileResolver) ResolveLocalFile(ctx context.Context, resourceID string, sourceID string) (string, string, error) {
	if r.lib == nil {
		return "", "", extensions.ErrResourceNotFound
	}
	view, err := r.lib.GetResource(ctx, resourceID)
	if err != nil {
		if errors.Is(err, coreLibrary.ErrResourceNotFound) {
			return "", "", extensions.ErrResourceNotFound
		}
		return "", "", fmt.Errorf("lookup resource %s: %w", resourceID, err)
	}
	if view == nil {
		return "", "", extensions.ErrResourceNotFound
	}

	var chosen *coreLibrary.Source
	if sourceID != "" {
		for i := range view.Sources {
			if view.Sources[i].ID == sourceID {
				chosen = &view.Sources[i]
				break
			}
		}
		if chosen == nil {
			return "", "", extensions.ErrResourceNotFound
		}
	} else {
		for i := range view.Sources {
			if view.Sources[i].IsPreferred {
				chosen = &view.Sources[i]
				break
			}
		}
		if chosen == nil && len(view.Sources) > 0 {
			chosen = &view.Sources[0]
		}
	}

	if chosen == nil || chosen.Type != storage.SourceTypeFile || chosen.Location == "" {
		return "", "", extensions.ErrInvalidFileType
	}
	if !chosen.Available {
		return "", "", extensions.ErrResourceUnavailable
	}
	return chosen.ID, chosen.Location, nil
}
