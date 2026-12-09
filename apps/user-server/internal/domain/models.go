package domain

import (
	"time"

	"github.com/google/uuid"
)

type UserStatus string

const (
	UserStatusActive   UserStatus = "active"
	UserStatusDisabled UserStatus = "disabled"
)

const ProviderPassword = "password"

type ClientMeta struct {
	UserAgent string
	IPAddress string
}

type User struct {
	ID              uuid.UUID
	Email           string
	DisplayName     string
	AvatarURL       string
	Status          UserStatus
	EmailVerifiedAt *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

type UserIdentity struct {
	ID              uuid.UUID
	UserID          uuid.UUID
	Provider        string
	ProviderSubject string
	CredentialHash  string
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

type Session struct {
	ID         uuid.UUID
	UserID     uuid.UUID
	UserAgent  string
	IPAddress  string
	LastUsedAt time.Time
	ExpiresAt  time.Time
	RevokedAt  *time.Time
	CreatedAt  time.Time
}

type SessionWithUser struct {
	Session Session
	User    User
}

type TokenReuseInfo struct {
	SessionID         uuid.UUID
	UserID            uuid.UUID
	RotatedAt         time.Time
	PreviousIPAddress string
	PreviousUserAgent string
}
