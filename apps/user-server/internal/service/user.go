package service

import (
	"context"

	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
)

const MaxBatchGetUsers = 100

type UserService struct {
	store repository.Store
}

func NewUserService(store repository.Store) *UserService {
	return &UserService{store: store}
}

type UpdateProfileInput struct {
	UserID      uuid.UUID
	DisplayName *string
	AvatarURL   *string
}

func (s *UserService) GetUser(ctx context.Context, userID uuid.UUID) (domain.User, error) {
	return s.store.GetUserByID(ctx, userID)
}

func (s *UserService) BatchGetUsers(ctx context.Context, userIDs []uuid.UUID) ([]domain.User, error) {
	if len(userIDs) == 0 {
		return []domain.User{}, nil
	}
	if len(userIDs) > MaxBatchGetUsers {
		return nil, domain.NewValidationError("user_ids must contain at most %d entries", MaxBatchGetUsers)
	}
	dedup := make([]uuid.UUID, 0, len(userIDs))
	seen := make(map[uuid.UUID]struct{}, len(userIDs))
	for _, id := range userIDs {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		dedup = append(dedup, id)
	}
	return s.store.BatchGetUsersByIDs(ctx, dedup)
}

func (s *UserService) UpdateProfile(ctx context.Context, in UpdateProfileInput) (domain.User, error) {
	if in.DisplayName == nil && in.AvatarURL == nil {
		return domain.User{}, domain.NewValidationError("at least one updatable field is required")
	}

	params := repository.UpdateUserProfileParams{UserID: in.UserID}
	if in.DisplayName != nil {
		normalized, err := domain.NormalizeAndValidateDisplayName(*in.DisplayName)
		if err != nil {
			return domain.User{}, err
		}
		params.DisplayName = &normalized
	}
	if in.AvatarURL != nil {
		validated, err := domain.ValidateAvatarURL(*in.AvatarURL)
		if err != nil {
			return domain.User{}, err
		}
		params.AvatarURL = &validated
	}
	return s.store.UpdateUserProfile(ctx, params)
}

func (s *UserService) ListActiveSessions(ctx context.Context, userID uuid.UUID) ([]domain.Session, error) {
	return s.store.ListActiveSessions(ctx, userID)
}

func (s *UserService) RevokeSession(ctx context.Context, sessionID, userID uuid.UUID) error {
	return s.store.RevokeSession(ctx, sessionID, userID)
}
