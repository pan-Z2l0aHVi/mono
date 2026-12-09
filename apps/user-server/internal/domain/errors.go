package domain

import (
	"errors"
	"fmt"
)

var (
	ErrEmailTaken          = errors.New("email already registered")
	ErrInvalidCredentials  = errors.New("invalid email or password")
	ErrUserDisabled        = errors.New("user account is disabled")
	ErrUnauthenticated     = errors.New("unauthenticated")
	ErrInvalidRefreshToken = errors.New("invalid or expired refresh token")
	ErrTokenReused         = errors.New("refresh token reuse detected")
	ErrSessionNotFound     = errors.New("session not found")
	ErrUserNotFound        = errors.New("user not found")
	ErrRateLimited         = errors.New("too many concurrent authentication requests")
	ErrValidation          = errors.New("validation failed")
)

type ValidationError struct {
	Message string
}

func (e *ValidationError) Error() string {
	return e.Message
}

func (e *ValidationError) Unwrap() error {
	return ErrValidation
}

func NewValidationError(format string, args ...any) error {
	return &ValidationError{Message: fmt.Sprintf(format, args...)}
}

// TokenReusedError wraps ErrTokenReused with non-sensitive forensic metadata
// for structured security logging.
type TokenReusedError struct {
	Info TokenReuseInfo
}

func (e *TokenReusedError) Error() string {
	return ErrTokenReused.Error()
}

func (e *TokenReusedError) Unwrap() error {
	return ErrTokenReused
}
