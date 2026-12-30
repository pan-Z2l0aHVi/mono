// cspell:ignore nolint gosec
package miniflux

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	readyMaxBodyBytes int64 = 64 << 10 // 64 KiB
	readyTimeout            = 2 * time.Second
)

var (
	ErrUnavailable      = errors.New("miniflux unavailable")
	ErrResponseTooLarge = errors.New("miniflux response too large")
)

// UpstreamError represents a non-2xx or malformed response without leaking raw URLs, bodies, or tokens.
type UpstreamError struct {
	Action string
	Status int
	Reason string
}

func (e *UpstreamError) Error() string {
	if e.Status > 0 {
		return fmt.Sprintf("miniflux %s failed with status %d", e.Action, e.Status)
	}
	if e.Reason != "" {
		return fmt.Sprintf("miniflux %s failed: %s", e.Action, e.Reason)
	}
	return fmt.Sprintf("miniflux %s failed", e.Action)
}

// Feed holds the allowlisted Miniflux feed attributes used by the gateway.
// Credential fields are intentionally omitted from this struct.
type Feed struct {
	ID          int64     `json:"id"`
	FeedURL     string    `json:"feed_url"`
	SiteURL     string    `json:"site_url"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Language    string    `json:"language"`
	CheckedAt   time.Time `json:"checked_at"`
	Disabled    bool      `json:"disabled"`
}

// Enclosure holds allowlisted enclosure attributes.
type Enclosure struct {
	URL      string `json:"url"`
	MimeType string `json:"mime_type"`
	Size     int64  `json:"size"`
}

// Entry holds allowlisted entry attributes. Nested feed objects are intentionally omitted.
type Entry struct {
	ID          int64       `json:"id"`
	Title       string      `json:"title"`
	URL         string      `json:"url"`
	CommentsURL string      `json:"comments_url"`
	Author      string      `json:"author"`
	PublishedAt time.Time   `json:"published_at"`
	ChangedAt   time.Time   `json:"changed_at"`
	Content     string      `json:"content"`
	ReadingTime int         `json:"reading_time"`
	Language    string      `json:"language"`
	Enclosures  []Enclosure `json:"enclosures"`
	Tags        []string    `json:"tags"`
}

// EntriesPage is returned by GET /v1/feeds/{id}/entries.
type EntriesPage struct {
	Total   int     `json:"total"`
	Entries []Entry `json:"entries"`
}

type createFeedRequest struct {
	FeedURL  string `json:"feed_url"`
	Username string `json:"username"`
	Password string `json:"password"`
}

type createFeedResponse struct {
	FeedID int64 `json:"feed_id"`
}

type Options struct {
	BaseURL        string
	APIToken       string
	Timeout        time.Duration
	MaxBodyBytes   int64
	MaxConnections int
	Transport      http.RoundTripper
}

// Client is a strict read + create-only Miniflux REST client.
// PUT, PATCH, and DELETE are deliberately never exposed or called.
type Client struct {
	baseURL      *url.URL
	apiToken     string
	maxBodyBytes int64
	httpClient   *http.Client
	readyClient  *http.Client
}

func NewClient(opts Options) (*Client, error) {
	base, err := url.Parse(strings.TrimSpace(opts.BaseURL))
	if err != nil || base.Scheme == "" || base.Host == "" || base.User != nil || (base.Path != "" && base.Path != "/") || base.RawQuery != "" || base.Fragment != "" {
		return nil, errors.New("miniflux BaseURL must be a valid origin-only URL")
	}
	if opts.APIToken == "" {
		return nil, errors.New("miniflux APIToken is required")
	}
	if opts.Timeout <= 0 {
		opts.Timeout = 60 * time.Second
	}
	if opts.MaxBodyBytes <= 0 {
		opts.MaxBodyBytes = 8 << 20
	}
	if opts.MaxConnections <= 0 {
		opts.MaxConnections = 2
	}

	transport := opts.Transport
	if transport == nil {
		transport = &http.Transport{
			Proxy:                 nil,
			DialContext:           (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
			MaxIdleConns:          opts.MaxConnections + 2,
			MaxIdleConnsPerHost:   opts.MaxConnections + 2,
			MaxConnsPerHost:       opts.MaxConnections + 2,
			IdleConnTimeout:       60 * time.Second,
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: opts.Timeout,
		}
	}

	noRedirect := func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}

	return &Client{
		baseURL:      &url.URL{Scheme: strings.ToLower(base.Scheme), Host: base.Host},
		apiToken:     opts.APIToken,
		maxBodyBytes: opts.MaxBodyBytes,
		httpClient: &http.Client{
			Transport:     transport,
			Timeout:       opts.Timeout,
			CheckRedirect: noRedirect,
		},
		readyClient: &http.Client{
			Transport:     transport,
			Timeout:       readyTimeout,
			CheckRedirect: noRedirect,
		},
	}, nil
}

// CheckReady verifies GET /v1/version returns HTTP 200 within 2s using the dedicated 64 KiB client.
// Miniflux /v1/version returns version metadata without a "status" field.
func (c *Client) CheckReady(ctx context.Context) error {
	rCtx, cancel := context.WithTimeout(ctx, readyTimeout)
	defer cancel()

	req, err := c.newRequest(rCtx, http.MethodGet, "/v1/version", nil, nil)
	if err != nil {
		return err
	}
	resp, err := c.readyClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: ready check transport error", ErrUnavailable)
	}
	defer func() { _ = resp.Body.Close() }()

	_, err = io.Copy(io.Discard, io.LimitReader(resp.Body, readyMaxBodyBytes+1))
	if err != nil {
		return fmt.Errorf("%w: ready check read error", ErrUnavailable)
	}
	if resp.StatusCode != http.StatusOK {
		return &UpstreamError{Action: "version", Status: resp.StatusCode}
	}
	return nil
}

// ListFeeds calls GET /v1/feeds (bare JSON array).
func (c *Client) ListFeeds(ctx context.Context) ([]Feed, error) {
	var feeds []Feed
	if err := c.doJSON(ctx, "list_feeds", http.MethodGet, "/v1/feeds", nil, nil, http.StatusOK, &feeds); err != nil {
		return nil, err
	}
	if feeds == nil {
		feeds = []Feed{}
	}
	return feeds, nil
}

// GetFeed calls GET /v1/feeds/{id}.
func (c *Client) GetFeed(ctx context.Context, feedID int64) (Feed, error) {
	var feed Feed
	path := "/v1/feeds/" + strconv.FormatInt(feedID, 10)
	if err := c.doJSON(ctx, "get_feed", http.MethodGet, path, nil, nil, http.StatusOK, &feed); err != nil {
		return Feed{}, err
	}
	return feed, nil
}

// CreateFeed calls POST /v1/feeds with a secret-free feed_url and feed-proxy Basic Auth credentials.
func (c *Client) CreateFeed(ctx context.Context, feedURL, username, password string) (int64, error) {
	bodyBytes, err := json.Marshal(createFeedRequest{ //nolint:gosec // G117: Miniflux POST /v1/feeds requires the Basic Auth password field.
		FeedURL:  feedURL,
		Username: username,
		Password: password,
	})
	if err != nil {
		return 0, &UpstreamError{Action: "create_feed", Reason: "encode_failed"}
	}
	var out createFeedResponse
	if err := c.doJSON(ctx, "create_feed", http.MethodPost, "/v1/feeds", nil, bodyBytes, http.StatusCreated, &out); err != nil {
		return 0, err
	}
	if out.FeedID <= 0 {
		return 0, &UpstreamError{Action: "create_feed", Reason: "invalid_feed_id"}
	}
	return out.FeedID, nil
}

// ListEntriesOptions configures GET /v1/feeds/{id}/entries filtering and sorting.
type ListEntriesOptions struct {
	Limit        int
	Offset       int
	AfterEntryID int64
	ChangedAfter int64
	Order        string
	Direction    string
}

// ListFeedEntries calls GET /v1/feeds/{id}/entries with explicit ordering and optional cursor filters.
func (c *Client) ListFeedEntries(ctx context.Context, feedID int64, opts ListEntriesOptions) (EntriesPage, error) {
	path := "/v1/feeds/" + strconv.FormatInt(feedID, 10) + "/entries"
	order := opts.Order
	if order == "" {
		order = "published_at"
	}
	direction := opts.Direction
	if direction == "" {
		direction = "desc"
	}

	query := url.Values{}
	query.Set("limit", strconv.Itoa(opts.Limit))
	query.Set("offset", strconv.Itoa(opts.Offset))
	query.Set("order", order)
	query.Set("direction", direction)
	if opts.AfterEntryID > 0 {
		query.Set("after_entry_id", strconv.FormatInt(opts.AfterEntryID, 10))
	}
	if opts.ChangedAfter > 0 {
		query.Set("changed_after", strconv.FormatInt(opts.ChangedAfter, 10))
	}

	var page EntriesPage
	if err := c.doJSON(ctx, "list_entries", http.MethodGet, path, query, nil, http.StatusOK, &page); err != nil {
		return EntriesPage{}, err
	}
	if page.Entries == nil {
		page.Entries = []Entry{}
	}
	return page, nil
}

func (c *Client) doJSON(
	ctx context.Context,
	action string,
	method string,
	path string,
	query url.Values,
	reqBody []byte,
	expectedStatus int,
	dst any,
) error {
	var bodyReader io.Reader
	if reqBody != nil {
		bodyReader = bytes.NewReader(reqBody)
	}
	req, err := c.newRequest(ctx, method, path, query, bodyReader)
	if err != nil {
		return &UpstreamError{Action: action, Reason: "request_build_failed"}
	}
	if reqBody != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %s transport error", ErrUnavailable, action)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != expectedStatus {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return &UpstreamError{Action: action, Status: resp.StatusCode}
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, c.maxBodyBytes+1))
	if err != nil {
		return fmt.Errorf("%w: %s read error", ErrUnavailable, action)
	}
	if int64(len(data)) > c.maxBodyBytes {
		return ErrResponseTooLarge
	}

	if err := json.Unmarshal(data, dst); err != nil {
		return &UpstreamError{Action: action, Reason: "decode_failed"}
	}
	return nil
}

func (c *Client) newRequest(ctx context.Context, method, path string, query url.Values, body io.Reader) (*http.Request, error) {
	u := &url.URL{
		Scheme: c.baseURL.Scheme,
		Host:   c.baseURL.Host,
		Path:   path,
	}
	if len(query) > 0 {
		u.RawQuery = query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u.String(), body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Auth-Token", c.apiToken)
	req.Header.Set("Accept", "application/json")
	return req, nil
}
