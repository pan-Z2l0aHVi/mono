package service

import (
	"errors"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

var ErrInvalidItem = errors.New("item id and name are required")

type ItemRepository interface {
	List() []repository.Item
	Get(string) (repository.Item, error)
	Save(repository.Item)
	Delete(string) error
}

type ItemService struct{ repo ItemRepository }

func NewItemService(repo ItemRepository) *ItemService         { return &ItemService{repo: repo} }
func (s *ItemService) List() []repository.Item                { return s.repo.List() }
func (s *ItemService) Get(id string) (repository.Item, error) { return s.repo.Get(id) }
func (s *ItemService) Save(item repository.Item) (repository.Item, error) {
	item, err := normalizeItem(item)
	if err != nil {
		return repository.Item{}, err
	}
	s.repo.Save(item)
	return item, nil
}
func (s *ItemService) Update(item repository.Item) (repository.Item, error) {
	item, err := normalizeItem(item)
	if err != nil {
		return repository.Item{}, err
	}
	if _, err := s.repo.Get(item.ID); err != nil {
		return repository.Item{}, err
	}
	s.repo.Save(item)
	return item, nil
}
func (s *ItemService) Delete(id string) error { return s.repo.Delete(id) }

func normalizeItem(item repository.Item) (repository.Item, error) {
	item.ID, item.Name = strings.TrimSpace(item.ID), strings.TrimSpace(item.Name)
	if item.ID == "" || item.Name == "" {
		return repository.Item{}, ErrInvalidItem
	}
	return item, nil
}
