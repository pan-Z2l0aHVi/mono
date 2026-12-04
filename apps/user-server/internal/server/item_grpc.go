package server

import (
	"context"
	"errors"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/gen/user/v1"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type itemGRPCServer struct {
	userv1.UnimplementedItemServiceServer
	items *service.ItemService
}

func newItemGRPCServer(items *service.ItemService) userv1.ItemServiceServer {
	return &itemGRPCServer{items: items}
}

func (s *itemGRPCServer) ListItems(context.Context, *userv1.ListItemsRequest) (*userv1.ListItemsResponse, error) {
	items := s.items.List()
	response := &userv1.ListItemsResponse{Items: make([]*userv1.Item, 0, len(items))}
	for _, item := range items {
		response.Items = append(response.Items, toProtoItem(item))
	}
	return response, nil
}

func (s *itemGRPCServer) GetItem(_ context.Context, request *userv1.GetItemRequest) (*userv1.Item, error) {
	item, err := s.items.Get(request.GetId())
	if err != nil {
		return nil, itemStatus(err)
	}
	return toProtoItem(item), nil
}

func (s *itemGRPCServer) CreateItem(_ context.Context, request *userv1.CreateItemRequest) (*userv1.Item, error) {
	item, err := s.items.Save(repository.Item{ID: request.GetId(), Name: request.GetName()})
	if err != nil {
		return nil, itemStatus(err)
	}
	return toProtoItem(item), nil
}

func (s *itemGRPCServer) UpdateItem(_ context.Context, request *userv1.UpdateItemRequest) (*userv1.Item, error) {
	if _, err := s.items.Get(request.GetId()); err != nil {
		return nil, itemStatus(err)
	}
	item, err := s.items.Save(repository.Item{ID: request.GetId(), Name: request.GetName()})
	if err != nil {
		return nil, itemStatus(err)
	}
	return toProtoItem(item), nil
}

func (s *itemGRPCServer) DeleteItem(_ context.Context, request *userv1.DeleteItemRequest) (*userv1.DeleteItemResponse, error) {
	if err := s.items.Delete(request.GetId()); err != nil {
		return nil, itemStatus(err)
	}
	return &userv1.DeleteItemResponse{}, nil
}

func toProtoItem(item repository.Item) *userv1.Item {
	return &userv1.Item{Id: item.ID, Name: item.Name}
}

func itemStatus(err error) error {
	switch {
	case errors.Is(err, repository.ErrNotFound):
		return status.Error(codes.NotFound, "item not found")
	case errors.Is(err, service.ErrInvalidItem):
		return status.Error(codes.InvalidArgument, err.Error())
	default:
		return status.Error(codes.Internal, "internal server error")
	}
}
