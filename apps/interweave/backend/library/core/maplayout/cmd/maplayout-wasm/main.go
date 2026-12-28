//go:build js && wasm

// Command maplayout-wasm 把桌面端同一份 maplayout.ComputeUniverse 暴露给浏览器 demo。
// 构建方式见 apps/interweave-demo/scripts/build-wasm.mjs。
package main

import (
	"context"
	"encoding/json"
	"syscall/js"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core/maplayout"
)

type starInput struct {
	TagID string `json:"tag_id"`
}

type resourceInput struct {
	ResourceID string   `json:"resource_id"`
	CreatedAt  int64    `json:"created_at"`
	TagIDs     []string `json:"tag_ids"`
}

type universeInput struct {
	Stars     []starInput     `json:"stars"`
	Resources []resourceInput `json:"resources"`
}

func toUniverseInput(raw string) (maplayout.UniverseInput, error) {
	var in universeInput
	if err := json.Unmarshal([]byte(raw), &in); err != nil {
		return maplayout.UniverseInput{}, err
	}
	ui := maplayout.UniverseInput{
		Stars:     make([]maplayout.StarInput, len(in.Stars)),
		Resources: make([]maplayout.ResourceInput, len(in.Resources)),
	}
	for i, star := range in.Stars {
		ui.Stars[i] = maplayout.StarInput{TagID: star.TagID}
	}
	for i, res := range in.Resources {
		ui.Resources[i] = maplayout.ResourceInput{
			ResourceID: res.ResourceID,
			CreatedAt:  res.CreatedAt,
			TagIDs:     res.TagIDs,
		}
	}
	return ui, nil
}

func newJSError(message string) any {
	return js.Global().Get("Error").New(message)
}

func computeUniverse(_ js.Value, args []js.Value) any {
	if len(args) != 1 || args[0].Type() != js.TypeString {
		return newJSError("maplayout-wasm: computeUniverse expects one JSON string argument")
	}
	input, err := toUniverseInput(args[0].String())
	if err != nil {
		return newJSError("maplayout-wasm: invalid input: " + err.Error())
	}
	layout, err := maplayout.ComputeUniverse(context.Background(), input)
	if err != nil {
		return newJSError("maplayout-wasm: compute failed: " + err.Error())
	}
	raw, err := json.Marshal(layout)
	if err != nil {
		return newJSError("maplayout-wasm: encode failed: " + err.Error())
	}
	return string(raw)
}

func main() {
	js.Global().Set("__maplayoutCompute", js.FuncOf(computeUniverse))
	select {}
}
