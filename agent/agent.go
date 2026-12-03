// Package agent runs orgonization continuously against a directory (its IO file tree).
package agent

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/je-sidestuff/orgonization/templates"
)

// StatusFile is written under the working directory on every pass, so it is easy to see the agent is alive.
const StatusFile = ".orgonization/status"

// Pass does one round of work in dir: it makes sure dir exists, makes sure this week's note
// (weekly/<ISO year>-W<ISO week>.md) exists, filled from the builtin weekly template, and
// records the pass in StatusFile. An existing note is never overwritten. It returns the path
// of the week's note.
func Pass(dir string, now time.Time) (string, error) {
	year, week := now.ISOWeek()
	note := filepath.Join(dir, "weekly", fmt.Sprintf("%d-W%02d.md", year, week))
	if err := os.MkdirAll(filepath.Dir(note), 0o755); err != nil {
		return "", err
	}
	if _, err := os.Stat(note); os.IsNotExist(err) {
		if err := os.WriteFile(note, []byte(templates.WeekdaysText(now)), 0o644); err != nil {
			return "", err
		}
	} else if err != nil {
		return "", err
	}
	status := filepath.Join(dir, StatusFile)
	if err := os.MkdirAll(filepath.Dir(status), 0o755); err != nil {
		return "", err
	}
	line := fmt.Sprintf("last pass: %s\nweek note: %s\npid: %d\n", now.Format(time.RFC3339), note, os.Getpid())
	return note, os.WriteFile(status, []byte(line), 0o644)
}

// Run makes a pass in dir at once and then every interval until ctx is done, logging each to logf.
func Run(ctx context.Context, dir string, interval time.Duration, logf func(format string, args ...any)) error {
	logf("orgonization agent working on %s (every %s)", dir, interval)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		note, err := Pass(dir, time.Now())
		if err != nil {
			logf("pass failed: %v", err)
		} else {
			logf("pass done, week note %s", note)
		}
		select {
		case <-ctx.Done():
			logf("orgonization agent stopping")
			return nil
		case <-ticker.C:
		}
	}
}
