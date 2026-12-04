package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

type Items struct{ service *service.ItemService }

func NewItems(service *service.ItemService) *Items { return &Items{service: service} }

func (h *Items) List(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"data": h.service.List()}) }
func (h *Items) Get(c *gin.Context) {
	item, err := h.service.Get(c.Param("id"))
	if err != nil {
		writeItemError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": item})
}
func (h *Items) Create(c *gin.Context) {
	item, ok := bindItem(c)
	if !ok {
		return
	}
	item, err := h.service.Save(item)
	if err != nil {
		writeItemError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"data": item})
}
func (h *Items) Update(c *gin.Context) {
	item, ok := bindItem(c)
	if !ok {
		return
	}
	item.ID = c.Param("id")
	if _, err := h.service.Get(item.ID); err != nil {
		writeItemError(c, err)
		return
	}
	item, err := h.service.Save(item)
	if err != nil {
		writeItemError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": item})
}

func bindItem(c *gin.Context) (repository.Item, bool) {
	var item repository.Item
	if err := c.ShouldBindJSON(&item); err != nil {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_argument", "invalid request body")
		return repository.Item{}, false
	}
	return item, true
}
func (h *Items) Delete(c *gin.Context) {
	if err := h.service.Delete(c.Param("id")); err != nil {
		writeItemError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func writeItemError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, repository.ErrNotFound):
		httpx.WriteError(c, http.StatusNotFound, "not_found", "item not found")
	case errors.Is(err, service.ErrInvalidItem):
		httpx.WriteError(c, http.StatusBadRequest, "invalid_argument", err.Error())
	default:
		httpx.WriteInternal(c)
	}
}
