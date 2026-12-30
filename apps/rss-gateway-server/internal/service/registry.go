package service

import (
	"strings"
	"sync"
	"time"
)

type feedCandidate struct {
	ID             int64
	Title          string
	SiteURL        string
	Description    string
	Language       string
	CheckedAt      time.Time
	Disabled       bool
	ExactCanonical bool
}

// feedRegistry holds a thread-safe, generation-guarded snapshot of Miniflux feeds.
// Reads return cloned slices/structs so callers can never mutate shared state.
type feedRegistry struct {
	mu         sync.RWMutex
	ttl        time.Duration
	now        func() time.Time
	generation uint64
	loadedAt   time.Time
	candidates map[string][]feedCandidate
	legacyKeys map[string]int
	chosen     map[string]int64
}

func newFeedRegistry(ttl time.Duration, nowFn func() time.Time) *feedRegistry {
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	if nowFn == nil {
		nowFn = time.Now
	}
	return &feedRegistry{
		ttl:        ttl,
		now:        nowFn,
		candidates: make(map[string][]feedCandidate),
		legacyKeys: make(map[string]int),
		chosen:     make(map[string]int64),
	}
}

type lookupResult struct {
	generation  uint64
	fresh       bool
	hasLegacy   bool
	candidates  []feedCandidate
	chosenID    int64
	hasChosenID bool
}

func (r *feedRegistry) currentGeneration() uint64 {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.generation
}

func (r *feedRegistry) lookup(key string) lookupResult {
	r.mu.RLock()
	defer r.mu.RUnlock()

	fresh := !r.loadedAt.IsZero() && r.now().Sub(r.loadedAt) < r.ttl
	res := lookupResult{
		generation: r.generation,
		fresh:      fresh,
		hasLegacy:  r.legacyKeys[key] > 0,
	}
	if items := r.candidates[key]; len(items) > 0 {
		cp := make([]feedCandidate, len(items))
		copy(cp, items)
		res.candidates = cp
	}
	if id, ok := r.chosen[key]; ok {
		res.chosenID = id
		res.hasChosenID = true
	}
	return res
}

// replaceIfUnchanged installs a rebuilt snapshot only if no newer write bumped generation.
func (r *feedRegistry) replaceIfUnchanged(expectedGen uint64, candidates map[string][]feedCandidate, legacyKeys map[string]int) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.generation != expectedGen {
		return false
	}
	r.generation++
	r.loadedAt = r.now()
	r.candidates = candidates
	r.legacyKeys = legacyKeys
	r.chosen = make(map[string]int64)
	return true
}

func (r *feedRegistry) setChosenIfGeneration(expectedGen uint64, key string, id int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.generation != expectedGen {
		return
	}
	r.chosen[key] = id
}

func (r *feedRegistry) upsertCanonical(key string, cand feedCandidate) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.generation++
	existing := r.candidates[key]
	updated := false
	for i := range existing {
		if existing[i].ID == cand.ID {
			existing[i] = cand
			updated = true
			break
		}
	}
	if !updated {
		r.candidates[key] = append(existing, cand)
	}
	r.chosen[key] = cand.ID
}

// removeCandidate removes a specific feedID from the snapshot if present.
// Generation is incremented only when the snapshot actually changes.
func (r *feedRegistry) removeCandidate(key string, feedID int64) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	changed := false
	if items := r.candidates[key]; len(items) > 0 {
		filtered := make([]feedCandidate, 0, len(items))
		for _, c := range items {
			if c.ID == feedID {
				changed = true
				continue
			}
			filtered = append(filtered, c)
		}
		if changed {
			if len(filtered) == 0 {
				delete(r.candidates, key)
			} else {
				r.candidates[key] = filtered
			}
		}
	}
	if chosenID, ok := r.chosen[key]; ok && chosenID == feedID {
		delete(r.chosen, key)
		changed = true
	}
	if changed {
		r.generation++
	}
	return changed
}

// ActiveSource is a read-only projection of an enabled canonical Miniflux feed.
type ActiveSource struct {
	Source      string
	Title       string
	Description string
	SiteURL     string
	Platform    string
}

func (r *feedRegistry) snapshotActive() ([]ActiveSource, uint64, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	fresh := !r.loadedAt.IsZero() && r.now().Sub(r.loadedAt) < r.ttl
	if len(r.candidates) == 0 {
		return nil, r.generation, fresh
	}

	out := make([]ActiveSource, 0, len(r.candidates))
	for key, items := range r.candidates {
		if r.legacyKeys[key] > 0 || len(items) == 0 {
			continue
		}
		var picked *feedCandidate
		if chosenID, ok := r.chosen[key]; ok {
			for i := range items {
				if items[i].ID == chosenID && !items[i].Disabled {
					picked = &items[i]
					break
				}
			}
		}
		if picked == nil {
			for i := range items {
				if !items[i].Disabled {
					picked = &items[i]
					break
				}
			}
		}
		if picked == nil {
			continue
		}
		out = append(out, ActiveSource{
			Source:      key,
			Title:       picked.Title,
			Description: picked.Description,
			SiteURL:     picked.SiteURL,
			Platform:    platformFromKey(key),
		})
	}
	return out, r.generation, fresh
}

func platformFromKey(key string) string {
	pathOnly, _, _ := strings.Cut(key, "?")
	trimmed := strings.TrimPrefix(pathOnly, "/")
	seg, _, _ := strings.Cut(trimmed, "/")
	return strings.ToLower(seg)
}
